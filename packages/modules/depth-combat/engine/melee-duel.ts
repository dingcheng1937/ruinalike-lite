import type { TacticalAttack } from '../../../combat-core/tactical.ts';
import type { MeleeProfile } from '../../../schema/corridor-fps.ts';
import type { MeleeToolKind } from './action-state-machine.ts';
import type { ArenaEnemy, ArenaEvent } from './fps-arena-types.ts';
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
    heavy: { ...AXE.heavy, reach: 2.04, wallReach: 1.93, coneHalfAngleDeg: 26, hitstopMs: 108 },
  },
  pipe: {
    ...PIPE,
    light: { ...PIPE.light, reach: 2.39, wallReach: 2.25, coneHalfAngleDeg: 43, push: .48, hitstopMs: 56 },
    heavy: { ...PIPE.heavy, reach: 2.54, wallReach: 2.4, coneHalfAngleDeg: 35, push: .76, stance: 38, hitstopMs: 88 },
  },
};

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
) {
  const zone: NonNullable<ArenaEvent['duelHit']>['zone'] = tool !== 'axe' ? undefined
    : distance < 1.35 ? 'haft' : distance >= 1.6 ? 'edge' : undefined;
  const hand = tool === 'knife' && part === 'hand';
  const early = foe.aiState !== 'lunge' && !foe.winceGuardMs;
  const interrupt = foe.chargeMs > 0 && (hand || (early && (thrust || tool !== 'knife')));
  const counter = !!foe.whiffOpen && !!foe.recoveryMs;
  return { tool, zone, interrupt, counter };
}

export function duelHitTitle(
  hit: ReturnType<typeof duelContact>, interrupted: boolean, broken: boolean, part?: Part,
) {
  const contact = hit.zone === 'haft' ? '斧柄' : hit.zone === 'edge' ? '斧刃'
    : part === 'hand' ? '刺手' : part === 'legs' ? '刺腿' : part === 'head' ? '要害'
    : hit.tool === 'fist' ? '拳击' : hit.tool === 'knife' ? '直刺' : hit.tool === 'pipe' ? '钢管' : '斧劈';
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
  const { zone, counter } = hit;
  const force = zone === 'haft' ? .36 : zone === 'edge' ? 1.15 : part === 'head' ? 1.65 : 1;
  const stance = zone === 'haft' ? .5 : part === 'legs' ? 2 : part === 'hand' ? 1.4 : 1;
  return {
    ...strike,
    damage: Math.round(strike.damage * force * (counter ? 1.35 : 1)),
    stance: Math.round(strike.stance * stance * (counter ? 1.25 : 1)),
    push: zone === 'haft' ? .55 : strike.push,
    hitstopMs: zone === 'haft' ? 44 : Math.min(120, strike.hitstopMs + (counter || zone === 'edge' ? 12 : 0)),
  };
}
