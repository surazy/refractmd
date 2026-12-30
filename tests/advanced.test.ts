import { describe, expect, it, vi } from 'vitest';
import {
  applyTokenBudget,
  buildWeakEtag,
  chunkMarkdown,
  createMirror,
  createStatsCollector,
  detectAiClientAsync,
  generateLlmsFromSitemap,
  generateRobotsTxt,
  matchesIfNoneMatch,
  matchRouteRule,
  parseSitemapXml,
  transformHtml,
} from '../src/core/index';

describe('advanced core features', () => {
  it('truncates Markdown to maxTokens while preserving frontmatter, JSON-LD, and Action Blocks', () => {
    const html = `
      <!doctype html>
      <html>
        <head>
          <title>Long Doc</title>
          <script type="application/ld+json">{"@type":"Product","name":"Acme"}</script>
        </head>
        <body>
          <main>
            <h1>Long Guide</h1>
            ${Array.from({ length: 12 }, (_, i) => `<p>Paragraph ${i + 1}: ${'word '.repeat(30)}</p>`).join('')}
            <form action="/api/buy" method="POST" enctype="application/json" aria-label="Buy">
              <input type="email" name="email" required />
              <button type="submit">Buy</button>
            </form>
          </main>
        </body>
      </html>
    `;

    const full = transformHtml(html, { includeFrontmatter: true });
    const limited = transformHtml(html, {
      includeFrontmatter: true,
      maxTokens: 160,
    });

    expect(limited.truncated).toBe(true);
    expect(limited.estimatedTokens).toBeLessThan(full.estimatedTokens);
    expect(limited.markdown).toContain('title: Long Doc');
    expect(limited.markdown).toContain('```json:ld');
    expect(limited.markdown).toContain('### Action: Buy');
    expect(limited.markdown).toContain('truncated to ~160 tokens');

    const noop = applyTokenBudget('# Short\n\nHi.\n', { maxTokens: 500 });
    expect(noop.truncated).toBe(false);
  });

  it('chunks Markdown along headings with inherited breadcrumbs and metadata', () => {
    const md = `---
title: API Docs
content_type: article
---

# API Docs

Intro paragraph explaining the API.

## Authentication

Use Bearer tokens in the Authorization header.

\`\`\`bash
curl -H "Authorization: Bearer token" https://api.acme.dev
\`\`\`

### Rotation

Rotate API keys every 90 days for security. ${'Detail sentence. '.repeat(25)}

Second paragraph in rotation section. ${'More info here. '.repeat(25)}
`;

    const chunks = chunkMarkdown(md, {
      maxChunkTokens: 80,
      overlapTokens: 15,
      sourceUrl: 'https://acme.dev/docs',
    });

    expect(chunks.length).toBeGreaterThanOrEqual(3);
    expect(chunks[0]?.metadata.title).toBe('API Docs');
    expect(chunks.some((c) => c.headingPath === 'API Docs > Authentication')).toBe(true);
    expect(chunks.some((c) => c.headingPath === 'API Docs > Authentication > Rotation')).toBe(true);
    expect(chunks.every((c) => c.id.length > 0)).toBe(true);
  });

  it('computes stable semanticHash ignoring script/ad churn and matches weak ETags', () => {
    const htmlA = `<html><body><script>nonce=111</script><div class="ad-container">Ad A</div><main><h1>Hello</h1><p>Stable text.</p></main></body></html>`;
    const htmlB = `<html><body><script>nonce=999</script><div class="ad-container">Ad B</div><main><h1>Hello</h1><p>Stable text.</p></main></body></html>`;
    const htmlC = `<html><body><main><h1>Hello</h1><p>Changed text!</p></main></body></html>`;

    const resA = transformHtml(htmlA);
    const resB = transformHtml(htmlB);
    const resC = transformHtml(htmlC);

    expect(resA.semanticHash).toBe(resB.semanticHash);
    expect(resA.semanticHash).not.toBe(resC.semanticHash);

    const etag = buildWeakEtag(resA.semanticHash);
    expect(etag).toBe(`W/"${resA.semanticHash}"`);
    expect(matchesIfNoneMatch(etag, etag)).toBe(true);
    expect(matchesIfNoneMatch(`"${resA.semanticHash}"`, etag)).toBe(true);
    expect(matchesIfNoneMatch(`"other", ${etag}`, etag)).toBe(true);
    expect(matchesIfNoneMatch('*', etag)).toBe(true);
    expect(matchesIfNoneMatch('"wrong"', etag)).toBe(false);
  });

  it('generates AI-aware robots.txt and parses sitemap.xml into LlmsConfig', () => {
    const robots = generateRobotsTxt({
      siteUrl: 'https://acme.dev',
      allowAiBots: ['GPTBot', 'ClaudeBot'],
      disallowAiBots: ['Bytespider'],
      disallowPaths: ['/admin/'],
    });
    expect(robots).toContain('# llms-txt: https://acme.dev/llms.txt');
    expect(robots).toContain('# actions-manifest: https://acme.dev/actions.json');
    expect(robots).toContain('User-agent: GPTBot\nAllow: /');
    expect(robots).toContain('User-agent: Bytespider\nDisallow: /');
    expect(robots).toContain('Sitemap: https://acme.dev/sitemap.xml');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <url><loc>https://acme.dev/</loc><lastmod>2026-12-01</lastmod></url>
        <url><loc>https://acme.dev/docs/getting-started</loc><priority>0.9</priority></url>
      </urlset>`;

    const parsed = parseSitemapXml(xml);
    expect(parsed.kind).toBe('urlset');
    expect(parsed.entries).toHaveLength(2);
    expect(parsed.entries[1]?.priority).toBe('0.9');

    const llms = generateLlmsFromSitemap(xml, { title: 'Acme' });
    expect(llms.pages[0]?.title).toBe('Home');
    expect(llms.pages[1]?.section).toBe('Docs');
    expect(llms.pages[1]?.title).toBe('Getting Started');
  });

  it('supports async verifyBot hook to reject spoofed User-Agents', async () => {
    const verifyBot = vi.fn(async ({ headers }) => {
      const sig = headers && 'x-bot-verified' in headers ? headers['x-bot-verified'] : undefined;
      return sig === 'valid';
    });

    const spoofed = await detectAiClientAsync(
      { 'user-agent': 'GPTBot/1.2', 'x-bot-verified': 'invalid' },
      { verifyBot },
    );
    expect(spoofed).toEqual({ matched: false, verified: false, matchedAgent: 'GPTBot' });

    const real = await detectAiClientAsync(
      { 'user-agent': 'GPTBot/1.2', 'x-bot-verified': 'valid' },
      { verifyBot },
    );
    expect(real).toEqual({
      matched: true,
      reason: 'user-agent',
      matchedAgent: 'GPTBot',
      verified: true,
    });
  });

  it('tracks bot breakdown, cache hit rate, tokens saved, and top routes in telemetry collector', () => {
    const stats = createStatsCollector(20);
    stats.record({
      url: '/pricing',
      matched: true,
      agent: 'GPTBot',
      cacheStatus: 'miss',
      htmlBytes: 2000,
      markdownBytes: 700,
      tokensSaved: 325,
    });
    stats.record({
      url: '/pricing',
      matched: true,
      agent: 'ClaudeBot',
      cacheStatus: 'hit',
      notModified: true,
      tokensSaved: 325,
    });
    stats.record({ url: '/about', matched: false });

    const snap = stats.snapshot();
    expect(snap.totalRequests).toBe(3);
    expect(snap.mirroredRequests).toBe(2);
    expect(snap.notModifiedResponses).toBe(1);
    expect(snap.cacheHitRate).toBe(50);
    expect(snap.totalTokensSaved).toBe(650);
    expect(snap.botBreakdown).toEqual({ GPTBot: 1, ClaudeBot: 1 });
    expect(snap.topRoutes[0]).toEqual({ url: '/pricing', hits: 2 });
    expect(stats.recentEvents(2)).toHaveLength(2);
  });

  it('applies per-route rules and warms cache concurrently via mirror.warm()', async () => {
    expect(matchRouteRule('/docs/api/auth', [{ match: '/docs/**' }])).toBeDefined();
    expect(matchRouteRule('/admin/secret', [{ match: /^\/admin/ }])).toBeDefined();

    const mirror = createMirror({
      routes: [
        { match: '/admin/*', disabled: true },
        { match: '/blog/*', transform: { agentic: false } },
      ],
    });

    expect(mirror.detect({ accept: 'text/markdown' }, '/admin/users').matched).toBe(false);
    const blogRes = mirror.convert(
      'https://acme.dev/blog/post-1',
      '<main><a href="/x">Link</a><form action="/a"><input name="q"/></form></main>',
    );
    expect(blogRes.markdown).not.toContain('### Action:');
    expect(blogRes.markdown).not.toContain('{ref=');

    const warmed = await mirror.warm(
      ['https://acme.dev/p1', 'https://acme.dev/p2'],
      {
        concurrency: 2,
        fetcher: async (url) => `<main><h1>${url}</h1></main>`,
      },
    );
    expect(warmed).toHaveLength(2);
    expect(warmed.every((w) => w.ok)).toBe(true);
    expect(mirror.cache?.size).toBeGreaterThanOrEqual(2);
  });
});
