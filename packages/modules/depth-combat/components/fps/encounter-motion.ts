import { attackWindupMs } from '../../engine/fps-arena-engine.ts';
import type { ArenaEnemy } from '../../engine/fps-arena-types.ts';
import { enemyMotion } from './enemy-motion.ts';

// The first five positions deliberately match the legacy hit, knee and prone overrides.
export const CEL = {
  idle: 0, ready: 1, hit: 2, knee: 3, prone: 4, left: 5, right: 6,
  high: 7, strike: 8, follow: 9, breath: 10, open: 11, reach: 12,
  passing: 13, lift: 14, swing: 15, stride: 16, fetch: 17,
} as const;

const ease = (x: number) => .5 - .5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));

/** Animation follows combat phases. It never drives damage, defense or projectile release. */
export function encounterMotion(e: ArenaEnemy, now: number, fallAge?: number) {
  const motion = enemyMotion(e, fallAge, true);
  motion.actionPose = undefined;
  motion.stride = 0;
  // Extra room for a raised weapon. An upright body fills 450 of the 520 source rows.
  motion.width *= (360 / 450) / (160 / 300);
  motion.height *= 520 / 450;
  if (fallAge !== undefined || motion.pose === CEL.prone || e.downMs || e.getupMs || e.parriedMs || e.stunMs) {
    if (motion.pose === CEL.prone) motion.width *= 1.27;
    if (e.downMs > 0 && !e.parriedMs && e.recentHitMs <= 0 && fallAge === undefined) motion.pose = CEL.knee;
    return motion;
  }

  const ranged = e.spec.ranged;
  const knife = e.spec.meleeWeapon === 'combat_knife';
  const attack = e.tacticalAttack;
  const grab = attack?.isGrab || e.aiState === 'grabbing';
  const contact = e.contactMs ?? 0;
  const recovery = e.recoveryMs ?? 0;
  const breathing = Math.sin(now * .0037 + e.distance * .75);

  if (e.chargeMs > 0 && attack) {
    const duration = attackWindupMs(e);
    const left = duration - e.chargeMs;
    const t = e.chargeMs / duration;
    if (grab) {
      motion.pose = left > 180 ? CEL.open : CEL.reach;
    } else if (ranged) {
      // Keep the hatchet in hand all the way to the simulation's actual release tick.
      motion.pose = left <= 85 ? CEL.swing : t < .22 ? CEL.ready : t < .48 ? CEL.open : CEL.high;
    } else {
      const heavy = attack.windupKind === 'heavy';
      if (left <= 45) motion.pose = CEL.strike;
      else if (left <= 115) motion.pose = CEL.swing;
      else if (knife) motion.pose = heavy && t >= .27 ? CEL.ready : CEL.high;
      else motion.pose = e.chargeMs < 125 ? CEL.lift : heavy && t >= .32 ? CEL.high : CEL.ready;
    }
    const coil = ease(t * 2.6) * (1 - ease(1 - left / 190));
    motion.swayAngle *= .45;
    motion.drift *= .6;
    motion.height *= 1 - coil * (knife ? .045 : .018);
  } else if (e.aiState === 'grabbing') {
    motion.pose = CEL.reach;
  } else if (e.grabMissMs) {
    motion.pose = contact ? CEL.reach : CEL.follow;
  } else if (contact || recovery) {
    motion.pose = e.contactSwing?.isGrab || (ranged && contact > 98) ? CEL.reach
      : contact > (ranged ? 0 : 96) ? CEL.strike : CEL.follow;
    motion.swayAngle *= .45;
    motion.drift *= .6;
  } else if (e.winceMs || e.recentHitMs > 145) {
    motion.pose = CEL.hit;
  } else if (e.restMs > 0 && e.contactSwing) {
    // The hand on the knee is no longer the damage-bonus frame.
    if (ranged) {
      motion.pose = e.restMs > 3320 ? CEL.follow : e.restMs > 2810 ? CEL.breath
        : e.restMs > 1910 ? CEL.fetch : CEL.idle;
    } else {
      motion.pose = e.restMs > 630 ? CEL.breath : CEL.idle;
    }
    motion.height *= 1 + .013 * breathing;
    motion.swayAngle += .14 * breathing;
    motion.drift = -.027 * Math.sin(e.restMs * .0025);
  } else if ((e.walkWeight ?? 0) > .22 && !e.restMs) {
    const phase = e.walkPhase ?? 0;
    const step = Math.sin(phase);
    // The hooded fighter drops into a low stance only when he stops.
    if (ranged) motion.pose = step < -.4 ? CEL.stride : step > .4 ? CEL.left : CEL.right;
    else if (knife) motion.pose = step > .42 ? CEL.left : step < -.42 ? CEL.stride
      : Math.cos(phase) > 0 ? CEL.right : CEL.passing;
    else motion.pose = step > .47 ? CEL.left : step < -.47 ? CEL.right : CEL.passing;
    motion.height *= 1 - .012 * Math.abs(step);
    motion.drift = -.028 * step;
    motion.swayAngle *= .4;
  } else {
    motion.height *= 1 + .01 * breathing;
    motion.swayAngle += .11 * breathing;
  }
  return motion;
}
