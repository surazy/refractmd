import {
  findAllElements,
  findElement,
  getTextContent,
  type HtmlElementNode,
} from './parser';
import type {
  ActionParameter,
  AgentAction,
  DocumentMetadata,
  LinksCount,
} from './types';

export type SelectorKind =
  | 'link'
  | 'btn'
  | 'form'
  | 'input'
  | 'select'
  | 'textarea';

const UNSAFE_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_JSON_LD_DEPTH = 16;
const CSS_IDENT_RE = /^[a-zA-Z_-][a-zA-Z0-9_-]*$/;
const CONTROL_CHARS_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f]/g;
const AUTH_PATH_RE = /(?:^|\/)(?:log[-_]?in|sign[-_]?in|auth|oauth|session|sso)(?:\/|$|\?)/i;
const AUTH_TEXT_RE = /\b(?:401\s+unauthorized|sign\s+in\s+required|please\s+sign\s+in|log\s+in\s+to\s+continue|authentication\s+required)\b/i;

function normalizeInline(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function escapeAttrValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\s+/g, ' ').trim();
}

/**
 * Tracks explicit and synthetic selector annotations for interactive elements
 * so DOM/browser agents can target them unambiguously.
 */
export class SelectorRegistry {
  private readonly counters = new Map<SelectorKind, number>();
  private readonly assigned = new WeakMap<HtmlElementNode, string>();

  /**
   * Return an unambiguous selector annotation block for an element.
   * Preserves explicit `id`, `data-testid`, and `aria-label` attributes when present;
   * otherwise assigns a compact synthetic ref like `{ref="btn-1"}`.
   */
  annotate(el: HtmlElementNode, kind: SelectorKind): string {
    const cached = this.assigned.get(el);
    if (cached !== undefined) {
      return cached;
    }

    const parts: string[] = [];

    const id = el.attrs.id?.trim();
    if (id) {
      parts.push(CSS_IDENT_RE.test(id) ? `#${id}` : `id="${escapeAttrValue(id)}"`);
    }

    const testId = el.attrs['data-testid']?.trim();
    if (testId) {
      parts.push(`data-testid="${escapeAttrValue(testId)}"`);
    }

    const ariaLabel = el.attrs['aria-label']?.trim();
    if (ariaLabel) {
      parts.push(`aria-label="${escapeAttrValue(ariaLabel)}"`);
    }

    let annotation: string;
    if (parts.length > 0) {
      annotation = `{${parts.join(' ')}}`;
    } else {
      const next = (this.counters.get(kind) ?? 0) + 1;
      this.counters.set(kind, next);
      annotation = `{ref="${kind}-${next}"}`;
    }

    this.assigned.set(el, annotation);
    return annotation;
  }
}

function sanitizeJsonValue(value: unknown, depth: number): unknown {
  if (depth > MAX_JSON_LD_DEPTH) {
    return undefined;
  }
  if (value === null || typeof value === 'boolean' || typeof value === 'number') {
    if (typeof value === 'number' && !Number.isFinite(value)) return undefined;
    return value;
  }
  if (typeof value === 'string') {
    return value
      .replace(CONTROL_CHARS_RE, '')
      .replace(/<\/script/gi, '<\\/script')
      .trim();
  }
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) {
      const sanitized = sanitizeJsonValue(item, depth + 1);
      if (sanitized !== undefined) {
        out.push(sanitized);
      }
    }
    return out;
  }
  if (typeof value === 'object') {
    const obj: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (UNSAFE_JSON_KEYS.has(key)) continue;
      const sanitizedKey = key.replace(CONTROL_CHARS_RE, '');
      const sanitizedVal = sanitizeJsonValue(val, depth + 1);
      if (sanitizedVal !== undefined) {
        obj[sanitizedKey] = sanitizedVal;
      }
    }
    return obj;
  }
  return undefined;
}

function unwrapRawJson(raw: string): string {
  let trimmed = raw.trim();
  if (trimmed.startsWith('<!--')) {
    trimmed = trimmed.replace(/^<!--/, '').replace(/-->$/, '').trim();
  }
  if (trimmed.startsWith('<![CDATA[')) {
    trimmed = trimmed.replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '').trim();
  }
  return trimmed;
}

