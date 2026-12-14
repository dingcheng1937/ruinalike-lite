import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { Compiler } from 'inkjs/full';
import {
  GameManifestSchema,
  ItemsCatalogSchema,
  QuestsCatalogSchema,
  RegionDefSchema,
} from '../packages/schema/index.ts';
import { addFlagNumber, buildFlagTree, evaluateCondition, readFlag, writeFlag } from '../packages/core/engine/conditions.ts';
import { createInkHost } from '../packages/core/engine/ink-runtime.ts';
import type { HeadlessModuleHooks } from '../packages/core/engine/module-hooks.ts';
import { findRoutePath } from '../packages/core/engine/routes.ts';
import { listSaves, readSave, writeSave, type StorageLike } from '../packages/core/engine/save.ts';
import type { FlagTree, RegionDef, SaveSnapshot } from '../packages/core/engine/types.ts';
import { puzzleLockHooks } from '../packages/modules/puzzle-lock/hooks.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rpdDir = path.join(root, 'games', 'rpd-demo');
const rpdRegion = yaml.load(fs.readFileSync(path.join(rpdDir, 'region.yaml'), 'utf8')) as RegionDef;
const rpdInkSrc = fs.readFileSync(path.join(rpdDir, 'story.ink'), 'utf8');

function compileRpdStory(): string {
  const compiler = new Compiler(rpdInkSrc);
  const story = compiler.Compile();
  assert.deepEqual(compiler.errors, [], `Ink compile errors: ${compiler.errors.join('; ')}`);
  const json = story?.ToJson();
  assert.ok(json, 'Ink ToJson should return payload');
  return json;
}

test('conditions evaluator supports flag, item, not, all, any, eq, gte', () => {
  const flags = buildFlagTree({
    'event.a': true,
    'event.b': false,
    'phase.shortcuts': 2,
  });
  const ctx = { flags, inventory: { re2_combat_knife: 1 } };

  assert.equal(evaluateCondition({ flag: 'event.a' }, ctx), true);
  assert.equal(evaluateCondition({ not: { flag: 'event.b' } }, ctx), true);
  assert.equal(evaluateCondition({ item: 're2_combat_knife' }, ctx), true);
  assert.equal(evaluateCondition({ item: { id: 're2_combat_knife', count: 2 } }, ctx), false);
  assert.equal(evaluateCondition({ gte: ['phase.shortcuts', 2] }, ctx), true);
  assert.equal(
    evaluateCondition({ all: [{ flag: 'event.a' }, { any: [{ flag: 'event.b' }, { eq: ['phase.shortcuts', 2] }] }] }, ctx),
    true,
  );
});

test('routes BFS blocks locked corridors and minimizes hops via unlocked dual shortcuts', () => {
  const flags = buildFlagTree(rpdRegion.flags);
  const ctx = { flags, inventory: {} };

  const blocked = findRoutePath(rpdRegion, 'rpd_d_main_hall', 'rpd_d_reception', ctx);
  assert.equal(blocked.allowed, false);
  assert.match(blocked.message, /战斗小刀|卷帘闸门/);

  writeFlag(flags, 'unlock.rpd_d_shutter', true);
  writeFlag(flags, 'unlock.rpd_d_ops_chain', true);
  writeFlag(flags, 'world.rpd_d_c4_blasted', true);

  // Without shortcuts, vault -> main_hall takes 3 hops via operations -> reception
  const longRoute = findRoutePath(rpdRegion, 'rpd_d_vault', 'rpd_d_main_hall', ctx);
  assert.equal(longRoute.allowed, true);
  assert.deepEqual(longRoute.path, [
    'rpd_d_vault',
    'rpd_d_operations',
    'rpd_d_reception',
    'rpd_d_main_hall',
  ]);

  // Unlocking both shortcuts reduces vault -> main_hall to 2 hops
  writeFlag(flags, 'unlock.rpd_d_vault_latch', true);
  writeFlag(flags, 'unlock.rpd_d_spade', true);
  const shortRoute = findRoutePath(rpdRegion, 'rpd_d_vault', 'rpd_d_main_hall', ctx);
  assert.equal(shortRoute.allowed, true);
  assert.deepEqual(shortRoute.path, ['rpd_d_vault', 'rpd_d_west_office', 'rpd_d_main_hall']);
});

