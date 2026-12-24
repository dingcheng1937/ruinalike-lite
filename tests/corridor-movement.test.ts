import assert from 'node:assert/strict';
import test from 'node:test';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import { ENEMY_SPECS, PART_DRILL_THROWER } from '../packages/modules/depth-combat/engine/fps-arena-types.ts';
import { CORRIDOR_ROOMS, type CorridorRoomConfig } from '../packages/combat-core/corridor-rooms.ts';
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
  raisedCorridorYaw,
  rotateDirection,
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

test('wide look follows the pointer throughout the frame, holds still and returns to centre', () => {
  const p = new CorridorMovement(4);
  let previous = 0;
  for (const x of [.55, .6, .7, .8, .9, .94, .99]) {
    p.lookAtPointer(x, .5, true);
    const angle = p.yaw;
    assert.ok(angle > previous && angle <= 90);
    previous = angle;
    for (let i = 0; i < 60; i++) p.lookAtPointer(x, .5, true);
    near(p.yaw, angle);
    p.lookAtPointer(1 - x, .5, true);
    near(p.yaw, -angle);
  }
  near(previous, 90);
  p.lookAtPointer(.5, 0, true);
  near(p.yaw, 0);
  near(p.pitch, 28);
  p.lookAtPointer(1, .5);
  near(p.yaw, 42);
});

test('relative look integrates motion once, discards overshoot and ignores cover lift', () => {
  const p = new CorridorMovement(4);
  p.turnControlsWithView = true;
  p.lookRelative(375, -50, .12);
  near(p.yaw, 45);
  near(p.pitch, -1);
  assert.equal(p.controlTurn, 0);
  p.pitch += 19;
  p.lookRelative(0, 0, .12);
  near(p.yaw, 45);
  near(p.pitch, -1);
  p.lookRelative(1000, -1000, .12);
  near(p.yaw, 90);
  near(p.pitch, 28);
  assert.equal(p.controlTurn, 1);
  p.lookRelative(-10, 10, .078);
  near(p.yaw, 89.22);
  near(p.pitch, 27.22);
  p.lookRelative(-2000, 1000, .12);
  near(p.yaw, -90);
  near(p.pitch, -42);
  assert.equal(p.controlTurn, -1);
});

test('wide aiming holds its starting ray and follows only further outward pushes', () => {
  const origin = { x: .9, yaw: 60 };
  near(raisedCorridorYaw(.9, origin), 60);
  near(raisedCorridorYaw(.5, origin), 60);
  const partial = raisedCorridorYaw(.94, origin);
  assert.ok(partial > 60 && partial < 90);
  near(raisedCorridorYaw(.99, origin), 90);
  near(raisedCorridorYaw(.01, origin), -90);
  near(raisedCorridorYaw(.99, { x: .99, yaw: 90 }), 90);
});

test('walking and dodging stay corridor-relative through a full side-to-side turn', () => {
  for (const [key, dx, dz] of [
    ['KeyW', 0, 1], ['KeyS', 0, -1], ['KeyA', -1, 0], ['KeyD', 1, 0],
  ] as const) {
    const p = new CorridorMovement(4);
    p.key(key, true);
    for (const x of [0, 1]) {
      p.lookAtPointer(x, .5, true);
      p.step(.1);
    }
    near(p.x, dx * WALK_SPEED * .2);
    near(p.z, dz * WALK_SPEED * .2);
    p.key('ShiftLeft', true);
    p.step(DODGE.duration / 2);
    p.lookAtPointer(0, .5, true);
    p.step(DODGE.duration / 2);
    near(p.x, dx * (WALK_SPEED * .2 + DODGE.distance));
    near(p.z, dz * (WALK_SPEED * .2 + DODGE.distance));
  }
});

test('optional camera-relative keys turn only beyond 45 degrees and HUD keys invert that turn', () => {
  const p = new CorridorMovement(4);
  p.turnControlsWithView = true;
  for (const [yaw, expected] of [
    [-90, 'AWDS'], [-45.01, 'AWDS'], [-45, 'WDSA'], [0, 'WDSA'],
    [45, 'WDSA'], [45.01, 'DSAW'], [90, 'DSAW'],
  ] as const) {
    p.yaw = yaw;
    for (const [i, key] of ['KeyW', 'KeyD', 'KeyS', 'KeyA'].entries()) {
      p.key(key, true);
      assert.equal(p.direction, 'Key' + expected[i]);
      assert.equal(rotateDirection(p.direction!, -p.controlTurn), key);
      p.key(key, false);
    }
  }
});

