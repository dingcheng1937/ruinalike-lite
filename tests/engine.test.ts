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
  LocationDefSchema,
  QuestsCatalogSchema,
  RegionDefSchema,
} from '../packages/schema/index.ts';
import { addFlagNumber, buildFlagTree, evaluateCondition, readFlag, writeFlag } from '../packages/core/engine/conditions.ts';
import { createInkHost } from '../packages/core/engine/ink-runtime.ts';
import type { HeadlessModuleHooks } from '../packages/core/engine/module-hooks.ts';
import {
  collectRouteMessages,
  findRoutePath,
  getLocationFloorId,
  getRegionFloors,
  getVisibleLocations,
  isRoadDiscovered,
  getRoomCompletionStatus,
  isCrossFloorRoad,
} from '../packages/core/engine/routes.ts';
import {
  deleteSave,
  hydrateSaveData,
  listSaves,
  readSave,
  writeSave,
  type StorageLike,
} from '../packages/core/engine/save.ts';
import { createGameSession, resolvePuzzlePreset, runWalkthroughSuite } from '../packages/core/engine/session.ts';
import type { FlagTree, GameBundle, RegionDef, SaveSnapshot, WalkthroughDef } from '../packages/core/engine/types.ts';
import { parsePuzzleTag, puzzleLockHooks } from '../packages/modules/puzzle-lock/hooks.ts';
import { statusResourceHooks } from '../packages/modules/status-resource/hooks.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rpdDir = path.join(root, 'tests', 'fixtures', 'rpd-demo');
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

