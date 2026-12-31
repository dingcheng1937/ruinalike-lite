import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, Group, Quaternion, Vector3 } from 'three';
import { fitGrip, orientEdge, reach } from '../apps/spectrum-breach/sector04/duel3d/kinematics.ts';

function chain() {
  const parent = new Group();
  parent.position.set(-0.37, 0.83, -2.1);
  parent.rotation.set(0.17, 0.81, -0.07);
  const shoulder = new Bone(),
    elbow = new Bone(),
    hand = new Bone();
  parent.add(shoulder);
  shoulder.position.set(-0.29, 0.49, 0);
  shoulder.add(elbow);
  elbow.position.y = -0.31;
  elbow.add(hand);
  hand.position.y = -0.345;
  return { shoulder, elbow, hand };
}

const world = (bone: Bone) => bone.getWorldPosition(new Vector3());
const close = (n: number, expected: number) => assert.ok(Math.abs(n - expected) < 1e-6, n + ' != ' + expected);

test('S08 · 转身后手腕可达，肘部沿指定方向弯曲，不改变骨长', () => {
  const { shoulder, elbow, hand } = chain();
  const base = world(shoulder);
  const goal = base.clone().add(new Vector3(0.07, 0, 0.37));
  for (const sign of [-1, 1]) {
    reach(shoulder, elbow, hand, goal, new Vector3(0, sign, 0));
    close(world(hand).distanceTo(goal), 0);
    close(world(elbow).distanceTo(base), 0.31);
    close(world(elbow).distanceTo(world(hand)), 0.345);
    assert.ok((world(elbow).y - base.y) * sign > 0);
  }
});

test('S08 · 贴肩、共线、超出臂长和肘部反向时均不拉长骨骼', () => {
  const { shoulder, elbow, hand } = chain();
  const base = world(shoulder);
  for (const direction of [new Vector3(), new Vector3(0, 0, 1), new Vector3(0, 2, 0), new Vector3(0, -2, 0)]) {
    reach(shoulder, elbow, hand, base.clone().add(direction), direction);
    close(world(elbow).distanceTo(base), 0.31);
    close(world(elbow).distanceTo(world(hand)), 0.345);
    assert.ok(world(hand).distanceTo(base) <= 0.655);
  }
});

test('S08 · 钢管在不同高度和左右位置接住斧刃，握柄与手腕相连', () => {
  const { shoulder, elbow, hand } = chain();
  const base = world(shoulder);
  const edge = new Vector3(0, 0.525, 0.231);
  for (const x of [-0.45, 0, 0.45])
    for (const y of [-0.28, 0.13, 0.44]) {
      const delta = new Vector3(x, y, 0.65);
      const target = delta.clone().add(base);
      const q = orientEdge(new Quaternion(), new Vector3(0.38, 0.48, 0.8), new Vector3(0, -1, 0));
      fitGrip(q, delta, edge, 0.652);
      const blade = edge.clone().applyQuaternion(q);
      const grip = target.clone().sub(blade);
      assert.ok(grip.distanceTo(base) <= 0.652001);
      reach(shoulder, elbow, hand, grip, new Vector3(-1, -0.8, 0));
      close(world(hand).add(blade).distanceTo(target), 0);
      close(q.length(), 1);
    }
});
