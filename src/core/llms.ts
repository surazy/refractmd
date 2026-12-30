import type { LlmsConfig, LlmsPageEntry } from './types';

function formatPageLine(page: LlmsPageEntry): string {
  const safeTitle = page.title.replace(/[\r\n]+/g, ' ').trim();
  const safeUrl = page.url.trim();
  const desc = page.description
    ? page.description.replace(/[\r\n]+/g, ' ').trim()
    : '';

  const hints: string[] = [];
  if (page.contentType && page.contentType !== 'webpage') {
    hints.push(page.contentType);
  }
  if (page.authRequired) {
    hints.push('auth required');
  }
  if (page.actionsCount && page.actionsCount > 0) {
    hints.push(`${page.actionsCount} ${page.actionsCount === 1 ? 'action' : 'actions'}`);
  }
  if (page.estimatedTokens && page.estimatedTokens > 0) {
    hints.push(`~${page.estimatedTokens} tokens`);
  }

  const suffix = hints.length > 0 ? ` [${hints.join(', ')}]` : '';
  return desc
    ? `- [${safeTitle}](${safeUrl}): ${desc}${suffix}`
    : `- [${safeTitle}](${safeUrl})${suffix}`;
}

/**
 * Generate a spec-compliant `/llms.txt` document following https://llmstxt.org/.
 */
export function generateLlmsTxt(config: LlmsConfig): string {
  const lines: string[] = [];

  lines.push(`# ${config.title.trim()}`);

  if (config.description?.trim()) {
    const descLines = config.description
      .trim()
      .split(/\r?\n/)
      .map((l) => `> ${l.trim()}`);
    lines.push('', ...descLines);
  }

  if (config.details?.trim()) {
    lines.push('', config.details.trim());
  }

  const defaultSection = config.defaultSection?.trim() || 'Pages';
  const grouped = new Map<string, LlmsPageEntry[]>();

  for (const page of config.pages) {
    const section = page.section?.trim() || defaultSection;
    const list = grouped.get(section);
    if (list) {
      list.push(page);
    } else {
      grouped.set(section, [page]);
    }
  }

  const orderedSections: string[] = [];
  const seen = new Set<string>();

  if (config.sectionOrder) {
    for (const sec of config.sectionOrder) {
      if (grouped.has(sec) && !seen.has(sec)) {
        seen.add(sec);
        orderedSections.push(sec);
      }
    }
  }

  const remaining = Array.from(grouped.keys())
    .filter((sec) => !seen.has(sec))
    .sort((a, b) => a.localeCompare(b));

  orderedSections.push(...remaining);

  for (const section of orderedSections) {
    const entries = grouped.get(section);
    if (!entries || entries.length === 0) continue;
    lines.push('', `## ${section}`, '');
    for (const entry of entries) {
      lines.push(formatPageLine(entry));
    }
  }

  if (config.optionalPages && config.optionalPages.length > 0) {
    lines.push('', '## Optional', '');
    for (const entry of config.optionalPages) {
      lines.push(formatPageLine(entry));
    }
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Generate a `/llms-full.txt` document containing full Markdown content for all pages.
 */
export function generateLlmsFullTxt(config: LlmsConfig): string {
  const sections: string[] = [];

  const headerLines: string[] = [`# ${config.title.trim()}`];
  if (config.description?.trim()) {
    headerLines.push(
      '',
      ...config.description
        .trim()
        .split(/\r?\n/)
        .map((l) => `> ${l.trim()}`),
    );
  }
  if (config.details?.trim()) {
    headerLines.push('', config.details.trim());
  }
  sections.push(headerLines.join('\n'));

  const allPages = [...config.pages, ...(config.optionalPages ?? [])];
  for (const page of allPages) {
    const block: string[] = [`## ${page.title.trim()}`, '', `Source: ${page.url.trim()}`];
    if (page.description?.trim()) {
      block.push(`Summary: ${page.description.trim()}`);
    }
    if (page.content?.trim()) {
      block.push('', page.content.trim());
    }
    sections.push(block.join('\n'));
  }

  return `${sections.join('\n\n---\n\n')}\n`;
}

/**
 * Infer a human-readable section name from a relative path (e.g. `docs/intro.html` -> `Docs`).
 */
export function inferSectionFromPath(relativePath: string, defaultSection = 'Pages'): string {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = normalized.split('/');
  if (parts.length <= 1) return defaultSection;

  const firstDir = parts[0]?.trim();
  if (!firstDir) return defaultSection;

  return firstDir
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}
