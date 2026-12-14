import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import yaml from 'js-yaml';
import { Compiler } from 'inkjs/full';

const root = path.dirname(fileURLToPath(import.meta.url));
const activeGame = process.env.GAME || 'rpd-demo';

function yamlPlugin(): Plugin {
  return {
    name: 'ruinalike-yaml',
    transform(code, id) {
      const cleanId = id.split('?')[0];
      if (!cleanId.endsWith('.yaml') && !cleanId.endsWith('.yml')) return null;
      const parsed = yaml.load(code) ?? {};
      return {
        code: `export default ${JSON.stringify(parsed)};`,
        map: null,
      };
    },
  };
}

function inkPlugin(): Plugin {
  return {
    name: 'ruinalike-ink',
    transform(code, id) {
      const cleanId = id.split('?')[0];
      if (!cleanId.endsWith('.ink')) return null;
      const compiler = new Compiler(code);
      let story: ReturnType<Compiler['Compile']> | null = null;
      try {
        story = compiler.Compile();
      } catch {
        /* compiler.errors has full details */
      }
      if (compiler.errors.length > 0 || !story) {
        throw new Error(`Ink 编译失败 (${cleanId}):\n${compiler.errors.join('\n')}`);
      }
      const storyJsonText = story.ToJson();
      if (!storyJsonText) {
        throw new Error(`Ink 序列化失败 (${cleanId})`);
      }
      return {
        code: `export default ${storyJsonText};`,
        map: null,
      };
    },
  };
}

function activeGamePlugin(gameDirName: string): Plugin {
  const virtualId = 'virtual:active-game';
  const resolvedVirtualId = `\0${virtualId}`;
  const gameDir = path.resolve(root, 'games', gameDirName);
  const toPosix = (p: string) => p.split(path.sep).join('/');

  return {
    name: 'ruinalike-active-game',
    resolveId(id) {
      if (id === virtualId) return resolvedVirtualId;
      return null;
    },
    load(id) {
      if (id !== resolvedVirtualId) return null;
      if (!fs.existsSync(gameDir)) {
        throw new Error(`未找到游戏目录: ${gameDir}`);
      }
      const p = (file: string) => toPosix(path.join(gameDir, file));
      return [
        `import manifest from ${JSON.stringify(p('game.yaml'))};`,
        `import region from ${JSON.stringify(p('region.yaml'))};`,
        `import items from ${JSON.stringify(p('items.yaml'))};`,
        `import quests from ${JSON.stringify(p('quests.yaml'))};`,
        `import story from ${JSON.stringify(p('story.ink'))};`,
        `export default { manifest, region, items, quests, story };`,
      ].join('\n');
    },
  };
}

export default defineConfig({
  plugins: [vue(), yamlPlugin(), inkPlugin(), activeGamePlugin(activeGame)],
  publicDir: path.resolve(root, 'games', activeGame, 'public'),
  resolve: {
    alias: {
      '@core': path.resolve(root, 'packages/core'),
      '@modules': path.resolve(root, 'packages/modules'),
      '@games': path.resolve(root, 'games'),
    },
  },
  server: {
    port: 5173,
    strictPort: false,
  },
});
