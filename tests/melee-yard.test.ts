import assert from 'node:assert/strict';
import test from 'node:test';
import { MeleeYard } from '../packages/modules/depth-combat/engine/melee-yard.ts';
import { AttacheCaseBoard } from '../packages/shared/case/engine/case-board.ts';
import { loadingBayWave, startArena } from '../packages/modules/depth-combat/engine/corridor-adapter.ts';
import { applyFpsRunPresetToBoard, createFpsRunCatalog } from '../packages/modules/depth-combat/engine/fps-run-catalog.ts';

function meleeArena(wave: import('../packages/modules/depth-combat/engine/fps-arena-types.ts').ArenaWaveDef, room?: import('../packages/combat-core/corridor-rooms.ts').CorridorRoomConfig, practice = false) {
  const grid = createFpsRunCatalog();
  const board = new AttacheCaseBoard(grid);
  applyFpsRunPresetToBoard(board, 'melee');
  board.tray = [];
  board.rebuildOccupancy();
  return startArena({ grid, board, wave, room, seed: 42, practice, hp: 100, maxHp: 100, knife: 60 });
}

function practice(index = 0, slot = 0) {
  const yard = new MeleeYard(index);
  const c = meleeArena(
    { key: 'drill', label: '演武场', desc: '', enemies: yard.wave() },
    yard.room,
    true,
  );
  yard.install(c);
  c.selectSlot(slot);
  return { c, p: c.corridor!, yard };
}

test('yard shares player movement and cannot attack, pursue or finish a run', () => {
  const { c, p } = practice(0, 2);
  const first = c.enemies[0];
  const initial = c.enemies.map((e) => [e.distance, e.lanePosition]);
  for (let i = 0; i < 200; i++) c.step(0.05);
  assert.deepEqual(
    c.enemies.map((e) => [e.distance, e.lanePosition]),
    initial,
  );
  p.key('KeyW', true);
  for (let i = 0; i < 30; i++) c.step(0.05);
  assert.equal(first.distance, 1.55);
  assert.equal(c.hp, 100);
  assert.equal(c.meleePreview().targets.length, 1);
  p.key('KeyW', false);
  p.key('KeyS', true);
  c.step(0.1);
  assert.equal(c.meleePreview().targets.length, 0);
  c.enemies = [first];
  first.distance = 1.55;
  first.hp = 1;
  c.triggerQuickKnife();
  assert.equal(first.hp, 0);
  for (let i = 0; i < 120; i++) c.step(0.05);
  assert.equal(c.outcome, null);
  assert.equal(p.cleared, false);
  assert.equal(p.pursuing, false);
});

test('knife reach includes body margin and the giant shares its visual scale', () => {
  const { c } = practice(0, 2);
  const e = c.enemies[0],
    giant = c.enemies[1];
  for (const [heavy, cap] of [
    [false, 1.65],
    [true, 1.85],
  ] as const) {
    if (heavy) {
      c.beginMeleeCharge();
      c.elapsedMs += 800;
    }
    e.distance = cap;
    assert.equal(c.meleePreview().targets[0].foe, e);
    e.distance += 0.01;
    assert.equal(c.meleePreview().targets.length, 0);
    giant.distance = e.distance;
    giant.lanePosition = 0;
    assert.equal(c.meleePreview().targets[0].foe, giant);
    giant.lanePosition = 2.5;
  }
});

test('a side dodge allows a melee strike and the sight reports the same readiness', () => {
  const { c, p } = practice(1);
  p.key('ShiftLeft', true);
  p.key('KeyD', true);
  c.step(1 / 60);
  assert.ok(p.dodging);
  const preview = c.meleePreview();
  assert.ok(preview.ready && preview.targets.length);
  const hits = c.triggerQuickKnife();
  assert.deepEqual(hits.map((e) => e.enemyUid), preview.targets.map((t) => t.foe.uid));
  assert.equal(c.stamina, 76);
  assert.equal(c.meleePreview().ready, false);
  c.step(.6);
  c.triggerGuard();
  assert.ok(c.tactical?.guardHeld);
  assert.equal(c.meleePreview().ready, false);
  c.releaseGuard();
  c.stamina = 23;
  assert.equal(c.meleePreview().ready, false);
  assert.deepEqual(c.triggerQuickKnife(), []);
});

test('all weapons share the preview, increasing costs and distinct repair caps', () => {
  for (const heavy of [false, true]) {
    const primary: number[] = [];
    for (const [slot, count, light, min, full] of [
      [2, 1, 14, 24, 36],
      [1, 2, 18, 30, 45],
      [0, 3, 24, 36, 54],
    ]) {
      const { c } = practice(1, slot);
      assert.equal(c.meleePercent, slot === 2 ? 60 : 100);
      assert.deepEqual(c.attackCost, { light, heavy: min, full });
      for (const e of c.enemies) e.distance -= 0.45;
      if (heavy) {
        c.beginMeleeCharge();
        c.elapsedMs += 800;
      }
      const preview = c.meleePreview();
      assert.equal(preview.targets.length, count);
      assert.equal(c.knife, 60);
      const events = heavy ? c.releaseMeleeCharge() : c.triggerQuickKnife();
      assert.deepEqual(
        events.map((e) => e.enemyUid),
        preview.targets.map((t) => t.foe.uid),
      );
      assert.equal(c.stamina, 100 - (heavy ? full : light));
      assert.equal(c.knife, 60 - preview.action.hitCost);
      primary.push(events[0].dmg!);
      c.knife = 0;
      assert.equal(c.meleePercent, 0);
    }
    assert.ok(primary[0] < primary[1] && primary[1] < primary[2]);
  }
});

