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
      Object.entries(SPECTRUM_RUN_WEAPONS).filter(([, v]) =>
        ['ammo', 'durability', 'consumable'].includes(v.resType),
      ),
    ),
  );
  const original = createFpsRunCatalog();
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
