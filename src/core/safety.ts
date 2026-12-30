/**
 * Lightweight zero-dependency safety utilities addressing gaps missing in most
 * HTML-to-Markdown converters: prompt-injection stripping/detection and PII/secret redaction.
 */

// Zero-width spaces, directional bidi overrides, and invisible formatting codepoints
const INVISIBLE_CONTROL_RE =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

// Common prompt-injection phrases frequently hidden in untrusted web pages
const INJECTION_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  {
    label: 'prompt-injection:ignore-instructions',
    regex: /\b(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions|prompts|rules)\b/i,
  },
  {
    label: 'prompt-injection:system-override',
    regex: /\b(?:new\s+system\s+prompt|you\s+are\s+now\s+in\s+(?:developer|jailbreak|dan)\s+mode|override\s+system\s+instructions)\b/i,
  },
  {
    label: 'prompt-injection:exfiltrate',
    regex: /\b(?:send|exfiltrate|forward)\s+(?:the\s+)?(?:api\s+key|password|secret|token|credentials|cookies)\s+to\b/i,
  },
];

// High-confidence API key / secret token patterns
const SECRET_PATTERNS: readonly RegExp[] = [
  /\b(?:sk|rk)-(?:live|test|proj)?-?[A-Za-z0-9_-]{20,}\b/g, // OpenAI / Stripe keys
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, // GitHub tokens
  /\bAKIA[0-9A-Z]{16}\b/g, // AWS access keys
  /\bAIza[0-9A-Za-z_-]{30,}\b/g, // Google API keys
  /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}\b/gi, // Bearer tokens
];

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

/**
 * Check inline CSS for styles commonly used to hide prompt-injection text from humans
 * while leaving it readable in raw HTML.
 */
export function isVisuallyHiddenStyle(style: string | undefined): boolean {
  if (!style) return false;
  const normalized = style.toLowerCase();
  return (
    /(?:^|;)\s*display\s*:\s*none\b/.test(normalized) ||
    /(?:^|;)\s*visibility\s*:\s*hidden\b/.test(normalized) ||
    /(?:^|;)\s*opacity\s*:\s*0(?:\.0+)?\s*(?:;|$)/.test(normalized) ||
    /(?:^|;)\s*font-size\s*:\s*0(?:px|em|rem|pt|%)?\s*(?:;|$)/.test(normalized) ||
    /(?:^|;)\s*color\s*:\s*transparent\b/.test(normalized) ||
    /(?:^|;)\s*text-indent\s*:\s*-\d{3,}px\b/.test(normalized)
  );
}

/**
 * Strip invisible zero-width and bidirectional override characters often used to
 * obfuscate prompt injections.
 */
export function stripInvisibleChars(input: string): { text: string; removedCount: number } {
  let removedCount = 0;
  const text = input.replace(INVISIBLE_CONTROL_RE, () => {
    removedCount++;
    return '';
  });
  return { text, removedCount };
}

/**
 * Scan cleaned Markdown for likely prompt-injection patterns and return warning labels.
 */
export function detectPromptInjections(markdown: string): string[] {
  const warnings: string[] = [];
  for (const { label, regex } of INJECTION_PATTERNS) {
    if (regex.test(markdown)) {
      warnings.push(label);
    }
  }
  return warnings;
}

/**
 * Redact high-confidence secrets/API keys (and optionally email addresses) from Markdown.
 */
export function redactSecrets(
  markdown: string,
  options: { redactEmails?: boolean } = {},
): { text: string; redactions: number } {
  let redactions = 0;
  let text = markdown;

  for (const pattern of SECRET_PATTERNS) {
    text = text.replace(pattern, () => {
      redactions++;
      return '[REDACTED_SECRET]';
    });
  }

  if (options.redactEmails) {
    text = text.replace(EMAIL_RE, () => {
      redactions++;
      return '[REDACTED_EMAIL]';
    });
  }

  return { text, redactions };
}
