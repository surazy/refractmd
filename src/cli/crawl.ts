import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  actionsToOpenApi,
  findAllElements,
  generateActionsManifest,
  generateLlmsFullTxt,
  generateLlmsTxt,
  generateRobotsTxt,
  inferSectionFromPath,
  parseHtml,
  parseSitemapXml,
  transformHtml,
  type ActionsManifestPage,
  type AgentAction,
  type LlmsPageEntry,
} from '../core/index';

export interface CrawlOptions {
  /** Output directory where `.md` twins and manifests are written. @default './ai-mirror-out' */
  outDir?: string;
  /** Maximum number of HTML pages to crawl. @default 25 */
  maxPages?: number;
  /** Delay between requests in milliseconds. @default 0 */
  delayMs?: number;
  /** Seed queue from `/sitemap.xml` when available. @default true */
  useSitemap?: boolean;
  /** Site title override for generated manifests. */
  title?: string;
  /** Site description override for generated manifests. */
  description?: string;
  /** Disable Agentic Markdown (pure minimal prose mode). @default false */
  minimal?: boolean;
  /** Optional custom fetcher (useful for deterministic unit tests). */
  fetcher?: (url: string) => Promise<{ ok: boolean; status: number; contentType: string; body: string }>;
}

export interface CrawlReport {
  origin: string;
  outDir: string;
  pagesCrawled: number;
  totalActions: number;
  llmsTxtPath: string;
  llmsFullTxtPath: string;
  actionsJsonPath: string;
  openApiJsonPath: string;
  robotsTxtPath: string;
}

function urlToRelativeMdPath(urlStr: string): string {
  const parsed = new URL(urlStr);
  let pathname = parsed.pathname.replace(/^\/+/, '');
  if (!pathname || pathname.endsWith('/')) {
    pathname = `${pathname}index.md`;
  } else if (/\.html?$/i.test(pathname)) {
    pathname = pathname.replace(/\.html?$/i, '.md');
  } else if (!pathname.endsWith('.md')) {
    pathname = `${pathname}/index.md`;
  }
  return pathname;
}

function defaultFetcher(url: string) {
  return fetch(url, {
    headers: {
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.8',
      'user-agent': 'ai-mirror-crawler/0.1',
    },
  }).then(async (res) => ({
    ok: res.ok,
    status: res.status,
    contentType: res.headers.get('content-type') ?? '',
    body: await res.text(),
  }));
}

/**
 * Crawl a same-origin website (optionally seeded by `sitemap.xml`) and emit
 * a complete local Markdown mirror with `llms.txt`, `llms-full.txt`, `actions.json`,
 * `openapi.json`, and `robots.txt`.
 */
