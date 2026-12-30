/**
 * Flexible representation of HTTP headers supporting both Web `Headers`
 * and Node.js `IncomingHttpHeaders` / plain header objects.
 */
export type HeaderMap =
  | Headers
  | Record<string, string | string[] | undefined>;

/**
 * Result returned by the AI client detector.
 */
export interface DetectionResult {
  /** Whether the request should be served as Markdown. */
  matched: boolean;
  /** Signal that triggered the match, if any. */
  reason?: 'accept-header' | 'user-agent' | 'query-param' | 'markdown-extension';
  /** The specific User-Agent pattern that matched, if `reason === 'user-agent'`. */
  matchedAgent?: string;
  /** Result of optional `verifyBot` verification when a bot User-Agent matched. */
  verified?: boolean;
}

/**
 * Content-Signal usage policy aligned with Cloudflare's Content Signals framework
 * (e.g. `Content-Signal: ai-train=yes, search=yes, ai-input=yes`).
 */
export interface ContentSignalPolicy {
  /** Allow using content for AI model training. @default true */
  aiTrain?: boolean;
  /** Allow using content in search results/snippets. @default true */
  search?: boolean;
  /** Allow using content as live AI input / agentic grounding. @default true */
  aiInput?: boolean;
}

/**
 * Configuration options for detecting AI bots and Markdown content negotiation.
 */
export interface DetectorOptions {
  /**
   * Match requests containing `Accept: text/markdown` with quality > 0.
   * @default true
   */
  checkAcceptHeader?: boolean;
  /**
   * Match requests ending with a `.md` URL extension (Vercel-style twin routing,
   * e.g. `/pricing.md` or `/docs/guide.md`).
   * @default true
   */
  checkMarkdownExtension?: boolean;
  /**
   * When true, only match `Accept: text/markdown` if its quality score `q`
   * is greater than or equal to the quality score of `text/html` (when both are present).
   * @default false
   */
  requireHigherQuality?: boolean;
  /**
   * Match known AI crawler / assistant User-Agent strings.
   * @default true
   */
  checkUserAgent?: boolean;
  /**
   * Whether to include the built-in list of AI User-Agents.
   * @default true
   */
  includeDefaultUserAgents?: boolean;
  /**
   * Additional User-Agent substrings (case-insensitive) or regular expressions to match.
   */
  customUserAgents?: Array<string | RegExp>;
  /**
   * User-Agent substrings or regular expressions to explicitly exclude.
   */
  excludeUserAgents?: Array<string | RegExp>;
  /**
   * Optional query parameter override (e.g. `{ param: 'format', value: 'markdown' }`).
   * Disabled by default.
   */
  queryOverride?: {
    param: string;
    value: string;
  };
  /**
   * Path prefixes or patterns to skip (e.g. API routes, static assets).
   */
  excludePaths?: Array<string | RegExp>;
  /**
   * Optional async bot verification hook (e.g. IP allowlist, reverse DNS, or Web Bot Auth
   * signature check) used by `detectAiClientAsync()` to reject spoofed User-Agents.
   */
  verifyBot?: (info: {
    headers: HeaderMap | undefined | null;
    userAgent: string;
    matchedAgent: string;
    url?: string;
  }) => boolean | Promise<boolean>;
}

/**
 * Extracted document metadata from HTML `<head>` / `<html>`.
 */
export interface DocumentMetadata {
  title?: string;
  description?: string;
  canonicalUrl?: string;
  author?: string;
  publishedTime?: string;
  language?: string;
  ogType?: string;
}

/**
 * Single parameter extracted from an HTML form control.
 */
export interface ActionParameter {
  name: string;
  type: string;
  required: boolean;
  label?: string;
  placeholder?: string;
  defaultValue?: string;
  options?: string[];
  selector?: string;
}

/**
 * Semantic action translated from an HTML `<form>` element.
 */
export interface AgentAction {
  title: string;
  method: string;
  endpoint: string;
  contentType: string;
  parameters: ActionParameter[];
  submitLabel?: string;
  submitSelector?: string;
  selector?: string;
}

/**
 * Summary counts of internal vs external navigation links found on the page.
 */
export interface LinksCount {
  internal: number;
  external: number;
}

/**
 * Agent-focused metadata hints derived from page semantics, forms, and schemas.
 */
export interface AgentMetadata {
  authRequired: boolean;
  actions: string[];
  linksCount: LinksCount;
  contentType: string;
  /** Security/prompt-injection warnings detected during conversion. */
  securityWarnings?: string[];
  /** Number of secret/PII redactions performed when `redactSecrets` is enabled. */
  redactions?: number;
}

/**
 * Options for the HTML-to-Markdown transformer.
 */
