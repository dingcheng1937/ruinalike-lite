import path from 'node:path';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { catalog, readGame, waves } from './sprint-kit.ts';
const game = path.resolve('games/rpd-last-roll');
const active = readGame('game').modules;
for (const id of ['grid-case', 'depth-combat']) {
  if (!active.includes(id)) throw new Error('短局需要启用 ' + id);
}
export default defineConfig({
  root: path.join(game, 'sprint'),
  base: './',
  publicDir: path.join(game, 'public'),
  plugins: [vue()],
  resolve: { alias: { '@combat-art': path.join(game, 'combat-art/index.ts') } },
  define: { __SPRINT__: JSON.stringify({ catalog, waves }) },
  build: { outDir: path.resolve('artifacts/sprint/web'), emptyOutDir: true, assetsInlineLimit: 0 },
});
