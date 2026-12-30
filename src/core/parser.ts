import { decodeHtmlEntities } from './entities';

export interface HtmlElementNode {
  type: 'element';
  tag: string;
  attrs: Record<string, string>;
  children: HtmlNode[];
}

export interface HtmlTextNode {
  type: 'text';
  value: string;
}

export type HtmlNode = HtmlElementNode | HtmlTextNode;

const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const RAW_TEXT_ELEMENTS = new Set([
  'script',
  'style',
  'textarea',
  'title',
  'noscript',
  'xmp',
]);

// HTML elements that implicitly close a preceding sibling of the same category
const AUTO_CLOSE_MAP: Record<string, Set<string>> = {
  p: new Set([
    'address',
    'article',
    'aside',
    'blockquote',
    'details',
    'div',
    'dl',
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
    'main',
    'menu',
    'nav',
    'ol',
    'p',
    'pre',
    'section',
    'table',
    'ul',
  ]),
  li: new Set(['li']),
  dt: new Set(['dt', 'dd']),
  dd: new Set(['dt', 'dd']),
  option: new Set(['option', 'optgroup']),
  optgroup: new Set(['optgroup']),
  tr: new Set(['tr']),
  td: new Set(['td', 'th', 'tr']),
  th: new Set(['td', 'th', 'tr']),
  thead: new Set(['tbody', 'tfoot']),
  tbody: new Set(['tbody', 'tfoot']),
  tfoot: new Set(['tbody']),
};

function isWhitespaceChar(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 12;
}

function isTagNameChar(code: number): boolean {
  return (
    (code >= 97 && code <= 122) || // a-z
    (code >= 65 && code <= 90) || // A-Z
    (code >= 48 && code <= 57) || // 0-9
    code === 45 || // -
    code === 58 || // :
    code === 95 // _
  );
}

interface ParsedAttributes {
  attrs: Record<string, string>;
  selfClosing: boolean;
  endIndex: number;
}

function parseAttributes(html: string, startIndex: number): ParsedAttributes {
  const len = html.length;
  const attrs: Record<string, string> = {};
  let i = startIndex;
  let selfClosing = false;

  while (i < len) {
    while (i < len && isWhitespaceChar(html.charCodeAt(i))) {
      i++;
    }
    if (i >= len) break;

    const ch = html.charCodeAt(i);
    if (ch === 62 /* > */) {
      i++;
      break;
    }
    if (ch === 47 /* / */) {
      i++;
      if (i < len && html.charCodeAt(i) === 62 /* > */) {
        selfClosing = true;
        i++;
        break;
      }
      continue;
    }

    // Read attribute name
    const nameStart = i;
    while (i < len) {
      const c = html.charCodeAt(i);
      if (
        isWhitespaceChar(c) ||
        c === 61 /* = */ ||
        c === 62 /* > */ ||
        c === 47 /* / */
      ) {
        break;
      }
      i++;
    }

    if (i === nameStart) {
      // Skip unexpected character to guarantee forward progress
      i++;
      continue;
    }

    const name = html.slice(nameStart, i).toLowerCase();

    while (i < len && isWhitespaceChar(html.charCodeAt(i))) {
      i++;
    }

    let value = '';
    if (i < len && html.charCodeAt(i) === 61 /* = */) {
      i++;
      while (i < len && isWhitespaceChar(html.charCodeAt(i))) {
        i++;
      }

      if (i < len) {
        const quote = html.charCodeAt(i);
        if (quote === 34 /* " */ || quote === 39 /* ' */) {
          i++;
          const valStart = i;
          const closeIdx = html.indexOf(String.fromCharCode(quote), i);
          if (closeIdx === -1) {
            value = html.slice(valStart);
            i = len;
          } else {
            value = html.slice(valStart, closeIdx);
            i = closeIdx + 1;
          }
        } else {
          const valStart = i;
          while (i < len) {
            const c = html.charCodeAt(i);
            if (isWhitespaceChar(c) || c === 62 /* > */) break;
            i++;
          }
          value = html.slice(valStart, i);
        }
      }
    }

    if (!(name in attrs)) {
      attrs[name] = decodeHtmlEntities(value);
    }
  }

  return { attrs, selfClosing, endIndex: i };
}

/**
 * Find the matching closing tag index for a raw text element (e.g. `</script>`).
 */
