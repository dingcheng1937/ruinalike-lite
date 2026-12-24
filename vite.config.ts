import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import yaml from 'js-yaml';
import { compileInkEntry } from './tools/shared/ink-loader.ts';

const root = path.dirname(fileURLToPath(import.meta.url));
const gameRoot = process.env.TEST_FIXTURE === '1' ? 'tests/fixtures' : 'games';
const activeGame = process.env.GAME || 'rpd-prologue';

function yamlPlugin(): Plugin {
  return {
    name: 'ruinalike-yaml',
    transform(code, id) {
      if (id.includes('?raw')) return null;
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
    transform(_code, id) {
      const cleanId = id.split('?')[0];
      if (!cleanId.endsWith('.ink')) return null;
      const result = compileInkEntry(cleanId);
      for (const file of result.includedFiles) {
        this.addWatchFile(file);
      }
      if (result.errors.length > 0 || !result.storyJsonText) {
        const msg = result.errors
          .map((e) => `${e.file}${e.line ? `:${e.line}` : ''}: ${e.message}`)
          .join('\n');
        throw new Error(`Ink 编译失败 (${cleanId}):\n${msg || '序列化失败'}`);
      }
      return {
        code: `export default ${result.storyJsonText};`,
        map: null,
      };
    },
  };
}

function activeGamePlugin(gameDirName: string, enableDevTools: boolean): Plugin {
  const virtualGameId = 'virtual:active-game';
  const resolvedGameId = `\0${virtualGameId}`;
  const virtualModulesId = 'virtual:active-modules';
  const resolvedModulesId = `\0${virtualModulesId}`;
  const virtualThemeId = 'virtual:active-theme';
  const resolvedThemeId = `\0${virtualThemeId}`;
  const virtualDevToolsId = 'virtual:dev-tools';
  const resolvedDevToolsId = `\0${virtualDevToolsId}`;

  const gameDir = path.resolve(root, gameRoot, gameDirName);
  const modulesRoot = path.resolve(root, 'packages', 'modules');
  const toPosix = (p: string) => p.split(path.sep).join('/');

  return {
    name: 'ruinalike-active-game',
    resolveId(id) {
      if (id === virtualGameId) return resolvedGameId;
      if (id === virtualModulesId) return resolvedModulesId;
      if (id === virtualThemeId) return resolvedThemeId;
      if (id === virtualDevToolsId) return resolvedDevToolsId;
      return null;
    },
    load(id) {
      if (id === resolvedGameId) {
        if (!fs.existsSync(gameDir)) {
          throw new Error(`未找到游戏目录: ${gameDir}`);
        }
        const p = (file: string) => toPosix(path.join(gameDir, file));
        const filesYamlPath = path.join(gameDir, 'files.yaml');
        const hasFiles = fs.existsSync(filesYamlPath);
        if (hasFiles) {
          this.addWatchFile(filesYamlPath);
        }
        const fpsPath = path.join(gameDir, 'corridor-fps.yaml');
        const active = yaml.load(fs.readFileSync(path.join(gameDir, 'game.yaml'), 'utf8')) as {modules?: string[]};
        const hasFps = active.modules?.includes('corridor-fps') && fs.existsSync(fpsPath);
        if (hasFps) this.addWatchFile(fpsPath);
        const combatYamlPath = path.join(gameDir, 'combat.yaml');
        const hasCombat = fs.existsSync(combatYamlPath);
        if (hasCombat) {
          this.addWatchFile(combatYamlPath);
        }
        const gridCaseYamlPath = path.join(gameDir, 'grid-case.yaml');
        const hasGridCase = fs.existsSync(gridCaseYamlPath);
        if (hasGridCase) {
          this.addWatchFile(gridCaseYamlPath);
        }
        return [
          `import manifest from ${JSON.stringify(p('game.yaml'))};`,
          `import region from ${JSON.stringify(p('region.yaml'))};`,
          `import items from ${JSON.stringify(p('items.yaml'))};`,
          `import quests from ${JSON.stringify(p('quests.yaml'))};`,
          hasFiles
            ? `import files from ${JSON.stringify(p('files.yaml'))};`
            : 'const files = { files: {} };',
          hasFps
            ? `import corridorFps from ${JSON.stringify(p('corridor-fps.yaml'))};`
            : '',
          hasCombat
            ? `import combat from ${JSON.stringify(p('combat.yaml'))};`
            : 'const combat = undefined;',
          hasGridCase
            ? `import gridCase from ${JSON.stringify(p('grid-case.yaml'))};`
            : 'const gridCase = undefined;',
          `import story from ${JSON.stringify(p('story.ink'))};`,
          `export default { manifest, region, items, quests, files, combat, ${hasFps ? 'corridorFps, ' : ''}gridCase, story };`,
        ].join('\n');
      }

      if (id === resolvedModulesId) {
        const manifestPath = path.join(gameDir, 'game.yaml');
        this.addWatchFile(manifestPath);
        const manifest = (yaml.load(fs.readFileSync(manifestPath, 'utf8')) ?? {}) as {
          modules?: string[];
        };
        const enabledIds = Array.isArray(manifest.modules) ? manifest.modules : [];
        const imports: string[] = [];
        const refs: string[] = [];

        enabledIds.forEach((modId, idx) => {
          const entryPath = path.join(modulesRoot, modId, 'index.ts');
          if (!fs.existsSync(entryPath)) {
            throw new Error(`game.yaml 声明了不存在的可选模块: "${modId}" (${entryPath})`);
          }
          const varName = `mod_${idx}`;
          imports.push(`import ${varName} from ${JSON.stringify(toPosix(entryPath))};`);
          refs.push(varName);
        });

        return [...imports, `export default [${refs.join(', ')}];`].join('\n');
      }

      if (id === resolvedThemeId) {
        const themePath = path.join(gameDir, 'theme.css');
        if (fs.existsSync(themePath)) {
          this.addWatchFile(themePath);
          return `import ${JSON.stringify(toPosix(themePath))};\nexport default true;`;
        }
        return `export default false;`;
      }

      if (id === resolvedDevToolsId) {
        if (!enableDevTools) {
          return 'export default { DebugDrawer: null, walkthrough: null };';
        }
        const drawerPath = toPosix(path.resolve(root, 'packages', 'core', 'dev', 'DebugDrawer.vue'));
        const walkthroughPath = path.join(gameDir, 'walkthrough.yaml');
        const hasWalkthrough = fs.existsSync(walkthroughPath);
        if (hasWalkthrough) {
          this.addWatchFile(walkthroughPath);
        }
        return [
          `import DebugDrawer from ${JSON.stringify(drawerPath)};`,
          hasWalkthrough
            ? `import walkthrough from ${JSON.stringify(toPosix(walkthroughPath))};`
            : 'const walkthrough = null;',
          'export default { DebugDrawer, walkthrough };',
        ].join('\n');
      }

      return null;
    },
  };
}

export default defineConfig(({ command }) => {
  const isRelease = process.env.RUINALIKE_RELEASE === '1';
  const isDevServe = command === 'serve' && !isRelease;
  const enableTestHook = !isRelease;
  const outDir = process.env.OUT_DIR || 'dist';
  const baseUrl = process.env.BASE_URL || (isRelease ? './' : '/');

  const art = path.resolve(root, gameRoot, activeGame, 'combat-art/index.ts');
  return {
    base: baseUrl,
    plugins: [vue(), yamlPlugin(), inkPlugin(), activeGamePlugin(activeGame, isDevServe)],
    publicDir: path.resolve(root, gameRoot, activeGame, 'public'),
    build: {
      outDir: path.resolve(root, outDir),
      emptyOutDir: true,
      sourcemap: !isRelease,
    },
    define: {
      __RUINALIKE_DEV_TOOLS__: JSON.stringify(isDevServe),
      __RUINALIKE_TEST_HOOK__: JSON.stringify(enableTestHook),
    },
    resolve: {
      alias: {
        '@combat-art': fs.existsSync(art) ? art : path.resolve(root, 'packages/modules/depth-combat/no-art.ts'),
        '@schema': path.resolve(root, 'packages/schema'),
        '@core': path.resolve(root, 'packages/core'),
        '@modules': path.resolve(root, 'packages/modules'),
        '@games': path.resolve(root, gameRoot),
      },
    },
    server: {
      port: 5173,
      strictPort: false,
    },
  };
});