export async function crawlSite(
  startUrl: string,
  options: CrawlOptions = {},
): Promise<CrawlReport> {
  const start = new URL(startUrl);
  const origin = start.origin;
  const outDir = path.resolve(options.outDir ?? './ai-mirror-out');
  const maxPages = Math.max(1, options.maxPages ?? 25);
  const delayMs = Math.max(0, options.delayMs ?? 0);
  const fetcher = options.fetcher ?? defaultFetcher;

  const queue: string[] = [start.toString()];
  const queued = new Set<string>([start.toString()]);
  const visited = new Set<string>();

  const enqueue = (candidate: string): void => {
    try {
      const parsed = new URL(candidate, origin);
      if (parsed.origin !== origin) return;
      parsed.hash = '';
      const normalized = parsed.toString();
      if (!visited.has(normalized) && !queued.has(normalized)) {
        queued.add(normalized);
        queue.push(normalized);
      }
    } catch {
      // ignore invalid URLs
    }
  };

  if (options.useSitemap !== false) {
    try {
      const smRes = await fetcher(`${origin}/sitemap.xml`);
      if (smRes.ok && smRes.body.includes('<loc>')) {
        const parsed = parseSitemapXml(smRes.body);
        if (parsed.kind === 'urlset') {
          for (const entry of parsed.entries.slice(0, maxPages)) {
            enqueue(entry.loc);
          }
        }
      }
    } catch {
      // sitemap is optional
    }
  }

  await mkdir(outDir, { recursive: true });

  const llmsPages: LlmsPageEntry[] = [];
  const manifestPages: ActionsManifestPage[] = [];
  const allActions: AgentAction[] = [];

  while (queue.length > 0 && visited.size < maxPages) {
    const currentUrl = queue.shift()!;
    if (visited.has(currentUrl)) continue;
    visited.add(currentUrl);

    if (delayMs > 0 && visited.size > 1) {
      await new Promise((r) => setTimeout(r, delayMs));
    }

    let res;
    try {
      res = await fetcher(currentUrl);
    } catch {
      continue;
    }

    if (!res.ok || !res.contentType.toLowerCase().includes('text/html')) {
      continue;
    }

    // Discover same-origin links before noise stripping
    const root = parseHtml(res.body);
    for (const anchor of findAllElements(root, (el) => el.tag === 'a')) {
      const href = anchor.attrs.href?.trim();
      if (
        !href ||
        href.startsWith('#') ||
        href.toLowerCase().startsWith('javascript:') ||
        href.toLowerCase().startsWith('mailto:')
      ) {
        continue;
      }
      enqueue(new URL(href, currentUrl).toString());
    }

    const transformed = transformHtml(res.body, {
      agentic: !options.minimal,
      includeFrontmatter: true,
      baseUrl: currentUrl,
    });

    const relMd = urlToRelativeMdPath(currentUrl);
    const absMd = path.join(outDir, relMd);
    await mkdir(path.dirname(absMd), { recursive: true });
    await writeFile(absMd, transformed.markdown, 'utf8');

    const title = transformed.metadata.title || relMd.replace(/\.md$/, '');
    const mdUrl = `${origin}/${relMd}`;
    const section = inferSectionFromPath(new URL(currentUrl).pathname);

    llmsPages.push({
      title,
      url: mdUrl,
      description: transformed.metadata.description,
      section,
      content: transformed.markdown,
      contentType: transformed.agentMetadata?.contentType,
      authRequired: transformed.agentMetadata?.authRequired,
      actionsCount: transformed.actions?.length,
      estimatedTokens: transformed.estimatedTokens,
    });

    if (transformed.actions && transformed.actions.length > 0) {
      allActions.push(...transformed.actions);
      manifestPages.push({
        title,
        url: currentUrl,
        markdownUrl: mdUrl,
        contentType: transformed.agentMetadata?.contentType,
        authRequired: transformed.agentMetadata?.authRequired,
        estimatedTokens: transformed.estimatedTokens,
        actions: transformed.actions,
      });
    }
  }

  const siteTitle = options.title ?? new URL(origin).hostname;
  const llmsConfig = {
    title: siteTitle,
    description: options.description ?? `Mirrored Markdown index for ${origin}.`,
    pages: llmsPages,
  };

  const llmsTxtPath = path.join(outDir, 'llms.txt');
  const llmsFullTxtPath = path.join(outDir, 'llms-full.txt');
  const actionsJsonPath = path.join(outDir, 'actions.json');
  const openApiJsonPath = path.join(outDir, 'openapi.json');
  const robotsTxtPath = path.join(outDir, 'robots.txt');

  await writeFile(llmsTxtPath, generateLlmsTxt(llmsConfig), 'utf8');
  await writeFile(llmsFullTxtPath, generateLlmsFullTxt(llmsConfig), 'utf8');
  await writeFile(
    actionsJsonPath,
    JSON.stringify(
      generateActionsManifest({
        title: siteTitle,
        description: options.description,
        siteUrl: origin,
        pages: manifestPages,
      }),
      null,
      2,
    ),
    'utf8',
  );
  await writeFile(
    openApiJsonPath,
    JSON.stringify(
      actionsToOpenApi(allActions, {
        title: `${siteTitle} Actions API`,
        description: options.description,
        serverUrl: origin,
      }),
      null,
      2,
    ),
    'utf8',
  );
  await writeFile(
    robotsTxtPath,
    generateRobotsTxt({ siteUrl: origin }),
    'utf8',
  );

  return {
    origin,
    outDir,
    pagesCrawled: llmsPages.length,
    totalActions: allActions.length,
    llmsTxtPath,
    llmsFullTxtPath,
    actionsJsonPath,
    openApiJsonPath,
    robotsTxtPath,
  };
}
