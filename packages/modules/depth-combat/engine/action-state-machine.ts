/**
 * Data-driven player weapon & melee action state machine.
 *
 * Design references (clean-room TypeScript implementation of mechanics only):
 * - Wolfenstein 3D (attackinfo table): explicit per-phase durations and single-trigger action frame.
 * - DOOM (p_pspr.c / info.c): A_Lower / A_Raise switch cadence, A_WeaponReady, A_ReFire.
 * - Daggerfall Unity (FPSWeapon.cs / WeaponManager.cs): windup -> single strike frame -> recovery.
 * - Barony (acthudweapon.cpp): mutual constraints across light, heavy charge, guard, and stamina.
 */

import type { MeleeProfile } from '../../../schema/corridor-fps.ts';
import type { CombatTimelineRecorder } from './combat-timeline.ts';
import { FIXED_STEP_MS } from './combat-clock.ts';

export type PlayerActionPhase =
  | 'idle'
  | 'lower'
  | 'raise'
  | 'windup'
  | 'strike'
  | 'cycle'
  | 'recovery_locked'
  | 'recovery_open'
  | 'melee_charge'
  | 'reload'
  | 'guard'
  | 'interaction';

export type MeleeToolKind = MeleeProfile['kind'] | 'fist';
export type MeleeSwingKind = 'light' | 'thrust' | 'quick_knife';

export interface MeleeTimingSpec {
  /** Anticipation frames before the single contact settlement tick (ms). */
  windupMs: number;
  /** Duration of the active strike contact beat (ms, settles exactly once on entry). */
  strikeMs: number;
  /** Non-cancellable recovery immediately after contact (ms, blocks guard/dodge). */
  defenseLockMs: number;
  /** Total post-contact recovery duration (ms, includes defenseLockMs). */
  recoveryTotalMs: number;
}

/**
 * Compact crisp windup table (Option A):
 * Preserves existing total cycle durations (e.g. knife 300/420, pipe 480/700, axe 560/850 ms)
 * while splitting each swing into explicit windup -> single strike -> locked/open recovery.
 */
export const MELEE_TIMING_TABLE: Readonly<
  Record<MeleeToolKind, Readonly<Record<MeleeSwingKind, MeleeTimingSpec>>>
> = {
  knife: {
    light: { windupMs: 60, strikeMs: 10, defenseLockMs: 40, recoveryTotalMs: 240 },
    thrust: { windupMs: 70, strikeMs: 10, defenseLockMs: 80, recoveryTotalMs: 350 },
    quick_knife: { windupMs: 50, strikeMs: 10, defenseLockMs: 40, recoveryTotalMs: 220 },
  },
  pipe: {
    light: { windupMs: 90, strikeMs: 10, defenseLockMs: 80, recoveryTotalMs: 390 },
    thrust: { windupMs: 110, strikeMs: 10, defenseLockMs: 140, recoveryTotalMs: 590 },
    quick_knife: { windupMs: 80, strikeMs: 10, defenseLockMs: 70, recoveryTotalMs: 350 },
  },
  axe: {
    light: { windupMs: 110, strikeMs: 10, defenseLockMs: 90, recoveryTotalMs: 450 },
    thrust: { windupMs: 130, strikeMs: 10, defenseLockMs: 170, recoveryTotalMs: 720 },
    quick_knife: { windupMs: 90, strikeMs: 10, defenseLockMs: 90, recoveryTotalMs: 410 },
  },
  fist: {
    light: { windupMs: 50, strikeMs: 10, defenseLockMs: 0, recoveryTotalMs: 250 },
    thrust: { windupMs: 50, strikeMs: 10, defenseLockMs: 0, recoveryTotalMs: 250 },
    quick_knife: { windupMs: 50, strikeMs: 10, defenseLockMs: 0, recoveryTotalMs: 250 },
  },
};

export const RANGED_SWITCH_TIMING = {
  lowerMs: 70,
  raiseMs: 100,
} as const;

export const INPUT_BUFFER_WINDOW_MS = 160;

export type BufferedInputKind =
  | 'melee_light'
  | 'quick_knife'
  | 'ranged_fire'
  | 'reload'
  | 'guard'
  | 'slot_switch';

export interface BufferedCommand {
  kind: BufferedInputKind;
  slotIndex?: number;
  queuedAtMs: number;
  expiresAtMs: number;
}

