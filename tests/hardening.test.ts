import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { HtmlSizeLimitError, parseHtml, transformHtml } from '../src/core/index';
import { refractMdPlugin } from '../src/fastify/index';

describe('security & edge-case hardening', () => {
  it('enforces maxHtmlBytes and throws HtmlSizeLimitError', () => {
    const html = `<p>${'a'.repeat(500)}</p>`;
    expect(() => transformHtml(html, { maxHtmlBytes: 100 })).toThrow(HtmlSizeLimitError);
  });

  it('gracefully skips oversized HTML inside Fastify without crashing', async () => {
    const app = Fastify();
    await app.register(refractMdPlugin, {
      transform: { maxHtmlBytes: 50 },
    });
    const bigHtml = `<html><body><p>${'x'.repeat(200)}</p></body></html>`;
    app.get('/huge', async (_req, reply) => reply.type('text/html').send(bigHtml));

    const res = await app.inject({
      method: 'GET',
      url: '/huge',
      headers: { accept: 'text/markdown' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.headers['x-refractmd']).toBe('skipped-too-large');
    await app.close();
  });

  it('caps DOM nesting depth on adversarial deeply nested HTML', () => {
    const depth = 1500;
    const html = `${'<div>'.repeat(depth)}<p>Deep leaf</p>${'</div>'.repeat(depth)}`;
    const root = parseHtml(html, { maxDepth: 64 });
    expect(root.tag).toBe('#document');
    const result = transformHtml(html, { maxDepth: 64 });
    expect(result.markdown).toContain('Deep leaf');
  });

  it('handles multi-byte UTF-8 characters and malformed tables/lists safely', () => {
    const html = `
      <html>
        <head><title>Unicode 🌍 测试</title></head>
        <body>
          <main>
            <h1>Selam ኢትዮጵያ 🚀</h1>
            <table><tr><td>A<td>B<tr><td>1<td>2</table>
            <ul><li>One<li>Two<ul><li>Nested</ul></ul>
          </main>
        </body>
      </html>
    `;
    const res = transformHtml(html, { includeFrontmatter: true });
    expect(res.markdown).toContain('# Selam ኢትዮጵያ 🚀');
    expect(res.markdown).toContain('| A   | B   |');
    expect(res.markdown).toContain('- Two\n  - Nested');
  });
});
