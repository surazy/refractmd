import {
  appendVaryHeader,
  applyVaryAndLinkHeaders,
  buildMarkdownResponseHeaders,
  buildWeakEtag,
  createMirror,
  deriveMarkdownUrl,
  HtmlSizeLimitError,
  matchesIfNoneMatch,
  type RefractMD,
  type ExtendedMirrorOptions,
} from '../core/index';

export interface SvelteKitHandleEvent {
  request: Request;
  url: URL;
}

export type SvelteKitResolve = (event: SvelteKitHandleEvent) => Promise<Response> | Response;

export interface SvelteKitRefractMDOptions extends ExtendedMirrorOptions {
  mirror?: RefractMD;
  markdownUrlStyle?: 'parallel' | 'clean';
  debugHeaders?: boolean;
}

/**
 * SvelteKit `handle` hook for `src/hooks.server.ts`.
 * Serves cached Agentic Markdown twins (with weak ETag / `304 Not Modified`) to AI
 * clients and injects discovery `<link>` tags + `Vary: Accept` for browsers.
 */
export function createSvelteKitRefractMD(
  options: SvelteKitRefractMDOptions = {},
): (input: { event: SvelteKitHandleEvent; resolve: SvelteKitResolve }) => Promise<Response> {
  const mirror = options.mirror ?? createMirror(options);
  const debugHeaders = options.debugHeaders ?? true;
  const markdownUrlStyle = options.markdownUrlStyle ?? 'parallel';

  return async ({ event, resolve }) => {
    const response = await resolve(event);
    const method = event.request.method.toUpperCase();
    if ((method !== 'GET' && method !== 'HEAD') || response.status !== 200) {
      return response;
    }

    const ct = response.headers.get('content-type') ?? '';
    if (!ct.toLowerCase().includes('text/html') || response.headers.get('content-encoding')) {
      return response;
    }

    const detection = await mirror.detectAsync(event.request.headers, event.request.url);
    if (!detection.matched) {
      const headers = new Headers(response.headers);
      applyVaryAndLinkHeaders(headers, {
        markdownUrl: deriveMarkdownUrl(event.url.pathname, markdownUrlStyle),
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
      const injected = mirror.injectHead(html, event.url.pathname);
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
      const result = mirror.convert(event.request.url, html);
      const etag = buildWeakEtag(result.semanticHash);
      const headers = buildMarkdownResponseHeaders(response.headers, {
        estimatedTokens: debugHeaders ? result.estimatedTokens : undefined,
        cacheStatus: debugHeaders ? result.cacheStatus : undefined,
        llmsTxtUrl: options.headers?.llmsTxtUrl,
        etag,
        truncated: result.truncated,
        contentSignal: options.headers?.contentSignal ?? {},
      });

      if (matchesIfNoneMatch(event.request.headers.get('if-none-match'), etag)) {
        mirror.stats?.record({
          url: event.request.url,
          matched: true,
          reason: detection.reason,
          agent: detection.matchedAgent,
          cacheStatus: result.cacheStatus,
          notModified: true,
        });
        return new Response(null, { status: 304, headers });
      }

      mirror.stats?.record({
        url: event.request.url,
        matched: true,
        reason: detection.reason,
        agent: detection.matchedAgent,
        cacheStatus: result.cacheStatus,
        htmlBytes: html.length,
        markdownBytes: result.markdown.length,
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
        return new Response(method === 'HEAD' ? null : html, { status: 200, headers });
      }
      throw err;
    }
  };
}