export interface ActivePlayerAction {
  actionId: number;
  kind: 'melee' | 'ranged' | 'reload' | 'switch' | 'guard' | 'interaction';
  swingKind?: MeleeSwingKind;
  toolKind?: MeleeToolKind;
  chargePower?: number;
  chargeCost?: number;
  staminaPaid?: number;
  returnSlotIndex?: number;
  pendingSlotIndex?: number;
  settled: boolean;
  startedAtMs: number;
  windupMs: number;
  strikeMs: number;
  defenseLockMs: number;
  recoveryTotalMs: number;
  reloadDurationMs?: number;
  fireIntervalMs?: number;
  cycleDelayMs?: number;
  cycleTriggered?: boolean;
  interactionKind?: 'kick' | 'finish' | 'grab' | 'escape';
  label: string;
}

export interface PlayerActionSnapshot {
  phase: PlayerActionPhase;
  phaseElapsedMs: number;
  phaseDurationMs: number;
  phaseProgress: number;
  actionId: number | null;
  actionKind: ActivePlayerAction['kind'] | null;
  swingKind: MeleeSwingKind | null;
  toolKind: MeleeToolKind | null;
  settled: boolean;
  defenseLocked: boolean;
  recovering: boolean;
  reloading: boolean;
  reloadRemainingMs: number;
  reloadDurationMs: number;
  fireCooldownMs: number;
  canRaiseWeapon: boolean;
  canGuard: boolean;
  canDodge: boolean;
  buffered: BufferedInputKind | null;
  label: string;
}

export interface ActionStepHooks {
  onMeleeStrike: (action: ActivePlayerAction) => void;
  onReloadComplete: (action: ActivePlayerAction) => void;
  onSlotSwap: (targetSlotIndex: number, action: ActivePlayerAction) => void;
  onRangedCycleBeat?: (action: ActivePlayerAction) => void;
  onConsumeBuffer?: (cmd: BufferedCommand) => boolean;
}

export class PlayerActionMachine {
  phase: PlayerActionPhase = 'idle';
  phaseElapsedMs = 0;
  phaseDurationMs = 0;
  active: ActivePlayerAction | null = null;
  buffered: BufferedCommand | null = null;
  fireCooldownMs = 0;
  private nextActionId = 1;
  private readonly timeline?: CombatTimelineRecorder;

  constructor(timeline?: CombatTimelineRecorder) {
    this.timeline = timeline;
  }

  reset(): void {
    this.phase = 'idle';
    this.phaseElapsedMs = 0;
    this.phaseDurationMs = 0;
    this.active = null;
    this.buffered = null;
    this.fireCooldownMs = 0;
    this.nextActionId = 1;
  }

  allocateActionId(): number {
    return this.nextActionId++;
  }

  private setPhase(
    next: PlayerActionPhase,
    durationMs: number,
    simTimeMs: number,
    detail: string,
  ): void {
    this.phase = next;
    this.phaseElapsedMs = 0;
    this.phaseDurationMs = Math.max(0, durationMs);
    this.timeline?.record({
      tick: Math.round(simTimeMs / FIXED_STEP_MS),
      timeMs: simTimeMs,
      actor: 'player',
      channel: 'state',
      phase: next,
      actionId: this.active?.actionId,
      settled: this.active?.settled,
      detail,
    });
  }

  get defenseLocked(): boolean {
    if (this.phase === 'windup' || this.phase === 'strike' || this.phase === 'recovery_locked') {
      return (this.active?.defenseLockMs ?? 0) > 0 || this.phase === 'windup' || this.phase === 'strike';
    }
    return this.phase === 'interaction';
  }

  get isRecoveringMelee(): boolean {
    return (
      this.active?.kind === 'melee' &&
      (this.phase === 'windup' ||
        this.phase === 'strike' ||
        this.phase === 'recovery_locked' ||
        this.phase === 'recovery_open')
    );
  }

  get isReloading(): boolean {
    return this.phase === 'reload' && this.active?.kind === 'reload';
  }

  get isSwitching(): boolean {
    return this.phase === 'lower' || this.phase === 'raise';
  }

  get canRaiseWeapon(): boolean {
    return this.phase === 'idle' || this.phase === 'cycle';
  }

