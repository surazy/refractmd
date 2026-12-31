import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  auditAiSeo,
  extractFaqPairs,
  generateJsonLdFromHtml,
  generateSitemapXml,
  injectAiSeoHead,
  renderJsonLdScript,
} from '../src/core/index';
import { runCli } from '../src/cli/index';

const WEAK_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <title>Hi</title>
  <meta name="robots" content="noindex, nosnippet" />
</head>
<body>
  <h1>First</h1>
  <h3>Skipped level</h3>
  <p>Short.</p>
  <img src="/hero.png" />
</body>
</html>`;

const STRONG_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <title>refractmd — Zero-Dependency Agentic Markdown for AI Search</title>
  <meta name="description" content="Serve Agentic Markdown twins, llms.txt, OpenAPI 3.1, and MCP tools directly from Node.js and Edge runtimes with zero runtime dependencies." />
  <meta name="author" content="Surazy" />
  <meta name="robots" content="index, follow, max-snippet:-1" />
  <meta property="og:title" content="refractmd" />
  <meta property="og:description" content="Agentic Markdown & AI SEO toolkit for modern TypeScript websites." />
  <meta property="og:image" content="https://example.com/og.png" />
  <meta property="article:modified_time" content="2026-12-31" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="canonical" href="https://example.com/docs" />
  <link rel="alternate" type="text/markdown" href="https://example.com/docs.md" />
  <link rel="describedby" type="text/plain" href="https://example.com/llms.txt" />
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "TechArticle",
        "headline": "refractmd Documentation",
        "description": "Zero-dependency Agentic Markdown and AI SEO guide.",
        "url": "https://example.com/docs",
        "author": { "@type": "Person", "name": "Surazy" },
        "dateModified": "2026-12-31"
      }
    ]
  }
  </script>
</head>
<body>
  <nav><ul><li>Menu 1</li><li>Menu 2</li><li>Menu 3</li></ul></nav>
  <main>
    <h1>Agentic Markdown Guide</h1>
    <p>refractmd converts existing HTML pages into clean Agentic Markdown twins, reducing LLM token usage by 56% while generating structured schemas, llms.txt manifests, and AI SEO audits.</p>
    <h2>How does refractmd improve AI SEO?</h2>
    <p>It exposes clean semantic Markdown, canonical JSON-LD entities, FAQPage schemas, and Content-Signal headers so AI search engines cite accurate facts faster.</p>
    <ul>
      <li>Zero runtime dependencies</li>
      <li>56% average token savings in 0.66 ms</li>
      <li>12 subpath exports for Node and Edge</li>
    </ul>
    <table>
      <thead><tr><th>Metric</th><th>Value</th></tr></thead>
      <tbody><tr><td>Bundle</td><td>495 kB</td></tr><tr><td>Coverage</td><td>100%</td></tr></tbody>
    </table>
    <p>Learn more at <a href="https://llmstxt.org">llmstxt.org</a>.</p>
    <img src="https://example.com/arch.png" alt="refractmd request transformation pipeline" />
  </main>
  <footer>Copyright 2026 Example</footer>
</body>
</html>`;

