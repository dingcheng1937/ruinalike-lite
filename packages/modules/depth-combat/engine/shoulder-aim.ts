import { VIEWPORT, type EnemyScreenRect } from './config.ts';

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
  get zoom() { return 1 + 0.22 * this.raised; }

  turn(dx: number, dy: number) {
    this.yaw = Math.max(-35 * rad, Math.min(35 * rad, this.yaw + dx * 0.0025));
    this.pitch = Math.max(-20 * rad, Math.min(30 * rad, this.pitch + dy * 0.0025));
    this.motion += Math.hypot(dx, dy);
  }

  update(dt: number, aiming: boolean) {
    if (aiming) {
      this.raised = Math.min(1, this.raised + dt / 0.18);
      return;
    }
    const t = Math.min(1, dt / Math.max(0.001, this.raised * 0.22));
    this.yaw += (homeYaw - this.yaw) * t;
    this.pitch += (homePitch - this.pitch) * t;
    this.raised = Math.max(0, this.raised - dt / 0.22);
  }

  project(rect: EnemyScreenRect): EnemyScreenRect {
    // Rotate the original screen ray into camera space, then reproject the upright billboard.
    const cx = VIEWPORT.width / 2, cy = VIEWPORT.height / 2;
    const x = (rect.centerX - cx) / focal;
    const y = (rect.y + rect.h / 2 - cy) / focal;
    const z = Math.cos(this.yaw) + x * Math.sin(this.yaw);
    const scale = this.zoom / Math.max(0.1, z * Math.cos(this.pitch) + y * Math.sin(this.pitch));
    const centerX = cx + focal * scale * (x * Math.cos(this.yaw) - Math.sin(this.yaw));
    const centerY = cy + focal * scale * (y * Math.cos(this.pitch) - z * Math.sin(this.pitch));
    const w = rect.w * scale, h = rect.h * scale;
    return { ...rect, centerX, x: centerX - w/2, y: centerY - h/2, w, h,
      footY: centerY + h/2, scale: rect.scale * scale };
  }
}
