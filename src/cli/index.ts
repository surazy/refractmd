import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  actionsToMcpTools,
  actionsToOpenApi,
  actionsToWebMcp,
  auditAiSeo,
  auditHtmlForAi,
  estimateTokens,
  extractFaqPairs,
  generateJsonLdFromHtml,
  generateWebMcpScript,
  transformHtml,
} from '../core/index';
import { generateBuildMirror } from '../vite/index';
import { crawlSite } from './crawl';

export interface InspectSummary {
  source: string;
  htmlBytes: number;
  markdownBytes: number;
  htmlTokens: number;
  markdownTokens: number;
  tokenSavingsPercent: number;
  semanticHash: string;
  title?: string;
  contentType: string;
  authRequired: boolean;
  jsonLdCount: number;
  actionsCount: number;
  actions: string[];
  linksCount?: { internal: number; external: number };
  truncated?: boolean;
  markdown?: string;
}

const HELP_TEXT = `refractmd — Inspect, convert, crawl, and mirror HTML for AI agents

Usage:
  refractmd inspect <url-or-file> [options]   Preview Markdown twin, token savings, JSON-LD & actions
  refractmd openapi <url-or-file> [options]   Emit OpenAPI 3.1 JSON for detected form actions
  refractmd mcp <url-or-file> [options]       Emit MCP tool definitions JSON for detected form actions
  refractmd webmcp <url-or-file> [options]    Emit W3C WebMCP descriptors (or --script for browser tag)
  refractmd audit <url-or-file> [options]     Score a page 0-100 for AI-readiness & safety issues
  refractmd seo <url-or-file> [options]       Run AI SEO / GEO audit, emit JSON-LD, FAQ schema, or <head> fixes
  refractmd build <dir> [options]             Generate .md twins, llms.txt, llms-full.txt & actions.json
  refractmd crawl <url> [options]             Crawl a live site into .md files + manifests + robots.txt

Options:
  --json                 Output JSON summary (inspect / audit / seo)
  --fix                  Emit ready-to-paste <head> HTML fixing missing AI SEO tags (seo)
  --schema               Emit auto-synthesized Schema.org JSON-LD @graph (seo)
  --faq                  Emit extracted FAQPage JSON-LD pairs (seo)
  --min-score <n>        Exit non-zero if AI SEO score is below <n> (seo CI gate)
  --script               Emit inline browser <script> snippet (webmcp)
  --markdown             Print converted Markdown body (inspect)
  --frontmatter          Include YAML frontmatter (default: true for inspect)
  --minimal              Disable Agentic Markdown (equivalent to agentic: false)
  --max-tokens <n>       Cap Markdown output to approximate token budget
  --base-url <url>       Override base URL for resolving relative links
  --title <text>         Site title (build / crawl / openapi)
  --description <text>   Site description (build / crawl / openapi)
  --url <origin>         Canonical site origin (build / openapi)
  --out <dir>            Output directory for crawl (default: ./refractmd-out)
  --max-pages <n>        Max pages to crawl (default: 25)
  --delay <ms>           Delay between crawl requests in ms (default: 0)
  --no-sitemap           Skip sitemap.xml seeding during crawl
  --help, -h             Show this help message
`;

