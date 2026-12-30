import { defineConfig } from 'tsup';

export default defineConfig([
  {
    entry: {
      index: 'src/index.ts',
      'core/index': 'src/core/index.ts',
      'fastify/index': 'src/fastify/index.ts',
      'express/index': 'src/express/index.ts',
      'hono/index': 'src/hono/index.ts',
      'cloudflare/index': 'src/cloudflare/index.ts',
      'next/index': 'src/next/index.ts',
      'vite/index': 'src/vite/index.ts',
    },
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: true,
    clean: true,
    splitting: false,
    treeshake: true,
    target: 'es2022',
    platform: 'neutral',
    external: [
      'fastify',
      'next',
      'vite',
      'node:fs',
      'node:fs/promises',
      'node:http',
      'node:path',
      'node:util',
    ],
    outExtension({ format }) {
      return {
        js: format === 'cjs' ? '.cjs' : '.js',
      };
    },
  },
  {
    entry: {
      'cli/index': 'src/cli/index.ts',
    },
    format: ['esm'],
    dts: true,
    sourcemap: true,
    clean: false,
    splitting: false,
    treeshake: true,
    target: 'es2022',
    platform: 'node',
    banner: {
      js: '#!/usr/bin/env node',
    },
    external: ['node:fs', 'node:fs/promises', 'node:path', 'node:util'],
    outExtension() {
      return { js: '.js' };
    },
  },
]);
