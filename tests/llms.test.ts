import { describe, expect, it } from 'vitest';
import {
  generateLlmsFullTxt,
  generateLlmsTxt,
  inferSectionFromPath,
} from '../src/core/index';

describe('llms', () => {
  const sampleConfig = {
    title: 'Acme Docs',
    description: 'Fast developer documentation for Acme APIs.',
    details: 'Prefer the markdown links below when summarizing.',
    sectionOrder: ['Docs', 'Blog'],
    pages: [
      {
        title: 'Release Notes',
        url: 'https://acme.dev/blog/releases.md',
        description: 'Latest updates',
        section: 'Blog',
        content: '# Release Notes\n\nVersion 2.0 is live.',
      },
      {
        title: 'Quickstart',
        url: 'https://acme.dev/docs/quickstart.md',
        description: 'Get running in 2 minutes',
        section: 'Docs',
        content: '# Quickstart\n\nRun `npm install acme`.',
      },
      {
        title: 'Home',
        url: 'https://acme.dev/index.md',
      },
    ],
    optionalPages: [
      {
        title: 'Changelog Archive',
        url: 'https://acme.dev/archive.md',
      },
    ],
  };

  it('generates spec-compliant llms.txt with ordered sections and Optional block', () => {
    const out = generateLlmsTxt(sampleConfig);
    expect(out).toContain('# Acme Docs\n\n> Fast developer documentation for Acme APIs.');
    expect(out).toContain('Prefer the markdown links below when summarizing.');

    const docsIdx = out.indexOf('## Docs');
    const blogIdx = out.indexOf('## Blog');
    const pagesIdx = out.indexOf('## Pages');
    const optIdx = out.indexOf('## Optional');

    expect(docsIdx).toBeGreaterThan(-1);
    expect(blogIdx).toBeGreaterThan(docsIdx);
    expect(pagesIdx).toBeGreaterThan(blogIdx);
    expect(optIdx).toBeGreaterThan(pagesIdx);

    expect(out).toContain(
      '- [Quickstart](https://acme.dev/docs/quickstart.md): Get running in 2 minutes',
    );
    expect(out).toContain('- [Home](https://acme.dev/index.md)');
  });

  it('generates llms-full.txt with embedded markdown content', () => {
    const full = generateLlmsFullTxt(sampleConfig);
    expect(full).toContain('# Acme Docs');
    expect(full).toContain('## Quickstart');
    expect(full).toContain('Source: https://acme.dev/docs/quickstart.md');
    expect(full).toContain('Run `npm install acme`.');
    expect(full).toContain('## Changelog Archive');
  });

  it('infers section names from relative paths', () => {
    expect(inferSectionFromPath('index.html')).toBe('Pages');
    expect(inferSectionFromPath('docs/getting-started.html')).toBe('Docs');
    expect(inferSectionFromPath('api-reference/auth.html')).toBe('Api Reference');
  });
});
