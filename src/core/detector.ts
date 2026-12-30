import type { DetectionResult, DetectorOptions, HeaderMap } from './types';

/**
 * Built-in list of well-known AI crawlers, LLM fetchers, and agent browsers.
 * Matching is case-insensitive substring comparison.
 */
export const DEFAULT_AI_USER_AGENTS: readonly string[] = [
  // OpenAI
  'GPTBot',
  'ChatGPT-User',
  'OAI-SearchBot',
  // Anthropic
  'ClaudeBot',
  'Claude-Web',
  'anthropic-ai',
  // Perplexity
  'PerplexityBot',
  'Perplexity-User',
  // ByteDance
  'Bytespider',
  // Google AI
  'Google-Extended',
  // Apple AI
  'Applebot-Extended',
  // Common Crawl
  'CCBot',
  // Meta AI
  'FacebookBot',
  'Meta-ExternalAgent',
  'Meta-ExternalFetcher',
  // Cohere
  'cohere-ai',
  'cohere-training-data-crawler',
  // Amazon
  'Amazonbot',
  // DuckDuckGo AI
  'DuckAssistBot',
  // You.com
  'YouBot',
  // Mistral
  'MistralAI-User',
  // Allen AI
  'AI2Bot',
  'Ai2Bot-Dolma',
  // Others
  'Diffbot',
  'ImagesiftBot',
  'Omgilibot',
  'Omgili',
  'Timpibot',
  'Webzio-Extended',
  'Kangaroo Bot',
  'Scrapy',
];

/**
 * Read a header value case-insensitively from Web `Headers` or a plain header map.
 */
export function getHeaderValue(
  headers: HeaderMap | undefined | null,
  name: string,
): string | undefined {
  if (!headers) return undefined;

  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    return headers.get(name) ?? undefined;
  }

  // Also support duck-typed Headers objects across realms / Edge polyfills
  if (typeof (headers as Headers).get === 'function') {
    const val = (headers as Headers).get(name);
    return val ?? undefined;
  }

  const record = headers as Record<string, string | string[] | undefined>;
  const target = name.toLowerCase();

  if (target in record) {
    const direct = record[target];
    return Array.isArray(direct) ? direct.join(', ') : direct;
  }

  for (const [key, value] of Object.entries(record)) {
    if (key.toLowerCase() === target) {
      return Array.isArray(value) ? value.join(', ') : value;
    }
  }

  return undefined;
}

interface ParsedMediaRange {
  type: string;
  q: number;
}

function parseAcceptHeader(accept: string): ParsedMediaRange[] {
  const ranges: ParsedMediaRange[] = [];

  for (const rawPart of accept.split(',')) {
    const part = rawPart.trim();
    if (!part) continue;

    const segments = part.split(';');
    const type = segments[0]?.trim().toLowerCase() ?? '';
    if (!type) continue;

    let q = 1;
    for (let i = 1; i < segments.length; i++) {
      const param = segments[i]?.trim().toLowerCase() ?? '';
      if (param.startsWith('q=')) {
        const parsed = Number.parseFloat(param.slice(2));
        if (Number.isFinite(parsed)) {
          q = Math.max(0, Math.min(1, parsed));
        }
        break;
      }
    }

    ranges.push({ type, q });
  }

  return ranges;
}

function matchesAcceptMarkdown(
  accept: string | undefined,
  requireHigherQuality: boolean,
): boolean {
  if (!accept) return false;

  const ranges = parseAcceptHeader(accept);
  let markdownQ = -1;
  let htmlQ = -1;

  for (const range of ranges) {
    if (range.type === 'text/markdown' || range.type === 'text/x-markdown') {
      markdownQ = Math.max(markdownQ, range.q);
    } else if (
      range.type === 'text/html' ||
      range.type === 'application/xhtml+xml'
    ) {
      htmlQ = Math.max(htmlQ, range.q);
    }
  }

  if (markdownQ <= 0) return false;
  if (requireHigherQuality && htmlQ >= 0 && markdownQ < htmlQ) {
    return false;
  }

  return true;
}

function matchPattern(
  userAgent: string,
  userAgentLower: string,
  pattern: string | RegExp,
): boolean {
  if (typeof pattern === 'string') {
    return userAgentLower.includes(pattern.toLowerCase());
  }
  return pattern.test(userAgent);
}

