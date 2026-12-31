import { extractJsonLdSchemas } from './agentic';
import { getHeaderValue } from './detector';
import type { SitemapEntry } from './discovery';
import { escapeHtmlAttribute } from './entities';
import { deriveMarkdownUrl } from './headers';
import {
  findAllElements,
  findElement,
  getTextContent,
  parseHtml,
  type HtmlElementNode,
} from './parser';
import { estimateTokens, transformHtml } from './transformer';
import type { HeaderMap } from './types';

export interface FaqPair {
  question: string;
  answer: string;
}

export interface GenerateJsonLdOptions {
  /** Canonical page URL (falls back to `<link rel="canonical">`). */
  url?: string;
  /** Override primary Schema.org `@type` (e.g. `'TechArticle'`, `'Product'`, `'SoftwareApplication'`). */
  type?: string;
  /** Site name for the `WebSite` graph node. */
  siteName?: string;
  /** Author name (falls back to `<meta name="author">`). */
  author?: string;
  /** Optional author profile URL. */
  authorUrl?: string;
  /** Social/profile URLs for `sameAs` entity disambiguation. */
  sameAs?: string[];
  /** Override social preview image URL (falls back to `og:image`). */
  image?: string;
  /** Override modified ISO date (falls back to `article:modified_time` / `<time>`). */
  dateModified?: string;
  /** Override published ISO date (falls back to `article:published_time`). */
  datePublished?: string;
  /** Include auto-extracted `FAQPage` when Q&A pairs are found. @default true */
  includeFaq?: boolean;
}

export interface GenerateSitemapOptions {
  /** Automatically emit parallel `.md` twin `<url>` entries for HTML pages. @default false */
  includeMarkdownTwins?: boolean;
  /** Default `<lastmod>` date (ISO `YYYY-MM-DD`) when an entry omits it. */
  defaultLastmod?: string;
}

export interface InjectAiSeoHeadOptions {
  /** Canonical URL for `<link rel="canonical">`, `og:url`, and JSON-LD. */
  canonicalUrl?: string;
  /** Site name for `og:site_name` and JSON-LD `WebSite`. */
  siteName?: string;
  /** Fallback meta description if the HTML lacks one. */
  description?: string;
  /** Social preview image URL (`og:image` & `twitter:image`). */
  image?: string;
  /** Author name for `<meta name="author">` and JSON-LD. */
  author?: string;
  /** Path or URL to `llms.txt`. @default '/llms.txt' */
  llmsTxtUrl?: string | false;
  /** Path or URL to the Markdown twin (auto-derived from `canonicalUrl` if omitted). */
  markdownUrl?: string | false;
  /** `robots` meta directive when missing. @default 'index, follow, max-image-preview:large, max-snippet:-1' */
  robots?: string | false;
  /** Auto-generate and inject `<script type="application/ld+json">` when missing. @default true */
  includeJsonLd?: boolean;
  /** Inject JSON-LD even when one already exists. @default false */
  forceJsonLd?: boolean;
  /** Options forwarded to {@link generateJsonLdFromHtml}. */
  jsonLd?: GenerateJsonLdOptions;
}

export type AiSeoCategory = 'discovery' | 'schema' | 'citability' | 'technical';

export interface AiSeoCheck {
  id: string;
  category: AiSeoCategory;
  label: string;
  passed: boolean;
  points: number;
  maxPoints: number;
  detail?: string;
  recommendation?: string;
}

export interface AiSeoAuditOptions {
  headers?: HeaderMap;
  baseUrl?: string;
  /** Optional site name used when synthesizing `fixSnippet`. */
  siteName?: string;
  /** Optional image URL used when synthesizing `fixSnippet`. */
  image?: string;
}

export interface AiSeoReport {
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  categories: Record<AiSeoCategory, { score: number; maxScore: number }>;
  checks: AiSeoCheck[];
  schemaTypes: string[];
  missingSchemaFields: string[];
  faqPairs: FaqPair[];
  recommendations: string[];
  /** Ready-to-paste `<head>` HTML snippet adding missing AI SEO tags & JSON-LD. */
  fixSnippet: string;
  metrics: {
    htmlBytes: number;
    markdownBytes: number;
    tokenSavingsPercent: number;
    h1Count: number;
    headingSkips: number;
    questionHeadings: number;
    leadParagraphWords: number;
    listsCount: number;
    tablesCount: number;
    numericFactsCount: number;
    externalCitationLinks: number;
    imagesTotal: number;
    imagesWithAlt: number;
    faqCount: number;
    jsonLdCount: number;
    hasFreshnessDate: boolean;
  };
}

const QUESTION_START_RE = /^(?:what|how|why|when|where|who|which|can|could|does|do|is|are|should|will|would)\b/i;
const RICH_SCHEMA_TYPES = new Set([
  'FAQPage',
  'HowTo',
  'Article',
  'TechArticle',
  'NewsArticle',
  'BlogPosting',
  'SoftwareApplication',
  'SoftwareSourceCode',
  'Product',
  'Organization',
  'WebSite',
  'BreadcrumbList',
  'Dataset',
  'Course',
]);