test('ink-runtime runs rpd-demo knots headlessly without double side effects', async () => {
  const storyJson = compileRpdStory();
  const flags: FlagTree = buildFlagTree(rpdRegion.flags);
  const inventory: Record<string, number> = {};
  const lines: string[] = [];
  const returnedToMap: (string | undefined)[] = [];
  let nextPuzzleResult = true;
  let completedQuest = '';

  const host = createInkHost(storyJson, {
    hasFlag: (p) => Boolean(readFlag(flags, p)),
    setFlag: (p, v) => writeFlag(flags, p, v),
    addFlag: (p, d) => {
      addFlagNumber(flags, p, d);
    },
    hasItem: (id, c) => (inventory[id] ?? 0) >= c,
    addItem: (id, c) => {
      inventory[id] = (inventory[id] ?? 0) + c;
    },
    removeItem: (id, c) => {
      const next = Math.max(0, (inventory[id] ?? 0) - c);
      if (next === 0) delete inventory[id];
      else inventory[id] = next;
    },
    startQuest: () => {},
    startObjective: () => {},
    completeObjective: () => {},
    completeQuest: (id) => {
      completedQuest = id;
    },
    onLine: (_speaker, text) => {
      lines.push(text);
    },
    onFlash: () => {},
    onTitleCard: () => {},
    onChoices: () => {},
    onReturnToMap: (target) => {
      returnedToMap.push(target);
    },
    openPuzzle: async () => nextPuzzleResult,
  }, { modules: [puzzleLockHooks] });

  // 1. Marvin gives knife exactly once (lookaheadSafe = false verified)
  await host.runKnot('rpd_d_act_marvin');
  assert.equal(inventory.re2_combat_knife, 1);
  assert.equal(readFlag(flags, 'event.rpd_d_marvin_knife'), true);

  // 2. West shutter unlocks & returns to map
  await host.runKnot('rpd_d_act_west_shutter');
  assert.equal(readFlag(flags, 'unlock.rpd_d_shutter'), true);
  assert.equal(returnedToMap.at(-1), 'rpd_d_reception');

  // 3. NED lock fail then succeed
  nextPuzzleResult = false;
  await host.runKnot('rpd_d_act_leon_desk');
  assert.equal(readFlag(flags, 'event.rpd_d_desk_open'), false);
  nextPuzzleResult = true;
  await host.runKnot('rpd_d_act_leon_desk');
  assert.equal(readFlag(flags, 'event.rpd_d_desk_open'), true);
  assert.equal(inventory.re2_spade_key, 1);
  assert.equal(inventory.re2_battery, 1);

  // 4. Spade shortcut increments phase.rpd_d_shortcuts by exactly 1
  await host.runKnot('rpd_d_act_spade_office');
  assert.equal(readFlag(flags, 'phase.rpd_d_shortcuts'), 1);

  // 5. Gadget + Combine + C4 Blast + Lion Statue + Shortcut #2 + Goddess Finale
  await host.runKnot('rpd_d_act_ops_gadget');
  await host.runKnot('rpd_d_combine_detonator');
  assert.equal(inventory.re2_detonator, 1);
  assert.equal(inventory.re2_battery, undefined);
  await host.runKnot('rpd_d_act_ops_c4');
  assert.equal(readFlag(flags, 'world.rpd_d_c4_blasted'), true);

  await host.runKnot('rpd_d_act_lion_statue');
  assert.equal(inventory.re2_lion_medallion, 1);
  await host.runKnot('rpd_d_act_vault_shortcut');
  assert.equal(readFlag(flags, 'phase.rpd_d_shortcuts'), 2);

  await host.runKnot('rpd_d_act_goddess');
  assert.equal(readFlag(flags, 'event.rpd_d_secret_opened'), true);
  assert.equal(completedQuest, 'rpd_demo_escape');
  assert.ok(!lines.includes('[PUZZLE]'), 'silent [PUZZLE] marker must never appear in player log');
});

