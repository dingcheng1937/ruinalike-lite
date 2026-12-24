import assert from 'node:assert/strict';
import test from 'node:test';
import type { AttacheCaseBoard, CaseInstance } from '../packages/shared/case/engine/case-board.ts';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import { moveKit, transferKit, type Zone } from '../packages/modules/depth-combat/engine/field-kit.ts';
import {
  commitKitDrop,
  planKitDrop,
  type KitDrop,
} from '../packages/modules/depth-combat/engine/kit-swap.ts';

function setup() {
  const run = new FpsRunController(17);
  run.prepareKit(true);
  const b = run.board;
  const item = (id: string) => [...b.placed, ...b.tray].find((i) => i.id === id)!;
  const counts = (items: CaseInstance[]) => items.map((i) => [i.uid, i.id, i.count ?? 1]).sort();
  const original = counts([...b.placed, ...b.tray]);
  function drop(i: CaseInstance, zone: Zone, x: number, y: number, prior?: KitDrop, rotation = i.rotation) {
    const result = planKitDrop(b, { ...i, x, y, rotation }, zone, prior);
    if (typeof result === 'string') assert.fail(result);
    assert.deepEqual(
      counts([...result.layout.placed, ...result.layout.tray, ...result.queue.map((p) => p.item)]),
      original,
    );
    return result;
  }
  return { b, item, drop, run };
}

test('3×2 shotgun swaps with pistol and two intact stacks as a group, preview is read only', () => {
  const { b, item, drop, run } = setup();
  const before = b.snapshotLayout();
  run.lockedIngredients.add(item('sls_pistol').uid);
  const plan = drop(item('m870_shotgun'), 'gear', 0, 0);
  assert.deepEqual(
    plan.returned.map((i) => [i.id, i.x, i.y, i.count]),
    [
      ['sls_pistol', 0, 0, 1],
      ['pistol_round', 2, 0, 10],
      ['pistol_round', 2, 1, 10],
    ],
  );
  assert.deepEqual(b.snapshotLayout(), before);
  assert.ok(!b.history.canUndo());
  assert.ok(commitKitDrop(b, plan));
  assert.ok(b.placed.some((i) => i.id === 'm870_shotgun'));
  assert.ok(run.lockedIngredients.has(item('sls_pistol').uid));
  assert.ok(b.undo());
  assert.deepEqual(b.snapshotLayout(), before);
  assert.ok(!b.undo());
});

test('single swap uses the original anchor and adjacent free cells, ignores stars and self overlap', () => {
  const { b, item, drop } = setup();
  const red = item('red_herb');
  const sight = item('laser_sight');
  const plan = drop(red, 'store', sight.x, sight.y);
  assert.deepEqual(plan.returned, [{ ...sight, x: red.x, y: red.y }]);
  const moved = drop(item('frost_mag'), 'store', 3, 2);
  assert.equal(moved.hits.length, 0);
  assert.equal(drop(sight, 'gear', 1, 2).hits.length, 1);
  const ammo = drop(item('pistol_round'), 'gear', 2, 1);
  assert.equal(ammo.returned[0].count, 10);
  assert.equal(ammo.layout.placed.filter((i) => i.id === 'pistol_round').length, 2);
  assert.equal(b.placed.length, 7);
});

test('a pending item follows the cursor until placed, cancellation needs no undo and completion needs one', () => {
  const { b, item, drop } = setup();
  const before = b.snapshotLayout();
  const a = drop(item('laser_sight'), 'gear', 0, 0);
  assert.deepEqual(
    a.queue.map((p) => p.item.id),
    ['sls_pistol'],
  );
  assert.equal(commitKitDrop(b, a), false);
  const next = a.queue[0].item;
  assert.equal(typeof planKitDrop(b, { ...next, x: 6, y: 3 }, 'gear', a), 'string');
  const second = drop(next, 'store', 0, 0, a);
  assert.deepEqual(
    second.queue.map((p) => p.item.id),
    ['m870_shotgun'],
  );
  const third = drop(second.queue[0].item, 'gear', 0, 0, second);
  assert.ok(third.queue.length);
  assert.deepEqual(b.snapshotLayout(), before);
  assert.ok(!b.history.canUndo());
  const done = drop(next, 'store', 4, 2, a, 1);
  assert.ok(commitKitDrop(b, done));
  assert.equal(item('sls_pistol').rotation, 1);
  assert.ok(b.undo());
  assert.deepEqual(b.snapshotLayout(), before);
  assert.ok(!b.undo());
});

