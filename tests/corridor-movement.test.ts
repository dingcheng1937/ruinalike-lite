import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BAY,
  HALF,
  RADIUS,
  DODGE,
  WALK_SPEED,
  SLIDE_SPEED,
  targetAt,
  CorridorMovement,
  crateAt,
} from '../packages/combat-core/corridor-movement.ts';

function near(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
}

test('mouse look is bounded and last held direction wins independent of view', () => {
  const p = new CorridorMovement(4);
  p.look(10, 5);
  assert.equal(p.yaw, 42);
  assert.equal(p.pitch, -42);
  assert.equal(p.key('ArrowUp', true), false);
  p.key('KeyW', true);
  p.key('KeyA', true);
  p.key('KeyW', true); // keyboard repeat
  p.step(0.4);
  near(p.x, -0.4 * WALK_SPEED);
  near(p.z, 0);
  p.key('KeyA', false);
  p.step(0.4);
  near(p.z, 0.4 * WALK_SPEED);
  p.release();
  p.step(1);
  near(p.z, 0.4 * WALK_SPEED);
});

test('four locked dodges accept either key order, finish on release and never auto-repeat', () => {
  for (const [code, dx, dz] of [
    ['KeyW', 0, 1],
    ['KeyS', 0, -1],
    ['KeyA', -1, 0],
    ['KeyD', 1, 0],
  ] as const) {
    const p = new CorridorMovement(12);
    p.key('ShiftRight', true);
    p.key(code, true);
    p.step(0.08);
    p.key(code, false);
    p.step(0.2);
    near(p.x, dx * DODGE.distance);
    near(p.z, dz * DODGE.distance);
    p.key('ShiftRight', false);
    p.key(code, true);
    p.key('ShiftLeft', true); // still cooling down
    p.step(0.4);
    assert.equal(p.dodging, null);
    near(Math.hypot(p.x, p.z), DODGE.distance + WALK_SPEED * 0.4);
  }
  const p = new CorridorMovement(7);
  p.key('KeyW', true);
  p.key('ShiftLeft', true);
  p.key('KeyD', true);
  p.step(0.8);
  near(p.z, DODGE.distance);
  near(p.x, WALK_SPEED * 0.6);
  p.key('KeyD', false);
  assert.equal(p.dodging, null);
  p.key('ShiftLeft', false);
  p.key('ShiftLeft', true);
  assert.equal(p.dodging, 'KeyW');
  p.release();
  p.step(1);
  near(p.z, DODGE.distance);
});

test('contact ends the dash even in its first frame, only held input slides', () => {
  const box = crateAt(52, 0);
  const face = box.z - box.half - RADIUS;
  for (const hold of [true, false]) {
    const p = new CorridorMovement(52);
    p.z = face - 0.3;
    p.key('KeyW', true);
    p.key('ShiftLeft', true);
    if (!hold) p.key('KeyW', false);
    p.step(0.1);
    assert.equal(p.dodging, null);
    assert.equal(p.lastDodge, 'KeyW');
    near(p.cooldown, DODGE.cooldown - 0.1);
    near(p.z, face);
    near(p.x, hold ? (0.1 - (0.3 * DODGE.duration) / DODGE.distance) * SLIDE_SPEED : 0);
    assert.equal(p.sliding, hold ? 'KeyD' : null);
    p.key('KeyW', false);
    const x = p.x;
    p.step(1);
    near(p.x, x);
    near(p.z, face);
    assert.equal(p.sliding, null);
  }
});

test('four faces slide at half speed and resume the original direction at the corner', () => {
  const b = crateAt(52, 0);
  const extent = b.half + RADIUS;
  for (const [key, axis, cross, sign] of [
    ['KeyW', 'z', 'x', 1],
    ['KeyS', 'z', 'x', -1],
    ['KeyD', 'x', 'z', 1],
    ['KeyA', 'x', 'z', -1],
  ] as const) {
    for (const offset of [-0.1, 0, 0.1]) {
      const p = new CorridorMovement(52);
      const side = offset < 0 ? -1 : 1;
      const face = b[axis] - sign * extent;
      p[axis] = face;
      p[cross] = b[cross] + offset;
      p.key(key, true);
      p.step(0.2);
      near(p[axis], face);
      near(p[cross], b[cross] + offset + side * WALK_SPEED * 0.1);
      p.step((extent - Math.abs(offset)) / SLIDE_SPEED);
      near(p[cross], b[cross] + side * extent);
      near(p[axis], face + sign * WALK_SPEED * 0.2);
      assert.equal(p.sliding, null);
    }
  }
});

