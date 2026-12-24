import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import yaml from 'js-yaml';
import { CorridorFpsCatalogSchema, GridCaseCatalogSchema } from '../packages/schema/index.ts';
import { applyClues } from '../packages/modules/corridor-fps/clues.ts';
import {
  configuredWave,
  startArena,
} from '../packages/modules/depth-combat/engine/corridor-adapter.ts';
import { AttacheCaseBoard } from '../packages/shared/case/engine/case-board.ts';

const load = (id: string) =>
  yaml.load(fs.readFileSync('games/_corridor-fixture/' + id + '.yaml', 'utf8'));
const catalog = CorridorFpsCatalogSchema.parse(load('corridor-fps'));
const grid = GridCaseCatalogSchema.parse(load('grid-case'));
function setup(key: string, evidence: string) {
  const enc = catalog.encounters[key];
  const arena = startArena({
    grid,
    catalog,
    board: new AttacheCaseBoard(grid),
    wave: configuredWave(catalog, key, enc.waves[0]),
    room: catalog.rooms[enc.room],
    hp: 100,
    maxHp: 100,
    knife: 90,
    seed: 42,
  });
  const has = (id: string) => id === evidence;
  applyClues(arena, enc.clueRules!, { hasFlag: has, hasFile: has, hasItem: has });
  return arena;
}
test('报告揭示弱点且不污染原型', () => {
  const e = setup('elite', 'report').enemies[1];
  assert.ok(e.revealed && e.weakpointMarked);
  assert.equal(setup('elite', '').enemies[1].revealed, false);
});
test('解除护盾同时关闭再生', () => {
  const arena = setup('guard', 'report');
  for (let i = 0; i < 300; i++) arena.step(1 / 60);
  assert.equal(arena.enemies[0].shieldHp, 0);
  assert.equal(setup('guard', '').enemies[0].shieldHp, 110);
});
test('旗标倍率改变同种子射击伤害，仅影响指定原型', () => {
  function damage(evidence: string, index: number) {
    const arena = setup('elite', evidence),
      e = arena.enemies[index];
    const before = e.hp;
    arena.fireWeapon(arena.activeWeapon, [{ enemyUid: e.uid, part: 'shell' }]);
    return before - e.hp;
  }
  assert.ok(damage('', 1) > 0);
  assert.ok(damage('studied', 1) >= damage('', 1) * 1.9);
  assert.equal(damage('studied', 0), damage('', 0));
});
test('持有道具才可击断投掷手', () => {
  for (const evidence of ['tool', '']) {
    const arena = setup('mixed', evidence),
      e = arena.enemies[1];
    for (let i = 0; i < 2; i++)
      arena.fireWeapon(arena.activeWeapon, [{ enemyUid: e.uid, part: 'hand' }], {
        consumeResource: false,
      });
    assert.equal(e.spec.ranged, !evidence);
    assert.equal(e.limbHits?.hand, evidence ? 2 : undefined);
  }
});
