import type { FastifyInstance, FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import {
  appendLinkHeader,
  appendVaryHeader,
  buildWeakEtag,
  createMirror,
  createStatsCollector,
  deriveMarkdownUrl,
  estimateTokens,
  formatContentSignal,
  generateActionsManifest,
  generateLlmsFullTxt,
  generateLlmsTxt,
  generateRobotsTxt,
  HtmlSizeLimitError,
  matchesIfNoneMatch,
  stripMarkdownExtension,
  type ActionsManifestConfig,
  type RefractMD,
  type ExtendedMirrorOptions,
  type LlmsConfig,
  type RobotsTxtOptions,
  type StatsCollector,
} from '../core/index';

export interface FastifyLlmsOptions {
  /** Static {@link LlmsConfig} or async loader invoked when `/llms.txt` or `/llms-full.txt` is requested. */
  config: LlmsConfig | (() => LlmsConfig | Promise<LlmsConfig>);
  /** Route path for `/llms.txt`. @default '/llms.txt' */
  path?: string;
  /** Route path for `/llms-full.txt`. Set to `false` to disable. @default '/llms-full.txt' */
  fullPath?: string | false;
  /** `Cache-Control` header value for generated llms files. @default 'public, max-age=3600' */
  cacheControl?: string;
}

export interface FastifyRefractMDOptions extends ExtendedMirrorOptions {
  /** Existing {@link RefractMD} instance to reuse (optional). */
  mirror?: RefractMD;
  /** Base origin URL used for resolving relative links when `request.hostname` is unavailable. */
  siteUrl?: string;
  /** Append `Vary: Accept` and inject `<link rel="alternate">` into normal HTML responses. @default true */
  injectHtmlHeaders?: boolean;
  /** Include `X-RefractMD`, `X-Markdown-Tokens`, and `ETag` headers. @default true */
  debugHeaders?: boolean;
  /** Style used when deriving the `<link rel="alternate">` Markdown URL. @default 'parallel' */
  markdownUrlStyle?: 'parallel' | 'clean';
  /** Optional configuration to automatically register `/llms.txt` and `/llms-full.txt` routes. */
  llms?: FastifyLlmsOptions;
  /** Optional configuration to automatically register an `/actions.json` manifest route. */
  actions?: {
    config: ActionsManifestConfig | (() => ActionsManifestConfig | Promise<ActionsManifestConfig>);
    path?: string;
    cacheControl?: string;
  };
  /** Optional configuration to automatically register an AI-aware `/robots.txt` route. */
  robots?: RobotsTxtOptions & { path?: string; cacheControl?: string };
  /**
   * Expose telemetry stats JSON endpoint (e.g. `true` mounts `/_refractmd/stats`,
   * or pass a custom path string).
   */
  statsEndpoint?: boolean | string;
  /** Optional hook invoked whenever a Markdown response is served. */
  onTransform?: (info: {
    url: string;
    reason?: 'accept-header' | 'user-agent' | 'query-param' | 'markdown-extension';
    matchedAgent?: string;
    cacheStatus: 'hit' | 'stale' | 'miss';
    estimatedTokens: number;
    notModified?: boolean;
  }) => void;
}

function isReadableStream(value: unknown): value is AsyncIterable<Uint8Array | string> {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as AsyncIterable<unknown>)[Symbol.asyncIterator] === 'function'
  );
}

async function payloadToString(payload: unknown): Promise<string | undefined> {
  if (typeof payload === 'string') return payload;
  if (Buffer.isBuffer(payload)) return payload.toString('utf8');
  if (payload instanceof Uint8Array) {
    return Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength).toString('utf8');
  }
  if (isReadableStream(payload)) {
    const chunks: Buffer[] = [];
    for await (const chunk of payload) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk));
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  return undefined;
}

function resolveRequestUrl(request: FastifyRequest, siteUrl?: string): string {
  const rawUrl = request.url || '/';
  if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
    return rawUrl;
  }
  if (siteUrl) {
    try {
      return new URL(rawUrl, siteUrl).toString();
    } catch {
      return rawUrl;
    }
  }
  const protoHeader = request.headers['x-forwarded-proto'];
  const proto =
    (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader)?.split(',')[0]?.trim() ||
    request.protocol ||
    'http';
  const host = request.headers.host;
  if (host) {
    return `${proto}://${host}${rawUrl}`;
  }
  return rawUrl;
}

function isHtmlContentType(reply: FastifyReply): boolean {
  const raw = reply.getHeader('content-type');
  if (!raw) return false;
  const value = Array.isArray(raw) ? raw.join(', ') : String(raw);
  return value.toLowerCase().includes('text/html');
}

function normalizeHeaderString(value: unknown): string | string[] | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(String);
  return undefined;
}

/**
 * Fastify plugin that intercepts `200` HTML responses and serves clean Agentic Markdown
 * twins (with LRU+SWR caching, weak `ETag` / `304`, telemetry, route rules, and
 * optional `/llms.txt`, `/llms-full.txt`, `/actions.json`, `/robots.txt`, and stats routes).
 */
