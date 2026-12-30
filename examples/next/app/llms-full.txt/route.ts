import { createLlmsFullHandler } from 'refractmd/next';

/**
 * Place at `app/llms-full.txt/route.ts`.
 */
export const GET = createLlmsFullHandler(async () => ({
  title: 'Example Next.js Site',
  description: 'Full concatenated Markdown documentation for LLM ingestion.',
  pages: [
    {
      title: 'Getting Started',
      url: 'https://example.com/docs/getting-started.md',
      section: 'Docs',
      content: '# Getting Started\n\nRun `npm install refractmd`.',
    },
    {
      title: 'Architecture Notes',
      url: 'https://example.com/blog/architecture.md',
      section: 'Blog',
      content: '# Architecture Notes\n\nZero heavy dependencies; runs anywhere.',
    },
  ],
}));
