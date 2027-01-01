import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Group, Quaternion, Texture, Vector3, type Mesh, type Object3D } from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { reach } from '../apps/spectrum-breach/sector04/duel3d/kinematics.ts';
import { anatomyEncounter, defaultTrial } from '../apps/spectrum-breach/sector04/anatomy.ts';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';

// Use the exported pivots and boot vertices. The headless loader needs no atlas.
const { rescueStance } = await import(new URL('../apps/spectrum-breach/sector04/duel3d/night/stance.ts', import.meta.url).href);
const bytes = readFileSync(new URL('../apps/spectrum-breach/sector04/duel3d/night/night-shift.glb', import.meta.url));
const loader = new GLTFLoader().register(() => ({ name: 'geometry', loadTexture: () => Promise.resolve(new Texture()) }));
const model = await new Promise<GLTF>((resolve, reject) =>
  loader.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '', resolve, reject));
const point = (node: Object3D) => node.getWorldPosition(new Vector3());

function encounter(weakened: boolean, pressure = false) {
  const { wave, room, loadout, firstWeapon, magazines } = anatomyEncounter({ ...defaultTrial, weakened, pressure });
  const run = new FpsRunController(42);
  run.board.placed = [];
  run.board.tray = [];
  run.board.rebuildOccupancy();
  for (const [id, x, y, count = 1] of loadout) {
    const [item] = run.board.addItemToTray(id, count);
    assert.ok(run.board.placeFromTray(item.uid, x, y, 0));
  }
  run.nextWave = wave;
  const c = run.startCombat('action-drill', room, magazines);
  c.setRpgCombatMode(true);
  c.selectSlot(c.slots.findIndex(slot => slot.key === firstWeapon));
  return c;
}

function opening(weakened: boolean, part: 'hand' | 'legs') {
  const c = encounter(weakened);
  const e = c.enemies[0];
  while (e.chargeMs < 260 && c.elapsedMs < 9000) c.advanceFrame(10);
  assert.ok(e.chargeMs >= 260);
  assert.ok(c.commitUnifiedRangedFire(c.activeWeapon, [{ enemyUid: e.uid, part }],
    { consumeResource: true, focused: true }).fired);
  return c;
}

function sample(c: ReturnType<typeof opening>, yaw: number, slot = 0) {
  const root = model.scene.getObjectByName('Breaker')!.clone();
  root.rotation.y = yaw;
  root.updateMatrixWorld(true);
  const node = (name: string) => root.getObjectByName(name)!;
  const hips = node('Pelvis'), body = node('Thorax');
  hips.position.y = c.enemies[slot].downMs ? .65 : .75;
  const legs = ['R', 'L'].map((s, i) => {
    const side = i ? 1 : -1;
    const thigh = node('Trouser_' + s), shin = node('Greave_' + s), ankle = node('Lug_' + s);
    const target = root.localToWorld(new Vector3(.216 * side, .1035, -.108 * side));
    reach(thigh, shin, ankle, target, new Vector3(.17 * side, 0, 1).applyQuaternion(root.quaternion));
    ankle.quaternion.copy(shin.getWorldQuaternion(new Quaternion()).invert()).multiply(root.quaternion);
    return { thigh, shin, ankle, side, sole: new Group(), target };
  });
  const arm = (s: string) => ({ upper: node('Bicep_' + s), elbow: node('Gauntlet_' + s), glove: node('Fist_' + s) });
  const rig = { root, hips, body, head: node('Mask'), legs, right: arm('R'), left: arm('L'), axe: { a: node('Fireaxe') } };
  const before = { lean: body.rotation.x, hip: hips.position.y };
  rescueStance(rig, () => {}, slot)(c, false);
  return { ...rig, before };
}

test('S10 · 满韧击膝时屈膝而不收肩，双脚保持落点。打手打断不会误播屈膝', () => {
  for (const part of ['legs', 'hand'] as const) {
    const c = opening(false, part);
    for (let i = 0; i < 7; i++) c.advanceFrame(10);
    const { hips, body, legs, before } = sample(c, .71);
    assert.equal(!!c.enemies[0].chargeMs, part === 'legs');
    assert.equal(!!c.enemies[0].downMs, false);
    if (part === 'legs') {
      assert.ok(before.hip - hips.position.y > .045);
      assert.ok(body.rotation.x > before.lean);
    } else assert.equal(hips.position.y, before.hip);
    for (const { ankle, target } of legs) assert.ok(point(ankle).distanceTo(target) < 1e-5);
  }
});

test('S11 · 后排举斧高过肩，离手后手斧隐藏，前排仍持斧，转近战恢复', () => {
  const c = encounter(false, true);
  const back = c.enemies[1];
  const view = () => sample(c, .54, 1);
  while (back.chargeMs < 750 && c.elapsedMs < 9000) c.advanceFrame(10);
  assert.equal(back.tacticalAttack?.windupKind, 'axe');
  const cocked = view();
  assert.ok(cocked.axe.a.visible);
  assert.ok(point(cocked.right.glove).y > point(cocked.right.upper).y + .32);
  assert.ok(cocked.root.worldToLocal(point(cocked.right.glove)).z < 0);
  while (!c.incomingAxes.length && c.elapsedMs < 11000) c.advanceFrame(10);
  assert.equal(c.incomingAxes[0]?.enemyUid, back.uid);
  const released = view();
  assert.ok(released.root.worldToLocal(point(released.right.glove)).z > .42);
  assert.equal(released.axe.a.visible, false);
  assert.equal(sample(c, .54).axe.a.visible, true);
  // Two separate impacts disable subsequent throws, never the one in flight.
  for (let i = 1; i <= 2; i++) {
    c.fireWeapon(c.activeWeapon, [{ enemyUid: back.uid, part: 'hand' }], { consumeResource: false });
    assert.equal(back.limbHits?.hand, i);
    assert.equal(back.spec.ranged, i < 2);
    assert.equal(view().axe.a.visible, i === 2);
    assert.equal(c.incomingAxes[0]?.enemyUid, back.uid);
  }
});

test('S10 · 失衡跪下到起身途中，后靴绕脚尖转，双脚不会陷进货梯', () => {
  const c = opening(true, 'legs');
  assert.equal(c.enemies[0].staggerKind, 'knee');
  const vertex = new Vector3();
  for (let ms = 0; ms < 2800; ms += 20) {
    if (ms < 260 || ms >= 2480) {
      const { legs } = sample(c, -.52);
      for (const { ankle } of legs) {
        const points = (ankle as Mesh).geometry.getAttribute('position');
        ankle.updateWorldMatrix(true, false);
        let lowest = Infinity;
        for (let i = 0; i < points.count; i++)
          lowest = Math.min(lowest, vertex.fromBufferAttribute(points, i).applyMatrix4(ankle.matrixWorld).y);
        assert.ok(Math.abs(lowest) < .007, ankle.name + ' ' + ms + 'ms ' + lowest);
      }
      if (ms === 240) {
        const [front, back] = legs.map(({ shin }) => point(shin).y);
        assert.ok(back < front - .24, [front, back].join(' / '));
      }
    }
    c.advanceFrame(20);
  }
});
