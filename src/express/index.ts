import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  appendLinkHeader,
  appendVaryHeader,
  createMirror,
  deriveMarkdownUrl,
  formatContentSignal,
  generateActionsManifest,
  generateLlmsFullTxt,
  generateLlmsTxt,
  HtmlSizeLimitError,
  type ActionsManifestConfig,
  type RefractMD,
  type LlmsConfig,
  type MirrorOptions,
} from '../core/index';

export interface ExpressRefractMDOptions extends MirrorOptions {
  /** Existing {@link RefractMD} instance to reuse (optional). */
  mirror?: RefractMD;
  /** Base origin URL used for resolving relative URLs. */
  siteUrl?: string;
  /** Append `Vary: Accept` and inject `<link rel="alternate">` on browser HTML responses. @default true */
  injectHtmlHeaders?: boolean;
  /** Emit `X-RefractMD` and `X-Markdown-Tokens` headers. @default true */
  debugHeaders?: boolean;
  /** Style used when deriving `<link rel="alternate">` URLs. @default 'parallel' */
  markdownUrlStyle?: 'parallel' | 'clean';
  /** Optional `/llms.txt` and `/llms-full.txt` routes handled directly by the middleware. */
  llms?: {
    config: LlmsConfig | (() => LlmsConfig | Promise<LlmsConfig>);
    path?: string;
    fullPath?: string | false;
    cacheControl?: string;
  };
  /** Optional `/actions.json` manifest route handled directly by the middleware. */
  actions?: {
    config: ActionsManifestConfig | (() => ActionsManifestConfig | Promise<ActionsManifestConfig>);
    path?: string;
    cacheControl?: string;
  };
}

type ExpressLikeMiddleware = (
  req: IncomingMessage & { originalUrl?: string; protocol?: string },
  res: ServerResponse,
  next: (err?: unknown) => void,
) => void;

function readHeader(res: ServerResponse, name: string): string | string[] | undefined {
  const val = res.getHeader(name);
  if (typeof val === 'string') return val;
  if (Array.isArray(val)) return val.map(String);
  if (typeof val === 'number') return String(val);
  return undefined;
}

function isHtmlHeader(res: ServerResponse): boolean {
  const ct = readHeader(res, 'content-type');
  if (!ct) return false;
  const value = Array.isArray(ct) ? ct.join(', ') : ct;
  return value.toLowerCase().includes('text/html');
}

function resolveUrl(req: IncomingMessage & { originalUrl?: string; protocol?: string }, siteUrl?: string): string {
  const raw = req.originalUrl || req.url || '/';
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  if (siteUrl) {
    try {
      return new URL(raw, siteUrl).toString();
    } catch {
      return raw;
    }
  }
  const host = req.headers.host;
  const proto = req.protocol || 'http';
  return host ? `${proto}://${host}${raw}` : raw;
}

/**
 * Express / Connect middleware that intercepts `200` `text/html` responses and serves
 * clean Agentic Markdown twins when `Accept: text/markdown` or a known AI User-Agent matches.
 */
