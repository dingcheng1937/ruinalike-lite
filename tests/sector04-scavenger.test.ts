import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const folder = new URL('../tools/experiments/sector04-blender/paper-scavenger/', import.meta.url);
const bytes = readFileSync(new URL('paper-scavenger.glb', folder));
const headerEnd = 20 + bytes.readUInt32LE(12);
const glb = JSON.parse(bytes.toString('utf8', 20, headerEnd));
const nodes = new Map<string, number>(glb.nodes.map((n: { name: string }, i: number) => [n.name, i]));
const clips = {
  '01_Idle': 72, '02_Walk': 36, '03_Scavenge': 77, '04_Windup': 24, '05_Chop': 42,
  '06_Flinch': 29, '07_Torn': 24, '08_Ink_R': 24, '09_Ink_L': 24, '10_Ink_Torn': 24,
  '11_Drop': 32, '12_Split': 34, '13_Rise': 43, '14_Sweep': 41, '15_Hollow': 60,
};
type Clip = keyof typeof clips;
type Channel = { target: { node: number; path: 'scale' | 'translation' | 'rotation' }; sampler: number };

function view(index: number) {
  const v = glb.bufferViews[index];
  const start = headerEnd + 8 + (v.byteOffset ?? 0);
  assert.equal(v.buffer, 0);
  return bytes.subarray(start, start + v.byteLength);
}

// Blender stores these floats as separate, tightly packed little-endian arrays.
function values(index: number) {
  const a = glb.accessors[index];
  assert.equal(a.componentType, 5126);
  assert.equal(glb.bufferViews[a.bufferView].byteStride, undefined);
  const data = view(a.bufferView).subarray(a.byteOffset ?? 0);
  return Array.from({ length: data.length / 4 }, (_, i) => data.readFloatLE(i * 4));
}

function node(name: string) {
  const index = nodes.get(name);
  assert.ok(index !== undefined, '缺少节点 ' + name);
  return glb.nodes[index];
}

function scales(name: Clip, bone: string) {
  const clip = glb.animations.find((a: { name: string }) => a.name === name);
  const track = clip.channels.find((c: Channel) =>
    c.target.node === nodes.get(bone) && c.target.path === 'scale',
  );
  assert.ok(track, name + ' 缺少 ' + bone);
  return values(clip.samplers[track.sampler].output);
}

test('S12 · GLB 自带与源文件同目录一致的图集，不携带灯光、相机和外部引用', () => {
  for (const file of [
    'paper-scavenger.blend', 'export.py', 'verify.py', 'README.md', 'inspect.mjs', 'preview/inspector.html',
  ]) {
    assert.ok(existsSync(new URL(file, folder)), file);
  }
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  assert.equal(bytes.toString('ascii', headerEnd + 4, headerEnd + 8), 'BIN\0');
  assert.equal(glb.buffers.length, 1);
  assert.equal(glb.buffers[0].uri, undefined);
  assert.equal(glb.cameras, undefined);
  assert.equal(glb.extensions?.KHR_lights_punctual, undefined);
  assert.equal(glb.images.length, 1);
  const atlas = readFileSync(new URL('rice-paper.png', folder));
  assert.deepEqual([atlas.readUInt32BE(16), atlas.readUInt32BE(20)], [1024, 1024]);
  assert.deepEqual(view(glb.images[0].bufferView), atlas);
  assert.equal(glb.materials.length, 1);
  const mat = glb.materials[0];
  assert.equal(glb.textures[mat.pbrMetallicRoughness.baseColorTexture.index].source, 0);
  assert.equal(mat.doubleSided, true);
  assert.equal(mat.emissiveTexture, undefined);
  assert.deepEqual(mat.emissiveFactor ?? [0, 0, 0], [0, 0, 0]);
});

test('S12 · 25 件网格共用完整蒙皮、顶点色和 50 根骨骼，斧柄与空窗按米制作', () => {
  assert.equal(nodes.size, glb.nodes.length);
  assert.equal(glb.skins.length, 1);
  const joints = glb.skins[0].joints;
  assert.equal(new Set(joints).size, 50);
  assert.equal(glb.accessors[glb.skins[0].inverseBindMatrices].count, joints.length);
  assert.equal(glb.meshes.length, 25);
  let triangles = 0;
  for (const mesh of glb.meshes) {
    assert.equal(node(mesh.name).skin, 0);
    assert.ok(glb.scenes[glb.scene ?? 0].nodes.includes(nodes.get(mesh.name)), mesh.name);
    for (const p of mesh.primitives) {
      assert.equal(p.material, 0);
      assert.equal(p.mode ?? 4, 4);
      triangles += glb.accessors[p.indices].count / 3;
      const count = glb.accessors[p.attributes.POSITION].count;
      for (const attr of ['NORMAL', 'TEXCOORD_0', 'COLOR_0', 'JOINTS_0', 'WEIGHTS_0']) {
        assert.equal(glb.accessors[p.attributes[attr]]?.count, count, mesh.name + ' ' + attr);
      }
      const weights = values(p.attributes.WEIGHTS_0);
      for (let i = 0; i < weights.length; i += 4) {
        const sum = weights[i] + weights[i + 1] + weights[i + 2] + weights[i + 3];
        assert.ok(Math.abs(sum - 1) < 1e-5, mesh.name + ' 蒙皮权重异常');
      }
    }
  }
  assert.equal(triangles, 11164);
  const position = (name: string) => glb.meshes[node(name).mesh].primitives[0].attributes.POSITION;
  const axe = glb.accessors[position('Hatchet • 90 cm')];
  assert.ok(Math.abs(axe.max[2] - axe.min[2] - .90) < .0001);
  const points = values(position('Vent sash • 55 x 25'));
  // Undo the slant of the outer rails. Hinge pins may protrude slightly past the rails.
  for (const [degrees, expected] of [[26, .55], [116, .25]]) {
    const angle = degrees * Math.PI / 180;
    const projection = [];
    for (let i = 0; i < points.length; i += 3) {
      projection.push(points[i] * Math.cos(angle) + points[i + 1] * Math.sin(angle));
    }
    const size = Math.max(...projection) - Math.min(...projection);
    assert.ok(size >= expected - .001 && size < expected + .01, '气窗外框尺寸 ' + size);
  }
  for (const name of ['Fireaxe', 'Screw']) assert.ok(node('Root').children.includes(nodes.get(name)));
  assert.ok(node('Thorax').children.includes(nodes.get('Transom')));
});

