import type { EnemyPartRegion } from './hudProjection';

const SPRITE_POSE_COUNT = 5;
const MASK_W = 160;
const MASK_H = 300;

export interface PartMaskPaths {
  /** Subtle solid interior fill paths (always rendered with stroke: none). */
  fills: Record<string, string>;
  /** True outer-border hollow contour paths (rendered with fill: none; stroke: ...). */
  outlines: Record<string, string>;
}

/**
 * Extracts both subtle interior fill regions and true hollow outer-boundary
 * edge segments for each selectable enemy part inside a 160x300 pose frame.
 *
 * Unlike raw 1px scanline paths, stroking `outlines` NEVER paints solid horizontal
 * bars across the enemy's face or legs.
 */
export function buildPartOutlines(
  image: HTMLImageElement,
  pose: number,
  regions: readonly EnemyPartRegion[],
): PartMaskPaths {
  const canvas = document.createElement('canvas');
  canvas.width = MASK_W;
  canvas.height = MASK_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { fills: {}, outlines: {} };

  const fw = Math.max(1, image.naturalWidth / SPRITE_POSE_COUNT);
  ctx.clearRect(0, 0, MASK_W, MASK_H);
  ctx.drawImage(image, fw * pose, 0, fw, image.naturalHeight, 0, 0, MASK_W, MASK_H);
  const pixels = ctx.getImageData(0, 0, MASK_W, MASK_H).data;

  // Priority order: precision parts (weak, head, hand, legs) beat torso/shell
  const priorityOrder = ['weak', 'head', 'hand', 'legs', 'body', 'shell'];
  const ordered = [...regions].sort(
    (a, b) => priorityOrder.indexOf(a.part) - priorityOrder.indexOf(b.part),
  );

  // Assign each opaque pixel a part index (0 = empty, 1..ordered.length = part)
  const labels = new Uint8Array(MASK_W * MASK_H);
  const partNames = ordered.map((r) => r.part);

  for (let y = 0; y < MASK_H; y++) {
    const rowOff = y * MASK_W;
    for (let x = 0; x < MASK_W; x++) {
      if (pixels[(rowOff + x) * 4 + 3] <= 64) continue;
      let assigned = 0;
      for (let i = 0; i < ordered.length; i++) {
        const r = ordered[i];
        if (Math.abs(x - r.x) <= r.w / 2 && Math.abs(y - r.y) <= r.h / 2) {
          assigned = i + 1;
          break;
        }
      }
      labels[rowOff + x] = assigned;
    }
  }

  const fills: Record<string, string> = {};
  const outlines: Record<string, string> = {};

  // 1. Interior fill scanlines (strictly no-stroke in CSS)
  for (let y = 0; y < MASK_H; y++) {
    const rowOff = y * MASK_W;
    let prev = 0;
    let start = 0;
    for (let x = 0; x <= MASK_W; x++) {
      const cur = x < MASK_W ? labels[rowOff + x] : 0;
      if (cur === prev) continue;
      if (prev > 0) {
        const name = partNames[prev - 1];
        fills[name] = (fills[name] ?? '') + `M${start} ${y}h${x - start}v1H${start}Z`;
      }
      prev = cur;
      start = x;
    }
  }

  // 2. Merged horizontal boundary edges (top & bottom edges of each part)
  for (let i = 0; i < partNames.length; i++) {
    const id = i + 1;
    const name = partNames[i];
    let d = '';

    // Horizontal top edges (pixel is id, above is != id) and bottom edges (below is != id)
    for (let y = 0; y < MASK_H; y++) {
      const rowOff = y * MASK_W;
      let topStart = -1;
      let botStart = -1;
      for (let x = 0; x <= MASK_W; x++) {
        const isSelf = x < MASK_W && labels[rowOff + x] === id;
        const needTop = isSelf && (y === 0 || labels[(y - 1) * MASK_W + x] !== id);
        const needBot = isSelf && (y === MASK_H - 1 || labels[(y + 1) * MASK_W + x] !== id);

        if (needTop && topStart < 0) topStart = x;
        else if (!needTop && topStart >= 0) {
          d += `M${topStart} ${y}h${x - topStart}`;
          topStart = -1;
        }

        if (needBot && botStart < 0) botStart = x;
        else if (!needBot && botStart >= 0) {
          d += `M${botStart} ${y + 1}h${x - botStart}`;
          botStart = -1;
        }
      }
    }

    // Vertical left edges (left is != id) and right edges (right is != id)
    for (let x = 0; x < MASK_W; x++) {
      let leftStart = -1;
      let rightStart = -1;
      for (let y = 0; y <= MASK_H; y++) {
        const isSelf = y < MASK_H && labels[y * MASK_W + x] === id;
        const needLeft = isSelf && (x === 0 || labels[y * MASK_W + x - 1] !== id);
        const needRight = isSelf && (x === MASK_W - 1 || labels[y * MASK_W + x + 1] !== id);

        if (needLeft && leftStart < 0) leftStart = y;
        else if (!needLeft && leftStart >= 0) {
          d += `M${x} ${leftStart}v${y - leftStart}`;
          leftStart = -1;
        }

        if (needRight && rightStart < 0) rightStart = y;
        else if (!needRight && rightStart >= 0) {
          d += `M${x + 1} ${rightStart}v${y - rightStart}`;
          rightStart = -1;
        }
      }
    }

    if (d) outlines[name] = d;
  }

  return { fills, outlines };
}
