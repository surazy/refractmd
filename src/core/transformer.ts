import { applyTokenBudget } from './budget';
import { fastHash } from './cache';
import {
  detectPromptInjections,
  isVisuallyHiddenStyle,
  redactSecrets,
  stripInvisibleChars,
} from './safety';
import {
  countLinks,
  extractJsonLdSchemas,
  inferAuthRequired,
  inferContentType,
  parseFormAction,
  renderAgentActionBlock,
  renderJsonLdBlock,
  SelectorRegistry,
} from './agentic';
import {
  findAllElements,
  findElement,
  getTextContent,
  parseHtml,
  type HtmlElementNode,
  type HtmlNode,
} from './parser';
import type {
  AgentAction,
  AgentMetadata,
  DocumentMetadata,
  TransformOptions,
  TransformResult,
} from './types';

/**
 * Elements removed unconditionally in passive reading mode
 * (interactive form tags are preserved when `agentic`/`mapForms` is enabled).
 */
export const DEFAULT_REMOVE_TAGS: readonly string[] = [
  'script',
  'style',
  'svg',
  'math',
  'iframe',
  'nav',
  'footer',
  'noscript',
  'template',
  'canvas',
  'video',
  'audio',
  'object',
  'embed',
  'form',
  'button',
  'input',
  'select',
  'textarea',
  'dialog',
  'menu',
  'head',
  'aside',
];

const AGENTIC_INTERACTIVE_TAGS = new Set([
  'form',
  'button',
  'input',
  'select',
  'textarea',
]);

const NOISE_ROLES = new Set([
  'navigation',
  'banner',
  'contentinfo',
  'complementary',
  'search',
  'dialog',
  'alertdialog',
]);

// Carefully anchored token patterns so words like "address", "download",
// "loading", "shadow", "header-title", or "article" are never stripped.
const DEFAULT_NOISE_PATTERNS: readonly RegExp[] = [
  /^(ad|ads|advert|advertisement|advertisements|adsbygoogle|adslot|adunit)$/i,
  /^ad[-_](banner|box|container|content|frame|header|holder|label|leaderboard|placeholder|rail|sidebar|slot|space|sponsor|sticky|unit|wrap|wrapper)$/i,
  /^google[-_]ads?$/i,
  /^sponsored([-_](content|link|links|post|section))?$/i,
  /^(cookie|cookies|cookie[-_](banner|bar|consent|modal|notice|popup|wall)|gdpr([-_](banner|consent|modal|notice))?|consent[-_](banner|modal|popup))$/i,
  /^(tracking|tracker|analytics|pixel|telemetry)([-_](banner|container|pixel|script))?$/i,
  /^(newsletter|subscribe)[-_](banner|box|cta|form|modal|popup|signup|widget)$/i,
  /^(social[-_](links|share|sharing|icons|buttons|bar)|share[-_](bar|buttons|links|widget))$/i,
  /^(skip[-_](link|nav|navigation|to[-_]content)|sr[-_]only|visually[-_]hidden|screen[-_]reader[-_]text)$/i,
  /^(sidebar|side[-_]bar|side[-_]nav|mega[-_]menu|mobile[-_]menu|breadcrumb|breadcrumbs|site[-_]header|site[-_]footer|navbar|nav[-_]bar|top[-_]nav|bottom[-_]nav|popup|modal[-_]backdrop)$/i,
];

const BLOCK_TAGS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'dd',
  'details',
  'dialog',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'summary',
  'table',
  'ul',
]);

const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

interface ResolvedTransformConfig {
  baseUrl?: string;
  removeTags: Set<string>;
  aggressiveNoiseReduction: boolean;
  noisePatterns: RegExp[];
  preferMainContent: boolean;
  includeImages: boolean;
  includeFrontmatter: boolean;
  agentic: boolean;
  extractJsonLd: boolean;
  mapForms: boolean;
  injectSelectors: boolean;
  extendedFrontmatter: boolean;
  sanitizePromptInjection: boolean;
  redactSecrets: boolean;
  redactEmails: boolean;
  bulletListMarker: '-' | '*' | '+';
  codeFence: '```' | '~~~';
  prettyTables: boolean;
  prependTitleIfMissingH1: boolean;
}

interface RenderContext {
  config: ResolvedTransformConfig;
  inTableCell: boolean;
  inPre: boolean;
  listDepth: number;
  blockquoteDepth: number;
  selectors: SelectorRegistry;
  actions: AgentAction[];
  labelMap: Map<string, string>;
  redactions: number;
}

