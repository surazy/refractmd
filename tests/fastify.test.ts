import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { refractMdPlugin } from '../src/fastify/index';

describe('refractmd/fastify', () => {
  const sampleHtml = `
    <!doctype html>
    <html>
      <head><title>Fastify Demo</title></head>
      <body>
        <nav><a href="/">Home</a></nav>
        <main>
          <h1>Hello Fastify</h1>
          <p>Welcome to <strong>refractmd</strong>.</p>
        </main>
        <script>console.log("track")</script>
        <footer>Footer text</footer>
      </body>
    </html>
  `;

  it('serves injected HTML to normal browsers and Markdown to AI clients with caching', async () => {
    const app = Fastify();
    await app.register(refractMdPlugin, {
      siteUrl: 'https://example.com',
      llms: {
        config: {
          title: 'Fastify Demo',
          description: 'Example Fastify site',
          pages: [
            {
              title: 'Home',
              url: 'https://example.com/index.md',
              content: '# Hello Fastify',
            },
          ],
        },
      },
    });

    app.get('/', async (_req, reply) => {
      return reply.type('text/html; charset=utf-8').send(sampleHtml);
    });

    app.get('/buffer', async (_req, reply) => {
      return reply
        .type('text/html; charset=utf-8')
        .send(Buffer.from(sampleHtml, 'utf8'));
    });

    app.get('/api/data', async () => ({ ok: true }));

    // 1. Regular browser gets HTML with Vary: Accept and <link rel="alternate">
    const browserRes = await app.inject({
      method: 'GET',
      url: '/',
      headers: {
        accept: 'text/html',
        'user-agent': 'Mozilla/5.0 Chrome/130.0',
      },
    });
    expect(browserRes.statusCode).toBe(200);
    expect(browserRes.headers['content-type']).toContain('text/html');
    expect(browserRes.headers.vary).toContain('Accept');
    expect(browserRes.headers.link).toContain('rel="alternate"; type="text/markdown"');
    expect(browserRes.headers.link).toContain('</llms.txt>; rel="describedby"');
    expect(browserRes.body).toContain(
      '<link rel="alternate" type="text/markdown" href="/index.md">',
    );

    // 2. Accept: text/markdown gets clean Markdown (cache miss)
    const mdRes1 = await app.inject({
      method: 'GET',
      url: '/',
      headers: { accept: 'text/markdown' },
    });
    expect(mdRes1.statusCode).toBe(200);
    expect(mdRes1.headers['content-type']).toBe('text/markdown; charset=utf-8');
    expect(mdRes1.headers.vary).toContain('Accept');
    expect(mdRes1.headers['x-refractmd']).toBe('miss');
    expect(Number(mdRes1.headers['x-markdown-tokens'])).toBeGreaterThan(0);
    expect(mdRes1.body).toContain('# Hello Fastify');
    expect(mdRes1.body).toContain('Welcome to **refractmd**.');
    expect(mdRes1.body).not.toContain('Footer text');
    expect(mdRes1.body).not.toContain('console.log');

    // 3. Repeated GPTBot request hits cache
    const mdRes2 = await app.inject({
      method: 'GET',
      url: '/',
      headers: { 'user-agent': 'GPTBot/1.2' },
    });
    expect(mdRes2.statusCode).toBe(200);
    expect(mdRes2.headers['x-refractmd']).toBe('hit');
    expect(mdRes2.body).toBe(mdRes1.body);

    // 4. Buffer payload works seamlessly
    const bufRes = await app.inject({
      method: 'GET',
      url: '/buffer',
      headers: { 'user-agent': 'ClaudeBot/1.0' },
    });
    expect(bufRes.statusCode).toBe(200);
    expect(bufRes.headers['content-type']).toBe('text/markdown; charset=utf-8');
    expect(bufRes.body).toContain('# Hello Fastify');

    // 5. JSON API routes remain untouched
    const jsonRes = await app.inject({
      method: 'GET',
      url: '/api/data',
      headers: { accept: 'text/markdown' },
    });
    expect(jsonRes.statusCode).toBe(200);
    expect(jsonRes.headers['content-type']).toContain('application/json');
    expect(jsonRes.json()).toEqual({ ok: true });

    // 6. Auto-registered /llms.txt and /llms-full.txt routes
    const llmsRes = await app.inject({ method: 'GET', url: '/llms.txt' });
    expect(llmsRes.statusCode).toBe(200);
    expect(llmsRes.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(llmsRes.body).toContain('# Fastify Demo');

    const llmsFullRes = await app.inject({ method: 'GET', url: '/llms-full.txt' });
    expect(llmsFullRes.statusCode).toBe(200);
    expect(llmsFullRes.headers['content-type']).toBe('text/markdown; charset=utf-8');
    expect(llmsFullRes.body).toContain('# Hello Fastify');

    await app.close();
  });

  it('does not transform non-200 HTML responses', async () => {
    const app = Fastify();
    await app.register(refractMdPlugin);
    app.get('/missing', async (_req, reply) => {
      return reply
        .code(404)
        .type('text/html')
        .send('<html><body><h1>Not Found</h1></body></html>');
    });

    const res = await app.inject({
      method: 'GET',
      url: '/missing',
      headers: { accept: 'text/markdown' },
    });
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toContain('text/html');
    await app.close();
  });
});