describe('AI SEO / GEO module (refractmd/core)', () => {
  it('extracts FAQ pairs from details, dl, and question headings with deduplication', () => {
    const html = `
      <details>
        <summary>What is refractmd?</summary>
        <p>A zero-dependency TypeScript library for Agentic Markdown and AI SEO.</p>
      </details>
      <dl>
        <dt>Does it work on Edge?</dt>
        <dd>Yes, core and edge adapters have zero Node.js imports.</dd>
      </dl>
      <h2>What is refractmd?</h2>
      <p>Duplicate question that should be deduplicated automatically.</p>
      <h3>How fast is transformation?</h3>
      <p>Small pages transform in under 1 millisecond with 56% token savings.</p>
    `;

    const faqs = extractFaqPairs(html);
    expect(faqs).toHaveLength(3);
    expect(faqs[0]?.question).toBe('What is refractmd?');
    expect(faqs[1]?.question).toBe('Does it work on Edge?');
    expect(faqs[2]?.question).toBe('How fast is transformation?');
  });

  it('synthesizes Schema.org JSON-LD @graph with FAQPage and escapes </script safely', () => {
    const html = `
      <html lang="en">
        <head>
          <title>Acme Guide</title>
          <meta name="description" content="Complete guide to AI search optimization." />
          <meta name="author" content="Alice" />
          <link rel="canonical" href="https://acme.dev/guide" />
        </head>
        <body>
          <h1>Acme Guide</h1>
          <h2>Why use structured data?</h2>
          <p>Structured JSON-LD helps generative engines verify entity facts accurately. Safe test: </script> end.</p>
        </body>
      </html>
    `;

    const schema = generateJsonLdFromHtml(html, {
      siteName: 'Acme Docs',
      sameAs: ['https://github.com/acme'],
    });
    const graph = schema['@graph'] as Array<Record<string, unknown>>;
    expect(graph.some((n) => n['@type'] === 'WebSite' && n.name === 'Acme Docs')).toBe(true);
    expect(graph.some((n) => n['@type'] === 'TechArticle' && n.headline === 'Acme Guide')).toBe(true);
    expect(graph.some((n) => n['@type'] === 'FAQPage')).toBe(true);

    const scriptTag = renderJsonLdScript({ text: '</script><alert(1)>' });
    expect(scriptTag).toContain('<\\/script');
    expect(scriptTag).not.toContain('</script><alert');
  });

  it('generates valid sitemap.xml with optional .md twins and XML escaping', () => {
    const xml = generateSitemapXml(
      [
        { loc: 'https://acme.dev/', priority: '1.0' },
        { loc: 'https://acme.dev/pricing?a=1&b=2', changefreq: 'weekly' },
        { loc: 'https://acme.dev/' }, // duplicate
      ],
      { includeMarkdownTwins: true, defaultLastmod: '2026-12-31' },
    );

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<loc>https://acme.dev/</loc>');
    expect(xml).toContain('<loc>https://acme.dev/index.md</loc>');
    expect(xml).toContain('<loc>https://acme.dev/pricing?a=1&amp;b=2</loc>');
    expect(xml).toContain('<lastmod>2026-12-31</lastmod>');
    expect(xml.match(/<loc>https:\/\/acme\.dev\/<\/loc>/g)).toHaveLength(1);
  });

  it('idempotently injects missing AI SEO tags and JSON-LD without duplicating', () => {
    const base = `<!DOCTYPE html><html><head><title>Pricing</title></head><body><h1>Pricing</h1><p>Simple transparent pricing for teams.</p></body></html>`;
    const once = injectAiSeoHead(base, {
      canonicalUrl: 'https://acme.dev/pricing',
      siteName: 'Acme',
      description: 'Compare Free, Pro, and Enterprise tiers with predictable pricing.',
      image: 'https://acme.dev/og-pricing.png',
      author: 'Acme Team',
    });

    expect(once).toContain('rel="canonical" href="https://acme.dev/pricing"');
    expect(once).toContain('rel="alternate" type="text/markdown" href="https://acme.dev/pricing/index.md"');
    expect(once).toContain('rel="describedby" type="text/plain" href="/llms.txt"');
    expect(once).toContain('property="og:image"');
    expect(once).toContain('name="twitter:card" content="summary_large_image"');
    expect(once).toContain('type="application/ld+json"');

    const twice = injectAiSeoHead(once, {
      canonicalUrl: 'https://acme.dev/pricing',
      siteName: 'Acme',
      description: 'Compare Free, Pro, and Enterprise tiers with predictable pricing.',
      image: 'https://acme.dev/og-pricing.png',
      author: 'Acme Team',
    });
    expect(twice).toBe(once);
  });

  it('audits weak vs optimized pages accurately with 100-point category rubric', () => {
    const weak = auditAiSeo(WEAK_HTML, { baseUrl: 'https://example.com/weak' });
    const strong = auditAiSeo(STRONG_HTML, {
      baseUrl: 'https://example.com/docs',
      headers: {
        vary: 'Accept',
        'content-signal': 'ai-train=yes, search=yes, ai-input=yes',
      },
    });

    const maxSum =
      strong.categories.discovery.maxScore +
      strong.categories.schema.maxScore +
      strong.categories.citability.maxScore +
      strong.categories.technical.maxScore;
    expect(maxSum).toBe(100);

    expect(weak.score).toBeLessThan(40);
    expect(weak.grade).toBe('F');
    expect(weak.recommendations.length).toBeGreaterThan(5);
    expect(weak.fixSnippet).toContain('application/ld+json');
    expect(weak.fixSnippet).toContain('rel="canonical"');

    expect(strong.score).toBeGreaterThanOrEqual(95);
    expect(strong.grade).toBe('A');
    expect(strong.schemaTypes).toContain('TechArticle');
    expect(strong.metrics.faqCount).toBe(1);
    expect(strong.metrics.headingSkips).toBe(0);
  });

  it('supports refractmd seo CLI flags including --fix, --schema, --faq, and --min-score', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'refractmd-seo-'));
    const htmlPath = path.join(dir, 'weak.html');
    await writeFile(htmlPath, WEAK_HTML, 'utf8');

    const chunks: string[] = [];
    const errChunks: string[] = [];
    const origOut = process.stdout.write.bind(process.stdout);
    const origErr = process.stderr.write.bind(process.stderr);
    process.stdout.write = ((s: string | Uint8Array) => {
      chunks.push(String(s));
      return true;
    }) as typeof process.stdout.write;
    process.stderr.write = ((s: string | Uint8Array) => {
      errChunks.push(String(s));
      return true;
    }) as typeof process.stderr.write;

    try {
      const codeFail = await runCli(['seo', htmlPath, '--json', '--min-score', '80']);
      expect(codeFail).toBe(1);
      const parsed = JSON.parse(chunks.join('')) as { score: number; grade: string };
      expect(parsed.score).toBeLessThan(80);
      expect(errChunks.join('')).toContain('--min-score 80');

      chunks.length = 0;
      const codeFix = await runCli(['seo', htmlPath, '--fix', '--url', 'https://acme.dev/weak']);
      expect(codeFix).toBe(0);
      expect(chunks.join('')).toContain('rel="canonical"');
      expect(chunks.join('')).toContain('application/ld+json');

      chunks.length = 0;
      const codeSchema = await runCli(['seo', htmlPath, '--schema', '--url', 'https://acme.dev/weak']);
      expect(codeSchema).toBe(0);
      expect(JSON.parse(chunks.join(''))).toHaveProperty('@graph');
    } finally {
      process.stdout.write = origOut;
      process.stderr.write = origErr;
      await rm(dir, { recursive: true, force: true });
    }
  });
});
