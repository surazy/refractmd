import {
  appendLinkHeader,
  appendVaryHeader,
  buildWeakEtag,
  createMirror,
  deriveMarkdownUrl,
  formatContentSignal,
  generateActionsManifest,
  generateLlmsFullTxt,
  generateLlmsTxt,
  HtmlSizeLimitError,
  matchesIfNoneMatch,
  type ActionsManifestConfig,
  type RefractMD,
  type ExtendedMirrorOptions,
  type LlmsConfig,
} from '../core/index';

export interface NitroResponseContext {
  body: unknown;
  headers: Record<string, string | string[] | undefined>;
  statusCode?: number;
}

export interface NitroEventLike {
  method?: string;
  path?: string;
  headers?: Headers | Record<string, string | string[] | undefined>;
  setHeader?: (name: string, value: string) => void;
  setStatus?: (code: number) => void;
}

export interface NuxtRefractMDOptions extends ExtendedMirrorOptions {
  mirror?: RefractMD;
  markdownUrlStyle?: 'parallel' | 'clean';
  debugHeaders?: boolean;
}

function getHeader(headers: NitroEventLike['headers'], name: string): string | undefined {
  if (!headers) return undefined;
  if (typeof (headers as Headers).get === 'function') {
    return (headers as Headers).get(name) ?? undefined;
  }
  const rec = headers as Record<string, string | string[] | undefined>;
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(rec)) {
    if (k.toLowerCase() === target) {
      return Array.isArray(v) ? v.join(', ') : v;
    }
  }
  return undefined;
}

/**
 * Nuxt 3 / Nitro `render:response` hook helper.
 * Transforms HTML responses into Agentic Markdown twins (with weak ETag / `304`)
 * when an AI client or `Accept: text/markdown` is detected.
 */
export function createNuxtRefractMD(
  options: NuxtRefractMDOptions = {},
): (response: NitroResponseContext, event: NitroEventLike) => Promise<void> {
  const mirror = options.mirror ?? createMirror(options);
  const debugHeaders = options.debugHeaders ?? true;
  const markdownUrlStyle = options.markdownUrlStyle ?? 'parallel';

  return async (response, event) => {
    const method = (event.method ?? 'GET').toUpperCase();
    if ((method !== 'GET' && method !== 'HEAD') || (response.statusCode ?? 200) !== 200) {
      return;
    }
    if (typeof response.body !== 'string') {
      return;
    }

    const ct = getHeader(response.headers, 'content-type') ?? '';
    if (!ct.toLowerCase().includes('text/html') && !response.body.includes('<html')) {
      return;
    }

    const reqPath = event.path ?? '/';
    const detection = await mirror.detectAsync(event.headers, reqPath);
    const applyHeader = (k: string, v: string): void => {
      response.headers[k] = v;
      event.setHeader?.(k, v);
    };

    applyHeader('vary', appendVaryHeader(response.headers['vary'], 'Accept'));

    if (!detection.matched) {
      const mdUrl = deriveMarkdownUrl(reqPath, markdownUrlStyle);
      if (options.headers?.emitLinkHeader !== false) {
        const links = [`<${mdUrl}>; rel="alternate"; type="text/markdown"`];
        if (options.headers?.llmsTxtUrl) {
          links.push(`<${options.headers.llmsTxtUrl}>; rel="describedby"; type="text/plain"`);
        }
        applyHeader('link', appendLinkHeader(response.headers['link'], links));
      }
      if (method === 'GET' && options.headers?.injectHeadLink !== false) {
        response.body = mirror.injectHead(response.body, reqPath);
      }
      return;
    }

    try {
      const result = mirror.convert(reqPath, response.body);
      const etag = buildWeakEtag(result.semanticHash);
      applyHeader('content-type', 'text/markdown; charset=utf-8');
      applyHeader('etag', etag);
      if (options.headers?.contentSignal !== false) {
        applyHeader(
          'content-signal',
          formatContentSignal(options.headers?.contentSignal),
        );
      }
      if (debugHeaders) {
        applyHeader('x-refractmd', result.cacheStatus);
        applyHeader('x-markdown-tokens', String(result.estimatedTokens));
        if (result.truncated) applyHeader('x-markdown-truncated', '1');
      }

      if (matchesIfNoneMatch(getHeader(event.headers, 'if-none-match'), etag)) {
        response.statusCode = 304;
        event.setStatus?.(304);
        response.body = '';
        return;
      }

      response.body = method === 'HEAD' ? '' : result.markdown;
    } catch (err) {
      if (err instanceof HtmlSizeLimitError) {
        if (debugHeaders) applyHeader('x-refractmd', 'skipped-too-large');
        return;
      }
      throw err;
    }
  };
}

/** Nitro server handler returning `/llms.txt`. */
export function createNitroLlmsHandler(
  config: LlmsConfig | (() => LlmsConfig | Promise<LlmsConfig>),
): () => Promise<Response> {
  return async () => {
    const resolved = typeof config === 'function' ? await config() : config;
    return new Response(generateLlmsTxt(resolved), {
      status: 200,
      headers: { 'content-type': 'text/plain; charset=utf-8', vary: 'Accept' },
    });
  };
}

/** Nitro server handler returning `/llms-full.txt`. */
export function createNitroLlmsFullHandler(
  config: LlmsConfig | (() => LlmsConfig | Promise<LlmsConfig>),
): () => Promise<Response> {
  return async () => {
    const resolved = typeof config === 'function' ? await config() : config;
    return new Response(generateLlmsFullTxt(resolved), {
      status: 200,
      headers: { 'content-type': 'text/markdown; charset=utf-8', vary: 'Accept' },
    });
  };
}

/** Nitro server handler returning `/actions.json`. */
export function createNitroActionsHandler(
  config: ActionsManifestConfig | (() => ActionsManifestConfig | Promise<ActionsManifestConfig>),
): () => Promise<Response> {
  return async () => {
    const resolved = typeof config === 'function' ? await config() : config;
    return new Response(JSON.stringify(generateActionsManifest(resolved), null, 2), {
      status: 200,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  };
}