function layout(b: AttacheCaseBoard, items: [string, number, number][]) {
  b.placed = [];
  b.tray = items.map(([id, x, y], index) => ({ id, x, y, uid: 'sample' + index, rotation: 0 }));
  b.rebuildOccupancy();
}
function preview(b: AttacheCaseBoard, item: CaseInstance, x: number, y: number, prev?: KitDrop) {
  const plan = planKitDrop(b, { ...item, x, y }, 'store', prev);
  if (typeof plan === 'string') assert.fail(plan);
  return plan;
}

test('partial packing maximizes item count then area and appends subsequent pickups in reading order', () => {
  const { b } = setup();
  // Sliding a 2×2 item one cell right frees a 1×2 strip.
  layout(b, [
    ['sls_pistol', 0, 0],
    ['combat_knife', 2, 0],
    ['laser_sight', 3, 0],
  ]);
  const first = preview(b, b.tray[0], 1, 0);
  assert.deepEqual(
    first.returned.map((i) => [i.id, i.x, i.y]),
    [['combat_knife', 0, 0]],
  );
  layout(b, [
    ['sls_pistol', 0, 0],
    ['m870_shotgun', 2, 0],
    ['combat_knife', 5, 0],
    ['green_herb', 0, 3],
    ['red_herb', 1, 3],
  ]);
  const noRoom = preview(b, b.tray[0], 4, 0);
  assert.equal(noRoom.returned[0].id, 'combat_knife');
  assert.deepEqual(
    noRoom.queue.map((p) => p.item.id),
    ['m870_shotgun'],
  );
  // Two wide guns overlap the vertical knife's destination at distinct rows.
  layout(b, [
    ['combat_knife', 0, 0],
    ['m870_shotgun', 1, 2],
    ['sls_pistol', 1, 0],
    ['fire_tome', 4, 0],
  ]);
  const before = b.snapshotLayout();
  const a = preview(b, b.tray[0], 1, 1);
  assert.deepEqual(
    a.queue.map((p) => p.item.id),
    ['sls_pistol', 'm870_shotgun'],
  );
  const c = preview(b, a.queue[0].item, 4, 0, a);
  assert.deepEqual(
    c.queue.map((p) => p.item.id),
    ['m870_shotgun', 'fire_tome'],
  );
  const d = preview(b, c.queue[0].item, 4, 2, c);
  const end = preview(b, d.queue[0].item, 2, 0, d);
  assert.equal(end.queue.length, 0);
  assert.ok(commitKitDrop(b, end));
  assert.equal(new Set(b.tray.map((i) => i.uid)).size, 4);
  assert.ok(b.undo());
  assert.deepEqual(b.snapshotLayout(), before);
});

test('group packing prioritizes two single cells over a larger item, then larger area on a tie', () => {
  const { b } = setup();
  layout(b, [
    ['sls_pistol', 0, 0],
    ['combat_knife', 2, 0],
    ['green_herb', 3, 0],
    ['combat_knife', 6, 0],
    ['red_herb', 3, 1],
  ]);
  // A knife on the far right displaces the pistol and leaves just one column free.
  const tryPacking = () => {
    const pending = preview(b, b.tray[3], 1, 0);
    return preview(b, pending.queue[0].item, 2, 0, pending);
  };
  const c = tryPacking();
  assert.deepEqual(
    c.returned.map((i) => i.id),
    ['green_herb', 'red_herb'],
  );
  b.tray.pop();
  const tie = tryPacking();
  assert.equal(tie.returned[0].id, 'combat_knife');
});

test('storage pages stay isolated, pack movement, rotation and automatic transfer do not swap', () => {
  const { b, item } = setup();
  const red = item('red_herb');
  const before = b.snapshotLayout();
  assert.equal(typeof planKitDrop(b, { ...red, y: 4 }, 'store'), 'string');
  assert.equal(typeof planKitDrop(b, { ...red, x: 0, y: 2 }, 'store'), 'string');
  assert.equal(typeof planKitDrop(b, { ...red, x: 4, y: 2 }, 'gear'), 'string');
  assert.ok(moveKit(b, red.uid, 'gear', 1, 3, 0));
  assert.ok(transferKit(b, item('m870_shotgun').uid));
  assert.deepEqual(b.snapshotLayout(), before);
  red.y = 4;
  const result = preview(b, red, 3, 0);
  assert.equal(result.returned[0].y, 4);
});