  get canStartGuard(): boolean {
    return (
      this.phase === 'idle' ||
      this.phase === 'recovery_open' ||
      this.phase === 'reload' ||
      this.phase === 'cycle' ||
      this.phase === 'melee_charge' ||
      this.phase === 'lower' ||
      this.phase === 'raise'
    );
  }

  get meleeReturnProgress(): number {
    if (!this.active || this.active.kind !== 'melee') return 1;
    if (this.phase === 'windup' || this.phase === 'strike' || this.phase === 'recovery_locked') return 0;
    if (this.phase === 'recovery_open') {
      return this.phaseDurationMs > 0
        ? Math.min(1, this.phaseElapsedMs / this.phaseDurationMs)
        : 1;
    }
    return 1;
  }

  /** Pure-logic input buffer (independent of reducedMotion or visual hitstop). */
  queueBuffer(
    kind: BufferedInputKind,
    simTimeMs: number,
    slotIndex?: number,
    windowMs = INPUT_BUFFER_WINDOW_MS,
  ): void {
    this.buffered = {
      kind,
      slotIndex,
      queuedAtMs: simTimeMs,
      expiresAtMs: simTimeMs + windowMs,
    };
    this.timeline?.record({
      tick: Math.round(simTimeMs / FIXED_STEP_MS),
      timeMs: simTimeMs,
      actor: 'player',
      channel: 'buffer',
      phase: 'queued',
      actionId: this.active?.actionId,
      detail: `${kind}${slotIndex !== undefined ? `[${slotIndex}]` : ''} (exp ${simTimeMs + windowMs}ms)`,
    });
  }

  clearBuffer(simTimeMs?: number, reason?: string): void {
    if (!this.buffered) return;
    const dropped = this.buffered.kind;
    this.buffered = null;
    if (simTimeMs !== undefined && reason) {
      this.timeline?.record({
        tick: Math.round(simTimeMs / FIXED_STEP_MS),
        timeMs: simTimeMs,
        actor: 'player',
        channel: 'buffer',
        phase: 'cleared',
        detail: `${dropped} cleared: ${reason}`,
      });
    }
  }

  /** Starts a melee swing (light / charged heavy / formal V quick-knife) into windup. */
  beginMeleeSwing(opts: {
    swingKind: MeleeSwingKind;
    toolKind: MeleeToolKind;
    simTimeMs: number;
    chargePower?: number;
    chargeCost?: number;
    staminaPaid?: number;
    returnSlotIndex?: number;
    timingOverride?: Partial<MeleeTimingSpec>;
  }): ActivePlayerAction {
    const base = MELEE_TIMING_TABLE[opts.toolKind][opts.swingKind];
    const timing: MeleeTimingSpec = {
      windupMs: opts.timingOverride?.windupMs ?? base.windupMs,
      strikeMs: opts.timingOverride?.strikeMs ?? base.strikeMs,
      defenseLockMs: opts.timingOverride?.defenseLockMs ?? base.defenseLockMs,
      recoveryTotalMs: opts.timingOverride?.recoveryTotalMs ?? base.recoveryTotalMs,
    };
    const action: ActivePlayerAction = {
      actionId: this.allocateActionId(),
      kind: 'melee',
      swingKind: opts.swingKind,
      toolKind: opts.toolKind,
      chargePower: opts.chargePower,
      chargeCost: opts.chargeCost,
      staminaPaid: opts.staminaPaid,
      returnSlotIndex: opts.returnSlotIndex,
      settled: false,
      startedAtMs: opts.simTimeMs,
      ...timing,
      label: `${opts.toolKind}:${opts.swingKind}`,
    };
    this.active = action;
    this.setPhase('windup', timing.windupMs, opts.simTimeMs, `start ${action.label}`);
    return action;
  }

  beginMeleeCharge(toolKind: MeleeToolKind, simTimeMs: number): void {
    this.clearBuffer(simTimeMs, 'melee_charge');
    this.active = {
      actionId: this.allocateActionId(),
      kind: 'melee',
      swingKind: 'thrust',
      toolKind,
      settled: false,
      startedAtMs: simTimeMs,
      windupMs: 0,
      strikeMs: 0,
      defenseLockMs: 0,
      recoveryTotalMs: 0,
      label: `${toolKind}:charge`,
    };
    this.setPhase('melee_charge', 800, simTimeMs, `charging ${toolKind}`);
  }

