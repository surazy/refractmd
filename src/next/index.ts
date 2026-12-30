import {
  appendVaryHeader,
  applyVaryAndLinkHeaders,
  buildMarkdownResponseHeaders,
  createMirror,
  deriveMarkdownUrl,
  generateLlmsFullTxt,
  generateLlmsTxt,
  type RefractMD,
  type LlmsConfig,
  type MirrorOptions,
} from '../core/index';

export interface NextRefractMDOptions extends MirrorOptions {
  /** Existing {@link RefractMD} instance to reuse (optional). */
  mirror?: RefractMD;
  /** Style used when deriving `<link rel="alternate">` Markdown URLs. @default 'parallel' */
  markdownUrlStyle?: 'parallel' | 'clean';
  /** Whether to include `X-RefractMD` and `X-Markdown-Tokens` headers. @default true */
  debugHeaders?: boolean;
  /** Optional rewrite target path for `createRefractMDMiddleware()` (e.g. `'/api/refractmd'`). */
  rewritePath?: string;
  /** Optional query param name carrying the original path on rewrites. @default 'path' */
  rewriteParam?: string;
  /**
   * Optional custom Next.js-like `NextResponse.next` / `rewrite` helpers so users
   * don't get forced into importing `next/server` inside pure libraries.
   */
  responseFactory?: {
    next?: (init?: { headers?: Headers }) => Response;
    rewrite?: (destination: string | URL, init?: { headers?: Headers }) => Response;
  };
}

export interface NextLlmsHandlerOptions {
  /** `Cache-Control` response header. @default 'public, max-age=3600, s-maxage=3600' */
  cacheControl?: string;
  /** Override `Content-Type`. Defaults to `text/plain; charset=utf-8` for `llms.txt` and `text/markdown; charset=utf-8` for `llms-full.txt`. */
  contentType?: string;
}

/**
 * Transform a Web `Response` carrying `text/html` into a Markdown `Response` when
 * the request matches an AI crawler or `Accept: text/markdown`. For normal requests,
 * appends `Vary: Accept`, optional `Link` header, and injects `<link rel="alternate">`
 * into the HTML `<head>`.
 *
 * Fully compatible with Next.js Edge and Node.js runtimes.
 */
