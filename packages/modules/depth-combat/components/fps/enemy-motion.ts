import { actionGeometry, BEND, FOLLOW, LIFT, REACH } from '../hud/action-frames.ts';
import type { ArenaEnemy } from '../../engine/fps-arena-types.ts';
import { attackWindupMs } from '../../engine/fps-arena-engine.ts';

const clamp = (value: number) => Math.min(1, Math.max(0, value));
export const FALL_SECONDS = .58;
// The lift frames already contain the weapon. Only the follow frames need a moving tool.
export const CUT_HANDOFF_MS = 65;

// The weapon is painted into the lift frame, even for enemies without a
// targetable hand. Transform its metal edge around the atlas torso pivot.
export function liftedWeaponPoint(sheet: Parameters<typeof actionGeometry>[0], pose: number) {
  if (pose < LIFT || pose >= FOLLOW) return undefined;
  const { angle, pivot } = actionGeometry(sheet, pose);
  const x = sheet === 'brute' ? 66 : 54;
  const y = sheet === 'brute' ? 64 : 31;
  return {
    lx: 80 + (x - 80) * Math.cos(angle) - (y - pivot) * Math.sin(angle),
    ly: pivot + (x - 80) * Math.sin(angle) + (y - pivot) * Math.cos(angle),
  };
}

// Angles use the collider's foot pivot (one unit = .08 radians). Return one
// transform for both the pixel mask and artwork, even during a committed swing.
export function enemyMotion(e: ArenaEnemy, fallAge?: number, corridor = false) {
  const hit = clamp(e.recentHitMs / 260);
  const impulse = Math.sin(Math.PI * hit ** 2) * (e.hitPower ?? 1);
  const direction = e.hitDirection ?? 1;
  const leg = e.recentHitPart === 'legs';
  const head = e.recentHitPart === 'head';
  const hand = e.recentHitPart === 'hand';
  const charge = e.chargeMs > 0;
  const attack = e.tacticalAttack;
  const duration = attackWindupMs(e);
  const kind = attack?.windupKind;
  const grab = kind === 'grab' || attack?.isGrab;
  const heavy = kind === 'heavy';
  const impact = (e.contactMs ?? 0) / 180;
  const recovery = clamp((e.recoveryMs ?? 0) / 520);
  const prone = (e.proneMs ?? 0) > 0 || (e.downMs > 0 && e.staggerKind === 'knockdown');
  const knee = e.downMs > 0 && e.staggerKind === 'knee';
  let pose = 0;
  let actionPose: number | undefined;
  let angle = e.swayAngle;
  let height = 1;
  let width = 1;
  let drift = 0;
  let stride = 0;

  if (fallAge !== undefined) {
    const fall = clamp(fallAge / .32);
    const grounded = prone || fall >= .87;
    pose = grounded ? 4 : knee || fall > .54 ? 3 : 2;
    angle = grounded ? 0 : direction * (fall ** 2 * 5 + .32);
    drift = direction * .15 * fall;
    height = grounded ? 1 : 1 - .26 * fall ** 2;
    width = grounded ? 1.18 : 1;
  } else if (prone) {
    pose = 4;
    angle = 0;
  } else if (knee || e.getupMs) {
    pose = 3;
    height = .91;
  } else if (e.downMs > 0 || e.parriedMs) {
    pose = 2;
    angle += direction * .8 * Math.sin(Math.PI * (e.parriedMs ?? 0) / 320);
    if (e.downMs > 0) {
      const settle = clamp(1 - Math.max(e.parriedMs ?? 0, e.recentHitMs) / 320);
      const fold = Math.min(settle, clamp(e.downMs / 180));
      actionPose = BEND + Math.round(7 * fold);
      angle += .27 * Math.sin(e.downMs * .009);
      height -= .035 * fold * (1 + Math.sin(e.downMs * .009));
    }
  } else if (charge) {
    // Telegraph the strike with the pose and lean, keeping the same silhouette scale.
    const close = corridor && !e.spec.ranged && e.smashBay === undefined;
    const prep = clamp(e.chargeMs / Math.max(1, duration - 140));
    const release = clamp(1 - (duration - e.chargeMs) / 140) ** 2;
    const tension = Math.sin(prep * Math.PI / 2) * (1 - release);
    // Switch to the low weapon frame on the downswing, before contact is resolved.
    const descending = duration - e.chargeMs <= CUT_HANDOFF_MS;
    if (grab) {
      // Open both arms early, then reach forward on the lunge.
      const open = close ? .68 * (1 - (1 - prep) ** 2) + .32 * release : .55 * prep + .45 * release;
      actionPose = REACH + Math.round(7 * open);
      drift -= .06 * tension;
    } else if (descending) {
      actionPose = FOLLOW + Math.round(7 * release);
    } else {
      // A heavy cut settles overhead. A fast cut stays cocked to the side.
      const lift = close ? (heavy ? clamp(prep * 1.6) : .56 * tension) : tension;
      actionPose = LIFT + Math.round(7 * lift);
      drift += (heavy ? .08 : -.07) * tension;
    }
    pose = grab || descending ? 0 : 1;
    angle += (heavy ? .85 : grab ? .48 : -1.18) * tension + 1.42 * release;
  } else if (e.aiState === 'grabbing') {
    actionPose = REACH + 7;
    angle = 0;
  } else if (e.grabMissMs) {
    // Retract the empty hands and rock forward on planted feet.
    const settle = clamp(e.grabMissMs / 200);
    if (impact) actionPose = REACH + Math.round(7 * impact);
    else pose = 2;
    height -= .07 * settle;
    angle += (.76 + .42 * Math.sin(e.grabMissMs * .014)) * settle;
  } else if (impact || recovery) {
    const follow = clamp((e.recoveryMs ?? 0) / (e.spec.ranged ? 360 : 340));
    const sweep = Math.sin(follow * Math.PI);
    if (e.contactSwing?.isGrab && impact) actionPose = REACH + Math.round(7 * impact);
    else if (!e.contactSwing?.isGrab && e.contactSwing && impact) {
      actionPose = FOLLOW + Math.round(7 * impact);
    }
    drift += .08 * sweep;
    angle += 1.4 * impact + .55 * recovery + sweep * .57;
  } else if (e.winceMs && (head || hand)) {
    pose = 2;
  } else if (e.aiState === 'approach' && !e.waiting && !e.frozenTimer && e.restMs <= 0) {
    // Transfer weight to the planted foot, then drag the trailing foot through.
    const phase = e.walkPhase ?? 0;
    const weight = e.walkWeight ?? 0;
    const step = Math.sin(phase + .36 * Math.sin(phase));
    stride = weight * (step > 0 ? step : step * .32);
    angle += weight * (.46 * Math.sin(phase - .5) - .12);
    drift -= weight * .035 * Math.sin(phase - .5);
  }

  if (fallAge === undefined && !prone && !e.downMs) {
    const force = impulse * (charge ? .58 : 1);
    angle += direction * force * (hand ? 1.45 : head ? 1.1 : leg ? .32 : .56);
  }
  return { pose, actionPose, swayAngle: angle, width, height, drift, stride };
}
