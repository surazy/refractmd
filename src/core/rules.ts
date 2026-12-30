import type { TransformOptions } from './types';

export interface RouteRule {
  /**
   * URL pathname pattern: exact path, prefix glob (`'/docs/*'`, `'/blog/**'`),
   * or `RegExp`.
   */
  match: string | RegExp;
  /** Disable AI mirroring completely on matched routes. */
  disabled?: boolean;
  /** Per-route transform overrides (e.g. `agentic: false`, `maxTokens: 1500`). */
  transform?: Partial<TransformOptions>;
  /** Optional per-route cache TTL override in milliseconds. */
  cacheTtl?: number;
}

function extractPathname(urlOrPath: string): string {
  try {
    if (urlOrPath.startsWith('http://') || urlOrPath.startsWith('https://')) {
      return new URL(urlOrPath).pathname;
    }
    return new URL(urlOrPath, 'http://localhost').pathname;
  } catch {
    return urlOrPath.split('?')[0] ?? urlOrPath;
  }
}

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '::DOUBLE_STAR::')
    .replace(/\*/g, '[^/]*')
    .replace(/::DOUBLE_STAR::/g, '.*');
  return new RegExp(`^${escaped}$`);
}

/**
 * Find the first matching {@link RouteRule} for a URL or pathname.
 */
export function matchRouteRule(
  urlOrPath: string,
  rules: RouteRule[] | undefined,
): RouteRule | undefined {
  if (!rules || rules.length === 0) return undefined;
  const pathname = extractPathname(urlOrPath);

  for (const rule of rules) {
    if (rule.match instanceof RegExp) {
      if (rule.match.test(pathname)) return rule;
    } else if (rule.match.includes('*')) {
      if (globToRegExp(rule.match).test(pathname)) return rule;
    } else if (pathname === rule.match) {
      return rule;
    }
  }

  return undefined;
}