function isExcludedPath(
  pathname: string,
  excludePaths: Array<string | RegExp> | undefined,
): boolean {
  if (!excludePaths || excludePaths.length === 0) return false;
  for (const pattern of excludePaths) {
    if (typeof pattern === 'string') {
      if (pathname.startsWith(pattern)) return true;
    } else if (pattern.test(pathname)) {
      return true;
    }
  }
  return false;
}

function extractPathnameAndSearch(urlOrPath: string): {
  pathname: string;
  searchParams: URLSearchParams;
} {
  try {
    const parsed = urlOrPath.startsWith('http://') || urlOrPath.startsWith('https://')
      ? new URL(urlOrPath)
      : new URL(urlOrPath, 'http://localhost');
    return { pathname: parsed.pathname, searchParams: parsed.searchParams };
  } catch {
    const qIdx = urlOrPath.indexOf('?');
    return {
      pathname: qIdx === -1 ? urlOrPath : urlOrPath.slice(0, qIdx),
      searchParams: new URLSearchParams(qIdx === -1 ? '' : urlOrPath.slice(qIdx + 1)),
    };
  }
}

/**
 * Detect whether an incoming request should receive the AI-friendly Markdown twin.
 * Checks optional query override, `Accept: text/markdown` header, and known AI User-Agents.
 */
export function detectAiClient(
  headers: HeaderMap | undefined | null,
  options: DetectorOptions = {},
  url?: string,
): DetectionResult {
  const {
    checkAcceptHeader = true,
    checkMarkdownExtension = true,
    requireHigherQuality = false,
    checkUserAgent = true,
    includeDefaultUserAgents = true,
    customUserAgents = [],
    excludeUserAgents = [],
    queryOverride,
    excludePaths,
  } = options;

  if (url) {
    const { pathname, searchParams } = extractPathnameAndSearch(url);
    if (isExcludedPath(pathname, excludePaths)) {
      return { matched: false };
    }
    if (
      queryOverride &&
      searchParams.get(queryOverride.param) === queryOverride.value
    ) {
      return { matched: true, reason: 'query-param' };
    }
    if (
      checkMarkdownExtension &&
      pathname.toLowerCase().endsWith('.md') &&
      pathname.length > 3
    ) {
      return { matched: true, reason: 'markdown-extension' };
    }
  }

  // 1. Content negotiation: Accept: text/markdown
  if (checkAcceptHeader) {
    const accept = getHeaderValue(headers, 'accept');
    if (matchesAcceptMarkdown(accept, requireHigherQuality)) {
      return { matched: true, reason: 'accept-header' };
    }
  }

  // 2. Known AI User-Agent detection
  if (checkUserAgent) {
    const userAgent = getHeaderValue(headers, 'user-agent');
    if (userAgent) {
      const userAgentLower = userAgent.toLowerCase();

      for (const excluded of excludeUserAgents) {
        if (matchPattern(userAgent, userAgentLower, excluded)) {
          return { matched: false };
        }
      }

      const patterns: Array<string | RegExp> = includeDefaultUserAgents
        ? [...DEFAULT_AI_USER_AGENTS, ...customUserAgents]
        : [...customUserAgents];

      for (const pattern of patterns) {
        if (matchPattern(userAgent, userAgentLower, pattern)) {
          return {
            matched: true,
            reason: 'user-agent',
            matchedAgent:
              typeof pattern === 'string' ? pattern : pattern.source,
          };
        }
      }
    }
  }

  return { matched: false };
}

/**
 * Async variant of {@link detectAiClient} that runs `options.verifyBot` when configured
 * to validate bot User-Agents against IP allowlists, reverse DNS, or signed headers.
 */
export async function detectAiClientAsync(
  headers: HeaderMap | undefined | null,
  options: DetectorOptions = {},
  url?: string,
): Promise<DetectionResult> {
  const result = detectAiClient(headers, options, url);
  if (!result.matched || result.reason !== 'user-agent' || !options.verifyBot) {
    return result;
  }

  const userAgent = getHeaderValue(headers, 'user-agent') ?? '';
  const verified = await options.verifyBot({
    headers,
    userAgent,
    matchedAgent: result.matchedAgent ?? userAgent,
    url,
  });

  if (!verified) {
    return { matched: false, verified: false, matchedAgent: result.matchedAgent };
  }

  return { ...result, verified: true };
}

/**
 * Boolean convenience wrapper around {@link detectAiClient}.
 */
export function shouldServeMarkdown(
  headers: HeaderMap | undefined | null,
  options: DetectorOptions = {},
  url?: string,
): boolean {
  return detectAiClient(headers, options, url).matched;
}
