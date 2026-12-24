import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';
import yaml from 'js-yaml';
import {
  DepthCombatCatalogSchema,
  FilesCatalogSchema,
  formatZodIssues,
  GameManifestSchema,
  GridCaseCatalogSchema,
  CorridorFpsCatalogSchema,
  ItemsCatalogSchema,
  QuestsCatalogSchema,
  RegionDefSchema,
  WalkthroughDefSchema,
  type GameBundle,
  type WalkthroughDef,
} from '../../packages/schema/index.ts';
import type { HeadlessModuleHooks } from '../../packages/core/engine/module-hooks.ts';
import {
  runWalkthroughSteps,
  runWalkthroughSuite,
  type WalkthroughRunResult,
  type WalkthroughSuiteResult,
} from '../../packages/core/engine/session.ts';
import { compileInkEntry } from '../shared/ink-loader.ts';

export function loadGameBundleFromDisk(gameDir: string): {
  bundle: GameBundle;
  walkthrough: WalkthroughDef;
} {
  const manifest = GameManifestSchema.parse(
    yaml.load(fs.readFileSync(path.join(gameDir, 'game.yaml'), 'utf8')),
  );
  const region = RegionDefSchema.parse(
    yaml.load(fs.readFileSync(path.join(gameDir, 'region.yaml'), 'utf8')),
  );
  const items = ItemsCatalogSchema.parse(
    yaml.load(fs.readFileSync(path.join(gameDir, 'items.yaml'), 'utf8')),
  );
  const quests = QuestsCatalogSchema.parse(
    yaml.load(fs.readFileSync(path.join(gameDir, 'quests.yaml'), 'utf8')),
  );
  const filesPath = path.join(gameDir, 'files.yaml');
  const files = fs.existsSync(filesPath)
    ? FilesCatalogSchema.parse(yaml.load(fs.readFileSync(filesPath, 'utf8')))
    : { files: {} };
  const combatPath = path.join(gameDir, 'combat.yaml');
  const combat = fs.existsSync(combatPath)
    ? DepthCombatCatalogSchema.parse(yaml.load(fs.readFileSync(combatPath, 'utf8')))
    : undefined;
  const fpsPath = path.join(gameDir, 'corridor-fps.yaml');
  const corridorFps = fs.existsSync(fpsPath)
    ? CorridorFpsCatalogSchema.parse(yaml.load(fs.readFileSync(fpsPath, 'utf8')))
    : undefined;
  const gridCasePath = path.join(gameDir, 'grid-case.yaml');
  const gridCase = fs.existsSync(gridCasePath)
    ? GridCaseCatalogSchema.parse(yaml.load(fs.readFileSync(gridCasePath, 'utf8')))
    : undefined;

  const compiled = compileInkEntry(path.join(gameDir, 'story.ink'));
  if (compiled.errors.length > 0 || !compiled.storyJsonText) {
    const msg = compiled.errors.map((e) => `${e.file}${e.line ? `:${e.line}` : ''}: ${e.message}`).join('\n');
    throw new Error(`Ink 编译失败:\n${msg}`);
  }
  const story = JSON.parse(compiled.storyJsonText) as Record<string, unknown>;

  const walkthroughPath = path.join(gameDir, 'walkthrough.yaml');
  if (!fs.existsSync(walkthroughPath)) {
    throw new Error(`缺少通关脚本: ${walkthroughPath}`);
  }
  const rawWt = yaml.load(fs.readFileSync(walkthroughPath, 'utf8'));
  const wtRes = WalkthroughDefSchema.safeParse(rawWt);
  if (!wtRes.success) {
    throw new Error(formatZodIssues('walkthrough.yaml', wtRes.error).join('\n'));
  }

  return {
    bundle: { manifest, region, items, quests, files, combat, corridorFps, gridCase, story },
    walkthrough: wtRes.data,
  };
}

export async function loadHeadlessModulesForGame(
  modulesRoot: string,
  moduleIds: string[] = [],
): Promise<HeadlessModuleHooks[]> {
  const loaded: HeadlessModuleHooks[] = [];
  for (const modId of moduleIds) {
    const hooksPath = path.join(modulesRoot, modId, 'hooks.ts');
    if (!fs.existsSync(hooksPath)) continue;
    const modExports = (await import(pathToFileURL(hooksPath).href)) as Record<string, unknown>;
    for (const val of Object.values(modExports)) {
      if (
        val &&
        typeof val === 'object' &&
        'id' in val &&
        (val as { id?: unknown }).id === modId
      ) {
        loaded.push(val as HeadlessModuleHooks);
        break;
      }
    }
  }
  return loaded;
}

export async function runGameWalkthrough(
  gamesRoot: string,
  gameDirName: string,
): Promise<WalkthroughRunResult> {
  const gameDir = path.join(gamesRoot, gameDirName);
  const { bundle, walkthrough } = loadGameBundleFromDisk(gameDir);
  const modulesRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../packages/modules');
  const modules = await loadHeadlessModulesForGame(modulesRoot, bundle.manifest.modules ?? []);
  return runWalkthroughSteps(bundle, walkthrough, { modules });
}

export async function runGameWalkthroughSuite(
  gamesRoot: string,
  gameDirName: string,
  segmentId?: string,
): Promise<WalkthroughSuiteResult> {
  const gameDir = path.join(gamesRoot, gameDirName);
  const { bundle, walkthrough } = loadGameBundleFromDisk(gameDir);
  const modulesRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../packages/modules');
  const modules = await loadHeadlessModulesForGame(modulesRoot, bundle.manifest.modules ?? []);
  return runWalkthroughSuite(bundle, walkthrough, { modules, segmentId });
}

const isCliEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCliEntry) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const gamesRoot = path.join(root, 'games');
  const args = process.argv.slice(2);
  const runAll = args.includes('--all');
  const segIdx = args.indexOf('--segment');
  const segmentId = segIdx >= 0 ? args[segIdx + 1] : undefined;
  const targets = runAll
    ? fs
        .readdirSync(gamesRoot, { withFileTypes: true })
        .filter((d) => d.isDirectory() && fs.existsSync(path.join(gamesRoot, d.name, 'walkthrough.yaml')))
        .map((d) => d.name)
    : [process.env.GAME || 'rpd-prologue'];

  if (targets.length === 0) {
    console.error('未找到包含 walkthrough.yaml 的游戏目录');
    process.exit(1);
  }

  let failed = false;
  for (const target of targets) {
    const suite = await runGameWalkthroughSuite(gamesRoot, target, segmentId);
    if (!suite.ok) {
      failed = true;
      for (const seg of suite.segments) {
        if (!seg.result.ok) {
          console.error(
            `FAIL walkthrough [${target}:${seg.id}] at step #${seg.result.failure?.stepIndex} (${seg.result.failure?.label ?? '-'}): ${seg.result.failure?.message}`,
          );
        }
      }
    } else {
      const segDesc =
        suite.segments.length > 1
          ? ` (${suite.segments.map((s) => `${s.id}:${s.result.stepsExecuted}`).join(', ')})`
          : '';
      console.log(
        `PASS walkthrough [${target}]: ${suite.totalSteps} steps completed${segDesc} (${suite.durationMs}ms)`,
      );
    }
  }

  if (failed) process.exit(1);
}
