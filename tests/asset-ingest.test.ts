import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildFfmpegFilter,
  getTargetSpec,
  normalizeImageWithFfmpeg,
  parseRefManifest,
  summarizeRefStatus,
} from '../tools/asset-ingest/ingest-ref.ts';
import { readImageDimensions } from '../tools/validator/image-dimensions.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('parseRefManifest validates required fields, duplicate targets and defaults', () => {
  const manifest = parseRefManifest(`
game: rpd-prologue
entries:
  - target: ./img/scene_watchmans_room.jpg
    kind: scene
    source: raw/watchman.jpg
    note: 警卫室全景
  - target: img/puzzles/desk_left.jpg
    kind: puzzle
    status: final
    source: raw/desk_left.jpg
    crop: top
`);

  assert.equal(manifest.game, 'rpd-prologue');
  assert.equal(manifest.entries.length, 2);
  assert.equal(manifest.entries[0].target, 'img/scene_watchmans_room.jpg');
  assert.equal(manifest.entries[0].status, 'ref');
  assert.equal(manifest.entries[1].status, 'final');
  assert.equal(manifest.entries[1].crop, 'top');

  assert.throws(
    () =>
      parseRefManifest(`
game: rpd-prologue
entries:
  - target: img/a.jpg
    kind: scene
    source: a.jpg
  - target: ./img/a.jpg
    kind: closeup
    source: b.jpg
`),
    /重复的 target/,
  );
});

test('buildFfmpegFilter and getTargetSpec enforce 16:9 specs', () => {
  assert.deepEqual(getTargetSpec('scene'), { width: 1280, height: 720, maxBytes: 150 * 1024 });
  assert.deepEqual(getTargetSpec('closeup'), { width: 960, height: 540, maxBytes: 120 * 1024 });
  assert.equal(
    buildFfmpegFilter('scene'),
    'scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720:(iw-1280)/2:(ih-720)/2',
  );
  assert.equal(
    buildFfmpegFilter('closeup', 'top'),
    'scale=960:540:force_original_aspect_ratio=increase,crop=960:540:(iw-960)/2:0',
  );
});

test('normalizeImageWithFfmpeg produces spec-compliant 16:9 JPEG and summarizeRefStatus counts accurately', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruinalike-ingest-'));
  try {
    const sampleSrc = path.join(root, 'games', 'rpd-prologue', 'public', 'img', 'scene_main_hall_1f.jpg');
    const outCloseup = path.join(tmpDir, 'public', 'img', 'closeups', 'sample.jpg');
    const result = normalizeImageWithFfmpeg(sampleSrc, outCloseup, 'closeup', 'center');

    assert.ok(fs.existsSync(outCloseup));
    assert.ok(result.bytes <= 120 * 1024, `expected <= 120KB, got ${result.bytes}`);
    const dims = readImageDimensions(outCloseup);
    assert.deepEqual(dims, { width: 960, height: 540, format: 'jpeg' });

    const manifest = parseRefManifest(`
game: test-game
entries:
  - target: img/closeups/sample.jpg
    kind: closeup
    status: ref
    source: sample.jpg
  - target: img/scene_missing.jpg
    kind: scene
    status: final
    source: missing.jpg
`);
    const summary = summarizeRefStatus(manifest, path.join(tmpDir, 'public'));
    assert.equal(summary.total, 2);
    assert.equal(summary.refCount, 1);
    assert.equal(summary.finalCount, 1);
    assert.equal(summary.missingCount, 1);
    assert.equal(summary.byKind.closeup.ref, 1);
    assert.equal(summary.byKind.scene.missing, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
