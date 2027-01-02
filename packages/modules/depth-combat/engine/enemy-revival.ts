import type { ArenaEnemy, ArenaEnemySpec } from './fps-arena-types.ts';

/** Per-spawn rules. Only a committed eye hit can arm a single second life. */
export interface RevivalRule {
  chance: number;
  fallMs: number;
  splitMs: number;
  riseMs: number;
  next: ArenaEnemySpec;
  sweep: { width: number; reach: number; step: number; windupMs: number; restMs: number };
}

export type EyeSide = 'left' | 'right';
export interface RevivalState {
  rule: RevivalRule;
  phase: 'standing' | 'fallen' | 'split' | 'risen' | 'defeated';
  since: number;
  eye?: EyeSide;
  torn?: boolean;
  willRise?: boolean;
  fallYaw?: number;
  contact?: { at: number; guarded: boolean };
}

export function markFace(state: RevivalState, eye?: EyeSide) {
  if (state.phase !== 'standing') return;
  if (eye) state.eye ??= eye;
  else state.torn = true;
}

// Dead enemies cannot take hits. Keep the room live through the fall, even
// when the shot that marked the eye was the last hit. No timer outside combat.
export function settleFall(foe: ArenaEnemy, now: number, rng: () => number, hpScale: number, playerX = 0) {
  const s = foe.revival!;
  const { chance, fallMs, splitMs, riseMs, next } = s.rule;
  if (s.phase === 'standing' || s.phase === 'risen') {
    s.fallYaw = Math.atan2(playerX - (foe.lanePosition ?? 0), Math.max(.1, foe.visualDistance));
    s.contact = undefined;
  }
  if (s.phase === 'risen') {
    s.phase = 'defeated';
    s.since = now;
  }
  if (s.phase === 'defeated') return now - s.since < 780;
  if (s.phase === 'standing') {
    s.phase = 'fallen';
    s.since = now;
    s.willRise = !!s.eye && (chance >= 1 || (chance > 0 && rng() < chance));
  }
  if (s.phase === 'fallen') {
    if (now - s.since < fallMs) return true;
    if (!s.willRise) return false;
    s.phase = 'split';
    s.since += fallMs;
  }
  if (now - s.since < splitMs) return true;
  s.phase = 'risen';
  s.since += splitMs;
  // Preserve the spawn identity, position and the player's resources. No
  // old stagger, pending finisher or defense may carry into the new attack.
  const maxHp = Math.max(1, Math.round(next.maxHp * hpScale));
  Object.assign(foe, {
    spec: { ...next, maxHp }, hp: maxHp, stance: next.maxStance,
    restMs: riseMs, aiState: 'approach', chargeMs: 0, defended: null,
    downMs: 0, stunMs: 0, winceMs: 0, winceGuardMs: 0, proneMs: 0, getupMs: 0,
    recoveryMs: 0, counterWindowMs: 0, grabMissMs: 0, contactMs: 0, parriedMs: 0,
    tacticalAttack: undefined, contactSwing: undefined, staggerKind: undefined,
    walkPhase: 0, walkWeight: 0, attackIndex: 0, slowMs: 0, legStagger: 0,
    recentHitPart: undefined, recentMeleeTool: undefined, recentHitMs: 0,
    hitFlash: 0, decals: [], visibleMs: 0, glintFired: false,
  } satisfies Partial<ArenaEnemy>);
  return true;
}