  /** Commits a ranged shot with single-settlement guarantee and exact mechanical cycle interval. */
  commitRangedShot(opts: {
    weaponId: string;
    fireIntervalMs: number;
    cycleDelayMs: number;
    simTimeMs: number;
  }): ActivePlayerAction {
    const interval = Math.max(FIXED_STEP_MS, Math.round(opts.fireIntervalMs / FIXED_STEP_MS) * FIXED_STEP_MS);
    const action: ActivePlayerAction = {
      actionId: this.allocateActionId(),
      kind: 'ranged',
      settled: true,
      startedAtMs: opts.simTimeMs,
      windupMs: 0,
      strikeMs: FIXED_STEP_MS,
      defenseLockMs: 0,
      recoveryTotalMs: interval,
      fireIntervalMs: interval,
      cycleDelayMs: opts.cycleDelayMs,
      cycleTriggered: false,
      label: `fire:${opts.weaponId}`,
    };
    this.active = action;
    this.fireCooldownMs = interval;
    this.timeline?.record({
      tick: Math.round(opts.simTimeMs / FIXED_STEP_MS),
      timeMs: opts.simTimeMs,
      actor: 'player',
      channel: 'strike',
      phase: 'strike',
      actionId: action.actionId,
      settled: true,
      detail: `${opts.weaponId} shot settled (cd=${interval}ms)`,
    });
    this.setPhase('cycle', interval, opts.simTimeMs, `cycle ${opts.weaponId}`);
    return action;
  }

  beginReload(weaponId: string, durationMs: number, simTimeMs: number): ActivePlayerAction {
    const snapped = Math.max(FIXED_STEP_MS, Math.round(durationMs / FIXED_STEP_MS) * FIXED_STEP_MS);
    const action: ActivePlayerAction = {
      actionId: this.allocateActionId(),
      kind: 'reload',
      settled: false,
      startedAtMs: simTimeMs,
      windupMs: 0,
      strikeMs: 0,
      defenseLockMs: 0,
      recoveryTotalMs: 0,
      reloadDurationMs: snapped,
      label: `reload:${weaponId}`,
    };
    this.active = action;
    this.setPhase('reload', snapped, simTimeMs, `reload ${weaponId} (${snapped}ms)`);
    return action;
  }

  beginSlotSwitch(targetSlotIndex: number, simTimeMs: number, instant = false): ActivePlayerAction {
    const action: ActivePlayerAction = {
      actionId: this.allocateActionId(),
      kind: 'switch',
      pendingSlotIndex: targetSlotIndex,
      settled: false,
      startedAtMs: simTimeMs,
      windupMs: instant ? 0 : RANGED_SWITCH_TIMING.lowerMs,
      strikeMs: 0,
      defenseLockMs: 0,
      recoveryTotalMs: instant ? 0 : RANGED_SWITCH_TIMING.raiseMs,
      label: `switch->slot${targetSlotIndex}`,
    };
    this.active = action;
    this.clearBuffer(simTimeMs, 'slot_switch');
    if (instant) {
      action.settled = true;
      this.setPhase('idle', 0, simTimeMs, `instant switch slot ${targetSlotIndex}`);
      return action;
    }
    this.setPhase('lower', RANGED_SWITCH_TIMING.lowerMs, simTimeMs, `lower for slot ${targetSlotIndex}`);
    return action;
  }

  enterGuard(simTimeMs: number): void {
    this.clearBuffer(simTimeMs, 'guard');
    this.active = {
      actionId: this.allocateActionId(),
      kind: 'guard',
      settled: false,
      startedAtMs: simTimeMs,
      windupMs: 0,
      strikeMs: 0,
      defenseLockMs: 0,
      recoveryTotalMs: 0,
      label: 'guard',
    };
    this.setPhase('guard', 0, simTimeMs, 'raise guard');
  }

  exitGuard(simTimeMs: number, reason = 'release'): void {
    if (this.phase !== 'guard') return;
    this.active = null;
    this.setPhase('idle', 0, simTimeMs, `exit guard (${reason})`);
  }