function buildConfig(options: TransformOptions = {}): ResolvedTransformConfig {
  const agentic = options.agentic ?? true;
  const extractJsonLd = options.extractJsonLd ?? agentic;
  const mapForms = options.mapForms ?? agentic;
  const injectSelectors = options.injectSelectors ?? agentic;
  const extendedFrontmatter = options.extendedFrontmatter ?? agentic;

  const baseRemove = options.replaceDefaultRemoveTags
    ? (options.removeTags ?? [])
    : [
        ...DEFAULT_REMOVE_TAGS.filter(
          (tag) => !(mapForms && AGENTIC_INTERACTIVE_TAGS.has(tag)),
        ),
        ...(options.removeTags ?? []),
      ];

  const removeTags = new Set(baseRemove.map((t) => t.toLowerCase()));
  if (options.keepTags) {
    for (const keep of options.keepTags) {
      removeTags.delete(keep.toLowerCase());
    }
  }

  return {
    baseUrl: options.baseUrl,
    removeTags,
    aggressiveNoiseReduction: options.aggressiveNoiseReduction ?? true,
    noisePatterns: [
      ...DEFAULT_NOISE_PATTERNS,
      ...(options.noiseClassPatterns ?? []),
    ],
    preferMainContent: options.preferMainContent ?? true,
    includeImages: options.includeImages ?? true,
    includeFrontmatter: options.includeFrontmatter ?? false,
    agentic,
    extractJsonLd,
    mapForms,
    injectSelectors,
    extendedFrontmatter,
    sanitizePromptInjection: options.sanitizePromptInjection ?? true,
    redactSecrets: options.redactSecrets ?? true,
    redactEmails: options.redactEmails ?? false,
    bulletListMarker: options.bulletListMarker ?? '-',
    codeFence: options.codeFence ?? '```',
    prettyTables: options.prettyTables ?? true,
    prependTitleIfMissingH1: options.prependTitleIfMissingH1 ?? false,
  };
}

function extractMetadata(root: HtmlElementNode): DocumentMetadata {
  const metadata: DocumentMetadata = {};

  const htmlEl = findElement(root, (el) => el.tag === 'html');
  if (htmlEl?.attrs.lang) {
    metadata.language = htmlEl.attrs.lang.trim();
  }

  const headEl = findElement(root, (el) => el.tag === 'head') ?? root;

  const titleEl = findElement(headEl, (el) => el.tag === 'title');
  const titleText = titleEl ? normalizeInlineWhitespace(getTextContent(titleEl)) : '';
  if (titleText) {
    metadata.title = titleText;
  }

  const metas = findAllElements(headEl, (el) => el.tag === 'meta');
  for (const meta of metas) {
    const name = (meta.attrs.name ?? '').toLowerCase();
    const property = (meta.attrs.property ?? '').toLowerCase();
    const content = meta.attrs.content?.trim();
    if (!content) continue;

    if (!metadata.description && (name === 'description' || property === 'og:description')) {
      metadata.description = content;
    }
    if (!metadata.title && property === 'og:title') {
      metadata.title = content;
    }
    if (!metadata.author && (name === 'author' || property === 'article:author')) {
      metadata.author = content;
    }
    if (
      !metadata.publishedTime &&
      (property === 'article:published_time' || name === 'pubdate')
    ) {
      metadata.publishedTime = content;
    }
    if (!metadata.ogType && property === 'og:type') {
      metadata.ogType = content;
    }
  }

  const canonicalEl = findElement(
    headEl,
    (el) => el.tag === 'link' && (el.attrs.rel ?? '').toLowerCase().split(/\s+/).includes('canonical'),
  );
  if (canonicalEl?.attrs.href) {
    metadata.canonicalUrl = canonicalEl.attrs.href.trim();
  }

  return metadata;
}

function isHiddenByStyle(style: string | undefined, sanitize: boolean): boolean {
  if (!style) return false;
  if (sanitize) {
    return isVisuallyHiddenStyle(style);
  }
  const normalized = style.toLowerCase();
  return (
    /(?:^|;)\s*display\s*:\s*none\b/.test(normalized) ||
    /(?:^|;)\s*visibility\s*:\s*hidden\b/.test(normalized)
  );
}

function isNoiseElement(el: HtmlElementNode, config: ResolvedTransformConfig): boolean {
  // Author-supplied declarative directives always win over heuristics
  if ('data-ai-ignore' in el.attrs || 'data-ai-exclude' in el.attrs) {
    return true;
  }
  if ('data-ai-keep' in el.attrs || 'data-ai-include' in el.attrs) {
    return false;
  }

  if (config.removeTags.has(el.tag)) {
    return true;
  }

  if (!config.aggressiveNoiseReduction) {
    return config.sanitizePromptInjection && isVisuallyHiddenStyle(el.attrs.style);
  }

  // Never strip root structural containers by accident
  if (el.tag === 'html' || el.tag === 'body' || el.tag === 'main' || el.tag === 'article') {
    return false;
  }

  if ('hidden' in el.attrs) return true;
  if ((el.attrs['aria-hidden'] ?? '').toLowerCase() === 'true') return true;
  if (isHiddenByStyle(el.attrs.style, config.sanitizePromptInjection)) return true;

  const role = (el.attrs.role ?? '').toLowerCase().trim();
  if (role && NOISE_ROLES.has(role)) return true;

  if (
    'data-ad' in el.attrs ||
    'data-ads' in el.attrs ||
    'data-ad-slot' in el.attrs ||
    'data-ad-client' in el.attrs ||
    'data-ad-unit' in el.attrs
  ) {
    return true;
  }

  const testId = (el.attrs['data-testid'] ?? '').toLowerCase();
  if (
    testId &&
    /(^|[-_])(ad|ads|advert|cookie|consent|gdpr|newsletter|social-share|tracking)([-_]|$)/.test(
      testId,
    )
  ) {
    return true;
  }

  // Check whitespace-separated class and id tokens against noise patterns
  const classTokens = (el.attrs.class ?? '').split(/\s+/).filter(Boolean);
  const idToken = (el.attrs.id ?? '').trim();
  const tokens = idToken ? [...classTokens, idToken] : classTokens;

  for (const token of tokens) {
    for (const pattern of config.noisePatterns) {
      if (pattern.test(token)) {
        return true;
      }
    }
  }

  // Filter out 1x1 tracking pixels and empty/data-gif images
  if (el.tag === 'img') {
    const src = (el.attrs.src ?? '').trim();
    const width = el.attrs.width?.trim();
    const height = el.attrs.height?.trim();
    if (!src) return true;
    if (
      (width === '0' || width === '1') &&
      (height === '0' || height === '1')
    ) {
      return true;
    }
    if (src.toLowerCase().startsWith('data:image/gif;base64,r0lgodlh')) {
      return true;
    }
  }

  return false;
}

