import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import type { Anchor, Atlas, Cel } from '../apps/spectrum-breach/sector04/paper2d/format.ts';

const sector = new URL('../apps/spectrum-breach/sector04/', import.meta.url);
const folder = new URL('paper2d/atlas/', sector);
const asset = (file: string) => readFileSync(new URL(file, folder));
const table: Atlas = JSON.parse(asset('poses.json').toString());
const cels = Object.values(table.clips).flatMap((c) => c.samples);
const mask = inflateSync(asset('zones.bin'));

test('S14 · 预渲染图集记录冻结 3D 源模型摘要，15 段 206 帧均可离线读取', () => {
  // 3D 源模型已随 experiment/3d-combat 冻结归档至 freeze/3d-combat-2027-01-02；
  // 2D 集成线仅校验离线烘焙后的图集完整性与源摘要。
  assert.match(table.sha256, /^[0-9a-f]{64}$/);
  assert.equal(Object.keys(table.clips).length, 15);
  for (let id = 1; id <= 15; id++) {
    const clip = table.clips[id];
    assert.ok(clip, `clip ${id}`);
    assert.match(clip.name, new RegExp(`^${String(id).padStart(2, '0')}_`));
    assert.ok(clip.duration > 0);
    assert.ok(clip.samples.length >= 2);
  }
  assert.equal(cels.length, 206);
  assert.equal(table.ppm, 240);
});

test('S14 · 透明 WebP 与裁切原点对应，双眼翻边和颌裂可独立叠加，图块互不覆盖', () => {
  assert.equal(table.pages.length, 2);
  const tiles: NonNullable<Cel['white']>[] = [];
  for (const page of table.pages) {
    const webp = asset(page.color);
    assert.equal(webp.toString('ascii', 8, 16), 'WEBPVP8X');
    assert.ok(webp[20] & 16, '透明通道');
    assert.deepEqual([webp.readUIntLE(24, 3) + 1, webp.readUIntLE(27, 3) + 1], [page.w, page.h]);
  }
  for (const cel of cels) {
    for (const layer of ['base', 'white', 'tear', 'left', 'right'] as const) {
      const t = cel[layer];
      assert.ok(t, layer);
      const page = table.pages[t.page];
      assert.ok(t.u >= 0 && t.v >= 0 && t.w > 0 && t.h > 0 && t.u + t.w <= page.w && t.v + t.h <= page.h);
      assert.ok(
        tiles.every(
          (r) => r.page !== t.page || r.u + r.w <= t.u || t.u + t.w <= r.u || r.v + r.h <= t.v || t.v + t.h <= r.v,
        ),
      );
      tiles.push(t);
    }
    const white = cel.white!;
    for (const id of ['right', 'left'] as const) {
      const [x, y] = cel.anchors[id]!;
      assert.ok(x >= white.x && x < white.x + white.w && y >= white.y && y < white.y + white.h);
    }
  }
});

function at({ base, anchors }: Cel, id: Anchor) {
  const pt = anchors[id];
  assert.ok(pt, id);
  const x = Math.floor(pt[0] - base.x),
    y = Math.floor(pt[1] - base.y);
  assert.ok(x >= 0 && x < base.w && y >= 0 && y < base.h, id);
  return mask[base.offset + y * base.w + x];
}

test('S14 · 每帧用对应的部位蒙版，分开两眼，爆开后的空隙可透射', () => {
  const labels = {
    body: 1,
    legs: 2,
    knee: 2,
    thigh: 2,
    thighL: 2,
    hip: 2,
    hipL: 2,
    head: 3,
    other: 3,
    hand: 4,
    arm: 4,
    right: 5,
    left: 6,
  };
  assert.equal(mask.byteLength, table.maskBytes);
  let end = 0;
  for (const cel of [...cels].sort((a, b) => a.base.offset - b.base.offset)) {
    const { offset, w, h } = cel.base;
    assert.equal(offset, end);
    end += w * h;
    for (const [key, value] of Object.entries(labels)) assert.equal(at(cel, key as Anchor), value, key);
    assert.ok(cel.anchors.edge && cel.anchors.palm);
  }
  assert.equal(end, mask.byteLength);
  const sample = (clip: number, n = 0) => at(table.clips[clip].samples.at(n)!, 'gap');
  assert.equal(sample(1), 3);
  assert.equal(sample(12), 3);
  assert.equal(sample(12, -1), 0);
  assert.equal(sample(13), 0);
  assert.ok(table.clips[15].samples.every((c) => at(c, 'gap') === 0));
});
