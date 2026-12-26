import assert from 'node:assert/strict';
import test from 'node:test';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import { transferKit } from '../packages/modules/depth-combat/engine/field-kit.ts';

function extraction() {
  return new FpsRunController(17, undefined, undefined, { mode: 'extraction' });
}

test('neither repeated starters, crafted items nor classic loadouts can be stowed for cash', () => {
  const run = extraction();
  for (let n = 0; n < 2; n++) {
    assert.equal(run.quickCraftStarterGear().ok, true);
    const before = run.board.snapshotLayout();
    for (const id of ['green_herb', 'bow', 'simple_knife', 'arrow']) {
      const unit = before.placed.find((i) => i.id === id)!;
      assert.equal(run.exportItemToStash(unit.uid).ok, false);
    }
    assert.deepEqual(run.board.snapshotLayout(), before);
    run.restart();
  }
  const classic = new FpsRunController(17);
  classic.prepareKit(false);
  const shotgun = classic.board.placed.find((i) => i.id === 'm870_shotgun')!;
  assert.equal(classic.exportItemToStash(shotgun.uid).ok, false);
  assert.equal(classic.importStashItemToTray({ id: 'spray' }).ok, false);
});

test('mixed starter and withdrawn materials return only the original quantity and value', () => {
  const run = extraction();
  const { board } = run;
  const scrap = board.tray.find((i) => i.id === 'scrap')!;
  const imported = run.importStashItemToTray({ id: 'scrap', count: 3, value: 5 });
  assert.equal(imported.uid, scrap.uid);
  assert.equal(scrap.count, 4);
  run.lockedIngredients.add(scrap.uid);
  assert.equal(run.exportItemToStash(scrap.uid).ok, false);
  run.lockedIngredients.clear();
  const before = board.snapshotLayout();
  assert.equal(run.craftRecipe('craft_simple_knife').ok, true);
  assert.equal(board.undo(), true);
  assert.deepEqual(board.snapshotLayout(), before);
  assert.equal(board.redo(), true);
  const returned = run.exportItemToStash(scrap.uid).item!;
  assert.deepEqual([returned.id, returned.count, returned.value], ['scrap', 3, 5]);
  assert.equal(board.undo(), false);
  assert.equal(board.redo(), false);
  assert.equal(run.exportItemToStash(scrap.uid).ok, false);
  assert.ok(!board.tray.some((i) => i.id === 'scrap'));

  run.restart();
  const uid = run.importStashItemToTray({ id: 'scrap', count: 2, value: 4 }).uid!;
  assert.equal(run.exportItemToStash(uid).item?.count, 2);
  assert.equal(run.board.tray.find((i) => i.uid === uid)?.count, 1);
  assert.equal(run.exportItemToStash(uid).ok, false);
});

test('partial merges, undo and repeated splits preserve the original total including zero-value units', () => {
  const run = extraction();
  const { board } = run;
  const id = 'pistol_round';
  const first = run.importStashItemToTray({ id, count: 8, value: 4 }).uid!;
  assert.equal(transferKit(board, first), '');
  run.importStashItemToTray({ id, count: 5, value: 7 });
  const second = board.tray.find((i) => i.id === id)!;
  const full = board.snapshotLayout();
  assert.equal(full.placed[0].count, 10);
  assert.equal(second.count, 3);
  assert.ok(board.split(first));
  assert.ok(board.undo());
  assert.deepEqual(board.snapshotLayout(), full);
  assert.ok(board.redo());
  const target = board.placed[0];
  assert.ok(board.drop(second.uid, target.x, target.y, 0).ok);
  assert.equal(board.tray.find((i) => i.uid === second.uid)?.count, 2);
  while (board.split(first)) { /* split into individual rounds */ }
  let quantity = 0;
  let value = 0;
  for (const stack of [...board.placed, ...board.tray].filter((i) => i.id === id)) {
    const item = run.exportItemToStash(stack.uid).item!;
    quantity += item.count;
    value += item.value;
  }
  assert.deepEqual([quantity, value], [13, 11]);
  assert.equal(board.undo(), false);
});

test('consumption removes the original units and crafting into their stack creates no new credit', () => {
  const run = extraction();
  const { board } = run;
  const uid = run.importStashItemToTray({ id: 'arrow', count: 3, value: 5 }).uid!;
  assert.ok(board.consumeOne(uid));
  assert.ok(run.craftRecipe('craft_arrow').ok);
  assert.equal(board.tray.find((i) => i.uid === uid)?.count, 6);
  const item = run.exportItemToStash(uid).item!;
  assert.deepEqual([item.count, item.value], [2, 4]);
  assert.equal(board.tray.find((i) => i.uid === uid)?.count, 4);
  assert.equal(run.exportItemToStash(uid).ok, false);
});

test('a weapon cannot bank free repairs, and undo restores its original durability and price', () => {
  const run = extraction();
  const uid = run.importStashItemToTray({ id: 'simple_knife', value: 29, durability: 13 }).uid!;
  assert.ok(run.repairWeaponWithMaterial(uid).ok);
  assert.equal(run.exportItemToStash(uid).ok, false);
  assert.ok(run.board.undo());
  const item = run.exportItemToStash(uid).item!;
  assert.deepEqual([item.durability, item.value], [13, 29]);
  assert.equal(run.board.undo(), false);
  const spray = run.importStashItemToTray({ id: 'spray' }).uid!;
  run.quickCraftStarterGear();
  run.startCombat();
  assert.equal(run.exportItemToStash(spray).ok, false);
  run.restart();
  assert.equal(run.exportItemToStash(spray).ok, false);
});
