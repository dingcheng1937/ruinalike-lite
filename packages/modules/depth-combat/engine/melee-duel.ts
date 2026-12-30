import { CROUCH_CLEARANCE, createEnemyAttack, type TacticalAttack, type TacticalPlayer } from '../../../combat-core/tactical.ts';
import type { MeleeProfile } from '../../../schema/corridor-fps.ts';
import type { MeleeToolKind } from './action-state-machine.ts';
import type { ArenaEnemy, ArenaEvent, DuelReply } from './fps-arena-types.ts';
import { AXE, FIST, KNIFE, PIPE, type Strike } from './melee.ts';
import type { Part } from './track.ts';

// Opt-in tuning for one-on-one practice. sweepMelee adds the same 16 cm target
// allowance to every tool. Keep the body stop inside the shortest effective arc.
export const DUEL_CLEARANCE = 1.1;
export const DUEL_FIST: Strike = {
  ...FIST, reach: 1.14, wallReach: 1.08, coneHalfAngleDeg: 26,
  damage: 9, stance: 10, push: .12, hitstopMs: 32,
};
export const DUEL_MELEE: Record<MeleeProfile['kind'], MeleeProfile> = {
  knife: {
    ...KNIFE,
    light: { ...KNIFE.light, push: .06, stance: 8, hitstopMs: 38 },
    heavy: { ...KNIFE.heavy, push: .23, stance: 18, hitstopMs: 74 },
  },
  axe: {
    ...AXE,
    light: { ...AXE.light, reach: 1.89, wallReach: 1.75, coneHalfAngleDeg: 32, hitstopMs: 72 },
    heavy: { ...AXE.heavy, reach: 2.04, wallReach: 1.93, coneHalfAngleDeg: 26, stance: 36, hitstopMs: 108 },
  },
  pipe: {
    ...PIPE,
    light: { ...PIPE.light, reach: 2.39, wallReach: 2.25, coneHalfAngleDeg: 43, push: .48, hitstopMs: 56 },
    heavy: { ...PIPE.heavy, reach: 2.54, wallReach: 2.4, coneHalfAngleDeg: 35, push: .76, stance: 38, hitstopMs: 88 },
  },
};

// Guard starts after a visible recoil, independent of the player's next input.
// The veteran's early gold window is followed by the same blue guard.
export const DUEL_GUARD = {
  raiseMs: 180, parryMs: 420, endMs: 1500, replyEndMs: 2450, parryCooldownMs: 3200,
  breakPower: .5, replyRange: 2.72, rushStepMs: 400, reboundMs: 180, pressureMs: 1000,
};

export function duelGuardPhase(foe: ArenaEnemy, aheadMs = 0) {
  const guard = foe.duelGuard;
  if (!guard || foe.hp <= 0 || foe.chargeMs || foe.downMs || foe.proneMs || foe.getupMs ||
      foe.parriedMs || foe.grabMissMs || foe.stunMs || foe.whiffOpen || foe.aiState === 'grabbing') return;
  const age = guard.elapsedMs + aheadMs;
  if (age < DUEL_GUARD.raiseMs || age >= (guard.reply ? DUEL_GUARD.replyEndMs : DUEL_GUARD.endMs)) return;
  return guard.veteran && !guard.reply && age < DUEL_GUARD.raiseMs + DUEL_GUARD.parryMs
    ? 'parry' as const : 'block' as const;
}

// Don't loop the struggle prompt against an opponent who keeps pressing in.
function pressureReply(foe: ArenaEnemy, crouch: number): DuelReply {
  return crouch >= CROUCH_CLEARANCE || foe.lastDuelAttackWasGrab ? 'cut' : 'grab';
}

export function advanceDuelGuard(foe: ArenaEnemy, ms: number, crouch: number) {
  const guard = foe.duelGuard;
  if (!guard) return;
  guard.elapsedMs += ms;
  if (guard.elapsedMs < DUEL_GUARD.raiseMs) return;
  if (!duelGuardPhase(foe)) {
    foe.duelGuard = undefined;
    if (foe.aiState === 'guard') foe.aiState = 'approach';
    return;
  }
  foe.winceMs = foe.recoveryMs = foe.restMs = 0;
  foe.aiState = 'guard';
  // Punish staying chest-to-chest or camping low. Backing off lets the
  // guard expire. Never replace an answer already chosen on impact.
  if (!guard.reply && guard.elapsedMs >= DUEL_GUARD.pressureMs && foe.distance <= foe.spec.range) {
    if (crouch >= CROUCH_CLEARANCE || foe.distance <= 1.2) guard.reply = pressureReply(foe, crouch);
  }
}

// Plan once along the locked line. The corridor still tests the planted foot,
// cover and crouch on the regular enemy contact tick.
export function duelReply(player: TacticalPlayer, foe: ArenaEnemy, reply: DuelReply): TacticalAttack {
  const grab = reply === 'grab';
  return {
    ...createEnemyAttack(player, 'melee', grab ? 3 : 0),
    name: grab ? '冲锋抓抱' : reply === 'riposte' ? '精防反劈' : '压身反劈', retaliation: true,
    windupMs: grab ? 700 : reply === 'riposte' ? 520 : 620,
    lungeDist: Math.min(1.75, Math.max(.36, foe.distance - (grab ? .94 : 1.08))),
  };
}

