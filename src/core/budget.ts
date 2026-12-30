import { estimateTokens } from './transformer';

export interface TokenBudgetOptions {
  /** Maximum approximate token count allowed for the final Markdown output. */
  maxTokens: number;
  /** Optional canonical URL included in the truncation notice. */
  sourceUrl?: string;
}

export interface TokenBudgetResult {
  markdown: string;
  truncated: boolean;
  originalTokens: number;
  finalTokens: number;
}

interface ParsedSections {
  frontmatter: string;
  jsonLd: string;
  body: string;
}

function splitDocumentSections(markdown: string): ParsedSections {
  let rest = markdown;
  let frontmatter = '';
  let jsonLd = '';

  if (rest.startsWith('---\n')) {
    const endIdx = rest.indexOf('\n---\n', 4);
    if (endIdx !== -1) {
      frontmatter = rest.slice(0, endIdx + 5).trimEnd();
      rest = rest.slice(endIdx + 5).replace(/^\n+/, '');
    }
  }

  if (rest.startsWith('```json:ld\n')) {
    const endIdx = rest.indexOf('\n```', 11);
    if (endIdx !== -1) {
      jsonLd = rest.slice(0, endIdx + 4).trimEnd();
      rest = rest.slice(endIdx + 4).replace(/^\n+/, '');
    }
  }

  return { frontmatter, jsonLd, body: rest.trim() };
}

function splitIntoPriorityBlocks(body: string): {
  blocks: string[];
  actionBlocks: string[];
} {
  if (!body) return { blocks: [], actionBlocks: [] };

  const blocks: string[] = [];
  const actionBlocks: string[] = [];
  const lines = body.split('\n');

  let current: string[] = [];
  let inFence = false;
  let fenceChar = '';

  const flush = (): void => {
    const text = current.join('\n').trim();
    current = [];
    if (!text) return;
    if (/^### Action:\s+/m.test(text)) {
      actionBlocks.push(text);
    } else {
      blocks.push(text);
    }
  };

  for (const line of lines) {
    const fenceMatch = line.match(/^(`{3,}|~{3,})/);
    if (fenceMatch?.[1]) {
      if (!inFence) {
        inFence = true;
        fenceChar = fenceMatch[1][0]!;
      } else if (fenceMatch[1][0] === fenceChar) {
        inFence = false;
        fenceChar = '';
      }
      current.push(line);
      continue;
    }

    if (!inFence && line.trim() === '') {
      flush();
      continue;
    }

    current.push(line);
  }
  flush();

  return { blocks, actionBlocks };
}

/**
 * Truncate Markdown to fit within an approximate token budget while prioritizing
 * YAML frontmatter, JSON-LD structured data, headings, and Action Blocks.
 */
export function applyTokenBudget(
  markdown: string,
  options: TokenBudgetOptions,
): TokenBudgetResult {
  const maxTokens = Math.max(1, Math.floor(options.maxTokens));
  const originalTokens = estimateTokens(markdown);

  if (originalTokens <= maxTokens) {
    return {
      markdown,
      truncated: false,
      originalTokens,
      finalTokens: originalTokens,
    };
  }

  const notice = options.sourceUrl
    ? `... [truncated to ~${maxTokens} tokens; full content at ${options.sourceUrl}]`
    : `... [truncated to ~${maxTokens} tokens]`;

  const { frontmatter, jsonLd, body } = splitDocumentSections(markdown);
  const { blocks, actionBlocks } = splitIntoPriorityBlocks(body);

  const reservedParts: string[] = [];
  if (frontmatter) reservedParts.push(frontmatter);
  if (jsonLd) reservedParts.push(jsonLd);

  let usedTokens =
    estimateTokens(reservedParts.join('\n\n')) + estimateTokens(notice) + 2;

  // Always reserve room for headings & action blocks if they fit
  const keptActions: string[] = [];
  for (const action of actionBlocks) {
    const cost = estimateTokens(action) + 1;
    if (usedTokens + cost <= maxTokens) {
      keptActions.push(action);
      usedTokens += cost;
    }
  }

  const keptBody: string[] = [];
  for (const block of blocks) {
    const isHeading = /^#{1,3}\s+/.test(block);
    const cost = estimateTokens(block) + 1;

    if (usedTokens + cost <= maxTokens) {
      keptBody.push(block);
      usedTokens += cost;
      continue;
    }

    if (isHeading && keptBody.length === 0 && usedTokens < maxTokens) {
      keptBody.push(block);
      usedTokens += cost;
      continue;
    }

    // If nothing from body fit yet, hard-slice first block cleanly by chars
    if (keptBody.length === 0 && keptActions.length === 0 && usedTokens < maxTokens) {
      const remainingChars = Math.max(20, (maxTokens - usedTokens) * 4);
      keptBody.push(block.slice(0, remainingChars).trimEnd());
    }
    break;
  }

  const outputParts = [...reservedParts, ...keptBody, ...keptActions, notice];
  const output = `${outputParts.filter(Boolean).join('\n\n')}\n`;

  return {
    markdown: output,
    truncated: true,
    originalTokens,
    finalTokens: estimateTokens(output),
  };
}
