import { getPartScreenRect, HITBOX_PRIORITY, VIEWPORT, type EnemyScreenRect, type BodyPartName } from './config.ts';
import type { DepthHitboxRect } from '../../../schema/combat.ts';

export function pointerToAim(x: number, y: number, rect: { left: number; top: number; width: number; height: number }) {
  return {
    x: (x - rect.left) * VIEWPORT.width / Math.max(1, rect.width),
    y: (y - rect.top) * VIEWPORT.height / Math.max(1, rect.height),
  };
}

export function partAt(x: number, y: number, rect: EnemyScreenRect,
  hitboxes: Record<BodyPartName, DepthHitboxRect>, depth: number): BodyPartName | null {
  for (const part of HITBOX_PRIORITY) {
    const box = getPartScreenRect(rect, hitboxes[part], depth, part);
    if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return part;
  }
  return null;
}
