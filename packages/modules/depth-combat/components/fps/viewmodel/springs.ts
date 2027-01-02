import type { Anchor2D, SpringHzConfig } from './types.ts';

export const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export function smoothstep(n: number): number {
  const t = clamp01(n);
  return t * t * (3 - 2 * t);
}

/**
 * Closed-form critically damped spring. Frame-rate independent and unconditionally
 * stable; visual-only state never feeds back into gameplay simulation.
 */
export class Spring {
  value: number;
  velocity = 0;

  constructor(initial = 0) {
    this.value = initial;
  }

  advance(goal: number, hz: number, dt: number): number {
    if (dt <= 0 || hz <= 0) return this.value;
    const offset = this.value - goal;
    const k = this.velocity + hz * offset;
    const decay = Math.exp(-hz * dt);
    this.value = goal + (offset + dt * k) * decay;
    this.velocity = (this.velocity - dt * hz * k) * decay;
    return this.value;
  }

  impulse(deltaVelocity: number): void {
    this.velocity += deltaVelocity;
  }

  reset(value = 0): void {
    this.value = value;
    this.velocity = 0;
  }
}

export interface DynamicsStepInput {
  nowMs: number;
  adsProgress: number;
  blockActive: boolean;
  stamina: number;
  moving: boolean;
  bladeReady: boolean;
  shotsFired: number;
  reducedMotion: boolean;
  lookDeltaX?: number;
  lookDeltaY?: number;
  strafeInput?: number;
  springHz?: Partial<SpringHzConfig>;
  recoilImpulse?: number;
}

export interface DynamicsOutput {
  dt: number;
  low: number;
  adsWeight: number;
  adsSmooth: number;
  guardWeight: number;
  fatigue: number;
  readyWeight: number;
  recoil: number;
  flash: number;
  swayX: number;
  swayY: number;
  bobX: number;
  bobY: number;
  breath: number;
}

const DEFAULT_HZ: SpringHzConfig = { ads: 32, recoil: 24, sway: 16 };

/**
 * Six-channel critically damped spring rig for first-person 2D viewmodels:
 * ADS, guard lift, firing recoil, mouse/strafe sway, walk bob, and stamina fatigue.
 */
export class ViewmodelDynamics {
  readonly ads = new Spring();
  readonly guard = new Spring();
  readonly recoil = new Spring();
  readonly swayX = new Spring();
  readonly swayY = new Spring();
  readonly fatigue = new Spring();
  readonly ready = new Spring();

  bobPhase = 0;
  lastTimeMs: number;
  lastShotMs = -Infinity;
  shotsFired: number;
  contact?: Anchor2D;

  constructor(initialTimeMs = 0, initialShots = 0) {
    this.lastTimeMs = initialTimeMs;
    this.shotsFired = initialShots;
  }

  reset(nowMs = 0, shotsFired = 0): void {
    this.ads.reset();
    this.guard.reset();
    this.recoil.reset();
    this.swayX.reset();
    this.swayY.reset();
    this.fatigue.reset();
    this.ready.reset();
    this.bobPhase = 0;
    this.lastTimeMs = nowMs;
    this.lastShotMs = -Infinity;
    this.shotsFired = shotsFired;
    this.contact = undefined;
  }

  step(input: DynamicsStepInput): DynamicsOutput {
    const dt = Math.max(0, Math.min(0.08, (input.nowMs - this.lastTimeMs) / 1000));
    this.lastTimeMs = input.nowMs;

    const hzAds = input.springHz?.ads ?? DEFAULT_HZ.ads;
    const hzRecoil = input.springHz?.recoil ?? DEFAULT_HZ.recoil;
    const hzSway = input.springHz?.sway ?? DEFAULT_HZ.sway;
    const low = input.reducedMotion ? 0 : 1;

    const fatigue = this.fatigue.advance(clamp01(1 - input.stamina / 38), 12, dt);
    const readyWeight = this.ready.advance(input.bladeReady ? 1 : 0, 36, dt);

    if (input.shotsFired !== this.shotsFired) {
      if (input.shotsFired > this.shotsFired) {
        this.lastShotMs = input.nowMs;
        this.recoil.impulse(input.recoilImpulse ?? -1660);
      }
      this.shotsFired = input.shotsFired;
    }

    const recoilRaw = this.recoil.advance(0, hzRecoil, dt);
    const recoil = low ? recoilRaw : 0;
    const flash = low ? 1 - smoothstep((input.nowMs - this.lastShotMs) / 80) : 0;

    const guardRaw = this.guard.advance(input.blockActive ? 1 : 0, input.blockActive ? 56 : 44, dt);
    // An active edge reaches the interception line immediately; a released ordinary guard never lingers.
    const guardWeight = input.blockActive ? Math.max(0.82, guardRaw) : Math.min(0.22, guardRaw);

    const adsGoal = smoothstep(input.adsProgress) * (1 - guardWeight);
    const adsSmooth = this.ads.advance(adsGoal, hzAds, dt);

    const swayGoalX = low ? Math.max(-24, Math.min(24, (input.lookDeltaX ?? 0) * 0.35 + (input.strafeInput ?? 0) * 10)) : 0;
    const swayGoalY = low ? Math.max(-18, Math.min(18, (input.lookDeltaY ?? 0) * 0.25)) : 0;
    const swayRawX = this.swayX.advance(swayGoalX, hzSway, dt);
    const swayRawY = this.swayY.advance(swayGoalY, hzSway, dt);
    const swayX = low ? swayRawX : 0;
    const swayY = low ? swayRawY : 0;

    if (input.moving) this.bobPhase += dt * 16;
    const bobScale = low ? 1 - adsGoal * 0.85 : 0;
    const bobX = input.moving && bobScale ? Math.sin(this.bobPhase * 0.5) * 6 * bobScale : 0;
    const bobY = input.moving && bobScale ? Math.cos(this.bobPhase) * 5 * bobScale : 0;

    const breath = low
      ? (1 - adsGoal) *
        (Math.sin(input.nowMs * 0.0033) * 3.1 +
          (input.moving ? Math.sin(input.nowMs * 0.016) * 5 : 0) +
          Math.sin(input.nowMs * 0.052) * fatigue * 3)
      : 0;

    return {
      dt,
      low,
      adsWeight: adsGoal,
      adsSmooth,
      guardWeight,
      fatigue,
      readyWeight,
      recoil,
      flash,
      swayX,
      swayY,
      bobX,
      bobY,
      breath,
    };
  }
}
