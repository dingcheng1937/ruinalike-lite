import type { DepthCombatEngine } from '../engine/combat-engine.ts';
import { MELEE_SPEC, VIEWPORT } from '../engine/config.ts';
import { MELEE_CONTACT_PHASE } from '../engine/attack-motion.ts';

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
  if (engine.screenShake > 0.2) {
    // Aiming keeps a small, deterministic kick instead of suppressing feedback entirely.
    const scale = engine.isAimActive() ? 0.28 : 1;
    shakeX = engine.viewNoiseX * engine.screenShake * 1.4 * scale;
    shakeY = engine.viewNoiseY * engine.screenShake * 1.4 * scale;
  }

  let zoom = 1.0;
  if (engine.aimView) {
    const recoil = Math.min(1, Math.abs(engine.aimView.recoilPitch) / 0.16);
    shakeY += recoil * 10 * engine.tuning.cameraKickScale;
    zoom += recoil * 0.035;
  }

  if (p.state === 'MELEE_EXECUTION' && !engine.aimView) {
    const elapsed = MELEE_SPEC.duration - p.stateTimer;
    const contactAt = MELEE_CONTACT_PHASE * MELEE_SPEC.duration;
    if (elapsed < contactAt) {
      zoom = 1.0 + (elapsed / contactAt) * 0.26;
    } else {
      const t = (elapsed - contactAt) / (MELEE_SPEC.duration - contactAt);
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