test('routes BFS blocks both opening gates and unlocks in dependency order', () => {
  const flags = buildFlagTree(rpdRegion.flags);
  const ctx = { flags, inventory: {} };

  const eastBlocked = findRoutePath(rpdRegion, 'rpd_d_main_hall', 'rpd_d_east_hall', ctx);
  assert.equal(eastBlocked.allowed, false);
  assert.match(eastBlocked.message, /卷帘门/);

  const westBlocked = findRoutePath(rpdRegion, 'rpd_d_main_hall', 'rpd_d_reception', ctx);
  assert.equal(westBlocked.allowed, false);
  assert.match(westBlocked.message, /胶带/);

  // Pull the Keep Out lever: east wing becomes reachable, west wing still locked.
  writeFlag(flags, 'unlock.rpd_d_east_shutter', true);
  const eastOpen = findRoutePath(rpdRegion, 'rpd_d_main_hall', 'rpd_d_east_hall', ctx);
  assert.equal(eastOpen.allowed, true);
  assert.deepEqual(eastOpen.path, ['rpd_d_main_hall', 'rpd_d_east_hall']);
  assert.equal(findRoutePath(rpdRegion, 'rpd_d_main_hall', 'rpd_d_reception', ctx).allowed, false);

  // Cut the yellow tape: the west-wing chain opens through to the dark room.
  writeFlag(flags, 'unlock.rpd_d_shutter', true);
  const darkRoute = findRoutePath(rpdRegion, 'rpd_d_main_hall', 'rpd_d_dark_room', ctx);
  assert.equal(darkRoute.allowed, true);
  assert.deepEqual(darkRoute.path, [
    'rpd_d_main_hall',
    'rpd_d_reception',
    'rpd_d_operations',
    'rpd_d_west_office',
    'rpd_d_dark_room',
  ]);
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

  // 1. Laptop reveals the east-wing distress call exactly once
  await host.runKnot('rpd_d_act_laptop');
  await host.runKnot('rpd_d_act_laptop');
  assert.equal(readFlag(flags, 'event.rpd_d_laptop_seen'), true);

  // 2. Keep Out lever unlocks the east hall & returns to map
  await host.runKnot('rpd_d_act_east_lever');
  assert.equal(readFlag(flags, 'unlock.rpd_d_east_shutter'), true);
  assert.equal(returnedToMap.at(-1), 'rpd_d_east_hall');

  // 3. Elliot hands over the Officer's Notebook
  await host.runKnot('rpd_d_act_elliot');
  assert.equal(inventory.re2_officer_notebook, 1);
  assert.equal(readFlag(flags, 'event.rpd_d_notebook'), true);

  // 4. Marvin gives knife only after the notebook (lookaheadSafe = false verified)
  await host.runKnot('rpd_d_act_marvin');
  assert.equal(inventory.re2_combat_knife, 1);
  assert.equal(readFlag(flags, 'event.rpd_d_marvin_knife'), true);
  await host.runKnot('rpd_d_act_marvin');
  assert.equal(inventory.re2_combat_knife, 1);

  // 5. West shutter unlocks & returns to reception
  await host.runKnot('rpd_d_act_west_shutter');
  assert.equal(readFlag(flags, 'unlock.rpd_d_shutter'), true);
  assert.equal(returnedToMap.at(-1), 'rpd_d_reception');

  // 6. 1F map from the operations-room blackboard
  await host.runKnot('rpd_d_act_board');
  assert.equal(inventory.re2_map_1f, 1);

  // 7. NED lock fail then succeed -> speed loader
  nextPuzzleResult = false;
  await host.runKnot('rpd_d_act_leon_desk');
  assert.equal(readFlag(flags, 'event.rpd_d_desk_open'), false);
  nextPuzzleResult = true;
  await host.runKnot('rpd_d_act_leon_desk');
  assert.equal(readFlag(flags, 'event.rpd_d_desk_open'), true);
  assert.equal(inventory.re2_speed_loader, 1);

  // 8. 9-15-7 safe -> hip pouch
  await host.runKnot('rpd_d_act_safe');
  assert.equal(readFlag(flags, 'event.rpd_d_safe_open'), true);
  assert.equal(inventory.re2_hip_pouch, 1);

  // 9. Dark-room typewriter finishes the chapter
  await host.runKnot('rpd_d_act_typewriter');
  assert.equal(readFlag(flags, 'event.rpd_d_darkroom_done'), true);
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

  for (const schemaVersion of [1, 2] as const) {
    writeSave('rpd_demo', 'slot-1', { ...snap, schemaVersion }, storage);
    assert.equal(readSave('rpd_demo', 'slot-1', storage)?.statusSummary, undefined);
    const meta = { progressSummary: '2/3', statusSummary: '体力 0/150', playTimeSec: 0 };
    writeSave('rpd_demo', 'slot-1', { ...snap, schemaVersion, ...meta }, storage);
    const slot = listSaves('rpd_demo', storage)['slot-1'];
    assert.equal(slot?.statusSummary, meta.statusSummary);
    assert.equal(slot?.playTimeSec, 0);
    assert.equal(readSave('rpd_demo', 'slot-1', storage)?.progressSummary, '2/3');
  }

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

test('multi-floor helpers normalize single/multi maps, route one-way drops, and compute room completion status', () => {
  const singleFloors = getRegionFloors(rpdRegion);
  assert.equal(singleFloors.length, 1);
  assert.equal(getLocationFloorId(rpdRegion, rpdRegion.locations[0]), 'default');

  const multiRegion: RegionDef = {
    startLocation: 'f1_hall',
    maps: [
      { id: 'f2', label: '2F', order: 2, size: [1000, 700], image: 'img/f2.svg' },
      { id: 'f1', label: '1F', order: 1, size: [1000, 700], image: 'img/f1.svg' },
    ],
    flags: { 'event.got_key': false, 'event.cleared_f2': false },
    locations: [
      {
        id: 'f1_hall',
        name: '1F Hall',
        floor: 'f1',
        sceneImage: 'img/a.svg',
        pos: [100, 100],
        hotspots: [
          { id: 'h_note', text: 'Note', repeatable: true, action: 'k1', pin: [20, 20] },
          { id: 'h_exit', text: 'Stairs', kind: 'exit', exitTo: 'f2_room', action: 'k2', pin: [80, 20] },
        ],
      },
      {
        id: 'f2_room',
        name: '2F Room',
        floor: 'f2',
        sceneImage: 'img/b.svg',
        pos: [200, 200],
        resolvedWhen: { flag: 'event.cleared_f2' },
        hotspots: [
          { id: 'h_key', text: 'Key', action: 'k3', when: { not: { flag: 'event.got_key' } }, pin: [50, 50] },
        ],
      },
      {
        id: 'f1_secret',
        name: '1F Secret',
        floor: 'f1',
        sceneImage: 'img/c.svg',
        pos: [300, 300],
        hotspots: [
          { id: 'h_gem', text: 'Gem', action: 'k4', when: { not: { flag: 'event.got_key' } }, pin: [50, 50] },
        ],
      },
    ],
    roads: [
      { id: 'r_stairs', from: 'f1_hall', to: 'f2_room', kind: 'stairs', bidirectional: true, default: 'open' },
      { id: 'r_drop', from: 'f2_room', to: 'f1_secret', kind: 'drop', bidirectional: false, default: 'open' },
    ],
  };

  assert.equal(RegionDefSchema.safeParse(multiRegion).success, true);
  assert.deepEqual(getRegionFloors(multiRegion).map((f) => f.id), ['f1', 'f2']);
  assert.equal(isCrossFloorRoad(multiRegion, multiRegion.roads[0]), true);

  const flags = buildFlagTree(multiRegion.flags);
  const ctx = { flags, inventory: {} };

  // One-way drop works downward, blocked in reverse
  assert.deepEqual(findRoutePath(multiRegion, 'f1_hall', 'f1_secret', ctx).path, [
    'f1_hall',
    'f2_room',
    'f1_secret',
  ]);
  assert.equal(findRoutePath(multiRegion, 'f1_secret', 'f2_room', ctx).allowed, false);

  // Room completion status: unexplored -> incomplete (red) -> cleared (blue)
  const visited: Record<string, boolean> = { f1_hall: true, f2_room: true };
  // f1_hall has only a repeatable inspect and an exit -> cleared immediately once visited
  assert.equal(getRoomCompletionStatus(multiRegion.locations[0], ctx, visited), 'cleared');
  // f2_room has resolvedWhen = false -> incomplete (red)
  assert.equal(getRoomCompletionStatus(multiRegion.locations[1], ctx, visited), 'incomplete');
  // f1_secret not visited -> unexplored
  assert.equal(getRoomCompletionStatus(multiRegion.locations[2], ctx, visited), 'unexplored');

  writeFlag(flags, 'event.cleared_f2', true);
  assert.equal(getRoomCompletionStatus(multiRegion.locations[1], ctx, visited), 'cleared');

  // Auto-derived completion from non-exit, non-repeatable hotspots
  visited.f1_secret = true;
  assert.equal(getRoomCompletionStatus(multiRegion.locations[2], ctx, visited), 'incomplete');
  writeFlag(flags, 'event.got_key', true);
  assert.equal(getRoomCompletionStatus(multiRegion.locations[2], ctx, visited), 'cleared');
});

test('unlock_file/has_file and v1->v2 save hydration work cleanly', async () => {
  const ink = [
    'EXTERNAL has_file(id)',
    'EXTERNAL unlock_file(id)',
    '=== read_note ===',
    '{ not has_file("doc_1"):',
    '  ~ unlock_file("doc_1")',
    '}',
    '阅读完毕。',
    '-> DONE',
  ].join('\n');
  const compiler = new Compiler(ink);
  const compiled = compiler.Compile();
  assert.deepEqual(compiler.errors, []);

  const unlocked: string[] = [];
  const host = createInkHost(compiled!.ToJson()!, {
    hasFlag: () => false,
    setFlag: () => {},
    addFlag: () => {},
    hasItem: () => false,
    addItem: () => {},
    removeItem: () => {},
    startQuest: () => {},
    startObjective: () => {},
    completeObjective: () => {},
    completeQuest: () => {},
    hasFile: (id) => unlocked.includes(id),
    unlockFile: (id) => {
      if (!unlocked.includes(id)) unlocked.push(id);
    },
    onLine: () => {},
    onFlash: () => {},
    onTitleCard: () => {},
    onChoices: () => {},
    onReturnToMap: () => {},
    openPuzzle: async () => true,
  });

  await host.runKnot('read_note');
  await host.runKnot('read_note');
  assert.deepEqual(unlocked, ['doc_1']);

  // Legacy v1 save hydration fills missing flags and falls back invalid location
  const bundle = {
    manifest: { id: 'test', title: 'Test' },
    region: {
      ...rpdRegion,
      flags: { 'event.legacy': true, 'event.new_added': false, 'phase.hp': 100 },
    },
    items: { items: {} },
    quests: { quests: { q1: { title: 'Q', description: 'D', objectives: {} } } },
    story: {},
  };
  const hydrated = hydrateSaveData(
    {
      currentLocation: 'deleted_room_id',
      visited: {},
      flags: { event: { legacy: false } },
      inventory: {},
      quests: {},
      log: [],
      nextLogId: 1,
      inkStateJson: '{}',
    },
    bundle,
  );
  assert.equal(hydrated.currentLocation, rpdRegion.startLocation);
  assert.equal(readFlag(hydrated.flags, 'event.legacy'), false);
  assert.equal(readFlag(hydrated.flags, 'event.new_added'), false);
  assert.equal(readFlag(hydrated.flags, 'phase.hp'), 100);
  assert.deepEqual(hydrated.unlockedFiles, []);

  // Save storage reads legacy v1 key and v2 key, and deleteSave cleans both
  const mem = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, v),
    removeItem: (k) => mem.delete(k),
  };
  const v2Snap: SaveSnapshot = {
    schemaVersion: 2,
    gameId: 'test',
    slotId: 'slot-1',
    savedAt: '2026-12-14T12:00:00.000Z',
    locationName: '大厅',
    floorLabel: '1F',
    questSummary: '目标A',
    summary: 'OK',
    data: hydrated,
  };
  writeSave('test', 'slot-1', v2Snap, storage);
  const summary = listSaves('test', storage)['slot-1'];
  assert.equal(summary?.floorLabel, '1F');
  assert.equal(summary?.questSummary, '目标A');
  assert.equal(summary?.schemaVersion, 2);
  deleteSave('test', 'slot-1', storage);
  assert.equal(readSave('test', 'slot-1', storage), null);
});

