import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import yaml from 'js-yaml';
import { CorridorFpsCatalogSchema, GridCaseCatalogSchema } from '../packages/schema/index.ts';
import { createFpsRunCatalog } from '../packages/modules/depth-combat/engine/fps-run-catalog.ts';
import { SPECTRUM_RUN_WEAPONS } from '../packages/modules/depth-combat/engine/fps-weapons.ts';
import {
  ENEMY_SPECS,
  CORRIDOR_MUTATORS,
  ARENA_WAVES,
} from '../packages/modules/depth-combat/engine/fps-arena-types.ts';
import { CORRIDOR_ROOMS } from '../packages/combat-core/corridor-rooms.ts';
const load = (id: string) =>
  yaml.load(fs.readFileSync('games/_corridor-fixture/' + id + '.yaml', 'utf8'));
const fps = CorridorFpsCatalogSchema.parse(load('corridor-fps'));
const grid = GridCaseCatalogSchema.parse(load('grid-case'));
test('走廊 YAML 精确复现四种房型、现代装备、网格、敌人、修正与波次', () => {
  assert.deepEqual(fps.rooms, CORRIDOR_ROOMS);
  assert.deepEqual(fps.enemies, ENEMY_SPECS);
  assert.deepEqual(fps.mutators, CORRIDOR_MUTATORS);
  assert.deepEqual(
    fps.weapons,
    Object.fromEntries(
      Object.entries(SPECTRUM_RUN_WEAPONS).filter(
        ([k, v]) =>
          !['m14_dmr', 'simple_knife', 'bow', 'crossbow'].includes(k) &&
          ['ammo', 'durability', 'consumable'].includes(v.resType),
      ),
    ),
  );
  const original = createFpsRunCatalog({ baselineOnly: true });
  for (const id of [
    'x09_railgun',
    'helios_laser',
    'fire_tome',
    'frost_prism',
    'storm_staff',
    'astral_wand',
    'superconductor_coil',
    'frost_mag',
    'flux_conduit',
  ])
    delete original.items[id];
  original.recipes = original.recipes?.filter((r) => original.items[r.resultId]);
  assert.deepEqual(grid, original);
  for (const { key, label, desc, enemies } of ARENA_WAVES)
    assert.deepEqual(fps.encounters[key].waves, [
      { label, desc, enemies: enemies.map(({ spec, distance }) => ({ enemy: spec.id, distance })) },
    ]);
});
test('拒绝空装备、越界联络门、错误的线索目标和倍率', () => {
  for (const change of [
    { weapons: {} },
    { rooms: { ...fps.rooms, junction: { ...fps.rooms.junction, crossPassageZ: 999 } } },
    ...[
      { kind: 'disable_shield' },
      { kind: 'reveal_weakpoint' },
      { kind: 'damage_mult', mult: 0 },
    ].map((effect) => ({
      encounters: {
        near: {
          ...fps.encounters.near,
          clueRules: [{ when: { requireFile: 'a' }, enemy: 'infected', effect }],
        },
      },
    })),
  ])
    assert.equal(CorridorFpsCatalogSchema.safeParse({ ...fps, ...change }).success, false);
});

import {
  startArena,
  configuredWave,
} from '../packages/modules/depth-combat/engine/corridor-adapter.ts';
import { AttacheCaseBoard } from '../packages/shared/case/engine/case-board.ts';
test('原 TS 与 YAML 在四房型、三个种子下执行相同射击与撤离或阵亡，战报完全一致', () => {
  for (const original of ARENA_WAVES)
    for (const seed of [1, 42, 901]) {
      const enc = fps.encounters[original.key];
      const simulate = (useYaml: boolean) => {
        const catalog = useYaml ? grid : createFpsRunCatalog();
        const board = new AttacheCaseBoard(catalog);
        const wave = useYaml ? configuredWave(fps, original.key, enc.waves[0]) : original;
        const room = useYaml
          ? fps.rooms[enc.room]
          : CORRIDOR_ROOMS[enc.room as keyof typeof CORRIDOR_ROOMS];
        const arena = startArena({
          board,
          grid: catalog,
          wave,
          seed,
          room,
          catalog: useYaml ? fps : undefined,
          hp: 100,
          maxHp: 100,
          knife: 60,
        });
        arena.fireWeapon(arena.activeWeapon, [{ enemyUid: 'E1', part: 'head' }], { focused: true });
        assert.equal(arena.stats.shotsFired, 1);
        if (room.canEvacuate) arena.corridor!.z = room.backwardLimit - 1;
        for (let i = 0; i < 7200 && !arena.outcome; i++) arena.step(1 / 60);
        assert.ok(arena.outcome);
        return arena.buildBattleReport();
      };
      assert.deepEqual(simulate(true), simulate(false));
    }
});
test('配置的枪械伤害及环境修正实际进入结算', () => {
  const data = structuredClone(fps);
  data.weapons.sls_pistol.damage = 78;
  data.mutators!.blackout.headshotMult = 1.76;
  const arena = startArena({
    board: new AttacheCaseBoard(grid),
    grid,
    wave: configuredWave(data, 'guard', data.encounters.guard.waves[0]),
    catalog: data,
    seed: 42,
    room: data.rooms.wide_hall,
    hp: 100,
    maxHp: 100,
    knife: 60,
  });
  assert.equal(arena.activeWeapon.damage, 78);
  assert.equal(arena.mutator?.headshotMult, 1.76);
});
