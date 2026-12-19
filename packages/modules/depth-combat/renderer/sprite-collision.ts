import yaml from 'yaml';
import art from '@combat-art';
import { CombatCollisionCatalogSchema, type CombatCollisionCatalog } from '../../../schema/combat-frame.ts';
import { SPRITE_POSE_COUNT, resolveEnemySpriteKey } from './sprite-map.ts';

const MASK_SIZE = 16;

export function parseSpriteCollisionCatalog(raw: string | undefined): CombatCollisionCatalog | undefined {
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
  await Promise.all(Object.entries(art).map(async ([key, url]) => {
    try {
      images.set(key, await loadImage(url));
    } catch {
      /* Keep the declarative mask when this art bank is unavailable. */
    }
  }));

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
