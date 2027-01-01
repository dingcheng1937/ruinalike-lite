import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { sectorRoom } from '../apps/spectrum-breach/sector04/encounters.ts';

const path = '../apps/spectrum-breach/sector04/duel3d/night/night-shift.glb';
const bytes = readFileSync(new URL(path, import.meta.url));
const glb = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
const ids = new Map<string, number>(glb.nodes.map((n: { name: string }, i: number) => [n.name, i]));
function node(name: string) {
  const i = ids.get(name);
  assert.ok(i !== undefined, '模型缺少 ' + name);
  return glb.nodes[i];
}
function bounds(name: string) {
  const p = glb.meshes[node(name).mesh].primitives[0];
  return glb.accessors[p.attributes.POSITION];
}

test('S10 · Blender 交付可编辑源文件、独立图集和带顶点色的 GLB', () => {
  for (const file of ['night-shift.blend', 'export.py']) {
    assert.ok(existsSync(new URL('../tools/experiments/sector04-blender/' + file, import.meta.url)));
  }
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  assert.equal(glb.images.length, 1);
  assert.ok(glb.bufferViews[glb.images[0].bufferView].byteLength > 0);
  assert.equal(glb.buffers.length, 1);
  assert.equal(glb.buffers[0].uri, undefined);
  for (const mesh of glb.meshes) for (const p of mesh.primitives) {
    const mat = glb.materials[p.material];
    assert.equal(glb.textures[mat.pbrMetallicRoughness.baseColorTexture.index].source, 0, mesh.name);
    for (const channel of ['POSITION', 'NORMAL', 'TEXCOORD_0', 'COLOR_0']) {
      assert.ok(glb.accessors[p.attributes[channel]]?.count, mesh.name + ' ' + channel);
    }
  }
});

test('S10 · 部位沿父节点取样，斧柄、手腕和枪刀活动件不能合并', () => {
  assert.equal(ids.size, glb.nodes.length);
  for (const chain of [
    'Breaker Pelvis Thorax Mask', 'Thorax Bicep_R Gauntlet_R Fist_R Fireaxe',
    'Thorax Bicep_L Gauntlet_L Fist_L', 'Pelvis Trouser_L Greave_L Lug_L',
    'Pelvis Trouser_R Greave_R Lug_R', 'Operator SLS Slide', 'SLS Magazine',
    'Operator Tanto Blade', 'Operator CombatBoot', 'Operator CuffL', 'Operator CuffR',
    'Freight Treadplate',
  ]) {
    const names = chain.split(' ');
    for (const [index, name] of names.entries()) {
      const part = node(name);
      if (index) assert.ok(node(names[index - 1]).children.includes(ids.get(name)), chain);
      if (index === names.length - 1) assert.ok(glb.meshes[part.mesh], name);
    }
  }
});

test('S10 · 地面和两只补给箱与原货梯碰撞范围重合，保留外侧铆钉厚度', () => {
  function near(actual: number, target: number, margin = .001) {
    assert.ok(Math.abs(actual - target) < margin, actual + ' / ' + target);
  }
  const floor = bounds('Treadplate');
  near(floor.max[0], sectorRoom.halfWidth, .02);
  near(floor.min[2], -sectorRoom.forwardWall);
  near(floor.max[2], -sectorRoom.backwardLimit);
  for (const b of sectorRoom.covers) {
    const name = 'Container_' + b.bay;
    const [x, y, z] = node(name).translation;
    near(x, b.x);
    near(y, 0);
    near(z, -b.z);
    const box = bounds(name);
    near(box.min[1], 0);
    near(box.max[1], b.height);
    for (const axis of [0, 2]) {
      near(box.max[axis], b.half, .03);
      near(box.min[axis], -b.half, .03);
    }
  }
});