const fastifyRefractMDPlugin: FastifyPluginAsync<FastifyRefractMDOptions> = async (
  fastify: FastifyInstance,
  options: FastifyRefractMDOptions = {},
) => {
  const stats: StatsCollector | undefined =
    options.stats ?? (options.statsEndpoint ? createStatsCollector() : undefined);
  const mirror = options.mirror ?? createMirror({ ...options, stats });
  const injectHtmlHeaders = options.injectHtmlHeaders ?? true;
  const debugHeaders = options.debugHeaders ?? true;
  const markdownUrlStyle = options.markdownUrlStyle ?? 'parallel';
  const llmsTxtUrl =
    options.headers?.llmsTxtUrl ?? (options.llms ? (options.llms.path ?? '/llms.txt') : undefined);

  if (options.llms) {
    const llmsOpts = options.llms;
    const llmsPath = llmsOpts.path ?? '/llms.txt';
    const fullPath = llmsOpts.fullPath === false ? undefined : (llmsOpts.fullPath ?? '/llms-full.txt');
    const cacheControl = llmsOpts.cacheControl ?? 'public, max-age=3600';

    const loadConfig = async (): Promise<LlmsConfig> =>
      typeof llmsOpts.config === 'function' ? llmsOpts.config() : llmsOpts.config;

    fastify.get(llmsPath, async (_req, reply) => {
      const cfg = await loadConfig();
      const body = generateLlmsTxt(cfg);
      return reply
        .code(200)
        .header('content-type', 'text/plain; charset=utf-8')
        .header('cache-control', cacheControl)
        .send(body);
    });

    if (fullPath) {
      fastify.get(fullPath, async (_req, reply) => {
        const cfg = await loadConfig();
        const body = generateLlmsFullTxt(cfg);
        return reply
          .code(200)
          .header('content-type', 'text/markdown; charset=utf-8')
          .header('cache-control', cacheControl)
          .send(body);
      });
    }
  }

  if (options.actions) {
    const actionsOpts = options.actions;
    const actionsPath = actionsOpts.path ?? '/actions.json';
    const cacheControl = actionsOpts.cacheControl ?? 'public, max-age=3600';

    fastify.get(actionsPath, async (_req, reply) => {
      const cfg =
        typeof actionsOpts.config === 'function'
          ? await actionsOpts.config()
          : actionsOpts.config;
      const manifest = generateActionsManifest(cfg);
      return reply
        .code(200)
        .header('content-type', 'application/json; charset=utf-8')
        .header('cache-control', cacheControl)
        .send(manifest);
    });
  }

  if (options.robots) {
    const robotsOpts = options.robots;
    const robotsPath = robotsOpts.path ?? '/robots.txt';
    const cacheControl = robotsOpts.cacheControl ?? 'public, max-age=3600';
    const robotsTxt = generateRobotsTxt(robotsOpts);

    fastify.get(robotsPath, async (_req, reply) => {
      return reply
        .code(200)
        .header('content-type', 'text/plain; charset=utf-8')
        .header('cache-control', cacheControl)
        .send(robotsTxt);
    });
  }

  if (options.statsEndpoint && stats) {
    const statsPath =
      typeof options.statsEndpoint === 'string'
        ? options.statsEndpoint
        : '/_refractmd/stats';
    fastify.get(statsPath, async (_req, reply) => {
      return reply
        .code(200)
        .header('content-type', 'application/json; charset=utf-8')
        .header('cache-control', 'no-store')
        .send(stats.snapshot());
    });
  }

  fastify.addHook(
    'onSend',
    async (request: FastifyRequest, reply: FastifyReply, payload: unknown) => {
      const method = request.method.toUpperCase();
      if (method !== 'GET' && method !== 'HEAD') {
        return payload;
      }

      if (reply.statusCode !== 200 || !isHtmlContentType(reply)) {
        return payload;
      }

      const contentEncoding = reply.getHeader('content-encoding');
      if (contentEncoding) {
        return payload;
      }

      const fullUrl = resolveRequestUrl(request, options.siteUrl);
      const detection = await mirror.detectAsync(request.headers, request.url);

      const existingVary = normalizeHeaderString(reply.getHeader('vary'));
      reply.header('vary', appendVaryHeader(existingVary, 'Accept'));

      if (!detection.matched) {
        stats?.record({ url: fullUrl, matched: false });

        if (!injectHtmlHeaders) {
          return payload;
        }

        const markdownUrl = deriveMarkdownUrl(request.url || '/', markdownUrlStyle);
        if (options.headers?.emitLinkHeader !== false) {
          const linkEntries = [
            `<${markdownUrl}>; rel="alternate"; type="text/markdown"`,
          ];
          if (llmsTxtUrl) {
            linkEntries.push(
              `<${llmsTxtUrl}>; rel="describedby"; type="text/plain"`,
            );
          }
          const existingLink = normalizeHeaderString(reply.getHeader('link'));
          reply.header('link', appendLinkHeader(existingLink, linkEntries));
        }

        if (
          method === 'GET' &&
          options.headers?.injectHeadLink !== false &&
          (typeof payload === 'string' || Buffer.isBuffer(payload) || payload instanceof Uint8Array)
        ) {
          const html = await payloadToString(payload);
          if (html !== undefined) {
            const injected = mirror.injectHead(html, request.url || '/', undefined, llmsTxtUrl);
            if (injected !== html) {
              reply.header('content-length', Buffer.byteLength(injected, 'utf8'));
              reply.removeHeader('etag');
              return injected;
            }
          }
        }

        return payload;
      }

      const html = await payloadToString(payload);
      if (html === undefined) {
        return payload;
      }

      let result;
      try {
        result = mirror.convert(fullUrl, html);
      } catch (err) {
        if (err instanceof HtmlSizeLimitError) {
          if (debugHeaders) {
            reply.header('x-refractmd', 'skipped-too-large');
          }
          return payload;
        }
        throw err;
      }

      const etag = buildWeakEtag(result.semanticHash);
      reply.header('etag', etag);

      if (options.headers?.contentSignal !== false) {
        reply.header(
          'content-signal',
          formatContentSignal(options.headers?.contentSignal),
        );
      }

      if (llmsTxtUrl && options.headers?.emitLinkHeader !== false) {
        const existingLink = normalizeHeaderString(reply.getHeader('link'));
        reply.header(
          'link',
          appendLinkHeader(existingLink, [
            `<${llmsTxtUrl}>; rel="describedby"; type="text/plain"`,
          ]),
        );
      }

      if (debugHeaders) {
        reply.header('x-refractmd', result.cacheStatus);
        reply.header('x-markdown-tokens', String(result.estimatedTokens));
        if (result.truncated) {
          reply.header('x-markdown-truncated', '1');
        }
      }

      if (matchesIfNoneMatch(request.headers['if-none-match'], etag)) {
        reply.code(304);
        reply.removeHeader('content-length');
        stats?.record({
          url: fullUrl,
          matched: true,
          reason: detection.reason,
          agent: detection.matchedAgent,
          cacheStatus: result.cacheStatus,
          notModified: true,
        });
        options.onTransform?.({
          url: fullUrl,
          reason: detection.reason,
          matchedAgent: detection.matchedAgent,
          cacheStatus: result.cacheStatus,
          estimatedTokens: result.estimatedTokens,
          notModified: true,
        });
        return '';
      }

      reply.header('content-type', 'text/markdown; charset=utf-8');
      reply.header('content-length', Buffer.byteLength(result.markdown, 'utf8'));

      const htmlBytes = Buffer.byteLength(html, 'utf8');
      const mdBytes = Buffer.byteLength(result.markdown, 'utf8');
      const tokensSaved = Math.max(0, estimateTokens(html) - result.estimatedTokens);

      stats?.record({
        url: fullUrl,
        matched: true,
        reason: detection.reason,
        agent: detection.matchedAgent,
        cacheStatus: result.cacheStatus,
        htmlBytes,
        markdownBytes: mdBytes,
        tokensSaved,
      });

      options.onTransform?.({
        url: fullUrl,
        reason: detection.reason,
        matchedAgent: detection.matchedAgent,
        cacheStatus: result.cacheStatus,
        estimatedTokens: result.estimatedTokens,
      });

      if (method === 'HEAD') {
        return '';
      }

      return result.markdown;
    },
  );
};