const utf8ByteLength = (str: string): number => new TextEncoder().encode(str).length;

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isQuestionHeading(text: string): boolean {
  const clean = normalizeWhitespace(text);
  if (clean.length < 6) return false;
  return clean.endsWith('?') || QUESTION_START_RE.test(clean);
}

function getMetaContent(root: HtmlElementNode, attrName: 'name' | 'property', value: string): string | undefined {
  const target = value.toLowerCase();
  const metas = findAllElements(root, (el) => el.tag === 'meta');
  for (const meta of metas) {
    const key = meta.attrs[attrName]?.toLowerCase();
    if (key === target) {
      const content = meta.attrs.content?.trim();
      if (content) return content;
    }
  }
  return undefined;
}

function getLinkHref(root: HtmlElementNode, relToken: string, typeFilter?: string): string | undefined {
  const targetRel = relToken.toLowerCase();
  const targetType = typeFilter?.toLowerCase();
  const links = findAllElements(root, (el) => el.tag === 'link');
  for (const link of links) {
    const rels = (link.attrs.rel ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!rels.includes(targetRel)) continue;
    if (targetType && (link.attrs.type ?? '').toLowerCase() !== targetType) continue;
    const href = link.attrs.href?.trim();
    if (href) return href;
  }
  return undefined;
}

function collectSchemaTypes(schemas: unknown[]): string[] {
  const types = new Set<string>();
  const visit = (node: unknown, depth: number): void => {
    if (!node || typeof node !== 'object' || depth > 8) return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, depth + 1);
      return;
    }
    const obj = node as Record<string, unknown>;
    const rawType = obj['@type'];
    if (typeof rawType === 'string' && rawType.trim()) {
      types.add(rawType.trim());
    } else if (Array.isArray(rawType)) {
      for (const t of rawType) {
        if (typeof t === 'string' && t.trim()) types.add(t.trim());
      }
    }
    if (Array.isArray(obj['@graph'])) {
      for (const g of obj['@graph']) visit(g, depth + 1);
    }
    if (obj.mainEntity) visit(obj.mainEntity, depth + 1);
  };
  for (const s of schemas) visit(s, 0);
  return Array.from(types);
}

function collectSchemaFields(schemas: unknown[]): Set<string> {
  const present = new Set<string>();
  const fields = ['name', 'headline', 'description', 'url', 'author', 'dateModified', 'datePublished', 'image'];
  const visit = (node: unknown, depth: number): void => {
    if (!node || typeof node !== 'object' || depth > 8) return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, depth + 1);
      return;
    }
    const obj = node as Record<string, unknown>;
    for (const f of fields) {
      if (obj[f] !== undefined && obj[f] !== null && obj[f] !== '') {
        present.add(f);
      }
    }
    if (Array.isArray(obj['@graph'])) {
      for (const g of obj['@graph']) visit(g, depth + 1);
    }
  };
  for (const s of schemas) visit(s, 0);
  return present;
}

/**
 * Extract FAQ question/answer pairs from `<details>/<summary>`, `<dt>/<dd>`,
 * and question-style headings (`<h2>`/`<h3>`/`<h4>`) followed by prose.
 */
