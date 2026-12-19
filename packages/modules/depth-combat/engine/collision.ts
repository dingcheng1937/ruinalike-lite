import type {
  CombatCollisionCatalog,
  CombatFrameCollision,
  CombatWallSegment,
} from '../../../schema/combat-frame.ts';
import type { BodyPartName } from './config.ts';
import type { EnemyScreenRect } from './config.ts';
import { HITBOX_PRIORITY } from './config.ts';

export interface FrameHit {
  part: BodyPartName;
  u: number;
  v: number;
}

export function findFrameCollision(
  catalog: CombatCollisionCatalog | undefined,
  archetypeId: string,
  pose: number,
): CombatFrameCollision | undefined {
  return catalog?.frames.find((frame) => frame.archetypeId === archetypeId && frame.pose === pose);
}

export function sampleAlpha(mask: CombatFrameCollision['alphaMask'], u: number, v: number): boolean {
  if (u < 0 || u >= 1 || v < 0 || v >= 1) return false;
  const x = Math.min(mask.width - 1, Math.floor(u * mask.width));
  const y = Math.min(mask.height - 1, Math.floor(v * mask.height));
  const index = y * mask.width + x;
  return mask.bits[index] === '1';
}

export function resolveFrameHit(
  rect: EnemyScreenRect,
  frame: CombatFrameCollision,
  x: number,
  y: number,
): FrameHit | null {
  const u = (x - rect.x) / Math.max(0.001, rect.w);
  const v = (y - rect.y) / Math.max(0.001, rect.h);
  if (!sampleAlpha(frame.alphaMask, u, v)) return null;
  for (const part of HITBOX_PRIORITY) {
    const box = frame.parts[part];
    if (u >= box.x && u <= box.x + box.w && v >= box.y && v <= box.y + box.h) {
      return { part, u, v };
    }
  }
  return null;
}

interface Occluder {
  rect: EnemyScreenRect;
  depth: number;
  frame?: CombatFrameCollision;
}

export function isFrameOccluded(
  targetDepth: number,
  x: number,
  y: number,
  occluders: Occluder[],
): boolean {
  return occluders.some(({ rect, depth, frame }) => {
    if (depth >= targetDepth) return false;
    if (x < rect.x || x > rect.x + rect.w || y < rect.y || y > rect.y + rect.h) return false;
    if (!frame) return true;
    const u = (x - rect.x) / Math.max(0.001, rect.w);
    const v = (y - rect.y) / Math.max(0.001, rect.h);
    return sampleAlpha(frame.alphaMask, u, v);
  });
}

function cross(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx;
}

function segmentsIntersect(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  p4: { x: number; y: number },
): boolean {
  const d1 = cross(p2.x - p1.x, p2.y - p1.y, p3.x - p1.x, p3.y - p1.y);
  const d2 = cross(p2.x - p1.x, p2.y - p1.y, p4.x - p1.x, p4.y - p1.y);
  const d3 = cross(p4.x - p3.x, p4.y - p3.y, p1.x - p3.x, p1.y - p3.y);
  const d4 = cross(p4.x - p3.x, p4.y - p3.y, p2.x - p3.x, p2.y - p3.y);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
    ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

export function rayHitsWall(
  walls: CombatWallSegment[],
  from: { x: number; y: number },
  to: { x: number; y: number },
  targetDepth: number,
): boolean {
  return walls.some((wall) =>
    wall.depth < targetDepth &&
    segmentsIntersect(from, to, { x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 }),
  );
}