test('save storage writes, lists, and restores JSON snapshots cleanly', () => {
  const mem = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, v),
    removeItem: (k) => mem.delete(k),
  };

  const snap: SaveSnapshot = {
    schemaVersion: 1,
    gameId: 'rpd_demo',
    slotId: 'slot-1',
    savedAt: '2026-12-14T10:45:00.000Z',
    locationName: '雕像保管室',
    summary: '狮子徽章 1/1 · 捷径 2 / 2',
    data: {
      currentLocation: 'rpd_d_vault',
      visited: { rpd_d_main_hall: true, rpd_d_vault: true },
      flags: { phase: { rpd_d_shortcuts: 2 } },
      inventory: { re2_lion_medallion: 1 },
      quests: {},
      log: [],
      nextLogId: 1,
      inkStateJson: '{"inkVersion":21}',
    },
  };

  writeSave('rpd_demo', 'slot-1', snap, storage);
  const list = listSaves('rpd_demo', storage);
  assert.equal(list['slot-1']?.locationName, '雕像保管室');
  assert.equal(list['slot-2'], null);

  const restored = readSave('rpd_demo', 'slot-1', storage);
  assert.deepEqual(restored?.data.inventory, { re2_lion_medallion: 1 });
  assert.equal(restored?.data.inkStateJson, '{"inkVersion":21}');

  // Corrupted / unsupported schemaVersion snapshot must safely return null
  storage.setItem('ruinalike-lite:rpd_demo:saves:v1:slot-2', JSON.stringify({ ...snap, schemaVersion: 99 }));
  assert.equal(readSave('rpd_demo', 'slot-2', storage), null);
});

test('zod schemas validate rpd-demo YAML files and reject malformed configs', () => {
  const manifest = yaml.load(fs.readFileSync(path.join(rpdDir, 'game.yaml'), 'utf8'));
  const items = yaml.load(fs.readFileSync(path.join(rpdDir, 'items.yaml'), 'utf8'));
  const quests = yaml.load(fs.readFileSync(path.join(rpdDir, 'quests.yaml'), 'utf8'));

  assert.equal(GameManifestSchema.safeParse(manifest).success, true);
  assert.equal(RegionDefSchema.safeParse(rpdRegion).success, true);
  assert.equal(ItemsCatalogSchema.safeParse(items).success, true);
  assert.equal(QuestsCatalogSchema.safeParse(quests).success, true);

  // Reject out-of-range hotspot pin [150, 50]
  const badRegion = structuredClone(rpdRegion);
  badRegion.locations[0].hotspots[0].pin = [150, 50];
  assert.equal(RegionDefSchema.safeParse(badRegion).success, false);

  // Reject empty manifest id
  assert.equal(GameManifestSchema.safeParse({ id: '', title: 'bad' }).success, false);
});

test('custom HeadlessModuleHooks registers inkTags and externalFunctions with lookaheadSafe', async () => {
  const ink = [
    'EXTERNAL grant_xp(amount)',
    '=== test_knot ===',
    '~ grant_xp(25)',
    '# customBanner: 升级成功',
    '完成测试。',
    '-> DONE',
  ].join('\n');
  const compiler = new Compiler(ink);
  const compiled = compiler.Compile();
  assert.deepEqual(compiler.errors, []);

  const flags: FlagTree = {};
  const tagCalls: string[] = [];
  const customModule: HeadlessModuleHooks = {
    id: 'custom-rpg',
    version: '1.0.0',
    inkTags: {
      customBanner: (val) => {
        tagCalls.push(val);
      },
    },
    externalFunctions: {
      grant_xp: {
        lookaheadSafe: false,
        handler: (ctx, amount) => {
          ctx.addFlag('stats.xp', Number(amount ?? 0));
        },
      },
    },
  };

  const host = createInkHost(
    compiled!.ToJson()!,
    {
      hasFlag: (p) => Boolean(readFlag(flags, p)),
      setFlag: (p, v) => writeFlag(flags, p, v),
      addFlag: (p, d) => {
        addFlagNumber(flags, p, d);
      },
      hasItem: () => false,
      addItem: () => {},
      removeItem: () => {},
      startQuest: () => {},
      startObjective: () => {},
      completeObjective: () => {},
      completeQuest: () => {},
      onLine: () => {},
      onFlash: () => {},
      onTitleCard: () => {},
      onChoices: () => {},
      onReturnToMap: () => {},
      openPuzzle: async () => true,
    },
    { modules: [customModule] },
  );

  await host.runKnot('test_knot');
  assert.equal(readFlag(flags, 'stats.xp'), 25);
  assert.deepEqual(tagCalls, ['升级成功']);
});
