import { ControlRoom } from './embers-control.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Expedition } from '../apps/spectrum-breach/embers/expedition.ts';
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

import {
  benchmark,
  builds,
  defaults,
  type Build,
} from '../apps/spectrum-breach/embers/expedition.ts';
import { moveKit } from '../packages/modules/depth-combat/engine/field-kit.ts';
test('四构筑三掉落共享快照，配件星标旋转和换件，读档不重抽', () => {
  for (const drop of ['random', 'fixed', 'empty'] as const)
    for (const id of Object.keys(builds) as Build[]) {
      const r = benchmark(content, 211, { ...defaults, drop }, id);
      assert.equal(r.hp, 80);
      assert.equal(r.count('pistol_round'), 3 + (r.state.drop === 'pistol_round' ? 2 : 0));
      assert.equal(r.board.beltLinks().length, 1);
      const part = r.gear.find((i) => i.id === r.state.accessory)!;
      assert.equal(moveKit(r.board, part.uid, 'gear', part.x, part.y, (part.rotation + 2) % 4), '');
      assert.equal(r.board.beltLinks().length, 0);
      r.board.undo();
      const s = Expedition.resume(content, r.checkpoint());
      s.start();
      const a = s.battle!.arena;
      assert.equal(a.activeWeapon.linkedPart, part.id);
      assert.equal(a.activeItem!.upgrade, builds[id][1]);
      if (id === 'bow') assert.equal(a.activeWeapon.drawSeconds, 0.6);
      if (id === 'crossbow') assert.equal(a.activeWeapon.reloadTime, 1.35);
      if (id === 'pistol') assert.equal(a.activeAmmo!.mag, 3);
      a.outcome = 'evacuated';
      s.settle();
      assert.ok(s.accessory('grip'));
      assert.equal(s.state.drop, r.state.drop);
      s.stageIndex++;
      s.state.swapped = false;
      assert.equal(s.accessory('grip'), '');
      assert.equal(s.count(part.id), 0);
      assert.ok(s.accessory(part.id));
      assert.ok(s.board.undo());
      assert.equal(s.count(part.id), 1);
      assert.equal(s.state.swapped, false);
    }
});
test('救急 44/45、材料可恢复性、手动拆解与替代维修', () => {
  const r = new Expedition(content, 211, { ...defaults, drop: 'empty', alternative: true });
  r.stageIndex = 4;
  r.unlock();
  r.grant(content.grants[2]);
  r.pick('repair');
  r.hp = 45;
  assert.deepEqual(r.aidOptions, []);
  r.hp = 44;
  assert.deepEqual(r.aidOptions, ['heal']);
  r.board.tray = r.all.filter((i) => i.id === 'sls_pistol');
  r.board.rebuildOccupancy();
  assert.deepEqual(r.aidOptions, ['heal', 'ammo']);
  assert.equal(r.rescue('ammo'), '');
  assert.equal(r.count('pistol_round'), 2);
  assert.ok(r.rescue('heal'));
  r.board.undo();
  r.grant({ bow: 1, scrap: 1, arrow: 1 });
  const bow = r.all.find((i) => i.id === 'bow')!;
  assert.equal(r.modify(bow.uid, 'strengthen'), '');
  assert.equal(bow.durability, 8);
  bow.durability = 0;
  assert.ok(!Array.from<string>(r.aidOptions).includes('ammo'));
  assert.equal(r.use(bow.uid, 'repair', true), '');
  assert.equal(r.count('scrap'), 0);
  assert.equal(r.use(bow.uid, 'scrap'), '');
  assert.deepEqual(r.aidOptions, []);
});
test('八条改装与八件配件各自生效，未链接或未改装保留原值', () => {
  for (const [key, [id]] of Object.entries(content.modifications)) {
    const r = new Expedition(content, 211);
    r.stageIndex = 2;
    r.state.picked = 'repair';
    r.grant({ [id]: 1 });
    const uid = equip(r, id);
    const i = r.gear[0];
    if (i.durability) i.durability--;
    const before = i.durability;
    r.start();
    const base = r.battle!.arena.activeWeapon;
    r.battle = undefined;
    assert.equal(r.modify(uid, key), '');
    assert.ok(r.modify(uid, key));
    r.start();
    const a = r.battle!.arena,
      w = a.activeWeapon;
    if (key === 'strengthen' || key === 'reinforce') assert.equal(i.durability, before! + 4);
    if (key === 'quick') assert.ok(w.adsSpeed > base.adsSpeed);
    if (key === 'stable') assert.ok(w.rpm > base.rpm);
    if (key === 'draw') assert.ok(w.drawSeconds! < base.drawSeconds!);
    if (key === 'heavy') assert.equal(w.stanceMultiplier, 1.4);
    if (key === 'crank') assert.ok(w.reloadTime < base.reloadTime);
    if (key === 'tactical') assert.equal(a['getGuardKnifeCost'](false), 1);
  }
  for (const [key, [id]] of Object.entries(content.accessories)) {
    const r = new Expedition(content, 211);
    r.stageIndex = 2;
    r.state.picked = 'repair';
    r.grant({ [id]: 1 });
    equip(r, id);
    assert.equal(r.accessory(key), '');
    equip(r, key);
    r.start();
    const a = r.battle!.arena;
    assert.equal(a.activeWeapon.linkedPart, key);
    if (key === 'grip') {
      assert.equal(a['getGuardKnifeCost'](), 1);
      a.firstGuardSpent = true;
      assert.equal(a['getGuardKnifeCost'](), 2);
    }
    if (key === 'guard') {
      a['grantCounterReward'](a.enemies[0].uid);
      assert.equal(a.enemies[0].counterWindowMs, 2000);
    }
    if (key === 'rest') assert.equal(a.activeWeapon.rpm, 200);
    if (key === 'clip') assert.ok(a.activeWeapon.reloadTime < 1.55);
    if (key === 'laser') assert.ok(a.activeWeapon.focusDuration < 0.65);
  }
});

