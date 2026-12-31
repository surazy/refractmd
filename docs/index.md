---
title: "refractmd — Agentic Markdown, llms.txt, OpenAPI 3.1 & MCP for Websites"
description: "Zero-dependency TypeScript library for Agentic Markdown, AI SEO audits, llms.txt, OpenAPI 3.1, MCP servers, and W3C WebMCP across Node and Edge."
url: "https://surazy.github.io/refractmd/"
author: Surazy
lang: en
content_type: website
auth_required: false
actions: []
links_count:
  internal: 0
  external: 8
---

```json:ld
{
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": "https://surazy.github.io/refractmd/#website",
      "name": "refractmd",
      "url": "https://surazy.github.io/refractmd/",
      "description": "Official documentation for refractmd, a zero-dependency TypeScript library for Agentic Markdown, llms.txt, OpenAPI 3.1, MCP servers, and W3C WebMCP."
    },
    {
      "@type": "SoftwareSourceCode",
      "@id": "https://surazy.github.io/refractmd/#software",
      "name": "refractmd",
      "version": "0.2.0",
      "description": "Lightweight, zero-runtime-dependency TypeScript library that serves AI-friendly Agentic Markdown twins of websites via HTTP content negotiation and generates /llms.txt, /llms-full.txt, /actions.json, robots.txt, OpenAPI 3.1, MCP servers, and W3C WebMCP descriptors.",
      "url": "https://surazy.github.io/refractmd/",
      "codeRepository": "https://github.com/surazy/refractmd",
      "programmingLanguage": "TypeScript",
      "runtimePlatform": "Node.js, Cloudflare Workers, Deno, Bun, Edge",
      "license": "https://opensource.org/licenses/MIT",
      "author": {
        "@type": "Person",
        "name": "Surazy",
        "url": "https://github.com/surazy"
      },
      "downloadUrl": "https://www.npmjs.com/package/refractmd",
      "keywords": "agentic markdown, llms.txt, html to markdown, content negotiation, openapi 3.1, mcp, webmcp, rag chunking"
    },
    {
      "@type": "TechArticle",
      "@id": "https://surazy.github.io/refractmd/#docs",
      "headline": "refractmd Documentation — Agentic Markdown, llms.txt, OpenAPI 3.1 & MCP",
      "description": "Complete guide covering installation, 12 subpath exports, content negotiation, HTML to Markdown transformation, form action mapping, JSON-LD extraction, safety guards, RAG chunking, CLI reference, and 10+ framework adapters.",
      "url": "https://surazy.github.io/refractmd/",
      "image": "https://surazy.github.io/refractmd/og-image.png",
      "inLanguage": "en",
      "author": {
        "@type": "Person",
        "name": "Surazy",
        "url": "https://github.com/surazy"
      },
      "about": {
        "@id": "https://surazy.github.io/refractmd/#software"
      },
      "dateModified": "2026-12-31"
    },
    {
      "@type": "FAQPage",
      "@id": "https://surazy.github.io/refractmd/#faq",
      "mainEntity": [
        {
          "@type": "Question",
          "name": "What is refractmd?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "refractmd is a zero-runtime-dependency TypeScript library that serves AI-friendly Agentic Markdown twins of websites via HTTP content negotiation (Accept: text/markdown, .md URL extensions, and AI User-Agents) and generates /llms.txt, /llms-full.txt, /actions.json, OpenAPI 3.1, MCP servers, and W3C WebMCP descriptors."
          }
        },
        {
          "@type": "Question",
          "name": "Does refractmd have any heavy dependencies like JSDOM or Puppeteer?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "No. refractmd has zero runtime dependencies and uses a custom single-pass HTML5-aware tokenizer and mini-DOM, making its core, MCP server, and edge adapters compatible with Node.js, Cloudflare Workers, Next.js Edge, Hono, SvelteKit, and Nuxt."
          }
        },
        {
          "@type": "Question",
          "name": "Which frameworks does refractmd support?",
          "acceptedAnswer": {
            "@type": "Answer",
            "text": "refractmd ships dedicated subpath adapters for Fastify, Express, Hono, Cloudflare Workers, Next.js, Vite, Astro, SvelteKit, and Nuxt, plus a standalone MCP server entrypoint (refractmd/mcp) and CLI (npx refractmd)."
          }
        }
      ]
    }
  ]
}
```

Agentic Web Protocol · TypeScript

# Refract your HTML for AI agents.

`refractmd` is a **zero-runtime-dependency** TypeScript library that serves **Agentic Markdown** twins via HTTP content negotiation and generates `/llms.txt`, `/llms-full.txt`, `/actions.json`, `robots.txt`, **OpenAPI 3.1**, **MCP servers**, and **W3C WebMCP** descriptors.