test('local cover survives the hit snapshot even when destroyed, other lanes stay open', () => {
  const { c, p, yard } = practice(3);
  const [behind, left, right] = c.enemies;
  const hp = behind.hp;
  const preview = c.meleePreview();
  assert.deepEqual(
    preview.targets.map((t) => t.foe),
    [left, right],
  );
  assert.equal(preview.obstacles.length, 1);
  assert.equal(p.integrity(0), 35);
  assert.equal(c.triggerQuickKnife().length, 3);
  assert.equal(behind.hp, hp);
  assert.equal(p.integrity(0), 0);
  assert.equal(yard.last?.contacts[0].damage, 35);
  assert.equal(c.knife, 57);
  assert.equal(c.stamina, 76);
  c.elapsedMs += 600;
  assert.equal(c.meleePreview().targets.length, 3);
  c.triggerQuickKnife();
  assert.ok(behind.hp < hp);
});

test('multiple solids have one contact each, rear crossings never generate hard wall hits', () => {
  const { c, p, yard } = practice(4);
  const preview = c.meleePreview();
  assert.equal(preview.obstacles.length, 2);
  assert.equal(preview.targets.length, 2);
  c.triggerQuickKnife();
  assert.equal(yard.last?.contacts.length, 2);
  assert.equal(c.knife, 57);
  assert.equal(p.integrity(1), 60);
  assert.equal(p.integrity(0), 100);
  c.elapsedMs += 600;
  p.x = 4;
  p.z = -2.5;
  p.yaw = 135;
  assert.deepEqual(
    c
      .meleePreview()
      .obstacles.map((o) => o.key)
      .sort(),
    ['rear', 'right'],
  );
  c.triggerQuickKnife();
  assert.equal(c.knife, 57);
  assert.equal(yard.last?.wear, 0);
  yard.room.canEvacuate = true;
  assert.deepEqual(
    c.meleePreview().obstacles.map((o) => o.key),
    ['right'],
  );
});

test('barrel flies without splash damage and stops at the first obstacle or model', () => {
  for (const blocker of ['crate', 'actor', 'side', 'free']) {
    const { c, p, yard } = practice(2);
    const b = yard.barrels.get(0)!;
    const hp = c.enemies.map((e) => e.hp);
    if (blocker === 'crate') p.boxAt(2).z = 3.9;
    if (blocker === 'actor') c.enemies[1].lanePosition = 0;
    if (blocker === 'side') {
      b.box.x = 4.05;
      p.x = 3;
      p.yaw = 32;
    }
    c.triggerQuickKnife();
    assert.ok(b.flight);
    const start = b.box.z;
    c.step(0.12);
    assert.ok(b.lift > 0 && b.box.z > start);
    for (let i = 0; i < 30; i++) c.step(0.05);
    assert.equal(b.lift, 0);
    assert.equal(b.flight, undefined);
    assert.deepEqual(
      c.enemies.map((e) => e.hp),
      hp,
    );
    assert.equal(p.integrity(2), 100);
    if (blocker === 'crate') assert.ok(b.box.z < 3.12 && b.box.z > 3);
    if (blocker === 'actor') assert.ok(b.box.z < 2.8 && b.box.z > 2.6);
    if (blocker === 'side') assert.ok(b.box.x < 4.15 && b.box.x > 4.05);
    if (blocker === 'free') assert.ok(b.box.z > 4);
  }
});

test('armed enemy knife still connects at the end of its lunge', () => {
  const c = meleeArena(loadingBayWave());
  const e = c.enemies[0];
  c.enemies = [e];
  e.spec = { ...e.spec, meleeWeapon: 'combat_knife' };
  e.distance = 1.55;
  e.lanePosition = 0;
  for (let i = 0; i < 120 && c.hp === 100; i++) c.step(0.05);
  assert.ok(c.hp < 100);
});

test('a box shields a second box until the following swing', () => {
  const { c, p, yard } = practice(3);
  const near = p.boxAt(0);
  const far = p.boxAt(1);
  far.x = near.x;
  far.z = near.z + 1;
  assert.deepEqual(
    c.meleePreview().obstacles.map((h) => h.box?.bay),
    [0],
  );
  c.triggerQuickKnife();
  assert.equal(p.integrity(0), 0);
  assert.equal(p.integrity(1), 100);
  assert.equal(yard.last?.contacts.length, 1);
  assert.deepEqual(
    c.meleePreview().obstacles.map((h) => h.box?.bay),
    [1],
  );
  c.elapsedMs += 600;
  c.triggerQuickKnife();
  assert.equal(p.integrity(1), 60);
});

test('charged barrel displacement increases, while the suspended bag stays anchored', () => {
  const lengths = [false, true].map((heavy) => {
    const { c, p, yard } = practice(2);
    const b = yard.barrels.get(0)!;
    const start = b.box.z;
    if (heavy) {
      c.beginMeleeCharge();
      c.elapsedMs += 800;
      c.releaseMeleeCharge();
    } else c.triggerQuickKnife();
    for (let i = 0; i < 60; i++) c.step(0.02);
    const travel = b.box.z - start;
    assert.ok(Math.abs(travel - yard.last!.contacts[0].metres!) < 0.001);
    const bag = c.enemies[0];
    const initial = bag.distance;
    p.x = bag.lanePosition!;
    assert.equal(c.triggerQuickKnife()[0].enemyUid, bag.uid);
    assert.equal(bag.distance, initial);
    assert.ok(bag.swayVel > 0);
    return travel;
  });
  assert.ok(lengths[1] > lengths[0]);
});