export function extractFaqPairs(html: string): FaqPair[] {
  const root = parseHtml(html);
  const pairs: FaqPair[] = [];
  const seen = new Set<string>();

  const pushPair = (q: string, a: string): void => {
    const question = normalizeWhitespace(q);
    const answer = normalizeWhitespace(a);
    if (question.length < 6 || answer.length < 12) return;
    const key = question.toLowerCase();
    if (seen.has(key) || pairs.length >= 25) return;
    seen.add(key);
    pairs.push({ question, answer });
  };

  // 1. <details><summary>Question</summary>Answer</details>
  for (const details of findAllElements(root, (el) => el.tag === 'details')) {
    const summary = findElement(details, (el) => el.tag === 'summary');
    if (!summary) continue;
    const question = getTextContent(summary);
    const answerParts: string[] = [];
    for (const child of details.children) {
      if (child.type === 'element' && child.tag === 'summary') continue;
      const text = child.type === 'text' ? child.value : getTextContent(child);
      if (text.trim()) answerParts.push(text.trim());
    }
    pushPair(question, answerParts.join(' '));
  }

  // 2. <dt>Question</dt><dd>Answer</dd>
  const dls = findAllElements(root, (el) => el.tag === 'dl');
  for (const dl of dls) {
    for (let i = 0; i < dl.children.length; i++) {
      const child = dl.children[i];
      if (!child || child.type !== 'element' || child.tag !== 'dt') continue;
      const q = getTextContent(child);
      if (!isQuestionHeading(q)) continue;
      const answerParts: string[] = [];
      for (let j = i + 1; j < dl.children.length; j++) {
        const next = dl.children[j];
        if (!next || next.type !== 'element') continue;
        if (next.tag === 'dt') break;
        if (next.tag === 'dd') answerParts.push(getTextContent(next));
      }
      pushPair(q, answerParts.join(' '));
    }
  }

  // 3. Question headings followed by paragraph siblings (include root for HTML fragments)
  const hasHeadingChild = (el: HtmlElementNode): boolean =>
    el.children.some((c) => c.type === 'element' && /^h[2-4]$/.test(c.tag));
  const containers = [
    ...(hasHeadingChild(root) ? [root] : []),
    ...findAllElements(root, hasHeadingChild),
  ];
  for (const container of containers) {
    for (let i = 0; i < container.children.length; i++) {
      const child = container.children[i];
      if (!child || child.type !== 'element' || !/^h[2-4]$/.test(child.tag)) continue;
      const q = getTextContent(child);
      if (!isQuestionHeading(q)) continue;
      const answerParts: string[] = [];
      for (let j = i + 1; j < container.children.length; j++) {
        const next = container.children[j];
        if (!next || next.type !== 'element') continue;
        if (/^h[1-6]$/.test(next.tag)) break;
        if (next.tag === 'p' || next.tag === 'ul' || next.tag === 'ol') {
          answerParts.push(getTextContent(next));
        }
        if (answerParts.join(' ').length >= 280) break;
      }
      pushPair(q, answerParts.join(' '));
    }
  }

  return pairs;
}

/**
 * Safely serialize a JSON-LD object into an HTML `<script type="application/ld+json">` tag.
 */
export function renderJsonLdScript(schema: unknown): string {
  const safeJson = JSON.stringify(schema, null, 2).replace(/<\/script/gi, '<\\/script');
  return `<script type="application/ld+json">\n${safeJson}\n</script>`;
}

/**
 * Auto-synthesize a Schema.org JSON-LD `@graph` (`WebSite`, primary page entity,
 * and `FAQPage` when Q&A pairs are present) directly from an HTML document.
 */
export function generateJsonLdFromHtml(
  html: string,
  options: GenerateJsonLdOptions = {},
): Record<string, unknown> {
  const root = parseHtml(html);
  const titleEl = findElement(root, (el) => el.tag === 'title');
  const h1El = findElement(root, (el) => el.tag === 'h1');
  const htmlEl = findElement(root, (el) => el.tag === 'html');

  const headline = normalizeWhitespace(
    getMetaContent(root, 'property', 'og:title') ??
      (titleEl ? getTextContent(titleEl) : '') ??
      (h1El ? getTextContent(h1El) : ''),
  ) || (h1El ? normalizeWhitespace(getTextContent(h1El)) : undefined);
  const description =
    getMetaContent(root, 'name', 'description') ??
    getMetaContent(root, 'property', 'og:description');
  const url = options.url ?? getLinkHref(root, 'canonical') ?? getMetaContent(root, 'property', 'og:url');
  const image = options.image ?? getMetaContent(root, 'property', 'og:image');
  const authorName = options.author ?? getMetaContent(root, 'name', 'author');
  const siteName = options.siteName ?? getMetaContent(root, 'property', 'og:site_name') ?? headline;
  const lang = htmlEl?.attrs.lang?.trim();
  const datePublished =
    options.datePublished ?? getMetaContent(root, 'property', 'article:published_time');
  const dateModified =
    options.dateModified ??
    getMetaContent(root, 'property', 'article:modified_time') ??
    findElement(root, (el) => el.tag === 'time' && Boolean(el.attrs.datetime))?.attrs.datetime?.trim();

  let originUrl: string | undefined;
  if (url) {
    try {
      const parsed = new URL(url);
      originUrl = `${parsed.protocol}//${parsed.host}/`;
    } catch {
      originUrl = undefined;
    }
  }

  const graph: Record<string, unknown>[] = [];
  const baseId = url ? url.replace(/#.*$/, '') : undefined;

  if (siteName || originUrl || url) {
    const website: Record<string, unknown> = {
      '@type': 'WebSite',
      ...(baseId ? { '@id': `${baseId}#website` } : {}),
      ...(siteName ? { name: siteName } : {}),
      ...(originUrl || url ? { url: originUrl ?? url } : {}),
      ...(description ? { description } : {}),
      ...(options.sameAs && options.sameAs.length > 0 ? { sameAs: options.sameAs } : {}),
    };
    graph.push(website);
  }

  const inferredType =
    options.type ??
    (getMetaContent(root, 'property', 'og:type') === 'article' ? 'Article' : 'TechArticle');
  const primary: Record<string, unknown> = {
    '@type': inferredType,
    ...(baseId ? { '@id': `${baseId}#page` } : {}),
    ...(headline ? { headline, name: headline } : {}),
    ...(description ? { description } : {}),
    ...(url ? { url } : {}),
    ...(image ? { image } : {}),
    ...(lang ? { inLanguage: lang } : {}),
    ...(datePublished ? { datePublished } : {}),
    ...(dateModified ? { dateModified } : {}),
    ...(authorName
      ? {
          author: {
            '@type': 'Person',
            name: authorName,
            ...(options.authorUrl ? { url: options.authorUrl } : {}),
          },
        }
      : {}),
    ...(siteName || originUrl
      ? {
          isPartOf: baseId ? { '@id': `${baseId}#website` } : { '@type': 'WebSite', name: siteName },
        }
      : {}),
  };
  graph.push(primary);

  if (options.includeFaq !== false) {
    const faqs = extractFaqPairs(html);
    if (faqs.length > 0) {
      graph.push({
        '@type': 'FAQPage',
        ...(baseId ? { '@id': `${baseId}#faq` } : {}),
        mainEntity: faqs.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.answer,
          },
        })),
      });
    }
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}

