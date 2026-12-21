import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

const labRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(labRoot, '../..');

export default defineConfig({
  root: labRoot,
  define: { __RUINALIKE_TEST_HOOK__: true },
  plugins: [vue()],
  resolve: {
    alias: {
      '@combat-art': path.resolve(repoRoot, 'games/rpd-last-roll/combat-art/index.ts'),
      '@schema': path.resolve(repoRoot, 'packages/schema'),
      '@core': path.resolve(repoRoot, 'packages/core'),
      '@modules': path.resolve(repoRoot, 'packages/modules'),
    },
  },
  server: {
    fs: { allow: [repoRoot] },
    port: 5175,
    strictPort: false,
  },
});
