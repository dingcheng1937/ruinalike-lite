import assert from 'node:assert/strict';
import test from 'node:test';
import { Expedition } from '../apps/spectrum-breach/embers/expedition.ts';
import { startArena } from '../packages/modules/depth-combat/engine/corridor-adapter.ts';
import { CORRIDOR_ROOMS } from '../packages/combat-core/corridor-rooms.ts';

test('原版对照同种子同输入，撤退后保留战果', () => {
  const run = new Expedition(211),
    baseline = new Expedition(211);
  const ref = startArena({
    wave: baseline.nextWave,
    board: baseline.board,
    grid: baseline.catalog,
    room: CORRIDOR_ROOMS.wide_hall,
    seed: 211,
    hp: 100,
    maxHp: 100,
    knife: 100,
  });
  run.start();
  const a = run.battle!.arena;
  assert.equal(a.board, run.board);
  for (const c of [ref, a]) {
    c.enemies[0].restMs = 60000;
    c.fireWeapon(c.activeWeapon, []);
    c.triggerGuard();
    c.releaseGuard();
    const p = c.corridor!;
    p.x = 1.2;
    p.z = p.room!.backwardLimit + 1.125;
    p.key('KeyS', true);
    c.step(1);
    p.release();
    c.step(4.5);
  }
  assert.equal(a.outcome, 'evacuated');
  assert.deepEqual(a.buildBattleReport(), ref.buildBattleReport());
  run.settle();
  run.start();
  assert.equal(run.battle!.arena.countGridAmmo('pistol_round'), 19);
});
