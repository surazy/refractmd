import type { FastifyInstance, FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import {
  appendLinkHeader,
  appendVaryHeader,
  createMirror,
  deriveMarkdownUrl,
  generateActionsManifest,
  generateLlmsFullTxt,
  generateLlmsTxt,
  HtmlSizeLimitError,
  type ActionsManifestConfig,
  type AIMirror,
  type LlmsConfig,
  type MirrorOptions,
} from '../core/index';

export interface FastifyLlmsOptions {
  /**
   * Static {@link LlmsConfig} or async loader invoked when `/llms.txt` or `/llms-full.txt` is requested.
   */
  config: LlmsConfig | (() => LlmsConfig | Promise<LlmsConfig>);
  /**
   * Route path for `/llms.txt`.
   * @default '/llms.txt'
   */
  path?: string;
  /**
   * Route path for `/llms-full.txt`. Set to `false` to disable.
   * @default '/llms-full.txt'
   */
  fullPath?: string | false;
  /**
   * `Cache-Control` header value for generated llms files.
   * @default 'public, max-age=3600'
   */
  cacheControl?: string;
}

export interface FastifyAIMirrorOptions extends MirrorOptions {
  /**
   * Existing {@link AIMirror} instance to reuse (optional).
   */
  mirror?: AIMirror;
  /**
   * Base origin URL used for resolving relative links when `request.hostname` is unavailable.
   */
  siteUrl?: string;
  /**
   * Whether to append `Vary: Accept` and inject `<link rel="alternate" type="text/markdown">`
   * into normal HTML responses served to browsers.
   * @default true
   */
  injectHtmlHeaders?: boolean;
  /**
   * Whether to include `X-AI-Mirror` (`hit` | `stale` | `miss`) and `X-Markdown-Tokens` headers.
   * @default true
   */
  debugHeaders?: boolean;
  /**
   * Style used when deriving the `<link rel="alternate">` Markdown URL.
   * @default 'parallel'
   */
  markdownUrlStyle?: 'parallel' | 'clean';
  /**
   * Optional configuration to automatically register `/llms.txt` and `/llms-full.txt` routes.
   */
  llms?: FastifyLlmsOptions;
  /**
   * Optional configuration to automatically register an `/actions.json` manifest route.
   */
  actions?: {
    config: ActionsManifestConfig | (() => ActionsManifestConfig | Promise<ActionsManifestConfig>);
    path?: string;
    cacheControl?: string;
  };
  /**
   * Optional hook invoked whenever a Markdown response is served.
   */
  onTransform?: (info: {
    url: string;
    reason?: 'accept-header' | 'user-agent' | 'query-param';
    matchedAgent?: string;
    cacheStatus: 'hit' | 'stale' | 'miss';
    estimatedTokens: number;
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
 * Fastify plugin that intercepts `200` HTML responses and serves clean Markdown
 * twins when `Accept: text/markdown` or a known AI User-Agent is detected.
 */
const fastifyAIMirrorPlugin: FastifyPluginAsync<FastifyAIMirrorOptions> = async (
  fastify: FastifyInstance,
  options: FastifyAIMirrorOptions = {},
) => {
  const mirror = options.mirror ?? createMirror(options);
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

      // Skip already compressed HTML responses
      const contentEncoding = reply.getHeader('content-encoding');
      if (contentEncoding) {
        return payload;
      }

      const fullUrl = resolveRequestUrl(request, options.siteUrl);
      const detection = mirror.detect(request.headers, request.url);

      // Always vary on Accept for HTML responses so CDNs cache HTML and Markdown separately.
      const existingVary = normalizeHeaderString(reply.getHeader('vary'));
      reply.header('vary', appendVaryHeader(existingVary, 'Accept'));

      if (!detection.matched) {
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
            reply.header('x-ai-mirror', 'skipped-too-large');
          }
          return payload;
        }
        throw err;
      }

      reply.header('content-type', 'text/markdown; charset=utf-8');
      reply.header('content-length', Buffer.byteLength(result.markdown, 'utf8'));
      reply.removeHeader('etag');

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
        reply.header('x-ai-mirror', result.cacheStatus);
        reply.header('x-markdown-tokens', String(result.estimatedTokens));
      }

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

// Standard Fastify plugin metadata (avoids extra `fastify-plugin` dependency)
const pluginWithMeta = Object.assign(fastifyAIMirrorPlugin, {
  [Symbol.for('skip-override')]: true,
  [Symbol.for('fastify.display-name')]: 'ai-mirror',
  [Symbol.for('plugin-meta')]: {
    fastify: '>=4.0.0',
    name: 'ai-mirror',
  },
});

export const aiMirrorPlugin = pluginWithMeta;