test('rejects narrow gap, manual turn takes priority and blur clears sliding', () => {
  const p = new CorridorMovement(52);
  const b = crateAt(52, -1);
  assert.ok(HALF - b.x - b.half < 2 * RADIUS);
  p.x = b.x + 0.1;
  p.z = b.z - b.half - RADIUS;
  p.key('KeyW', true);
  p.step(0.1);
  assert.equal(p.sliding, 'KeyA');
  p.key('KeyD', true);
  const x = p.x;
  p.step(0.1);
  near(p.x, x + 0.1 * WALK_SPEED);
  p.step(1);
  near(p.x, HALF - RADIUS);
  assert.ok(p.blocked);
  p.key('KeyD', false);
  p.step(0.05);
  assert.equal(p.sliding, 'KeyA');
  p.release();
  p.step(1);
  assert.equal(p.sliding, null);
  near(p.x, HALF - RADIUS - 0.05 * SLIDE_SPEED);
});

test('one large step and 30/60/120 Hz traverse the same route in both directions', () => {
  for (const key of ['KeyW', 'KeyS']) {
    const run = (fps: number) => {
      const p = new CorridorMovement(52);
      p.key(key, true);
      p.key('ShiftLeft', true);
      for (let n = 0; n < 60 * fps; n++) p.step(1 / fps);
      assert.ok(Math.abs(p.z) > 80);
      return p;
    };
    const once = run(1 / 60);
    for (const fps of [30, 60, 120]) {
      const p = run(fps);
      near(p.x, once.x);
      near(p.z, once.z);
    }
  }
});

test('stationary targets stay between crates, inside walls and clear of spawn', () => {
  for (let bay = -100; bay <= 100; bay++) {
    const crate = crateAt(52, bay),
      next = crateAt(52, bay + 1);
    const enemy = targetAt(crate);
    assert.deepEqual(enemy, targetAt(crateAt(52, bay)));
    assert.ok(Math.abs(enemy.x) < HALF - 0.5 && Math.abs(enemy.z) > 0.7);
    assert.ok(enemy.z > crate.z + crate.half && enemy.z < next.z - next.half);
  }
});

test('cross 100 bays in each direction without a dead end or drift', () => {
  const p = new CorridorMovement(97);
  function walk(code: string, distance: number) {
    p.key(code, true);
    p.step(distance / WALK_SPEED);
    assert.equal(p.blocked, false);
    p.release();
  }
  for (const sign of [1, -1]) {
    for (let step = 0; step < 100; step++) {
      const bay = sign > 0 ? step : 99 - step;
      const box = crateAt(p.seed, bay);
      const delta = (box.x < 0 ? 1.5 : -1.5) - p.x;
      walk(delta < 0 ? 'KeyA' : 'KeyD', Math.abs(delta));
      walk(sign > 0 ? 'KeyW' : 'KeyS', BAY);
    }
  }
  near(p.z, 0);
});

test('positive and negative bays have clear ends, a passable side and stable layout', () => {
  for (let i = -500; i <= 500; i++) {
    const b = crateAt(29, i);
    assert.deepEqual(b, crateAt(29, i));
    assert.ok(Math.abs(b.x) + b.half <= HALF);
    assert.ok(HALF + Math.abs(b.x) - b.half > RADIUS * 2);
    assert.ok(b.z - b.half - RADIUS > i * BAY);
    assert.ok(b.z + b.half + RADIUS < (i + 1) * BAY);
  }
  assert.notDeepEqual(crateAt(29, 1), crateAt(42, 1));
});