test('4 puzzle modes, item use/discard lifecycle, status-resource HP, and segmented walkthroughs work headlessly', async () => {
  // 1. parsePuzzleTag supports symbols, code, keypad, safe & preset:
  const keypadParsed = parsePuzzleTag('keypad ;; 106 ;; disabled:2|3 ;; 保管室面板 ;; 提示 ;; ok ;; fail');
  assert.equal(keypadParsed?.mode, 'keypad');
  assert.equal(keypadParsed?.answer, '106');
  assert.deepEqual(keypadParsed?.options, ['disabled:2|3']);

  const presetParsed = parsePuzzleTag('preset:lion', () => ({
    mode: 'symbols',
    answer: '狮子|枝叶|飞鸟',
    options: ['狮子', '枝叶', '飞鸟'],
    title: '狮子雕像',
    okKnot: 'k_ok',
    failKnot: 'k_fail',
  }));
  assert.equal(presetParsed?.answer, '狮子|枝叶|飞鸟');

  // 2. Full headless bundle with status-resource, keypad preset, consumable useItem, key exhaustedWhen + discardItem, and segments
  const inkSrc = [
    'EXTERNAL has_flag(p)',
    'EXTERNAL set_flag(p, v)',
    'EXTERNAL add_flag(p, d)',
    'EXTERNAL has_item(id, c)',
    'EXTERNAL add_item(id, c)',
    'EXTERNAL remove_item(id, c)',
    'EXTERNAL start_quest(id)',
    'EXTERNAL start_objective(q, o)',
    'EXTERNAL complete_objective(q, o)',
    'EXTERNAL complete_quest(id)',
    'EXTERNAL has_file(id)',
    'EXTERNAL unlock_file(id)',
    'EXTERNAL get_hp()',
    'EXTERNAL damage_hp(n)',
    'EXTERNAL heal_hp(n)',
    '=== init_k ===',
    '~ start_quest("q_main")',
    '-> DONE',
    '=== k_keypad ===',
    '# puzzle: preset:keypad_lock',
    '[PUZZLE]',
    '-> DONE',
    '=== k_keypad_ok ===',
    '~ set_flag("event.keypad_ok", true)',
    '~ add_item("spade_key", 1)',
    '~ damage_hp(40)',
    '-> DONE',
    '=== k_keypad_fail ===',
    '-> DONE',
    '=== k_use_spray ===',
    '~ remove_item("spray", 1)',
    '~ heal_hp(30)',
    '-> DONE',
    '=== k_unlock_door ===',
    '~ set_flag("unlock.door_a", true)',
    '~ unlock_file("doc_a")',
    '-> DONE',
  ].join('\n');

  const compiler = new Compiler(inkSrc);
  const compiled = compiler.Compile();
  assert.deepEqual(compiler.errors, []);

  const bundle: GameBundle = {
    manifest: { id: 'test_m', title: 'Test', modules: ['puzzle-lock', 'status-resource'] },
    region: {
      startLocation: 'r1',
      onStart: 'init_k',
      map: { size: [800, 600], image: 'img/m.svg' },
      puzzles: {
        keypad_lock: {
          mode: 'keypad',
          answer: '106',
          options: ['disabled:2,3'],
          title: 'Panel',
          okKnot: 'k_keypad_ok',
          failKnot: 'k_keypad_fail',
        },
      },
      flags: { 'status.hp': 100, 'event.keypad_ok': false, 'unlock.door_a': false },
      locations: [
        {
          id: 'r1',
          name: 'Room 1',
          sceneImage: 'img/r1.svg',
          pos: [100, 100],
          hotspots: [
            { id: 'h_pad', text: 'Pad', action: 'k_keypad', when: { not: { flag: 'event.keypad_ok' } }, pin: [30, 50] },
            { id: 'h_door', text: 'Door', action: 'k_unlock_door', when: { item: 'spade_key' }, pin: [70, 50] },
          ],
        },
      ],
      roads: [],
    },
    items: {
      items: {
        spray: { name: 'Spray', description: 'Heal', icon: 'img/s.svg', kind: 'consumable', useAction: 'k_use_spray' },
        spade_key: {
          name: 'Spade Key',
          description: 'Key',
          icon: 'img/k.svg',
          kind: 'key',
          exhaustedWhen: { flag: 'unlock.door_a' },
        },
      },
    },
    quests: {
      quests: { q_main: { title: 'Main', description: 'D', objectives: { o1: { description: 'O1' } } } },
    },
    files: {
      files: { doc_a: { title: 'Note A', pages: [{ body: 'Code 106' }] } },
    },
    story: JSON.parse(compiled!.ToJson()!) as Record<string, unknown>,
  };

  const session = createGameSession(bundle, { modules: [puzzleLockHooks, statusResourceHooks] });
  await session.start();
  await session.clickHotspot('h_pad', { puzzleAnswer: '106' });
  assert.equal(session.getFlag('status.hp'), 60);
  // Cannot discard spade_key before unlock.door_a is true
  assert.throws(() => session.discardItem('spade_key'), /不可丢弃/);
  await session.clickHotspot('h_door');
  session.discardItem('spade_key');
  assert.equal(session.getItemCount('spade_key'), 0);

  // Segmented walkthrough test starting directly from initialState snapshot
  const walkthrough: WalkthroughDef = {
    title: 'Segmented Suite',
    segments: [
      {
        id: 'seg_heal_and_check',
        title: 'Heal and room status segment',
        initialState: {
          location: 'r1',
          flags: { 'status.hp': 45, 'event.keypad_ok': true, 'unlock.door_a': true },
          items: { spray: 1 },
          files: ['doc_a'],
        },
        steps: [
          {
            label: 'Use first aid spray to restore HP',
            useItem: 'spray',
            assert: {
              flags: { 'status.hp': 75 },
              items: { spray: 0 },
              files: ['doc_a'],
              roomStatus: { r1: 'cleared' },
            },
          },
        ],
      },
    ],
  };

  const suite = await runWalkthroughSuite(bundle, walkthrough, {
    modules: [puzzleLockHooks, statusResourceHooks],
  });
  assert.equal(suite.ok, true, suite.segments[0]?.result.failure?.message ?? 'segment failed');
  assert.equal(suite.totalSteps, 1);
});

