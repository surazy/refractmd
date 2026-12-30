import { describe, expect, it } from 'vitest';
import {
  appendVaryHeader,
  applyVaryAndLinkHeaders,
  deriveMarkdownUrl,
  injectMarkdownLink,
} from '../src/core/index';

describe('headers', () => {
  it('appends Vary: Accept idempotently and preserves existing values', () => {
    expect(appendVaryHeader(undefined)).toBe('Accept');
    expect(appendVaryHeader('Accept-Encoding')).toBe('Accept-Encoding, Accept');
    expect(appendVaryHeader('Accept-Encoding, accept')).toBe('Accept-Encoding, accept');
    expect(appendVaryHeader(['Origin', 'Cookie'])).toBe('Origin, Cookie, Accept');
    expect(appendVaryHeader('*')).toBe('*');
  });

  it('injects alternate markdown link and optional llms.txt link into HTML head', () => {
    const html = '<!doctype html><html><head><title>Hi</title></head><body><p>Hello</p></body></html>';
    const injected = injectMarkdownLink(html, '/about/index.md', {
      title: 'About "Us"',
      llmsTxtUrl: '/llms.txt',
    });

    expect(injected).toContain(
      '<link rel="alternate" type="text/markdown" href="/about/index.md" title="About &quot;Us&quot;">',
    );
    expect(injected).toContain(
      '<link rel="describedby" type="text/plain" href="/llms.txt">',
    );

    // Idempotent on second pass
    const twice = injectMarkdownLink(injected, '/about/index.md', {
      llmsTxtUrl: '/llms.txt',
    });
    expect(twice).toBe(injected);
  });

  it('derives markdown URLs cleanly for parallel and clean styles', () => {
    expect(deriveMarkdownUrl('/')).toBe('/index.md');
    expect(deriveMarkdownUrl('/docs/getting-started.html')).toBe('/docs/getting-started.md');
    expect(deriveMarkdownUrl('/about', 'parallel')).toBe('/about/index.md');
    expect(deriveMarkdownUrl('/about', 'clean')).toBe('/about.md');
    expect(deriveMarkdownUrl('https://example.com/guide/', 'parallel')).toBe(
      'https://example.com/guide/index.md',
    );
  });

  it('applies Vary and Link headers onto Web Headers instance', () => {
    const headers = new Headers({ vary: 'Accept-Encoding' });
    applyVaryAndLinkHeaders(headers, {
      markdownUrl: '/index.md',
      llmsTxtUrl: '/llms.txt',
    });

    expect(headers.get('vary')).toBe('Accept-Encoding, Accept');
    expect(headers.get('link')).toBe(
      '</index.md>; rel="alternate"; type="text/markdown", </llms.txt>; rel="describedby"; type="text/plain"',
    );
  });
});