test('8 发中装填 3 发，补至 5 发后开火只扣一次，撤退不补空匣', () => {
  const r = new Expedition(content, 211);
  r.grant({ sls_pistol: 1, pistol_round: 8 });
  const uid = equip(r, 'sls_pistol');
  equip(r, 'pistol_round');
  const gun = r.gear.find((i) => i.uid === uid)!;
  gun.loaded = 3;
  r.start();
  const a = r.battle!.arena;
  assert.equal(a.activeAmmo!.mag, 3);
  assert.equal(a.activeAmmo!.reserve, 5);
  a.activeWeapon.magSize = 5;
  assert.equal(a.completeReload(), 2);
  assert.equal(a.countGridAmmo('pistol_round'), 8);
  a.fireWeapon(a.activeWeapon, []);
  assert.equal(a.countGridAmmo('pistol_round'), 7);
  for (let j = 0; j < 4; j++) a.fireWeapon(a.activeWeapon, []);
  a.outcome = 'evacuated';
  r.settle();
  const s = Expedition.resume(content, r.checkpoint());
  s.start();
  assert.deepEqual(s.battle!.arena.activeAmmo, { mag: 0, magMax: 10, reserve: 3 });
});
test('弩能打断未脱手的投掷，护盾先吸收，破甲矢额外削盾', () => {
  const damage = (ap: boolean, shield: boolean) => {
    const r = benchmark(content, 211, { ...defaults, drop: 'empty' }, 'crossbow');
    if (ap) {
      const bolts = r.gear.find((i) => i.id === 'bolt')!;
      transferKit(r.board, bolts.uid);
      r.grant({ piercer: 1 });
      equip(r, 'piercer');
      assert.equal(r.preload(r.gear[0].uid, 'piercer'), '');
    }
    if (shield) {
      r.stageIndex = 4;
      r.settings.elite = 'shield_guard';
    }
    r.start();
    const a = r.battle!.arena,
      foe = a.enemies[shield ? 2 : 1];
    const before = foe.shieldHp;
    foe.chargeMs = 800;
    a.fireWeapon(a.activeWeapon, [{ enemyUid: foe.uid, part: 'body' }]);
    if (!shield) {
      assert.equal(a.stats.interrupts, 1);
      assert.equal(foe.chargeMs, 0);
    }
    return before - foe.shieldHp;
  };
  damage(false, false);
  assert.ok(damage(true, true) > damage(false, true));
});
test('弓按剩余耐久限制可用射次，耗尽后只能修理或改换武器', () => {
  const r = new Expedition(content, 211);
  r.make('bow');
  r.grant({ arrow: 6 });
  equip(r, 'bow');
  equip(r, 'arrow');
  r.gear[0].durability = 2;
  assert.equal(r.readyWeapons[0].count, 2);
  r.start();
  const a = r.battle!.arena;
  for (let i = 0; i < 5; i++) a.fireWeapon(a.activeWeapon, []);
  assert.equal(a.countGridAmmo('arrow'), 4);
  assert.equal(a.stats.shotsFired, 2);
});
