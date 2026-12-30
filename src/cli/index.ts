import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  actionsToMcpTools,
  actionsToOpenApi,
  estimateTokens,
  transformHtml,
} from '../core/index';
import { generateBuildMirror } from '../vite/index';

export interface InspectSummary {
  source: string;
  htmlBytes: number;
  markdownBytes: number;
  htmlTokens: number;
  markdownTokens: number;
  tokenSavingsPercent: number;
  title?: string;
  contentType: string;
  authRequired: boolean;
  jsonLdCount: number;
  actionsCount: number;
  actions: string[];
  linksCount?: { internal: number; external: number };
  markdown?: string;
}

const HELP_TEXT = `ai-mirror — Inspect, convert, and mirror HTML for AI agents

Usage:
  ai-mirror inspect <url-or-file> [options]   Preview Markdown twin, token savings, JSON-LD & actions
  ai-mirror openapi <url-or-file> [options]   Emit OpenAPI 3.1 JSON for detected form actions
  ai-mirror mcp <url-or-file> [options]       Emit MCP tool definitions JSON for detected form actions
  ai-mirror build <dir> [options]             Generate .md twins, llms.txt, llms-full.txt & actions.json

Options:
  --json                 Output JSON summary (inspect)
  --markdown             Print converted Markdown body (inspect)
  --frontmatter          Include YAML frontmatter (default: true for inspect)
  --minimal              Disable Agentic Markdown (equivalent to agentic: false)
  --base-url <url>       Override base URL for resolving relative links
  --title <text>         Site title (build / openapi)
  --description <text>   Site description (build / openapi)
  --url <origin>         Canonical site origin (build)
  --help, -h             Show this help message
`;

async function loadInput(target: string): Promise<{ html: string; baseUrl?: string }> {
  if (target.startsWith('http://') || target.startsWith('https://')) {
    const res = await fetch(target, {
      headers: {
        accept: 'text/html,application/xhtml+xml',
        'user-agent': 'ai-mirror-cli/0.1',
      },
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch ${target}: HTTP ${res.status} ${res.statusText}`);
    }
    const html = await res.text();
    return { html, baseUrl: res.url || target };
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
  } = {},
): InspectSummary {
  const result = transformHtml(html, {
    agentic: !options.minimal,
    includeFrontmatter: options.includeFrontmatter ?? true,
    baseUrl: options.baseUrl,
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
    title: result.metadata.title,
    contentType: result.agentMetadata?.contentType ?? 'webpage',
    authRequired: result.agentMetadata?.authRequired ?? false,
    jsonLdCount: result.jsonLd?.length ?? 0,
    actionsCount: result.actions?.length ?? 0,
    actions: result.agentMetadata?.actions ?? [],
    linksCount: result.agentMetadata?.linksCount,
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
      markdown: { type: 'boolean', default: false },
      frontmatter: { type: 'boolean', default: true },
      minimal: { type: 'boolean', default: false },
      'base-url': { type: 'string' },
      title: { type: 'string' },
      description: { type: 'string' },
      url: { type: 'string' },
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

  if (command === 'inspect') {
    const input = await loadInput(target);
    const summary = buildInspectSummary(target, input.html, {
      baseUrl: values['base-url'] ?? input.baseUrl,
      minimal: values.minimal,
      includeFrontmatter: values.frontmatter,
      includeMarkdown: values.markdown || values.json,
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
      title: values.title ?? result.metadata.title ?? 'AI Mirror Actions API',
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

  if (command === 'build') {
    const report = await generateBuildMirror(target, {
      siteTitle: values.title,
      siteDescription: values.description,
      siteUrl: values.url,
      transform: {
        agentic: !values.minimal,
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

  process.stderr.write(`Unknown command "${command}".\n\n${HELP_TEXT}`);
  return 1;
}

// Run when executed directly as a CLI binary
const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith('cli/index.js') ||
    process.argv[1].endsWith('cli/index.cjs') ||
    process.argv[1].endsWith('ai-mirror'));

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