test('S12 · 十五段分立动作从零起算，默认姿势与未伤待机首帧一致', () => {
  assert.deepEqual(glb.animations.map((a: { name: string }) => a.name), Object.keys(clips));
  for (const clip of glb.animations) {
    const duration = clips[clip.name as Clip] / 24;
    const keys = new Set<string>();
    for (const { sampler, target } of clip.channels as Channel[]) {
      const { input, output } = clip.samplers[sampler];
      const time = glb.accessors[input];
      assert.equal(time.min[0], 0);
      assert.ok(Math.abs(time.max[0] - duration) < 1e-6, clip.name);
      assert.equal(time.count, glb.accessors[output].count);
      keys.add(target.node + '/' + target.path);
      if (target.path === 'scale' && /^(Ivory|Splinter)\./.test(glb.nodes[target.node].name)) {
        assert.equal(clip.samplers[sampler].interpolation, 'STEP');
        assert.ok(values(output).every(v => v < .001 || v > .99), '眼白与翻起的纸纤维只能完整出现或隐藏');
      }
      if (target.path === 'translation' && target.node === nodes.get('Fireaxe') &&
          ['03_Scavenge', '04_Windup', '05_Chop', '13_Rise', '14_Sweep'].includes(clip.name)) {
        const hasSubframes = values(input).some(t => Math.abs(t * 24 - Math.round(t * 24)) > .01);
        assert.ok(hasSubframes, clip.name + ' 丢失了斧柄的帧间握点');
      }
      if (clip.name === '01_Idle') {
        const rest = glb.nodes[target.node][target.path];
        assert.deepEqual(rest, values(output).slice(0, rest.length), glb.nodes[target.node].name);
      }
    }
    assert.equal(keys.size, 3 * glb.skins[0].joints.length, clip.name);
  }
});

test('S12 · 白眼、受伤、左右点睛和颌裂叠加互相独立，死亡保留黑眼，爆开后才露竹篾', () => {
  const check = (clip: Clip, torn: boolean, hit?: 'R' | 'L', split = false) => {
    const on = (bone: string) => (scales(clip, bone).at(-1) ?? 0) > .99;
    for (const side of ['R', 'L']) {
      assert.equal(on('Ivory.' + side), !hit, clip);
      assert.equal(on('Fracture.' + side), torn, clip);
      assert.equal(on('Splinter.' + side), hit === side, clip);
    }
    assert.deepEqual(scales(clip, 'Ivory.R').map(s => s > .5), scales(clip, 'Ivory.L').map(s => s > .5));
    assert.equal(on('Reeds'), split, clip);
    assert.equal(on('Throat'), !split, clip);
  };
  check('01_Idle', false);
  check('07_Torn', true);
  check('08_Ink_R', false, 'R');
  check('09_Ink_L', false, 'L');
  check('10_Ink_Torn', true, 'R');
  for (const [clip, hit, intact] of [
    ['08_Ink_R', 'R', 'L'], ['09_Ink_L', 'L', 'R'], ['10_Ink_Torn', 'R', 'L'],
  ] as const) {
    const white = scales(clip, 'Ivory.L').map(v => v > .5);
    assert.ok(white[0] && !white.at(-1));
    assert.deepEqual(scales(clip, 'Splinter.' + hit).map(v => v > .5), white.map(v => !v));
    assert.ok(scales(clip, 'Splinter.' + intact).every(v => v < .001));
  }
  assert.ok(scales('10_Ink_Torn', 'Fracture.R').every(s => s > .99));
  check('11_Drop', false, 'R');
  for (const clip of ['12_Split', '13_Rise', '14_Sweep', '15_Hollow'] as const) check(clip, false, 'R', true);
  assert.ok(scales('11_Drop', 'Ivory.L').every(s => s < .001));
  assert.ok(scales('12_Split', 'Reeds')[0] < .001);
  const flake = scales('12_Split', 'Flake.00');
  assert.ok(flake[0] < .001 && Math.max(...flake) > .99 && flake.at(-1)! < .001);
});
