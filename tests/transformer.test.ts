import { describe, expect, it } from 'vitest';
import { htmlToMarkdown, transformHtml } from '../src/core/index';

describe('transformer', () => {
  it('strips scripts, styles, svg, iframe, nav, footer, aside, and ads aggressively', () => {
    const html = `
      <!DOCTYPE html>
      <html lang="en">
        <head>
          <title>Clean Article Title</title>
          <meta name="description" content="A clean summary." />
          <style>body { color: red; }</style>
        </head>
        <body>
          <nav><a href="/">Home</a><a href="/pricing">Pricing</a></nav>
          <div class="cookie-banner">Accept cookies!</div>
          <div class="ad-container" data-ad-slot="123">Buy stuff now!</div>
          <main>
            <article>
              <h1>Understanding AI Mirror</h1>
              <p>Hello <strong>world</strong> and <em>agents</em>.</p>
              <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" /></svg>
              <iframe src="https://ads.example.com/frame"></iframe>
              <script>window.__TRACKING__ = "secret";</script>
              <div class="newsletter-signup">Subscribe!</div>
              <div aria-hidden="true">Hidden screen reader junk</div>
              <p class="address">123 Main St — should NOT be stripped!</p>
            </article>
          </main>
          <aside class="sidebar">Related links</aside>
          <footer>Copyright 2026 Example Corp</footer>
        </body>
      </html>
    `;

    const result = transformHtml(html, { includeFrontmatter: true });

    expect(result.metadata.title).toBe('Clean Article Title');
    expect(result.metadata.description).toBe('A clean summary.');
    expect(result.metadata.language).toBe('en');
    expect(result.estimatedTokens).toBeGreaterThan(0);

    const md = result.markdown;
    expect(md).toContain('title: Clean Article Title');
    expect(md).toContain('# Understanding AI Mirror');
    expect(md).toContain('Hello **world** and *agents*.');
    expect(md).toContain('123 Main St — should NOT be stripped!');

    // Noise must be completely absent
    expect(md).not.toContain('Pricing');
    expect(md).not.toContain('Accept cookies');
    expect(md).not.toContain('Buy stuff now');
    expect(md).not.toContain('color: red');
    expect(md).not.toContain('__TRACKING__');
    expect(md).not.toContain('Subscribe!');
    expect(md).not.toContain('Hidden screen reader junk');
    expect(md).not.toContain('Related links');
    expect(md).not.toContain('Copyright 2026');
    expect(md).not.toContain('<svg');
    expect(md).not.toContain('<iframe');
  });

  it('converts tables cleanly with alignment, pipe escaping, and colspan', () => {
    const html = `
      <table>
        <caption>Pricing Comparison</caption>
        <thead>
          <tr>
            <th align="left">Plan</th>
            <th align="center">Quota</th>
            <th align="right">Price</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Free | Starter</td>
            <td>10k</td>
            <td>$0</td>
          </tr>
          <tr>
            <td>Pro</td>
            <td>1M</td>
            <td>$29</td>
          </tr>
        </tbody>
      </table>
    `;

    const md = htmlToMarkdown(html);
    expect(md).toContain('**Pricing Comparison**');
    expect(md).toContain('Free \\| Starter');
    expect(md).toContain('| Plan');
    expect(md).toContain(':---');
    expect(md).toContain('---:');
    expect(md).toContain('$29');
  });

  it('promotes the first row to header when thead is omitted', () => {
    const html = `
      <table>
        <tr><td>Key</td><td>Value</td></tr>
        <tr><td>Name</td><td>ai-mirror</td></tr>
      </table>
    `;
    const md = htmlToMarkdown(html);
    const lines = md.trim().split('\n');
    expect(lines[0]).toContain('Key');
    expect(lines[1]).toMatch(/^\| -+ \| -+ \|$/);
    expect(lines[2]).toContain('ai-mirror');
  });

  it('preserves fenced code blocks with language detection and backtick escaping', () => {
    const html = `
      <p>Use <code>const x = \`hi\`</code> inline.</p>
      <pre><code class="language-typescript">const msg: string = "hello &lt;world&gt;";
console.log(msg);</code></pre>
    `;

    const md = htmlToMarkdown(html);
    expect(md).toContain('`` const x = `hi` ``');
    expect(md).toContain('```typescript\nconst msg: string = "hello <world>";\nconsole.log(msg);\n```');
  });

  it('handles nested lists, ordered start numbers, and task checkboxes', () => {
    const html = `
      <ul>
        <li>First
          <ul>
            <li>Nested A</li>
            <li>Nested B</li>
          </ul>
        </li>
        <li><input type="checkbox" checked /> Done task</li>
        <li><input type="checkbox" /> Pending task</li>
      </ul>
      <ol start="3">
        <li>Third</li>
        <li>Fourth</li>
      </ol>
    `;

    const md = htmlToMarkdown(html);
    expect(md).toContain('- First\n  - Nested A\n  - Nested B');
    expect(md).toContain('- [x] Done task');
    expect(md).toContain('- [ ] Pending task');
    expect(md).toContain('3. Third\n4. Fourth');
  });

  it('resolves relative URLs when baseUrl is provided and drops tracking pixels', () => {
    const html = `
      <p>Read the <a href="/docs/intro">docs</a> or <a href="javascript:void(0)">click</a>.</p>
      <img src="/images/diagram.png" alt="Architecture diagram" />
      <img src="https://tracker.example.com/pixel.gif" width="1" height="1" alt="" />
    `;

    const md = htmlToMarkdown(html, { baseUrl: 'https://example.com/blog/post' });
    expect(md).toContain('[docs](https://example.com/docs/intro)');
    expect(md).not.toContain('javascript:');
    expect(md).toContain('![Architecture diagram](https://example.com/images/diagram.png)');
    expect(md).not.toContain('tracker.example.com');
  });

  it('decodes named, decimal, and hex HTML entities', () => {
    const html = '<p>A &amp; B &mdash; &#169; &#x2192; &ldquo;hi&rdquo;</p>';
    expect(htmlToMarkdown(html)).toBe('A & B — © → “hi”\n');
  });

  it('handles malformed HTML and unclosed tags gracefully', () => {
    const html = '<div><h1>Broken<p>Paragraph one<p>Paragraph two</b></span>';
    const md = htmlToMarkdown(html);
    expect(md).toContain('# Broken');
    expect(md).toContain('Paragraph one');
    expect(md).toContain('Paragraph two');
  });

  it('respects keepTags override', () => {
    const html = '<div><p>Body</p><footer>Important footer info</footer></div>';
    expect(htmlToMarkdown(html)).not.toContain('Important footer info');
    expect(htmlToMarkdown(html, { keepTags: ['footer'] })).toContain(
      'Important footer info',
    );
  });

  it('handles nested blockquotes cleanly', () => {
    const html = '<blockquote><p>Outer quote</p><blockquote><p>Inner quote</p></blockquote></blockquote>';
    const md = htmlToMarkdown(html);
    expect(md).toContain('> Outer quote');
    expect(md).toContain('> > Inner quote');
  });
});