export function deflected(hit?: Pick<NonNullable<ArenaEvent['duelHit']>, 'defense'>) {
  return hit?.defense === 'block' || hit?.defense === 'parry';
}

// A failed guard still takes the normal stagger path. A successful one queues
// exactly one response behind the corridor's shared spacing and cover checks.
export function absorbDuelHit(foe: ArenaEnemy, loss: number, perfect: boolean, now: number, crouch: number) {
  if (!foe.duelGuard || foe.stance <= loss) return false;
  foe.stance -= loss;
  if (perfect) {
    foe.stance = Math.min(foe.spec.maxStance, foe.stance + Math.round(foe.spec.maxStance / 3));
    foe.nextEnemyParryMs = now + DUEL_GUARD.parryCooldownMs;
  }
  // Read the pose once on block. Crouching after the grab tell always works.
  foe.duelGuard.reply ??= perfect ? 'riposte' : pressureReply(foe, crouch);
  return true;
}

// Stride length and lane are locked by createEnemyAttack. Contact range is
// measured from the planted foot, never from the original launch position.
const fast = { stepMs: 180, reach: 1.31, halfWidth: .54, damage: 1, whiffMs: 640 };
const heavy = { stepMs: 240, reach: 1.38, halfWidth: .34, damage: 1.6, whiffMs: 880 };
export function duelSwing(attack?: TacticalAttack) {
  if (!attack || attack.isGrab || attack.pursuit || !attack.lungeDist) return;
  return attack.windupKind === 'heavy' ? heavy : fast;
}

/** Only classify contacts already accepted by the shared sweep and pixel mask. */
export function duelContact(
  foe: ArenaEnemy, tool: MeleeToolKind, thrust: boolean, distance: number, part?: Part,
  power = 0, aheadMs = 0,
) {
  const zone: NonNullable<ArenaEvent['duelHit']>['zone'] = tool !== 'axe' ? undefined
    : distance < 1.35 ? 'haft' : distance >= 1.6 ? 'edge' : undefined;
  const hand = tool === 'knife' && part === 'hand';
  const early = foe.aiState !== 'lunge' && !foe.winceGuardMs;
  const guard = duelGuardPhase(foe, aheadMs);
  const low = tool === 'knife' && part === 'legs';
  const breaker = thrust && power >= DUEL_GUARD.breakPower && zone !== 'haft';
  const defense: NonNullable<ArenaEvent['duelHit']>['defense'] =
    guard ? low ? 'low' : guard === 'parry' ? 'parry' : breaker ? 'break' : 'block'
    : foe.tacticalAttack?.retaliation && !breaker && !low ? 'braced' : undefined;
  const interrupt = foe.chargeMs > 0 && !foe.tacticalAttack?.retaliation &&
    (hand || (early && (thrust || tool !== 'knife')));
  const counter = !!foe.whiffOpen && !!foe.recoveryMs;
  return { tool, zone, interrupt, counter, defense };
}

export function duelHitTitle(
  hit: ReturnType<typeof duelContact>, interrupted: boolean, broken: boolean, part?: Part,
) {
  const contact = hit.zone === 'haft' ? '斧柄' : hit.zone === 'edge' ? '斧刃'
    : part === 'hand' ? '刺手' : part === 'legs' ? '刺腿' : part === 'head' ? '要害'
    : hit.tool === 'fist' ? '拳击' : hit.tool === 'knife' ? '直刺' : hit.tool === 'pipe' ? '钢管' : '斧劈';
  if (hit.defense === 'parry') return '被精防';
  if (hit.defense === 'block') return broken ? '架防崩溃' : '被格挡';
  if (hit.defense === 'break') return broken ? '破防失衡' : '击破架防';
  if (hit.defense === 'low') return broken ? '刺腿破势' : '绕防刺腿';
  if (hit.defense === 'braced') return broken ? '反击被打断' : '敌人硬扛';
  if (hit.counter) return contact + '反击';
  if (interrupted) return contact + '打断';
  if (broken) return contact + '破势';
  if (part === 'legs') return '刺腿减速';
  if (part === 'head') return '命中要害';
  return contact + '命中';
}

/** Modify the physical contact, leaving costs, protection and HP rounding to the arena. */
export function duelStrike(
  strike: Strike, hit: ReturnType<typeof duelContact>, part?: Part,
): Strike {
  const { zone, counter, defense } = hit;
  if (defense === 'block' || defense === 'parry') {
    const parry = defense === 'parry';
    return { ...strike, damage: 0, push: 0, stance: parry ? 0 : Math.round(strike.stance * .18),
      hitstopMs: parry ? 86 : 48 };
  }
  const force = zone === 'haft' ? .36 : zone === 'edge' ? 1.15 : part === 'head' ? 1.65 : 1;
  const stance = zone === 'haft' ? .5 : part === 'legs' ? 2 : part === 'hand' ? 1.4 : 1;
  const braced = defense === 'braced';
  return {
    ...strike,
    damage: Math.round(strike.damage * force * (counter ? 1.35 : braced ? .45 : 1)),
    stance: Math.round(strike.stance * stance * (counter ? 1.25 : braced ? .1 : 1)),
    push: zone === 'haft' ? .55 : strike.push,
    hitstopMs: zone === 'haft' ? 44 : Math.min(120, strike.hitstopMs + (counter || zone === 'edge' ? 12 : 0)),
  };
}
