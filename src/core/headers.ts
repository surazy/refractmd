import { escapeHtmlAttribute } from './entities';
import type { ContentSignalPolicy, HeaderInjectionOptions } from './types';

/**
 * Append a header token (default `Accept`) to an HTTP `Vary` header value
 * idempotently and case-insensitively.
 */
export function appendVaryHeader(
  existing: string | string[] | undefined | null,
  token = 'Accept',
): string {
  const parts: string[] = [];
  const seen = new Set<string>();

  const add = (raw: string): void => {
    for (const item of raw.split(',')) {
      const trimmed = item.trim();
      if (!trimmed) continue;
      const lower = trimmed.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        parts.push(trimmed);
      }
    }
  };

  if (Array.isArray(existing)) {
    for (const value of existing) add(value);
  } else if (typeof existing === 'string') {
    add(existing);
  }

  // `Vary: *` already matches every possible request header.
  if (seen.has('*')) {
    return '*';
  }

  add(token);
  return parts.join(', ');
}

/**
 * Append one or more RFC 8288 `Link` header entries idempotently.
 */
export function appendLinkHeader(
  existing: string | string[] | undefined | null,
  entries: string[],
): string {
  const parts: string[] = [];
  const seen = new Set<string>();

  const add = (raw: string): void => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      parts.push(trimmed);
    }
  };

  if (Array.isArray(existing)) {
    for (const val of existing) add(val);
  } else if (typeof existing === 'string' && existing.trim()) {
    add(existing);
  }

  for (const entry of entries) {
    add(entry);
  }

  return parts.join(', ');
}

/**
 * Derive a default Markdown twin URL from an HTML page URL or pathname.
 */
export function deriveMarkdownUrl(
  urlOrPath: string,
  style: 'parallel' | 'clean' = 'parallel',
): string {
  let pathname = urlOrPath;
  let search = '';
  let origin = '';

  if (urlOrPath.startsWith('http://') || urlOrPath.startsWith('https://')) {
    try {
      const parsed = new URL(urlOrPath);
      origin = parsed.origin;
      pathname = parsed.pathname;
      search = parsed.search;
    } catch {
      // fall through with raw string
    }
  } else {
    const hashIdx = urlOrPath.indexOf('#');
    const withoutHash = hashIdx === -1 ? urlOrPath : urlOrPath.slice(0, hashIdx);
    const qIdx = withoutHash.indexOf('?');
    if (qIdx !== -1) {
      pathname = withoutHash.slice(0, qIdx);
      search = withoutHash.slice(qIdx);
    } else {
      pathname = withoutHash;
    }
  }

  let mdPath: string;
  if (pathname.endsWith('.md')) {
    mdPath = pathname;
  } else if (pathname.endsWith('.html') || pathname.endsWith('.htm')) {
    mdPath = pathname.replace(/\.html?$/i, '.md');
  } else if (pathname === '' || pathname === '/') {
    mdPath = '/index.md';
  } else if (pathname.endsWith('/')) {
    mdPath = `${pathname}index.md`;
  } else {
    mdPath = style === 'clean' ? `${pathname}.md` : `${pathname}/index.md`;
  }

  return `${origin}${mdPath}${search}`;
}

/**
 * Build standard HTML discovery `<link>` tags for a Markdown twin and optional `llms.txt`.
 */
export function buildHeadDiscoveryTags(
  options: Pick<HeaderInjectionOptions, 'markdownUrl' | 'title' | 'llmsTxtUrl'>,
): string[] {
  const tags: string[] = [];

  if (options.markdownUrl) {
    const href = escapeHtmlAttribute(options.markdownUrl);
    const titleAttr = options.title
      ? ` title="${escapeHtmlAttribute(options.title)}"`
      : '';
    tags.push(`<link rel="alternate" type="text/markdown" href="${href}"${titleAttr}>`);
  }

  if (options.llmsTxtUrl) {
    const href = escapeHtmlAttribute(options.llmsTxtUrl);
    tags.push(`<link rel="describedby" type="text/plain" href="${href}">`);
  }

  return tags;
}

