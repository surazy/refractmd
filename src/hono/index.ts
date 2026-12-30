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
  type ActionsManifestConfig,
  type RefractMD,
  type LlmsConfig,
  type MirrorOptions,
} from '../core/index';

export interface HonoContextLike {
  req: {
    raw: Request;
    method: string;
    url: string;
  };
  res: Response;
}

export interface HonoRefractMDOptions extends MirrorOptions {
  /** Existing {@link RefractMD} instance to reuse (optional). */
  mirror?: RefractMD;
  /** Style used when deriving `<link rel="alternate">` URLs. @default 'parallel' */
  markdownUrlStyle?: 'parallel' | 'clean';
  /** Emit `X-RefractMD` and `X-Markdown-Tokens` headers. @default true */
  debugHeaders?: boolean;
}

/**
 * Edge-native Hono middleware (`app.use('*', createHonoRefractMD(...))`).
 * Works on Cloudflare Workers, Deno, Bun, and Node.js with zero dependencies.
 */
export function createHonoRefractMD(
  options: HonoRefractMDOptions = {},
): (c: HonoContextLike, next: () => Promise<void>) => Promise<void> {
  const mirror = options.mirror ?? createMirror(options);
  const debugHeaders = options.debugHeaders ?? true;
  const markdownUrlStyle = options.markdownUrlStyle ?? 'parallel';

  return async (c, next) => {
    await next();

    const method = c.req.method.toUpperCase();
    if ((method !== 'GET' && method !== 'HEAD') || c.res.status !== 200) {
      return;
    }

    const ct = c.res.headers.get('content-type') ?? '';
    if (!ct.toLowerCase().includes('text/html') || c.res.headers.get('content-encoding')) {
      return;
    }

    const detection = mirror.detect(c.req.raw.headers, c.req.url);
    const parsedUrl = new URL(c.req.url, 'http://localhost');

    if (!detection.matched) {
      const headers = new Headers(c.res.headers);
      applyVaryAndLinkHeaders(headers, {
        markdownUrl: deriveMarkdownUrl(parsedUrl.pathname, markdownUrlStyle),
        llmsTxtUrl: options.headers?.llmsTxtUrl,
        emitLinkHeader: options.headers?.emitLinkHeader,
      });

      if (method === 'HEAD' || options.headers?.injectHeadLink === false) {
        c.res = new Response(c.res.body, {
          status: c.res.status,
          statusText: c.res.statusText,
          headers,
        });
        return;
      }

      const html = await c.res.text();
      const injected = mirror.injectHead(html, parsedUrl.pathname);
      if (injected !== html) {
        headers.delete('content-length');
        headers.delete('etag');
      }
      c.res = new Response(injected, {
        status: c.res.status,
        statusText: c.res.statusText,
        headers,
      });
      return;
    }

    const html = await c.res.text();
    try {
      const result = mirror.convert(c.req.url, html);
      const headers = buildMarkdownResponseHeaders(c.res.headers, {
        estimatedTokens: debugHeaders ? result.estimatedTokens : undefined,
        cacheStatus: debugHeaders ? result.cacheStatus : undefined,
        llmsTxtUrl: options.headers?.llmsTxtUrl,
        contentSignal: options.headers?.contentSignal ?? {},
      });
      c.res = new Response(method === 'HEAD' ? null : result.markdown, {
        status: 200,
        statusText: 'OK',
        headers,
      });
    } catch (err) {
      if (err instanceof HtmlSizeLimitError) {
        const headers = new Headers(c.res.headers);
        headers.set('vary', appendVaryHeader(headers.get('vary'), 'Accept'));
        if (debugHeaders) headers.set('x-refractmd', 'skipped-too-large');
        c.res = new Response(method === 'HEAD' ? null : html, {
          status: 200,
          headers,
        });
        return;
      }
      throw err;
    }
  };
}

/** Hono route handler for `/llms.txt`. */
export function createLlmsRoute(
  config: LlmsConfig | (() => LlmsConfig | Promise<LlmsConfig>),
  cacheControl = 'public, max-age=3600',
): () => Promise<Response> {
  return async () => {
    const resolved = typeof config === 'function' ? await config() : config;
    return new Response(generateLlmsTxt(resolved), {
      status: 200,
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': cacheControl,
        vary: 'Accept',
      },
    });
  };
}

/** Hono route handler for `/llms-full.txt`. */
export function createLlmsFullRoute(
  config: LlmsConfig | (() => LlmsConfig | Promise<LlmsConfig>),
  cacheControl = 'public, max-age=3600',
): () => Promise<Response> {
  return async () => {
    const resolved = typeof config === 'function' ? await config() : config;
    return new Response(generateLlmsFullTxt(resolved), {
      status: 200,
      headers: {
        'content-type': 'text/markdown; charset=utf-8',
        'cache-control': cacheControl,
        vary: 'Accept',
      },
    });
  };
}

/** Hono route handler for `/actions.json`. */
export function createActionsJsonRoute(
  config: ActionsManifestConfig | (() => ActionsManifestConfig | Promise<ActionsManifestConfig>),
  cacheControl = 'public, max-age=3600',
): () => Promise<Response> {
  return async () => {
    const resolved = typeof config === 'function' ? await config() : config;
    return new Response(JSON.stringify(generateActionsManifest(resolved), null, 2), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': cacheControl,
      },
    });
  };
}
