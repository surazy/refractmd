import { describe, expect, it } from 'vitest';
import { htmlToMarkdown, transformHtml } from '../src/core/index';

describe('Agentic Markdown', () => {
  it('translates HTML forms into structured Markdown Action Blocks', () => {
    const html = `
      <!doctype html>
      <html>
        <head><title>Checkout</title></head>
        <body>
          <main>
            <h1>Upgrade Your Plan</h1>
            <form id="checkout-form" action="/api/checkout" method="post" enctype="application/json" aria-label="Checkout Plan">
              <label for="plan-select">Subscription Plan</label>
              <select id="plan-select" name="plan" required>
                <option value="free">Free</option>
                <option value="pro" selected>Pro</option>
                <option value="enterprise">Enterprise</option>
              </select>

              <label for="email-input">Work Email</label>
              <input id="email-input" type="email" name="email" placeholder="you@company.com" required />

              <fieldset>
                <input type="radio" name="billing" value="monthly" checked />
                <input type="radio" name="billing" value="annual" />
              </fieldset>

              <input type="checkbox" name="terms" required />
              <textarea name="notes" placeholder="Optional team notes"></textarea>
              <input type="hidden" name="csrf" value="tok_123" />

              <button type="submit" data-testid="checkout-submit">Complete Purchase</button>
            </form>
          </main>
        </body>
      </html>
    `;

    const result = transformHtml(html, {
      includeFrontmatter: true,
      baseUrl: 'https://acme.dev/pricing',
    });

    expect(result.actions).toHaveLength(1);
    const action = result.actions![0]!;
    expect(action.title).toBe('Checkout Plan');
    expect(action.method).toBe('POST');
    expect(action.endpoint).toBe('/api/checkout');
    expect(action.contentType).toBe('application/json');
    expect(action.submitLabel).toBe('Complete Purchase');

    const md = result.markdown;
    expect(md).toContain('### Action: Checkout Plan {#checkout-form aria-label="Checkout Plan"}');
    expect(md).toContain('- **Endpoint:** `POST /api/checkout`');
    expect(md).toContain('- **Content-Type:** `application/json`');
    expect(md).toContain(
      '`plan` (select, required): "pro" | Options: ["free","pro","enterprise"]',
    );
    expect(md).toContain('`email` (email, required): string | Placeholder: "you@company.com"');
    expect(md).toContain('`billing` (radio, optional): "monthly" | Options: ["monthly","annual"] {ref="input-1"}');
    expect(md).toContain('`terms` (checkbox, required): "false" {ref="input-2"}');
    expect(md).toContain('`notes` (textarea, optional): string | Placeholder: "Optional team notes"');
    expect(md).toContain('`csrf` (hidden, optional): "tok_123" {ref="input-3"}');
    expect(md).toContain('- **Submit:** [Button: Complete Purchase] {data-testid="checkout-submit"}');
    expect(md).toContain('actions:\n  - POST /api/checkout');
  });

  it('preserves explicit id/data-testid/aria-label and injects synthetic refs when missing', () => {
    const html = `
      <main>
        <p>
          <a href="/docs" data-testid="nav-docs">Docs</a>
          <a href="/pricing">Pricing</a>
          <a href="/faq" id="faq-link" aria-label="Frequently Asked Questions">FAQ</a>
        </p>
        <p>
          <button id="copy-key">Copy API Key</button>
          <button>Open Sandbox</button>
        </p>
      </main>
    `;

    const md = htmlToMarkdown(html);
    expect(md).toContain('[Docs](/docs) {data-testid="nav-docs"}');
    expect(md).toContain('[Pricing](/pricing) {ref="link-1"}');
    expect(md).toContain('[FAQ](/faq) {#faq-link aria-label="Frequently Asked Questions"}');
    expect(md).toContain('[Button: Copy API Key] {#copy-key}');
    expect(md).toContain('[Button: Open Sandbox] {ref="btn-1"}');
  });

  it('extracts and sanitizes JSON-LD schemas into a json:ld block right below frontmatter', () => {
    const html = `
      <!doctype html>
      <html>
        <head>
          <title>Acme SDK Pro</title>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "Product",
              "name": "Acme SDK Pro",
              "description": "Fast API \\u003c/script> kit",
              "offers": { "@type": "Offer", "price": "29", "priceCurrency": "USD" },
              "__proto__": { "polluted": true }
            }
          </script>
          <script type="application/ld+json">{ not valid json }</script>
        </head>
        <body>
          <main><h1>Acme SDK Pro</h1><p>Build faster.</p></main>
        </body>
      </html>
    `;

    const result = transformHtml(html, { includeFrontmatter: true });
    expect(result.jsonLd).toHaveLength(1);
    expect(result.jsonLd![0]!['@type']).toBe('Product');
    expect(result.jsonLd![0]!['description']).toBe('Fast API <\\/script> kit');
    expect(Object.prototype.hasOwnProperty.call(result.jsonLd![0], '__proto__')).toBe(false);

    // Must appear immediately after the YAML frontmatter block
    const fmEnd = result.markdown.indexOf('---\n\n');
    const jsonLdStart = result.markdown.indexOf('```json:ld');
    const headingStart = result.markdown.indexOf('# Acme SDK Pro');
    expect(fmEnd).toBeGreaterThan(-1);
    expect(jsonLdStart).toBe(fmEnd + 5);
    expect(headingStart).toBeGreaterThan(jsonLdStart);

    // Content type inferred from JSON-LD
    expect(result.agentMetadata?.contentType).toBe('product');
    expect(result.markdown).toContain('content_type: product');
  });

  it('emits extended YAML frontmatter including auth_required, actions, links_count, and content_type', () => {
    const loginHtml = `
      <!doctype html>
      <html>
        <head>
          <title>Sign In</title>
          <meta property="og:type" content="website" />
        </head>
        <body>
          <nav>
            <a href="/home">Home</a>
            <a href="https://acme.dev/docs">Docs</a>
            <a href="https://github.com/acme/sdk">GitHub</a>
          </nav>
          <main>
            <h1>Sign In</h1>
            <form action="/api/auth/login" method="POST">
              <input type="email" name="email" required />
              <input type="password" name="password" required />
              <button type="submit">Log in</button>
            </form>
          </main>
        </body>
      </html>
    `;

    const result = transformHtml(loginHtml, {
      includeFrontmatter: true,
      baseUrl: 'https://acme.dev/login',
    });

    expect(result.agentMetadata).toEqual({
      authRequired: true,
      actions: ['POST /api/auth/login'],
      linksCount: { internal: 2, external: 1 },
      contentType: 'website',
    });

    expect(result.markdown).toContain('content_type: website');
    expect(result.markdown).toContain('auth_required: true');
    expect(result.markdown).toContain('actions:\n  - POST /api/auth/login');
    expect(result.markdown).toContain('links_count:\n  internal: 2\n  external: 1');
  });

  it('supports multiple JSON-LD blocks as a single array', () => {
    const html = `
      <html>
        <head>
          <script type="application/ld+json">{"@type":"Organization","name":"Acme"}</script>
          <script type="application/ld+json">{"@type":"FAQPage","mainEntity":[]}</script>
        </head>
        <body><main><h1>FAQ</h1></main></body>
      </html>
    `;
    const result = transformHtml(html);
    expect(result.jsonLd).toHaveLength(2);
    expect(result.markdown).toContain('```json:ld\n[');
    expect(result.markdown).toContain('"@type": "FAQPage"');
  });

  it('restores pure minimal passive mode when agentic: false', () => {
    const html = `
      <html>
        <head>
          <title>Minimal</title>
          <script type="application/ld+json">{"@type":"Product","name":"Hidden"}</script>
        </head>
        <body>
          <main>
            <h1>Hello</h1>
            <p><a href="/docs">Docs</a></p>
            <button>Click Me</button>
            <form action="/submit" method="POST">
              <input type="text" name="secret" />
              <button type="submit">Send</button>
            </form>
          </main>
        </body>
      </html>
    `;

    const result = transformHtml(html, {
      agentic: false,
      includeFrontmatter: true,
    });

    expect(result.jsonLd).toBeUndefined();
    expect(result.actions).toBeUndefined();
    expect(result.agentMetadata).toBeUndefined();
    expect(result.markdown).not.toContain('```json:ld');
    expect(result.markdown).not.toContain('### Action:');
    expect(result.markdown).not.toContain('[Button:');
    expect(result.markdown).not.toContain('{ref=');
    expect(result.markdown).not.toContain('auth_required:');
    expect(result.markdown).not.toContain('links_count:');
    expect(result.markdown).toContain('[Docs](/docs)');
    expect(result.markdown).toContain('title: Minimal');
  });

  it('allows toggling individual agentic features independently', () => {
    const html = `
      <html>
        <head>
          <script type="application/ld+json">{"@type":"Article","headline":"Hi"}</script>
        </head>
        <body>
          <main>
            <p><a href="/x">X</a></p>
            <form action="/api/go" method="POST"><input name="q" /></form>
          </main>
        </body>
      </html>
    `;

    const result = transformHtml(html, {
      agentic: true,
      extractJsonLd: false,
      mapForms: false,
      injectSelectors: false,
      extendedFrontmatter: false,
      includeFrontmatter: true,
    });

    expect(result.markdown).not.toContain('```json:ld');
    expect(result.markdown).not.toContain('### Action:');
    expect(result.markdown).not.toContain('{ref=');
    expect(result.markdown).not.toContain('auth_required:');
    expect(result.markdown).toContain('[X](/x)');
  });

  it('still converts task-list checkboxes cleanly in agentic mode', () => {
    const html = `
      <ul>
        <li><input type="checkbox" checked /> Shipped</li>
        <li><input type="checkbox" /> Pending</li>
      </ul>
    `;
    const md = htmlToMarkdown(html);
    expect(md).toContain('- [x] Shipped');
    expect(md).toContain('- [ ] Pending');
    expect(md).not.toContain('[Input:');
  });
});