export async function transformResponseToMarkdown(
  request: Request,
  response: Response,
  options: NextRefractMDOptions = {},
): Promise<Response> {
  const method = request.method.toUpperCase();
  if ((method !== 'GET' && method !== 'HEAD') || response.status !== 200) {
    return response;
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('text/html')) {
    return response;
  }

  const mirror = options.mirror ?? createMirror(options);
  const debugHeaders = options.debugHeaders ?? true;
  const markdownUrlStyle = options.markdownUrlStyle ?? 'parallel';
  const detection = mirror.detect(request.headers, request.url);

  if (!detection.matched) {
    const headers = new Headers(response.headers);
    const parsedUrl = new URL(request.url, 'http://localhost');
    const markdownUrl = deriveMarkdownUrl(parsedUrl.pathname, markdownUrlStyle);

    applyVaryAndLinkHeaders(headers, {
      markdownUrl,
      llmsTxtUrl: options.headers?.llmsTxtUrl,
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
    const injected = mirror.injectHead(html, parsedUrl.pathname);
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
  const result = mirror.convert(request.url, html);

  const headers = buildMarkdownResponseHeaders(response.headers, {
    estimatedTokens: debugHeaders ? result.estimatedTokens : undefined,
    cacheStatus: debugHeaders ? result.cacheStatus : undefined,
    llmsTxtUrl: options.headers?.llmsTxtUrl,
    contentSignal: options.headers?.contentSignal ?? {},
  });

  return new Response(method === 'HEAD' ? null : result.markdown, {
    status: 200,
    statusText: 'OK',
    headers,
  });
}

/**
 * Create a Next.js App Router / Edge handler wrapper that runs `handler(request)`
 * and automatically serves a Markdown twin to AI clients.
 */
export function createRefractMDHandler(
  handler: (request: Request) => Response | Promise<Response>,
  options: NextRefractMDOptions = {},
): (request: Request) => Promise<Response> {
  const mirror = options.mirror ?? createMirror(options);
  const resolvedOptions: NextRefractMDOptions = { ...options, mirror };

  return async (request: Request): Promise<Response> => {
    const response = await handler(request);
    return transformResponseToMarkdown(request, response, resolvedOptions);
  };
}

/**
 * Create a Next.js `middleware.ts` helper compatible with both Edge and Node runtimes.
 *
 * - For AI clients / `Accept: text/markdown`: rewrites to `rewritePath` (if provided)
 *   so an internal route handler can fetch and convert the HTML, or annotates the
 *   pass-through response with `x-refractmd-matched: 1` and `Vary: Accept`.
 * - For regular browsers: sets `Vary: Accept` and RFC 8288 `Link` discovery headers.
 */
export function createRefractMDMiddleware(
  options: NextRefractMDOptions = {},
): (request: Request) => Response {
  const mirror = options.mirror ?? createMirror(options);
  const markdownUrlStyle = options.markdownUrlStyle ?? 'parallel';
  const rewriteParam = options.rewriteParam ?? 'path';

  const makeNext = (headers: Headers): Response => {
    if (options.responseFactory?.next) {
      return options.responseFactory.next({ headers });
    }
    headers.set('x-middleware-next', '1');
    return new Response(null, { status: 200, headers });
  };

  const makeRewrite = (destination: URL, headers: Headers): Response => {
    if (options.responseFactory?.rewrite) {
      return options.responseFactory.rewrite(destination, { headers });
    }
    headers.set('x-middleware-rewrite', destination.toString());
    return new Response(null, { status: 200, headers });
  };

  return (request: Request): Response => {
    const parsedUrl = new URL(request.url, 'http://localhost');
    const detection = mirror.detect(request.headers, request.url);
    const headers = new Headers();
    const markdownUrl = deriveMarkdownUrl(parsedUrl.pathname, markdownUrlStyle);

    applyVaryAndLinkHeaders(headers, {
      markdownUrl,
      llmsTxtUrl: options.headers?.llmsTxtUrl,
      emitLinkHeader: options.headers?.emitLinkHeader,
    });

    if (detection.matched) {
      headers.set('x-refractmd-matched', '1');
      if (detection.reason) {
        headers.set('x-refractmd-reason', detection.reason);
      }
      if (detection.matchedAgent) {
        headers.set('x-refractmd-agent', detection.matchedAgent);
      }

      if (options.rewritePath) {
        const target = new URL(options.rewritePath, parsedUrl.origin);
        target.searchParams.set(rewriteParam, `${parsedUrl.pathname}${parsedUrl.search}`);
        return makeRewrite(target, headers);
      }
    }

    return makeNext(headers);
  };
}

/**
 * Create a standard Web Route Handler (`GET`) for `/llms.txt`.
 *
 * Usage in `app/llms.txt/route.ts`:
 * ```ts
 * import { createLlmsHandler } from 'refractmd/next';
 * export const GET = createLlmsHandler({ title: 'My Site', pages: [...] });
 * ```
 */
export function createLlmsHandler(
  config: LlmsConfig | (() => LlmsConfig | Promise<LlmsConfig>),
  options: NextLlmsHandlerOptions = {},
): () => Promise<Response> {
  const cacheControl = options.cacheControl ?? 'public, max-age=3600, s-maxage=3600';
  const contentType = options.contentType ?? 'text/plain; charset=utf-8';

  return async (): Promise<Response> => {
    const resolved = typeof config === 'function' ? await config() : config;
    const body = generateLlmsTxt(resolved);
    return new Response(body, {
      status: 200,
      headers: {
        'content-type': contentType,
        'cache-control': cacheControl,
        vary: appendVaryHeader(undefined, 'Accept'),
      },
    });
  };
}

/**
 * Create a standard Web Route Handler (`GET`) for `/llms-full.txt`.
 *
 * Usage in `app/llms-full.txt/route.ts`:
 * ```ts
 * import { createLlmsFullHandler } from 'refractmd/next';
 * export const GET = createLlmsFullHandler({ title: 'My Site', pages: [...] });
 * ```
 */
export function createLlmsFullHandler(
  config: LlmsConfig | (() => LlmsConfig | Promise<LlmsConfig>),
  options: NextLlmsHandlerOptions = {},
): () => Promise<Response> {
  const cacheControl = options.cacheControl ?? 'public, max-age=3600, s-maxage=3600';
  const contentType = options.contentType ?? 'text/markdown; charset=utf-8';

  return async (): Promise<Response> => {
    const resolved = typeof config === 'function' ? await config() : config;
    const body = generateLlmsFullTxt(resolved);
    return new Response(body, {
      status: 200,
      headers: {
        'content-type': contentType,
        'cache-control': cacheControl,
        vary: appendVaryHeader(undefined, 'Accept'),
      },
    });
  };
}
