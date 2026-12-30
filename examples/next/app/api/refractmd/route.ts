import { transformResponseToMarkdown } from 'refractmd/next';

/**
 * Place at `app/api/refractmd/route.ts`.
 * Internal target for `createRefractMDMiddleware({ rewritePath: '/api/refractmd' })`.
 */
export async function GET(request: Request): Promise<Response> {
  const incomingUrl = new URL(request.url);
  const targetPath = incomingUrl.searchParams.get('path') ?? '/';
  const originUrl = new URL(targetPath, incomingUrl.origin);

  const htmlResponse = await fetch(originUrl, {
    headers: {
      accept: 'text/html',
    },
  });

  return transformResponseToMarkdown(request, htmlResponse, {
    cache: {
      maxEntries: 500,
      ttl: 5 * 60 * 1000,
      staleWhileRevalidate: 60 * 1000,
    },
    headers: {
      llmsTxtUrl: '/llms.txt',
    },
  });
}