async function loadInput(target: string): Promise<{ html: string; baseUrl?: string; headers?: Headers }> {
  if (target.startsWith('http://') || target.startsWith('https://')) {
    const res = await fetch(target, {
      headers: {
        accept: 'text/html,application/xhtml+xml',
        'user-agent': 'refractmd-cli/0.1',
      },
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch ${target}: HTTP ${res.status} ${res.statusText}`);
    }
    const html = await res.text();
    return { html, baseUrl: res.url || target, headers: res.headers };
  }

  const absPath = path.resolve(target);
  const html = await readFile(absPath, 'utf8');
  return { html };
}

export function buildInspectSummary(
  source: string,
  html: string,
  options: {
    baseUrl?: string;
    minimal?: boolean;
    includeFrontmatter?: boolean;
    includeMarkdown?: boolean;
    maxTokens?: number;
  } = {},
): InspectSummary {
  const result = transformHtml(html, {
    agentic: !options.minimal,
    includeFrontmatter: options.includeFrontmatter ?? true,
    baseUrl: options.baseUrl,
    maxTokens: options.maxTokens,
  });

  const htmlBytes = Buffer.byteLength(html, 'utf8');
  const markdownBytes = Buffer.byteLength(result.markdown, 'utf8');
  const htmlTokens = estimateTokens(html);
  const markdownTokens = result.estimatedTokens;
  const tokenSavingsPercent =
    htmlTokens > 0
      ? Number((((htmlTokens - markdownTokens) / htmlTokens) * 100).toFixed(1))
      : 0;

  return {
    source,
    htmlBytes,
    markdownBytes,
    htmlTokens,
    markdownTokens,
    tokenSavingsPercent,
    semanticHash: result.semanticHash,
    title: result.metadata.title,
    contentType: result.agentMetadata?.contentType ?? 'webpage',
    authRequired: result.agentMetadata?.authRequired ?? false,
    jsonLdCount: result.jsonLd?.length ?? 0,
    actionsCount: result.actions?.length ?? 0,
    actions: result.agentMetadata?.actions ?? [],
    linksCount: result.agentMetadata?.linksCount,
    ...(result.truncated ? { truncated: true } : {}),
    ...(options.includeMarkdown ? { markdown: result.markdown } : {}),
  };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function runCli(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h', default: false },
      json: { type: 'boolean', default: false },
      fix: { type: 'boolean', default: false },
      schema: { type: 'boolean', default: false },
      faq: { type: 'boolean', default: false },
      'min-score': { type: 'string' },
      script: { type: 'boolean', default: false },
      markdown: { type: 'boolean', default: false },
      frontmatter: { type: 'boolean', default: true },
      minimal: { type: 'boolean', default: false },
      'max-tokens': { type: 'string' },
      'base-url': { type: 'string' },
      title: { type: 'string' },
      description: { type: 'string' },
      url: { type: 'string' },
      out: { type: 'string' },
      'max-pages': { type: 'string' },
      delay: { type: 'string' },
      'no-sitemap': { type: 'boolean', default: false },
    },
  });

  if (values.help || positionals.length === 0) {
    process.stdout.write(HELP_TEXT);
    return 0;
  }

  const command = positionals[0];
  const target = positionals[1];

  if (!target) {
    process.stderr.write(`Missing target argument for "${command}".\n\n${HELP_TEXT}`);
    return 1;
  }

  const maxTokens = values['max-tokens'] ? Number.parseInt(values['max-tokens'], 10) : undefined;

  if (command === 'inspect') {
    const input = await loadInput(target);
    const summary = buildInspectSummary(target, input.html, {
      baseUrl: values['base-url'] ?? input.baseUrl,
      minimal: values.minimal,
      includeFrontmatter: values.frontmatter,
      includeMarkdown: values.markdown || values.json,
      maxTokens: Number.isFinite(maxTokens) ? maxTokens : undefined,
    });

    if (values.json) {
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
      return 0;
    }

    const lines = [
      `Source:         ${summary.source}`,
      ...(summary.title ? [`Title:          ${summary.title}`] : []),
      `Mode:           ${values.minimal ? 'minimal (passive)' : 'agentic'}`,
      `Content Type:   ${summary.contentType}`,
      `Auth Required:  ${summary.authRequired}`,
      `Semantic Hash:  ${summary.semanticHash}`,
      `HTML Size:      ${formatBytes(summary.htmlBytes)} (~${summary.htmlTokens} tokens)`,
      `Markdown Size:  ${formatBytes(summary.markdownBytes)} (~${summary.markdownTokens} tokens)`,
      `Token Savings:  ${summary.tokenSavingsPercent}%`,
      `JSON-LD Blocks: ${summary.jsonLdCount}`,
      `Actions:        ${summary.actionsCount}${summary.actions.length > 0 ? ` (${summary.actions.join(', ')})` : ''}`,
    ];
    if (summary.linksCount) {
      lines.push(
        `Links:          ${summary.linksCount.internal} internal, ${summary.linksCount.external} external`,
      );
    }
    process.stdout.write(`${lines.join('\n')}\n`);

    if (values.markdown && summary.markdown) {
      process.stdout.write(`\n---\n\n${summary.markdown}`);
    }
    return 0;
  }

  if (command === 'openapi') {
    const input = await loadInput(target);
    const result = transformHtml(input.html, {
      agentic: true,
      baseUrl: values['base-url'] ?? input.baseUrl,
    });
    const doc = actionsToOpenApi(result.actions ?? [], {
      title: values.title ?? result.metadata.title ?? 'refractmd Actions API',
      description: values.description ?? result.metadata.description,
      serverUrl: values.url ?? values['base-url'] ?? input.baseUrl,
    });
    process.stdout.write(`${JSON.stringify(doc, null, 2)}\n`);
    return 0;
  }

  if (command === 'mcp') {
    const input = await loadInput(target);
    const result = transformHtml(input.html, {
      agentic: true,
      baseUrl: values['base-url'] ?? input.baseUrl,
    });
    const tools = actionsToMcpTools(result.actions ?? []);
    process.stdout.write(`${JSON.stringify({ tools }, null, 2)}\n`);
    return 0;
  }

  if (command === 'webmcp') {
    const input = await loadInput(target);
    const result = transformHtml(input.html, {
      agentic: true,
      baseUrl: values['base-url'] ?? input.baseUrl,
    });
    if (values.script) {
      const snippet = generateWebMcpScript(result.actions ?? []);
      process.stdout.write(snippet ? `<script>${snippet}</script>\n` : '\n');
    } else {
      const tools = actionsToWebMcp(result.actions ?? []);
      process.stdout.write(`${JSON.stringify({ tools }, null, 2)}\n`);
    }
    return 0;
  }

  if (command === 'audit') {
    const input = await loadInput(target);
    const report = auditHtmlForAi(input.html, {
      headers: input.headers,
      baseUrl: values['base-url'] ?? input.baseUrl,
    });
    if (values.json) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      return 0;
    }
    const lines = [
      `AI-Readiness Score: ${report.score}/100 (Grade ${report.grade})`,
      `Token Savings:      ${report.metrics.tokenSavingsPercent}%`,
      `JSON-LD Schemas:    ${report.metrics.jsonLdCount}`,
      `Form Actions:       ${report.metrics.actionsCount}`,
      '',
      ...report.checks.map(
        (c) =>
          `[${c.passed ? 'PASS' : 'WARN'}] ${c.label} (${c.points}/${c.maxPoints})` +
          (c.recommendation ? `\n       -> ${c.recommendation}` : ''),
      ),
    ];
    process.stdout.write(`${lines.join('\n')}\n`);
    return 0;
  }

  if (command === 'seo') {
    const input = await loadInput(target);
    const baseUrl = values['base-url'] ?? input.baseUrl;

    if (values.faq) {
      const faqs = extractFaqPairs(input.html);
      const schema = {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: faqs.map((f) => ({
          '@type': 'Question',
          name: f.question,
          acceptedAnswer: { '@type': 'Answer', text: f.answer },
        })),
      };
      process.stdout.write(`${JSON.stringify(schema, null, 2)}\n`);
      return 0;
    }

    if (values.schema) {
      const schema = generateJsonLdFromHtml(input.html, {
        url: values.url ?? baseUrl,
        siteName: values.title,
      });
      process.stdout.write(`${JSON.stringify(schema, null, 2)}\n`);
      return 0;
    }

    const report = auditAiSeo(input.html, {
      headers: input.headers,
      baseUrl: values.url ?? baseUrl,
      siteName: values.title,
    });

    if (values.fix) {
      process.stdout.write(report.fixSnippet ? `${report.fixSnippet}\n` : '<!-- No missing AI SEO tags detected -->\n');
    } else if (values.json) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      const lines = [
        `AI SEO / GEO Score: ${report.score}/100 (Grade ${report.grade})`,
        `  Discovery:   ${report.categories.discovery.score}/${report.categories.discovery.maxScore}`,
        `  Schema:      ${report.categories.schema.score}/${report.categories.schema.maxScore}` +
          (report.schemaTypes.length > 0 ? ` (${report.schemaTypes.join(', ')})` : ''),
        `  Citability:  ${report.categories.citability.score}/${report.categories.citability.maxScore}` +
          ` (${report.metrics.faqCount} FAQs, ${report.metrics.questionHeadings} Q-headings, ${report.metrics.leadParagraphWords}w lead)`,
        `  Technical:   ${report.categories.technical.score}/${report.categories.technical.maxScore}` +
          ` (${report.metrics.tokenSavingsPercent}% token savings)`,
        '',
        ...report.checks.map(
          (c) =>
            `[${c.passed ? 'PASS' : 'WARN'}] ${c.label} (${c.points}/${c.maxPoints})` +
            (c.recommendation ? `\n       -> ${c.recommendation}` : ''),
        ),
      ];
      if (report.recommendations.length > 0) {
        lines.push('', 'Top Fixes (run with --fix to output <head> HTML):', ...report.recommendations.slice(0, 5).map((r) => `  ${r}`));
      }
      process.stdout.write(`${lines.join('\n')}\n`);
    }

    if (values['min-score']) {
      const minScore = Number.parseInt(values['min-score'], 10);
      if (Number.isFinite(minScore) && report.score < minScore) {
        process.stderr.write(`AI SEO score ${report.score} is below --min-score ${minScore}\n`);
        return 1;
      }
    }
    return 0;
  }

  if (command === 'build') {
    const report = await generateBuildMirror(target, {
      siteTitle: values.title,
      siteDescription: values.description,
      siteUrl: values.url,
      transform: {
        agentic: !values.minimal,
        maxTokens: Number.isFinite(maxTokens) ? maxTokens : undefined,
      },
      silent: true,
    });
    process.stdout.write(
      `Generated ${report.pages.length} markdown twin(s) in ${report.outDir}\n` +
        `  - ${report.llmsTxtPath}\n` +
        (report.llmsFullTxtPath ? `  - ${report.llmsFullTxtPath}\n` : '') +
        (report.actionsJsonPath ? `  - ${report.actionsJsonPath}\n` : ''),
    );
    return 0;
  }

  if (command === 'crawl') {
    const maxPages = values['max-pages'] ? Number.parseInt(values['max-pages'], 10) : 25;
    const delayMs = values.delay ? Number.parseInt(values.delay, 10) : 0;
    const report = await crawlSite(target, {
      outDir: values.out,
      maxPages: Number.isFinite(maxPages) ? maxPages : 25,
      delayMs: Number.isFinite(delayMs) ? delayMs : 0,
      useSitemap: !values['no-sitemap'],
      title: values.title,
      description: values.description,
      minimal: values.minimal,
    });
    process.stdout.write(
      `Crawled ${report.pagesCrawled} page(s) (${report.totalActions} actions) into ${report.outDir}\n` +
        `  - ${report.llmsTxtPath}\n` +
        `  - ${report.llmsFullTxtPath}\n` +
        `  - ${report.actionsJsonPath}\n` +
        `  - ${report.openApiJsonPath}\n` +
        `  - ${report.robotsTxtPath}\n`,
    );
    return 0;
  }

  process.stderr.write(`Unknown command "${command}".\n\n${HELP_TEXT}`);
  return 1;
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith('cli/index.js') ||
    process.argv[1].endsWith('cli/index.cjs') ||
    process.argv[1].endsWith('refractmd'));

if (isDirectExecution) {
  runCli(process.argv.slice(2))
    .then((code) => {
      if (code !== 0) process.exitCode = code;
    })
    .catch((err) => {
      process.stderr.write(`Error: ${(err as Error).message}\n`);
      process.exitCode = 1;
    });
}
