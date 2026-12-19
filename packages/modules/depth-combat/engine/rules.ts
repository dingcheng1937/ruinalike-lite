import type { DepthWeaponDef, DepthWeaponId } from '../../../schema/combat.ts';
import { DEPTH_TIERS } from './config.ts';

export interface CombatWeaponModifier {
  spreadMult?: number;
  reloadTimeMult?: number;
  dmgMult?: number;
  magBonus?: number;
  focusTimeMult?: number;
}

export interface ReserveCandidate {
  uid: string;
  state: string;
  slot: number;
  depth: number;
}

/** Pure weapon stat resolution with shelf-case modifiers applied. */
export function buildWeaponSpec(
  base: DepthWeaponDef,
  weaponId: DepthWeaponId,
  pistolBaseSpreadPx: number,
  mod: CombatWeaponModifier | undefined,
): DepthWeaponDef {
  const baseSpread = weaponId === 'pistol' ? pistolBaseSpreadPx : base.baseSpreadPx;
  const spreadMult = mod?.spreadMult ?? 1;
  const reloadMult = mod?.reloadTimeMult ?? 1;
  const dmgMult = mod?.dmgMult ?? 1;
  const magBonus = mod?.magBonus ?? 0;
  return {
    ...base,
    dmg: Math.round(base.dmg * dmgMult),
    magSize: base.magSize + magBonus,
    reloadTime: Math.max(0.4, Number((base.reloadTime * reloadMult).toFixed(2))),
    baseSpreadPx: Math.max(2, Number((baseSpread * spreadMult).toFixed(2))),
    focusedSpreadPx: Math.max(1.5, Number((base.focusedSpreadPx * spreadMult).toFixed(2))),
  };
}

export function effectiveFocusTimeSec(
  focusTimeSec: number,
  mod: CombatWeaponModifier | undefined,
): number {
  return Math.max(0.15, focusTimeSec * (mod?.focusTimeMult ?? 1));
}

export function currentSpreadRadiusPx(spec: DepthWeaponDef, focus: number): number {
  if (spec.pellets === 1 && focus >= 0.96) return 0;
  return spec.baseSpreadPx + (spec.focusedSpreadPx - spec.baseSpreadPx) * focus;
}

export function reserveSlot(
  enemies: readonly ReserveCandidate[],
  preferredSlot: number,
  depth: number,
  ignoreUid: string | null,
): number {
  const isOccupied = (slot: number) =>
    enemies.some(
      (enemy) =>
        enemy.uid !== ignoreUid &&
        enemy.state !== 'DEAD' &&
        enemy.state !== 'KNOCKED_DOWN' &&
        enemy.slot === slot &&
        Math.abs(enemy.depth - depth) < 11,
    );
  if (!isOccupied(preferredSlot)) return preferredSlot;
  for (let offset = 1; offset <= 4; offset += 1) {
    const left = preferredSlot - offset;
    const right = preferredSlot + offset;
    if (left >= 0 && !isOccupied(left)) return left;
    if (right <= 4 && !isOccupied(right)) return right;
  }
  return preferredSlot;
}

export function inMeleeReach(
  depth: number,
  lateral: number,
  meleeReach: { depth: number; lateral: number } | undefined,
): boolean {
  return meleeReach
    ? depth <= meleeReach.depth && Math.abs(lateral) <= meleeReach.lateral
    : depth <= DEPTH_TIERS.MELEE_TRIGGER_MAX_DEPTH;
}

export function canParryTarget(params: {
  isSpecialAttack: boolean;
  state: string;
  depth: number;
  strikeX: number;
  playerX: number;
  attackRangeDepth: number;
  useReachRange: boolean;
  covered: boolean;
}): boolean {
  const limit = params.useReachRange ? params.attackRangeDepth : DEPTH_TIERS.CLOSE_MAX + 6;
  return (
    !params.isSpecialAttack &&
    params.state === 'PARRY_WINDOW' &&
    params.depth <= limit &&
    Math.abs(params.strikeX - params.playerX) <= 0.9 &&
    !params.covered
  );
}

export function closestEnemyDepth(enemies: readonly { state: string; depth: number }[]): number {
  let minDepth = 999;
  for (const enemy of enemies) {
    if (enemy.state !== 'DEAD' && enemy.depth < minDepth) minDepth = enemy.depth;
  }
  return minDepth;
}
