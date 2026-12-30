import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AI_USER_AGENTS,
  detectAiClient,
  shouldServeMarkdown,
} from '../src/core/index';

describe('detector', () => {
  it('matches Accept: text/markdown header', () => {
    const res = detectAiClient({ accept: 'text/markdown' });
    expect(res).toEqual({ matched: true, reason: 'accept-header' });
  });

  it('matches Web Headers instance case-insensitively', () => {
    const headers = new Headers({
      Accept: 'text/html;q=0.8, text/markdown;q=0.9',
    });
    expect(detectAiClient(headers)).toEqual({
      matched: true,
      reason: 'accept-header',
    });
  });

  it('ignores text/markdown with quality q=0', () => {
    expect(shouldServeMarkdown({ accept: 'text/markdown;q=0, text/html' })).toBe(
      false,
    );
  });

  it('ignores wildcard Accept headers from browsers', () => {
    expect(
      shouldServeMarkdown({
        accept:
          'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'user-agent': 'Mozilla/5.0 Chrome/130.0.0.0 Safari/537.36',
      }),
    ).toBe(false);
  });

  it('enforces requireHigherQuality when enabled', () => {
    const headers = { accept: 'text/html;q=0.9, text/markdown;q=0.5' };
    expect(shouldServeMarkdown(headers, { requireHigherQuality: false })).toBe(
      true,
    );
    expect(shouldServeMarkdown(headers, { requireHigherQuality: true })).toBe(
      false,
    );
    expect(
      shouldServeMarkdown(
        { accept: 'text/html;q=0.5, text/markdown;q=0.9' },
        { requireHigherQuality: true },
      ),
    ).toBe(true);
  });

  it('matches major AI crawler User-Agents', () => {
    for (const agent of [
      'Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)',
      'Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)',
      'PerplexityBot/1.0',
      'Bytespider; spider-feedback@bytedance.com',
      'Mozilla/5.0 (compatible; Google-Extended)',
      'CCBot/2.0 (https://commoncrawl.org/faq/)',
      'OAI-SearchBot/1.0',
    ]) {
      const res = detectAiClient({ 'user-agent': agent });
      expect(res.matched).toBe(true);
      expect(res.reason).toBe('user-agent');
      expect(res.matchedAgent).toBeTruthy();
    }
    expect(DEFAULT_AI_USER_AGENTS.length).toBeGreaterThan(15);
  });

  it('supports customUserAgents and excludeUserAgents', () => {
    expect(
      detectAiClient(
        { 'user-agent': 'MyInternalLLM/2.0' },
        { customUserAgents: ['MyInternalLLM'] },
      ),
    ).toEqual({
      matched: true,
      reason: 'user-agent',
      matchedAgent: 'MyInternalLLM',
    });

    expect(
      shouldServeMarkdown(
        { 'user-agent': 'GPTBot/1.0' },
        { excludeUserAgents: ['GPTBot'] },
      ),
    ).toBe(false);
  });

  it('supports excludePaths and queryOverride', () => {
    expect(
      shouldServeMarkdown(
        { accept: 'text/markdown' },
        { excludePaths: ['/api/', /\.(png|jpg)$/] },
        '/api/health',
      ),
    ).toBe(false);

    expect(
      shouldServeMarkdown(
        { accept: 'text/markdown' },
        { excludePaths: ['/api/', /\.(png|jpg)$/] },
        '/assets/logo.png',
      ),
    ).toBe(false);

    expect(
      detectAiClient(
        { accept: 'text/html' },
        { queryOverride: { param: 'format', value: 'markdown' } },
        'https://example.com/docs?format=markdown',
      ),
    ).toEqual({ matched: true, reason: 'query-param' });
  });
});
