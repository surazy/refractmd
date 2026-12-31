# Changelog

All notable changes to `refractmd` are documented in this file.

## [0.2.0] - 2026-12-31

### Added
- **AI SEO / GEO Toolkit (`refractmd/core`)** (Edge-native, zero runtime dependencies):
  - `auditAiSeo()` — 100-point audit across Discovery (25), Schema & Entities (25), Citability & AEO (30), and Technical & Multimodal (20), returning prioritized recommendations and ready-to-paste `fixSnippet` HTML.
  - `extractFaqPairs()` — extracts Q&A pairs from `<details>/<summary>`, `<dt>/<dd>`, and question-style headings (`<h2>`–`<h4>`) with deduplication.
  - `generateJsonLdFromHtml()` & `renderJsonLdScript()` — auto-synthesizes Schema.org `@graph` (`WebSite`, `TechArticle`/`Article`, and `FAQPage`) with safe `</script` escaping.
  - `generateSitemapXml()` — generates valid XML `<urlset>` with optional `includeMarkdownTwins: true` for parallel `.md` URLs.
  - `injectAiSeoHead()` — idempotently injects missing canonical, robots, Open Graph, Twitter Card, `llms.txt`, `text/markdown` alternate, and JSON-LD tags.
- **CLI**: `refractmd seo <url|file>` command with `--json`, `--fix`, `--schema`, `--faq`, and `--min-score <n>` CI gate.
- **Docs & SEO**: redesigned GitHub Pages site (`surazy.github.io/refractmd`), `og-image.png`, JSON-LD `@graph`, visible `#faq`, `robots.txt`, `sitemap.xml`, `llms.txt`, `llms-full.txt`, `index.md`, `actions.json`, README badges/links/License section, and expanded npm keywords.

## [0.1.0] - 2026-12-30

### Added
- **Core (`refractmd/core`)**:
  - AI client detector supporting `Accept: text/markdown` quality values (`q`) and 30+ AI User-Agents.
  - Zero-dependency HTML5-aware tokenizer and mini-DOM with `maxDepth` nesting guard and `maxHtmlBytes` (`HtmlSizeLimitError`) safeguard.
  - Aggressive noise reduction and clean Markdown conversion (aligned tables, fenced code blocks, nested/task lists, blockquotes, entities, relative URLs).
  - **Agentic Markdown**: semantic `<form>` action translation into Markdown Action Blocks, explicit (`#id`, `data-testid`, `aria-label`) and synthetic (`{ref="..."}`) selector annotations, sanitized `<script type="application/ld+json">` extraction into ```` ```json:ld ```` blocks, and extended YAML frontmatter (`content_type`, `auth_required`, `actions`, `links_count`). Backwards-compatible `agentic: false` passive mode and per-feature toggles.
  - **OpenAPI 3.1 / MCP / `actions.json` bridge**: `actionsToOpenApi()`, `actionsToMcpTools()`, and `generateActionsManifest()`.
  - O(1) in-memory LRU cache with TTL, SWR background revalidation, and FNV-1a content hashing.
  - `Vary: Accept`, RFC 8288 `Link`, and idempotent `<head>` `<link rel="alternate" type="text/markdown">` + `<link rel="describedby" type="text/plain" href="/llms.txt">` injection.
  - Spec-compliant `/llms.txt` and `/llms-full.txt` generators with optional capability hints (`contentType`, `authRequired`, `actionsCount`, `estimatedTokens`).
- **Adapters**:
  - `refractmd/fastify` (`onSend` hook, optional `/llms.txt`, `/llms-full.txt`, `/actions.json`, consistent `<head>` `/llms.txt` link injection, graceful `HtmlSizeLimitError` fallback).
  - `refractmd/express` (Express/Connect middleware with built-in `/llms.txt`, `/llms-full.txt`, and `/actions.json`).
  - `refractmd/hono` (Edge-native middleware + route helpers).
  - `refractmd/cloudflare` (Edge-native Workers `fetch` wrapper).
  - `refractmd/next` (Edge/Node middleware helper, response transformer, `/llms.txt` & `/llms-full.txt` handlers).
  - `refractmd/vite` (`closeBundle` plugin emitting parallel `.md` files, enriched `llms.txt`, `llms-full.txt`, and `actions.json`).
- **CLI (`npx refractmd`)**: `inspect`, `openapi`, `mcp`, and `build` commands.
- **Benchmark**: `npm run bench` latency and token-compression suite.
- **CI & Docs**: GitHub Actions workflow, MIT license, README, and runnable Fastify demo.
