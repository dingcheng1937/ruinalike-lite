import type { FpsArenaEngine } from '../../../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import { MELEE } from '../../../packages/modules/depth-combat/engine/melee.ts';

// Read the real action clock. A buffered input, an interrupted charge, and a completed action
// must not start another animation just because a mouse button was pressed.
export function handMotion(a: FpsArenaEngine) {
  if (a.grabbedByUid || a.interaction) return { kind: 'hidden' } as const;
  const action = a.playerAction.active;
  const { phase, phaseElapsedMs, phaseDurationMs } = a.playerAction;
  const progress = phaseDurationMs ? Math.min(1, phaseElapsedMs / phaseDurationMs) : 0;
  const weapon = a.activeSlot.kind === 'heal' ? 'herb'
    : a.unarmed && a.activeWeapon.paradigm === 'melee' ? 'unarmed' : a.activeWeapon.id;
  if (a.tactical?.guardHeld) {
    return { kind: 'guard', weapon, age: action?.kind === 'guard' ? a.elapsedMs - action.startedAtMs : 100 } as const;
  }
  if (phase === 'lower' || phase === 'raise') {
    return { kind: 'switch', weapon, lowered: phase === 'lower' ? progress : 1 - progress } as const;
  }
  if (phase === 'reload') return { kind: 'reload', weapon, progress } as const;
  if (phase === 'melee_charge') return { kind: 'charge', weapon, progress: a.meleeCharge?.progress ?? 0 } as const;
  if (action?.kind === 'melee') {
    const heavy = action.swingKind === 'thrust';
    const tool = action.toolKind;
    if (phase === 'windup') {
      // The engine saves the affordable power on release. Recover the last visible grip height
      // even if the player let go on the first legal frame or ran out of stamina mid-charge.
      const lift = heavy
        ? (MELEE.minMs + (action.chargePower ?? 1) * (MELEE.fullMs - MELEE.minMs)) / MELEE.fullMs
        : 0;
      return { kind: 'windup', weapon, tool, heavy, progress, lift } as const;
    }
    if (action.settled) {
      const contactMs = phaseElapsedMs + (phase === 'recovery_open' ? action.defenseLockMs : 0);
      return { kind: 'swing', weapon, tool, heavy, contactMs,
        progress: Math.min(1, contactMs / Math.max(1, action.recoveryTotalMs)) } as const;
    }
  }
  if (phase === 'cycle') return { kind: 'cycle', weapon, age: phaseElapsedMs } as const;
  return { kind: 'ready', weapon } as const;
}

export type Motion = Exclude<ReturnType<typeof handMotion>, { kind: 'hidden' }>;