test('held walking turns immediately, but a launched dodge stays on its original axis', () => {
  const p = new CorridorMovement(4);
  p.turnControlsWithView = true;
  p.key('KeyW', true);
  p.step(.1);
  p.yaw = 60;
  p.step(.1);
  near(p.x, WALK_SPEED * .1);
  near(p.z, WALK_SPEED * .1);
  p.key('KeyA', true);
  assert.equal(p.direction, 'KeyW');
  p.key('KeyA', false);
  p.key('ShiftLeft', true);
  assert.equal(p.dodging, 'KeyD');
  p.yaw = -60;
  p.step(DODGE.duration);
  near(p.x, WALK_SPEED * .1 + DODGE.distance);
  near(p.z, WALK_SPEED * .1);
  p.step(.1);
  near(p.x, DODGE.distance);
  p.release();
  assert.equal(p.direction, undefined);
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

test('walking and dodging stop against the rear wall, then allow immediate escape', () => {
  const room = CORRIDOR_ROOMS.sealed_room;
  for (const dash of [true, false]) {
    const p = new CorridorMovement(42, room);
    p.z = room.backwardLimit + 0.3;
    p.key('KeyS', true);
    if (dash) p.key('ShiftLeft', true);
    p.step(0.16);
    near(p.z, room.backwardLimit);
    assert.ok(p.blocked && p.rearBlocked && !p.exitSide);
    assert.equal(p.dodging, null);
    p.key('KeyW', true);
    p.step(0.1);
    near(p.z, room.backwardLimit + WALK_SPEED * 0.1);
    assert.equal(p.rearBlocked, false);
  }
});

test('narrow and wide rooms have distinct walls and fixed cover', () => {
  for (const room of [CORRIDOR_ROOMS.narrow_corridor, CORRIDOR_ROOMS.wide_hall]) {
    const p = new CorridorMovement(12, room);
    for (const code of ['KeyA', 'KeyD']) {
      p.key(code, true);
      p.step(10);
      near(p.x, (code === 'KeyD' ? 1 : -1) * (room.halfWidth - RADIUS));
    }
    p.x = 0;
    p.key('KeyW', true);
    p.step(10);
    near(p.z, 10 * WALK_SPEED);
    assert.ok(p.z > room.forwardWall);
    assert.equal(p.boxAt(0), room.covers[0]);
  }
});

test('fixed boxes stop a slide even when the nearest face comes last', () => {
  const room = { ...CORRIDOR_ROOMS.wide_hall, covers: [
    { bay: 9, x: 0, z: 4, half: .5, height: 1 },
    { bay: 7, x: 1.1, z: 1.5, half: .5, height: 1 },
    { bay: 8, x: 0, z: 2, half: .5, height: 1 },
  ] };
  const p = new CorridorMovement(1, room);
  p.key('KeyW', true);
  p.step(5);
  near(p.z, 2 - .5 - RADIUS);
  near(p.x, 1.1 - .5 - RADIUS);
});

test('200 seeds × 100 inputs stay between walls, solid boxes and a moving front line', () => {
  class Walker extends CorridorMovement {
    setFront(z: number) { this.forwardLimit = z; }
  }
  const rooms = Object.values(CORRIDOR_ROOMS);
  const keys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
  for (let seed = 0; seed < 200; seed++) {
    let state = seed;
    const rand = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    const room = rooms[seed % rooms.length];
    const p = new Walker(seed, room);
    for (let i = 0; i < 100; i++) {
      const front = p.z + rand() * 6;
      p.setFront(front);
      const key = keys[Math.floor(rand() * keys.length)];
      p.key(key, true);
      if (rand() < .35) p.key('ShiftLeft', true);
      p.step(rand() * 1.6);
      p.key(key, false);
      p.key('ShiftLeft', false);
      const trace = 'seed=' + seed + ', step=' + i;
      assert.ok((room.canEvacuate || p.z >= room.backwardLimit) && p.z <= front + 1e-8, trace);
      assert.ok(Math.abs(p.x) <= room.halfWidth - RADIUS + 1e-8, trace);
      for (const b of room.covers) {
        assert.ok(Math.max(Math.abs(p.x - b.x), Math.abs(p.z - b.z)) >= b.half + RADIUS - 1e-8, trace);
      }
    }
  }
});

function encounter(room: CorridorRoomConfig = CORRIDOR_ROOMS.narrow_corridor) {
  const run = new FpsRunController(42);
  run.nextWave = {
    key: 'drill', label: '撤离测试', desc: '',
    enemies: [6, 8].map(distance => ({ spec: PART_DRILL_THROWER, distance })),
  };
  const combat = run.startCombat('practice', room);
  for (const e of combat.enemies) e.restMs = 60000;
  return combat;
}

test('side-facing movement preserves front blocking and charges pursuit only on actual retreat', () => {
  const c = encounter(CORRIDOR_ROOMS.wide_hall);
  const p = c.corridor!;
  p.turnControlsWithView = true;
  p.yaw = 90;
  p.key('KeyA', true);
  c.step(2.2);
  near(p.z, 6 - 1.55);
  assert.ok(p.frontBlocked);
  p.key('KeyW', true);
  c.step(.1);
  near(p.alertMs, 0);
  near(p.x, WALK_SPEED * .1);
  p.key('KeyD', true);
  c.step(.2);
  near(p.alertMs, 200);
  near(p.z, 6 - 1.55 - WALK_SPEED * .2);
});

test('only the sealed rear stops movement, even when legacy retreat is set', () => {
  for (const room of Object.values(CORRIDOR_ROOMS)) {
    const c = encounter(room);
    const p = c.corridor!;
    c.withdrawing = true;
    assert.equal(p.key('KeyG', true), false);
    c.step(5);
    assert.equal(c.outcome, null);
    p.x = 1.2;
    p.z = room.backwardLimit + 1.125;
    p.key('KeyS', true);
    c.step(1);
    assert.equal(p.rearBlocked, !room.canEvacuate);
    near(p.exitProgressMs, room.canEvacuate ? 500 : 0);
    p.release();
    c.step(4.5);
    assert.equal(c.outcome, room.canEvacuate ? 'evacuated' : null);
  }
});

test('retreat decays at half speed, survives release and resumes across the full width', () => {
  const c = encounter();
  const p = c.corridor!;
  p.z = -4;
  c.step(3);
  p.release();
  c.paused = true;
  c.step(10);
  near(p.exitProgressMs, 3000);
  c.paused = false;
  p.z = -2;
  c.step(2);
  near(p.exitProgressMs, 2000);
  p.z = -3.01;
  p.x = -1.5;
  c.step(2.99);
  assert.equal(c.outcome, null);
  c.step(.01);
  assert.equal(c.outcome, 'evacuated');
});

test('crossing back after the deadline in a long frame still grants retreat', () => {
  const c = encounter();
  const p = c.corridor!;
  p.z = -3.225;
  c.step(4.95);
  p.key('KeyW', true);
  c.step(.4);
  assert.equal(c.outcome, 'evacuated');
});

test('a nonfatal hit keeps progress, death takes priority on the final frame', () => {
  for (const hp of [100, 1]) {
    const c = encounter();
    c.hp = hp;
    c.corridor!.z = -4;
    c.step(4.99);
    c.incomingAxes.push({ id: 'last', enemyUid: 'E1', startDist: 3, progress: .99,
      durationMs: 100, damage: 10, xOffset: 0, defended: null });
    c.step(.02);
    assert.ok(c.hp < hp);
    assert.equal(c.outcome, hp === 1 ? 'defeated' : 'evacuated');
  }
});

test('backing up charges alert, crossing triggers immediate pursuit, return retains it for 2 s', () => {
  const c = encounter(CORRIDOR_ROOMS.wide_hall);
  const p = c.corridor!;
  p.key('KeyS', true);
  c.step(.8);
  near(p.alertMs, 800);
  p.release();
  c.step(.4);
  near(p.alertMs, 600);
  p.key('KeyS', true);
  c.step(1.4);
  assert.ok(p.pursuing && !p.exitSide);
  p.release();
  c.step(2);
  assert.equal(p.alertMs, 0);
  p.z = -5.9;
  p.key('KeyS', true);
  c.step(.1);
  assert.ok(p.pursuing && p.exitSide === 'rear');
  p.release();
  p.z = -5.9;
  c.step(1.99);
  assert.ok(p.pursuing);
  c.step(.01);
  assert.equal(p.pursuing, false);
});

function chase(seed: number) {
  const run = new FpsRunController(seed);
  run.nextWave = { key: 'drill', label: '追扑', desc: '',
    enemies: [4, 5].map(distance => ({ spec: ENEMY_SPECS.infected, distance })) };
  return run.startCombat('practice', CORRIDOR_ROOMS.narrow_corridor);
}

test('pursuing melee can catch a continuously retreating player, without changing elite rage', () => {
  const c = chase(4); // Two consecutive pursuit slashes.
  const hp = c.hp;
  const attackers = new Set<string>();
  c.corridor!.key('KeyS', true);
  for (let i = 0; i < 400; i++) {
    c.step(1 / 60);
    const active = c.enemies.filter(e => e.tacticalAttack?.pursuit && e.chargeMs);
    assert.ok(active.length <= 1);
    for (const e of active) attackers.add(e.uid);
  }
  assert.equal(c.outcome, 'evacuated');
  assert.ok(c.hp < hp);
  assert.equal(attackers.size, 2);
  assert.ok(c.enemies.every(e => !e.enraged));
});

test('pursuit grab catches a sprint, freezes retreat through damage and resumes after escape', () => {
  const c = chase(42);
  const p = c.corridor!;
  p.key('KeyS', true);
  const e = c.enemies[0];
  for (let i = 0; i < 300 && !e.chargeMs; i++) c.step(1 / 60);
  assert.ok(e.tacticalAttack?.pursuit && e.tacticalAttack.isGrab);
  assert.equal(e.tacticalAttack.windupMs, 680);
  for (let i = 0; i < 50 && !c.grabbedByUid; i++) c.step(1 / 60);
  assert.equal(c.grabbedByUid, e.uid);
  const retained = p.exitProgressMs;
  assert.ok(retained > 0 && retained < 5000);
  c.step(3);
  assert.ok(c.hp < 100);
  assert.equal(c.outcome, null);
  assert.equal(p.exitProgressMs, retained);
  for (let i = 0; i < 5; i++) c.struggle();
  assert.equal(c.grabbedByUid, null);
  c.step(.34);
  near(p.exitProgressMs, retained + 340);
  c.step((5000 - p.exitProgressMs) / 1000);
  assert.equal(c.outcome, 'evacuated');
});

function incomingMelee(grab = false, crouched = false) {
  const c = chase(42);
  const [e, other] = c.enemies;
  other.restMs = 60000;
  e.distance = e.visualDistance = 1.45;
  e.lanePosition = 0;
  e.restMs = 0;
  e.attackIndex = grab ? 3 : 0;
  if (crouched) c.toggleCrouch();
  for (let i = 0; i < 160 && !e.chargeMs; i++) c.step(.01);
  assert.ok(e.tacticalAttack && !!e.tacticalAttack.isGrab === grab);
  return { c, e };
}

test('both early and reactive ducks leave a reachable grabber stationary and unkickable', () => {
  for (const early of [true, false]) {
    const { c, e } = incomingMelee(true, early);
    if (!early) c.toggleCrouch();
    for (let i = 0; i < 80 && e.chargeMs; i++) c.step(.01);
    assert.equal(e.grabMissMs, 1000);
    assert.equal(c.grabbedByUid, null);
    assert.equal(e.downMs + e.stunMs, 0);
    assert.equal(c.getExecutionTarget(), null);
    assert.equal(c.triggerExecute(), null);
    const pos = [e.distance, e.lanePosition];
    const hp = e.hp;
    c.triggerQuickKnife();
    assert.ok(e.hp < hp);
    for (let i = 0; i < 99; i++) c.step(.01);
    assert.deepEqual([e.distance, e.lanePosition], pos);
    assert.equal(e.chargeMs, 0);
    assert.equal(e.grabMissMs, 10);
    c.step(.01);
    assert.equal(e.grabMissMs, 0);
  }
  const { c, e } = incomingMelee(true, true);
  e.distance = 4;
  c.step(.7);
  assert.ok(!e.grabMissMs && e.recoveryMs);
});

test('a kick on another foe cannot sweep a recovering grabber away', () => {
  const { c, e } = incomingMelee(true, true);
  for (let i = 0; i < 80 && e.chargeMs; i++) c.step(.01);
  const target = c.enemies[1];
  target.distance = target.visualDistance = .8;
  target.lanePosition = 0;
  target.downMs = 1500;
  assert.ok(c.corridor!.inKickArc(e) && e.grabMissMs);
  assert.equal(c.getExecutionTarget(), target);
  const start = e.distance;
  c.triggerExecute();
  c.step(.3);
  assert.equal(c.stats.executions, 1);
  assert.equal(e.distance, start);
  assert.equal(e.stunMs, 0);
});

test('normal defense locks on impact, rejects buffered presses and requires a fresh press', () => {
  for (const knife of [0, 1, 40]) {
    const { c, e } = incomingMelee();
    c.knife = knife;
    c.triggerGuard();
    for (let i = 0; i < 80 && e.chargeMs; i++) c.step(.01);
    assert.equal(c.stats.blocks, 1);
    assert.equal(c.guardBrokenMs, 800);
    assert.ok(!c.tactical!.guardHeld && c.guardNeedsRelease);
    c.releaseGuard();
    c.step(.79);
    assert.equal(c.triggerGuard(), null);
    c.step(.02);
    assert.equal(c.guardBrokenMs, 0);
    assert.equal(c.triggerGuard(), null);
    const hp = c.hp;
    c.incomingAxes.push({ id: 'follow', enemyUid: e.uid, startDist: 3, progress: .99,
      durationMs: 100, damage: 10, xOffset: 0, defended: null });
    c.step(.02);
    assert.ok(c.hp < hp && c.stats.blocks === 1);
    c.releaseGuard();
    assert.ok(c.triggerGuard() && c.tactical!.guardHeld);
  }
});

test('axe blocks stagger but perfect melee and axe parries keep guard', () => {
  for (const perfect of [false, true]) {
    const c = encounter();
    c.incomingAxes.push({ id: 'axe', enemyUid: 'E1', startDist: 3, progress: perfect ? .9 : 0,
      durationMs: 600, damage: 10, xOffset: 0, defended: null });
    c.triggerGuard();
    c.step(.61);
    assert.equal(c.stats.parries, Number(perfect));
    assert.equal(c.guardBrokenMs, perfect ? 0 : 800);
    assert.equal(c.tactical!.guardHeld, perfect);
  }
  const { c, e } = incomingMelee();
  for (let i = 0; i < 60 && !c.isEnemyInYellowWindow(e); i++) c.step(.01);
  c.triggerGuard();
  for (let i = 0; i < 60 && e.chargeMs; i++) c.step(.01);
  assert.equal(c.stats.parries, 1);
  assert.equal(c.guardBrokenMs, 0);
  assert.ok(c.tactical!.guardHeld);
});

test('clearing unlocks both sides including the sealed rear, leaving needs 3 continuous seconds', () => {
  for (const room of Object.values(CORRIDOR_ROOMS)) {
    for (const front of [false, true]) {
      const c = encounter(room);
      const p = c.corridor!;
      const line = front ? room.forwardWall : room.backwardLimit;
      const outside = line + (front ? 1 : -1);
      p.z = front || room.canEvacuate ? outside : line;
      c.step(.25);
      assert.equal(c.outcome, null);
      c.enemies.forEach(e => e.hp = 0);
      c.step(.01);
      assert.ok(p.cleared && !p.rearSealed && !p.pursuing);
      assert.equal(p.exitProgressMs, 0);
      assert.equal(p.leaveMs, 0);
      p.z = outside;
      c.step(2.99);
      assert.equal(c.outcome, null);
      p.z = 0;
      c.step(.05);
      assert.equal(p.leaveMs, 0);
      p.z = outside;
      c.step(2.99);
      assert.equal(c.outcome, null);
      c.step(.01);
      assert.equal(c.outcome, 'victory');
    }
  }
});

test('the last kill on the retreat deadline starts a fresh departure clock', () => {
  const c = encounter();
  const p = c.corridor!;
  p.z = -4;
  c.step(4.99);
  c.enemies.forEach(e => e.hp = 0);
  c.step(.02);
  assert.equal(c.outcome, null);
  near(p.leaveMs, 0);
  c.step(3);
  assert.equal(c.outcome, 'victory');
});

test('exit report preserves only survivors and copies part damage and health', () => {
  const c = encounter();
  c.enemies[1].hp = 0;
  const e = c.enemies[0];
  e.hp = 27;
  e.limbHits = { hand: 1, legs: 2 };
  const p = c.corridor!;
  p.key('KeyS', true);
  c.step(1.5);
  assert.ok(p.exitSide === 'rear' && !p.rearBlocked);
  c.step(c.exitMs / 1000);
  const report = c.buildBattleReport();
  assert.equal(report.outcome, 'evacuated');
  e.limbHits.hand = 2;
  assert.deepEqual(report.remainingEnemies, [{
    uid: e.uid, specId: e.spec.id, hp: 27, shieldHp: 0, limbHits: { hand: 1, legs: 2 },
  }]);
});

test('fixed cover damage, front line and enemy bounds follow the active room', () => {
  const c = encounter(CORRIDOR_ROOMS.wide_hall);
  const p = c.corridor!;
  p.key('KeyW', true);
  p.advance(c.tactical!, 3, 2);
  near(p.z, .45);
  assert.ok(p.frontBlocked);
  assert.equal(p.trace(2.8, 0, 2.8, 6)?.bay, 1);
  p.damageBox(1, 100);
  assert.equal(p.trace(2.8, 0, 2.8, 6), undefined);
  p.push(c.enemies[0], 100);
  near(c.enemies[0].distance, 100);
});
