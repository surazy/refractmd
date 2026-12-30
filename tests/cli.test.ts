import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildInspectSummary, runCli } from '../src/cli/index';

describe('CLI (ai-mirror)', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) await rm(dir, { recursive: true, force: true });
    }
  });

  async function makeFixture(): Promise<{ dir: string; file: string }> {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ai-mirror-cli-'));
    tempDirs.push(dir);
    const file = path.join(dir, 'index.html');
    await writeFile(
      file,
      `<!doctype html>
      <html>
        <head>
          <title>CLI Demo</title>
          <script type="application/ld+json">{"@type":"Product","name":"Widget"}</script>
        </head>
        <body>
          <nav>Lots of navigation links to drop</nav>
          <main>
            <h1>Widget</h1>
            <p>Clean summary.</p>
            <form action="/api/buy" method="POST" enctype="application/json" aria-label="Buy Widget">
              <input type="number" name="qty" value="1" required />
              <button type="submit">Buy</button>
            </form>
          </main>
        </body>
      </html>`,
      'utf8',
    );
    return { dir, file };
  }

  it('computes accurate inspect summary metrics', async () => {
    const { file } = await makeFixture();
    const html = await readFile(file, 'utf8');
    const summary = buildInspectSummary(file, html, { includeMarkdown: true });

    expect(summary.title).toBe('CLI Demo');
    expect(summary.contentType).toBe('product');
    expect(summary.jsonLdCount).toBe(1);
    expect(summary.actionsCount).toBe(1);
    expect(summary.actions).toEqual(['POST /api/buy']);
    expect(summary.markdown).toContain('### Action: Buy Widget');
  });

  it('executes inspect, openapi, mcp, and build commands cleanly', async () => {
    const { dir, file } = await makeFixture();
    const origWrite = process.stdout.write.bind(process.stdout);

    const capture = async (args: string[]): Promise<{ code: number; out: string }> => {
      let out = '';
      process.stdout.write = ((chunk: unknown) => {
        out += String(chunk);
        return true;
      }) as typeof process.stdout.write;
      try {
        const code = await runCli(args);
        return { code, out };
      } finally {
        process.stdout.write = origWrite;
      }
    };

    const inspectRes = await capture(['inspect', file, '--json']);
    expect(inspectRes.code).toBe(0);
    expect(JSON.parse(inspectRes.out).actionsCount).toBe(1);

    const openApiRes = await capture(['openapi', file]);
    expect(openApiRes.code).toBe(0);
    expect(JSON.parse(openApiRes.out).openapi).toBe('3.1.0');

    const mcpRes = await capture(['mcp', file]);
    expect(mcpRes.code).toBe(0);
    expect(JSON.parse(mcpRes.out).tools[0].name).toBe('buy_widget');

    const buildRes = await capture(['build', dir, '--title', 'CLI Build']);
    expect(buildRes.code).toBe(0);

    const llms = await readFile(path.join(dir, 'llms.txt'), 'utf8');
    expect(llms).toContain('# CLI Build');
    expect(llms).toContain('[product, 1 action,');

    const actionsJson = JSON.parse(await readFile(path.join(dir, 'actions.json'), 'utf8'));
    expect(actionsJson.totalActions).toBe(1);
  });
});
