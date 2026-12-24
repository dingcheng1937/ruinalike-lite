import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

const appRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(appRoot, '../..');
const isRelease = process.env.RUINALIKE_RELEASE === '1';

export default defineConfig({
  root: appRoot,
  base: './',
  plugins: [vue()],
  define: {
    __RUINALIKE_TEST_HOOK__: JSON.stringify(!isRelease),
  },
  resolve: {
    alias: {
      '@combat-art': path.resolve(repoRoot, 'games/rpd-last-roll/combat-art/index.ts'),
      '@schema': path.resolve(repoRoot, 'packages/schema'),
      '@core': path.resolve(repoRoot, 'packages/core'),
      '@modules': path.resolve(repoRoot, 'packages/modules'),
    },
  },
  build: {
    rollupOptions: {
      input: ['index.html', 'embers.html', 'survival.html'].map((page) => path.resolve(appRoot, page)),
    },
    outDir: path.resolve(repoRoot, 'artifacts/spectrum-breach/web'),
    emptyOutDir: true,
    sourcemap: !isRelease,
  },
  server: {
    fs: { allow: [repoRoot] },
    port: 5176,
    strictPort: false,
  },
});
