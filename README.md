# ai-mirror

Lightweight, **zero-runtime-dependency** TypeScript library that serves AI-friendly **Agentic Markdown** twins of websites via content negotiation (`Accept: text/markdown` and known AI User-Agents) and generates `/llms.txt`, `/llms-full.txt`, `/actions.json`, **OpenAPI 3.1**, and **MCP tool definitions**.

- Pure TypeScript, dual **ESM + CJS** build via `tsup`
- Zero runtime dependencies (no JSDOM, no Puppeteer, no `domino`)
- Edge-runtime compatible (`core`, `next`, `hono`, `cloudflare` contain zero `node:*` imports)
- Built-in CLI (`npx ai-mirror`) for inspecting pages, exporting OpenAPI/MCP, and building static mirrors
- Security safeguards: `maxHtmlBytes` (default 5 MiB), `maxDepth` (default 256), JSON-LD prototype stripping & `</script>` escaping

## Installation

```bash
npm install ai-mirror
```

## Subpath Exports

| Import Path | Runtime | Purpose |
| --- | --- | --- |
| `ai-mirror` / `ai-mirror/core` | Node & Edge | Detector, HTML→Agentic Markdown transformer, JSON-LD & form translator, OpenAPI/MCP/`actions.json` bridge, LRU+SWR cache, `Vary` & `<head>` injector, `llms.txt` generator, `createMirror()` |
| `ai-mirror/fastify` | Node | Fastify `onSend` plugin + optional `/llms.txt`, `/llms-full.txt`, `/actions.json` routes |
| `ai-mirror/express` | Node | Express/Connect middleware + optional `/llms.txt`, `/llms-full.txt`, `/actions.json` routes |
| `ai-mirror/hono` | Edge & Node | Hono middleware + route helpers (`createLlmsRoute`, `createLlmsFullRoute`, `createActionsJsonRoute`) |
| `ai-mirror/cloudflare` | Edge | Cloudflare Workers `fetch` wrapper with caching + optional discovery routes |
| `ai-mirror/next` | Edge & Node | Next.js `middleware.ts` helper, `Response` transformer, App Router `GET` handlers for `/llms.txt` & `/llms-full.txt` |
| `ai-mirror/vite` | Node (build) | Vite/Rollup `closeBundle` plugin emitting parallel `.md` files, enriched `llms.txt`, `llms-full.txt`, and `actions.json` |

## Agentic Markdown Features

Enabled by default (`agentic: true`). Set `agentic: false` for minimal passive reading mode, or toggle individual flags:

| Option | Default | Effect |
| --- | --- | --- |
| `agentic` | `true` | Master switch for all agent-ready capabilities |
| `extractJsonLd` | `agentic` | Parses & sanitizes `<script type="application/ld+json">` into a ```` ```json:ld ```` block directly below YAML frontmatter |
| `mapForms` | `agentic` | Translates `<form>`, `<input>`, `<select>`, `<textarea>`, `<checkbox>`, `<radio>`, and `<button>` into structured Markdown Action Blocks |
| `injectSelectors` | `agentic` | Preserves explicit `#id`, `data-testid`, and `aria-label` attributes or injects compact synthetic `{ref="btn-1"}` / `{ref="link-1"}` identifiers |
| `extendedFrontmatter` | `agentic` | Adds `content_type`, `auth_required`, `actions`, and `links_count` to YAML frontmatter when `includeFrontmatter: true` |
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

## OpenAPI 3.1, MCP & `/actions.json` Bridge

```ts
import {
  actionsToMcpTools,
  actionsToOpenApi,
  generateActionsManifest,
  transformHtml,
} from 'ai-mirror/core';

const result = transformHtml(html, { baseUrl: 'https://example.com/pricing' });
const openapi = actionsToOpenApi(result.actions ?? [], { serverUrl: 'https://example.com' });
const mcpTools = actionsToMcpTools(result.actions ?? []);
const manifest = generateActionsManifest({
  title: 'Example API',
  siteUrl: 'https://example.com',
  pages: [{ title: 'Pricing', url: 'https://example.com/pricing', actions: result.actions ?? [] }],
});
```

## CLI (`npx ai-mirror`)

```bash
# Preview token savings, metadata, JSON-LD count, and actions
npx ai-mirror inspect https://example.com/pricing --markdown
npx ai-mirror inspect ./dist/index.html --json

# Export detected actions as OpenAPI 3.1 or MCP tool definitions
npx ai-mirror openapi ./dist/pricing.html
npx ai-mirror mcp ./dist/pricing.html

# Mirror a static build folder (emits .md twins, llms.txt, llms-full.txt, actions.json)
npx ai-mirror build ./dist --title "My Docs" --url https://example.com
```

## Framework Quick Starts

### Fastify (`ai-mirror/fastify`)

```ts
import Fastify from 'fastify';
import { aiMirrorPlugin } from 'ai-mirror/fastify';

const app = Fastify();
await app.register(aiMirrorPlugin, {
  siteUrl: 'https://example.com',
  transform: { includeFrontmatter: true },
  llms: { config: { title: 'My Site', pages: [] } },
  actions: { config: { title: 'My Actions', pages: [] } },
});
```

### Express (`ai-mirror/express`)

```ts
import express from 'express';
import { createExpressAIMirror } from 'ai-mirror/express';

const app = express();
app.use(createExpressAIMirror({ siteUrl: 'https://example.com' }));
```

### Hono (`ai-mirror/hono`)

```ts
import { Hono } from 'hono';
import { createActionsJsonRoute, createHonoAIMirror, createLlmsRoute } from 'ai-mirror/hono';

const app = new Hono();
app.use('*', createHonoAIMirror({ headers: { llmsTxtUrl: '/llms.txt' } }));
app.get('/llms.txt', createLlmsRoute({ title: 'My Site', pages: [] }));
app.get('/actions.json', createActionsJsonRoute({ title: 'My Actions', pages: [] }));
```

### Cloudflare Workers (`ai-mirror/cloudflare`)

```ts
import { createCloudflareWorker } from 'ai-mirror/cloudflare';

export default createCloudflareWorker((request) => fetch(request), {
  llms: { config: { title: 'My Worker', pages: [] } },
  actions: { config: { title: 'My Actions', pages: [] } },
});
```

### Next.js (`ai-mirror/next`)

See [`examples/next/`](./examples/next/) for Edge middleware, internal transform route, `/llms.txt`, and `/llms-full.txt`.

### Vite (`ai-mirror/vite`)

```ts
import { defineConfig } from 'vite';
import { aiMirrorPlugin } from 'ai-mirror/vite';

export default defineConfig({
  plugins: [
    aiMirrorPlugin({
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
