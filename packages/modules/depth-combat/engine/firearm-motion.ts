import {
  easeOutCubic,
  getAimScreenPos,
  WEAPON_RAISED,
  type FpsAimState,
  type FpsCamera,
  type FpsViewport,
} from './fps-ballistics.ts';
import type { FpsWeaponSpec } from './fps-weapons.ts';

// Settle duration, fatigue onset and peak (seconds), initial and exhausted sway (px).
const handling = {
  g19: [1.2, 14, 20, 28, 44],
  vector: [1.3, 11, 16, 30, 46],
  m870: [1.45, 9, 13, 32, 48],
  m24: [1.55, 7, 10, 32, 50],
} as const;
// Two pellets per wing, three in the middle band and one near the center.
function pelletOffset(i: number, random: () => number) {
  const u = random() * 2 - 1,
    v = random() * 2 - 1;
  if (i === 7) return { x: u * 0.1, y: v * 0.25 };
  const x = i < 4 ? (i < 2 ? -1 : 1) * (0.755 + 0.245 * u) : 0.51 * u;
  return { x, y: v * Math.sqrt(1 - x * x) };
}

const models: Record<string, keyof typeof handling> = {
  sls_pistol: 'g19',
  vector_smg: 'vector',
  m870_shotgun: 'm870',
  m24_sniper: 'm24',
  m14_dmr: 'm24',
  g19: 'g19',
  vector: 'vector',
  m870: 'm870',
  m24: 'm24',
};
export function firearmModel(id: string) {
  return models[id];
}

// The M14 shares artwork with the M24, but does not cycle a manual bolt.
export function manualCycleDelay(id: string): number {
  return id === 'm870_shotgun' ? .2 : id === 'm24_sniper' ? .26 : 0;
}

export function crossbowTension(loaded: boolean, aim: Pick<FpsAimState, 'reloading' | 'reloadTimer' | 'reloadDuration'>) {
  if (loaded) return 1;
  if (!aim.reloading || aim.reloadDuration <= 0) return 0;
  const t = Math.max(0, Math.min(1, (1 - aim.reloadTimer / aim.reloadDuration) / .86));
  return t * t * (3 - 2 * t);
}

// During winding the sight is lowered, but the string catch still needs 172
// units of clearance below the rail in the 710-unit weapon drawing space.
export function bowOffset(bow: boolean, aim: Pick<FpsAimState, 'adsProgress' | 'reloading' | 'reloadTimer' | 'reloadDuration'>) {
  const lowered = 1 - aim.adsProgress;
  if (bow) return { x: .075 + .13 * lowered, y: .14 + .17 * lowered };
  const lift = aim.reloading && aim.reloadDuration > 0
    ? Math.min(1, aim.reloadTimer * 6, (aim.reloadDuration - aim.reloadTimer) * 6) : 0;
  return { x: .13 * lowered, y: .115 + .135 * lowered - .135 * lift };
}

