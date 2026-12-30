import { fileURLToPath } from 'node:url';
import { generateBuildMirror, type ViteRefractMDOptions } from '../vite/index';

export interface AstroRefractMDIntegration {
  name: string;
  hooks: {
    'astro:build:done': (args: { dir: URL; logger?: { info(msg: string): void } }) => Promise<void>;
  };
}

/**
 * Astro integration that hooks `astro:build:done` to generate parallel `.md` twins,
 * enriched `llms.txt`, `llms-full.txt`, and `actions.json` in the built output directory.
 */
export function refractMdAstro(options: ViteRefractMDOptions = {}): AstroRefractMDIntegration {
  return {
    name: 'refractmd',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const outDir = options.outDir ?? fileURLToPath(dir);
        const report = await generateBuildMirror(outDir, options);
        if (!options.silent) {
          logger?.info(
            `[refractmd] Generated ${report.pages.length} markdown twin(s), llms.txt, and actions.json`,
          );
        }
      },
    },
  };
}
