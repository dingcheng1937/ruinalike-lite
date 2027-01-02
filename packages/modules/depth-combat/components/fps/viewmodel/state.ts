import type { FpsArenaEngine } from '../../../engine/fps-arena-engine.ts';
import { MELEE } from '../../../engine/melee.ts';
import { resolveWeaponRig } from './rig-catalog.ts';
import type { StanceMode, ViewmodelAction } from './types.ts';

/**
 * Determine the active weapon/item key shown by the first-person viewmodel.
 */
export function resolveActiveViewmodelWeapon(a: FpsArenaEngine): string {
  if (a.activeSlot.kind === 'heal') return 'herb';
  if (a.unarmed && a.activeWeapon.paradigm === 'melee') return 'unarmed';
  return a.activeWeapon.id;
}

/**
 * Resolve the canonical 5-state stance mode from the engine & weapon catalog.
 * Priority: override (grab/interaction) > dual (paired gun+knife) > catalog stance.
 */
export function resolveStance(a: FpsArenaEngine): StanceMode {
  if (a.grabbedByUid || a.interaction) return 'override';
  if (a.paired) return 'dual';
  const weapon = resolveActiveViewmodelWeapon(a);
  if (weapon === 'unarmed') return 'unarmed';
  return resolveWeaponRig(weapon).stance;
}

/**
 * Extract a strictly prioritized, read-only action snapshot from the 100 Hz combat clock.
 * A buffered input, an interrupted charge, or a completed action must never invent a pose.
 */
export function extractViewmodelAction(a: FpsArenaEngine): ViewmodelAction {
  if (a.grabbedByUid) return { kind: 'override', reason: 'grab' };
  if (a.interaction) {
    return { kind: 'override', reason: 'interaction', interactionKind: a.interaction.kind };
  }
  const action = a.playerAction.active;
  const { phase, phaseElapsedMs, phaseDurationMs } = a.playerAction;
  const progress = phaseDurationMs ? Math.min(1, phaseElapsedMs / phaseDurationMs) : 0;
  const weapon = resolveActiveViewmodelWeapon(a);

  if (a.tactical?.guardHeld) {
    return {
      kind: 'guard',
      weapon,
      age: action?.kind === 'guard' ? a.elapsedMs - action.startedAtMs : 100,
    };
  }
  if (phase === 'lower' || phase === 'raise') {
    return { kind: 'switch', weapon, lowered: phase === 'lower' ? progress : 1 - progress };
  }
  if (phase === 'reload') return { kind: 'reload', weapon, progress };
  if (phase === 'melee_charge') {
    return { kind: 'charge', weapon, progress: a.meleeCharge?.progress ?? 0 };
  }
  if (action?.kind === 'melee') {
    const heavy = action.swingKind === 'thrust';
    const tool = action.toolKind;
    if (phase === 'windup') {
      const lift = heavy
        ? (MELEE.minMs + (action.chargePower ?? 1) * (MELEE.fullMs - MELEE.minMs)) / MELEE.fullMs
        : 0;
      return { kind: 'windup', weapon, tool, heavy, progress, lift };
    }
    if (action.settled) {
      const contactMs = phaseElapsedMs + (phase === 'recovery_open' ? action.defenseLockMs : 0);
      return {
        kind: 'swing',
        weapon,
        tool,
        heavy,
        contactMs,
        progress: Math.min(1, contactMs / Math.max(1, action.recoveryTotalMs)),
      };
    }
  }
  if (phase === 'cycle') return { kind: 'cycle', weapon, age: phaseElapsedMs };
  return { kind: 'ready', weapon };
}

export type ActiveViewmodelAction = Exclude<ViewmodelAction, { kind: 'override' }>;
