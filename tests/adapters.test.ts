import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { createCloudflareWorker } from '../src/cloudflare/index';
import { createExpressRefractMD } from '../src/express/index';
import {
  createActionsJsonRoute,
  createHonoRefractMD,
  createLlmsFullRoute,
  createLlmsRoute,
} from '../src/hono/index';

const SAMPLE_HTML = `<!doctype html>
<html>
  <head><title>Adapter Test</title></head>
  <body>
    <nav>Nav</nav>
    <main><h1>Hello Adapter</h1><p>Works everywhere.</p></main>
    <footer>Footer</footer>
  </body>
</html>`;

describe('Express, Hono, and Cloudflare Workers adapters', () => {
  it('intercepts HTML responses in Express middleware and serves llms/actions routes', async () => {
    const middleware = createExpressRefractMD({
      llms: {
        config: {
          title: 'Express Demo',
          pages: [{ title: 'Home', url: 'http://localhost/index.md' }],
        },
      },
      actions: {
        config: {
          title: 'Express Actions',
          pages: [],
        },
      },
    });

    const server = http.createServer((req, res) => {
      middleware(req, res, () => {
        if (req.url === '/api/ping') {
          res.statusCode = 200;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ ok: true }));
          return;
        }
        res.statusCode = 200;
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.write(SAMPLE_HTML.slice(0, 60));
        res.end(SAMPLE_HTML.slice(60));
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    try {
      const browserRes = await fetch(`${base}/`, { headers: { accept: 'text/html' } });
      expect(browserRes.headers.get('content-type')).toContain('text/html');
      expect(browserRes.headers.get('vary')).toContain('Accept');
      const browserBody = await browserRes.text();
      expect(browserBody).toContain('<link rel="alternate" type="text/markdown" href="/index.md">');
      expect(browserBody).toContain('<link rel="describedby" type="text/plain" href="/llms.txt">');

      const mdRes = await fetch(`${base}/`, { headers: { accept: 'text/markdown' } });
      expect(mdRes.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
      expect(mdRes.headers.get('x-refractmd')).toBe('miss');
      expect(await mdRes.text()).toContain('# Hello Adapter');

      const cachedRes = await fetch(`${base}/`, { headers: { 'user-agent': 'GPTBot/1.0' } });
      expect(cachedRes.headers.get('x-refractmd')).toBe('hit');

      const llmsRes = await fetch(`${base}/llms.txt`);
      expect(await llmsRes.text()).toContain('# Express Demo');

      const actionsRes = await fetch(`${base}/actions.json`);
      expect((await actionsRes.json()).title).toBe('Express Actions');

      const apiRes = await fetch(`${base}/api/ping`, { headers: { accept: 'text/markdown' } });
      expect(await apiRes.json()).toEqual({ ok: true });
    } finally {
      await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
    }
  });

  it('transforms responses via Hono middleware and route helpers', async () => {
    const mw = createHonoRefractMD({ headers: { llmsTxtUrl: '/llms.txt' } });

    const ctx = {
      req: {
        raw: new Request('https://example.com/guide', {
          headers: { accept: 'text/markdown' },
        }),
        method: 'GET',
        url: 'https://example.com/guide',
      },
      res: new Response(SAMPLE_HTML, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
    };

    await mw(ctx, async () => {});
    expect(ctx.res.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(ctx.res.headers.get('vary')).toContain('Accept');
    expect(await ctx.res.text()).toContain('# Hello Adapter');

    const llmsRes = await createLlmsRoute({ title: 'Hono', pages: [] })();
    expect(await llmsRes.text()).toContain('# Hono');

    const fullRes = await createLlmsFullRoute({ title: 'Hono Full', pages: [] })();
    expect(await fullRes.text()).toContain('# Hono Full');

    const actionsRes = await createActionsJsonRoute({ title: 'Hono Actions', pages: [] })();
    expect((await actionsRes.json()).title).toBe('Hono Actions');
  });

  it('wraps Cloudflare Workers fetch handlers with caching and routes', async () => {
    const worker = createCloudflareWorker(
      async () =>
        new Response(SAMPLE_HTML, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
      {
        llms: {
          config: { title: 'CF Worker', pages: [] },
        },
        actions: {
          config: { title: 'CF Actions', pages: [] },
        },
      },
    );

    const botRes = await worker.fetch(
      new Request('https://worker.example.com/', {
        headers: { 'user-agent': 'ClaudeBot/1.0' },
      }),
    );
    expect(botRes.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(botRes.headers.get('x-refractmd')).toBe('miss');
    expect(await botRes.text()).toContain('# Hello Adapter');

    const browserRes = await worker.fetch(
      new Request('https://worker.example.com/', {
        headers: { accept: 'text/html' },
      }),
    );
    const body = await browserRes.text();
    expect(body).toContain('<link rel="describedby" type="text/plain" href="/llms.txt">');

    const llmsRes = await worker.fetch(new Request('https://worker.example.com/llms.txt'));
    expect(await llmsRes.text()).toContain('# CF Worker');

    const actionsRes = await worker.fetch(new Request('https://worker.example.com/actions.json'));
    expect((await actionsRes.json()).title).toBe('CF Actions');
  });
});