/**
 * Generate a valid `sitemap.xml` (`<urlset>`) with optional parallel `.md` twin entries.
 */
export function generateSitemapXml(
  entries: SitemapEntry[],
  options: GenerateSitemapOptions = {},
): string {
  const seen = new Set<string>();
  const normalized: SitemapEntry[] = [];

  const pushEntry = (entry: SitemapEntry): void => {
    const loc = entry.loc.trim();
    if (!loc || seen.has(loc)) return;
    seen.add(loc);
    normalized.push({
      loc,
      lastmod: entry.lastmod ?? options.defaultLastmod,
      changefreq: entry.changefreq,
      priority: entry.priority,
    });
  };

  for (const entry of entries) {
    pushEntry(entry);
    if (options.includeMarkdownTwins && !/\.md(?:$|\?)/i.test(entry.loc)) {
      const twinUrl = deriveMarkdownUrl(entry.loc);
      if (twinUrl && twinUrl !== entry.loc) {
        pushEntry({
          loc: twinUrl,
          lastmod: entry.lastmod ?? options.defaultLastmod,
          changefreq: entry.changefreq,
          priority: entry.priority ?? '0.7',
        });
      }
    }
  }

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ];

  for (const e of normalized) {
    lines.push('  <url>');
    lines.push(`    <loc>${escapeXml(e.loc)}</loc>`);
    if (e.lastmod) lines.push(`    <lastmod>${escapeXml(e.lastmod)}</lastmod>`);
    if (e.changefreq) lines.push(`    <changefreq>${escapeXml(e.changefreq)}</changefreq>`);
    if (e.priority) lines.push(`    <priority>${escapeXml(e.priority)}</priority>`);
    lines.push('  </url>');
  }

  lines.push('</urlset>');
  return `${lines.join('\n')}\n`;
}