function resolveUrl(rawUrl: string | undefined, baseUrl: string | undefined): string {
  if (!rawUrl) return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (trimmed.toLowerCase().startsWith('javascript:')) return '';
  if (!baseUrl) return trimmed;
  if (trimmed.startsWith('#')) return trimmed;
  try {
    return new URL(trimmed, baseUrl).toString();
  } catch {
    return trimmed;
  }
}

function normalizeInlineWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function collapseTextWhitespace(value: string): string {
  return value.replace(/[\r\n\t ]+/g, ' ');
}

function hasSubstantialText(node: HtmlElementNode, config: ResolvedTransformConfig): boolean {
  let len = 0;
  const walk = (n: HtmlNode): void => {
    if (len >= 40) return;
    if (n.type === 'text') {
      len += n.value.trim().length;
      return;
    }
    if (isNoiseElement(n, config)) return;
    for (const child of n.children) {
      walk(child);
      if (len >= 40) return;
    }
  };
  walk(node);
  return len >= 40;
}

function selectContentRoot(
  root: HtmlElementNode,
  config: ResolvedTransformConfig,
): HtmlElementNode {
  const body = findElement(root, (el) => el.tag === 'body') ?? root;
  if (!config.preferMainContent) return body;

  const mainEl = findElement(
    body,
    (el) =>
      (el.tag === 'main' || (el.attrs.role ?? '').toLowerCase() === 'main') &&
      !isNoiseElement(el, config),
  );
  if (mainEl && hasSubstantialText(mainEl, config)) {
    return mainEl;
  }

  const articles = findAllElements(
    body,
    (el) => el.tag === 'article' && !isNoiseElement(el, config),
  );
  if (articles.length === 1 && articles[0] && hasSubstantialText(articles[0], config)) {
    return articles[0];
  }

  return body;
}

