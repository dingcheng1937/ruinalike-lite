import assert from 'node:assert/strict';
import test from 'node:test';
import { blast, cast, direction, melee, type Arena } from '../demos/classic-combat/strikes.ts';

const eye = { x: 0, y: 1.56, z: 0 };
const aim = { x: 0, z: 0, yaw: 0, pitch: 0 };
const forward = direction(0, 0);
const walls = [-1, 1].flatMap(side => [
  { x: side * 10.5, z: 0, w: 1, d: 22 },
  { x: 0, z: side * 10.5, w: 20, d: 1 },
]);
const box = { x: 0, z: 2, w: 2, d: 1 };
const target = (x: number, z: number) => ({ x, z, radius: .3 });
const near = (actual: number, expected: number) => {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
};

test('yaw and pitch cover a full turn, positive pitch points up', () => {
  const arena = { boxes: walls, targets: [target(0, -2), target(2, 0)] };
  assert.equal(cast(arena, eye, forward, 4), null);
  assert.equal(cast(arena, eye, direction(Math.PI, 0), 4)?.index, 0);
  assert.equal(cast(arena, eye, direction(Math.PI / 2, 0), 4)?.index, 1);
  const hit = cast(arena, eye, direction(-Math.PI, -.3), 4)!;
  near(hit.point.z, -1.7);
  near(hit.point.y, eye.y - 1.7 * Math.tan(.3));
  assert.equal(hit.head, false);
  assert.equal(cast(arena, eye, direction(Math.PI, .5), 4), null);
});

test('closest cylinder wins regardless of array order, with tangent and vertical cap hits', () => {
  const arena = { boxes: walls, targets: [target(0, 5), target(0, 2)] };
  const hit = cast(arena, eye, forward, 5)!;
  assert.equal(hit.index, 1);
  near(hit.distance, 1.7);
  assert.equal(hit.head, true);
  near(cast(arena, { ...eye, x: .3 }, forward, 5)!.distance, 2);
  assert.equal(cast(arena, { ...eye, x: .301 }, forward, 5), null);
  const cap = cast(arena, { x: 0, y: 4, z: 2 }, direction(0, -Math.PI / 2), 4)!;
  near(cap.point.y, 1.82);
  assert.equal(cap.head, true);
});

test('precision shots ignore the empty space next to the head but still hit the shoulder below', () => {
  const arena = { boxes: walls, targets: [target(0, 2)] };
  assert.equal(cast(arena, { ...eye, x: .2 }, forward, 4, true), null);
  assert.equal(cast(arena, { ...eye, x: .2, y: 1.35 }, forward, 4, true)?.head, false);
  assert.equal(cast(arena, eye, forward, 4, true)?.head, true);
});

test('the same ray stops at ground, ceiling, 2 m cover or 5 m perimeter', () => {
  const arena = { boxes: [...walls, box], targets: [target(0, 4)] };
  const front = cast(arena, eye, forward, 8)!;
  assert.equal(front.index, -1);
  assert.equal(front.head, false);
  near(front.point.z, 1.5);
  near(cast(arena, { ...eye, y: 2.1 }, forward, 12)!.distance, 10);
  near(cast(arena, eye, direction(.5, Math.PI / 2), 8)!.point.y, 5);
  near(cast(arena, eye, direction(0, -Math.PI / 2), 8)!.point.y, 0);
  const top = cast(arena, { x: 0, y: 3, z: 2 }, direction(0, -Math.PI / 2), 8)!;
  near(top.point.y, 2);
});

test('projectile segments do not anticipate a hit or tunnel through a thin obstacle', () => {
  const pane = { x: 0, z: 1.505, w: 2, d: .01 };
  const arena = { boxes: [...walls, pane], targets: [target(0, 2.5)] };
  assert.equal(cast(arena, eye, forward, 1.4), null);
  const next = { ...eye, z: 1.4 };
  const hit = cast(arena, next, forward, 4)!;
  assert.equal(hit.index, -1);
  near(hit.distance, .1);
  near(cast(arena, next, forward, .1)!.point.z, 1.5);
});

test('melee prefers the crosshair before the nearest glancing target, never a target behind', () => {
  const arena = { boxes: walls, targets: [target(0, -.45), target(.4, .9), target(0, 1.7)] };
  assert.equal(melee(arena, aim, 1.5, .2)?.index, 2);
  assert.equal(melee(arena, aim, 1, .2)?.index, 1);
  assert.equal(melee(arena, aim, 1, .05), null);
  assert.equal(melee(arena, { ...aim, yaw: Math.PI }, 1, .2)?.index, 0);
  assert.equal(melee({ boxes: [], targets: [target(0, 1.35)] }, aim, 1, .3), null);
});

test('glancing hits use the real cylinder surface, respect vertical aim and cannot cut a corner', () => {
  const arena: Arena = { boxes: walls, targets: [target(-.4, 1.5), target(.4, 1)] };
  const hit = melee(arena, aim, 2, .2)!;
  assert.equal(hit.index, 1);
  near(Math.hypot(hit.point.x - .4, hit.point.z - 1), .3);
  assert.equal(melee(arena, { ...aim, pitch: 1 }, 2, .2), null);
  const edge = { x: .55, z: .5, w: 1, d: .2 };
  const occluded = { boxes: [...walls, edge], targets: [target(.4, 1)] };
  assert.equal(melee(occluded, aim, 2, .2), null);
  const blocked = { boxes: [...walls, box], targets: [target(0, 3)] };
  assert.equal(melee(blocked, aim, 4, .2)?.index, -1);
});

test('blast falloff measures 3D distance to each centre and ignores other targets', () => {
  const arena = { boxes: walls, targets: [target(0, 0), target(0, 1), target(0, 2), target(0, 4)] };
  const centre = { x: 0, y: .91, z: 0 };
  assert.deepEqual(blast(arena, centre, 4), [1, .75, .5, 0]);
  near(blast(arena, { ...centre, y: 0 }, 4)[1], 1 - Math.hypot(.91, 1) / 4);
  assert.deepEqual(blast(arena, centre, 0), [0, 0, 0, 0]);
});

test('surface explosions affect the exposed side only, including a projectile impact on a box', () => {
  const arena = { boxes: [...walls, box], targets: [target(0, 0), target(0, 3)] };
  const contact = cast({ ...arena, targets: [] }, eye, forward, 4)!.point;
  const factors = blast(arena, contact, 5);
  near(factors[0], 1 - Math.hypot(1.5, eye.y - .91) / 5);
  assert.equal(factors[1], 0);
  const reverse = blast(arena, { x: 0, y: .91, z: 2.5 }, 5);
  assert.equal(reverse[0], 0);
  near(reverse[1], .9);
  assert.equal(blast(arena, { x: 0, y: .91, z: 1 }, 5)[1], 0);
});
