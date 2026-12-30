/**
 * Explicit enemy action & reaction state machine helpers.
 *
 * Design references (clean-room TypeScript implementation of mechanics only):
 * - DOOM (p_enemy.c / p_inter.c): explicit state transitions and interrupt/pain handling.
 * - Daggerfall Unity (EnemyAttack.cs): attacks settle damage strictly once on the contact beat.
 */

import type { TacticalAttack } from '../../../combat-core/tactical.ts';
import type { ArenaEnemy } from './fps-arena-types.ts';
import type { CombatTimelineRecorder } from './combat-timeline.ts';
import { FIXED_STEP_MS } from './combat-clock.ts';

export type EnemyStateName =
  | NonNullable<ArenaEnemy['aiState']>
  | 'grab_miss'
  | 'dead';

export function transitionEnemyState(
  foe: ArenaEnemy,
  next: EnemyStateName,
  reason: string,
  timeline?: CombatTimelineRecorder,
  simTimeMs = 0,
  durationMs = 0,
): void {
  const prev = foe.aiState ?? 'approach';
  const mapped: ArenaEnemy['aiState'] =
    next === 'dead' ? 'stagger' : next === 'grab_miss' ? 'recovery' : next;
  foe.aiState = mapped;
  foe.actionStateMs = 0;
  foe.actionStateDurationMs = durationMs;

  const cancelsAttack =
    // A hit may send an unswung weapon straight into recovery. Retire its
    // action id and lock now so that ticking recovery cannot resume the swing.
    next === 'recovery' ||
    next === 'wince' ||
    next === 'stagger' ||
    next === 'prone' ||
    next === 'dead' ||
    next === 'approach';
  if (cancelsAttack && (foe.chargeMs > 0 || foe.tacticalAttack)) {
    const interruptedActionId = foe.attackActionId;
    foe.chargeMs = 0;
    foe.tacticalAttack = undefined;
    foe.smashBay = undefined;
    foe.defended = null;
    foe.glintFired = false;
    foe.attackSettled = true;
    timeline?.record({
      tick: Math.round(simTimeMs / FIXED_STEP_MS),
      timeMs: simTimeMs,
      actor: foe.uid,
      channel: 'interrupt',
      phase: next,
      actionId: interruptedActionId,
      hp: foe.hp,
      detail: `${prev}->${next} (${reason})`,
    });
    return;
  }

  if (prev !== mapped || next === 'dead' || next === 'grab_miss') {
    timeline?.record({
      tick: Math.round(simTimeMs / FIXED_STEP_MS),
      timeMs: simTimeMs,
      actor: foe.uid,
      channel: 'enemy',
      phase: next,
      actionId: foe.attackActionId,
      hp: foe.hp,
      detail: `${prev}->${next} (${reason})`,
    });
  }
}

export function beginEnemyAttackWindup(
  foe: ArenaEnemy,
  attack: TacticalAttack | undefined,
  windupMs: number,
  actionId: number,
  timeline?: CombatTimelineRecorder,
  simTimeMs = 0,
): void {
  foe.defended = null;
  foe.glintFired = false;
  foe.tacticalAttack = attack;
  foe.attackActionId = actionId;
  foe.attackSettled = false;
  foe.chargeMs = FIXED_STEP_MS;
  foe.aiState = 'windup';
  foe.actionStateMs = 0;
  foe.actionStateDurationMs = windupMs;

  timeline?.record({
    tick: Math.round(simTimeMs / FIXED_STEP_MS),
    timeMs: simTimeMs,
    actor: foe.uid,
    channel: 'enemy',
    phase: 'windup',
    actionId,
    settled: false,
    hp: foe.hp,
    detail: `${attack?.name ?? (foe.spec.ranged ? 'ranged' : 'melee')} windup ${Math.round(windupMs)}ms`,
  });
}

/**
 * Single-settlement guard for enemy strikes / axe launches.
 * Guarantees one damage or throw evaluation per attack actionId.
 */
export function trySettleEnemyAttack(
  foe: ArenaEnemy,
  timeline?: CombatTimelineRecorder,
  simTimeMs = 0,
  detail = 'contact',
): boolean {
  if (foe.hp <= 0 || foe.attackSettled) return false;
  foe.attackSettled = true;
  timeline?.record({
    tick: Math.round(simTimeMs / FIXED_STEP_MS),
    timeMs: simTimeMs,
    actor: foe.uid,
    channel: 'strike',
    phase: 'lunge_strike',
    actionId: foe.attackActionId,
    settled: true,
    hp: foe.hp,
    detail,
  });
  return true;
}