test('LocationDefSchema validates optional motion and vignette fields', () => {
  const baseLoc = {
    id: 'hall',
    name: 'Hall',
    sceneImage: 'img/scene_hall.jpg',
    pos: [100, 100],
    hotspots: [],
  };
  assert.equal(LocationDefSchema.safeParse(baseLoc).success, true);
  assert.equal(LocationDefSchema.safeParse({ ...baseLoc, motion: 'still', vignette: 0 }).success, true);
  assert.equal(LocationDefSchema.safeParse({ ...baseLoc, motion: 'pan', vignette: 0.5 }).success, true);
  assert.equal(LocationDefSchema.safeParse({ ...baseLoc, motion: 'zoom', vignette: 1 }).success, true);
  assert.equal(LocationDefSchema.safeParse({ ...baseLoc, motion: 'shake' }).success, false);
  assert.equal(LocationDefSchema.safeParse({ ...baseLoc, vignette: -0.1 }).success, false);
  assert.equal(LocationDefSchema.safeParse({ ...baseLoc, vignette: 1.5 }).success, false);
});

test('resolvePuzzlePreset forwards optional closeup image and imageHint', () => {
  const withImage = resolvePuzzlePreset(
    {
      ...rpdRegion,
      puzzles: {
        desk_left: {
          mode: 'code',
          answer: 'NED',
          title: 'Desk Lock',
          image: 'img/puzzles/desk_left.svg',
          imageHint: 'Three brass dials',
          okKnot: 'ok',
          failKnot: 'fail',
        },
      },
    },
    'desk_left',
  );
  assert.equal(withImage?.image, 'img/puzzles/desk_left.svg');
  assert.equal(withImage?.imageHint, 'Three brass dials');
});