/**
 * Find, parse, and sanitize all `<script type="application/ld+json">` blocks in a document.
 */
export function extractJsonLdSchemas(root: HtmlElementNode): Record<string, unknown>[] {
  const scripts = findAllElements(root, (el) => {
    if (el.tag !== 'script') return false;
    const typeAttr = (el.attrs.type ?? '').split(';')[0]?.trim().toLowerCase();
    return typeAttr === 'application/ld+json';
  });

  const schemas: Record<string, unknown>[] = [];

  for (const script of scripts) {
    const raw = unwrapRawJson(getTextContent(script));
    if (!raw) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }

    const sanitized = sanitizeJsonValue(parsed, 0);
    if (Array.isArray(sanitized)) {
      for (const item of sanitized) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          schemas.push(item as Record<string, unknown>);
        }
      }
    } else if (sanitized && typeof sanitized === 'object') {
      schemas.push(sanitized as Record<string, unknown>);
    }
  }

  return schemas;
}

/**
 * Render sanitized JSON-LD schemas into a clean ` ```json:ld ` fenced code block.
 */
export function renderJsonLdBlock(schemas: Record<string, unknown>[]): string {
  if (schemas.length === 0) return '';
  const payload = schemas.length === 1 ? schemas[0] : schemas;
  return `\`\`\`json:ld\n${JSON.stringify(payload, null, 2)}\n\`\`\``;
}