function buildMissingSeoTags(
  html: string,
  options: InjectAiSeoHeadOptions,
): string[] {
  const root = parseHtml(html);
  const tags: string[] = [];

  const titleEl = findElement(root, (el) => el.tag === 'title');
  const title = titleEl ? normalizeWhitespace(getTextContent(titleEl)) : undefined;
  const existingDesc = getMetaContent(root, 'name', 'description');
  const description = existingDesc ?? options.description;
  const existingCanonical = getLinkHref(root, 'canonical');
  const canonical = options.canonicalUrl ?? existingCanonical;
  const existingRobots = getMetaContent(root, 'name', 'robots');
  const existingAuthor = getMetaContent(root, 'name', 'author');
  const existingOgTitle = getMetaContent(root, 'property', 'og:title');
  const existingOgDesc = getMetaContent(root, 'property', 'og:description');
  const existingOgUrl = getMetaContent(root, 'property', 'og:url');
  const existingOgImage = getMetaContent(root, 'property', 'og:image');
  const existingOgType = getMetaContent(root, 'property', 'og:type');
  const existingOgSite = getMetaContent(root, 'property', 'og:site_name');
  const existingTwitterCard = getMetaContent(root, 'name', 'twitter:card');
  const existingMdLink = getLinkHref(root, 'alternate', 'text/markdown');
  const existingLlmsLink = getLinkHref(root, 'describedby');
  const existingJsonLd = extractJsonLdSchemas(root);

  if (!existingDesc && description) {
    tags.push(`<meta name="description" content="${escapeHtmlAttribute(description)}" />`);
  }
  if (!existingCanonical && canonical) {
    tags.push(`<link rel="canonical" href="${escapeHtmlAttribute(canonical)}" />`);
  }
  if (!existingRobots && options.robots !== false) {
    tags.push(
      `<meta name="robots" content="${escapeHtmlAttribute(options.robots ?? 'index, follow, max-image-preview:large, max-snippet:-1')}" />`,
    );
  }
  if (!existingAuthor && options.author) {
    tags.push(`<meta name="author" content="${escapeHtmlAttribute(options.author)}" />`);
  }
  if (!existingOgType) {
    tags.push('<meta property="og:type" content="website" />');
  }
  if (!existingOgSite && options.siteName) {
    tags.push(`<meta property="og:site_name" content="${escapeHtmlAttribute(options.siteName)}" />`);
  }
  if (!existingOgTitle && title) {
    tags.push(`<meta property="og:title" content="${escapeHtmlAttribute(title)}" />`);
  }
  if (!existingOgDesc && description) {
    tags.push(`<meta property="og:description" content="${escapeHtmlAttribute(description)}" />`);
  }
  if (!existingOgUrl && canonical) {
    tags.push(`<meta property="og:url" content="${escapeHtmlAttribute(canonical)}" />`);
  }
  if (!existingOgImage && options.image) {
    tags.push(`<meta property="og:image" content="${escapeHtmlAttribute(options.image)}" />`);
  }
  if (!existingTwitterCard) {
    const card = options.image || existingOgImage ? 'summary_large_image' : 'summary';
    tags.push(`<meta name="twitter:card" content="${card}" />`);
  }
  if (!existingMdLink && options.markdownUrl !== false) {
    const mdHref = options.markdownUrl ?? (canonical ? deriveMarkdownUrl(canonical) : undefined);
    if (mdHref) {
      tags.push(`<link rel="alternate" type="text/markdown" href="${escapeHtmlAttribute(mdHref)}" title="Markdown" />`);
    }
  }
  if (!existingLlmsLink && options.llmsTxtUrl !== false) {
    tags.push(
      `<link rel="describedby" type="text/plain" href="${escapeHtmlAttribute(options.llmsTxtUrl ?? '/llms.txt')}" title="llms.txt" />`,
    );
  }
  if (
    options.includeJsonLd !== false &&
    (options.forceJsonLd || existingJsonLd.length === 0)
  ) {
    const schema = generateJsonLdFromHtml(html, {
      url: canonical,
      siteName: options.siteName,
      author: options.author,
      image: options.image,
      ...options.jsonLd,
    });
    tags.push(renderJsonLdScript(schema));
  }

  return tags;
}

/**
 * Idempotently inject missing AI SEO metadata, Open Graph/Twitter tags,
 * `llms.txt` / Markdown alternate discovery links, and synthesized JSON-LD
 * into an HTML document's `<head>`.
 */
export function injectAiSeoHead(
  html: string,
  options: InjectAiSeoHeadOptions = {},
): string {
  const tags = buildMissingSeoTags(html, options);
  if (tags.length === 0) return html;
  const block = tags.map((t) => `  ${t}`).join('\n');

  if (/<\/head\s*>/i.test(html)) {
    return html.replace(/<\/head\s*>/i, `${block}\n</head>`);
  }
  if (/<head\b[^>]*>/i.test(html)) {
    return html.replace(/<head\b[^>]*>/i, (m) => `${m}\n${block}`);
  }
  return `${block}\n${html}`;
}

/**
 * Run a comprehensive AI SEO / GEO (Generative Engine Optimization) audit
 * evaluating discovery, structured data, citation extractability, and technical
 * readiness — returning a 0–100 score, category breakdown, prioritized
 * recommendations, and a ready-to-paste `fixSnippet`.
 */
