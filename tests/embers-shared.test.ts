import assert from 'node:assert/strict';
import test from 'node:test';
import { ControlRoom, Expedition } from '../apps/spectrum-breach/embers/expedition.ts';
import { startArena } from '../packages/modules/depth-combat/engine/corridor-adapter.ts';
import { CORRIDOR_ROOMS } from '../packages/combat-core/corridor-rooms.ts';

test('原版对照同种子同输入，撤退后保留战果', () => {
  const run = new ControlRoom(211),
    baseline = new ControlRoom(211);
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

test('五段清场、三次补给、撤退读档、失败与种子复现', () => {
  let r = new Expedition(content, 211);
  assert.equal(r.make('combat_knife'), '');
  transferKit(r.board, r.all.find((i) => i.id === 'combat_knife')!.uid);
  for (let k = 0; k < 5; k++) {
    if (k >= 2) {
      if (k === 2) {
        assert.equal(r.count('pistol_round'), 3 + (r.state.drop === 'pistol_round' ? 2 : 0));
        assert.equal(r.count('sls_pistol'), 1);
      }
      r.pick('parts');
      r.pick('parts');
      assert.equal(r.count('parts'), k - 1);
    }
    r.start();
    const a = r.battle!.arena;
    if (k === 2) {
      a.enemies[0].hp = 0;
      a.enemies[1].hp = 17;
      a.knife = 2;
      a.hp = 54;
      a.outcome = 'evacuated';
      r.settle();
      r = Expedition.resume(content, r.checkpoint());
      r.start();
      const resumed = r.battle!.arena;
      assert.deepEqual(
        resumed.livingEnemies.map((e) => e.hp),
        [17],
      );
      assert.equal(resumed.knife, 2);
      assert.equal(resumed.hp, 54);
      assert.equal(r.needsSupply, false);
    }
    const b = r.battle!.arena;
    b.enemies.forEach((e) => {
      e.hp = 0;
    });
    b.step(0.01);
    assert.equal(r.stageIndex, k);
    b.corridor!.key('KeyS', true);
    for (let i = 0; i < 160 && !b.outcome; i++) b.step(0.1);
    assert.equal(b.outcome, 'victory');
    r.settle();
    r.settle();
    assert.equal(r.stageIndex, k + 1);
  }
  assert.equal(r.result, '撤离成功');
  assert.equal(r.log.length, 6);
  const retry = new Expedition(content, 211);
  retry.stageIndex = 2;
  retry.offer();
  assert.equal(retry.state.drop, r.log[2].drop);
  retry.pick('parts');
  retry.start();
  retry.battle!.arena.hp = 0;
  retry.battle!.arena.outcome = 'defeated';
  retry.settle();
  assert.equal(retry.result, '阵亡');
});

function equip(r: Expedition, id: string) {
  const i = r.board.tray.find((i) => i.id === id)!;
  assert.ok(i, id);
  assert.equal(transferKit(r.board, i.uid), '');
  return i.uid;
}
test('两箭射空后余两耐久，切防与换位不扣箭，同型弓不串件', () => {
  const r = new Expedition(content, 211);
  r.make('bow');
  r.make('arrow');
  r.grant({ bow: 1 });
  equip(r, 'bow');
  equip(r, 'bow');
  equip(r, 'arrow');
  r.start();
  const a = r.battle!.arena;
  assert.equal(a.activeWeapon.id, 'bow');
  a.drawTime = 0.8;
  assert.equal(a.drawFraction, 1);
  a.selectSlot(1);
  assert.equal(a.drawTime, 0);
  assert.equal(a.countGridAmmo('arrow'), 4);
  for (let i = 0; i < 2; i++) a.fireWeapon(a.activeWeapon, []);
  assert.equal(a.countGridAmmo('arrow'), 2);
  assert.equal(a.activeItem!.durability, 2);
  a.selectSlot(0);
  assert.equal(a.activeItem!.durability, 4);
  a.activeItem!.durability = 0;
  assert.deepEqual(a.fireWeapon(a.activeWeapon, []), []);
  assert.equal(a.countGridAmmo('arrow'), 2);
});
test('预装换矢、上弦、移走弹药、撤退不复制弹药', () => {
  const r = new Expedition(content, 211);
  r.stageIndex = 1;
  r.unlock();
  r.grant({ trigger: 1, bolt: 3, piercer: 2, crossbow: 1 });
  const uid = equip(r, 'crossbow');
  equip(r, 'bolt');
  equip(r, 'piercer');
  assert.equal(r.preload(uid, 'piercer'), '');
  assert.equal(r.preload(uid, 'bolt'), '');
  r.start();
  const a = r.battle!.arena;
  assert.equal(a.activeAmmo!.mag, 1);
  a.fireWeapon(a.activeWeapon, []);
  assert.equal(a.countGridAmmo('bolt'), 2);
  assert.equal(a.activeAmmo!.mag, 0);
  assert.equal(a.completeReload(), 1);
  assert.equal(a.countGridAmmo('bolt'), 2);
  a.outcome = 'evacuated';
  r.settle();
  const s = Expedition.resume(content, r.checkpoint());
  assert.equal(s.gear[0].loaded, 1);
  assert.equal(s.gear[0].durability, 5);
  transferKit(s.board, s.gear.find((i) => i.id === 'bolt')!.uid);
  s.reconcile();
  assert.equal(s.gear[0].loaded, 0);
  assert.equal(s.count('bolt'), 2);
});
