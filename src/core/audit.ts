import { estimateTokens, transformHtml } from './transformer';
import type { HeaderMap } from './types';
import { getHeaderValue } from './detector';

export interface AuditCheck {
  id: string;
  label: string;
  passed: boolean;
  points: number;
  maxPoints: number;
  recommendation?: string;
}

export interface AiReadinessReport {
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  checks: AuditCheck[];
  metrics: {
    htmlBytes: number;
    markdownBytes: number;
    tokenSavingsPercent: number;
    jsonLdCount: number;
    actionsCount: number;
    securityWarnings: string[];
    redactions: number;
  };
}

/**
 * Audit an HTML document (and optional HTTP response headers) for AI-agent
 * readiness, returning a 0–100 score and concrete improvement recommendations.
 */
export function auditHtmlForAi(
  html: string,
  options: { headers?: HeaderMap; baseUrl?: string } = {},
): AiReadinessReport {
  const transformed = transformHtml(html, {
    includeFrontmatter: true,
    baseUrl: options.baseUrl,
  });

  const htmlTokens = estimateTokens(html);
  const mdTokens = transformed.estimatedTokens;
  const tokenSavingsPercent =
    htmlTokens > 0
      ? Number((((htmlTokens - mdTokens) / htmlTokens) * 100).toFixed(1))
      : 0;

  const hasTitle = Boolean(transformed.metadata.title);
  const hasDescription = Boolean(transformed.metadata.description);
  const hasH1 = /^#\s+/m.test(transformed.markdown);
  const hasJsonLd = (transformed.jsonLd?.length ?? 0) > 0;
  const hasLlmsLink = /<link\b[^>]*llms\.txt[^>]*>/i.test(html);
  const hasMdLink = /<link\b[^>]*type\s*=\s*["']?text\/markdown["']?[^>]*>/i.test(html);
  const securityWarnings = transformed.agentMetadata?.securityWarnings ?? [];
  const redactions = transformed.agentMetadata?.redactions ?? 0;

  const unlabeledFields = (transformed.actions ?? []).reduce(
    (sum, a) => sum + a.parameters.filter((p) => p.type !== 'hidden' && !p.label && !p.placeholder).length,
    0,
  );
  const formsClean = unlabeledFields === 0;

  const varyHeader = getHeaderValue(options.headers, 'vary') ?? '';
  const hasVaryAccept = varyHeader.toLowerCase().includes('accept');
  const hasContentSignal = Boolean(getHeaderValue(options.headers, 'content-signal'));

  const checks: AuditCheck[] = [
    {
      id: 'title',
      label: 'Document <title> present',
      passed: hasTitle,
      points: hasTitle ? 10 : 0,
      maxPoints: 10,
      ...(hasTitle ? {} : { recommendation: 'Add a concise <title> in <head>.' }),
    },
    {
      id: 'description',
      label: 'Meta description present',
      passed: hasDescription,
      points: hasDescription ? 10 : 0,
      maxPoints: 10,
      ...(hasDescription
        ? {}
        : { recommendation: 'Add <meta name="description" content="..."> for llms.txt & agent summaries.' }),
    },
    {
      id: 'h1',
      label: 'Primary H1 heading preserved',
      passed: hasH1,
      points: hasH1 ? 10 : 0,
      maxPoints: 10,
      ...(hasH1 ? {} : { recommendation: 'Include a clear <h1> inside <main>.' }),
    },
    {
      id: 'json-ld',
      label: 'Structured JSON-LD schema present',
      passed: hasJsonLd,
      points: hasJsonLd ? 15 : 0,
      maxPoints: 15,
      ...(hasJsonLd
        ? {}
        : { recommendation: 'Embed <script type="application/ld+json"> (Product, Article, FAQPage, etc.).' }),
    },
    {
      id: 'discovery-links',
      label: 'Markdown / llms.txt discovery <link> tags',
      passed: hasLlmsLink && hasMdLink,
      points: (hasLlmsLink ? 8 : 0) + (hasMdLink ? 7 : 0),
      maxPoints: 15,
      ...(hasLlmsLink && hasMdLink
        ? {}
        : { recommendation: 'Inject <link rel="alternate" type="text/markdown"> and <link rel="describedby" href="/llms.txt">.' }),
    },
    {
      id: 'form-labels',
      label: 'Forms have semantic labels/placeholders',
      passed: formsClean,
      points: formsClean ? 10 : 5,
      maxPoints: 10,
      ...(formsClean
        ? {}
        : { recommendation: `Add <label for="..."> or placeholder to ${unlabeledFields} form control(s).` }),
    },
    {
      id: 'headers',
      label: 'Vary: Accept & Content-Signal headers',
      passed: hasVaryAccept && hasContentSignal,
      points: (hasVaryAccept ? 5 : 0) + (hasContentSignal ? 5 : 0),
      maxPoints: 10,
      ...(hasVaryAccept && hasContentSignal
        ? {}
        : { recommendation: 'Serve Vary: Accept and Content-Signal: ai-train=yes, search=yes, ai-input=yes headers.' }),
    },
    {
      id: 'prompt-safety',
      label: 'No prompt-injection patterns detected',
      passed: securityWarnings.length === 0,
      points: securityWarnings.length === 0 ? 10 : 0,
      maxPoints: 10,
      ...(securityWarnings.length === 0
        ? {}
        : { recommendation: `Review flagged content: ${securityWarnings.join(', ')}.` }),
    },
    {
      id: 'secrets',
      label: 'No exposed API keys or secrets detected',
      passed: redactions === 0,
      points: redactions === 0 ? 10 : 0,
      maxPoints: 10,
      ...(redactions === 0
        ? {}
        : { recommendation: `Remove or annotate ${redactions} sensitive value(s) with data-ai-redact.` }),
    },
  ];

  const score = checks.reduce((sum, c) => sum + c.points, 0);
  const grade: AiReadinessReport['grade'] =
    score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 55 ? 'D' : 'F';

  return {
    score,
    grade,
    checks,
    metrics: {
      htmlBytes: Buffer.byteLength(html, 'utf8'),
      markdownBytes: Buffer.byteLength(transformed.markdown, 'utf8'),
      tokenSavingsPercent,
      jsonLdCount: transformed.jsonLd?.length ?? 0,
      actionsCount: transformed.actions?.length ?? 0,
      securityWarnings,
      redactions,
    },
  };
}