function resolveActionUrl(rawAction: string | undefined, baseUrl: string | undefined): string {
  const trimmed = (rawAction ?? '').trim();
  if (!trimmed) {
    if (baseUrl) {
      try {
        return new URL(baseUrl).pathname || '/';
      } catch {
        return '/';
      }
    }
    return '/';
  }
  if (!baseUrl || trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  try {
    const resolved = new URL(trimmed, baseUrl);
    const baseOrigin = new URL(baseUrl).origin;
    return resolved.origin === baseOrigin
      ? `${resolved.pathname}${resolved.search}${resolved.hash}`
      : resolved.toString();
  } catch {
    return trimmed;
  }
}

function buildLabelMap(root: HtmlElementNode): Map<string, string> {
  const map = new Map<string, string>();
  const labels = findAllElements(root, (el) => el.tag === 'label');
  for (const label of labels) {
    const forId = label.attrs.for?.trim();
    if (!forId) continue;
    const text = normalizeInline(getTextContent(label));
    if (text) {
      map.set(forId, text);
    }
  }
  return map;
}

function findWrappingLabel(formEl: HtmlElementNode, target: HtmlElementNode): string | undefined {
  const labels = findAllElements(formEl, (el) => el.tag === 'label');
  for (const label of labels) {
    if (findElement(label, (el) => el === target)) {
      const clonedText = normalizeInline(getTextContent(label));
      if (clonedText) return clonedText;
    }
  }
  return undefined;
}

function isRequired(el: HtmlElementNode): boolean {
  return 'required' in el.attrs || (el.attrs['aria-required'] ?? '').toLowerCase() === 'true';
}

function resolveFieldLabel(
  el: HtmlElementNode,
  formEl: HtmlElementNode,
  labelMap: Map<string, string>,
): string | undefined {
  const id = el.attrs.id?.trim();
  if (id && labelMap.has(id)) {
    return labelMap.get(id);
  }
  const ariaLabel = el.attrs['aria-label']?.trim();
  if (ariaLabel) return ariaLabel;
  return findWrappingLabel(formEl, el);
}

function formatParamValueType(param: ActionParameter): string {
  switch (param.type) {
    case 'checkbox':
      return 'boolean';
    case 'number':
    case 'range':
      return 'number';
    case 'select':
    case 'radio':
    case 'text':
    case 'textarea':
    case 'hidden':
    case 'password':
    case 'search':
    case 'tel':
    case 'url':
    case 'email':
    case 'date':
      return 'string';
    default:
      return param.type;
  }
}

/**
 * Translate an HTML `<form>` element into a structured {@link AgentAction}.
 */
export function parseFormAction(
  formEl: HtmlElementNode,
  options: {
    baseUrl?: string;
    labelMap?: Map<string, string>;
    selectors?: SelectorRegistry;
    injectSelectors?: boolean;
  } = {},
): AgentAction {
  const labelMap = options.labelMap ?? buildLabelMap(formEl);
  const selectors = options.selectors;
  const injectSelectors = options.injectSelectors ?? true;

  const method = (formEl.attrs.method ?? 'GET').trim().toUpperCase() || 'GET';
  const endpoint = resolveActionUrl(formEl.attrs.action, options.baseUrl);
  const rawContentType = (
    formEl.attrs['data-content-type'] ??
    formEl.attrs['data-enctype'] ??
    formEl.attrs.enctype ??
    ''
  ).trim();
  const contentType = rawContentType || 'application/x-www-form-urlencoded';

  const parameters: ActionParameter[] = [];
  const radioGroups = new Map<string, ActionParameter>();

  let submitLabel: string | undefined;
  let submitSelector: string | undefined;

  const controls = findAllElements(
    formEl,
    (el) =>
      el.tag === 'input' ||
      el.tag === 'select' ||
      el.tag === 'textarea' ||
      el.tag === 'button',
  );

  for (const el of controls) {
    if (el.tag === 'button') {
      const btnType = (el.attrs.type ?? 'submit').toLowerCase();
      if (btnType === 'submit' && !submitLabel) {
        submitLabel =
          normalizeInline(getTextContent(el)) ||
          el.attrs['aria-label']?.trim() ||
          el.attrs.value?.trim() ||
          'Submit';
        if (injectSelectors && selectors) {
          submitSelector = selectors.annotate(el, 'btn');
        }
      }
      continue;
    }

    if (el.tag === 'input') {
      const inputType = (el.attrs.type ?? 'text').toLowerCase().trim() || 'text';

      if (inputType === 'submit' || inputType === 'image') {
        if (!submitLabel) {
          submitLabel =
            el.attrs.value?.trim() ||
            el.attrs.alt?.trim() ||
            el.attrs['aria-label']?.trim() ||
            'Submit';
          if (injectSelectors && selectors) {
            submitSelector = selectors.annotate(el, 'btn');
          }
        }
        continue;
      }
      if (inputType === 'reset' || inputType === 'button') {
        continue;
      }

      const name = (el.attrs.name ?? el.attrs.id ?? inputType).trim();
      const placeholder = el.attrs.placeholder?.trim() || undefined;
      const label = resolveFieldLabel(el, formEl, labelMap);
      const req = isRequired(el);

      if (inputType === 'radio') {
        const optionVal = el.attrs.value?.trim() || label || 'on';
        const checked = 'checked' in el.attrs;
        const existing = radioGroups.get(name);
        if (existing) {
          if (!existing.options) existing.options = [];
          if (!existing.options.includes(optionVal)) {
            existing.options.push(optionVal);
          }
          if (checked) existing.defaultValue = optionVal;
          if (req) existing.required = true;
        } else {
          const selector =
            injectSelectors && selectors ? selectors.annotate(el, 'input') : undefined;
          const param: ActionParameter = {
            name,
            type: 'radio',
            required: req,
            label,
            defaultValue: checked ? optionVal : undefined,
            options: [optionVal],
            selector,
          };
          radioGroups.set(name, param);
          parameters.push(param);
        }
        continue;
      }

      const selector =
        injectSelectors && selectors ? selectors.annotate(el, 'input') : undefined;

      if (inputType === 'checkbox') {
        const checked = 'checked' in el.attrs;
        const explicitVal = el.attrs.value?.trim();
        parameters.push({
          name,
          type: 'checkbox',
          required: req,
          label,
          defaultValue: explicitVal && explicitVal !== 'on'
            ? (checked ? explicitVal : 'false')
            : (checked ? 'true' : 'false'),
          selector,
        });
        continue;
      }

      parameters.push({
        name,
        type: inputType,
        required: req,
        label,
        placeholder,
        defaultValue: el.attrs.value !== undefined && el.attrs.value !== ''
          ? el.attrs.value
          : undefined,
        selector,
      });
      continue;
    }

    if (el.tag === 'select') {
      const name = (el.attrs.name ?? el.attrs.id ?? 'select').trim();
      const optionEls = findAllElements(el, (opt) => opt.tag === 'option');
      const optValues: string[] = [];
      let selectedValue: string | undefined;

      for (const opt of optionEls) {
        const optText = normalizeInline(getTextContent(opt));
        const optValue = opt.attrs.value !== undefined ? opt.attrs.value.trim() : optText;
        if (optValue) {
          optValues.push(optValue);
        }
        if ('selected' in opt.attrs && optValue) {
          selectedValue = optValue;
        }
      }

      parameters.push({
        name,
        type: 'select',
        required: isRequired(el),
        label: resolveFieldLabel(el, formEl, labelMap),
        defaultValue: selectedValue,
        options: optValues.length > 0 ? optValues : undefined,
        selector:
          injectSelectors && selectors ? selectors.annotate(el, 'select') : undefined,
      });
      continue;
    }

    if (el.tag === 'textarea') {
      const name = (el.attrs.name ?? el.attrs.id ?? 'textarea').trim();
      const defaultText = normalizeInline(getTextContent(el)) || undefined;
      parameters.push({
        name,
        type: 'textarea',
        required: isRequired(el),
        label: resolveFieldLabel(el, formEl, labelMap),
        placeholder: el.attrs.placeholder?.trim() || undefined,
        defaultValue: defaultText,
        selector:
          injectSelectors && selectors ? selectors.annotate(el, 'textarea') : undefined,
      });
    }
  }

  // Derive a clean action title
  const legendEl = findElement(formEl, (el) => el.tag === 'legend');
  const headingEl = findElement(
    formEl,
    (el) => el.tag === 'h1' || el.tag === 'h2' || el.tag === 'h3' || el.tag === 'h4',
  );
  const title =
    formEl.attrs['data-ai-action']?.trim() ||
    formEl.attrs['aria-label']?.trim() ||
    (legendEl ? normalizeInline(getTextContent(legendEl)) : '') ||
    (headingEl ? normalizeInline(getTextContent(headingEl)) : '') ||
    formEl.attrs.title?.trim() ||
    submitLabel ||
    formEl.attrs.name?.trim() ||
    formEl.attrs.id?.trim() ||
    'Form';

  const formSelector =
    injectSelectors && selectors ? selectors.annotate(formEl, 'form') : undefined;

  return {
    title,
    method,
    endpoint,
    contentType,
    parameters,
    submitLabel,
    submitSelector,
    selector: formSelector,
  };
}

/**
 * Format an {@link AgentAction} as a clean, machine-parsable Markdown Action Block.
 */
export function renderAgentActionBlock(action: AgentAction): string {
  const headerSuffix = action.selector ? ` ${action.selector}` : '';
  const lines: string[] = [
    `### Action: ${action.title}${headerSuffix}`,
    `- **Endpoint:** \`${action.method} ${action.endpoint}\``,
    `- **Content-Type:** \`${action.contentType}\``,
  ];

  if (action.parameters.length > 0) {
    lines.push('- **Parameters:**');
    for (const param of action.parameters) {
      const reqLabel = param.required ? 'required' : 'optional';
      const valDesc =
        param.defaultValue !== undefined
          ? JSON.stringify(param.defaultValue)
          : formatParamValueType(param);

      const extras: string[] = [];
      if (param.options && param.options.length > 0) {
        extras.push(`Options: ${JSON.stringify(param.options)}`);
      }
      if (param.placeholder) {
        extras.push(`Placeholder: ${JSON.stringify(param.placeholder)}`);
      }
      if (param.label && param.label.toLowerCase() !== param.name.toLowerCase()) {
        extras.push(`Label: ${JSON.stringify(param.label)}`);
      }

      const extraText = extras.length > 0 ? ` | ${extras.join(' | ')}` : '';
      const selText = param.selector ? ` ${param.selector}` : '';
      lines.push(
        `  - \`${param.name}\` (${param.type}, ${reqLabel}): ${valDesc}${extraText}${selText}`,
      );
    }
  } else {
    lines.push('- **Parameters:** none');
  }

  if (action.submitLabel) {
    const submitSel = action.submitSelector ? ` ${action.submitSelector}` : '';
    lines.push(`- **Submit:** [Button: ${action.submitLabel}]${submitSel}`);
  }

  return lines.join('\n');
}

/**
 * Detect whether a page requires authentication based on password inputs,
 * auth-related form endpoints, meta hints, or sign-in prompts.
 */
export function inferAuthRequired(
  root: HtmlElementNode,
  actions: AgentAction[],
): boolean {
  const authMeta = findElement(
    root,
    (el) =>
      el.tag === 'meta' &&
      (el.attrs.name ?? '').toLowerCase() === 'auth-required',
  );
  if (authMeta) {
    const val = (authMeta.attrs.content ?? '').toLowerCase().trim();
    if (val === 'true' || val === '1' || val === 'yes') return true;
    if (val === 'false' || val === '0' || val === 'no') return false;
  }

  for (const action of actions) {
    if (AUTH_PATH_RE.test(action.endpoint)) {
      return true;
    }
    if (action.parameters.some((p) => p.type === 'password')) {
      return true;
    }
  }

  const passwordInput = findElement(
    root,
    (el) =>
      el.tag === 'input' &&
      (el.attrs.type ?? '').toLowerCase().trim() === 'password',
  );
  if (passwordInput) return true;

  const text = normalizeInline(getTextContent(root));
  return AUTH_TEXT_RE.test(text);
}

/**
 * Count internal vs external `<a href="...">` links found in the document.
 */
export function countLinks(
  root: HtmlElementNode,
  baseUrl?: string,
): LinksCount {
  let internal = 0;
  let external = 0;

  let baseOrigin: string | undefined;
  if (baseUrl) {
    try {
      baseOrigin = new URL(baseUrl).origin;
    } catch {
      baseOrigin = undefined;
    }
  }

  const anchors = findAllElements(root, (el) => el.tag === 'a');
  for (const anchor of anchors) {
    const href = (anchor.attrs.href ?? '').trim();
    if (
      !href ||
      href.startsWith('#') ||
      href.toLowerCase().startsWith('javascript:') ||
      href.toLowerCase().startsWith('mailto:') ||
      href.toLowerCase().startsWith('tel:')
    ) {
      continue;
    }

    if (href.startsWith('http://') || href.startsWith('https://') || href.startsWith('//')) {
      try {
        const resolved = href.startsWith('//')
          ? new URL(`https:${href}`)
          : new URL(href);
        if (baseOrigin && resolved.origin === baseOrigin) {
          internal++;
        } else {
          external++;
        }
      } catch {
        external++;
      }
    } else {
      internal++;
    }
  }

  return { internal, external };
}

function extractFirstJsonLdType(schemas: Record<string, unknown>[]): string | undefined {
  for (const schema of schemas) {
    const rawType = schema['@type'];
    if (typeof rawType === 'string' && rawType.trim()) {
      return rawType.trim().toLowerCase();
    }
    if (Array.isArray(rawType) && typeof rawType[0] === 'string' && rawType[0].trim()) {
      return rawType[0].trim().toLowerCase();
    }
    const graph = schema['@graph'];
    if (Array.isArray(graph)) {
      const nested = extractFirstJsonLdType(
        graph.filter(
          (item): item is Record<string, unknown> =>
            Boolean(item) && typeof item === 'object' && !Array.isArray(item),
        ),
      );
      if (nested) return nested;
    }
  }
  return undefined;
}

/**
 * Infer semantic content type from OpenGraph, JSON-LD, and HTML structure.
 */
export function inferContentType(
  metadata: DocumentMetadata,
  jsonLd: Record<string, unknown>[],
  contentRoot: HtmlElementNode,
  actions: AgentAction[],
): string {
  if (metadata.ogType) {
    const og = metadata.ogType.trim().toLowerCase();
    if (og) return og;
  }

  const ldType = extractFirstJsonLdType(jsonLd);
  if (ldType) {
    if (ldType.includes('article') || ldType === 'blogposting' || ldType === 'newsarticle') {
      return 'article';
    }
    if (ldType === 'faqpage') return 'faq';
    return ldType;
  }

  if (findElement(contentRoot, (el) => el.tag === 'article')) {
    return 'article';
  }

  if (actions.some((a) => AUTH_PATH_RE.test(a.endpoint) || a.parameters.some((p) => p.type === 'password'))) {
    return 'auth';
  }

  if (actions.length > 0) {
    return 'interactive';
  }

  return 'webpage';
}
