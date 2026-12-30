import { fileURLToPath } from 'node:url';
import { generateBuildMirror, type ViteAIMirrorOptions } from '../vite/index';

export interface AstroAIMirrorIntegration {
  name: string;
  hooks: {
    'astro:build:done': (args: { dir: URL; logger?: { info(msg: string): void } }) => Promise<void>;
  };
}

/**
 * Astro integration that hooks `astro:build:done` to generate parallel `.md` twins,
 * enriched `llms.txt`, `llms-full.txt`, and `actions.json` in the built output directory.
 */
export function aiMirrorAstro(options: ViteAIMirrorOptions = {}): AstroAIMirrorIntegration {
  return {
    name: 'ai-mirror',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const outDir = options.outDir ?? fileURLToPath(dir);
        const report = await generateBuildMirror(outDir, options);
        if (!options.silent) {
          logger?.info(
            `[ai-mirror] Generated ${report.pages.length} markdown twin(s), llms.txt, and actions.json`,
          );
        }
      },
    },
  };
}