test('ink-runtime parses # mood tags and session records mood on LogEntry', async () => {
  const compiler = new Compiler(
    [
      '=== k_mood ===',
      '# speaker: leon',
      '# mood: alert',
      'Watch out!',
      '-> DONE',
    ].join('\n'),
  );
  const compiled = compiler.Compile();
  assert.deepEqual(compiler.errors, []);
  const storyObj = JSON.parse(compiled!.ToJson()!) as Record<string, unknown>;

  const seen: Array<{ speaker: string; text: string; mood?: string }> = [];
  const host = createInkHost(storyObj, {
    hasFlag: () => false,
    setFlag: () => {},
    addFlag: () => {},
    hasItem: () => false,
    addItem: () => {},
    removeItem: () => {},
    startQuest: () => {},
    startObjective: () => {},
    completeObjective: () => {},
    completeQuest: () => {},
    onLine: (speaker, text, mood) => {
      seen.push({ speaker, text, mood });
    },
    onFlash: () => {},
    onTitleCard: () => {},
    onChoices: () => {},
    onReturnToMap: () => {},
    openPuzzle: async () => false,
  });
  await host.runKnot('k_mood');
  assert.deepEqual(seen, [{ speaker: 'leon', text: 'Watch out!', mood: 'alert' }]);

  const bundle: GameBundle = {
    manifest: { id: 'mood_test', title: 'Mood Test' },
    region: {
      startLocation: 'r1',
      map: { size: [400, 300], image: 'img/map.svg' },
      speakers: {
        leon: {
          name: 'Leon',
          portrait: 'img/leon.svg',
          portraits: { alert: 'img/leon_alert.svg' },
        },
      },
      locations: [
        {
          id: 'r1',
          name: 'Room',
          sceneImage: 'img/r1.jpg',
          pos: [100, 100],
          hotspots: [{ id: 'h1', text: 'Look', action: 'k_mood', pin: [50, 50] }],
        },
      ],
      roads: [],
    },
    items: { items: {} },
    quests: { quests: { q1: { title: 'Q', description: 'D', objectives: { o1: { description: 'O1' } } } } },
    story: storyObj,
  };
  const session = createGameSession(bundle);
  await session.start();
  await session.clickHotspot('h1');
  const lastLog = session.getLog().at(-1);
  assert.equal(lastLog?.speakerId, 'leon');
  assert.equal(lastLog?.mood, 'alert');
});

