import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';
import {
  generateActionsManifest,
  generateLlmsFullTxt,
  generateLlmsTxt,
  inferSectionFromPath,
  injectMarkdownLink,
  transformHtml,
  type ActionsManifestPage,
  type LlmsPageEntry,
  type TransformOptions,
} from '../core/index';

export interface ViteRefractMDOptions {
  /**
   * Site title placed at the top of generated `llms.txt`.
   * @default 'Documentation'
   */
  siteTitle?: string;
  /**
   * Site description placed as a blockquote beneath the title in `llms.txt`.
   */
  siteDescription?: string;
  /**
   * Extra prose added between description and page sections in `llms.txt`.
   */
  siteDetails?: string;
  /**
   * Canonical origin (e.g. `'https://example.com'`) prepended to links in `llms.txt`
   * and used to resolve relative links inside generated Markdown files.
   */
  siteUrl?: string;
  /**
   * Explicit section ordering for `llms.txt`.
   */
  sectionOrder?: string[];
  /**
   * Custom output directory override. Defaults to Vite's resolved `build.outDir`.
   */
  outDir?: string;
  /**
   * Include filter for HTML file relative paths (POSIX separators).
   */
  include?: (relativePath: string) => boolean;
  /**
   * Exclude filter for HTML file relative paths (POSIX separators).
   */
  exclude?: (relativePath: string) => boolean;
  /**
   * Custom resolver mapping a relative HTML path to an `llms.txt` section name.
   */
  sectionResolver?: (relativePath: string) => string;
  /**
   * Also emit `llms-full.txt` alongside `llms.txt`.
   * @default true
   */
  generateLlmsFull?: boolean;
  /**
   * Also emit `actions.json` manifest describing discovered forms and MCP tools.
   * @default true
   */
  generateActionsJson?: boolean;
  /**
   * Inject `<link rel="alternate" type="text/markdown">` and
   * `<link rel="describedby" type="text/plain" href="/llms.txt">` into emitted HTML files.
   * @default true
   */
  injectHeadLink?: boolean;
  /**
   * Options forwarded to `transformHtml()`.
   */
  transform?: TransformOptions;
  /**
   * Silence informational logs during build.
   * @default false
   */
  silent?: boolean;
}

export interface BuildMirrorReport {
  outDir: string;
  pages: Array<{
    htmlPath: string;
    markdownPath: string;
    title: string;
    url: string;
  }>;
  llmsTxtPath: string;
  llmsFullTxtPath?: string;
  actionsJsonPath?: string;
}

async function scanHtmlFiles(dir: string, baseDir: string = dir): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const results: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await scanHtmlFiles(fullPath, baseDir)));
    } else if (entry.isFile() && /\.html?$/i.test(entry.name)) {
      const rel = path.relative(baseDir, fullPath).split(path.sep).join('/');
      results.push(rel);
    }
  }

  return results.sort((a, b) => a.localeCompare(b));
}

function joinSiteUrl(siteUrl: string | undefined, relPath: string): string {
  const normalizedPath = `/${relPath.replace(/^\/+/, '')}`;
  if (!siteUrl) return normalizedPath;
  return `${siteUrl.replace(/\/+$/, '')}${normalizedPath}`;
}