export interface TransformOptions {
  /**
   * Base URL used to resolve relative `<a href>` and `<img src>` URLs.
   */
  baseUrl?: string;
  /**
   * Tags to strip completely along with their descendants.
   * Merged with default noise tags unless `replaceDefaultRemoveTags` is true.
   */
  removeTags?: string[];
  /**
   * When true, `removeTags` replaces the default list instead of extending it.
   * @default false
   */
  replaceDefaultRemoveTags?: boolean;
  /**
   * Tags to explicitly preserve even if present in the default removal list
   * (for example, `['footer']` or `['aside']`).
   */
  keepTags?: string[];
  /**
   * Strip elements matching heuristic ad, cookie-banner, tracking, and
   * navigation/sidebar class, id, role, or aria attributes.
   * @default true
   */
  aggressiveNoiseReduction?: boolean;
  /**
   * Additional regex patterns tested against normalized `class` / `id` tokens
   * to remove noisy elements.
   */
  noiseClassPatterns?: RegExp[];
  /**
   * When a single `<main>`, `<article>`, or `[role="main"]` container exists
   * with substantial content, prefer extracting from it over the full `<body>`.
   * @default true
   */
  preferMainContent?: boolean;
  /**
   * Include images (`![alt](src)`) in the generated Markdown.
   * @default true
   */
  includeImages?: boolean;
  /**
   * Prepend YAML frontmatter containing extracted title, description, canonical URL, etc.
   * @default false
   */
  includeFrontmatter?: boolean;
  /**
   * Enable Agentic Markdown features (form action translation, JSON-LD extraction,
   * selector annotations, and extended agent frontmatter).
   * Set to `false` for pure minimal passive reading mode.
   * @default true
   */
  agentic?: boolean;
  /**
   * Extract and sanitize `<script type="application/ld+json">` schemas into a
   * ` ```json:ld ` block below the frontmatter. Defaults to the value of `agentic`.
   */
  extractJsonLd?: boolean;
  /**
   * Translate `<form>` elements and controls into structured Markdown Action Blocks.
   * Defaults to the value of `agentic`.
   */
  mapForms?: boolean;
  /**
   * Annotate clickable links, buttons, forms, and inputs with explicit CSS/ARIA
   * identifiers (`#id`, `data-testid`, `aria-label`) or compact synthetic refs.
   * Defaults to the value of `agentic`.
   */
  injectSelectors?: boolean;
  /**
   * Expand YAML frontmatter with `auth_required`, `actions`, `links_count`, and
   * `content_type` when `includeFrontmatter` is enabled. Defaults to `agentic`.
   */
  extendedFrontmatter?: boolean;
  /**
   * Character used for ATX headings. Currently always `'#'`.
   */
  headingStyle?: 'atx';
  /**
   * Character used for unordered list markers.
   * @default '-'
   */
  bulletListMarker?: '-' | '*' | '+';
  /**
   * Fence string used for code blocks.
   * @default '```'
   */
  codeFence?: '```' | '~~~';
  /**
   * Align table columns with padding spaces for human readability.
   * @default true
   */
  prettyTables?: boolean;
  /**
   * Optional custom heading fallback when no `<h1>` is present in content
   * and a `<title>` exists in `<head>`.
   * @default false
   */
  prependTitleIfMissingH1?: boolean;
  /**
   * Maximum input HTML size in UTF-8 bytes before skipping transformation
   * as a safety guard against oversized payloads.
   * @default 5_242_880 (5 MiB)
   */
  maxHtmlBytes?: number;
  /**
   * Maximum DOM nesting depth allowed in the HTML parser to guard against
   * pathological deeply nested markup.
   * @default 256
   */
  maxDepth?: number;
  /**
   * Optional approximate token budget for the output Markdown.
   * Preserves frontmatter, JSON-LD, headings, and Action Blocks while cleanly
   * truncating lower-priority body prose.
   */
  maxTokens?: number;
  /**
   * Strip invisible zero-width/bidi characters, drop visually hidden text styles
   * (`opacity:0`, `font-size:0`, `color:transparent`), and flag likely prompt-injection
   * patterns in `agentMetadata.securityWarnings`.
   * @default true
   */
  sanitizePromptInjection?: boolean;
  /**
   * Redact high-confidence secrets/API keys (OpenAI/Stripe, GitHub, AWS, Google, Bearer)
   * and elements annotated with `data-ai-redact` / `data-ai-sensitive`.
   * @default true
   */
  redactSecrets?: boolean;
  /**
   * Also redact email addresses when `redactSecrets` is enabled.
   * @default false
   */
  redactEmails?: boolean;
}

/**
 * Full output of HTML-to-Markdown transformation.
 */
export interface TransformResult {
  /** Generated Markdown string. */
  markdown: string;
  /** Extracted HTML metadata. */
  metadata: DocumentMetadata;
  /** Approximate LLM token count (~4 characters per token). */
  estimatedTokens: number;
  /** Deterministic FNV-1a hash of the cleaned Markdown for ETag / semantic change detection. */
  semanticHash: string;
  /** True when `maxTokens` truncated the Markdown body. */
  truncated?: boolean;
  /** Sanitized JSON-LD schemas extracted from the document (when enabled). */
  jsonLd?: Record<string, unknown>[];
  /** Structured actions translated from HTML forms (when enabled). */
  actions?: AgentAction[];
  /** Agent capability hints derived from document semantics (when enabled). */
  agentMetadata?: AgentMetadata;
}

