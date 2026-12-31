import { attackWindupMs } from '../../engine/fps-arena-engine.ts';
import type { ArenaEnemy } from '../../engine/fps-arena-types.ts';
import { DUEL_GUARD, duelGuardPhase, duelSwing } from '../../engine/melee-duel.ts';
import { enemyMotion } from './enemy-motion.ts';

// The first five positions deliberately match the legacy hit, knee and prone overrides.
export const CEL = {
  idle: 0, ready: 1, hit: 2, knee: 3, prone: 4, left: 5, right: 6,
  high: 7, strike: 8, follow: 9, breath: 10, open: 11, reach: 12,
  passing: 13, lift: 14, swing: 15, stride: 16, fetch: 17, guard: 18, parry: 19,
} as const;

const ease = (x: number) => .5 - .5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));

/** The same pose drives billboarding, hit masks and the four anatomical sight anchors. */
export function pairedMotion(e: ArenaEnemy, now: number, fallAge?: number) {
  const frame = encounterMotion(e, now, fallAge);
  if (fallAge !== undefined || e.hp <= 0 || e.proneMs || e.getupMs || e.spec.ranged ||
      e.stunMs || e.tacticalAttack?.isGrab || e.aiState === 'grabbing') return frame;
  if (e.downMs) {
    if (e.staggerKind === 'knee') {
      frame.pose = CEL.knee;
      frame.height *= 1 - .055 * Math.sin(ease((260 - e.recentHitMs) / 200) * Math.PI);
    } else if (e.staggerKind === 'face') {
      // Keep the steel in contact for 60 ms, then carry the shoulder past the lead foot.
      const after = 320 - (e.parriedMs ?? 0);
      frame.pose = after < 60 ? CEL.strike : after < 250 ? CEL.follow : CEL.breath;
      frame.swayAngle = 1.85 * ease((after - 60) / 140) + .12 * Math.sin(now * .008);
      frame.height *= 1 - .13 * ease((after - 60) / 175);
      frame.drift = .045 * ease((after - 60) / 130);
    }
  } else if (e.recentHitPart === 'hand' && e.recentHitMs && !e.chargeMs) {
    // The hand is still gripping the lowered axe. The open-handed grab cel
    // would read as permanent disarm even though the next swing is live.
    frame.pose = CEL.hit;
    frame.swayAngle = -1.8 * ease(e.recentHitMs / 210);
    frame.drift = -.05;
  } else {
    const weak = e.stance / e.spec.maxStance < .65;
    if (weak) {
      const wobble = Math.sin(now * .019);
      frame.height *= .937 + .012 * wobble;
      frame.drift += .029 * wobble;
      frame.swayAngle += .32 * wobble;
      frame.stride += .55 * wobble;
    }
    if (e.chargeMs && e.legStagger) {
      // A flinch still has a live windup. Never show the kneeling cel before a break.
      frame.height *= 1 - .086 * Math.sin(e.legStagger * Math.PI);
      frame.swayAngle -= .6 * e.legStagger;
    }
  }
  return frame;
}

/** Animation follows combat phases. It never drives damage, defense or projectile release. */
export function encounterMotion(e: ArenaEnemy, now: number, fallAge?: number, duel = false) {
  const motion = enemyMotion(e, fallAge, true);
  motion.actionPose = undefined;
  motion.stride = 0;
  // Extra room for a raised weapon. An upright body fills 450 of the 520 source rows.
  motion.width *= (360 / 450) / (160 / 300);
  motion.height *= 520 / 450;
  const impact = duel && e.recentMeleeTool && e.recentHitMs > 0;
  if (fallAge !== undefined || motion.pose === CEL.prone || (e.downMs && !impact) || e.getupMs || e.parriedMs || e.stunMs) {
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
  const guard = duel && duelGuardPhase(e);
  if (guard && e.duelGuard) {
    // Roll the lifted forearm in front of the face. The registered guard
    // frames keep the feet, blade hand and vulnerable knees on the same mask.
    const brace = ease((e.duelGuard.elapsedMs - DUEL_GUARD.raiseMs) / 125);
    motion.pose = guard === 'parry' ? CEL.parry : CEL.guard;
    motion.swayAngle = (guard === 'parry' ? 1.24 : 1.02) * brace + .045 * breathing;
    motion.height *= 1 - .081 * brace + .008 * breathing;
    motion.drift = -.022 * brace;
    return motion;
  }

  if (e.chargeMs > 0 && attack) {
    const duration = attackWindupMs(e);
    const left = duration - e.chargeMs;
    const t = e.chargeMs / duration;
    const cut = duel && e.smashBay === undefined ? duelSwing(attack) : undefined;
    if (cut) {
      // Keep the heel planted. The actual arena stride moves the whole
      // silhouette, including the registered hand, blade and hit mask.
      const high = attack.windupKind === 'heavy';
      const load = ease(e.chargeMs / (high ? 280 : 155));
      // Lead with the foot, then unwind the shoulder as the blade comes down.
      const drive = ease(1 - left / (high ? 150 : 115));
      const brace = load * (1 - drive);
      const close = ease((1.55 - e.distance) / .45);
      motion.pose = left <= 35 ? CEL.strike : left <= (high ? 125 : 95) ? CEL.swing
        : e.chargeMs < 95 ? CEL.lift : high && e.chargeMs >= 220 ? CEL.high : CEL.ready;
      motion.swayAngle = (high ? .57 : -1.18) * brace + (high ? .32 : 1.33) * drive;
      motion.drift = (high ? .018 : -.039) * brace + (high ? -.02 : .037) * drive;
      motion.height *= 1 + (high ? .042 - .115 * close : -.042) * brace - .035 * drive;
      return motion;
    }
    if (grab && attack.retaliation) {
      const drive = ease(1 - left / DUEL_GUARD.rushStepMs);
      motion.pose = left > 245 ? CEL.open : CEL.reach;
      motion.swayAngle = -.41 * (1 - drive);
      motion.height *= .88 + .13 * drive;
      return motion;
    }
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
  } else if (duel && (e.winceMs || impact)) {
    const pulse = Math.sin(Math.PI * Math.min(1, e.recentHitMs / 240)) * (e.hitPower ?? 1);
    const thrust = e.recentMeleeTool === 'knife' || e.recentMeleeTool === 'fist';
    const chop = e.recentMeleeTool === 'axe';
    const low = e.recentHitPart === 'legs';
    motion.pose = low ? CEL.knee : CEL.hit;
    motion.swayAngle *= .6;
    if (thrust) {
      motion.width *= 1 - .065 * pulse;
      motion.height *= 1 - (low ? .035 : .06) * pulse;
      if (e.recentHitPart === 'hand') motion.swayAngle += .82 * pulse;
    } else {
      motion.swayAngle -= (chop ? .4 : .96) * pulse;
      motion.height *= 1 - (chop ? .088 : .025) * pulse;
      motion.width *= 1 + (chop ? .015 : .05) * pulse;
    }
  } else if (duel && e.whiffOpen && recovery) {
    // The axe stays down for exactly the punish window. No retreat while
    // off balance. The breathing cel means the opening is over.
    const high = e.contactSwing?.windupKind === 'heavy';
    const drop = ease((180 - contact) / 155) * ease(recovery / 190);
    motion.pose = contact > 105 ? CEL.strike : CEL.follow;
    motion.height *= 1 - drop * (high ? .128 : .065);
    motion.swayAngle = (high ? .57 : 1.57) * drop;
    motion.drift = (high ? -.015 : .042) * drop;
  } else if (duel && recovery && !e.contactSwing) {
    motion.pose = CEL.breath;
    motion.swayAngle *= .4;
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
