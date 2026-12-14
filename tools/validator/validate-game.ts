import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { Compiler } from 'inkjs/full';
import {
  formatZodIssues,
  GameManifestSchema,
  ItemsCatalogSchema,
  QuestsCatalogSchema,
  RegionDefSchema,
} from '../../packages/schema/index.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const gamesRoot = path.join(root, 'games');
const modulesRoot = path.join(root, 'packages', 'modules');

function loadYaml(filePath: string): unknown {
  const raw = fs.readFileSync(filePath, 'utf8');
  return yaml.load(raw);
}

function validateSingleGame(gameDirName: string): {
  errors: string[];
  locationsCount: number;
  roadsCount: number;
  knotsCount: number;
} {
  const errors: string[] = [];
  const gameDir = path.join(gamesRoot, gameDirName);
  const publicDir = path.join(gameDir, 'public');

  for (const reqFile of ['game.yaml', 'region.yaml', 'items.yaml', 'quests.yaml', 'story.ink']) {
    if (!fs.existsSync(path.join(gameDir, reqFile))) {
      errors.push(`[${gameDirName}] 缺少必需文件: ${reqFile}`);
    }
  }
  if (errors.length > 0) return { errors, locationsCount: 0, roadsCount: 0, knotsCount: 0 };

  // Stage 1: Zod Schema validation (single source of truth shared with runtime)
  const manifestRes = GameManifestSchema.safeParse(loadYaml(path.join(gameDir, 'game.yaml')));
  if (!manifestRes.success) errors.push(...formatZodIssues('game.yaml', manifestRes.error));

  const regionRes = RegionDefSchema.safeParse(loadYaml(path.join(gameDir, 'region.yaml')));
  if (!regionRes.success) errors.push(...formatZodIssues('region.yaml', regionRes.error));

  const itemsRes = ItemsCatalogSchema.safeParse(loadYaml(path.join(gameDir, 'items.yaml')));
  if (!itemsRes.success) errors.push(...formatZodIssues('items.yaml', itemsRes.error));

  const questsRes = QuestsCatalogSchema.safeParse(loadYaml(path.join(gameDir, 'quests.yaml')));
  if (!questsRes.success) errors.push(...formatZodIssues('quests.yaml', questsRes.error));

  if (!manifestRes.success || !regionRes.success || !itemsRes.success || !questsRes.success) {
    return { errors, locationsCount: 0, roadsCount: 0, knotsCount: 0 };
  }

  const manifest = manifestRes.data;
  const region = regionRes.data;
  const items = itemsRes.data;
  const inkSource = fs.readFileSync(path.join(gameDir, 'story.ink'), 'utf8');

  // Stage 2: Module declarations
  for (const modId of manifest.modules ?? []) {
    const modEntry = path.join(modulesRoot, modId, 'index.ts');
    if (!fs.existsSync(modEntry)) {
      errors.push(`game.yaml 声明了不存在的可选模块: "${modId}" (期望存在 packages/modules/${modId}/index.ts)`);
    }
  }

  // Compile Ink story in pure Node
  const compiler = new Compiler(inkSource);
  let story: ReturnType<Compiler['Compile']> | null = null;
  try {
    story = compiler.Compile();
  } catch {
    /* errors collected in compiler.errors */
  }
  if (compiler.errors.length > 0 || !story) {
    errors.push(`story.ink 编译失败:\n${compiler.errors.join('\n')}`);
  }

  const hasKnot = (knot: string): boolean => {
    if (!story) return false;
    return Boolean(story.mainContentContainer.namedContent.get(knot));
  };

  const checkAsset = (relPath: string | undefined, label: string) => {
    if (!relPath) {
      errors.push(`${label} 缺少资源路径`);
      return;
    }
    const clean = relPath.replace(/^\.?\//, '');
    if (!fs.existsSync(path.join(publicDir, clean))) {
      errors.push(`${label} 引用的资源不存在: public/${clean}`);
    }
  };

  // Validate map & speakers assets
  checkAsset(region.map.image, 'region.map.image');
  for (const [speakerId, speaker] of Object.entries(region.speakers ?? {})) {
    checkAsset(speaker.portrait, `speakers.${speakerId}.portrait`);
  }

  // Validate items & combines
  for (const [itemId, item] of Object.entries(items.items)) {
    checkAsset(item.icon, `items.${itemId}.icon`);
  }
  for (const combine of items.combines ?? []) {
    for (const inputId of combine.inputs) {
      if (!items.items[inputId]) {
        errors.push(`combines.${combine.id} 引用了未定义物品: ${inputId}`);
      }
    }
    if (!hasKnot(combine.action)) {
      errors.push(`combines.${combine.id} 引用了不存在的 Ink 节点: ${combine.action}`);
    }
  }

  // Validate locations & hotspots
  const locationIds = new Set(region.locations.map((l) => l.id));
  if (!locationIds.has(region.startLocation)) {
    errors.push(`startLocation "${region.startLocation}" 不在 locations 列表中`);
  }
  if (region.onStart && !hasKnot(region.onStart)) {
    errors.push(`onStart 引用的 Ink 节点不存在: ${region.onStart}`);
  }

  for (const loc of region.locations) {
    checkAsset(loc.sceneImage, `location.${loc.id}.sceneImage`);
    for (const variant of loc.variants ?? []) {
      checkAsset(variant.sceneImage, `location.${loc.id}.variants.${variant.id}.sceneImage`);
    }
    for (const spot of loc.hotspots) {
      if (spot.exitTo && !locationIds.has(spot.exitTo)) {
        errors.push(`hotspot.${spot.id} exitTo 引用了未知房间: ${spot.exitTo}`);
      }
      if (!hasKnot(spot.action)) {
        errors.push(`hotspot.${spot.id} action 引用了不存在的 Ink 节点: ${spot.action}`);
      }
    }
  }

  // Validate roads & connectivity
  for (const road of region.roads) {
    if (!locationIds.has(road.from)) errors.push(`road.${road.id}.from 不存在: ${road.from}`);
    if (!locationIds.has(road.to)) errors.push(`road.${road.id}.to 不存在: ${road.to}`);
  }

  const visited = new Set<string>([region.startLocation]);
  const queue = [region.startLocation];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const road of region.roads) {
      let next: string | null = null;
      if (road.from === cur) next = road.to;
      else if (road.bidirectional !== false && road.to === cur) next = road.from;
      if (next && locationIds.has(next) && !visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  for (const locId of locationIds) {
    if (!visited.has(locId)) {
      errors.push(`房间 "${locId}" 从起点 "${region.startLocation}" 无法连通（孤立房间）`);
    }
  }

  // Validate puzzle tag targets inside story.ink
  const puzzleTagRe = /^#\s*puzzle:\s*(.+)$/gm;
  let match: RegExpExecArray | null;
  while ((match = puzzleTagRe.exec(inkSource)) !== null) {
    const parts = match[1].split(';;').map((s) => s.trim());
    if (parts.length < 7) {
      errors.push(`story.ink 中 # puzzle 标签字段不足: ${match[1]}`);
      continue;
    }
    const okKnot = parts[parts.length - 2];
    const failKnot = parts[parts.length - 1];
    if (!hasKnot(okKnot)) errors.push(`# puzzle okKnot 不存在: ${okKnot}`);
    if (!hasKnot(failKnot)) errors.push(`# puzzle failKnot 不存在: ${failKnot}`);
  }

  const knotsCount = story ? story.mainContentContainer.namedContent.size : 0;
  return {
    errors,
    locationsCount: region.locations.length,
    roadsCount: region.roads.length,
    knotsCount,
  };
}

const started = performance.now();
const checkAll = process.argv.includes('--all');
const targets = checkAll
  ? fs
      .readdirSync(gamesRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
  : [process.env.GAME || 'rpd-demo'];

let failed = false;
for (const target of targets) {
  const res = validateSingleGame(target);
  if (res.errors.length > 0) {
    failed = true;
    console.error(`FAIL [${target}]:`);
    for (const err of res.errors) console.error(`  - ${err}`);
  } else {
    const ms = Math.round(performance.now() - started);
    console.log(
      `PASS validate [${target}]: ${res.locationsCount} locations, ${res.roadsCount} roads, ${res.knotsCount} Ink knots (${ms}ms)`,
    );
  }
}

if (failed) process.exit(1);