test('onEnter hooks run on travelTo with choices, ambient hotspots do not block cleared, and collectRouteMessages deduplicates transitions', async () => {
  const compiler = new Compiler(
    [
      'EXTERNAL set_flag(path, val)',
      'EXTERNAL add_item(id, count)',
      '=== k_enter_r2 ===',
      '~ set_flag("event.entered_r2", true)',
      '# speaker: claire',
      'A sudden noise echoes in the hall.',
      '* [Stay quiet]',
      '    ~ add_item("herb", 1)',
      '    -> DONE',
      '* [Run]',
      '    -> DONE',
      '=== k_ambient ===',
      'Dust drifts in the rainlight.',
      '-> DONE',
    ].join('\n'),
  );
  const compiled = compiler.Compile();
  assert.deepEqual(compiler.errors, []);

  const region: RegionDef = {
    startLocation: 'r1',
    map: { size: [600, 400], image: 'img/map.svg' },
    speakers: { claire: { name: 'Claire', portrait: 'img/c.svg' } },
    flags: { 'event.entered_r2': false },
    locations: [
      {
        id: 'r1',
        name: 'Room 1',
        sceneImage: 'img/r1.jpg',
        pos: [100, 100],
        hotspots: [
          { id: 'h_amb', text: 'Ambient Plaque', kind: 'ambient', action: 'k_ambient', pin: [20, 20] },
        ],
      },
      {
        id: 'r2',
        name: 'Room 2',
        sceneImage: 'img/r2.jpg',
        pos: [300, 100],
        onEnter: 'k_enter_r2',
        hotspots: [
          { id: 'h_amb_2', text: 'Dusty Photo', kind: 'ambient', action: 'k_ambient', pin: [40, 40] },
        ],
      },
      {
        id: 'r3',
        name: 'Room 3',
        sceneImage: 'img/r3.jpg',
        pos: [500, 100],
        hotspots: [],
      },
    ],
    roads: [
      {
        id: 'road_1_2',
        from: 'r1',
        to: 'r2',
        default: 'open',
        travelMessage: 'Stepping into the corridor.',
      },
      {
        id: 'road_2_3',
        from: 'r2',
        to: 'r3',
        default: 'open',
        travelMessage: 'Pushing open the office door.',
      },
    ],
  };

  assert.deepEqual(collectRouteMessages(region, ['r1', 'r2', 'r3']), [
    'Stepping into the corridor.',
    'Pushing open the office door.',
  ]);

  const bundle: GameBundle = {
    manifest: { id: 'transition_test', title: 'Transition Test' },
    region,
    items: { items: { herb: { name: 'Herb', description: 'H', icon: 'img/h.svg' } } },
    quests: { quests: { q1: { title: 'Q', description: 'D', objectives: { o1: { description: 'O1' } } } } },
    story: JSON.parse(compiled!.ToJson()!) as Record<string, unknown>,
  };

  const session = createGameSession(bundle);
  await session.start();
  const r1 = session.bundle.region.locations[0];
  assert.equal(getRoomCompletionStatus(r1, session.getEvalContext(), { r1: true }), 'cleared');

  const res = await session.travelTo('r2', { choices: [0] });
  assert.equal(res.allowed, true);
  assert.equal(session.getFlag('event.entered_r2'), true);
  assert.equal(session.getItemCount('herb'), 1);
  assert.equal(
    session.getLog().some((l) => l.text.includes('sudden noise')),
    true,
  );
  const r2 = session.bundle.region.locations[1];
  assert.equal(getRoomCompletionStatus(r2, session.getEvalContext(), { r1: true, r2: true }), 'cleared');
});

test('three-layer visual sync: variants switch sceneImage and closeup clears on clear/travel/import', async () => {
  const compiler = new Compiler(
    [
      'EXTERNAL set_flag(path, value)',
      '=== k_inspect_cctv ===',
      '# closeup: img/closeups/cctv.jpg ;; 东侧监控雪花画面',
      '~ set_flag("event.cctv_seen", true)',
      '发现监控画面中有警员求救。',
      '-> DONE',
      '=== k_inspect_photo ===',
      '发现局部细节。',
      '# closeup: clear',
      '-> DONE',
    ].join('\n'),
  );
  const compiled = compiler.Compile();
  assert.deepEqual(compiler.errors, []);

  const region: RegionDef = {
    startLocation: 'r1',
    map: { size: [600, 400], image: 'img/map.svg' },
    flags: { 'event.cctv_seen': false },
    locations: [
      {
        id: 'r1',
        name: 'Room 1',
        sceneImage: 'img/r1.jpg',
        variants: [
          {
            id: 'r1_lit',
            when: { flag: 'event.cctv_seen' },
            sceneImage: 'img/r1_lit.jpg',
          },
        ],
        pos: [100, 100],
        hotspots: [
          { id: 'h_cctv', text: 'CCTV', action: 'k_inspect_cctv', pin: [30, 30] },
          {
            id: 'h_photo',
            text: 'Photo',
            action: 'k_inspect_photo',
            closeupImage: 'img/closeups/photo.jpg',
            closeupCaption: '照片特写',
            pin: [50, 50],
          },
        ],
      },
      {
        id: 'r2',
        name: 'Room 2',
        sceneImage: 'img/r2.jpg',
        pos: [300, 100],
        hotspots: [],
      },
    ],
    roads: [{ id: 'road_1_2', from: 'r1', to: 'r2', default: 'open' }],
  };

  const bundle: GameBundle = {
    manifest: { id: 'sync_test', title: 'Sync Test' },
    region,
    items: { items: {} },
    quests: { quests: { q1: { title: 'Q', description: 'D', objectives: { o1: { description: 'O1' } } } } },
    story: JSON.parse(compiled!.ToJson()!) as Record<string, unknown>,
  };

  const session = createGameSession(bundle);
  await session.start();
  assert.equal(session.getCurrentSceneImage(), 'img/r1.jpg');
  assert.equal(session.getActiveCloseup(), null);

  await session.clickHotspot('h_cctv');
  assert.equal(session.getCurrentSceneImage(), 'img/r1_lit.jpg');
  assert.deepEqual(session.getActiveCloseup(), {
    src: 'img/closeups/cctv.jpg',
    caption: '东侧监控雪花画面',
  });

  // Travel clears active closeup to prevent residue
  await session.travelTo('r2');
  assert.equal(session.getActiveCloseup(), null);

  // Back to r1, hotspot closeupImage cleared by # closeup: clear
  await session.travelTo('r1');
  await session.clickHotspot('h_photo');
  assert.equal(session.getActiveCloseup(), null);

  // Re-open closeup then importStateData clears it
  await session.clickHotspot('h_cctv');
  assert.ok(session.getActiveCloseup());
  const saved = session.exportStateData();
  session.importStateData(saved);
  assert.equal(session.getActiveCloseup(), null);
});

