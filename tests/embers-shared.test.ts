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

import { readFileSync } from 'node:fs';
import { Workshop, parseMode } from '../apps/spectrum-breach/embers/workshop.ts';
import {
  checkKitLayout,
  transferKit,
  formulas,
} from '../packages/modules/depth-combat/engine/field-kit.ts';
const content = parseMode(
  readFileSync(new URL('../apps/spectrum-breach/embers/mode.yaml', import.meta.url), 'utf8'),
);
test('十格、共边、按份、锁定、预览、拆解与单次撤销', () => {
  const w = new Workshop(content),
    b = w.board;
  assert.equal(b.getUnlockedCount(), 10);
  w.grant({ sticks: 2 });
  assert.equal(w.make('combat_knife'), '');
  assert.equal(w.make('bow'), '');
  const f = formulas(b, w.lockedIngredients).find((f) => f.result === 'arrow')!;
  w.lockedIngredients.add(f.input[0].uid);
  assert.ok(w.craft(f));
  w.lockedIngredients.clear();
  assert.equal(
    w.craft(f, () => {}),
    '',
  );
  assert.equal(w.count('arrow'), 0);
  assert.equal(w.make('arrow'), '');
  assert.equal(w.count('sticks'), 2);
  w.make('arrow');
  w.make('arrow');
  assert.deepEqual(
    w.all.filter((i) => i.id === 'arrow').map((i) => i.count),
    [8, 4],
  );
  assert.ok(b.undo());
  assert.equal(w.count('arrow'), 8);
  const bow = w.all.find((i) => i.id === 'bow')!;
  assert.equal(transferKit(b, bow.uid), '');
  assert.equal(checkKitLayout(b, b.snapshotLayout()), '');
  assert.equal(w.use(bow.uid, 'scrap'), '');
  assert.equal(w.count('plank'), 1);
  assert.ok(b.undo());
  assert.equal(w.gear[0].durability, 4);
});
test('满包不扣料，待领和同型武器维修互不串件', () => {
  const w = new Workshop(content),
    b = w.board;
  w.grant({ sticks: 2, green_herb: 24 });
  assert.equal(w.state.pending.green_herb, 24);
  w.grant({ red_herb: 1 });
  for (let i = 0; i < 22; i++) w.grant({ red_herb: 1 });
  const snap = b.snapshotLayout();
  assert.ok(w.make('arrow'));
  assert.deepEqual(b.snapshotLayout(), snap);
  const s = new Workshop(content);
  s.make('combat_knife');
  s.grant({ combat_knife: 1, scrap: 1 });
  const [x, y] = s.all.filter((i) => i.id === 'combat_knife');
  x.durability = 0;
  assert.ok(s.use(y.uid, 'repair'));
  assert.equal(s.use(x.uid, 'repair'), '');
  assert.deepEqual(
    s.all.filter((i) => i.id === 'combat_knife').map((i) => i.durability),
    [3, 6],
  );
  assert.ok(s.board.undo());
  assert.equal(s.count('scrap'), 1);
});
