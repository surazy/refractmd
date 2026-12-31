# refractmd

[![npm version](https://img.shields.io/npm/v/refractmd?color=0b6e69)](https://www.npmjs.com/package/refractmd)
[![License: MIT](https://img.shields.io/badge/license-MIT-0b6e69)](https://github.com/surazy/refractmd/blob/main/LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-0b6e69)](https://www.npmjs.com/package/refractmd)
[![Docs](https://img.shields.io/badge/docs-surazy.github.io%2Frefractmd-0b6e69)](https://surazy.github.io/refractmd/)
[![CI](https://github.com/surazy/refractmd/actions/workflows/ci.yml/badge.svg)](https://github.com/surazy/refractmd/actions/workflows/ci.yml)

Lightweight, **zero-runtime-dependency** TypeScript library that serves AI-friendly **Agentic Markdown** twins of websites via content negotiation (`Accept: text/markdown` and known AI User-Agents) and generates `/llms.txt`, `/llms-full.txt`, `/actions.json`, **OpenAPI 3.1**, and **MCP tool definitions**.

- Pure TypeScript, dual **ESM + CJS** build via `tsup`
- Zero runtime dependencies (no JSDOM, no Puppeteer, no `domino`)
- Edge-runtime compatible (`core`, `next`, `hono`, `cloudflare` contain zero `node:*` imports)
- Built-in CLI (`npx refractmd`) for inspecting pages, exporting OpenAPI/MCP, and building static mirrors
- Security safeguards: `maxHtmlBytes` (default 5 MiB), `maxDepth` (default 256), JSON-LD prototype stripping & `</script>` escaping
- Documentation: [surazy.github.io/refractmd](https://surazy.github.io/refractmd/) ([Markdown twin](https://surazy.github.io/refractmd/index.md) · [source](https://github.com/surazy/refractmd/blob/main/docs/index.html))

## Installation

```bash
npm install refractmd
```

## Subpath Exports

| Import Path | Runtime | Purpose |
| --- | --- | --- |
| `refractmd` / `refractmd/core` | Node & Edge | Detector (`verifyBot`), HTML→Agentic Markdown transformer (`maxTokens`, `semanticHash`), RAG chunker (`chunkMarkdown`), OpenAPI/MCP/`actions.json` bridge, `robots.txt` & `sitemap.xml`, LRU+SWR cache, `ETag`/`304`, telemetry stats, per-route rules & `warm()` |
| `refractmd/mcp` | Node & Edge | Zero-dep JSON-RPC 2.0 MCP server (`stdio` + Streamable HTTP) exposing `read_page`, `search_llms_txt`, and discovered form actions |
| `refractmd/fastify` | Node | Fastify `onSend` plugin + `ETag`/`304` + optional `/llms.txt`, `/llms-full.txt`, `/actions.json`, `/robots.txt`, and `/_refractmd/stats` |
| `refractmd/express` | Node | Express/Connect middleware + optional `/llms.txt`, `/llms-full.txt`, `/actions.json` |
| `refractmd/hono` | Edge & Node | Hono middleware + route helpers |
| `refractmd/cloudflare` | Edge | Cloudflare Workers `fetch` wrapper with caching + optional discovery routes |
| `refractmd/next` | Edge & Node | Next.js `middleware.ts` helper, `Response` transformer, App Router `GET` handlers |
| `refractmd/vite` | Node (build) | Vite/Rollup `closeBundle` plugin emitting `.md` twins, enriched `llms.txt`, `llms-full.txt`, and `actions.json` |
| `refractmd/astro` | Node (build) | Astro integration hooking `astro:build:done` |
| `refractmd/sveltekit` | Edge & Node | SvelteKit `handle` hook with `ETag`/`304` and telemetry |
| `refractmd/nuxt` | Edge & Node | Nuxt 3 / Nitro `render:response` hook + route handlers |

## Agentic Markdown Features

Enabled by default (`agentic: true`). Set `agentic: false` for minimal passive reading mode, or toggle individual flags:

| Option | Default | Effect |
| --- | --- | --- |
| `agentic` | `true` | Master switch for all agent-ready capabilities |
| `extractJsonLd` | `agentic` | Parses & sanitizes `<script type="application/ld+json">` into a ```` ```json:ld ```` block directly below YAML frontmatter |
| `mapForms` | `agentic` | Translates `<form>`, `<input>`, `<select>`, `<textarea>`, `<checkbox>`, `<radio>`, and `<button>` into structured Markdown Action Blocks |
| `injectSelectors` | `agentic` | Preserves explicit `#id`, `data-testid`, and `aria-label` attributes or injects compact synthetic `{ref="btn-1"}` / `{ref="link-1"}` identifiers |
| `extendedFrontmatter` | `agentic` | Adds `content_type`, `auth_required`, `actions`, and `links_count` to YAML frontmatter when `includeFrontmatter: true` |
| `maxTokens` | — | Priority token budget preserving frontmatter, JSON-LD, headings, and Action Blocks while truncating body prose |
| `maxHtmlBytes` | `5_242_880` | Guards against oversized payloads (`HtmlSizeLimitError`, gracefully skipped by HTTP adapters) |
| `maxDepth` | `256` | Caps DOM nesting depth against pathological markup |

### Example Action Block Output

```markdown
### Action: Checkout Plan {#checkout-form aria-label="Checkout Plan"}
- **Endpoint:** `POST /api/checkout`
- **Content-Type:** `application/json`
- **Parameters:**
  - `plan` (select, required): "pro" | Options: ["free","pro","enterprise"] {#plan-select}
  - `email` (email, required): string | Placeholder: "you@company.com" | Label: "Work Email" {#email-input}
- **Submit:** [Button: Start Checkout] {data-testid="checkout-submit"}
```

## RAG Chunking, Discovery, Bot Verification & Telemetry

```ts
import {
  chunkMarkdown,
  createMirror,
  createStatsCollector,
  generateLlmsFromSitemap,
  generateRobotsTxt,
} from 'refractmd/core';

const stats = createStatsCollector();
const mirror = createMirror({
  stats,
  routes: [
    { match: '/admin/*', disabled: true },
    { match: '/docs/**', transform: { maxTokens: 2000 } },
  ],
  detector: {
    verifyBot: async ({ headers, userAgent }) => Boolean(headers && userAgent),
  },
});

const chunks = chunkMarkdown(markdown, { maxChunkTokens: 400, overlapTokens: 40 });
const robots = generateRobotsTxt({ siteUrl: 'https://example.com', allowAiBots: ['GPTBot'] });
const llmsCfg = generateLlmsFromSitemap(sitemapXml, { title: 'My Site' });
await mirror.warm(['https://example.com/', 'https://example.com/docs']);
```

## Live MCP Server (`refractmd/mcp`)

```ts
import { createMcpHttpHandler, createMcpServer, startMcpStdioServer } from 'refractmd/mcp';

const server = createMcpServer({
  name: 'acme-docs-mcp',
  siteUrl: 'https://example.com',
  llms: { title: 'Acme', pages: [] },
  actions: [],
  allowActionExecution: false, // dry-run by default
});

// Streamable HTTP transport:
export const POST = createMcpHttpHandler(server);
// Or stdio transport (Claude Desktop / Cursor):
startMcpStdioServer(server);
```

## OpenAPI 3.1, MCP & `/actions.json` Bridge

```ts
import {
  actionsToMcpTools,
  actionsToOpenApi,
  generateActionsManifest,
  transformHtml,
} from 'refractmd/core';

const result = transformHtml(html, { baseUrl: 'https://example.com/pricing' });
const openapi = actionsToOpenApi(result.actions ?? [], { serverUrl: 'https://example.com' });
const mcpTools = actionsToMcpTools(result.actions ?? []);
const manifest = generateActionsManifest({
  title: 'Example API',
  siteUrl: 'https://example.com',
  pages: [{ title: 'Pricing', url: 'https://example.com/pricing', actions: result.actions ?? [] }],
});
```

## CLI (`npx refractmd`)

```bash
# Preview token savings, semanticHash, metadata, JSON-LD count, and actions
npx refractmd inspect https://example.com/pricing --markdown --max-tokens 400
npx refractmd inspect ./dist/index.html --json

# Export detected actions as OpenAPI 3.1, MCP, or W3C WebMCP
npx refractmd openapi ./dist/pricing.html
npx refractmd mcp ./dist/pricing.html
npx refractmd webmcp ./dist/pricing.html --script

# Score a page 0-100 for AI-readiness & safety issues
npx refractmd audit https://example.com/pricing
npx refractmd audit ./dist/index.html --json

# Run 100-point AI SEO / GEO audit, emit <head> fixes, Schema.org JSON-LD, or FAQPage schema
npx refractmd seo https://example.com/pricing
npx refractmd seo ./dist/index.html --fix --url https://example.com/
npx refractmd seo ./dist/index.html --schema --url https://example.com/
npx refractmd seo ./dist/index.html --faq
npx refractmd seo ./dist/index.html --min-score 80 # CI gate

# Mirror a static build folder (emits .md twins, llms.txt, llms-full.txt, actions.json)
npx refractmd build ./dist --title "My Docs" --url https://example.com

# Crawl a live origin (seeds from sitemap.xml, emits .md + llms + actions + openapi + robots.txt)
npx refractmd crawl https://example.com --out ./mirror --max-pages 50 --delay 150
```

## AI SEO / GEO Toolkit (`refractmd/core`)

Optimize pages for citations across ChatGPT, Claude, Perplexity, and Google AI Overviews with zero runtime dependencies (Edge-compatible):

```ts
import {
  auditAiSeo,
  extractFaqPairs,
  generateJsonLdFromHtml,
  generateSitemapXml,
  injectAiSeoHead,
} from 'refractmd/core';

// 100-point audit across discovery, schema, citability & technical readiness
const report = auditAiSeo(html, {
  baseUrl: 'https://example.com/pricing',
  siteName: 'Acme',
  image: 'https://example.com/og.png',
  headers: response.headers,
});
// -> { score, grade, categories, checks, schemaTypes, missingSchemaFields, faqPairs, recommendations, fixSnippet }

// Auto-synthesize Schema.org JSON-LD @graph (WebSite + TechArticle/Article + FAQPage)
const jsonLd = generateJsonLdFromHtml(html, { url: 'https://example.com/pricing' });
const faqs = extractFaqPairs(html);

// Idempotently inject missing canonical, OG, Twitter, llms.txt, .md & JSON-LD tags
const enhancedHtml = injectAiSeoHead(html, {
  canonicalUrl: 'https://example.com/pricing',
  siteName: 'Acme',
  image: 'https://example.com/og.png',
});

// Emit sitemap.xml including parallel .md twins
const sitemapXml = generateSitemapXml(
  [{ loc: 'https://example.com/', priority: '1.0' }],
  { includeMarkdownTwins: true, defaultLastmod: '2026-12-31' },
);
```

## Standards, Author Directives & Safety

- **Cloudflare `Content-Signal` header**: emitted on Markdown responses by default (`ai-train=yes, search=yes, ai-input=yes`); customize via `headers: { contentSignal: { aiTrain: false, search: true, aiInput: true } }` or disable with `false`. Also supported in `generateRobotsTxt()`.
- **`.md` URL extension routing**: `detectAiClient()` matches `.md` twin paths (`GET /pricing.md` → `reason: 'markdown-extension'`). Cloudflare Workers auto-rewrites `.md` to the HTML origin; Fastify exports `createMarkdownRewriteUrl()` for `Fastify({ rewriteUrl })`.
- **W3C WebMCP export**: `actionsToWebMcp(actions)` emits `navigator.modelContext.registerTool` descriptors with `readOnlyHint` / `destructiveHint` / `idempotentHint`; `generateWebMcpScript(actions)` produces an inline zero-dep browser registration snippet.
- **Declarative HTML directives**:
  - `data-ai-ignore` / `data-ai-exclude` — always drop element & descendants
  - `data-ai-keep` / `data-ai-include` — always preserve element even inside `<footer>`, `<aside>`, or noise classes
  - `data-ai-redact` / `data-ai-sensitive` — replace content with `[REDACTED]`
  - `data-ai-summary="..."` — emit a `> **Summary:** ...` callout
  - `data-ai-action="..."` — override a form's Action Block title
- **Prompt-injection & secret defenses** (on by default): strips invisible zero-width/bidi characters (`\u200B`–`\u200F`, `\u202A`–`\u202E`, `\u2060`–`\u206F`, `\uFEFF`), drops visually hidden text styles (`opacity: 0`, `font-size: 0`, `color: transparent`, `text-indent: -999px`), flags injection phrases in `agentMetadata.securityWarnings`, and redacts common API key patterns (`sk-...`, `ghp_...`, `AKIA...`, `AIza...`, `Bearer ...`). Set `redactEmails: true` to mask emails too.

## Framework Quick Starts

### Fastify (`refractmd/fastify`)

```ts
import Fastify from 'fastify';
import { refractMdPlugin } from 'refractmd/fastify';

const app = Fastify();
await app.register(refractMdPlugin, {
  siteUrl: 'https://example.com',
  transform: { includeFrontmatter: true },
  llms: { config: { title: 'My Site', pages: [] } },
  actions: { config: { title: 'My Actions', pages: [] } },
});
```

### Express (`refractmd/express`)

```ts
import express from 'express';
import { createExpressRefractMD } from 'refractmd/express';

const app = express();
app.use(createExpressRefractMD({ siteUrl: 'https://example.com' }));
```

### Hono (`refractmd/hono`)

```ts
import { Hono } from 'hono';
import { createActionsJsonRoute, createHonoRefractMD, createLlmsRoute } from 'refractmd/hono';

const app = new Hono();
app.use('*', createHonoRefractMD({ headers: { llmsTxtUrl: '/llms.txt' } }));
app.get('/llms.txt', createLlmsRoute({ title: 'My Site', pages: [] }));
app.get('/actions.json', createActionsJsonRoute({ title: 'My Actions', pages: [] }));
```

### Cloudflare Workers (`refractmd/cloudflare`)

```ts
import { createCloudflareWorker } from 'refractmd/cloudflare';

export default createCloudflareWorker((request) => fetch(request), {
  llms: { config: { title: 'My Worker', pages: [] } },
  actions: { config: { title: 'My Actions', pages: [] } },
});
```

### Next.js (`refractmd/next`)

See [`examples/next/`](https://github.com/surazy/refractmd/tree/main/examples/next) for Edge middleware, internal transform route, `/llms.txt`, and `/llms-full.txt`.

### Vite (`refractmd/vite`)

```ts
import { defineConfig } from 'vite';
import { refractMdPlugin } from 'refractmd/vite';

export default defineConfig({
  plugins: [
    refractMdPlugin({
      siteTitle: 'My Vite Docs',
      siteDescription: 'Static documentation mirrored to Agentic Markdown.',
      siteUrl: 'https://example.com',
    }),
  ],
});
```

## Development

```bash
npm run typecheck
npm run build
npm test
npm run bench
npm pack --dry-run
```

## License

[MIT](https://github.com/surazy/refractmd/blob/main/LICENSE) © 2026 refractmd contributors