  enterInteraction(
    kind: 'kick' | 'finish' | 'grab' | 'escape',
    durationMs: number,
    simTimeMs: number,
  ): ActivePlayerAction {
    this.clearBuffer(simTimeMs, `interaction:${kind}`);
    const action: ActivePlayerAction = {
      actionId: this.allocateActionId(),
      kind: 'interaction',
      interactionKind: kind,
      settled: false,
      startedAtMs: simTimeMs,
      windupMs: 0,
      strikeMs: 0,
      defenseLockMs: durationMs,
      recoveryTotalMs: durationMs,
      label: `interaction:${kind}`,
    };
    this.active = action;
    this.setPhase('interaction', durationMs, simTimeMs, `interaction ${kind}`);
    return action;
  }

  exitInteraction(simTimeMs: number): void {
    if (this.phase !== 'interaction') return;
    this.active = null;
    this.setPhase('idle', 0, simTimeMs, 'interaction complete');
  }

  interruptToIdle(reason: string, simTimeMs: number): void {
    const prev = this.phase;
    const prevId = this.active?.actionId;
    if (prev !== 'idle') {
      this.timeline?.record({
        tick: Math.round(simTimeMs / FIXED_STEP_MS),
        timeMs: simTimeMs,
        actor: 'player',
        channel: 'interrupt',
        phase: prev,
        actionId: prevId,
        detail: `interrupted: ${reason}`,
      });
    }
    this.active = null;
    this.phase = 'idle';
    this.phaseElapsedMs = 0;
    this.phaseDurationMs = 0;
  }

  stepTick(stepMs: number, simTimeMs: number, hooks: ActionStepHooks): void {
    if (this.fireCooldownMs > 0) {
      this.fireCooldownMs = Math.max(0, this.fireCooldownMs - stepMs);
    }

    if (this.buffered && simTimeMs > this.buffered.expiresAtMs) {
      this.clearBuffer(simTimeMs, 'expired');
    }

    const act = this.active;
    if (this.phase === 'windup' && act?.kind === 'melee') {
      this.phaseElapsedMs += stepMs;
      if (this.phaseElapsedMs >= this.phaseDurationMs) {
        this.setPhase('strike', act.strikeMs, simTimeMs, `contact ${act.label}`);
        // Single-settlement guard: strictly once per actionId.
        if (!act.settled) {
          act.settled = true;
          this.timeline?.record({
            tick: Math.round(simTimeMs / FIXED_STEP_MS),
            timeMs: simTimeMs,
            actor: 'player',
            channel: 'strike',
            phase: 'strike',
            actionId: act.actionId,
            settled: true,
            detail: `settle ${act.label}`,
          });
          hooks.onMeleeStrike(act);
        }
        // Transition out of the instantaneous contact beat into locked or open recovery.
        const lockedMs = Math.min(act.recoveryTotalMs, act.defenseLockMs);
        if (lockedMs > 0) {
          this.setPhase('recovery_locked', lockedMs, simTimeMs, `defenseLock ${lockedMs}ms`);
        } else {
          const openMs = Math.max(0, act.recoveryTotalMs - lockedMs);
          if (openMs > 0) {
            this.setPhase('recovery_open', openMs, simTimeMs, `recoveryOpen ${openMs}ms`);
          } else {
            this.active = null;
            this.setPhase('idle', 0, simTimeMs, 'swing complete');
          }
        }
      }
    } else if (this.phase === 'recovery_locked' && act?.kind === 'melee') {
      this.phaseElapsedMs += stepMs;
      if (this.phaseElapsedMs >= this.phaseDurationMs) {
        const openMs = Math.max(0, act.recoveryTotalMs - act.defenseLockMs);
        if (openMs > 0) {
          this.setPhase('recovery_open', openMs, simTimeMs, `unlock defense (${openMs}ms left)`);
        } else {
          this.active = null;
          this.setPhase('idle', 0, simTimeMs, 'melee ready');
        }
      }
    } else if (this.phase === 'recovery_open' && act?.kind === 'melee') {
      this.phaseElapsedMs += stepMs;
      if (this.phaseElapsedMs >= this.phaseDurationMs) {
        this.active = null;
        this.setPhase('idle', 0, simTimeMs, 'melee ready');
      }
    } else if (this.phase === 'cycle' && act?.kind === 'ranged') {
      this.phaseElapsedMs += stepMs;
      if (
        !act.cycleTriggered &&
        act.cycleDelayMs &&
        act.cycleDelayMs > 0 &&
        this.phaseElapsedMs >= act.cycleDelayMs
      ) {
        act.cycleTriggered = true;
        hooks.onRangedCycleBeat?.(act);
      }
      if (this.phaseElapsedMs >= this.phaseDurationMs) {
        this.active = null;
        this.setPhase('idle', 0, simTimeMs, 'weapon ready');
      }
    } else if (this.phase === 'reload' && act?.kind === 'reload') {
      this.phaseElapsedMs += stepMs;
      if (this.phaseElapsedMs >= this.phaseDurationMs) {
        if (!act.settled) {
          act.settled = true;
          this.timeline?.record({
            tick: Math.round(simTimeMs / FIXED_STEP_MS),
            timeMs: simTimeMs,
            actor: 'player',
            channel: 'resource',
            phase: 'reload_complete',
            actionId: act.actionId,
            settled: true,
            detail: `${act.label} complete`,
          });
          hooks.onReloadComplete(act);
        }
        this.active = null;
        this.setPhase('idle', 0, simTimeMs, 'reload ready');
      }
    } else if (this.phase === 'lower' && act?.kind === 'switch') {
      this.phaseElapsedMs += stepMs;
      if (this.phaseElapsedMs >= this.phaseDurationMs) {
        if (!act.settled && act.pendingSlotIndex !== undefined) {
          act.settled = true;
          hooks.onSlotSwap(act.pendingSlotIndex, act);
        }
        this.setPhase('raise', RANGED_SWITCH_TIMING.raiseMs, simTimeMs, `raise slot ${act.pendingSlotIndex}`);
      }
    } else if (this.phase === 'raise' && act?.kind === 'switch') {
      this.phaseElapsedMs += stepMs;
      if (this.phaseElapsedMs >= this.phaseDurationMs) {
        this.active = null;
        this.setPhase('idle', 0, simTimeMs, 'raise complete');
      }
    } else if (this.phase === 'melee_charge') {
      this.phaseElapsedMs += stepMs;
    }

    // Consume buffered input deterministically once a legal phase is entered.
    if (this.buffered && hooks.onConsumeBuffer) {
      const cmd = this.buffered;
      const curPhase: PlayerActionPhase = this.phase;
      const canConsume =
        curPhase === 'idle' ||
        (cmd.kind === 'guard' && this.canStartGuard) ||
        (cmd.kind === 'quick_knife' && (curPhase === 'cycle' || curPhase === 'reload')) ||
        (cmd.kind === 'slot_switch' && (curPhase === 'cycle' || curPhase === 'recovery_open'));
      if (canConsume) {
        this.buffered = null;
        const accepted = hooks.onConsumeBuffer(cmd);
        if (accepted) {
          this.timeline?.record({
            tick: Math.round(simTimeMs / FIXED_STEP_MS),
            timeMs: simTimeMs,
            actor: 'player',
            channel: 'buffer',
            phase: 'consumed',
            actionId: this.active?.actionId,
            detail: `${cmd.kind} consumed after ${simTimeMs - cmd.queuedAtMs}ms`,
          });
        }
      }
    }
  }