const pluginWithMeta = Object.assign(fastifyRefractMDPlugin, {
  [Symbol.for('skip-override')]: true,
  [Symbol.for('fastify.display-name')]: 'refractmd',
  [Symbol.for('plugin-meta')]: {
    fastify: '>=4.0.0',
    name: 'refractmd',
  },
});

export const refractMdPlugin = pluginWithMeta;

/**
 * Helper for `Fastify({ rewriteUrl: createMarkdownRewriteUrl() })` that maps
 * Vercel-style `.md` extension URLs (e.g. `GET /pricing.md`) onto the underlying
 * HTML route while tagging the URL with `?__refractmd_md=1` or relying on
 * `Accept: text/markdown` detection.
 */
export function createMarkdownRewriteUrl(options: { excludePrefixes?: string[] } = {}) {
  const excluded = options.excludePrefixes ?? ['/api/', '/_refractmd/'];
  return (req: { url?: string; headers?: Record<string, string | string[] | undefined> }): string => {
    const raw = req.url ?? '/';
    const qIdx = raw.indexOf('?');
    const pathname = qIdx === -1 ? raw : raw.slice(0, qIdx);
    if (
      pathname.toLowerCase().endsWith('.md') &&
      pathname.length > 3 &&
      !excluded.some((prefix) => pathname.startsWith(prefix))
    ) {
      // Hint downstream detector so /pricing.md always renders Markdown even without Accept header
      if (req.headers) {
        const existing = req.headers.accept;
        const acceptStr = Array.isArray(existing) ? existing.join(', ') : (existing ?? '');
        if (!acceptStr.toLowerCase().includes('text/markdown')) {
          req.headers.accept = acceptStr ? `text/markdown, ${acceptStr}` : 'text/markdown';
        }
      }
      return stripMarkdownExtension(raw);
    }
    return raw;
  };
}
