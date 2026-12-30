import { fastHash } from './cache';
import { estimateTokens } from './transformer';

export interface MarkdownChunk {
  /** Deterministic content hash ID for vector DB upserts. */
  id: string;
  /** Zero-based chunk index within the document. */
  index: number;
  /** Heading breadcrumb hierarchy (e.g. `['Pricing', 'Enterprise']`). */
  headings: string[];
  /** Joined heading breadcrumb path (e.g. `'Pricing > Enterprise'`). */
  headingPath: string;
  /** Chunk text (optionally prefixed with heading path context). */
  content: string;
  /** Approximate token count for this chunk. */
  estimatedTokens: number;
  /** Document-level frontmatter key-value metadata inherited by every chunk. */
  metadata: Record<string, string>;
}

export interface ChunkMarkdownOptions {
  /** Target maximum approximate tokens per chunk. @default 500 */
  maxChunkTokens?: number;
  /** Approximate trailing token overlap carried between adjacent chunks in the same section. @default 50 */
  overlapTokens?: number;
  /** Highest heading level that starts a new section (1-6). @default 3 */
  splitLevel?: 1 | 2 | 3 | 4 | 5 | 6;
  /** Prepend a concise breadcrumb header to each chunk's `content` for better embeddings. @default true */
  includeHeadingContext?: boolean;
  /** Optional source URL mixed into chunk IDs. */
  sourceUrl?: string;
}

function parseSimpleFrontmatter(markdown: string): {
  metadata: Record<string, string>;
  body: string;
} {
  if (!markdown.startsWith('---\n')) {
    return { metadata: {}, body: markdown };
  }
  const endIdx = markdown.indexOf('\n---\n', 4);
  if (endIdx === -1) {
    return { metadata: {}, body: markdown };
  }

  const raw = markdown.slice(4, endIdx);
  const metadata: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const match = line.match(/^([a-zA-Z0-9_-]+):\s*(.+)$/);
    if (!match?.[1] || !match[2]) continue;
    metadata[match[1]] = match[2].trim().replace(/^"(.*)"$/, '$1');
  }

  return {
    metadata,
    body: markdown.slice(endIdx + 5).replace(/^\n+/, ''),
  };
}

interface RawSection {
  headings: string[];
  blocks: string[];
}

function splitSections(body: string, splitLevel: number): RawSection[] {
  const lines = body.split('\n');
  const sections: RawSection[] = [];
  const headingStack: Array<{ level: number; text: string }> = [];

  let currentBlocks: string[] = [];
  let currentParagraph: string[] = [];
  let inFence = false;
  let fenceChar = '';

  const flushParagraph = (): void => {
    const text = currentParagraph.join('\n').trim();
    currentParagraph = [];
    if (text) currentBlocks.push(text);
  };

  const flushSection = (): void => {
    flushParagraph();
    if (currentBlocks.length > 0) {
      sections.push({
        headings: headingStack.map((h) => h.text),
        blocks: currentBlocks,
      });
      currentBlocks = [];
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
      currentParagraph.push(line);
      continue;
    }

    if (!inFence) {
      const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
      if (headingMatch?.[1] && headingMatch[2]) {
        const level = headingMatch[1].length;
        const text = headingMatch[2].trim();
        if (level <= splitLevel) {
          flushSection();
          while (
            headingStack.length > 0 &&
            (headingStack[headingStack.length - 1]?.level ?? 0) >= level
          ) {
            headingStack.pop();
          }
          headingStack.push({ level, text });
          currentParagraph.push(line);
          continue;
        }
      }

      if (line.trim() === '') {
        flushParagraph();
        continue;
      }
    }

    currentParagraph.push(line);
  }

  flushSection();
  return sections;
}

/**
 * Split a Markdown document along heading boundaries into token-bounded chunks
 * with inherited heading breadcrumbs and frontmatter metadata for RAG ingestion.
 */
export function chunkMarkdown(
  markdown: string,
  options: ChunkMarkdownOptions = {},
): MarkdownChunk[] {
  const maxChunkTokens = Math.max(20, options.maxChunkTokens ?? 500);
  const overlapTokens = Math.max(
    0,
    Math.min(Math.floor(maxChunkTokens / 2), options.overlapTokens ?? 50),
  );
  const splitLevel = options.splitLevel ?? 3;
  const includeHeadingContext = options.includeHeadingContext ?? true;

  const { metadata, body } = parseSimpleFrontmatter(markdown);
  const sections = splitSections(body, splitLevel);
  const chunks: MarkdownChunk[] = [];

  for (const section of sections) {
    const headingPath = section.headings.join(' > ');
    const prefix =
      includeHeadingContext && headingPath && !section.blocks[0]?.startsWith('#')
        ? `[${headingPath}]\n\n`
        : '';

    let buffer: string[] = [];
    let bufferTokens = estimateTokens(prefix);

    const emit = (text: string): void => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const content = prefix && !trimmed.startsWith('[') ? `${prefix}${trimmed}` : trimmed;
      const index = chunks.length;
      const id = fastHash(`${options.sourceUrl ?? ''}:${index}:${content}`);
      chunks.push({
        id,
        index,
        headings: [...section.headings],
        headingPath,
        content,
        estimatedTokens: estimateTokens(content),
        metadata: { ...metadata },
      });
    };

    for (const block of section.blocks) {
      const blockTokens = estimateTokens(block);

      if (buffer.length > 0 && bufferTokens + blockTokens > maxChunkTokens) {
        emit(buffer.join('\n\n'));

        // Carry trailing overlap blocks into the next chunk
        const nextBuffer: string[] = [];
        let overlapUsed = 0;
        if (overlapTokens > 0) {
          for (let i = buffer.length - 1; i >= 0; i--) {
            const candidate = buffer[i]!;
            const ct = estimateTokens(candidate);
            if (overlapUsed + ct > overlapTokens) break;
            nextBuffer.unshift(candidate);
            overlapUsed += ct;
          }
        }
        buffer = nextBuffer;
        bufferTokens = estimateTokens(prefix) + overlapUsed;
      }

      // If a single block alone exceeds maxChunkTokens, split cleanly on lines/chars
      if (blockTokens > maxChunkTokens && buffer.length === 0) {
        const maxChars = Math.max(80, (maxChunkTokens - estimateTokens(prefix)) * 4);
        let start = 0;
        while (start < block.length) {
          const end = Math.min(block.length, start + maxChars);
          emit(block.slice(start, end));
          if (end >= block.length) break;
          start = Math.max(start + 1, end - overlapTokens * 4);
        }
        continue;
      }

      buffer.push(block);
      bufferTokens += blockTokens;
    }

    if (buffer.length > 0) {
      emit(buffer.join('\n\n'));
    }
  }

  return chunks;
}
