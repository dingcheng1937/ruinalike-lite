import yaml from 'yaml';
import art from '@combat-art';
import {
  CombatCollisionCatalogSchema,
  type CombatCollisionCatalog,
} from '../../../schema/combat-frame.ts';
import { SPRITE_POSE_COUNT, resolveEnemySpriteKey } from './sprite-map.ts';

const MASK_SIZE = 16;

export function parseSpriteCollisionCatalog(
  raw: string | undefined,
): CombatCollisionCatalog | undefined {
  if (!raw) return undefined;
  return CombatCollisionCatalogSchema.parse(yaml.parse(raw));
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`立绘加载失败: ${url}`));
    image.src = url;
  });
}

function alphaMaskFromImage(image: HTMLImageElement, pose: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = MASK_SIZE;
  canvas.height = MASK_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '';
  const frameWidth = Math.max(1, Math.floor(image.width / SPRITE_POSE_COUNT));
  ctx.clearRect(0, 0, MASK_SIZE, MASK_SIZE);
  ctx.drawImage(image, pose * frameWidth, 0, frameWidth, image.height, 0, 0, MASK_SIZE, MASK_SIZE);
  const data = ctx.getImageData(0, 0, MASK_SIZE, MASK_SIZE).data;
  let bits = '';
  for (let i = 0; i < MASK_SIZE * MASK_SIZE; i += 1) {
    bits += data[i * 4 + 3] > 32 ? '1' : '0';
  }
  return bits;
}

/** Replace declarative fallback masks with masks decoded from the game's sprite sheet. */
export async function loadSpriteCollisionCatalog(
  base: CombatCollisionCatalog,
): Promise<CombatCollisionCatalog> {
  const images = new Map<string, HTMLImageElement>();
  await Promise.all(
    Object.entries(art).map(async ([key, url]) => {
      try {
        images.set(key, await loadImage(url));
      } catch {
        /* Keep the declarative mask when this art bank is unavailable. */
      }
    }),
  );

  return {
    ...base,
    frames: base.frames.map((frame) => {
      const bank = resolveEnemySpriteKey(frame.archetypeId, art);
      const image = images.get(bank);
      if (!image) return frame;
      const bits = alphaMaskFromImage(image, frame.pose);
      if (bits.length !== MASK_SIZE * MASK_SIZE) return frame;
      return { ...frame, alphaMask: { width: MASK_SIZE, height: MASK_SIZE, bits } };
    }),
  };
}

// Reuse the pose boxes but clip them to opaque sprite pixels. Each scanline
// belongs to exactly one selectable part, including where the boxes overlap.
export function silhouette(
  image: HTMLImageElement,
  pose: number,
  regions: { part: string; x: number; y: number; w: number; h: number }[],
) {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 300;
  const ctx = canvas.getContext('2d')!;
  const width = image.naturalWidth / SPRITE_POSE_COUNT;
  ctx.drawImage(image, width * pose, 0, width, image.naturalHeight, 0, 0, 160, 300);
  const pixels = ctx.getImageData(0, 0, 160, 300).data;
  const paths: Record<string, string> = {};
  for (let y = 0; y < 300; y++) {
    let previous = '',
      start = 0;
    for (let x = 0; x <= 160; x++) {
      let part = '';
      if (x < 160 && pixels[(y * 160 + x) * 4 + 3] > 64) {
        const box = regions.find(
          (r) => Math.abs(x - r.x) <= r.w / 2 && Math.abs(y - r.y) <= r.h / 2,
        );
        part = box?.part ?? 'body';
      }
      if (part === previous) continue;
      if (previous)
        paths[previous] =
          (paths[previous] ?? '') + 'M' + start + ' ' + y + 'h' + (x - start) + 'v1H' + start + 'Z';
      previous = part;
      start = x;
    }
  }
  return paths;
}
