import { createLlmsHandler } from 'ai-mirror/next';

/**
 * Place at `app/llms.txt/route.ts`.
 */
export const GET = createLlmsHandler(async () => ({
  title: 'Example Next.js Site',
  description: 'A fast Next.js app with automatic Markdown twins for AI agents.',
  sectionOrder: ['Docs', 'Blog'],
  pages: [
    {
      title: 'Getting Started',
      url: 'https://example.com/docs/getting-started.md',
      description: 'Install and configure the SDK in 2 minutes.',
      section: 'Docs',
    },
    {
      title: 'Architecture Notes',
      url: 'https://example.com/blog/architecture.md',
      description: 'How content negotiation works at the edge.',
      section: 'Blog',
    },
  ],
}));