function detectCodeLanguage(codeEl: HtmlElementNode | undefined, preEl: HtmlElementNode): string {
  const candidates = [
    codeEl?.attrs['data-lang'],
    codeEl?.attrs['data-language'],
    preEl.attrs['data-lang'],
    preEl.attrs['data-language'],
    codeEl?.attrs.class,
    preEl.attrs.class,
  ];

  for (const raw of candidates) {
    if (!raw) continue;
    const match = raw.match(/(?:^|\s)(?:language|lang)-([a-zA-Z0-9_+#.-]+)/i);
    if (match?.[1]) {
      return match[1].toLowerCase();
    }
    if (/^[a-zA-Z0-9_+#.-]+$/.test(raw.trim()) && raw !== codeEl?.attrs.class && raw !== preEl.attrs.class) {
      return raw.trim().toLowerCase();
    }
  }

  return '';
}

function computeFence(content: string, preferred: '```' | '~~~'): string {
  const fenceChar = preferred[0] ?? '`';
  let maxRun = 0;
  let current = 0;
  for (let i = 0; i < content.length; i++) {
    if (content[i] === fenceChar) {
      current++;
      if (current > maxRun) maxRun = current;
    } else {
      current = 0;
    }
  }
  const len = Math.max(3, maxRun + 1);
  return fenceChar.repeat(len);
}

function wrapInlineCode(text: string): string {
  if (!text) return '';
  let maxTicks = 0;
  let current = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '`') {
      current++;
      if (current > maxTicks) maxTicks = current;
    } else {
      current = 0;
    }
  }
  const delim = '`'.repeat(maxTicks + 1);
  const needsPad =
    text.startsWith('`') ||
    text.endsWith('`') ||
    (text.startsWith(' ') && text.endsWith(' ') && text.trim().length > 0);
  return needsPad ? `${delim} ${text} ${delim}` : `${delim}${text}${delim}`;
}

function wrapEmphasis(text: string, marker: string): string {
  if (!text || !text.trim()) return text;
  const leading = text.match(/^\s*/)?.[0] ?? '';
  const trailing = text.match(/\s*$/)?.[0] ?? '';
  const inner = text.slice(leading.length, text.length - trailing.length);
  if (!inner) return text;
  return `${leading}${marker}${inner}${marker}${trailing}`;
}

function getColumnAlignment(cell: HtmlElementNode): 'left' | 'center' | 'right' {
  const align = (cell.attrs.align ?? '').toLowerCase().trim();
  if (align === 'center' || align === 'right' || align === 'left') {
    return align;
  }
  const style = (cell.attrs.style ?? '').toLowerCase();
  const match = style.match(/text-align\s*:\s*(left|center|right)/);
  if (match?.[1] === 'center' || match?.[1] === 'right') {
    return match[1];
  }
  return 'left';
}

function escapeTableCell(value: string): string {
  return value
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\|/g, '\\|');
}

function renderTable(tableEl: HtmlElementNode, ctx: RenderContext): string {
  let caption = '';
  const headerRows: HtmlElementNode[] = [];
  const bodyRows: HtmlElementNode[] = [];

  const collectRows = (
    container: HtmlElementNode,
    section: 'head' | 'body',
  ): void => {
    for (const child of container.children) {
      if (child.type !== 'element') continue;
      if (isNoiseElement(child, ctx.config)) continue;

      if (child.tag === 'caption' && !caption) {
        caption = normalizeInlineWhitespace(
          renderChildren(child, { ...ctx, inTableCell: true }),
        );
      } else if (child.tag === 'thead') {
        collectRows(child, 'head');
      } else if (child.tag === 'tbody' || child.tag === 'tfoot') {
        collectRows(child, 'body');
      } else if (child.tag === 'tr') {
        if (section === 'head') {
          headerRows.push(child);
        } else {
          bodyRows.push(child);
        }
      }
    }
  };

  collectRows(tableEl, 'body');

  // If no explicit <thead> was provided, promote the first row
  if (headerRows.length === 0 && bodyRows.length > 0) {
    const first = bodyRows.shift();
    if (first) {
      headerRows.push(first);
    }
  }

  if (headerRows.length === 0) return '';

  const cellCtx: RenderContext = { ...ctx, inTableCell: true };

  const extractRow = (tr: HtmlElementNode): { cells: string[]; alignments: Array<'left' | 'center' | 'right'> } => {
    const cells: string[] = [];
    const alignments: Array<'left' | 'center' | 'right'> = [];
    for (const child of tr.children) {
      if (child.type !== 'element') continue;
      if (child.tag !== 'th' && child.tag !== 'td') continue;
      if (isNoiseElement(child, ctx.config)) continue;

      const raw = renderChildren(child, cellCtx);
      const cellText = escapeTableCell(raw);
      const align = getColumnAlignment(child);
      const colspan = Math.max(
        1,
        Math.min(20, Number.parseInt(child.attrs.colspan ?? '1', 10) || 1),
      );
      cells.push(cellText);
      alignments.push(align);
      for (let c = 1; c < colspan; c++) {
        cells.push('');
        alignments.push(align);
      }
    }
    return { cells, alignments };
  };

  const parsedHeader = extractRow(headerRows[0]!);
  const parsedBody: string[][] = [];

  for (let r = 1; r < headerRows.length; r++) {
    parsedBody.push(extractRow(headerRows[r]!).cells);
  }
  for (const tr of bodyRows) {
    const row = extractRow(tr).cells;
    if (row.some((c) => c.length > 0)) {
      parsedBody.push(row);
    }
  }

  const colCount = Math.max(
    parsedHeader.cells.length,
    ...parsedBody.map((r) => r.length),
  );
  if (colCount === 0) return '';

  const padRow = (row: string[]): string[] => {
    const out = row.slice(0, colCount);
    while (out.length < colCount) out.push('');
    return out;
  };

  const headerCells = padRow(parsedHeader.cells);
  const bodyMatrix = parsedBody.map(padRow);
  const alignments: Array<'left' | 'center' | 'right'> = [];
  for (let c = 0; c < colCount; c++) {
    alignments.push(parsedHeader.alignments[c] ?? 'left');
  }

  const widths: number[] = Array.from({ length: colCount }, (_, c) => {
    if (!ctx.config.prettyTables) return 3;
    let w = Math.max(3, headerCells[c]?.length ?? 0);
    for (const row of bodyMatrix) {
      w = Math.max(w, row[c]?.length ?? 0);
    }
    return w;
  });

  const formatRow = (row: string[]): string => {
    const formatted = row.map((cell, idx) => {
      if (!ctx.config.prettyTables) return cell;
      return cell.padEnd(widths[idx] ?? 3, ' ');
    });
    return `| ${formatted.join(' | ')} |`;
  };

  const formatSeparator = (): string => {
    const sep = alignments.map((align, idx) => {
      const w = widths[idx] ?? 3;
      if (align === 'center') return `:${'-'.repeat(Math.max(1, w - 2))}:`;
      if (align === 'right') return `${'-'.repeat(Math.max(2, w - 1))}:`;
      return '-'.repeat(w);
    });
    return `| ${sep.join(' | ')} |`;
  };

  const lines: string[] = [];
  if (caption) {
    lines.push(`**${caption}**`, '');
  }
  lines.push(formatRow(headerCells));
  lines.push(formatSeparator());
  for (const row of bodyMatrix) {
    lines.push(formatRow(row));
  }

  return `\n\n${lines.join('\n')}\n\n`;
}

function renderList(
  listEl: HtmlElementNode,
  ordered: boolean,
  ctx: RenderContext,
): string {
  const startRaw = Number.parseInt(listEl.attrs.start ?? '1', 10);
  let index = Number.isFinite(startRaw) ? startRaw : 1;
  const items: string[] = [];

  for (const child of listEl.children) {
    if (child.type !== 'element' || child.tag !== 'li') continue;
    if (isNoiseElement(child, ctx.config)) continue;

    // Detect task-list checkbox (<input type="checkbox">) inside <li>
    let checkboxPrefix = '';
    const liChildren: HtmlNode[] = [];
    let checkedForCheckbox = false;
    for (const liChild of child.children) {
      if (
        !checkedForCheckbox &&
        liChild.type === 'element' &&
        liChild.tag === 'input' &&
        (liChild.attrs.type ?? '').toLowerCase() === 'checkbox'
      ) {
        checkedForCheckbox = true;
        checkboxPrefix = 'checked' in liChild.attrs ? '[x] ' : '[ ] ';
        continue;
      }
      liChildren.push(liChild);
    }

    const liClone: HtmlElementNode = {
      type: 'element',
      tag: 'li',
      attrs: child.attrs,
      children: liChildren,
    };

    const rawItem = renderChildren(liClone, {
      ...ctx,
      listDepth: ctx.listDepth + 1,
    });

    const trimmed = cleanupBlocks(rawItem);
    if (!trimmed && !checkboxPrefix) continue;

    const marker = ordered ? `${index++}.` : ctx.config.bulletListMarker;
    const indent = ' '.repeat(marker.length + 1);
    const lines = trimmed.split('\n');
    const firstLine = `${marker} ${checkboxPrefix}${lines[0] ?? ''}`.trimEnd();
    const restLines = lines.slice(1).map((line) => (line ? `${indent}${line}` : ''));

    items.push([firstLine, ...restLines].join('\n'));
  }

  if (items.length === 0) return '';

  const block = items.join('\n');
  if (ctx.listDepth === 0) {
    return `\n\n${block}\n\n`;
  }
  return `\n${block}\n`;
}

function renderNode(node: HtmlNode, ctx: RenderContext): string {
  if (node.type === 'text') {
    if (ctx.inPre) return node.value;
    return collapseTextWhitespace(node.value);
  }

  if (isNoiseElement(node, ctx.config)) {
    return '';
  }

  if ('data-ai-redact' in node.attrs || 'data-ai-sensitive' in node.attrs) {
    ctx.redactions++;
    return '[REDACTED]';
  }

  const aiSummary = node.attrs['data-ai-summary']?.trim();
  if (aiSummary) {
    const inner = renderChildren(node, ctx);
    return `\n\n> **Summary:** ${aiSummary}\n\n${inner}`;
  }

  const tag = node.tag;

  // Headings h1-h6
  if (HEADING_TAGS.has(tag)) {
    const level = Number.parseInt(tag[1] ?? '1', 10);
    const inner = normalizeInlineWhitespace(
      renderChildren(node, { ...ctx, inTableCell: true }),
    );
    if (!inner) return '';
    return `\n\n${'#'.repeat(level)} ${inner}\n\n`;
  }

  // Horizontal rule
  if (tag === 'hr') {
    return ctx.inTableCell ? ' ' : '\n\n---\n\n';
  }

  // Line break
  if (tag === 'br') {
    return ctx.inTableCell ? ' ' : '  \n';
  }

  // Preformatted / fenced code blocks
  if (tag === 'pre') {
    const codeChild = node.children.find(
      (c): c is HtmlElementNode => c.type === 'element' && c.tag === 'code',
    );
    const lang = detectCodeLanguage(codeChild, node);
    const rawCode = getTextContent(codeChild ?? node)
      .replace(/\r\n|\r/g, '\n')
      .replace(/^\n/, '')
      .replace(/\n$/, '');

    if (ctx.inTableCell) {
      return wrapInlineCode(rawCode.replace(/\n/g, ' ').trim());
    }

    const fence = computeFence(rawCode, ctx.config.codeFence);
    return `\n\n${fence}${lang}\n${rawCode}\n${fence}\n\n`;
  }

  // Inline code
  if (tag === 'code' || tag === 'kbd' || tag === 'samp' || tag === 'var') {
    if (ctx.inPre) {
      return renderChildren(node, ctx);
    }
    const text = getTextContent(node).replace(/\s+/g, ' ');
    if (!text) return '';
    return wrapInlineCode(text);
  }

  // Inline formatting
  if (tag === 'strong' || tag === 'b') {
    return wrapEmphasis(renderChildren(node, ctx), '**');
  }
  if (tag === 'em' || tag === 'i') {
    return wrapEmphasis(renderChildren(node, ctx), '*');
  }
  if (tag === 'del' || tag === 's' || tag === 'strike') {
    return wrapEmphasis(renderChildren(node, ctx), '~~');
  }

  // Links
  if (tag === 'a') {
    const href = resolveUrl(node.attrs.href, ctx.config.baseUrl);
    const text = normalizeInlineWhitespace(
      renderChildren(node, { ...ctx, inTableCell: true }),
    );
    if (!href) return text;
    if (!text) return '';
    const selector = ctx.config.injectSelectors
      ? ` ${ctx.selectors.annotate(node, 'link')}`
      : '';
    if (text === href) return `<${href}>${selector}`;
    const escapedText = text.replace(/\[/g, '\\[').replace(/\]/g, '\\]');
    return `[${escapedText}](${href})${selector}`;
  }

  // Forms -> Machine-parsable Action Blocks
  if (tag === 'form' && ctx.config.mapForms) {
    const action = parseFormAction(node, {
      baseUrl: ctx.config.baseUrl,
      labelMap: ctx.labelMap,
      selectors: ctx.selectors,
      injectSelectors: ctx.config.injectSelectors,
    });
    ctx.actions.push(action);
    const block = renderAgentActionBlock(action);
    return ctx.inTableCell ? `${block.replace(/\n+/g, ' ')} ` : `\n\n${block}\n\n`;
  }

  // Standalone buttons outside forms
  if (tag === 'button' && ctx.config.mapForms) {
    const label =
      normalizeInlineWhitespace(renderChildren(node, { ...ctx, inTableCell: true })) ||
      node.attrs['aria-label']?.trim() ||
      node.attrs.value?.trim() ||
      '';
    if (!label) return '';
    const selector = ctx.config.injectSelectors
      ? ` ${ctx.selectors.annotate(node, 'btn')}`
      : '';
    return `[Button: ${label}]${selector}`;
  }

  // Standalone interactive controls outside forms
  if (tag === 'input' && ctx.config.mapForms) {
    const inputType = (node.attrs.type ?? 'text').toLowerCase().trim() || 'text';
    if (inputType === 'hidden') return '';
    const name = (node.attrs.name ?? node.attrs.id ?? inputType).trim();
    const required =
      'required' in node.attrs ||
      (node.attrs['aria-required'] ?? '').toLowerCase() === 'true'
        ? 'required'
        : 'optional';
    const placeholder = node.attrs.placeholder?.trim();
    const extra = placeholder ? ` | Placeholder: ${JSON.stringify(placeholder)}` : '';
    const selector = ctx.config.injectSelectors
      ? ` ${ctx.selectors.annotate(node, inputType === 'submit' || inputType === 'button' ? 'btn' : 'input')}`
      : '';
    if (inputType === 'submit' || inputType === 'button') {
      const btnLabel = node.attrs.value?.trim() || node.attrs['aria-label']?.trim() || name;
      return `[Button: ${btnLabel}]${selector}`;
    }
    return `[Input: ${name} (${inputType}, ${required})${extra}]${selector}`;
  }

  if (tag === 'select' && ctx.config.mapForms) {
    const name = (node.attrs.name ?? node.attrs.id ?? 'select').trim();
    const options = findAllElements(node, (opt) => opt.tag === 'option')
      .map((opt) => (opt.attrs.value !== undefined ? opt.attrs.value.trim() : normalizeInlineWhitespace(getTextContent(opt))))
      .filter(Boolean);
    const optsPart = options.length > 0 ? ` | Options: ${JSON.stringify(options)}` : '';
    const selector = ctx.config.injectSelectors
      ? ` ${ctx.selectors.annotate(node, 'select')}`
      : '';
    return `[Select: ${name}${optsPart}]${selector}`;
  }

  if (tag === 'textarea' && ctx.config.mapForms) {
    const name = (node.attrs.name ?? node.attrs.id ?? 'textarea').trim();
    const required =
      'required' in node.attrs ||
      (node.attrs['aria-required'] ?? '').toLowerCase() === 'true'
        ? 'required'
        : 'optional';
    const placeholder = node.attrs.placeholder?.trim();
    const extra = placeholder ? ` | Placeholder: ${JSON.stringify(placeholder)}` : '';
    const selector = ctx.config.injectSelectors
      ? ` ${ctx.selectors.annotate(node, 'textarea')}`
      : '';
    return `[Textarea: ${name} (${required})${extra}]${selector}`;
  }

  // Images
  if (tag === 'img') {
    if (!ctx.config.includeImages) return '';
    const src = resolveUrl(node.attrs.src, ctx.config.baseUrl);
    if (!src) return '';
    const alt = normalizeInlineWhitespace(node.attrs.alt ?? '')
      .replace(/\[/g, '\\[')
      .replace(/\]/g, '\\]');
    return `![${alt}](${src})`;
  }

  // Blockquotes
  if (tag === 'blockquote') {
    const inner = cleanupBlocks(
      renderChildren(node, { ...ctx, blockquoteDepth: ctx.blockquoteDepth + 1 }),
    );
    if (!inner) return '';
    const quoted = inner
      .split('\n')
      .map((line) => (line.length > 0 ? `> ${line}` : '>'))
      .join('\n');
    return `\n\n${quoted}\n\n`;
  }

  // Lists
  if (tag === 'ul') {
    return renderList(node, false, ctx);
  }
  if (tag === 'ol') {
    return renderList(node, true, ctx);
  }

  // Tables
  if (tag === 'table') {
    return renderTable(node, ctx);
  }

  // Definition lists
  if (tag === 'dt') {
    const text = normalizeInlineWhitespace(renderChildren(node, ctx));
    return text ? `\n\n**${text}**\n` : '';
  }
  if (tag === 'dd') {
    const text = cleanupBlocks(renderChildren(node, ctx));
    return text ? `: ${text}\n\n` : '';
  }

  // Paragraphs & generic blocks
  if (tag === 'p') {
    const content = renderChildren(node, ctx).trim();
    if (!content) return '';
    return ctx.inTableCell ? `${content} ` : `\n\n${content}\n\n`;
  }

  if (tag === 'figure') {
    const content = cleanupBlocks(renderChildren(node, ctx));
    return content ? `\n\n${content}\n\n` : '';
  }

  if (tag === 'figcaption') {
    const caption = normalizeInlineWhitespace(renderChildren(node, ctx));
    return caption ? `\n*${caption}*\n` : '';
  }

  const content = renderChildren(node, ctx);
  if (BLOCK_TAGS.has(tag)) {
    const trimmed = content.trim();
    if (!trimmed) return '';
    return ctx.inTableCell ? `${trimmed} ` : `\n\n${trimmed}\n\n`;
  }

  return content;
}

function renderChildren(node: HtmlElementNode, ctx: RenderContext): string {
  let out = '';
  for (const child of node.children) {
    out += renderNode(child, ctx);
  }
  return out;
}

function cleanupBlocks(markdown: string): string {
  const lines = markdown
    .replace(/\r\n|\r/g, '\n')
    .split('\n')
    .map((line) => {
      // Preserve intentional Markdown hard break (two trailing spaces)
      if (line.endsWith('  ') && line.trim().length > 0) {
        return `${line.trimEnd()}  `;
      }
      return line.trimEnd();
    });

  // Trim leading spaces introduced by HTML indentation outside code blocks / lists
  let inFence = false;
  let fenceMarker = '';
  const cleaned: string[] = [];

  for (const line of lines) {
    const fenceMatch = line.match(/^(`{3,}|~{3,})/);
    if (fenceMatch?.[1]) {
      if (!inFence) {
        inFence = true;
        fenceMarker = fenceMatch[1][0]!;
      } else if (fenceMatch[1][0] === fenceMarker) {
        inFence = false;
        fenceMarker = '';
      }
      cleaned.push(line);
      continue;
    }

    if (inFence) {
      cleaned.push(line);
      continue;
    }

    cleaned.push(line.replace(/^\s{1,}(?!([-*+]|\d+\.)\s)/, (m, _p1, offset) => {
      // Keep indentation for nested list items & blockquote continuations
      if (offset === 0 && /^\s{2,}([-*+]|\d+\.)\s/.test(line)) {
        return m;
      }
      return '';
    }));
  }

  return cleaned
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatYamlValue(value: string): string {
  const sanitized = value.replace(/\r?\n/g, ' ').trim();
  if (/[:#{}[\],&*!|>'"%@`]/.test(sanitized) || sanitized.startsWith('-')) {
    return `"${sanitized.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return sanitized;
}

function buildFrontmatter(
  metadata: DocumentMetadata,
  agentMetadata?: AgentMetadata,
): string {
  const entries: string[] = [];
  if (metadata.title) entries.push(`title: ${formatYamlValue(metadata.title)}`);
  if (metadata.description) {
    entries.push(`description: ${formatYamlValue(metadata.description)}`);
  }
  if (metadata.canonicalUrl) {
    entries.push(`url: ${formatYamlValue(metadata.canonicalUrl)}`);
  }
  if (metadata.author) {
    entries.push(`author: ${formatYamlValue(metadata.author)}`);
  }
  if (metadata.publishedTime) {
    entries.push(`published: ${formatYamlValue(metadata.publishedTime)}`);
  }
  if (metadata.language) {
    entries.push(`lang: ${formatYamlValue(metadata.language)}`);
  }

  if (agentMetadata) {
    entries.push(`content_type: ${formatYamlValue(agentMetadata.contentType)}`);
    entries.push(`auth_required: ${agentMetadata.authRequired}`);
    if (agentMetadata.actions.length > 0) {
      entries.push('actions:');
      for (const action of agentMetadata.actions) {
        entries.push(`  - ${formatYamlValue(action)}`);
      }
    } else {
      entries.push('actions: []');
    }
    entries.push('links_count:');
    entries.push(`  internal: ${agentMetadata.linksCount.internal}`);
    entries.push(`  external: ${agentMetadata.linksCount.external}`);
  }

  if (entries.length === 0) return '';
  return `---\n${entries.join('\n')}\n---\n\n`;
}

function buildDocumentLabelMap(root: HtmlElementNode): Map<string, string> {
  const map = new Map<string, string>();
  const labels = findAllElements(root, (el) => el.tag === 'label');
  for (const label of labels) {
    const forId = label.attrs.for?.trim();
    if (!forId) continue;
    const text = normalizeInlineWhitespace(getTextContent(label));
    if (text) {
      map.set(forId, text);
    }
  }
  return map;
}

/**
 * Estimate token count for a Markdown document using a lightweight ~4 chars/token heuristic.
 */
export function estimateTokens(markdown: string): number {
  const trimmed = markdown.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

const DEFAULT_MAX_HTML_BYTES = 5 * 1024 * 1024; // 5 MiB

/**
 * Error thrown when an HTML document exceeds `TransformOptions.maxHtmlBytes`.
 */
export class HtmlSizeLimitError extends RangeError {
  readonly actualBytes: number;
  readonly maxBytes: number;

  constructor(actualBytes: number, maxBytes: number) {
    super(`HTML payload size (${actualBytes} bytes) exceeds maxHtmlBytes limit (${maxBytes} bytes).`);
    this.name = 'HtmlSizeLimitError';
    this.actualBytes = actualBytes;
    this.maxBytes = maxBytes;
  }
}

/**
 * Transform an HTML document string into clean Markdown (with optional Agentic
 * Markdown capabilities: form actions, JSON-LD blocks, selector annotations,
 * and extended agent frontmatter) along with extracted metadata.
 */
export function transformHtml(
  html: string,
  options: TransformOptions = {},
): TransformResult {
  const maxHtmlBytes = options.maxHtmlBytes ?? DEFAULT_MAX_HTML_BYTES;
  if (maxHtmlBytes > 0) {
    // Fast lower-bound UTF-16 check before exact UTF-8 byte measurement
    if (html.length > maxHtmlBytes) {
      throw new HtmlSizeLimitError(html.length, maxHtmlBytes);
    }
    if (html.length * 3 > maxHtmlBytes) {
      const byteLength = new TextEncoder().encode(html).byteLength;
      if (byteLength > maxHtmlBytes) {
        throw new HtmlSizeLimitError(byteLength, maxHtmlBytes);
      }
    }
  }

  const config = buildConfig(options);
  const root = parseHtml(html, { maxDepth: options.maxDepth });
  const metadata = extractMetadata(root);
  const jsonLd = config.extractJsonLd ? extractJsonLdSchemas(root) : [];
  const contentRoot = selectContentRoot(root, config);

  const ctx: RenderContext = {
    config,
    inTableCell: false,
    inPre: false,
    listDepth: 0,
    blockquoteDepth: 0,
    selectors: new SelectorRegistry(),
    actions: [],
    labelMap: config.mapForms ? buildDocumentLabelMap(root) : new Map(),
    redactions: 0,
  };

  let markdown = cleanupBlocks(renderNode(contentRoot, ctx));

  if (config.sanitizePromptInjection) {
    markdown = stripInvisibleChars(markdown).text;
  }

  let totalRedactions = ctx.redactions;
  if (config.redactSecrets) {
    const redacted = redactSecrets(markdown, { redactEmails: config.redactEmails });
    markdown = redacted.text;
    totalRedactions += redacted.redactions;
  }

  const securityWarnings = config.sanitizePromptInjection
    ? detectPromptInjections(markdown)
    : [];

  if (
    config.prependTitleIfMissingH1 &&
    metadata.title &&
    !/^#\s+/m.test(markdown)
  ) {
    markdown = markdown ? `# ${metadata.title}\n\n${markdown}` : `# ${metadata.title}`;
  }

  // Inject sanitized JSON-LD block right below frontmatter
  if (config.extractJsonLd && jsonLd.length > 0) {
    const jsonLdBlock = renderJsonLdBlock(jsonLd);
    markdown = markdown ? `${jsonLdBlock}\n\n${markdown}` : jsonLdBlock;
  }

  const agentMetadata: AgentMetadata | undefined =
    config.extendedFrontmatter || config.agentic
      ? {
          authRequired: inferAuthRequired(root, ctx.actions),
          actions: ctx.actions.map((a) => `${a.method} ${a.endpoint}`),
          linksCount: countLinks(root, config.baseUrl ?? metadata.canonicalUrl),
          contentType: inferContentType(metadata, jsonLd, contentRoot, ctx.actions),
          ...(securityWarnings.length > 0 ? { securityWarnings } : {}),
          ...(totalRedactions > 0 ? { redactions: totalRedactions } : {}),
        }
      : undefined;

  if (config.includeFrontmatter) {
    const frontmatter = buildFrontmatter(
      metadata,
      config.extendedFrontmatter ? agentMetadata : undefined,
    );
    if (frontmatter) {
      markdown = `${frontmatter}${markdown}`;
    }
  }

  let finalMarkdown = markdown ? `${markdown}\n` : '';
  let truncated = false;

  if (options.maxTokens !== undefined && options.maxTokens > 0) {
    const budget = applyTokenBudget(finalMarkdown, {
      maxTokens: options.maxTokens,
      sourceUrl: metadata.canonicalUrl ?? config.baseUrl,
    });
    finalMarkdown = budget.markdown;
    truncated = budget.truncated;
  }

  const semanticHash = fastHash(finalMarkdown.trim());

  const result: TransformResult = {
    markdown: finalMarkdown,
    metadata,
    estimatedTokens: estimateTokens(finalMarkdown),
    semanticHash,
  };

  if (truncated) {
    result.truncated = true;
  }
  if (config.extractJsonLd) {
    result.jsonLd = jsonLd;
  }
  if (config.mapForms) {
    result.actions = ctx.actions;
  }
  if (agentMetadata) {
    result.agentMetadata = agentMetadata;
  }

  return result;
}

/**
 * Convert an HTML string directly to a clean Markdown string.
 */
export function htmlToMarkdown(
  html: string,
  options: TransformOptions = {},
): string {
  return transformHtml(html, options).markdown;
}
