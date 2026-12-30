import Fastify from 'fastify';
import { refractMdPlugin } from 'refractmd/fastify';

const app = Fastify({ logger: true });

await app.register(refractMdPlugin, {
  siteUrl: 'https://example.com',
  // Cache configuration (in-memory LRU + SWR)
  cache: {
    maxEntries: 500,
    ttl: 5 * 60 * 1000, // 5 minutes fresh
    staleWhileRevalidate: 60 * 1000, // 1 minute SWR grace window
  },
  // Aggressive noise reduction + metadata frontmatter
  transform: {
    includeFrontmatter: true,
    prettyTables: true,
  },
  // Automatically expose /llms.txt and /llms-full.txt
  llms: {
    config: {
      title: 'Example Docs',
      description: 'Lightweight developer docs mirrored in Markdown for AI agents.',
      pages: [
        {
          title: 'Home',
          url: 'https://example.com/index.md',
          description: 'Overview and quick links',
          section: 'Pages',
          content: '# Welcome to Example Docs\n\nServe clean Markdown twins automatically.',
        },
        {
          title: 'Pricing',
          url: 'https://example.com/pricing.md',
          description: 'Plan tiers and quotas',
          section: 'Docs',
          content: '# Pricing\n\nFree tier includes 10,000 requests/month.',
        },
      ],
    },
  },
  onTransform({ url, reason, matchedAgent, cacheStatus, estimatedTokens }) {
    app.log.info({ url, reason, matchedAgent, cacheStatus, estimatedTokens }, 'served markdown twin');
  },
});

app.get('/', async (_req, reply) => {
  return reply.type('text/html; charset=utf-8').send(`
    <!doctype html>
    <html lang="en">
      <head>
        <title>Example Docs</title>
        <meta name="description" content="Fast, AI-friendly documentation." />
      </head>
      <body>
        <nav><a href="/">Home</a><a href="/pricing">Pricing</a></nav>
        <main>
          <h1>Welcome to Example Docs</h1>
          <p>Try requesting this route with <code>Accept: text/markdown</code> or <code>User-Agent: GPTBot</code>.</p>
          <table>
            <thead><tr><th>Plan</th><th>Requests</th><th>Price</th></tr></thead>
            <tbody>
              <tr><td>Free</td><td>10,000/mo</td><td>$0</td></tr>
              <tr><td>Pro</td><td>1,000,000/mo</td><td>$29</td></tr>
            </tbody>
          </table>
        </main>
        <script>console.log('analytics');</script>
        <footer>© 2026 Example Inc.</footer>
      </body>
    </html>
  `);
});

await app.listen({ port: 3000 });