export abstract class FirearmMotion {
  abstract aim: FpsAimState;
  abstract weapon: FpsWeaponSpec;
  abstract cam: FpsCamera;
  abstract viewport: FpsViewport;
  abstract pointer: { x: number; y: number };
  abstract position: number;
  abstract ready: boolean;
  abstract aiming: boolean;
  abstract count: number;
  abstract reserve: number;
  follow = true;
  feedback = false;
  // The range keeps its calibrated sight alignment. In combat the camera
  // carries vertical aim, while the weapon is held against the shoulder.
  shoulderAim = false;
  clock = 0;
  fatigue = 0;
  private settled = 0;
  get model() {
    return firearmModel(this.weapon.id);
  }
  get handling() {
    return handling[this.model];
  }
  get tired() {
    return Math.min(1, Math.max(0, (this.fatigue - 0.7) / 0.3));
  }
  get amplitude() {
    const [duration, , , initial, peak] = this.handling;
    const t = Math.max(0, (this.settled - 0.4) / (duration - 0.4));
    const fresh = initial + (3 - initial) * easeOutCubic(t);
    const tired = this.tired;
    return (
      (fresh + (peak - fresh) * tired * tired * (3 - 2 * tired)) *
      Math.min(this.viewport.width / 1280, this.viewport.height / 720)
    );
  }
  get gunPose() {
    const a = this.aim,
      vp = this.viewport,
      dot = this.sight;
    const raised = easeOutCubic(Math.min(1, a.adsProgress / WEAPON_RAISED));
    const hipX = vp.width * 0.64 + (dot.x - vp.width / 2) * 0.22;
    const hipY = vp.height * 0.84 + (dot.y - vp.height / 2) * 0.16;
    const angle =
      -0.16 * this.position + raised * 0.16 * ((2 * dot.x) / vp.width - 1) - (1 - raised) * 0.12;
    // Recoil and cycling travel along the barrel, preserving the projected sight line.
    const gap =
      Math.max(68, Math.min(115, vp.height * 0.145)) +
      a.vmKick * 0.8 +
      Math.sin(a.vmPump * Math.PI) * 52 +
      Math.sin(a.vmBolt * Math.PI) * 38;
    const x =
      (hipX - this.position * vp.width * 0.06) * (1 - raised) + (dot.x - Math.sin(angle) * gap) * raised;
    const sightY = dot.y + Math.cos(angle) * gap;
    const heldY = this.shoulderAim
      ? Math.max(hipY - vp.height * .105, Math.min(hipY - vp.height * .035, sightY))
        + (gap - Math.max(68, Math.min(115, vp.height * .145))) * .55
      : sightY;
    const y = hipY * (1 - raised) + heldY * raised;
    // Give the sight line clearance when looking down past the receiver.
    const lowAim = this.shoulderAim ? Math.max(0, Math.min(1, (dot.y + 118 - heldY) / 78)) : 0;
    const offset = Math.min(vp.width * .14, 132) * raised * lowAim;
    const pull = a.reloading
      ? Math.min(1, a.reloadTimer * 6, (a.reloadDuration - a.reloadTimer) * 6)
      : 0;
    return {
      x: (x + offset) * (1 - pull) + vp.width * .52 * pull,
      y: y + (vp.height * 0.55 - y) * pull,
      angle: angle + (-0.24 - angle) * pull,
    };
  }
  get unclampedSight() {
    // As in V2, pitch moves the camera. Don't apply it to the reticle a second time.
    const a = this.aim;
    const t = this.clock;
    const tremor = this.tired;
    const amp = this.amplitude * a.adsProgress * (1 - 0.45 * (a.crouchProgress ?? 0));
    const breath = a.holdingBreath ? 0.15 : 1;
    return getAimScreenPos(
      { mouseX: this.pointer.x, mouseY: this.pointer.y },
      {
        swayX:
          amp *
          (0.72 * Math.sin(t * 5.4) +
            0.28 * Math.sin(t * 10.3 + 0.4) +
            0.22 * tremor * Math.sin(t * 39)) *
          (breath + (1 - breath) * tremor),
        swayY:
          amp *
          (0.65 * Math.cos(t * 6.2) + 0.25 * Math.sin(t * 8.9) + 0.22 * tremor * Math.cos(t * 33)) *
          (breath + (1 - breath) * tremor),
        recoilYaw: this.follow ? 0 : a.recoilYaw,
        recoilPitch: this.follow ? 0 : a.recoilPitch,
      },
    );
  }
  get sight() {
    const point = this.unclampedSight;
    const pad = Math.max(16, this.spread + 2),
      padY = Math.max(16, this.spreadY + 2);
    return {
      x: Math.max(pad, Math.min(this.viewport.width - pad, point.x)),
      y: Math.max(padY, Math.min(this.viewport.height - padY, point.y)),
    };
  }
  // The reticle stays centred. Only recoil offsets the camera during magnification.
  followRecoil(dt: number) {
    const { width, height, worldW, worldH, baseScale } = this.viewport;
    const a = this.aim;
    const scale = baseScale * Math.min(1.16, this.cam.zoom);
    if (scale <= 0) return;
    const follow = (current: number, world: number, recoil: number, pixels: number) => {
      const bound = Math.min(world * .38, pixels / scale);
      const target = world / 2 + Math.max(-bound, Math.min(bound, recoil));
      return current + (target - current) * (1 - Math.exp(-18 * dt));
    };
    a.camX = follow(a.camX, worldW, a.recoilYaw, width * .05);
    a.camY = follow(a.camY, worldH, a.recoilPitch, height * .36);
  }
  get spreadMultiplier() {
    return 1;
  }
  get spread() {
    const a = this.aim,
      w = this.weapon;
    if (this.model === 'm870')
      return (
        (96 + a.bloom + 32 * (1 - a.adsProgress)) *
        this.viewport.baseScale *
        this.cam.zoom *
        this.spreadMultiplier
      );
    return w.hipSpread * (1 - a.adsProgress) + w.adsSpread * a.adsProgress + a.bloom;
  }
  get spreadY() {
    return this.model === 'm870' ? (this.spread * 34) / 96 : this.spread;
  }

  resetStability() {
    this.settled = 0;
  }
  shotFired() {
    this.settled = Math.min(this.settled, 0.8);
  }
  sampleShot(center: { x: number; y: number }, random: () => number) {
    const rx = this.spread,
      ry = this.spreadY;
    return Array.from({ length: this.weapon.pellets }, (_, i) => {
      const delta = this.weapon.pellets === 1 ? { x: 0, y: 0 } : pelletOffset(i, random);
      return { sx: center.x + delta.x * rx, sy: center.y + delta.y * ry };
    });
  }
  stepMotion(dt: number, moving: boolean) {
    const a = this.aim;
    if (this.ready) {
      const [, onset, peak] = this.handling;
      const rate = this.fatigue < 0.7 ? 0.7 / onset : 0.3 / (peak - onset);
      this.fatigue = Math.min(1, this.fatigue + dt * rate);
    } else if ((!this.aiming || a.reloading) && a.adsProgress < 0.3)
      this.fatigue = Math.max(0, this.fatigue - dt / 1.5);
    if (!this.ready) this.settled = 0;
    else if (moving) this.settled = Math.max(0, this.settled - dt * 3);
    else this.settled = Math.min(this.handling[0], this.settled + dt);
  }
}