export function auditAiSeo(
  html: string,
  options: AiSeoAuditOptions = {},
): AiSeoReport {
  const root = parseHtml(html);
  const transformed = transformHtml(html, {
    includeFrontmatter: true,
    baseUrl: options.baseUrl,
  });

  const htmlTokens = estimateTokens(html);
  const mdTokens = transformed.estimatedTokens;
  const tokenSavingsPercent =
    htmlTokens > 0
      ? Number((((htmlTokens - mdTokens) / htmlTokens) * 100).toFixed(1))
      : 0;

  // Discovery signals
  const canonical = getLinkHref(root, 'canonical') ?? options.baseUrl;
  const hasCanonical = Boolean(getLinkHref(root, 'canonical'));
  const robotsMeta = (getMetaContent(root, 'name', 'robots') ?? '').toLowerCase();
  const blocksIndexing = /\bnoindex\b|\bnosnippet\b/.test(robotsMeta);
  const hasOg = Boolean(
    getMetaContent(root, 'property', 'og:title') &&
      getMetaContent(root, 'property', 'og:description') &&
      getMetaContent(root, 'property', 'og:image'),
  );
  const hasTwitter = Boolean(getMetaContent(root, 'name', 'twitter:card'));
  const hasLlmsLink = /<link\b[^>]*llms\.txt[^>]*>/i.test(html);
  const hasMdLink = /<link\b[^>]*type\s*=\s*["']?text\/markdown["']?[^>]*>/i.test(html);
  const varyHeader = getHeaderValue(options.headers, 'vary') ?? '';
  const hasVaryAccept = varyHeader.toLowerCase().includes('accept');
  const hasContentSignal = Boolean(getHeaderValue(options.headers, 'content-signal'));

  // Schema signals
  const schemas = extractJsonLdSchemas(root);
  const schemaTypes = collectSchemaTypes(schemas);
  const schemaFields = collectSchemaFields(schemas);
  const hasRichSchema = schemaTypes.some((t) => RICH_SCHEMA_TYPES.has(t));
  const hasName = schemaFields.has('name') || schemaFields.has('headline');
  const requiredFields = [
    { key: 'name/headline', ok: hasName },
    { key: 'description', ok: schemaFields.has('description') },
    { key: 'url', ok: schemaFields.has('url') },
    { key: 'author/dateModified', ok: schemaFields.has('author') || schemaFields.has('dateModified') || schemaFields.has('datePublished') },
  ];
  const missingSchemaFields = requiredFields.filter((f) => !f.ok).map((f) => f.key);
  const presentSchemaCount = requiredFields.filter((f) => f.ok).length;

  // Citability signals
  const bodyEl = findElement(root, (el) => el.tag === 'main') ?? findElement(root, (el) => el.tag === 'body') ?? root;
  const headings = findAllElements(root, (el) => /^h[1-6]$/.test(el.tag));
  const h1Count = headings.filter((h) => h.tag === 'h1').length;
  let headingSkips = 0;
  let prevLevel = 0;
  for (const h of headings) {
    const lvl = Number.parseInt(h.tag.slice(1), 10);
    if (prevLevel > 0 && lvl > prevLevel + 1) headingSkips++;
    prevLevel = lvl;
  }
  const headingHierarchyOk = h1Count === 1 && headingSkips === 0;

  const questionHeadings = headings.filter((h) => isQuestionHeading(getTextContent(h))).length;
  const faqPairs = extractFaqPairs(html);

  const paragraphs = findAllElements(bodyEl, (el) => el.tag === 'p')
    .map((p) => normalizeWhitespace(getTextContent(p)))
    .filter((t) => t.length > 0);
  const leadParagraph = paragraphs[0] ?? '';
  const leadParagraphWords = leadParagraph ? leadParagraph.split(/\s+/).length : 0;
  const answerFirstOk = leadParagraphWords >= 10 && leadParagraphWords <= 65;

  const listsCount = findAllElements(bodyEl, (el) => el.tag === 'ul' || el.tag === 'ol').length;
  const tablesCount = findAllElements(bodyEl, (el) => el.tag === 'table').length;
  const proseSample = paragraphs.join(' ');
  const numericMatches = proseSample.match(/\b\d+(?:\.\d+)?(?:\s*%|\s*ms|\s*KB|\s*MB|\s*GB|\s*x|\+)?\b/gi) ?? [];
  const numericFactsCount = numericMatches.length;
  const evidenceScore =
    (listsCount > 0 ? 2 : 0) +
    (tablesCount > 0 ? 2 : 0) +
    (numericFactsCount >= 3 ? 1 : 0);

  const hasFreshnessDate = Boolean(
    getMetaContent(root, 'property', 'article:modified_time') ||
      getMetaContent(root, 'property', 'article:published_time') ||
      schemaFields.has('dateModified') ||
      schemaFields.has('datePublished') ||
      findElement(root, (el) => el.tag === 'time' && Boolean(el.attrs.datetime)),
  );
  const hasAuthor = Boolean(getMetaContent(root, 'name', 'author') || schemaFields.has('author'));
  const externalCitationLinks = (transformed.agentMetadata?.linksCount.external ?? 0);
  const eeatScore =
    (hasFreshnessDate ? 2 : 0) +
    (hasAuthor ? 2 : 0) +
    (externalCitationLinks >= 1 ? 1 : 0);

  // Technical & Multimodal signals
  const titleLen = (transformed.metadata.title ?? '').length;
  const descLen = (transformed.metadata.description ?? '').length;
  const titleOk = titleLen >= 10 && titleLen <= 75;
  const descOk = descLen >= 40 && descLen <= 200;

  const imgs = findAllElements(bodyEl, (el) => el.tag === 'img');
  const imagesTotal = imgs.length;
  const imagesWithAlt = imgs.filter((img) => Boolean(img.attrs.alt?.trim())).length;
  const altOk = imagesTotal === 0 || imagesWithAlt === imagesTotal;

  const securityWarnings = transformed.agentMetadata?.securityWarnings ?? [];
  const redactions = transformed.agentMetadata?.redactions ?? 0;
  const cleanSafety = securityWarnings.length === 0 && redactions === 0;
  const efficiencyOk = tokenSavingsPercent >= 20 || htmlTokens < 300;

  const checks: AiSeoCheck[] = [
    // Discovery (25)
    {
      id: 'canonical',
      category: 'discovery',
      label: 'Canonical URL declared',
      passed: hasCanonical,
      points: hasCanonical ? 5 : 0,
      maxPoints: 5,
      ...(hasCanonical ? {} : { recommendation: 'Add <link rel="canonical" href="..."> to consolidate citation authority.' }),
    },
    {
      id: 'robots-indexable',
      category: 'discovery',
      label: 'Indexable & snippet-eligible (no noindex/nosnippet)',
      passed: !blocksIndexing,
      points: !blocksIndexing ? 5 : 0,
      maxPoints: 5,
      ...(!blocksIndexing ? {} : { recommendation: 'Remove noindex/nosnippet from <meta name="robots"> so AI search can cite this page.' }),
    },
    {
      id: 'social-cards',
      category: 'discovery',
      label: 'Open Graph & Twitter Card metadata complete',
      passed: hasOg && hasTwitter,
      points: (hasOg ? 3 : 0) + (hasTwitter ? 2 : 0),
      maxPoints: 5,
      ...(hasOg && hasTwitter ? {} : { recommendation: 'Add og:title, og:description, og:image, and twitter:card for rich AI previews.' }),
    },
    {
      id: 'ai-discovery-links',
      category: 'discovery',
      label: 'llms.txt & text/markdown alternate links',
      passed: hasLlmsLink && hasMdLink,
      points: (hasLlmsLink ? 3 : 0) + (hasMdLink ? 2 : 0),
      maxPoints: 5,
      ...(hasLlmsLink && hasMdLink
        ? {}
        : { recommendation: 'Add <link rel="describedby" href="/llms.txt"> and <link rel="alternate" type="text/markdown">.' }),
    },
    {
      id: 'http-signals',
      category: 'discovery',
      label: 'Vary: Accept & Content-Signal HTTP headers',
      passed: hasVaryAccept && hasContentSignal,
      points: (hasVaryAccept ? 3 : 0) + (hasContentSignal ? 2 : 0),
      maxPoints: 5,
      ...(hasVaryAccept && hasContentSignal
        ? {}
        : { recommendation: 'Serve Vary: Accept and Content-Signal: ai-train=yes, search=yes, ai-input=yes headers.' }),
    },

    // Schema (25)
    {
      id: 'json-ld-present',
      category: 'schema',
      label: 'JSON-LD structured data present',
      passed: schemas.length > 0,
      points: schemas.length > 0 ? 10 : 0,
      maxPoints: 10,
      ...(schemas.length > 0
        ? { detail: `${schemas.length} schema block(s)` }
        : { recommendation: 'Add Schema.org JSON-LD (use generateJsonLdFromHtml() to synthesize automatically).' }),
    },
    {
      id: 'schema-types',
      category: 'schema',
      label: 'Rich entity @type (FAQPage, Article, Product, Software, etc.)',
      passed: hasRichSchema,
      points: hasRichSchema ? 8 : schemas.length > 0 ? 3 : 0,
      maxPoints: 8,
      ...(hasRichSchema
        ? { detail: schemaTypes.join(', ') }
        : { recommendation: 'Use high-signal @type values like TechArticle, FAQPage, Product, or SoftwareApplication.' }),
    },
    {
      id: 'schema-completeness',
      category: 'schema',
      label: 'Entity completeness (name, description, url, author/date)',
      passed: presentSchemaCount === 4,
      points: Math.round((presentSchemaCount / 4) * 7),
      maxPoints: 7,
      ...(presentSchemaCount === 4
        ? {}
        : { recommendation: `Add missing JSON-LD properties: ${missingSchemaFields.join(', ')}.` }),
    },

    // Citability (30)
    {
      id: 'heading-hierarchy',
      category: 'citability',
      label: 'Single H1 & clean heading hierarchy',
      passed: headingHierarchyOk,
      points: headingHierarchyOk ? 8 : h1Count === 1 ? 5 : h1Count > 0 ? 3 : 0,
      maxPoints: 8,
      detail: `${h1Count} H1, ${headingSkips} skipped level(s)`,
      ...(headingHierarchyOk
        ? {}
        : { recommendation: 'Keep exactly one <h1> and avoid skipping heading levels (e.g. H1 -> H3).' }),
    },
    {
      id: 'answer-first-lead',
      category: 'citability',
      label: 'Concise answer-first opening paragraph (10–65 words)',
      passed: answerFirstOk,
      points: answerFirstOk ? 6 : leadParagraphWords > 0 ? 3 : 0,
      maxPoints: 6,
      detail: `${leadParagraphWords} words`,
      ...(answerFirstOk
        ? {}
        : { recommendation: 'Open with a direct 1–2 sentence answer/summary (10–65 words) for LLM extraction.' }),
    },
    {
      id: 'faq-or-questions',
      category: 'citability',
      label: 'Question-style headings or FAQ pairs',
      passed: faqPairs.length > 0 || questionHeadings > 0,
      points: faqPairs.length > 0 ? 6 : questionHeadings > 0 ? 4 : 0,
      maxPoints: 6,
      detail: `${faqPairs.length} FAQ pair(s), ${questionHeadings} question heading(s)`,
      ...(faqPairs.length > 0 || questionHeadings > 0
        ? {}
        : { recommendation: 'Add Q&A sections (e.g. "How does X work?") to match conversational AI queries.' }),
    },
    {
      id: 'structured-evidence',
      category: 'citability',
      label: 'Scannable evidence (lists, tables, concrete metrics)',
      passed: evidenceScore >= 4,
      points: Math.min(5, evidenceScore),
      maxPoints: 5,
      detail: `${listsCount} lists, ${tablesCount} tables, ${numericFactsCount} numeric facts`,
      ...(evidenceScore >= 4
        ? {}
        : { recommendation: 'Add comparison tables, bulleted summaries, and concrete numbers/benchmarks.' }),
    },
    {
      id: 'eeat-signals',
      category: 'citability',
      label: 'E-E-A-T signals (author, freshness date, outbound citations)',
      passed: eeatScore >= 4,
      points: Math.min(5, eeatScore),
      maxPoints: 5,
      detail: `author=${hasAuthor}, date=${hasFreshnessDate}, externalLinks=${externalCitationLinks}`,
      ...(eeatScore >= 4
        ? {}
        : { recommendation: 'Add <meta name="author">, dateModified/article:modified_time, and authoritative external citations.' }),
    },

    // Technical & Multimodal (20)
    {
      id: 'title-desc-quality',
      category: 'technical',
      label: 'Title (10–75 chars) & meta description (40–200 chars)',
      passed: titleOk && descOk,
      points: (titleOk ? 4 : titleLen > 0 ? 2 : 0) + (descOk ? 4 : descLen > 0 ? 2 : 0),
      maxPoints: 8,
      detail: `title=${titleLen} chars, description=${descLen} chars`,
      ...(titleOk && descOk
        ? {}
        : { recommendation: 'Keep <title> 10–75 chars and meta description 40–200 chars.' }),
    },
    {
      id: 'image-alt-text',
      category: 'technical',
      label: 'Image alt-text coverage',
      passed: altOk,
      points: imagesTotal === 0 ? 6 : Math.round((imagesWithAlt / imagesTotal) * 6),
      maxPoints: 6,
      detail: `${imagesWithAlt}/${imagesTotal} images have alt`,
      ...(altOk
        ? {}
        : { recommendation: `Add descriptive alt text to ${imagesTotal - imagesWithAlt} image(s) for multimodal AI indexing.` }),
    },
    {
      id: 'efficiency-and-safety',
      category: 'technical',
      label: 'Token efficiency & clean safety scan',
      passed: cleanSafety && efficiencyOk,
      points: (cleanSafety ? 3 : 0) + (efficiencyOk ? 3 : 0),
      maxPoints: 6,
      detail: `${tokenSavingsPercent}% saved, ${securityWarnings.length} warnings, ${redactions} redactions`,
      ...(cleanSafety && efficiencyOk
        ? {}
        : { recommendation: 'Reduce HTML boilerplate bloat and resolve any flagged prompt-injection/secret warnings.' }),
    },
  ];

  const categories: AiSeoReport['categories'] = {
    discovery: { score: 0, maxScore: 0 },
    schema: { score: 0, maxScore: 0 },
    citability: { score: 0, maxScore: 0 },
    technical: { score: 0, maxScore: 0 },
  };
  for (const c of checks) {
    categories[c.category].score += c.points;
    categories[c.category].maxScore += c.maxPoints;
  }

  const score = checks.reduce((sum, c) => sum + c.points, 0);
  const grade: AiSeoReport['grade'] =
    score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 55 ? 'D' : 'F';

  const recommendations = checks
    .filter((c) => !c.passed && c.recommendation)
    .sort((a, b) => (b.maxPoints - b.points) - (a.maxPoints - a.points))
    .map((c) => `[+${c.maxPoints - c.points} pts] ${c.recommendation}`);

  const fixSnippet = buildMissingSeoTags(html, {
    canonicalUrl: canonical,
    siteName: options.siteName,
    image: options.image,
    llmsTxtUrl: '/llms.txt',
    includeJsonLd: true,
  }).join('\n');

  return {
    score,
    grade,
    categories,
    checks,
    schemaTypes,
    missingSchemaFields,
    faqPairs,
    recommendations,
    fixSnippet,
    metrics: {
      htmlBytes: utf8ByteLength(html),
      markdownBytes: utf8ByteLength(transformed.markdown),
      tokenSavingsPercent,
      h1Count,
      headingSkips,
      questionHeadings,
      leadParagraphWords,
      listsCount,
      tablesCount,
      numericFactsCount,
      externalCitationLinks,
      imagesTotal,
      imagesWithAlt,
      faqCount: faqPairs.length,
      jsonLdCount: schemas.length,
      hasFreshnessDate,
    },
  };
}