test('openSave ink tag fires onOpenSave when drained without choices and is ignored headlessly; FogDef & LocationDef parse blueprintFlag and atmosphere', async () => {
  const compiler = new Compiler(
    [
      '=== k_typewriter ===',
      '记录进度中。',
      '# openSave',
      '-> DONE',
    ].join('\n'),
  );
  const compiled = compiler.Compile();
  assert.deepEqual(compiler.errors, []);
  const storyJson = JSON.parse(compiled!.ToJson()!) as Record<string, unknown>;

  let openSaveCalls = 0;
  const host = createInkHost(storyJson, {
    hasFlag: () => false,
    setFlag: () => {},
    addFlag: () => {},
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
    onOpenSave: () => {
      openSaveCalls++;
    },
    openPuzzle: async () => true,
  });
  await host.runKnot('k_typewriter');
  assert.equal(openSaveCalls, 1);

  const region: RegionDef = {
    startLocation: 'r1',
    map: {
      size: [800, 600],
      image: 'img/map.png',
      fog: {
        opacity: 0.92,
        blueprintFlag: 'event.got_map',
        blueprintOpacity: 0.54,
      },
    },
    flags: { 'event.got_map': false },
    locations: [
      {
        id: 'r1',
        name: 'Safe Room',
        sceneImage: 'img/r1.jpg',
        atmosphere: 'safe',
        pos: [100, 100],
        hotspots: [{ id: 'h_save', text: 'Save', action: 'k_typewriter', pin: [50, 50] }],
      },
    ],
    roads: [],
  };
  assert.equal(RegionDefSchema.safeParse(region).success, true);

  const session = createGameSession({
    manifest: { id: 'save_tag_test', title: 'Save Tag Test' },
    region,
    items: { items: {} },
    quests: { quests: { q1: { title: 'Q', description: 'D', objectives: { o1: { description: 'O1' } } } } },
    story: storyJson,
  });
  await session.start();
  await session.clickHotspot('h_save');
  assert.equal(session.getLog().some((l) => l.text.includes('记录进度中')), true);
});

test('ink-runtime pauses on # beat when onBeat is provided, fires # shake, and skips headlessly', async () => {
  const compiler = new Compiler(
    [
      '=== k_beats ===',
      '# closeup: img/beat1.jpg ;; Beat 1',
      '# speaker: claire',
      '第一拍台词。',
      '# beat: 下一拍',
      '# closeup: img/beat2.jpg ;; Beat 2',
      '# shake: heavy',
      '# speaker: marvin',
      '第二拍台词。',
      '-> DONE',
    ].join('\n'),
  );
  const compiled = compiler.Compile();
  assert.deepEqual(compiler.errors, []);
  const storyJson = JSON.parse(compiled!.ToJson()!) as Record<string, unknown>;

  const events: string[] = [];
  let resumeBeat: (() => void) | null = null;
  const host = createInkHost(storyJson, {
    hasFlag: () => false,
    setFlag: () => {},
    addFlag: () => {},
    hasItem: () => false,
    addItem: () => {},
    removeItem: () => {},
    startQuest: () => {},
    startObjective: () => {},
    completeObjective: () => {},
    completeQuest: () => {},
    onLine: (speaker, text) => events.push(`line:${speaker}:${text}`),
    onFlash: () => {},
    onTitleCard: () => {},
    onShake: (intensity) => events.push(`shake:${intensity}`),
    onCloseup: (c) => events.push(`closeup:${c?.src ?? 'null'}`),
    onBeat: (label) =>
      new Promise<void>((resolve) => {
        events.push(`beat:${label ?? ''}`);
        resumeBeat = resolve;
      }),
    onChoices: () => {},
    onReturnToMap: () => {},
    openPuzzle: async () => true,
  });

  const runPromise = host.runKnot('k_beats');
  await new Promise((r) => setTimeout(r, 15));
  assert.deepEqual(events, ['closeup:img/beat1.jpg', 'line:claire:第一拍台词。', 'beat:下一拍']);
  assert.ok(resumeBeat);

  (resumeBeat as () => void)();
  await runPromise;
  assert.deepEqual(events, [
    'closeup:img/beat1.jpg',
    'line:claire:第一拍台词。',
    'beat:下一拍',
    'closeup:img/beat2.jpg',
    'shake:heavy',
    'line:marvin:第二拍台词。',
  ]);

  // Headless without onBeat runs straight through
  const headlessLines: string[] = [];
  const headlessHost = createInkHost(storyJson, {
    hasFlag: () => false,
    setFlag: () => {},
    addFlag: () => {},
    hasItem: () => false,
    addItem: () => {},
    removeItem: () => {},
    startQuest: () => {},
    startObjective: () => {},
    completeObjective: () => {},
    completeQuest: () => {},
    onLine: (_s, text) => headlessLines.push(text),
    onFlash: () => {},
    onTitleCard: () => {},
    onChoices: () => {},
    onReturnToMap: () => {},
    openPuzzle: async () => true,
  });
  await headlessHost.runKnot('k_beats');
  assert.deepEqual(headlessLines, ['第一拍台词。', '第二拍台词。']);
});