/**
 * Configuration options for the in-memory LRU + SWR cache.
 */
export interface CacheOptions {
  /**
   * Maximum number of entries kept in cache.
   * @default 500
   */
  maxEntries?: number;
  /**
   * Maximum estimated memory footprint in bytes.
   * @default 52_428_800 (50 MiB)
   */
  maxBytes?: number;
  /**
   * Freshness time-to-live in milliseconds.
   * @default 300_000 (5 minutes)
   */
  ttl?: number;
  /**
   * Stale-while-revalidate grace window in milliseconds after `ttl` expires.
   * During this window, cached values are served immediately while revalidating
   * asynchronously in the background.
   * @default 60_000 (1 minute)
   */
  staleWhileRevalidate?: number;
  /**
   * Optional custom clock function (useful for deterministic tests).
   * @default () => Date.now()
   */
  now?: () => number;
}

/**
 * Cache lookup status.
 */
export type CacheStatus = 'hit' | 'stale' | 'miss';

/**
 * Runtime cache telemetry snapshot.
 */
export interface CacheStats {
  hits: number;
  staleHits: number;
  misses: number;
  evictions: number;
  size: number;
  byteSize: number;
}

/**
 * Options for injecting discovery `<link>` tags into HTML `<head>` and HTTP headers.
 */
export interface HeaderInjectionOptions {
  /**
   * Alternate Markdown URL for `<link rel="alternate" type="text/markdown" href="...">`.
   * If omitted, derived from the request URL when provided.
   */
  markdownUrl?: string;
  /**
   * Optional `title` attribute on the injected `<link>` tag.
   */
  title?: string;
  /**
   * Optional `/llms.txt` URL to also advertise via
   * `<link rel="describedby" type="text/plain" href="...">`.
   */
  llmsTxtUrl?: string;
  /**
   * Whether to inject the `<link rel="alternate" ...>` HTML tag into `<head>`.
   * @default true
   */
  injectHeadLink?: boolean;
  /**
   * Whether to also emit an HTTP `Link` response header pointing to the Markdown twin.
   * @default true
   */
  emitLinkHeader?: boolean;
  /**
   * Cloudflare Content-Signal usage policy emitted as `Content-Signal` HTTP header
   * (e.g. `{ aiTrain: false, search: true, aiInput: true }`).
   * Pass `false` to omit.
   */
  contentSignal?: ContentSignalPolicy | string | false;
}

/**
 * Single page entry used when generating `/llms.txt` and `/llms-full.txt`.
 */
export interface LlmsPageEntry {
  /** Display title for the page. */
  title: string;
  /** Canonical URL or site-relative path to the page (or its `.md` twin). */
  url: string;
  /** Short one-line description displayed after the link. */
  description?: string;
  /** Logical section heading (e.g. `'Docs'`, `'API'`, `'Blog'`, `'Pages'`). */
  section?: string;
  /** Optional full Markdown content (used when generating `/llms-full.txt`). */
  content?: string;
  /** Optional inferred content type (e.g. `'article'`, `'product'`, `'auth'`). */
  contentType?: string;
  /** Optional flag indicating the page requires authentication. */
  authRequired?: boolean;
  /** Optional number of detected interactive actions on the page. */
  actionsCount?: number;
  /** Optional estimated LLM token count for the Markdown twin. */
  estimatedTokens?: number;
}

/**
 * Configuration for generating standard `/llms.txt` and `/llms-full.txt` files.
 */
export interface LlmsConfig {
  /** Site or project name rendered as the top-level `# Title`. */
  title: string;
  /** Concise site summary rendered as a `>` blockquote beneath the title. */
  description?: string;
  /** Optional extra prose placed between the summary blockquote and sections. */
  details?: string;
  /** Ordered list of pages to index. */
  pages: LlmsPageEntry[];
  /** Explicit ordering of section names. Unlisted sections appear afterward alphabetically. */
  sectionOrder?: string[];
  /** Default section name for pages without an explicit `section`. @default 'Pages' */
  defaultSection?: string;
  /** Optional section placed last as `## Optional` per llmstxt.org convention. */
  optionalPages?: LlmsPageEntry[];
}

/**
 * High-level options for `createMirror()`.
 */
export interface MirrorOptions {
  /** Detection rules for AI bots and `Accept: text/markdown`. */
  detector?: DetectorOptions;
  /** HTML-to-Markdown conversion options. */
  transform?: TransformOptions;
  /** Cache configuration, or `false` to disable caching. */
  cache?: CacheOptions | false;
  /** Header and `<head>` link injection options. */
  headers?: Omit<HeaderInjectionOptions, 'markdownUrl'>;
}
