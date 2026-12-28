/**
 * Fixed-timestep deterministic combat clock inspired by Glenn Fiedler's "Fix Your Timestep!".
 *
 * Uses exact integer 10 ms ticks (100 Hz) so all combat windows (50/60/90/100/150/220/260/410 ms)
 * align with zero floating-point drift across 30/60/120/144 FPS or jittery render loops.
 */

export const FIXED_STEP_MS = 10;
export const FIXED_STEP_SEC = FIXED_STEP_MS / 1000;
export const MAX_FRAME_MS = 250;

export interface ClockAdvanceResult {
  steps: number;
  alpha: number;
  simTimeMs: number;
  tickIndex: number;
}

export interface ClockSnapshot {
  tickIndex: number;
  simTimeMs: number;
  accumulatorMs: number;
  alpha: number;
  fixedStepMs: number;
  lastRenderFrameMs: number;
}

export class CombatClock {
  tickIndex = 0;
  accumulatorMs = 0;
  lastRenderFrameMs = 0;

  get simTimeMs(): number {
    return this.tickIndex * FIXED_STEP_MS;
  }

  get alpha(): number {
    return Math.max(0, Math.min(1, this.accumulatorMs / FIXED_STEP_MS));
  }

  reset(): void {
    this.tickIndex = 0;
    this.accumulatorMs = 0;
    this.lastRenderFrameMs = 0;
  }

  /**
   * Consumes clamped render frame time in fixed 10 ms simulation steps.
   * Identical logical inputs produce identical step counts and simulation times
   * regardless of whether the host renders at 30, 60, 120, or 144 FPS.
   */
  advance(
    rawFrameMs: number,
    onFixedTick: (tickIndex: number, stepMs: number, simTimeMs: number) => void,
  ): ClockAdvanceResult {
    const safeFrameMs = Number.isFinite(rawFrameMs) && rawFrameMs > 0
      ? Math.min(MAX_FRAME_MS, rawFrameMs)
      : 0;
    this.lastRenderFrameMs = safeFrameMs;
    this.accumulatorMs += safeFrameMs;

    let steps = 0;
    // Small epsilon absorbs binary float remainder from 1000/60 or 1000/30 sums (e.g. 9.999999999999998).
    while (this.accumulatorMs + 1e-7 >= FIXED_STEP_MS) {
      this.accumulatorMs = Math.max(0, this.accumulatorMs - FIXED_STEP_MS);
      this.tickIndex++;
      steps++;
      onFixedTick(this.tickIndex, FIXED_STEP_MS, this.simTimeMs);
    }

    return {
      steps,
      alpha: this.alpha,
      simTimeMs: this.simTimeMs,
      tickIndex: this.tickIndex,
    };
  }

  snapshot(): ClockSnapshot {
    return {
      tickIndex: this.tickIndex,
      simTimeMs: this.simTimeMs,
      accumulatorMs: Number(this.accumulatorMs.toFixed(3)),
      alpha: Number(this.alpha.toFixed(3)),
      fixedStepMs: FIXED_STEP_MS,
      lastRenderFrameMs: Number(this.lastRenderFrameMs.toFixed(2)),
    };
  }
}
