import assert from 'node:assert/strict';
import test from 'node:test';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import {
  combineKit,
  formulas,
  kitBonus,
  moveKit,
  organizeLoot,
  storagePages,
  transferKit,
} from '../packages/modules/depth-combat/engine/field-kit.ts';

function setup() {
  const run = new FpsRunController(17);
  run.prepareKit(true);
  const b = run.board;
  const item = (id: string) => [...b.bags, ...b.placed, ...b.tray].find((i) => i.id === id)!;
  return { run, b, item };
}

test('moving and rotating a loaded pack preserves its contents and rolls back collisions', () => {
  const { b, item } = setup();
  const pack = item('reload_pack').uid;
  const gun = item('m870_shotgun').uid;
  assert.equal(moveKit(b, pack, 'gear', 3, 0, 0), '');
  assert.equal(moveKit(b, gun, 'gear', 3, 0, 0), '');
  const before = b.snapshotLayout();
  assert.ok(moveKit(b, pack, 'gear', 2, 0, 0));
  assert.deepEqual(b.snapshotLayout(), before);
  assert.equal(moveKit(b, pack, 'gear', 5, 1, 1), '');
  assert.deepEqual(
    [item('m870_shotgun').x, item('m870_shotgun').y, item('m870_shotgun').rotation],
    [5, 1, 1],
  );
  assert.equal(kitBonus(b, item('m870_shotgun')), 'reload');
  assert.equal(b.undo(), true);
  assert.deepEqual(b.snapshotLayout(), before);
  assert.equal(transferKit(b, pack), '');
  assert.ok(b.tray.some((i) => i.uid === gun));
  assert.equal(kitBonus(b, item('m870_shotgun')), undefined);
});

test('a gun spanning two packs is usable but has no bonus and blocks moving either pack', () => {
  const { b, item } = setup();
  assert.equal(moveKit(b, item('reload_pack').uid, 'gear', 3, 0, 0), '');
  for (const ammo of b.placed.filter((i) => i.id === 'pistol_round'))
    assert.equal(transferKit(b, ammo.uid), '');
  assert.equal(moveKit(b, item('m870_shotgun').uid, 'gear', 2, 0, 0), '');
  assert.equal(kitBonus(b, item('m870_shotgun')), undefined);
  assert.match(moveKit(b, item('reload_pack').uid, 'gear', 4, 0, 0), /横跨/);
});

test('only equipped items and bonuses enter combat, stowed knife keeps its condition', () => {
  const baseline = setup().run.startCombat();
  assert.ok(!baseline.slots.some((s) => s.key === 'm870_shotgun'));
  const { run, b, item } = setup();
  for (const id of ['reload_pack', 'm870_shotgun', 'aid_pack', 'combat_knife'])
    assert.equal(transferKit(b, item(id).uid), '');
  const aid = item('aid_pack');
  assert.equal(moveKit(b, item('green_herb').uid, 'gear', aid.x, aid.y, 0), '');
  run.hp = 20;
  const combat = run.startCombat();
  assert.ok(combat.slots.some((s) => s.key === 'm870_shotgun'));
  assert.equal(
    combat.activeSpecs.m870_shotgun.reloadTime,
    baseline.activeSpecs.m870_shotgun.reloadTime * 0.85,
  );
  assert.equal(combat.knife, 0);
  combat.useHeal();
  assert.equal(combat.hp, 62);
  combat.outcome = 'victory';
  run.completeCombat();
  assert.equal(run.knife, 60);
});

test('herbs require a shared edge and an unlocked pair; undo restores both exact instances', () => {
  const { b, item } = setup();
  const lock = new Set<string>();
  const herb = () => formulas(b, lock).find((f) => f.result === 'mixed_herb');
  assert.equal(herb(), undefined);
  assert.equal(moveKit(b, item('red_herb').uid, 'gear', 2, 3, 0), '');
  const snap = b.snapshotLayout(),
    recipe = herb()!;
  lock.add(item('green_herb').uid);
  assert.equal(herb(), undefined);
  assert.ok(combineKit(b, recipe, lock));
  assert.deepEqual(b.snapshotLayout(), snap);
  lock.clear();
  assert.equal(combineKit(b, recipe, lock), '');
  assert.ok(item('mixed_herb'));
  assert.ok(!item('red_herb'));
  assert.ok(combineKit(b, recipe, lock));
  b.undo();
  assert.deepEqual(b.snapshotLayout(), snap);
});

test('upgrading deployed bag consumes only parts and preserves equipment', () => {
  const { b, item } = setup();
  assert.equal(moveKit(b, item('precision_parts').uid, 'gear', 2, 3, 0), '');
  const lock = new Set<string>();
  const recipe = formulas(b, lock).find((f) => f.result === 'reload_pack')!;
  assert.equal(combineKit(b, recipe, lock), '');
  assert.ok(b.bags.some((i) => i.id === 'reload_pack' && i.y === 2));
  assert.ok(item('combat_knife'));
  assert.ok(!item('precision_parts'));
});

test('failed craft never deletes inputs, new loot can overflow onto another grid page', () => {
  const { b } = setup();
  b.tray = [];
  b.addItemToTray('flux_core');
  for (let i = 1; i < b.cols * b.rows; i++) b.addItemToTray('red_herb');
  organizeLoot(b);
  const snap = b.snapshotLayout(),
    lock = new Set<string>();
  const shield = formulas(b, lock).find((f) => f.result === 'one_shot_shield')!;
  assert.match(combineKit(b, shield, lock), /放不下/);
  assert.deepEqual(b.snapshotLayout(), snap);
  b.addItemToTray('green_herb');
  organizeLoot(b);
  assert.equal(storagePages(b), 2);
  assert.equal(
    formulas(b, lock).some((f) => f.result === 'mixed_herb'),
    false,
  );
});
