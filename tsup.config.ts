import { defineConfig } from 'tsup';

export default defineConfig([
  {
    entry: {
      index: 'src/index.ts',
      'core/index': 'src/core/index.ts',
      'mcp/index': 'src/mcp/index.ts',
      'fastify/index': 'src/fastify/index.ts',
      'express/index': 'src/express/index.ts',
      'hono/index': 'src/hono/index.ts',
      'cloudflare/index': 'src/cloudflare/index.ts',
      'next/index': 'src/next/index.ts',
      'vite/index': 'src/vite/index.ts',
      'astro/index': 'src/astro/index.ts',
      'sveltekit/index': 'src/sveltekit/index.ts',
      'nuxt/index': 'src/nuxt/index.ts',
    },
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: false,
    minify: true,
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
      'node:url',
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
    sourcemap: false,
    minify: true,
    clean: false,
    splitting: false,
    treeshake: true,
    target: 'es2022',
    platform: 'node',
    banner: {
      js: '#!/usr/bin/env node',
    },
    external: [
      'node:fs',
      'node:fs/promises',
      'node:path',
      'node:url',
      'node:util',
    ],
    outExtension() {
      return { js: '.js' };
    },
  },
]);
