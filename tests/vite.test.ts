import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { refractMdPlugin, generateBuildMirror } from '../src/vite/index';

describe('refractmd/vite', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        await rm(dir, { recursive: true, force: true });
      }
    }
  });

  async function createFixtureDist(): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'refractmd-vite-'));
    tempDirs.push(dir);

    await mkdir(path.join(dir, 'docs'), { recursive: true });
    await writeFile(
      path.join(dir, 'index.html'),
      `<!doctype html><html><head><title>Home Page</title><meta name="description" content="Main landing page"></head><body><nav>Nav</nav><main><h1>Welcome</h1><p>Explore our <a href="/docs/guide.html">guide</a>.</p></main><footer>Footer</footer></body></html>`,
      'utf8',
    );
    await writeFile(
      path.join(dir, 'docs', 'guide.html'),
      `<!doctype html><html><head><title>User Guide</title><meta name="description" content="Step-by-step instructions"></head><body><main><h1>User Guide</h1><p>Install and run.</p></main></body></html>`,
      'utf8',
    );

    return dir;
  }

  it('generates parallel .md files, injects head links, and writes llms.txt & llms-full.txt', async () => {
    const dist = await createFixtureDist();

    const report = await generateBuildMirror(dist, {
      siteTitle: 'My Vite Site',
      siteDescription: 'Static site with AI twins',
      siteUrl: 'https://vite-demo.example.com',
      silent: true,
    });

    expect(report.pages).toHaveLength(2);

    const indexMd = await readFile(path.join(dist, 'index.md'), 'utf8');
    expect(indexMd).toContain('# Welcome');
    expect(indexMd).toContain('[guide](https://vite-demo.example.com/docs/guide.html)');
    expect(indexMd).not.toContain('Footer');

    const guideMd = await readFile(path.join(dist, 'docs', 'guide.md'), 'utf8');
    expect(guideMd).toContain('# User Guide');

    const indexHtml = await readFile(path.join(dist, 'index.html'), 'utf8');
    expect(indexHtml).toContain(
      '<link rel="alternate" type="text/markdown" href="/index.md" title="Home Page">',
    );
    expect(indexHtml).toContain(
      '<link rel="describedby" type="text/plain" href="https://vite-demo.example.com/llms.txt">',
    );

    const llmsTxt = await readFile(path.join(dist, 'llms.txt'), 'utf8');
    expect(llmsTxt).toContain('# My Vite Site');
    expect(llmsTxt).toContain('> Static site with AI twins');
    expect(llmsTxt).toContain('## Pages');
    expect(llmsTxt).toContain('## Docs');
    expect(llmsTxt).toContain(
      '- [Home Page](https://vite-demo.example.com/index.md): Main landing page',
    );
    expect(llmsTxt).toContain(
      '- [User Guide](https://vite-demo.example.com/docs/guide.md): Step-by-step instructions',
    );

    const llmsFull = await readFile(path.join(dist, 'llms-full.txt'), 'utf8');
    expect(llmsFull).toContain('# My Vite Site');
    expect(llmsFull).toContain('# Welcome');
    expect(llmsFull).toContain('# User Guide');
  });

  it('executes closeBundle hook cleanly via refractMdPlugin', async () => {
    const dist = await createFixtureDist();
    const plugin = refractMdPlugin({
      siteTitle: 'Plugin Hook Test',
      outDir: dist,
      silent: true,
    });

    const closeBundle = plugin.closeBundle as (() => Promise<void>) | undefined;
    expect(typeof closeBundle).toBe('function');
    await closeBundle?.();

    const llmsTxt = await readFile(path.join(dist, 'llms.txt'), 'utf8');
    expect(llmsTxt).toContain('# Plugin Hook Test');
    const guideMd = await readFile(path.join(dist, 'docs', 'guide.md'), 'utf8');
    expect(guideMd).toContain('# User Guide');
  });
});
