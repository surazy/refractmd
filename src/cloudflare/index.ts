import {
  appendVaryHeader,
  applyVaryAndLinkHeaders,
  buildMarkdownResponseHeaders,
  createMirror,
  deriveMarkdownUrl,
  generateActionsManifest,
  generateLlmsFullTxt,
  generateLlmsTxt,
  HtmlSizeLimitError,
  stripMarkdownExtension,
  type ActionsManifestConfig,
  type RefractMD,
  type LlmsConfig,
  type MirrorOptions,
} from '../core/index';

export interface CloudflareRefractMDOptions extends MirrorOptions {
  /** Existing {@link RefractMD} instance to reuse (optional). */
  mirror?: RefractMD;
  /** Style used when deriving `<link rel="alternate">` URLs. @default 'parallel' */
  markdownUrlStyle?: 'parallel' | 'clean';
  /** Emit `X-RefractMD` and `X-Markdown-Tokens` headers. @default true */
  debugHeaders?: boolean;
  /** Optional `/llms.txt` and `/llms-full.txt` routes handled directly by the Worker. */
  llms?: {
    config: LlmsConfig | (() => LlmsConfig | Promise<LlmsConfig>);
    path?: string;
    fullPath?: string | false;
    cacheControl?: string;
  };
  /** Optional `/actions.json` manifest route handled directly by the Worker. */
  actions?: {
    config: ActionsManifestConfig | (() => ActionsManifestConfig | Promise<ActionsManifestConfig>);
    path?: string;
    cacheControl?: string;
  };
}

export type WorkerFetchHandler<Env = unknown, Ctx = unknown> = (
  request: Request,
  env?: Env,
  ctx?: Ctx,
) => Response | Promise<Response>;

/**
 * Wrap any Cloudflare Workers / Service Worker `fetch` handler to serve cached
 * Agentic Markdown twins to AI clients and optional `/llms.txt` & `/actions.json` routes.
 */
export function createCloudflareWorker<Env = unknown, Ctx = unknown>(
  upstream: WorkerFetchHandler<Env, Ctx>,
  options: CloudflareRefractMDOptions = {},
): { fetch: (request: Request, env?: Env, ctx?: Ctx) => Promise<Response> } {
  const mirror = options.mirror ?? createMirror(options);
  const debugHeaders = options.debugHeaders ?? true;
  const markdownUrlStyle = options.markdownUrlStyle ?? 'parallel';
  const llmsPath = options.llms ? (options.llms.path ?? '/llms.txt') : undefined;
  const llmsFullPath = options.llms && options.llms.fullPath !== false
    ? (options.llms.fullPath ?? '/llms-full.txt')
    : undefined;
  const actionsPath = options.actions ? (options.actions.path ?? '/actions.json') : undefined;
  const llmsTxtUrl = options.headers?.llmsTxtUrl ?? llmsPath;

  return {
    async fetch(request: Request, env?: Env, ctx?: Ctx): Promise<Response> {
      const method = request.method.toUpperCase();
      const parsedUrl = new URL(request.url);

      if ((method === 'GET' || method === 'HEAD') && options.llms) {
        const cacheControl = options.llms.cacheControl ?? 'public, max-age=3600';
        if (parsedUrl.pathname === llmsPath) {
          const cfg = typeof options.llms.config === 'function'
            ? await options.llms.config()
            : options.llms.config;
          return new Response(method === 'HEAD' ? null : generateLlmsTxt(cfg), {
            status: 200,
            headers: {
              'content-type': 'text/plain; charset=utf-8',
              'cache-control': cacheControl,
              vary: 'Accept',
            },
          });
        }
        if (llmsFullPath && parsedUrl.pathname === llmsFullPath) {
          const cfg = typeof options.llms.config === 'function'
            ? await options.llms.config()
            : options.llms.config;
          return new Response(method === 'HEAD' ? null : generateLlmsFullTxt(cfg), {
            status: 200,
            headers: {
              'content-type': 'text/markdown; charset=utf-8',
              'cache-control': cacheControl,
              vary: 'Accept',
            },
          });
        }
      }

      if ((method === 'GET' || method === 'HEAD') && options.actions && parsedUrl.pathname === actionsPath) {
        const cacheControl = options.actions.cacheControl ?? 'public, max-age=3600';
        const cfg = typeof options.actions.config === 'function'
          ? await options.actions.config()
          : options.actions.config;
        return new Response(
          method === 'HEAD' ? null : JSON.stringify(generateActionsManifest(cfg), null, 2),
          {
            status: 200,
            headers: {
              'content-type': 'application/json; charset=utf-8',
              'cache-control': cacheControl,
            },
          },
        );
      }

      const detection = await mirror.detectAsync(request.headers, request.url);
      const isMdExt = detection.reason === 'markdown-extension';
      const upstreamRequest = isMdExt
        ? new Request(stripMarkdownExtension(request.url), {
            method: request.method,
            headers: request.headers,
          })
        : request;

      const response = await upstream(upstreamRequest, env, ctx);
      if ((method !== 'GET' && method !== 'HEAD') || response.status !== 200) {
        return response;
      }

      const ct = response.headers.get('content-type') ?? '';
      if (!ct.toLowerCase().includes('text/html') || response.headers.get('content-encoding')) {
        return response;
      }

      if (!detection.matched) {
        const headers = new Headers(response.headers);
        applyVaryAndLinkHeaders(headers, {
          markdownUrl: deriveMarkdownUrl(parsedUrl.pathname, markdownUrlStyle),
          llmsTxtUrl,
          emitLinkHeader: options.headers?.emitLinkHeader,
        });

        if (method === 'HEAD' || options.headers?.injectHeadLink === false) {
          return new Response(response.body, {
            status: response.status,
            statusText: response.statusText,
            headers,
          });
        }

        const html = await response.text();
        const injected = mirror.injectHead(html, parsedUrl.pathname, undefined, llmsTxtUrl);
        if (injected !== html) {
          headers.delete('content-length');
          headers.delete('etag');
        }
        return new Response(injected, {
          status: response.status,
          statusText: response.statusText,
          headers,
        });
      }

      const html = await response.text();
      try {
        const result = mirror.convert(upstreamRequest.url, html);
        const headers = buildMarkdownResponseHeaders(response.headers, {
          estimatedTokens: debugHeaders ? result.estimatedTokens : undefined,
          cacheStatus: debugHeaders ? result.cacheStatus : undefined,
          llmsTxtUrl,
          contentSignal: options.headers?.contentSignal ?? {},
          truncated: result.truncated,
        });
        return new Response(method === 'HEAD' ? null : result.markdown, {
          status: 200,
          statusText: 'OK',
          headers,
        });
      } catch (err) {
        if (err instanceof HtmlSizeLimitError) {
          const headers = new Headers(response.headers);
          headers.set('vary', appendVaryHeader(headers.get('vary'), 'Accept'));
          if (debugHeaders) headers.set('x-refractmd', 'skipped-too-large');
          return new Response(method === 'HEAD' ? null : html, {
            status: 200,
            headers,
          });
        }
        throw err;
      }
    },
  };
}
