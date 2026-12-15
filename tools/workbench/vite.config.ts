import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { workbenchApiPlugin } from './server/api-plugin.ts';

const workbenchRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(workbenchRoot, '../..');

export default defineConfig({
  root: workbenchRoot,
  plugins: [vue(), workbenchApiPlugin(repoRoot)],
  resolve: {
    alias: {
      '@schema': path.resolve(repoRoot, 'packages/schema'),
      '@core': path.resolve(repoRoot, 'packages/core'),
    },
  },
  server: {
    port: 5174,
    strictPort: false,
  },
});
