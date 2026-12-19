import { findFrameCollision, isFrameOccluded, rayHitsWall, resolveFrameHit, sampleAlpha } from './collision.ts';
import { VIEWPORT, type BodyPartName } from './config.ts';
import { resolveCombatPose } from './pose.ts';
import type { DepthCombatEngine } from './combat-engine.ts';

export type AimAlphaState = 'opaque' | 'transparent' | 'outside' | 'no-frame';

export interface EnemyDebugOverlay {
  uid: string;
  pose: number;
  hasFrame: boolean;
  transparentCells: number;
  opaqueCells: number;
  aimAlpha: AimAlphaState;
  aimPart: BodyPartName | null;
  wallBlocked: boolean;
  occludedBy: string | null;
}

export interface CombatDebugOverlay {
  wallCount: number;
  aim: { x: number; y: number };
  enemies: EnemyDebugOverlay[];
}

function countMaskCells(bits: string): { opaque: number; transparent: number } {
  let opaque = 0;
  for (let i = 0; i < bits.length; i += 1) if (bits[i] === '1') opaque += 1;
  return { opaque, transparent: bits.length - opaque };
}

/**
 * Pure debug model shared by the sandbox panel and the canvas overlay: marks
 * transparent cells of the active frame and whether a target is hidden behind
 * a wall or a closer enemy.
 */
export function buildCombatDebugOverlay(engine: DepthCombatEngine): CombatDebugOverlay {
  const catalog = engine.collisionCatalog;
  const walls = catalog?.walls ?? [];
  const aim = engine.aimView
    ? { x: VIEWPORT.width * 0.5, y: VIEWPORT.height * 0.5 }
    : { x: engine.input.mouseX, y: engine.input.mouseY };
  const live = engine.enemies.filter((enemy) => enemy.state !== 'DEAD' && enemy.state !== 'LATCHED');
  const origin = { x: VIEWPORT.width * 0.5, y: 290 };

  const enemies = live.map((enemy) => {
    const rect = engine.screenRect(enemy);
    const pose = resolveCombatPose(enemy.state);
    const frame = findFrameCollision(catalog, enemy.archetypeId, pose);
    const cells = frame ? countMaskCells(frame.alphaMask.bits) : { opaque: 0, transparent: 0 };

    const u = (aim.x - rect.x) / Math.max(0.001, rect.w);
    const v = (aim.y - rect.y) / Math.max(0.001, rect.h);
    let aimAlpha: AimAlphaState = 'outside';
    let aimPart: BodyPartName | null = null;
    if (u >= 0 && u <= 1 && v >= 0 && v <= 1) {
      if (!frame) {
        aimAlpha = 'no-frame';
      } else {
        const hit = resolveFrameHit(rect, frame, aim.x, aim.y);
        aimAlpha = sampleAlpha(frame.alphaMask, u, v) ? 'opaque' : 'transparent';
        aimPart = hit?.part ?? null;
      }
    }

    const rep = frame
      ? {
          x: rect.x + (frame.parts.HEAD.x + frame.parts.HEAD.w * 0.5) * rect.w,
          y: rect.y + (frame.parts.HEAD.y + frame.parts.HEAD.h * 0.5) * rect.h,
        }
      : { x: rect.centerX, y: rect.y + rect.h * 0.35 };
    const wallBlocked = rayHitsWall(walls, origin, rep, enemy.depth);
    const occluders = live
      .filter((other) => other !== enemy && other.depth < enemy.depth)
      .map((other) => ({
        uid: other.uid,
        rect: engine.screenRect(other),
        depth: other.depth,
        frame: findFrameCollision(catalog, other.archetypeId, resolveCombatPose(other.state)),
      }));
    let occludedBy: string | null = null;
    for (const occluder of occluders) {
      if (
        isFrameOccluded(enemy.depth, rep.x, rep.y, [
          { rect: occluder.rect, depth: occluder.depth, frame: occluder.frame },
        ])
      ) {
        occludedBy = occluder.uid;
        break;
      }
    }

    return {
      uid: enemy.uid,
      pose,
      hasFrame: Boolean(frame),
      transparentCells: cells.transparent,
      opaqueCells: cells.opaque,
      aimAlpha,
      aimPart,
      wallBlocked,
      occludedBy,
    };
  });

  return { wallCount: walls.length, aim, enemies };
}
