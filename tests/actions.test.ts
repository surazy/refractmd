import { describe, expect, it } from 'vitest';
import {
  actionsToMcpTools,
  actionsToOpenApi,
  generateActionsManifest,
  generateLlmsTxt,
  transformHtml,
} from '../src/core/index';

describe('actions bridge (OpenAPI 3.1, MCP, actions.json, enriched llms.txt)', () => {
  const html = `
    <html>
      <body>
        <main>
          <form id="checkout" action="/api/checkout" method="POST" enctype="application/json" aria-label="Checkout Plan">
            <select name="plan" required>
              <option value="free">Free</option>
              <option value="pro" selected>Pro</option>
            </select>
            <input type="email" name="email" placeholder="you@acme.dev" required />
            <input type="checkbox" name="newsletter" checked />
            <button type="submit">Pay</button>
          </form>
          <form action="/search" method="GET" aria-label="Search Docs">
            <input type="search" name="q" placeholder="Search..." required />
            <button type="submit">Search</button>
          </form>
        </main>
      </body>
    </html>
  `;

  it('exports detected form actions as a valid OpenAPI 3.1.0 document', () => {
    const result = transformHtml(html, { baseUrl: 'https://acme.dev/pricing' });
    const doc = actionsToOpenApi(result.actions ?? [], {
      title: 'Acme Actions',
      serverUrl: 'https://acme.dev',
    });

    expect(doc.openapi).toBe('3.1.0');
    expect(doc.servers).toEqual([{ url: 'https://acme.dev' }]);

    const postOp = doc.paths['/api/checkout']?.post;
    expect(postOp).toBeDefined();
    expect(postOp?.summary).toBe('Checkout Plan');
    const jsonSchema = postOp?.requestBody?.content['application/json']?.schema;
    expect(jsonSchema?.required).toEqual(['plan', 'email']);
    expect(jsonSchema?.properties.plan).toEqual({
      type: 'string',
      enum: ['free', 'pro'],
      default: 'pro',
    });
    expect(jsonSchema?.properties.email?.format).toBe('email');
    expect(jsonSchema?.properties.newsletter).toEqual({
      type: 'boolean',
      default: true,
    });

    const getOp = doc.paths['/search']?.get;
    expect(getOp?.parameters?.[0]?.in).toBe('query');
    expect(getOp?.parameters?.[0]?.name).toBe('q');
    expect(getOp?.parameters?.[0]?.required).toBe(true);
  });

  it('exports MCP tool definitions with deduplicated names', () => {
    const result = transformHtml(html);
    const doubled = [...(result.actions ?? []), ...(result.actions ?? [])];
    const tools = actionsToMcpTools(doubled);

    expect(tools).toHaveLength(4);
    expect(tools[0]?.name).toBe('checkout_plan');
    expect(tools[0]?.inputSchema.required).toEqual(['plan', 'email']);
    expect(tools[0]?._meta.method).toBe('POST');
    expect(tools[0]?._meta.endpoint).toBe('/api/checkout');
    expect(tools[2]?.name).toBe('checkout_plan_2');
  });

  it('generates an actions.json manifest with embedded MCP tools', () => {
    const result = transformHtml(html);
    const manifest = generateActionsManifest({
      title: 'Acme Site',
      siteUrl: 'https://acme.dev',
      pages: [
        {
          title: 'Pricing',
          url: 'https://acme.dev/pricing',
          markdownUrl: 'https://acme.dev/pricing.md',
          contentType: 'product',
          authRequired: false,
          estimatedTokens: result.estimatedTokens,
          actions: result.actions ?? [],
        },
      ],
    });

    expect(manifest.totalActions).toBe(2);
    expect(manifest.mcpTools).toHaveLength(2);
    expect(manifest.pages[0]?.contentType).toBe('product');
  });

  it('renders capability hints in llms.txt when provided', () => {
    const txt = generateLlmsTxt({
      title: 'Acme',
      pages: [
        {
          title: 'Pricing',
          url: 'https://acme.dev/pricing.md',
          description: 'Plans and checkout',
          contentType: 'product',
          actionsCount: 1,
          estimatedTokens: 420,
        },
        {
          title: 'Login',
          url: 'https://acme.dev/login.md',
          contentType: 'auth',
          authRequired: true,
        },
        {
          title: 'Plain Page',
          url: 'https://acme.dev/plain.md',
        },
      ],
    });

    expect(txt).toContain(
      '- [Pricing](https://acme.dev/pricing.md): Plans and checkout [product, 1 action, ~420 tokens]',
    );
    expect(txt).toContain('- [Login](https://acme.dev/login.md) [auth, auth required]');
    expect(txt).toContain('- [Plain Page](https://acme.dev/plain.md)');
  });
});
