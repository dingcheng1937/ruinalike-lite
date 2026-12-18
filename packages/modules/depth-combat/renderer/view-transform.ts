import type { DepthCombatEngine } from '../engine/combat-engine.ts';
import { MELEE_SPEC, VIEWPORT } from '../engine/config.ts';

export interface ViewTransform {
  zoom: number;
  shakeX: number;
  shakeY: number;
  slideX: number;
}

/**
 * Shared cinematic transform for one combat frame. Computed once per frame and
 * consumed by both the 2D overlay canvas and the 3D corridor layer so that
 * hitboxes, health bars and billboard enemies stay aligned.
 */
export function computeViewTransform(engine: DepthCombatEngine): ViewTransform {
  const p = engine.player;
  let shakeX = 0;
  let shakeY = 0;
  if (engine.screenShake > 0.2 && !engine.isAimActive()) {
    shakeX = (Math.random() - 0.5) * engine.screenShake * 1.4;
    shakeY = (Math.random() - 0.5) * engine.screenShake * 1.4;
  }

  let zoom = 1.0;
  if (p.state === 'MELEE_EXECUTION' && !engine.aimView) {
    const elapsed = MELEE_SPEC.duration - p.stateTimer;
    if (elapsed < MELEE_SPEC.impactTime) {
      zoom = 1.0 + (elapsed / MELEE_SPEC.impactTime) * 0.26;
    } else {
      const t = (elapsed - MELEE_SPEC.impactTime) / (MELEE_SPEC.duration - MELEE_SPEC.impactTime);
      zoom = 1.26 - t * 0.26;
    }
  }

  let slideX = 0;
  if (p.state === 'TURNING_180') {
    const prog = 1 - p.stateTimer / 0.32;
    slideX = -Math.sin(prog * Math.PI) * 140;
  }

  return { zoom, shakeX, shakeY, slideX };
}

export function screenToViewPercentX(deltaPx: number): number {
  return (deltaPx / VIEWPORT.width) * 100;
}

export function screenToViewPercentY(deltaPx: number): number {
  return (deltaPx / VIEWPORT.height) * 100;
}