  snapshot(): PlayerActionSnapshot {
    const reloadDur = this.isReloading ? (this.active?.reloadDurationMs ?? this.phaseDurationMs) : 0;
    const reloadRem = this.isReloading ? Math.max(0, reloadDur - this.phaseElapsedMs) : 0;
    return {
      phase: this.phase,
      phaseElapsedMs: this.phaseElapsedMs,
      phaseDurationMs: this.phaseDurationMs,
      phaseProgress:
        this.phaseDurationMs > 0 ? Math.min(1, this.phaseElapsedMs / this.phaseDurationMs) : 0,
      actionId: this.active?.actionId ?? null,
      actionKind: this.active?.kind ?? null,
      swingKind: this.active?.swingKind ?? null,
      toolKind: this.active?.toolKind ?? null,
      settled: this.active?.settled ?? false,
      defenseLocked: this.defenseLocked,
      recovering: this.isRecoveringMelee,
      reloading: this.isReloading,
      reloadRemainingMs: reloadRem,
      reloadDurationMs: reloadDur,
      fireCooldownMs: this.fireCooldownMs,
      canRaiseWeapon: this.canRaiseWeapon,
      canGuard: this.canStartGuard,
      canDodge: !this.defenseLocked,
      buffered: this.buffered?.kind ?? null,
      label: this.active?.label ?? 'idle',
    };
  }
}
