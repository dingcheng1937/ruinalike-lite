import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// The comparison has its own entry point and never joins the combat build.
export default defineConfig({
  base: './',
  server: { host: '127.0.0.1', port: 5194, strictPort: true },
  build: {
    outDir: '../artifacts/classic-fps-check',
    rollupOptions: {
      input: ['classic-fps', 'classic-combat'].map(name => fileURLToPath(new URL('./' + name + '.html', import.meta.url))),
    },
  },
});
