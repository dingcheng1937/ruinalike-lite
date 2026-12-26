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
      '@combat-art': path.resolve(
        repoRoot,
        'packages/modules/depth-combat/components/hud/combat-art/base/index.ts',
      ),
      '@schema': path.resolve(repoRoot, 'packages/schema'),
      '@modules': path.resolve(repoRoot, 'packages/modules'),
    },
  },
  build: {
    outDir: path.resolve(repoRoot, 'dist'),
    emptyOutDir: true,
    sourcemap: !isRelease,
  },
  server: {
    fs: { allow: [repoRoot] },
    port: 5178,
    strictPort: false,
  },
});
