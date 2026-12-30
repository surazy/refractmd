import { performance } from 'node:perf_hooks';
import { estimateTokens, transformHtml } from '../dist/core/index.js';

function generateSyntheticPage(targetSections, label) {
  const sections = [];
  for (let i = 0; i < targetSections; i++) {
    sections.push(`
      <section>
        <h2>Section ${i + 1}: Architecture &amp; Throughput</h2>
        <p>
          In modern AI-first web systems, serving clean Markdown twins reduces token waste dramatically
          while preserving <strong>semantic headings</strong>, <em>inline emphasis</em>, and
          <a href="/docs/section-${i + 1}">reference links</a>.
        </p>
        <div class="ad-container" data-ad-slot="slot-${i}">Sponsored banner noise to strip!</div>
        <script>window.__TRACK_${i}__ = "${'x'.repeat(80)}";</script>
        <table>
          <thead>
            <tr><th align="left">Metric</th><th align="center">Baseline</th><th align="right">Mirrored</th></tr>
          </thead>
          <tbody>
            <tr><td>Latency ${i}</td><td>45ms</td><td>0.4ms</td></tr>
            <tr><td>Tokens ${i}</td><td>1200</td><td>280</td></tr>
          </tbody>
        </table>
        <pre><code class="language-typescript">export function run_${i}(input: string): number { return input.length; }</code></pre>
      </section>
    `);
  }

  return `<!doctype html>
<html lang="en">
  <head>
    <title>Benchmark — ${label}</title>
    <meta name="description" content="Synthetic HTML benchmark payload for ai-mirror." />
    <style>${'.noise { color: red; }\n'.repeat(20)}</style>
    <script type="application/ld+json">
      {"@context":"https://schema.org","@type":"Article","headline":"Benchmark ${label}"}
    </script>
  </head>
  <body>
    <nav>${Array.from({ length: 10 }, (_, idx) => `<a href="/nav-${idx}">Nav ${idx}</a>`).join('')}</nav>
    <div class="cookie-banner">Accept all cookies for analytics and personalization.</div>
    <main>
      <article>
        <h1>Benchmark: ${label}</h1>
        ${sections.join('\n')}
        <form id="bench-form" action="/api/feedback" method="POST" enctype="application/json">
          <input type="email" name="email" placeholder="you@example.com" required />
          <select name="rating"><option value="5" selected>5</option><option value="4">4</option></select>
          <button type="submit">Send Feedback</button>
        </form>
      </article>
    </main>
    <footer>© 2026 ai-mirror benchmark</footer>
  </body>
</html>`;
}

function runBench(name, html, iterations) {
  for (let i = 0; i < 10; i++) {
    transformHtml(html, { includeFrontmatter: true });
  }

  const times = [];
  let lastMarkdown = '';
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    const res = transformHtml(html, { includeFrontmatter: true });
    times.push(performance.now() - start);
    lastMarkdown = res.markdown;
  }

  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length * 0.5)] ?? 0;
  const p95 = times[Math.floor(times.length * 0.95)] ?? 0;
  const avg = times.reduce((acc, v) => acc + v, 0) / times.length;
  const opsPerSec = avg > 0 ? Math.round(1000 / avg) : 0;

  const htmlBytes = Buffer.byteLength(html, 'utf8');
  const mdBytes = Buffer.byteLength(lastMarkdown, 'utf8');
  const htmlTokens = estimateTokens(html);
  const mdTokens = estimateTokens(lastMarkdown);
  const savings = (((htmlTokens - mdTokens) / htmlTokens) * 100).toFixed(1);

  console.log(
    `${name.padEnd(10)} | HTML: ${(htmlBytes / 1024).toFixed(1).padStart(6)} KB | MD: ${(mdBytes / 1024).toFixed(1).padStart(5)} KB | ` +
      `Tokens: ${String(htmlTokens).padStart(5)} -> ${String(mdTokens).padStart(5)} (${savings}% saved) | ` +
      `median: ${median.toFixed(2)}ms | p95: ${p95.toFixed(2)}ms | ${opsPerSec} ops/s`,
  );
}

console.log('ai-mirror HTML -> Agentic Markdown Benchmark\n');
runBench('Small', generateSyntheticPage(2, 'Small'), 300);
runBench('Medium', generateSyntheticPage(20, 'Medium'), 150);
runBench('Large', generateSyntheticPage(80, 'Large'), 50);
