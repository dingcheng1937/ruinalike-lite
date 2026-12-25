// Run from the repository root with the four guided SAM2 PNGs beside this script.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
const out = 'packages/modules/depth-combat/components/hud/combat-art/spectrum/melee';
mkdirSync(out, { recursive: true });
function ffmpeg(args, input) {
  return execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args], {
    input,
    maxBuffer: 16 << 20,
  });
}
// All coordinates are relative to the knuckles in the game's 720p view.
// Source image, dimensions, handle pivot, and source-to-view scale.
for (const [name, w, h, cx, cy, s] of [
  ['axe', 608, 1152, 319, 915, 0.306],
  ['pipe', 384, 1216, 191, 960, 0.334],
  ['knife', 448, 1152, 226, 902, 0.274],
  ['grip', 640, 1344, 339, 387, 0.365],
]) {
  const hand = name === 'grip';
  const raw = ffmpeg([
    '-i',
    join(import.meta.dirname, 'batch', name + '-cut.png'),
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    '-',
  ]);
  if (raw.length !== w * h * 4) throw Error(name + ' dimensions');
  // Close interior pinholes in the solid shaft, blade and leather. Remove fringe from the white studio background.
  for (let y = 0; y < h; y++) {
    let left = w,
      right = -1;
    for (let x = 0; x < w; x++) {
      const i = 4 * (y * w + x);
      if (raw[i + 3] < 128 || (hand && y < 230) || Math.min(raw[i], raw[i + 1], raw[i + 2]) > 249)
        continue;
      left = Math.min(left, x);
      right = x;
    }
    for (let x = 0; x < w; x++) {
      const i = 4 * (y * w + x);
      const solid =
        x >= left && x <= right && (raw[i + 3] || Math.min(raw[i], raw[i + 1], raw[i + 2]) < 241);
      raw[i + 3] = solid ? 255 : 0;
      if (!solid) continue;
      const edge = Math.min(x - left, right - x);
      const luma = (raw[i] + 2 * raw[i + 1] + raw[i + 2]) / 4;
      for (let k = 0; k < 3; k++) {
        const tone = 0.8 * raw[i + k] + 0.2 * luma;
        const shadow = hand ? 1 : 1 - 0.68 * Math.min(1, Math.max(0, ((y - cy) * s + 43) / 24));
        raw[i + k] = Math.min(
          255,
          shadow * (edge < 2 && tone > 175 ? 0.7 : 1) * (hand ? tone * 1.13 + 4 : tone * 0.93 + 3),
        );
      }
    }
  }
  const size = 2,
    W = 320 * size,
    H = 880 * size,
    ax = 160,
    ay = 348;
  const back = Buffer.alloc(W * H * 4),
    front = Buffer.alloc(W * H * 4);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const u = i / size - ax,
        v = j / size - ay;
      // Only the sleeve extends to the bottom edge during a forward thrust.
      const y = Math.round(cy + (hand && v > 170 ? 170 + (v - 170) * 0.49 : v) / s);
      const x = Math.round(cx + u / s);
      if (x < 0 || x >= w || y < 0 || y >= h) continue;
      const a = (y * w + x) * 4,
        b = (j * W + i) * 4;
      if (!raw[a + 3]) continue;
      // The thumb sits behind the shaft. The index knuckle and the rest of the fingers cover it.
      const near =
        hand &&
        y < 610 &&
        x >= (y < 325 ? 300 + 0.0008 * (y - 267) ** 2 : Math.max(213, 302 - (y - 325) * 1.35));
      if (near) front.writeUInt32LE(raw.readUInt32LE(a), b);
      if (!near || y > 605 || x < 312) back.writeUInt32LE(raw.readUInt32LE(a), b);
    }
  function save(id, pixels) {
    ffmpeg(
      [
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgba',
        '-s',
        W + 'x' + H,
        '-i',
        '-',
        '-frames:v',
        '1',
        '-vf',
        'scale=480:1320:flags=area,format=rgba',
        '-c:v',
        'libwebp',
        '-quality',
        '92',
        join(out, id + '.webp'),
      ],
      pixels,
    );
  }
  save(hand ? 'arm' : name, back);
  if (hand) save('fingers', front);
}