const EXISTING_MARKDOWN_LINK_RE =
  /<link\b[^>]*\brel\s*=\s*["']?alternate["']?[^>]*\btype\s*=\s*["']?text\/markdown["']?[^>]*>/i;
const EXISTING_MARKDOWN_LINK_RE_ALT =
  /<link\b[^>]*\btype\s*=\s*["']?text\/markdown["']?[^>]*\brel\s*=\s*["']?alternate["']?[^>]*>/i;
const EXISTING_LLMS_LINK_RE =
  /<link\b[^>]*\brel\s*=\s*["']?describedby["']?[^>]*\bhref\s*=\s*["']?[^"']*llms\.txt["']?[^>]*>/i;

/**
 * Inject `<link rel="alternate" type="text/markdown" href="...">` (and optionally
 * `<link rel="describedby" type="text/plain" href="/llms.txt">`) into the HTML `<head>`.
 * Idempotent: skips tags that are already present.
 */
export function injectMarkdownLink(
  html: string,
  markdownUrl: string,
  options: Omit<HeaderInjectionOptions, 'markdownUrl' | 'injectHeadLink'> = {},
): string {
  const hasMdLink =
    EXISTING_MARKDOWN_LINK_RE.test(html) || EXISTING_MARKDOWN_LINK_RE_ALT.test(html);
  const hasLlmsLink = Boolean(
    options.llmsTxtUrl && EXISTING_LLMS_LINK_RE.test(html),
  );

  const tags = buildHeadDiscoveryTags({
    markdownUrl: hasMdLink ? undefined : markdownUrl,
    title: options.title,
    llmsTxtUrl: hasLlmsLink ? undefined : options.llmsTxtUrl,
  });

  if (tags.length === 0) return html;

  const snippet = tags.join('\n  ');

  // Prefer inserting immediately before </head>
  const closeHeadMatch = html.match(/<\/head\s*>/i);
  if (closeHeadMatch?.index !== undefined) {
    const idx = closeHeadMatch.index;
    return `${html.slice(0, idx)}  ${snippet}\n${html.slice(idx)}`;
  }

  // Fallback: insert right after opening <head ...>
  const openHeadMatch = html.match(/<head\b[^>]*>/i);
  if (openHeadMatch?.index !== undefined) {
    const idx = openHeadMatch.index + openHeadMatch[0].length;
    return `${html.slice(0, idx)}\n  ${snippet}${html.slice(idx)}`;
  }

  return html;
}

/**
 * Mutate a Web `Headers` instance to append `Vary: Accept` and optional `Link`
 * discovery headers for the Markdown twin and `/llms.txt`.
 */
export function applyVaryAndLinkHeaders(
  headers: Headers,
  options: HeaderInjectionOptions = {},
): Headers {
  headers.set('vary', appendVaryHeader(headers.get('vary'), 'Accept'));

  if (options.emitLinkHeader !== false) {
    const linkEntries: string[] = [];
    if (options.markdownUrl) {
      linkEntries.push(
        `<${options.markdownUrl}>; rel="alternate"; type="text/markdown"`,
      );
    }
    if (options.llmsTxtUrl) {
      linkEntries.push(
        `<${options.llmsTxtUrl}>; rel="describedby"; type="text/plain"`,
      );
    }
    if (linkEntries.length > 0) {
      headers.set('link', appendLinkHeader(headers.get('link'), linkEntries));
    }
  }

  return headers;
}

/**
 * Build a deterministic weak HTTP ETag from a semantic content hash.
 */
export function buildWeakEtag(hash: string): string {
  const clean = hash.replace(/^W\//i, '').replace(/^"|"$/g, '');
  return `W/"${clean}"`;
}

/**
 * Evaluate an HTTP `If-None-Match` header against a target ETag using weak comparison
 * (RFC 9110 §13.1.2).
 */
export function matchesIfNoneMatch(
  ifNoneMatch: string | string[] | undefined | null,
  etag: string | undefined,
): boolean {
  if (!ifNoneMatch || !etag) return false;
  const raw = Array.isArray(ifNoneMatch) ? ifNoneMatch.join(', ') : ifNoneMatch;
  const target = etag.replace(/^W\//i, '').trim();

  for (const part of raw.split(',')) {
    const candidate = part.trim();
    if (!candidate) continue;
    if (candidate === '*') return true;
    if (candidate.replace(/^W\//i, '').trim() === target) {
      return true;
    }
  }
  return false;
}

/**
 * Format a Cloudflare Content-Signal usage policy header string.
 * @example formatContentSignal({ aiTrain: false, search: true, aiInput: true })
 * // => "ai-train=no, search=yes, ai-input=yes"
 */
export function formatContentSignal(
  policy: ContentSignalPolicy | string = {},
): string {
  if (typeof policy === 'string') {
    return policy.trim();
  }
  const aiTrain = policy.aiTrain === false ? 'no' : 'yes';
  const search = policy.search === false ? 'no' : 'yes';
  const aiInput = policy.aiInput === false ? 'no' : 'yes';
  return `ai-train=${aiTrain}, search=${search}, ai-input=${aiInput}`;
}

/**
 * Strip a trailing `.md` twin extension back to its HTML route pathname.
 * @example stripMarkdownExtension('/pricing.md') // => '/pricing'
 * @example stripMarkdownExtension('/index.md') // => '/'
 * @example stripMarkdownExtension('/docs/intro/index.md') // => '/docs/intro/'
 */
export function stripMarkdownExtension(urlOrPath: string): string {
  let pathname = urlOrPath;
  let search = '';
  let origin = '';

  if (urlOrPath.startsWith('http://') || urlOrPath.startsWith('https://')) {
    try {
      const parsed = new URL(urlOrPath);
      origin = parsed.origin;
      pathname = parsed.pathname;
      search = parsed.search;
    } catch {
      return urlOrPath;
    }
  } else {
    const qIdx = urlOrPath.indexOf('?');
    if (qIdx !== -1) {
      pathname = urlOrPath.slice(0, qIdx);
      search = urlOrPath.slice(qIdx);
    }
  }

  if (!pathname.toLowerCase().endsWith('.md')) {
    return urlOrPath;
  }

  let stripped = pathname.slice(0, -3);
  if (stripped === '' || stripped === '/index') {
    stripped = '/';
  } else if (stripped.endsWith('/index')) {
    stripped = stripped.slice(0, -5) || '/';
  }

  return `${origin}${stripped}${search}`;
}

/**
 * Build standard HTTP response headers for a transformed Markdown response.
 */
export function buildMarkdownResponseHeaders(
  existing?: Headers,
  meta?: {
    estimatedTokens?: number;
    cacheStatus?: 'hit' | 'stale' | 'miss';
    llmsTxtUrl?: string;
    etag?: string;
    truncated?: boolean;
    contentSignal?: ContentSignalPolicy | string | false;
  },
): Headers {
  const headers = existing ? new Headers(existing) : new Headers();
  headers.set('content-type', 'text/markdown; charset=utf-8');
  headers.set('vary', appendVaryHeader(headers.get('vary'), 'Accept'));
  headers.delete('content-encoding');
  headers.delete('content-length');
  if (meta?.etag) {
    headers.set('etag', meta.etag);
  } else {
    headers.delete('etag');
  }

  if (meta?.estimatedTokens !== undefined) {
    headers.set('x-markdown-tokens', String(meta.estimatedTokens));
  }
  if (meta?.cacheStatus) {
    headers.set('x-ai-mirror', meta.cacheStatus);
  }
  if (meta?.truncated) {
    headers.set('x-markdown-truncated', '1');
  }
  if (meta?.contentSignal !== false && meta?.contentSignal !== undefined) {
    headers.set('content-signal', formatContentSignal(meta.contentSignal));
  }
  if (meta?.llmsTxtUrl) {
    headers.set(
      'link',
      appendLinkHeader(headers.get('link'), [
        `<${meta.llmsTxtUrl}>; rel="describedby"; type="text/plain"`,
      ]),
    );
  }

  return headers;
}