export function createExpressRefractMD(
  options: ExpressRefractMDOptions = {},
): ExpressLikeMiddleware {
  const mirror = options.mirror ?? createMirror(options);
  const injectHtmlHeaders = options.injectHtmlHeaders ?? true;
  const debugHeaders = options.debugHeaders ?? true;
  const markdownUrlStyle = options.markdownUrlStyle ?? 'parallel';
  const llmsPath = options.llms ? (options.llms.path ?? '/llms.txt') : undefined;
  const llmsFullPath = options.llms && options.llms.fullPath !== false
    ? (options.llms.fullPath ?? '/llms-full.txt')
    : undefined;
  const actionsPath = options.actions ? (options.actions.path ?? '/actions.json') : undefined;
  const llmsTxtUrl = options.headers?.llmsTxtUrl ?? llmsPath;

  return (req, res, next) => {
    const method = (req.method || 'GET').toUpperCase();
    const rawUrl = req.originalUrl || req.url || '/';
    const pathname = rawUrl.split('?')[0] || '/';

    // Built-in /llms.txt, /llms-full.txt, and /actions.json routes
    if ((method === 'GET' || method === 'HEAD') && options.llms && (pathname === llmsPath || pathname === llmsFullPath)) {
      const cacheControl = options.llms.cacheControl ?? 'public, max-age=3600';
      Promise.resolve(
        typeof options.llms.config === 'function' ? options.llms.config() : options.llms.config,
      )
        .then((cfg) => {
          const isFull = pathname === llmsFullPath;
          const body = isFull ? generateLlmsFullTxt(cfg) : generateLlmsTxt(cfg);
          res.statusCode = 200;
          res.setHeader(
            'content-type',
            isFull ? 'text/markdown; charset=utf-8' : 'text/plain; charset=utf-8',
          );
          res.setHeader('cache-control', cacheControl);
          res.setHeader('content-length', Buffer.byteLength(body, 'utf8'));
          res.end(method === 'HEAD' ? undefined : body);
        })
        .catch(next);
      return;
    }

    if ((method === 'GET' || method === 'HEAD') && options.actions && pathname === actionsPath) {
      const cacheControl = options.actions.cacheControl ?? 'public, max-age=3600';
      Promise.resolve(
        typeof options.actions.config === 'function'
          ? options.actions.config()
          : options.actions.config,
      )
        .then((cfg) => {
          const body = JSON.stringify(generateActionsManifest(cfg), null, 2);
          res.statusCode = 200;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.setHeader('cache-control', cacheControl);
          res.setHeader('content-length', Buffer.byteLength(body, 'utf8'));
          res.end(method === 'HEAD' ? undefined : body);
        })
        .catch(next);
      return;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      next();
      return;
    }

    const detection = mirror.detect(req.headers, rawUrl);
    const fullUrl = resolveUrl(req, options.siteUrl);

    const chunks: Buffer[] = [];
    const originalWrite = res.write.bind(res);
    const originalEnd = res.end.bind(res);
    let intercepted = false;

    const shouldIntercept = (): boolean =>
      res.statusCode === 200 && isHtmlHeader(res) && !readHeader(res, 'content-encoding');

    const pushChunk = (chunk: unknown, encoding?: BufferEncoding): void => {
      if (chunk === undefined || chunk === null) return;
      if (Buffer.isBuffer(chunk)) chunks.push(chunk);
      else if (chunk instanceof Uint8Array) chunks.push(Buffer.from(chunk));
      else chunks.push(Buffer.from(String(chunk), encoding ?? 'utf8'));
    };

    res.write = ((chunk: unknown, encodingOrCb?: unknown, cb?: unknown): boolean => {
      if (!intercepted && shouldIntercept()) {
        intercepted = true;
      }
      if (intercepted) {
        const encoding = typeof encodingOrCb === 'string' ? (encodingOrCb as BufferEncoding) : 'utf8';
        pushChunk(chunk, encoding);
        const callback = typeof encodingOrCb === 'function' ? encodingOrCb : cb;
        if (typeof callback === 'function') (callback as () => void)();
        return true;
      }
      return originalWrite(chunk as never, encodingOrCb as never, cb as never);
    }) as ServerResponse['write'];

    res.end = ((chunk?: unknown, encodingOrCb?: unknown, cb?: unknown): ServerResponse => {
      if (!intercepted && shouldIntercept()) {
        intercepted = true;
      }

      if (!intercepted) {
        return originalEnd(chunk as never, encodingOrCb as never, cb as never);
      }

      const encoding = typeof encodingOrCb === 'string' ? (encodingOrCb as BufferEncoding) : 'utf8';
      pushChunk(chunk, encoding);
      const html = Buffer.concat(chunks).toString('utf8');

      res.setHeader('vary', appendVaryHeader(readHeader(res, 'vary'), 'Accept'));

      if (!detection.matched) {
        if (!injectHtmlHeaders) {
          return originalEnd(html, 'utf8', (typeof encodingOrCb === 'function' ? encodingOrCb : cb) as never);
        }

        const markdownUrl = deriveMarkdownUrl(pathname, markdownUrlStyle);
        if (options.headers?.emitLinkHeader !== false) {
          const linkEntries = [`<${markdownUrl}>; rel="alternate"; type="text/markdown"`];
          if (llmsTxtUrl) {
            linkEntries.push(`<${llmsTxtUrl}>; rel="describedby"; type="text/plain"`);
          }
          res.setHeader('link', appendLinkHeader(readHeader(res, 'link'), linkEntries));
        }

        const injected =
          method === 'GET' && options.headers?.injectHeadLink !== false
            ? mirror.injectHead(html, pathname, undefined, llmsTxtUrl)
            : html;
        if (injected !== html) {
          res.setHeader('content-length', Buffer.byteLength(injected, 'utf8'));
          res.removeHeader('etag');
        }
        return originalEnd(
          method === 'HEAD' ? undefined : injected,
          'utf8',
          (typeof encodingOrCb === 'function' ? encodingOrCb : cb) as never,
        );
      }

      try {
        const result = mirror.convert(fullUrl, html);
        res.setHeader('content-type', 'text/markdown; charset=utf-8');
        res.setHeader('content-length', Buffer.byteLength(result.markdown, 'utf8'));
        res.removeHeader('etag');
        if (options.headers?.contentSignal !== false) {
          res.setHeader(
            'content-signal',
            formatContentSignal(options.headers?.contentSignal),
          );
        }

        if (llmsTxtUrl && options.headers?.emitLinkHeader !== false) {
          res.setHeader(
            'link',
            appendLinkHeader(readHeader(res, 'link'), [
              `<${llmsTxtUrl}>; rel="describedby"; type="text/plain"`,
            ]),
          );
        }
        if (debugHeaders) {
          res.setHeader('x-refractmd', result.cacheStatus);
          res.setHeader('x-markdown-tokens', String(result.estimatedTokens));
        }

        return originalEnd(
          method === 'HEAD' ? undefined : result.markdown,
          'utf8',
          (typeof encodingOrCb === 'function' ? encodingOrCb : cb) as never,
        );
      } catch (err) {
        if (err instanceof HtmlSizeLimitError) {
          if (debugHeaders) res.setHeader('x-refractmd', 'skipped-too-large');
          return originalEnd(
            method === 'HEAD' ? undefined : html,
            'utf8',
            (typeof encodingOrCb === 'function' ? encodingOrCb : cb) as never,
          );
        }
        throw err;
      }
    }) as ServerResponse['end'];

    next();
  };
}