[Get Started](#quickstart) {ref="link-1"} [View on GitHub](https://github.com/surazy/refractmd) {ref="link-2"}

[Button: npm] {ref="btn-1"} [Button: pnpm] {ref="btn-2"} [Button: yarn] {ref="btn-3"} [Button: bun] {ref="btn-4"}

[Button: Copy] {#install-copy aria-label="Copy install command"}

$npm install refractmd

0

Runtime dependencies

12

Subpath exports

~56%

Avg token savings

82 / 82

Passing tests

[Button: Agentic Markdown] {#prev-md-tab} [Button: Input HTML] {#prev-html-tab} [Button: MCP Tool Output] {#prev-mcp-tab}

Accept: text/markdown

````markdown
---
title: "Acme Pricing"
content_type: product
auth_required: false
actions:
  - POST /api/checkout
links_count: { internal: 2, external: 1 }
---
```json:ld
{ "@context": "https://schema.org", "@type": "Product", "name": "Acme Pro" }
```

# Simple Pricing

### Action: Checkout Plan {#checkout-form}
- **Endpoint:** `POST /api/checkout`
- **Parameters:**
  - `plan` (select, required): "pro" | Options: ["free","pro","enterprise"] {#plan}
  - `email` (email, required): string | Placeholder: "you@company.com" {#email}
- **Submit:** [Button: Start Checkout] {data-testid="checkout-submit"}
````

- **Pure TypeScript** with dual **ESM + CJS** builds and bundled `.d.ts` / `.d.cts` declarations via `tsup`.
- **Zero heavy dependencies** — custom HTML5-aware tokenizer and mini-DOM (no JSDOM, Puppeteer, or `domino`).
- **Edge-native core** — `core`, `mcp`, `next`, `hono`, `cloudflare`, `sveltekit`, and `nuxt` contain zero Node-only imports.
- **Active agent protocol** — goes beyond passive reading with structured Form Action Blocks, JSON-LD extraction, explicit/synthetic DOM selectors, prompt-injection defense, and secret redaction.

## Installation & Subpath Exports

bash

```bash
npm install refractmd
# or link locally during development
npm link
```

All framework peers (`fastify`, `next`, `vite`) are optional. Import only the entrypoint you need:

| Subpath                        | Runtime     | Primary Exports                                                                                                                                                        |
| ------------------------------ | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `refractmd` / `refractmd/core` | Node & Edge | Detector, HTML→Markdown transformer, Agentic Markdown, OpenAPI/MCP/WebMCP, safety, RAG chunker, cache, headers, discovery, rules, telemetry, auditor, `createMirror()` |
| `refractmd/mcp`                | Node & Edge | `createMcpServer`, `createMcpHttpHandler`, `startMcpStdioServer`                                                                                                       |
| `refractmd/fastify`            | Node        | `refractMdPlugin`, `createMarkdownRewriteUrl`                                                                                                                          |
| `refractmd/express`            | Node        | `createExpressRefractMD`                                                                                                                                               |
| `refractmd/hono`               | Node & Edge | `createHonoRefractMD`, `createLlmsRoute`, `createLlmsFullRoute`, `createActionsJsonRoute`                                                                              |
| `refractmd/cloudflare`         | Edge        | `createCloudflareWorker`                                                                                                                                               |
| `refractmd/next`               | Node & Edge | `createRefractMDMiddleware`, `createRefractMDHandler`, `transformResponseToMarkdown`, `createLlmsHandler`, `createLlmsFullHandler`                                     |
| `refractmd/vite`               | Build       | `refractMdPlugin`, `generateBuildMirror`                                                                                                                               |
| `refractmd/astro`              | Build       | `refractMdAstro`                                                                                                                                                       |
| `refractmd/sveltekit`          | Node & Edge | `createSvelteKitRefractMD`                                                                                                                                             |
| `refractmd/nuxt`               | Node & Edge | `createNuxtRefractMD`, `createNitroLlmsHandler`, `createNitroLlmsFullHandler`, `createNitroActionsHandler`                                                             |
| `npx refractmd`                | CLI         | `inspect`, `openapi`, `mcp`, `webmcp`, `audit`, `build`, `crawl`                                                                                                       |

## Architecture Pipeline

Every incoming HTML request passes through a deterministic, single-pass pipeline with zero external DOM overhead:

01 / DETECT **Client Negotiation**

Checks `.md` extension, query override, `Accept: text/markdown` (with `q` values), AI User-Agents, and optional async `verifyBot`.

02 / PARSE **Mini-DOM Tokenizer**

Single-pass parser with raw-text handling, void/auto-close elements, HTML entity decoding, and `maxDepth` + `maxHtmlBytes` guards.

03 / TRANSFORM **Agentic Markdown**

Extracts JSON-LD & metadata, honors `data-ai-*` directives, strips ads/hidden text, maps forms to Action Blocks, and injects selectors.

04 / PROTECT **Safety & Budget**

Strips zero-width/bidi chars, redacts API keys, flags prompt injections, and optionally truncates to `maxTokens`.

05 / SERVE **Cache & Headers**

LRU+SWR cache keyed by URL + FNV-1a hash, weak `ETag` / `304`, `Vary: Accept`, `Content-Signal`, and `x-markdown-tokens`.

## Quick Start

typescript

```ts
import { createMirror, generateLlmsTxt } from 'refractmd/core';

const mirror = createMirror({
  cache: { maxEntries: 500, ttl: 5 * 60_000, staleWhileRevalidate: 60_000 },
  transform: {
    agentic: true,
    includeFrontmatter: true,
    prettyTables: true,
  },
  headers: {
    llmsTxtUrl: '/llms.txt',
    contentSignal: { aiTrain: true, search: true, aiInput: true },
  },
  routes: [
    { match: '/admin/*', disabled: true },
    { match: '/docs/**', transform: { maxTokens: 2000 } },
  ],
});

const detection = await mirror.detectAsync(request.headers, request.url);
if (detection.matched) {
  const { markdown, estimatedTokens, semanticHash, cacheStatus } = mirror.convert(url, html);
}

// Regular browsers receive Vary: Accept, Link headers, and injected <head> links
const htmlWithLinks = mirror.injectHead(html, '/pricing', 'Pricing', '/llms.txt');

const llmsTxt = generateLlmsTxt({
  title: 'Acme Docs',
  description: 'Developer documentation mirrored in Agentic Markdown.',
  pages: [
    {
      title: 'Pricing',
      url: 'https://acme.dev/pricing/index.md',
      description: 'Compare plans and checkout',
      section: 'Docs',
      contentType: 'product',
      actionsCount: 1,
      estimatedTokens: 440,
    },
  ],
});
```

## Client Detector & `.md` Suffix Routing

`detectAiClient(headers, options?, url?)` inspects both Web `Headers` and Node.js header objects. `detectAiClientAsync()` adds async bot verification for spoofed User-Agent defense.

| Option                     | Default     | Description                                                                                          |
| -------------------------- | ----------- | ---------------------------------------------------------------------------------------------------- |
| `checkAcceptHeader`        | `true`      | Matches `text/markdown` or `text/x-markdown` with quality `q > 0`.                                   |
| `requireHigherQuality`     | `false`     | Requires `q(text/markdown) >= q(text/html)` when both appear.                                        |
| `checkMarkdownExtension`   | `true`      | Matches Vercel-style twin paths ending in `.md` (e.g. `/pricing.md`).                                |
| `checkUserAgent`           | `true`      | Matches 30+ built-in AI agents (case-insensitive substring).                                         |
| `includeDefaultUserAgents` | `true`      | Set `false` to rely only on `customUserAgents`.                                                      |
| `customUserAgents`         | `[]`        | Additional strings or `RegExp` patterns.                                                             |
| `excludeUserAgents`        | `[]`        | Patterns that force `matched: false`.                                                                |
| `queryOverride`            | `undefined` | Optional override, e.g. `{ param: 'format', value: 'markdown' }`.                                    |
| `excludePaths`             | `undefined` | Path prefixes or `RegExp` patterns to skip (e.g. `['/api/']`).                                       |
| `verifyBot`                | `undefined` | Async hook invoked by `detectAiClientAsync()` to validate bot IPs, rDNS, or Web Bot Auth signatures. |

**Built-in User-Agents include:** `GPTBot`, `ChatGPT-User`, `OAI-SearchBot`, `ClaudeBot`, `Claude-Web`, `anthropic-ai`, `PerplexityBot`, `Perplexity-User`, `Bytespider`, `Google-Extended`, `Applebot-Extended`, `CCBot`, `FacebookBot`, `Meta-ExternalAgent`, `Meta-ExternalFetcher`, `cohere-ai`, `Amazonbot`, `DuckAssistBot`, `YouBot`, `MistralAI-User`, `AI2Bot`, `Diffbot`, `Scrapy`, and more.

Use `stripMarkdownExtension('/pricing.md')` to map twin paths back to their HTML origin route (`/pricing`, `/index.md → /`, `/docs/intro/index.md → /docs/intro/`).

## HTML → Markdown Transformer

`transformHtml(html, options?)` returns `{ markdown, metadata, estimatedTokens, semanticHash, truncated?, jsonLd?, actions?, agentMetadata? }`. `htmlToMarkdown(html, options?)` returns just the Markdown string.

| Option                                    | Default               | Description                                                                                                                                                                                                                         |
| ----------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `baseUrl`                                 | `undefined`           | Resolves relative `<a href>`, `<img src>`, and `<form action>` URLs (RFC 3986 compliant, including trailing-slash directories).                                                                                                     |
| `removeTags` / `replaceDefaultRemoveTags` | Built-in list         | Strips `script`, `style`, `svg`, `math`, `iframe`, `nav`, `footer`, `noscript`, `template`, `canvas`, `video`, `audio`, `object`, `embed`, `dialog`, `menu`, `head`, `aside`. Interactive form tags are kept when `mapForms: true`. |
| `keepTags`                                | `undefined`           | Explicitly preserve tags from the default removal list (e.g. `['footer']`).                                                                                                                                                         |
| `aggressiveNoiseReduction`                | `true`                | Token-anchored removal of ad slots, cookie/GDPR banners, newsletter popups, social bars, sidebars, tracking pixels, and `aria-hidden="true"` (avoids false positives like `.address` or `.download`).                               |
| `preferMainContent`                       | `true`                | Prefers a single `<main>`, `[role="main"]`, or `<article>` container with substantial text.                                                                                                                                         |
| `includeImages`                           | `true`                | Includes images (skipping 0×0 / 1×1 tracking pixels and empty GIF beacons).                                                                                                                                                         |
| `includeFrontmatter`                      | `false`               | Prepends YAML frontmatter (`title`, `description`, `url`, `author`, `published`, `lang`).                                                                                                                                           |
| `prettyTables`                            | `true`                | Pads columns cleanly, honors alignments (`:---`, `:---:`, `---:`), escapes `\|`, handles `colspan`, and promotes first row if `<thead>` is missing.                                                                                 |
| `bulletListMarker` / `codeFence`          | `'-'` / ````'```'```` | Customize list markers and dynamic-length code fences with language class extraction.                                                                                                                                               |
| `prependTitleIfMissingH1`                 | `false`               | Prepends `# <title>` if no `<h1>` is present.                                                                                                                                                                                       |
| `maxHtmlBytes`                            | `5_242_880`           | 5 MiB guard; throws `HtmlSizeLimitError` (HTTP adapters skip gracefully with `x-refractmd: skipped-too-large`).                                                                                                                     |
| `maxDepth`                                | `256`                 | Caps DOM nesting depth against adversarial deeply nested HTML.                                                                                                                                                                      |
| `maxTokens`                               | `undefined`           | Priority token budget cap (see [Token Budget](#budget-rag) {ref="link-3"}).                                                                                                                                                         |

## Agentic Markdown

Enabled by default (`agentic: true`). Set `agentic: false` for minimal passive reading mode, or toggle individual flags: `extractJsonLd`, `mapForms`, `injectSelectors`, and `extendedFrontmatter`.

### 1. Semantic Action & Form Mapping

Captures `action`, `method`, `enctype` / `data-content-type`, labels (`<label for>`, wrapping label, `aria-label`), placeholders, `required` flags, default values, `<select>` options, merged radio groups, checkboxes, hidden inputs, and submit button metadata:

markdown

```markdown
### Action: Checkout Plan {#checkout-form aria-label="Checkout Plan"}
- **Endpoint:** `POST /api/checkout`
- **Content-Type:** `application/json`
- **Parameters:**
  - `plan` (select, required): "pro" | Options: ["free","pro","enterprise"] {#plan-select}
  - `email` (email, required): string | Placeholder: "you@company.com" | Label: "Work Email" {#email-input}
  - `newsletter` (checkbox, optional): "true" {ref="input-1"}
- **Submit:** [Button: Start Checkout] {data-testid="checkout-submit"}
```

### 2. Actionable Selectors

Preserves explicit `id` (`#id`), `data-testid`, and `aria-label` attributes on links, buttons, forms, and inputs. When none exist, injects compact sequential synthetic refs (`{ref="link-1"}`, `{ref="btn-1"}`, `{ref="input-1"}`, `{ref="form-1"}`, `{ref="select-1"}`, `{ref="textarea-1"}`).

### 3. Sanitized JSON-LD Extraction

Parses `<script type="application/ld+json">`, skips malformed JSON gracefully, strips prototype-pollution keys (`__proto__`, `constructor`, `prototype`), escapes `</script`, caps recursion depth, and injects a ```` ```json:ld ```` block directly below the frontmatter.

### 4. Extended YAML Frontmatter

yaml

```yaml
---
title: "Acme Pricing & Plans"
description: "Compare Free, Pro, and Enterprise tiers."
lang: en
content_type: product
auth_required: false
actions:
  - POST /api/checkout
links_count:
  internal: 4
  external: 2
---
```

## Declarative Author Directives

Override heuristics directly in HTML markup with zero configuration:

| Attribute                              | Behavior                                                                            |
| -------------------------------------- | ----------------------------------------------------------------------------------- |
| `data-ai-ignore` / `data-ai-exclude`   | Always strip element and its descendants, even inside `<main>`.                     |
| `data-ai-keep` / `data-ai-include`     | Always preserve element, even inside `<footer>`, `<aside>`, or noise classes.       |
| `data-ai-redact` / `data-ai-sensitive` | Replace element content with `[REDACTED]` and increment `agentMetadata.redactions`. |
| `data-ai-summary="..."`                | Prepend a `> **Summary:** ...` callout above the element's content.                 |
| `data-ai-action="..."`                 | Override the Action Block title derived for a `<form>`.                             |

## Security & Prompt-Injection Safety

Enabled by default (`sanitizePromptInjection: true`, `redactSecrets: true`, `redactEmails: false`):

- **Visually hidden text removal** — strips `display: none`, `visibility: hidden`, `opacity: 0`, `font-size: 0`, `color: transparent`, and negative off-screen `text-indent`.
- **Invisible character stripping** — removes zero-width spaces and directional bidi override characters (`\u200B`–`\u200F`, `\u202A`–`\u202E`, `\u2060`–`\u206F`, `\uFEFF`).
- **Prompt-injection detection** — scans cleaned Markdown for common override/exfiltration phrases and populates `agentMetadata.securityWarnings` without corrupting legitimate prose.
- **Secret & PII redaction** — replaces high-confidence API key patterns (`sk-...`, `ghp_...`, `AKIA...`, `AIza...`, `Bearer ...`) with `[REDACTED_SECRET]`, and optionally masks emails with `[REDACTED_EMAIL]`.

Always treat extracted Markdown from untrusted origins as data, never executable instructions. Review `agentMetadata.securityWarnings` in automated ingestion pipelines.

## Token Budget & Heading-Aware RAG Chunker

### Priority Truncation (`maxTokens`)

`applyTokenBudget(markdown, { maxTokens, sourceUrl })` (or `transformHtml(html, { maxTokens })`) keeps YAML frontmatter, ```` ```json:ld ````, primary headings, and Action Blocks first, then trims lower-priority prose with a continuation notice and sets `x-markdown-truncated: 1` on HTTP responses.

### RAG Chunker (`chunkMarkdown`)

typescript

```ts
import { chunkMarkdown } from 'refractmd/core';

const chunks = chunkMarkdown(markdown, {
  maxChunkTokens: 500,
  overlapTokens: 50,
  splitLevel: 3, // split on h1-h3
  includeHeadingContext: true,
  sourceUrl: 'https://acme.dev/docs/auth',
});
// Each chunk: { id, index, headings, headingPath, content, estimatedTokens, metadata }
```

Never splits inside fenced code blocks (```` ``` ```` or `~~~`). Deterministic FNV-1a `id` makes vector DB upserts idempotent.

## Headers, `Content-Signal` & Weak `ETag` / `304`

- `Vary: Accept` — appended idempotently so CDNs cache HTML and Markdown separately.
- `Content-Signal` — aligned with Cloudflare's Content Signals framework (defaults to `ai-train=yes, search=yes, ai-input=yes`; pass `contentSignal: { aiTrain: false, search: true, aiInput: true }` or `false` to omit).
- `Link` + HTML `<head>` injection — idempotently injects `<link rel="alternate" type="text/markdown" href="...">` and `<link rel="describedby" type="text/plain" href="/llms.txt">`.
- Weak `ETag` & `304 Not Modified` — `buildWeakEtag(result.semanticHash)` emits `W/"<fnv1a>"` ignoring script/ad/nonce churn; `matchesIfNoneMatch()` handles weak/strong comparisons, lists, and `*`.
- `X-RefractMD` (`hit` | `stale` | `miss` | `skipped-too-large`), `X-Markdown-Tokens`, and `X-Markdown-Truncated`.

## `/llms.txt` & `/llms-full.txt`

Follows the `llmstxt.org` specification with optional compact agent capability hints when available:

markdown

```markdown
# Acme API

> Developer docs mirrored in Agentic Markdown.

## Docs

- [Pricing](https://acme.dev/pricing/index.md): Compare tiers [product, 1 action, ~440 tokens]
- [Sign In](https://acme.dev/login/index.md): Authenticate [auth, auth required, 1 action]
```

## AI-Aware `robots.txt` & `sitemap.xml`

typescript

```ts
import {
  generateLlmsFromSitemap,
  generateRobotsTxt,
  parseSitemapXml,
} from 'refractmd/core';

const robots = generateRobotsTxt({
  siteUrl: 'https://acme.dev',
  allowAiBots: ['GPTBot', 'ClaudeBot'],
  disallowAiBots: ['Bytespider'],
  disallowPaths: ['/admin/'],
  contentSignal: { aiTrain: false, search: true, aiInput: true },
});

const parsed = parseSitemapXml(sitemapXml); // supports <urlset> & <sitemapindex>
const llmsConfig = generateLlmsFromSitemap(sitemapXml, { title: 'Acme', maxPages: 100 });
```

## OpenAPI 3.1, MCP Tools, `/actions.json` & W3C WebMCP

typescript

```ts
import {
  actionsToMcpTools,
  actionsToOpenApi,
  actionsToWebMcp,
  generateActionsManifest,
  generateWebMcpScript,
  transformHtml,
} from 'refractmd/core';

const { actions = [] } = transformHtml(html, { baseUrl: 'https://acme.dev/pricing' });

const openapi = actionsToOpenApi(actions, { title: 'Acme API', serverUrl: 'https://acme.dev' });
const mcpTools = actionsToMcpTools(actions);
const manifest = generateActionsManifest({
  title: 'Acme',
  siteUrl: 'https://acme.dev',
  pages: [{ title: 'Pricing', url: 'https://acme.dev/pricing', actions }],
});

// W3C WebMCP descriptors + browser registration snippet
const webMcpTools = actionsToWebMcp(actions); // readOnlyHint, destructiveHint, idempotentHint
const browserSnippet = generateWebMcpScript(actions);
```

## Live MCP Server (`refractmd/mcp`)

Zero-dependency JSON-RPC 2.0 server supporting `initialize`, `ping`, `tools/list`, `tools/call`, `resources/list`, and `resources/read`. Exposes `read_page`, `search_llms_txt`, and one tool per discovered form action (dry-run by default unless `allowActionExecution: true` or a custom `actionExecutor` is provided).

typescript

```ts
import { createMcpHttpHandler, createMcpServer, startMcpStdioServer } from 'refractmd/mcp';

const server = createMcpServer({
  name: 'acme-docs-mcp',
  siteUrl: 'https://acme.dev',
  llms: { title: 'Acme', pages: [] },
  actions: [],
  allowActionExecution: false,
});

// Streamable HTTP (Next.js / Hono / Cloudflare Workers / Node)
export const POST = createMcpHttpHandler(server);

// Or stdio transport (Claude Desktop / Cursor)
startMcpStdioServer(server);
```

## LRU + SWR Cache & Cache Warming

- **O(1) LRU eviction** with both `maxEntries` (default `500`) and `maxBytes` (default 50 MiB).
- **TTL + Stale-While-Revalidate** (`ttl: 300_000`, `staleWhileRevalidate: 60_000`) with in-flight promise deduplication.
- **Content-hash invalidation** via pure-TS dual 32-bit FNV-1a (`generateCacheKey(url, html)`).
- **Pre-warming** via `await mirror.warm(urls, { concurrency: 4, fetcher? })`.

## Per-Route Rules & Telemetry Stats

typescript

```ts
import { createMirror, createStatsCollector } from 'refractmd/core';

const stats = createStatsCollector(500);
const mirror = createMirror({
  stats,
  routes: [
    { match: '/admin/*', disabled: true },
    { match: '/blog/**', transform: { agentic: false } },
    { match: /^\/docs\//, transform: { maxTokens: 2000 }, cacheTtl: 10 * 60_000 },
  ],
});

// Snapshot: totalRequests, mirroredRequests, notModifiedResponses,
// cacheHitRate, totalTokensSaved, botBreakdown, topRoutes
console.log(stats.snapshot());
```

## AI-Readiness Auditor

`auditHtmlForAi(html, { headers?, baseUrl? })` scores any page **0–100 (Grade A–F)** across 9 weighted checks:

| Check                                         | Max Points |
| --------------------------------------------- | ---------- |
| Document `<title>` present                    | 10         |
| Meta description present                      | 10         |
| Primary `<h1>` heading preserved              | 10         |
| Structured JSON-LD schema present             | 15         |
| Markdown / `llms.txt` discovery `<link>` tags | 15         |
| Forms have semantic labels / placeholders     | 10         |
| `Vary: Accept` & `Content-Signal` headers     | 10         |
| No prompt-injection patterns detected         | 10         |
| No exposed API keys or secrets detected       | 10         |

## AI SEO / GEO Toolkit

Optimize pages for citations across ChatGPT, Claude, Perplexity, and Google AI Overviews with zero-dependency auditing, automatic Schema.org synthesis, FAQ extraction, sitemap generation, and idempotent `<head>` injection:

typescript

```ts
import {
  auditAiSeo,
  extractFaqPairs,
  generateJsonLdFromHtml,
  generateSitemapXml,
  injectAiSeoHead,
} from 'refractmd/core';

// 1. Score 0-100 across discovery, schema, citability & technical signals
const report = auditAiSeo(html, {
  baseUrl: 'https://acme.dev/pricing',
  siteName: 'Acme',
  image: 'https://acme.dev/og.png',
  headers: response.headers,
});
console.log(report.score, report.grade, report.categories, report.recommendations);

// 2. Auto-synthesize Schema.org JSON-LD @graph (WebSite, TechArticle, FAQPage)
const jsonLd = generateJsonLdFromHtml(html, { url: 'https://acme.dev/pricing' });
const faqs = extractFaqPairs(html);

// 3. Idempotently inject missing canonical, OG, Twitter, llms.txt & JSON-LD tags
const enhancedHtml = injectAiSeoHead(html, {
  canonicalUrl: 'https://acme.dev/pricing',
  siteName: 'Acme',
  image: 'https://acme.dev/og.png',
});

// 4. Generate sitemap.xml including parallel .md twins
const sitemap = generateSitemapXml(
  [{ loc: 'https://acme.dev/', priority: '1.0' }],
  { includeMarkdownTwins: true, defaultLastmod: '2026-12-31' },
);
```

| Category                   | Max Points | What It Measures                                                                                                                                                                                          |
| -------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Discovery**              | 25         | Canonical URL, indexable/snippetable robots meta, Open Graph & Twitter cards, `llms.txt` / `text/markdown` links, `Vary: Accept` & `Content-Signal` headers.                                              |
| **Schema & Entities**      | 25         | JSON-LD presence, high-signal `@type` richness (`FAQPage`, `Article`, `Product`, `SoftwareApplication`, etc.), and entity completeness (`name`, `description`, `url`, `author`/`dateModified`).           |
| **Citability & AEO**       | 30         | Single H1 & clean hierarchy, concise answer-first opening paragraph (10–65 words), FAQ pairs / question headings, lists/tables/metrics, and E-E-A-T signals (author, freshness date, outbound citations). |
| **Technical & Multimodal** | 20         | Title (10–75 chars) & description (40–200 chars), image `alt` coverage, HTML→Markdown token savings, and clean prompt-injection / secret scan.                                                            |

## Framework Adapters

Drop-in adapters share the same core engine, caching layer, and discovery headers:

[Button: Fastify] {#tab-fastify} [Button: Express] {#tab-express} [Button: Next.js] {#tab-next} [Button: Hono] {#tab-hono} [Button: Cloudflare] {#tab-cloudflare} [Button: Vite / Astro] {#tab-vite} [Button: SvelteKit / Nuxt] {#tab-sveltekit}

typescript

```ts
import Fastify from 'fastify';
import { refractMdPlugin, createMarkdownRewriteUrl } from 'refractmd/fastify';

const app = Fastify({ rewriteUrl: createMarkdownRewriteUrl() });
await app.register(refractMdPlugin, {
  siteUrl: 'https://acme.dev',
  transform: { includeFrontmatter: true },
  headers: { contentSignal: { aiTrain: true, search: true, aiInput: true } },
  llms: { config: { title: 'Acme', pages: [] } },
  actions: { config: { title: 'Acme Actions', pages: [] } },
  robots: { siteUrl: 'https://acme.dev', allowAiBots: ['GPTBot'] },
  statsEndpoint: true, // mounts GET /_refractmd/stats
});
```

## CLI Reference (`npx refractmd`)

| Command                         | Description                                                                                                                                                                                                |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `refractmd inspect <url\|file>` | Show HTML vs Markdown size, token savings, `semanticHash`, content type, auth flag, JSON-LD & actions. Flags: `--json`, `--markdown`, `--minimal`, `--max-tokens <n>`.                                     |
| `refractmd openapi <url\|file>` | Emit OpenAPI 3.1.0 JSON for detected form actions.                                                                                                                                                         |
| `refractmd mcp <url\|file>`     | Emit MCP tool definitions JSON.                                                                                                                                                                            |
| `refractmd webmcp <url\|file>`  | Emit W3C WebMCP descriptors (add `--script` for inline browser tag).                                                                                                                                       |
| `refractmd audit <url\|file>`   | Score a page 0–100 (Grade A–F) for AI-readiness and safety. Flag: `--json`.                                                                                                                                |
| `refractmd seo <url\|file>`     | Run 100-point AI SEO / GEO audit, emit ready-to-paste `<head>` fixes, Schema.org JSON-LD, or `FAQPage` schema. Flags: `--json`, `--fix`, `--schema`, `--faq`, `--min-score <n>`.                           |
| `refractmd build <dir>`         | Generate parallel `.md` twins, enriched `llms.txt`, `llms-full.txt`, and `actions.json`.                                                                                                                   |
| `refractmd crawl <url>`         | Crawl a live origin (seeds from `sitemap.xml`) into `.md` files + `llms.txt`, `llms-full.txt`, `actions.json`, `openapi.json`, and `robots.txt`. Flags: `--out`, `--max-pages`, `--delay`, `--no-sitemap`. |

## Benchmarks & Package Stats

Measured with `npm run bench` (Node 22, synthetic HTML with tables, code, nav, ads, scripts, forms, and JSON-LD):

Small

3.8 KB HTML

1.6 KB MD

-56.8% tokens

Medium

22.9 KB HTML

10.2 KB MD

-55.3% tokens

Large

86.7 KB HTML

39.0 KB MD

-54.9% tokens

| Tier       | HTML    | Markdown | Token Savings | Median   | p95      | Throughput  |
| ---------- | ------- | -------- | ------------- | -------- | -------- | ----------- |
| **Small**  | 3.8 KB  | 1.6 KB   | 56.8%         | 0.66 ms  | 1.45 ms  | 1,197 ops/s |
| **Medium** | 22.9 KB | 10.2 KB  | 55.3%         | 5.29 ms  | 8.99 ms  | 175 ops/s   |
| **Large**  | 86.7 KB | 39.0 KB  | 54.9%         | 58.24 ms | 77.16 ms | 16 ops/s    |

**Slim build:** Minified dual ESM + CJS output with sourcemaps excluded from published npm files — **495.5 kB tarball** (1.5 MB unpacked, 61 files, 0 runtime dependencies).

## Ecosystem Comparison

| Capability                       | refractmd | Cloudflare MD  | markdown-for-agents | WebMCP        | Firecrawl / Jina |
| -------------------------------- | --------- | -------------- | ------------------- | ------------- | ---------------- |
| Origin-side, zero browser        | Yes       | CF only        | Yes                 | Browser API   | External API     |
| Zero runtime dependencies        | Yes       | Managed edge   | No                  | Spec          | No               |
| `Accept: text/markdown` & `.md`  | Yes       | Accept only    | Accept              | No            | No               |
| `Content-Signal` & `ETag`/`304`  | Yes       | Content-Signal | No                  | No            | No               |
| Form Action Blocks & selectors   | Yes       | No             | No                  | Browser tools | No               |
| JSON-LD `json:ld` block          | Yes       | No             | No                  | No            | Partial          |
| OpenAPI 3.1 + MCP + WebMCP       | Yes       | No             | No                  | WebMCP only   | MCP only         |
| Prompt-injection & secret guard  | Yes       | No             | No                  | No            | No               |
| RAG chunker & AI-readiness audit | Yes       | No             | No                  | No            | No               |

## Complete API Index (`refractmd/core`)

| Module                                    | Exports                                                                                                                                                                                                                                                        |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `detector`                                | `DEFAULT_AI_USER_AGENTS`, `detectAiClient`, `detectAiClientAsync`, `shouldServeMarkdown`, `getHeaderValue`                                                                                                                                                     |
| `parser`                                  | `parseHtml`, `findElement`, `findAllElements`, `getTextContent`, `decodeHtmlEntities`, `escapeHtmlAttribute`                                                                                                                                                   |
| `transformer`                             | `transformHtml`, `htmlToMarkdown`, `estimateTokens`, `DEFAULT_REMOVE_TAGS`, `HtmlSizeLimitError`                                                                                                                                                               |
| `agentic`                                 | `SelectorRegistry`, `extractJsonLdSchemas`, `renderJsonLdBlock`, `parseFormAction`, `renderAgentActionBlock`, `inferAuthRequired`, `countLinks`, `inferContentType`                                                                                            |
| `actions`                                 | `actionsToOpenApi`, `actionsToMcpTools`, `generateActionsManifest`, `actionsToWebMcp`, `generateWebMcpScript`                                                                                                                                                  |
| `safety`                                  | `isVisuallyHiddenStyle`, `stripInvisibleChars`, `detectPromptInjections`, `redactSecrets`                                                                                                                                                                      |
| `budget` / `chunker`                      | `applyTokenBudget`, `chunkMarkdown`                                                                                                                                                                                                                            |
| `headers`                                 | `appendVaryHeader`, `appendLinkHeader`, `deriveMarkdownUrl`, `stripMarkdownExtension`, `formatContentSignal`, `buildHeadDiscoveryTags`, `injectMarkdownLink`, `applyVaryAndLinkHeaders`, `buildWeakEtag`, `matchesIfNoneMatch`, `buildMarkdownResponseHeaders` |
| `llms` / `discovery`                      | `generateLlmsTxt`, `generateLlmsFullTxt`, `inferSectionFromPath`, `generateRobotsTxt`, `parseSitemapXml`, `generateLlmsFromSitemap`                                                                                                                            |
| `cache` / `rules` / `telemetry` / `audit` | `LRUCache`, `createCache`, `fastHash`, `generateCacheKey`, `matchRouteRule`, `createStatsCollector`, `auditHtmlForAi`                                                                                                                                          |
| `seo`                                     | `auditAiSeo`, `extractFaqPairs`, `generateJsonLdFromHtml`, `renderJsonLdScript`, `generateSitemapXml`, `injectAiSeoHead`                                                                                                                                       |
| `mirror`                                  | `createMirror` (`detect`, `detectAsync`, `convert`, `injectHead`, `matchRoute`, `warm`)                                                                                                                                                                        |

## Frequently Asked Questions

**What is refractmd?**

`refractmd` is a zero-runtime-dependency TypeScript library that serves AI-friendly Agentic Markdown twins of websites via HTTP content negotiation (`Accept: text/markdown`, `.md` URL extensions, and AI User-Agents) and generates `/llms.txt`, `/llms-full.txt`, `/actions.json`, OpenAPI 3.1, MCP servers, W3C WebMCP descriptors, and AI SEO / GEO audits.

**Does refractmd have any heavy dependencies like JSDOM or Puppeteer?**

No. `refractmd` has zero runtime dependencies and uses a custom single-pass HTML5-aware tokenizer and mini-DOM, making its core, MCP server, AI SEO toolkit, and edge adapters compatible with Node.js, Cloudflare Workers, Next.js Edge, Hono, SvelteKit, and Nuxt.

**Which frameworks does refractmd support?**

`refractmd` ships dedicated subpath adapters for Fastify, Express, Hono, Cloudflare Workers, Next.js, Vite, Astro, SvelteKit, and Nuxt, plus a standalone MCP server entrypoint (`refractmd/mcp`) and CLI (`npx refractmd`).