function findRawTextClose(html: string, fromIndex: number, tag: string): number {
  const lower = html.toLowerCase();
  const needle = `</${tag}`;
  let searchFrom = fromIndex;

  while (searchFrom < html.length) {
    const idx = lower.indexOf(needle, searchFrom);
    if (idx === -1) return -1;

    const afterIdx = idx + needle.length;
    if (afterIdx >= html.length) return idx;
    const afterChar = html.charCodeAt(afterIdx);
    if (
      afterChar === 62 /* > */ ||
      afterChar === 47 /* / */ ||
      isWhitespaceChar(afterChar)
    ) {
      return idx;
    }
    searchFrom = afterIdx;
  }

  return -1;
}

export interface ParseHtmlOptions {
  /**
   * Maximum DOM nesting depth to guard against stack overflows on deeply nested markup.
   * @default 256
   */
  maxDepth?: number;
}

const DEFAULT_MAX_DEPTH = 256;

/**
 * Parse an HTML string into a lightweight AST without JSDOM or external dependencies.
 * Gracefully handles malformed markup, unclosed tags, raw text elements, comments,
 * void elements, and HTML entities.
 */
export function parseHtml(html: string, options: ParseHtmlOptions = {}): HtmlElementNode {
  const maxDepth = Math.max(16, options.maxDepth ?? DEFAULT_MAX_DEPTH);
  const root: HtmlElementNode = {
    type: 'element',
    tag: '#document',
    attrs: {},
    children: [],
  };

  const stack: HtmlElementNode[] = [root];
  const len = html.length;
  let i = 0;

  const appendText = (raw: string): void => {
    if (!raw) return;
    const parent = stack[stack.length - 1] ?? root;
    const value = decodeHtmlEntities(raw);
    const last = parent.children[parent.children.length - 1];
    if (last && last.type === 'text') {
      last.value += value;
    } else {
      parent.children.push({ type: 'text', value });
    }
  };

  while (i < len) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      appendText(html.slice(i));
      break;
    }

    if (lt > i) {
      appendText(html.slice(i, lt));
    }

    if (lt + 1 >= len) {
      appendText('<');
      break;
    }

    const next = html.charCodeAt(lt + 1);

    // Comment, DOCTYPE, or CDATA
    if (next === 33 /* ! */) {
      if (html.startsWith('<!--', lt)) {
        const end = html.indexOf('-->', lt + 4);
        i = end === -1 ? len : end + 3;
        continue;
      }
      if (html.startsWith('<![CDATA[', lt)) {
        const end = html.indexOf(']]>', lt + 9);
        const content =
          end === -1 ? html.slice(lt + 9) : html.slice(lt + 9, end);
        const parent = stack[stack.length - 1] ?? root;
        if (content) {
          parent.children.push({ type: 'text', value: content });
        }
        i = end === -1 ? len : end + 3;
        continue;
      }
      // <!DOCTYPE ...> or other declaration
      const end = html.indexOf('>', lt + 2);
      i = end === -1 ? len : end + 1;
      continue;
    }

    // Processing instruction <?xml ...?>
    if (next === 63 /* ? */) {
      const end = html.indexOf('>', lt + 2);
      i = end === -1 ? len : end + 1;
      continue;
    }

    // Closing tag </tag>
    if (next === 47 /* / */) {
      let j = lt + 2;
      while (j < len && isTagNameChar(html.charCodeAt(j))) j++;
      const tag = html.slice(lt + 2, j).toLowerCase();
      const closeGt = html.indexOf('>', j);
      i = closeGt === -1 ? len : closeGt + 1;

      if (tag) {
        // Pop back to matching open tag if present on stack
        for (let k = stack.length - 1; k >= 1; k--) {
          if (stack[k]?.tag === tag) {
            stack.length = k;
            break;
          }
        }
      }
      continue;
    }

    // Check if this is actually an opening tag name
    if (!((next >= 97 && next <= 122) || (next >= 65 && next <= 90))) {
      appendText('<');
      i = lt + 1;
      continue;
    }

    // Opening tag <tag ...>
    let j = lt + 1;
    while (j < len && isTagNameChar(html.charCodeAt(j))) j++;
    const tag = html.slice(lt + 1, j).toLowerCase();

    const { attrs, selfClosing, endIndex } = parseAttributes(html, j);
    i = endIndex;

    // Auto-close implicitly closed sibling elements
    while (stack.length > 1) {
      const openTop = stack[stack.length - 1];
      if (!openTop) break;
      const closers = AUTO_CLOSE_MAP[openTop.tag];
      if (closers && closers.has(tag)) {
        stack.pop();
      } else {
        break;
      }
    }

    const node: HtmlElementNode = {
      type: 'element',
      tag,
      attrs,
      children: [],
    };

    const parent = stack[stack.length - 1] ?? root;
    parent.children.push(node);

    if (VOID_ELEMENTS.has(tag) || selfClosing) {
      continue;
    }

    if (RAW_TEXT_ELEMENTS.has(tag)) {
      const closeIdx = findRawTextClose(html, i, tag);
      if (closeIdx === -1) {
        const rawContent = html.slice(i);
        if (rawContent) {
          node.children.push({
            type: 'text',
            value:
              tag === 'title' || tag === 'textarea'
                ? decodeHtmlEntities(rawContent)
                : rawContent,
          });
        }
        i = len;
      } else {
        const rawContent = html.slice(i, closeIdx);
        if (rawContent) {
          node.children.push({
            type: 'text',
            value:
              tag === 'title' || tag === 'textarea'
                ? decodeHtmlEntities(rawContent)
                : rawContent,
          });
        }
        const closeGt = html.indexOf('>', closeIdx);
        i = closeGt === -1 ? len : closeGt + 1;
      }
      continue;
    }

    // Fast-skip nested SVG/MathML content without breaking surrounding HTML tree
    if (tag === 'svg' || tag === 'math') {
      const closeIdx = findRawTextClose(html, i, tag);
      if (closeIdx === -1) {
        i = len;
      } else {
        // Track nested same-name tags just in case
        let depth = 1;
        let scan = i;
        const lower = html.toLowerCase();
        const openNeedle = `<${tag}`;
        const closeNeedle = `</${tag}`;
        while (depth > 0 && scan < len) {
          const nextOpen = lower.indexOf(openNeedle, scan);
          const nextClose = lower.indexOf(closeNeedle, scan);
          if (nextClose === -1) {
            scan = len;
            break;
          }
          if (nextOpen !== -1 && nextOpen < nextClose) {
            const cAfter = html.charCodeAt(nextOpen + openNeedle.length);
            if (
              cAfter === 62 ||
              cAfter === 47 ||
              isWhitespaceChar(cAfter)
            ) {
              // Ignore self-closing inner tags like <svg .../>
              const gt = html.indexOf('>', nextOpen);
              if (gt !== -1 && html.charCodeAt(gt - 1) !== 47) {
                depth++;
              }
              scan = gt === -1 ? len : gt + 1;
              continue;
            }
            scan = nextOpen + openNeedle.length;
            continue;
          }
          const cAfter = html.charCodeAt(nextClose + closeNeedle.length);
          if (
            cAfter === 62 ||
            cAfter === 47 ||
            isWhitespaceChar(cAfter)
          ) {
            depth--;
            const gt = html.indexOf('>', nextClose);
            scan = gt === -1 ? len : gt + 1;
            continue;
          }
          scan = nextClose + closeNeedle.length;
        }
        i = scan;
      }
      continue;
    }

    if (stack.length < maxDepth) {
      stack.push(node);
    }
  }

  return root;
}

/**
 * Find the first descendant element matching a predicate.
 */
export function findElement(
  node: HtmlElementNode,
  predicate: (el: HtmlElementNode) => boolean,
): HtmlElementNode | undefined {
  for (const child of node.children) {
    if (child.type !== 'element') continue;
    if (predicate(child)) return child;
    const found = findElement(child, predicate);
    if (found) return found;
  }
  return undefined;
}

/**
 * Find all descendant elements matching a predicate.
 */
export function findAllElements(
  node: HtmlElementNode,
  predicate: (el: HtmlElementNode) => boolean,
  results: HtmlElementNode[] = [],
): HtmlElementNode[] {
  for (const child of node.children) {
    if (child.type !== 'element') continue;
    if (predicate(child)) {
      results.push(child);
    }
    findAllElements(child, predicate, results);
  }
  return results;
}

/**
 * Extract concatenated raw text content from a node subtree.
 */
export function getTextContent(node: HtmlNode): string {
  if (node.type === 'text') return node.value;
  let out = '';
  for (const child of node.children) {
    out += getTextContent(child);
  }
  return out;
}