function humanizeFilename(relPath: string): string {
  const withoutExt = relPath.replace(/\.html?$/i, '');
  const trimmed = withoutExt.replace(/(?:^|\/)index$/i, '') || 'Home';
  const base = trimmed.split('/').pop() || 'Home';
  return base
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function extractFirstHeading(markdown: string): string | undefined {
  const match = markdown.match(/^#\s+(.+)$/m);
  return match?.[1]?.trim();
}

/**
 * Scan a build output directory for emitted HTML files, write parallel `.md` twins,
 * optionally inject `<link>` discovery tags into HTML files, and emit `llms.txt`
 * (and optionally `llms-full.txt`).
 */
export async function generateBuildMirror(
  outDir: string,
  options: ViteRefractMDOptions = {},
): Promise<BuildMirrorReport> {
  const resolvedOutDir = path.resolve(outDir);
  const allHtmlFiles = await scanHtmlFiles(resolvedOutDir);

  const htmlFiles = allHtmlFiles.filter((relPath) => {
    if (options.include && !options.include(relPath)) return false;
    if (options.exclude && options.exclude(relPath)) return false;
    return true;
  });

  const llmsPages: LlmsPageEntry[] = [];
  const manifestPages: ActionsManifestPage[] = [];
  const reportPages: BuildMirrorReport['pages'] = [];
  const generateLlmsFull = options.generateLlmsFull ?? true;
  const generateActionsJson = options.generateActionsJson ?? true;
  const injectHeadLink = options.injectHeadLink ?? true;
  const llmsTxtUrl = joinSiteUrl(options.siteUrl, 'llms.txt');

  for (const relHtml of htmlFiles) {
    const absHtml = path.join(resolvedOutDir, relHtml);
    const relMd = relHtml.replace(/\.html?$/i, '.md');
    const absMd = path.join(resolvedOutDir, relMd);

    const html = await readFile(absHtml, 'utf8');
    const pageUrl = joinSiteUrl(options.siteUrl, relHtml);
    const mdUrl = joinSiteUrl(options.siteUrl, relMd);

    const transformed = transformHtml(html, {
      ...options.transform,
      baseUrl: options.transform?.baseUrl ?? (options.siteUrl ? pageUrl : undefined),
    });

    await mkdir(path.dirname(absMd), { recursive: true });
    await writeFile(absMd, transformed.markdown, 'utf8');

    const title =
      transformed.metadata.title ||
      extractFirstHeading(transformed.markdown) ||
      humanizeFilename(relHtml);

    if (injectHeadLink) {
      const injected = injectMarkdownLink(html, `/${relMd}`, {
        title,
        llmsTxtUrl: options.siteUrl ? llmsTxtUrl : '/llms.txt',
      });
      if (injected !== html) {
        await writeFile(absHtml, injected, 'utf8');
      }
    }

    const section = options.sectionResolver
      ? options.sectionResolver(relHtml)
      : inferSectionFromPath(relHtml);

    llmsPages.push({
      title,
      url: mdUrl,
      description: transformed.metadata.description,
      section,
      content: generateLlmsFull ? transformed.markdown : undefined,
      contentType: transformed.agentMetadata?.contentType,
      authRequired: transformed.agentMetadata?.authRequired,
      actionsCount: transformed.actions?.length,
      estimatedTokens: transformed.estimatedTokens,
    });

    if (generateActionsJson && transformed.actions && transformed.actions.length > 0) {
      manifestPages.push({
        title,
        url: pageUrl,
        markdownUrl: mdUrl,
        contentType: transformed.agentMetadata?.contentType,
        authRequired: transformed.agentMetadata?.authRequired,
        estimatedTokens: transformed.estimatedTokens,
        actions: transformed.actions,
      });
    }

    reportPages.push({
      htmlPath: absHtml,
      markdownPath: absMd,
      title,
      url: mdUrl,
    });
  }

  const llmsConfig = {
    title: options.siteTitle ?? 'Documentation',
    description: options.siteDescription,
    details: options.siteDetails,
    pages: llmsPages,
    sectionOrder: options.sectionOrder,
  };

  const llmsTxtPath = path.join(resolvedOutDir, 'llms.txt');
  await writeFile(llmsTxtPath, generateLlmsTxt(llmsConfig), 'utf8');

  let llmsFullTxtPath: string | undefined;
  if (generateLlmsFull) {
    llmsFullTxtPath = path.join(resolvedOutDir, 'llms-full.txt');
    await writeFile(llmsFullTxtPath, generateLlmsFullTxt(llmsConfig), 'utf8');
  }

  let actionsJsonPath: string | undefined;
  if (generateActionsJson) {
    actionsJsonPath = path.join(resolvedOutDir, 'actions.json');
    const manifest = generateActionsManifest({
      title: options.siteTitle ?? 'Documentation',
      description: options.siteDescription,
      siteUrl: options.siteUrl,
      pages: manifestPages,
    });
    await writeFile(actionsJsonPath, JSON.stringify(manifest, null, 2), 'utf8');
  }

  return {
    outDir: resolvedOutDir,
    pages: reportPages,
    llmsTxtPath,
    llmsFullTxtPath,
    actionsJsonPath,
  };
}

/**
 * Vite / Rollup plugin that scans emitted HTML files during `closeBundle`,
 * generates parallel `.md` twins in `dist/`, and emits a valid `llms.txt`
 * (plus optional `llms-full.txt` and `actions.json`).
 */
export function refractMdPlugin(options: ViteRefractMDOptions = {}): Plugin {
  let resolvedOutDir = options.outDir ?? 'dist';
  let rootDir = process.cwd();

  return {
    name: 'refractmd',
    apply: 'build',

    configResolved(config: ResolvedConfig) {
      rootDir = config.root || process.cwd();
      if (!options.outDir) {
        resolvedOutDir = path.resolve(rootDir, config.build.outDir);
      } else {
        resolvedOutDir = path.isAbsolute(options.outDir)
          ? options.outDir
          : path.resolve(rootDir, options.outDir);
      }
    },

    async closeBundle() {
      const targetDir = path.isAbsolute(resolvedOutDir)
        ? resolvedOutDir
        : path.resolve(rootDir, resolvedOutDir);

      try {
        const report = await generateBuildMirror(targetDir, options);
        if (!options.silent) {
          console.log(
            `[refractmd] Generated ${report.pages.length} markdown twin(s), llms.txt${report.actionsJsonPath ? ', and actions.json' : ''} in ${report.outDir}`,
          );
        }
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code === 'ENOENT') {
          return;
        }
        throw err;
      }
    },
  };
}
