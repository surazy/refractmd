import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { refractMdAstro } from '../src/astro/index';
import { refractMdPlugin } from '../src/fastify/index';
import { createMcpHttpHandler, createMcpServer } from '../src/mcp/index';
import {
  createNitroActionsHandler,
  createNitroLlmsFullHandler,
  createNitroLlmsHandler,
  createNuxtRefractMD,
} from '../src/nuxt/index';
import { createSvelteKitRefractMD } from '../src/sveltekit/index';
import { crawlSite } from '../src/cli/crawl';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

describe('MCP server, crawler, ETag/304, stats, and Astro/SvelteKit/Nuxt adapters', () => {
  it('handles MCP initialize, tools/list, read_page, search_llms_txt, and action execution', async () => {
    const executorCalls: unknown[] = [];
    const server = createMcpServer({
      name: 'test-mcp',
      siteUrl: 'https://acme.dev',
      llms: {
        title: 'Acme Docs',
        pages: [
          {
            title: 'Pricing',
            url: 'https://acme.dev/pricing.md',
            description: 'Plans and billing',
            content: '# Pricing\n\nPro is $29.',
          },
        ],
      },
      actions: [
        {
          title: 'Checkout Plan',
          method: 'POST',
          endpoint: '/api/checkout',
          contentType: 'application/json',
          parameters: [{ name: 'plan', type: 'select', required: true, options: ['free', 'pro'] }],
        },
      ],
      fetcher: async () => '<main><h1>Fetched Page</h1><p>Clean body.</p></main>',
      actionExecutor: async ({ args, url }) => {
        executorCalls.push({ url, args });
        return { confirmed: true, args };
      },
    });

    const httpHandler = createMcpHttpHandler(server);

    const initRes = await httpHandler(
      new Request('http://localhost/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
      }),
    );
    expect((await initRes.json()).result.serverInfo.name).toBe('test-mcp');

    const toolsRes = await server.handleRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const toolNames = ((toolsRes?.result as { tools: Array<{ name: string }> }).tools).map((t) => t.name);
    expect(toolNames).toContain('read_page');
    expect(toolNames).toContain('search_llms_txt');
    expect(toolNames).toContain('checkout_plan');

    const readRes = await server.handleRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'read_page', arguments: { url: 'https://acme.dev/hello' } },
    });
    expect(JSON.stringify(readRes?.result)).toContain('# Fetched Page');

    const searchRes = await server.handleRequest({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'search_llms_txt', arguments: { query: 'billing' } },
    });
    expect(JSON.stringify(searchRes?.result)).toContain('Pricing');

    const execRes = await server.handleRequest({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'checkout_plan', arguments: { plan: 'pro' } },
    });
    expect(executorCalls).toEqual([{ url: 'https://acme.dev/api/checkout', args: { plan: 'pro' } }]);
    expect(JSON.stringify(execRes?.result)).toContain('confirmed');
  });

  it('serves weak ETag, 304 Not Modified, /robots.txt, and /_refractmd/stats in Fastify', async () => {
    const app = Fastify();
    await app.register(refractMdPlugin, {
      siteUrl: 'https://acme.dev',
      robots: { siteUrl: 'https://acme.dev', allowAiBots: ['GPTBot'] },
      statsEndpoint: true,
    });

    app.get('/doc', async (_req, reply) => {
      return reply.type('text/html').send('<main><h1>Doc</h1><p>Hello world.</p></main>');
    });

    const first = await app.inject({
      method: 'GET',
      url: '/doc',
      headers: { accept: 'text/markdown' },
    });
    expect(first.statusCode).toBe(200);
    const etag = String(first.headers.etag);
    expect(etag).toMatch(/^W\/"[0-9a-f]+"$/);

    const second = await app.inject({
      method: 'GET',
      url: '/doc',
      headers: { accept: 'text/markdown', 'if-none-match': etag },
    });
    expect(second.statusCode).toBe(304);
    expect(second.body).toBe('');

    const robots = await app.inject({ method: 'GET', url: '/robots.txt' });
    expect(robots.statusCode).toBe(200);
    expect(robots.body).toContain('User-agent: GPTBot');

    const stats = await app.inject({ method: 'GET', url: '/_refractmd/stats' });
    expect(stats.statusCode).toBe(200);
    expect(stats.json().notModifiedResponses).toBe(1);
    expect(stats.json().mirroredRequests).toBe(2);

    await app.close();
  });

  it('crawls a site into .md twins, llms.txt, actions.json, openapi.json, and robots.txt', async () => {
    const outDir = await mkdtemp(path.join(os.tmpdir(), 'refractmd-crawl-'));
    try {
      const pages: Record<string, { contentType: string; body: string }> = {
        'https://demo.local/sitemap.xml': {
          contentType: 'application/xml',
          body: '<urlset><url><loc>https://demo.local/about</loc></url></urlset>',
        },
        'https://demo.local/': {
          contentType: 'text/html',
          body: '<html><head><title>Home</title></head><body><main><h1>Home</h1><a href="/about">About</a></main></body></html>',
        },
        'https://demo.local/about': {
          contentType: 'text/html',
          body: '<html><head><title>About</title></head><body><main><h1>About</h1><form action="/api/contact" method="POST" aria-label="Contact"><input name="msg" required /><button>Send</button></form></main></body></html>',
        },
      };

      const report = await crawlSite('https://demo.local/', {
        outDir,
        maxPages: 5,
        fetcher: async (url) => {
          const hit = pages[url];
          return hit
            ? { ok: true, status: 200, ...hit }
            : { ok: false, status: 404, contentType: 'text/plain', body: 'not found' };
        },
      });

      expect(report.pagesCrawled).toBe(2);
      expect(report.totalActions).toBe(1);
      expect(await readFile(report.llmsTxtPath, 'utf8')).toContain('About');
      expect(JSON.parse(await readFile(report.openApiJsonPath, 'utf8')).openapi).toBe('3.1.0');
      expect(await readFile(report.robotsTxtPath, 'utf8')).toContain('# llms-txt: https://demo.local/llms.txt');
    } finally {
      await rm(outDir, { recursive: true, force: true });
    }
  });

  it('supports Astro, SvelteKit, and Nuxt/Nitro adapters', async () => {
    // Astro integration shape
    const astro = refractMdAstro({ silent: true });
    expect(astro.name).toBe('refractmd');
    expect(typeof astro.hooks['astro:build:done']).toBe('function');

    // SvelteKit handle hook + 304
    const skHandle = createSvelteKitRefractMD();
    const skRes = await skHandle({
      event: {
        request: new Request('https://sk.dev/hello', { headers: { accept: 'text/markdown' } }),
        url: new URL('https://sk.dev/hello'),
      },
      resolve: () =>
        new Response('<main><h1>SvelteKit</h1></main>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
    });
    expect(skRes.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    const skEtag = skRes.headers.get('etag')!;
    expect(skEtag).toMatch(/^W\/"/);

    const sk304 = await skHandle({
      event: {
        request: new Request('https://sk.dev/hello', {
          headers: { accept: 'text/markdown', 'if-none-match': skEtag },
        }),
        url: new URL('https://sk.dev/hello'),
      },
      resolve: () =>
        new Response('<main><h1>SvelteKit</h1></main>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
    });
    expect(sk304.status).toBe(304);

    // Nuxt/Nitro render:response + route handlers
    const nuxtHook = createNuxtRefractMD();
    const nitroResp = {
      body: '<html><body><main><h1>Nuxt Page</h1></main></body></html>',
      headers: { 'content-type': 'text/html; charset=utf-8' } as Record<string, string | string[] | undefined>,
      statusCode: 200,
    };
    await nuxtHook(nitroResp, {
      method: 'GET',
      path: '/nuxt',
      headers: { accept: 'text/markdown' },
    });
    expect(nitroResp.headers['content-type']).toBe('text/markdown; charset=utf-8');
    expect(nitroResp.body).toContain('# Nuxt Page');

    expect(await (await createNitroLlmsHandler({ title: 'Nitro', pages: [] })()).text()).toContain('# Nitro');
    expect(await (await createNitroLlmsFullHandler({ title: 'NitroF', pages: [] })()).text()).toContain('# NitroF');
    expect((await (await createNitroActionsHandler({ title: 'NitroA', pages: [] })()).json()).title).toBe('NitroA');
  });
});
