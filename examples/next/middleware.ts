import { createAIMirrorMiddleware } from 'ai-mirror/next';

/**
 * Next.js Middleware (Edge-runtime compatible).
 *
 * - Appends `Vary: Accept` and RFC 8288 `Link` discovery headers to every matched route.
 * - Rewrites requests with `Accept: text/markdown` or known AI User-Agents
 *   to `/api/ai-mirror?path=<original-path>` so a Route Handler can fetch and
 *   return the cached Markdown twin.
 */
export const middleware = createAIMirrorMiddleware({
  rewritePath: '/api/ai-mirror',
  detector: {
    excludePaths: ['/api/', '/_next/', '/favicon.ico', '/llms.txt', '/llms-full.txt'],
  },
  headers: {
    llmsTxtUrl: '/llms.txt',
  },
});

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