test('player preferences preserve legacy values and reject invalid fields independently', async () => {
  const {normalizePlayerSettings, DEFAULT_SETTINGS} = await import('../packages/core/engine/settings-model.ts');
  assert.deepEqual(normalizePlayerSettings(null), DEFAULT_SETTINGS);
  for (const fontScale of ['compact', 'normal', 'large', 'xlarge']) {
    const data = { ...DEFAULT_SETTINGS, fontScale, highContrast: true };
    assert.deepEqual(normalizePlayerSettings(JSON.parse(JSON.stringify(data))), data);
  }
  assert.deepEqual(normalizePlayerSettings({ fontScale: 1, toastDurationMs: 1, colorBlindSafe: true }),
    {...DEFAULT_SETTINGS, colorBlindSafe: true});
});

test('map labels avoid fixed pins without changing their anchors', async () => {
  const {placeLabel} = await import('../packages/core/engine/map-layout.ts');
  const pin = Object.freeze({ x: 110, y: 90, w: 130, h: 30 });
  const result = placeLabel(pin, [pin], 300, 240);
  assert.ok(Math.abs(result.y-pin.y) >= 35);
  assert.deepEqual(placeLabel(pin,[pin],300,240), result);
});

test('fog reveals rooms via exit discovery and revealAdjacentOnly never discloses shortcuts from destination', () => {
  const region = RegionDefSchema.parse(yaml.load(fs.readFileSync('games/rpd-last-roll/region.yaml', 'utf8')));
  const ctx = { flags: buildFlagTree(region.flags), inventory: {} };
  const visited: Record<string, boolean> = { hall: true };
  const names = () => getVisibleLocations(region, ctx, visited).map((l) => l.id);
  // Before interacting with scene exit hotspot, only hall is visible
  assert.deepEqual(names(), ['hall']);
  writeFlag(ctx.flags, 'reveal.reception', true);
  assert.deepEqual(names(), ['hall', 'reception']);
  visited.reception = true;
  writeFlag(ctx.flags, 'reveal.south', true);
  assert.deepEqual(names(), ['hall', 'reception', 'south']);
  // Every room has at least one scene exit hotspot (kind: 'exit')
  assert.ok(region.locations.every((l) => l.hotspots.some((h) => h.kind === 'exit')));

  // Verify revealAdjacentOnly + one-way shortcut safety
  const adjRegion = RegionDefSchema.parse({
    ...region,
    map: { ...region.map!, fog: { ...region.map!.fog, revealAdjacentOnly: true } },
    locations: region.locations.map((l) => ({ ...l, mapVisibleWhen: undefined })),
  });
  const shortcut = adjRegion.roads.find((r) => r.shortcut)!;
  writeFlag(ctx.flags, 'unlock.spade_shortcut', true);
  assert.equal(isRoadDiscovered(shortcut, ctx, visited), false);
  visited.office = true;
  assert.equal(isRoadDiscovered(shortcut, ctx, visited), true);
  writeFlag(ctx.flags, 'unlock.spade_shortcut', false);
  assert.equal(isRoadDiscovered(shortcut, ctx, visited), false);
});

test('West wing uses six distinct low-HP itineraries with room exits in both directions', async () => {
  const { loadGameBundleFromDisk, loadHeadlessModulesForGame } = await import('../tools/walkthrough/run-walkthrough.ts');
  const { bundle } = loadGameBundleFromDisk(path.resolve('games/rpd-last-roll'));
  const modules = await loadHeadlessModulesForGame(path.resolve('packages/modules'), bundle.manifest.modules ?? []);
  const source = fs.readFileSync('games/rpd-last-roll/story.ink','utf8');
  const routes = new Set<string>();
  for (let layout = 1; layout <= 6; layout++) {
    // Execute the actual Ink generator for every residue class, without copying its branch logic.
    const compiler = new Compiler(source.replace('RANDOM(1, 96)', String(layout)));
    const story = JSON.parse(compiler.Compile().ToJson());
    const session = createGameSession({...bundle, story}, {modules});
    await session.start();
    assert.equal(session.getFlag('maze.entry'), layout);
    const save = session.exportStateData();
    writeFlag(save.flags, 'event.entry_cleared', true);
    writeFlag(save.flags, 'status.hp', 1);
    session.importStateData(save);
    const ctx = session.getEvalContext();
    const pathIds = findRoutePath(bundle.region, 'entry','gate',ctx).path;
    assert.equal(pathIds.length,5);
    routes.add(pathIds.join('/'));
    for (const ids of [pathIds,[...pathIds].reverse()]) {
      for (let n=0;n<ids.length-1;n++) {
        const loc = bundle.region.locations.find(l => l.id === ids[n])!;
        assert.ok(loc.hotspots.some(h => h.exitTo === ids[n+1] && evaluateCondition(h.when,ctx)),
          ids[n]+' -> '+ids[n+1]);
      }
    }
    writeFlag(ctx.flags, 'maze.shortcut', true);
    assert.deepEqual(findRoutePath(bundle.region,'entry','gate',ctx).path,['entry','gate']);
  }
  assert.equal(routes.size,6);
});
