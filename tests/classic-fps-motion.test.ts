import assert from 'node:assert/strict';
import test from 'node:test';
import { fields } from '../demos/classic-fps/courses.ts';
import {
  RADIUS, WALK_SPEED, stepMotion, type Body, type Course,
} from '../demos/classic-fps/motion.ts';

const empty: Course = { boxes: [], targets: [] };
const spawn = (x = 0, z = 0): Body => ({ x, z, vx: 0, vz: 0 });
function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
}

test('the orbit field allows a complete strafe around the target without auto-facing', () => {
  const field = fields[3];
  const p = spawn(0, field.startZ);
  const [target] = field.targets;
  const bearing = () => Math.atan2(target.x - p.x, target.z - p.z);
  let angle = 0;
  for (let i = 0; i < 6 * 120 && angle < 2 * Math.PI; i++) {
    const yaw = bearing();
    stepMotion(p, field, yaw, 1, 0, 1 / 120);
    const turn = yaw - bearing();
    angle += Math.atan2(Math.sin(turn), Math.cos(turn));
    assert.ok(Math.abs(Math.hypot(p.x - target.x, p.z - target.z) - 2) < .1);
  }
  assert.ok(angle >= 2 * Math.PI);
});

test('forward follows continuous yaw including the rear, and right stays perpendicular', () => {
  for (const degrees of [-90, 0, 44, 45, 46, 90, 180, 405]) {
    const yaw = degrees * Math.PI / 180;
    const walk = spawn(), strafe = spawn();
    stepMotion(walk, empty, yaw, 0, 1, 1);
    stepMotion(strafe, empty, yaw, 1, 0, 1);
    near(walk.x, Math.sin(yaw) * WALK_SPEED * .95);
    near(walk.z, Math.cos(yaw) * WALK_SPEED * .95);
    near(strafe.x, walk.z);
    near(strafe.z, -walk.x);
  }
});

test('diagonal input shares one speed limit, including while reversing', () => {
  const p = spawn();
  stepMotion(p, empty, 0, 1, 1, .1);
  near(p.vx, WALK_SPEED / Math.SQRT2);
  near(p.vz, p.vx);
  for (let i = 0; i < 30; i++) {
    stepMotion(p, empty, 0, -1, -1, 1 / 120);
    assert.ok(Math.hypot(p.vx, p.vz) <= WALK_SPEED + 1e-8);
  }
  near(p.vz, -WALK_SPEED / Math.SQRT2);
  near(p.vx, p.vz);
});

test('100 ms to full speed, 80 ms to rest after inputs cancel, then no drift', () => {
  const p = spawn();
  stepMotion(p, empty, 0, 0, 1, .05);
  near(p.vz, WALK_SPEED / 2);
  stepMotion(p, empty, 0, 0, 1, .05);
  near(p.vz, WALK_SPEED);
  stepMotion(p, empty, 0, 0, 0, .04);
  near(p.vz, WALK_SPEED / 2);
  stepMotion(p, empty, 0, 0, 0, .04);
  near(p.z, WALK_SPEED * (.05 + .04));
  assert.equal(p.vz, 0);
  const stopped = { ...p };
  stepMotion(p, empty, 1.5, 0, 0, 2);
  assert.deepEqual(p, stopped);
});

test('a thin wall stops head-on motion without choosing a side and preserves tangential speed', () => {
  const course = { boxes: [{ x: 0, z: 1.005, w: 8, d: .01 }], targets: [] };
  const headOn = spawn(.25), diagonal = spawn();
  stepMotion(headOn, course, 0, 0, 1, 2);
  near(headOn.x, .25);
  near(headOn.z, 1 - RADIUS);
  near(headOn.vz, 0);
  stepMotion(diagonal, course, 0, 1, 1, 1);
  near(diagonal.x, WALK_SPEED * .95 / Math.SQRT2);
  near(diagonal.z, 1 - RADIUS);
  near(diagonal.vx, WALK_SPEED / Math.SQRT2);
  near(diagonal.vz, 0);
});

test('round outside corners allow a closer diagonal approach than a square padding', () => {
  const p = spawn();
  const box = { x: 1.5, z: 1.5, w: 1, d: 1 };
  stepMotion(p, { boxes: [box], targets: [] }, 0, 1, 1, 1);
  near(p.x, 1 - RADIUS / Math.SQRT2);
  near(p.z, p.x);
  near(Math.hypot(p.vx, p.vz), 0);
});

test('two walls constrain both components in a corner, then allow walking out', () => {
  const course = {
    boxes: [{ x: 1.5, z: 0, w: 1, d: 6 }, { x: 0, z: 1.5, w: 6, d: 1 }],
    targets: [],
  };
  const p = spawn();
  stepMotion(p, course, 0, 1, 1, 1);
  near(p.x, 1 - RADIUS);
  near(p.z, 1 - RADIUS);
  near(Math.hypot(p.vx, p.vz), 0);
  stepMotion(p, course, 0, -1, 0, .3);
  assert.ok(p.x < .3);
  near(p.z, 1 - RADIUS);
});

test('targets block only their footprint and can be passed on either side or between them', () => {
  const left = { x: -.6, z: 1, radius: .28 }, right = { ...left, x: .6 };
  const course = { boxes: [], targets: [left, right] };
  const blocked = spawn(left.x);
  stepMotion(blocked, course, 0, 0, 1, 1);
  near(blocked.z, left.z - left.radius - RADIUS);
  near(blocked.x, left.x);
  for (const x of [-1.2, 0, 1.2]) {
    const free = spawn(x);
    stepMotion(free, course, 0, 0, 1, 1);
    near(free.z, WALK_SPEED * .95);
    near(free.x, x);
  }
});

test('a glancing path around a target and along a wall agrees at 30, 60 and 120 Hz', () => {
  const target = { x: -.3, z: 1, radius: .3 };
  const course = { boxes: [{ x: 0, z: 3.5, w: 8, d: 1 }], targets: [target] };
  function run(hz: number) {
    const p = spawn();
    for (let i = 0; i < hz * 2; i++) {
      stepMotion(p, course, 0, i < hz ? 0 : 1, 1, 1 / hz);
      assert.ok(Math.hypot(p.x - target.x, p.z - target.z) >= RADIUS + target.radius - 1e-8);
      assert.ok(p.z <= 3 - RADIUS + 1e-8);
    }
    assert.ok(p.x > 1.5);
    near(p.z, 3 - RADIUS);
    return p;
  }
  const reference = run(120);
  for (const hz of [30, 60]) {
    const p = run(hz);
    near(p.x, reference.x);
    near(p.z, reference.z);
    near(p.vx, reference.vx);
    near(p.vz, reference.vz);
  }
});
