import { createCache, generateCacheKey, type LRUCache } from './cache';
import { detectAiClient } from './detector';
import { deriveMarkdownUrl, injectMarkdownLink } from './headers';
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
}

export interface AIMirror {
  /** Detect whether an incoming request should receive Markdown. */
  detect(headers: HeaderMap | undefined | null, url?: string): DetectionResult;
  /** Convert HTML to Markdown with optional LRU/SWR caching keyed by URL + content hash. */
  convert(url: string, html: string): MirrorConvertResult;
  /** Inject `<link rel="alternate" type="text/markdown" ...>` into an HTML response body. */
  injectHead(
    html: string,
    url: string,
    title?: string,
    llmsTxtUrl?: string,
  ): string;
  /** Underlying cache instance, if caching is enabled. */
  readonly cache: LRUCache<TransformResult> | undefined;
  /** Resolved options. */
  readonly options: MirrorOptions;
}

/**
 * Create a reusable `ai-mirror` instance combining detection, transformation,
 * caching, and discovery link injection.
 */
export function createMirror(options: MirrorOptions = {}): AIMirror {
  const cache =
    options.cache === false ? undefined : createCache<TransformResult>(options.cache);

  return {
    options,
    cache,

    detect(headers, url) {
      return detectAiClient(headers, options.detector, url);
    },

    convert(url, html) {
      const transformOpts = options.transform?.baseUrl
        ? options.transform
        : {
            ...options.transform,
            baseUrl:
              url.startsWith('http://') || url.startsWith('https://')
                ? url
                : options.transform?.baseUrl,
          };

      if (!cache) {
        const result = transformHtml(html, transformOpts);
        return { ...result, cacheStatus: 'miss' };
      }

      const key = generateCacheKey(url, html);
      const { value, status } = cache.getOrSetSync(key, () =>
        transformHtml(html, transformOpts),
      );
      return { ...value, cacheStatus: status };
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
  };
}
