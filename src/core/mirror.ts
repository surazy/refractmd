import { createCache, generateCacheKey, type LRUCache } from './cache';
import { detectAiClient, detectAiClientAsync } from './detector';
import { deriveMarkdownUrl, injectMarkdownLink } from './headers';
import { matchRouteRule, type RouteRule } from './rules';
import { createStatsCollector, type StatsCollector } from './telemetry';
import { transformHtml } from './transformer';
import type {
  CacheStatus,
  DetectionResult,
  HeaderMap,
  MirrorOptions,
  TransformResult,
} from './types';

export interface MirrorConvertResult extends TransformResult {
  cacheStatus: CacheStatus;
  routeDisabled?: boolean;
}

export interface ExtendedMirrorOptions extends MirrorOptions {
  /** Per-route rule overrides (exact path, glob, or RegExp). */
  routes?: RouteRule[];
  /** Optional telemetry stats collector instance. */
  stats?: StatsCollector;
}

export interface WarmResult {
  url: string;
  ok: boolean;
  cacheStatus?: CacheStatus;
  estimatedTokens?: number;
  error?: string;
}

export interface RefractMD {
  /** Detect whether an incoming request should receive Markdown. */
  detect(headers: HeaderMap | undefined | null, url?: string): DetectionResult;
  /** Async detection supporting `detector.verifyBot`. */
  detectAsync(headers: HeaderMap | undefined | null, url?: string): Promise<DetectionResult>;
  /** Convert HTML to Markdown with optional LRU/SWR caching and per-route rule overrides. */
  convert(url: string, html: string): MirrorConvertResult;
  /** Inject `<link rel="alternate" type="text/markdown" ...>` into an HTML response body. */
  injectHead(
    html: string,
    url: string,
    title?: string,
    llmsTxtUrl?: string,
  ): string;
  /** Find the first matching route rule for a URL or pathname. */
  matchRoute(url: string): RouteRule | undefined;
  /** Pre-warm the cache for a list of URLs with bounded concurrency. */
  warm(
    urls: string[],
    options?: {
      fetcher?: (url: string) => Promise<string>;
      concurrency?: number;
    },
  ): Promise<WarmResult[]>;
  /** Underlying cache instance, if caching is enabled. */
  readonly cache: LRUCache<TransformResult> | undefined;
  /** Optional stats collector instance. */
  readonly stats: StatsCollector | undefined;
  /** Resolved options. */
  readonly options: ExtendedMirrorOptions;
}

/**
 * Create a reusable `refractmd` instance combining detection, transformation,
 * caching, per-route rules, cache warming, telemetry, and discovery link injection.
 */
export function createMirror(options: ExtendedMirrorOptions = {}): RefractMD {
  const cache =
    options.cache === false ? undefined : createCache<TransformResult>(options.cache);
  const stats = options.stats;

  const resolveTransformOptions = (url: string, rule: RouteRule | undefined) => {
    const base = {
      ...options.transform,
      ...(rule?.transform ?? {}),
    };
    if (!base.baseUrl && (url.startsWith('http://') || url.startsWith('https://'))) {
      base.baseUrl = url;
    }
    return base;
  };

  return {
    options,
    cache,
    stats,

    matchRoute(url) {
      return matchRouteRule(url, options.routes);
    },

    detect(headers, url) {
      if (url && matchRouteRule(url, options.routes)?.disabled) {
        return { matched: false };
      }
      return detectAiClient(headers, options.detector, url);
    },

    async detectAsync(headers, url) {
      if (url && matchRouteRule(url, options.routes)?.disabled) {
        return { matched: false };
      }
      return detectAiClientAsync(headers, options.detector, url);
    },

    convert(url, html) {
      const rule = matchRouteRule(url, options.routes);
      const transformOpts = resolveTransformOptions(url, rule);

      if (!cache) {
        const result = transformHtml(html, transformOpts);
        return { ...result, cacheStatus: 'miss', routeDisabled: rule?.disabled };
      }

      const key = generateCacheKey(
        `${url}#${transformOpts.maxTokens ?? ''}:${transformOpts.agentic ?? ''}`,
        html,
      );
      const { value, status } = cache.getOrSetSync(
        key,
        () => transformHtml(html, transformOpts),
        rule?.cacheTtl,
      );
      return { ...value, cacheStatus: status, routeDisabled: rule?.disabled };
    },

    injectHead(html, url, title, llmsTxtUrl) {
      if (options.headers?.injectHeadLink === false) {
        return html;
      }
      const markdownUrl = deriveMarkdownUrl(url);
      return injectMarkdownLink(html, markdownUrl, {
        title: title ?? options.headers?.title,
        llmsTxtUrl: llmsTxtUrl ?? options.headers?.llmsTxtUrl,
      });
    },

    async warm(urls, warmOptions = {}) {
      const concurrency = Math.max(1, warmOptions.concurrency ?? 4);
      const fetcher =
        warmOptions.fetcher ??
        (async (target: string) => {
          const res = await fetch(target, { headers: { accept: 'text/html' } });
          if (!res.ok) {
            throw new Error(`HTTP ${res.status} ${res.statusText}`);
          }
          return res.text();
        });

      const results: WarmResult[] = [];
      let cursor = 0;

      const worker = async (): Promise<void> => {
        while (cursor < urls.length) {
          const idx = cursor++;
          const url = urls[idx]!;
          try {
            const html = await fetcher(url);
            const converted = this.convert(url, html);
            results[idx] = {
              url,
              ok: true,
              cacheStatus: converted.cacheStatus,
              estimatedTokens: converted.estimatedTokens,
            };
          } catch (err) {
            results[idx] = {
              url,
              ok: false,
              error: (err as Error).message,
            };
          }
        }
      };

      const workers = Array.from(
        { length: Math.min(concurrency, urls.length) },
        () => worker(),
      );
      await Promise.all(workers);
      return results;
    },
  };
}

export { createStatsCollector };
