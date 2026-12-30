import { describe, expect, it } from 'vitest';
import {
  createRefractMDHandler,
  createRefractMDMiddleware,
  createLlmsFullHandler,
  createLlmsHandler,
} from '../src/next/index';

describe('refractmd/next', () => {
  const html = `
    <!doctype html>
    <html>
      <head><title>Next Page</title></head>
      <body>
        <nav>Top Nav</nav>
        <main><h1>Next.js Twin</h1><p>Edge compatible output.</p></main>
      </body>
    </html>
  `;

  it('transforms HTML responses inside createRefractMDHandler with caching', async () => {
    const handler = createRefractMDHandler(
      async () =>
        new Response(html, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
      { headers: { llmsTxtUrl: '/llms.txt' } },
    );

    // Browser receives HTML + Vary + injected head link
    const htmlRes = await handler(
      new Request('https://example.com/docs/intro', {
        headers: { accept: 'text/html' },
      }),
    );
    expect(htmlRes.headers.get('content-type')).toContain('text/html');
    expect(htmlRes.headers.get('vary')).toContain('Accept');
    const htmlBody = await htmlRes.text();
    expect(htmlBody).toContain(
      '<link rel="alternate" type="text/markdown" href="/docs/intro/index.md">',
    );

    // First AI request: miss
    const mdRes1 = await handler(
      new Request('https://example.com/docs/intro', {
        headers: { 'user-agent': 'PerplexityBot/1.0' },
      }),
    );
    expect(mdRes1.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(mdRes1.headers.get('vary')).toContain('Accept');
    expect(mdRes1.headers.get('x-refractmd')).toBe('miss');
    const md1 = await mdRes1.text();
    expect(md1).toContain('# Next.js Twin');
    expect(md1).not.toContain('Top Nav');

    // Second AI request: cache hit
    const mdRes2 = await handler(
      new Request('https://example.com/docs/intro', {
        headers: { accept: 'text/markdown' },
      }),
    );
    expect(mdRes2.headers.get('x-refractmd')).toBe('hit');
    expect(await mdRes2.text()).toBe(md1);
  });

  it('rewrites AI requests in createRefractMDMiddleware when rewritePath is set', () => {
    const middleware = createRefractMDMiddleware({
      rewritePath: '/api/refractmd',
      headers: { llmsTxtUrl: '/llms.txt' },
    });

    const botRes = middleware(
      new Request('https://example.com/blog/post-1?tab=code', {
        headers: { 'user-agent': 'ClaudeBot/1.0' },
      }),
    );
    expect(botRes.headers.get('x-refractmd-matched')).toBe('1');
    expect(botRes.headers.get('x-refractmd-agent')).toBe('ClaudeBot');
    expect(botRes.headers.get('x-middleware-rewrite')).toBe(
      'https://example.com/api/refractmd?path=%2Fblog%2Fpost-1%3Ftab%3Dcode',
    );
    expect(botRes.headers.get('vary')).toContain('Accept');

    const humanRes = middleware(
      new Request('https://example.com/blog/post-1', {
        headers: { accept: 'text/html' },
      }),
    );
    expect(humanRes.headers.get('x-middleware-next')).toBe('1');
    expect(humanRes.headers.get('x-refractmd-matched')).toBeNull();
    expect(humanRes.headers.get('link')).toContain('rel="alternate"; type="text/markdown"');
  });

  it('exposes GET handlers for /llms.txt and /llms-full.txt', async () => {
    const config = async () => ({
      title: 'Next App',
      description: 'An Edge-ready Next.js app',
      pages: [
        {
          title: 'Home',
          url: 'https://example.com/index.md',
          description: 'Landing page',
          content: '# Welcome',
        },
      ],
    });

    const llmsRes = await createLlmsHandler(config)();
    expect(llmsRes.status).toBe(200);
    expect(llmsRes.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await llmsRes.text()).toContain('- [Home](https://example.com/index.md): Landing page');

    const fullRes = await createLlmsFullHandler(config)();
    expect(fullRes.status).toBe(200);
    expect(fullRes.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(await fullRes.text()).toContain('# Welcome');
  });
});
