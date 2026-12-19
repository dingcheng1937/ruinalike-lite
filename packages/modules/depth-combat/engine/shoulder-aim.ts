import { VIEWPORT, type EnemyScreenRect, type ResolvedDepthTuning } from './config.ts';

const homeYaw = -0.16;
const homePitch = 0.17;
const rad = Math.PI / 180;
const focal = VIEWPORT.height / (2 * Math.tan(31 * rad));

/** Positive angles look right and down. All distances remain in encounter space. */
export class ShoulderAim {
  yaw = homeYaw;
  pitch = homePitch;
  raised = 0;
  motion = 0;
  recoilYaw = 0;
  recoilPitch = 0;
  breathPhase = 0;

  readonly sensitivity: number;
  readonly raiseSec: number;
  readonly lowerSec: number;
  readonly breathAmplitude: number;

  constructor(tuning: Partial<ResolvedDepthTuning> = {}) {
    this.sensitivity = tuning.aimSensitivity ?? 0.0025;
    this.raiseSec = tuning.aimRaiseSec ?? 0.18;
    this.lowerSec = tuning.aimLowerSec ?? 0.22;
    this.breathAmplitude = tuning.aimBreathAmplitude ?? 0.35;
  }

  get zoom() { return 1 + 0.22 * this.raised; }
  get breath() { return Math.sin(this.breathPhase) * this.breathAmplitude; }

  turn(dx: number, dy: number) {
    this.yaw = Math.max(-35 * rad, Math.min(35 * rad, this.yaw + dx * this.sensitivity));
    this.pitch = Math.max(-20 * rad, Math.min(30 * rad, this.pitch + dy * this.sensitivity));
    this.motion += Math.hypot(dx, dy);
  }

  kick(recoilY: number, lateral: number) {
    this.recoilPitch = Math.max(-0.16, this.recoilPitch - recoilY * 0.0032);
    this.recoilYaw = Math.max(-0.06, Math.min(0.06, this.recoilYaw + lateral * 0.012));
  }

  update(dt: number, aiming: boolean) {
    const decay = Math.min(1, dt / 0.22);
    this.recoilPitch += (0 - this.recoilPitch) * decay;
    this.recoilYaw += (0 - this.recoilYaw) * decay;
    this.breathPhase += dt * (aiming ? 2.2 : 1.1);
    if (aiming) {
      this.raised = Math.min(1, this.raised + dt / Math.max(0.01, this.raiseSec));
      return;
    }
    const t = Math.min(1, dt / Math.max(0.001, this.raised * this.lowerSec));
    this.yaw += (homeYaw - this.yaw) * t;
    this.pitch += (homePitch - this.pitch) * t;
    this.raised = Math.max(0, this.raised - dt / Math.max(0.01, this.lowerSec));
  }

  project(rect: EnemyScreenRect): EnemyScreenRect {
    // Rotate the original screen ray into camera space, then reproject the upright billboard.
    const cx = VIEWPORT.width / 2, cy = VIEWPORT.height / 2;
    const yaw = this.yaw + this.recoilYaw;
    const pitch = this.pitch + this.recoilPitch;
    const x = (rect.centerX - cx) / focal;
    const y = (rect.y + rect.h / 2 - cy) / focal;
    const z = Math.cos(yaw) + x * Math.sin(yaw);
    const scale = this.zoom / Math.max(0.1, z * Math.cos(pitch) + y * Math.sin(pitch));
    const centerX = cx + focal * scale * (x * Math.cos(yaw) - Math.sin(yaw));
    const centerY = cy + focal * scale * (y * Math.cos(pitch) - z * Math.sin(pitch));
    const w = rect.w * scale, h = rect.h * scale;
    return { ...rect, centerX, x: centerX - w/2, y: centerY - h/2, w, h,
      footY: centerY + h/2, scale: rect.scale * scale };
  }
}
