import { FirearmMotion } from '../../packages/modules/depth-combat/engine/firearm-motion.ts';
import {
  applyRecoilImpulse,
  computeZoom,
  createFpsAimState,
  screenToWorld,
  stepFpsAim,
  WEAPON_RAISED,
  worldToScreen,
  type FpsViewport,
} from '../../packages/modules/depth-combat/engine/fps-ballistics.ts';
import {
  FPS_JUICE_PRESETS,
  V2_SPECTRUM_WEAPONS,
} from '../../packages/modules/depth-combat/engine/fps-weapons.ts';
import {
  createRangeTargets,
  isRangeTargetAlive,
  stepRangeTargets,
  type RangeTarget,
} from './range-target-state.ts';

// Only the four conventional guns from the modern tab of 2d_fps_v2.
export const guns = V2_SPECTRUM_WEAPONS.filter((w) => w.tab === 0);
const falloff = [
  [5, 35],
  [10, 30],
  [15, 19],
  [25, 8],
  [50, 3],
];
export function pelletDamage(depth: number) {
  if (depth <= 5) return 35;
  for (let i = 1; i < falloff.length; i++) {
    const [end, to] = falloff[i],
      [start, from] = falloff[i - 1];
    if (depth <= end) {
      const t = (depth - start) / (end - start);
      return from + (to - from) * t * t * (3 - 2 * t);
    }
  }
  return 3;
}

export type Point = { x: number; y: number };
export const targetLabels = {
  armor: '装甲靶',
  paper: '纸靶',
  moving: '移动靶',
  popper: '倒靶',
  bullseye: '环靶',
  drone: '无人机',
  gong: '钢锣',
};

function newTargets() {
  const targets = createRangeTargets();
  for (const t of targets) {
    if (t.type === 'moving') Object.assign(t, { y: 408, scale: 0.78 });
    if (t.type === 'armor') Object.assign(t, { y: 464, scale: 0.84 });
    if (t.type === 'paper') Object.assign(t, { y: 546, scale: 1.12 });
    if (t.type === 'popper') t.y = 556;
    if (t.depth === 50) t.y = 302;
    if (t.type === 'drone') t.baseY = 254;
  }
  return targets.sort((a, b) => b.depth - a.depth);
}

// Local coordinates are also used for drawing the target and attaching bullet holes.
export function targetPose(t: RangeTarget) {
  const scale = t.scale ?? 1;
  const compression =
    t.type === 'popper'
      ? 1 - (t.tilt ?? 0) * 0.92
      : t.type === 'gong'
        ? Math.cos((t.swingAngle ?? 0) * 0.55)
        : 1;
  return { angle: (t.swayAngle ?? 0) * 0.08, sx: scale, sy: scale * compression };
}

export function contact(t: RangeTarget, p: Point) {
  if (!isRangeTargetAlive(t)) return null;
  const { angle, sx, sy } = targetPose(t);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const dx = p.x - t.x,
    dy = p.y - t.y;
  const x = (dx * c + dy * s) / sx,
    y = (dy * c - dx * s) / sy;
  const ax = Math.abs(x);
  if (t.type === 'popper') {
    if (Math.hypot(x, y + 76) > 19 && !(ax <= 13 && y >= -76 && y <= -5)) return null;
    return { x, y, critical: false, armor: false };
  }
  if (t.radius) {
    if (Math.hypot(x, y) > t.radius) return null;
    return { x, y, critical: t.type === 'bullseye' && Math.hypot(x, y) <= 7, armor: false };
  }
  const head = Math.hypot(x, y + 142) <= 18;
  const body = ax <= 28 && y >= -120 && y <= -4 && ax <= 139 + y && ax <= 20 - y;
  if (!head && !body) return null;
  return {
    x,
    y,
    critical: head,
    armor: !head && t.type === 'armor' && ax <= 24 && y >= -114 && y <= -58,
  };
}

export interface Shot {
  center: Point;
  points: Point[];
  hits: { id: string; point: Point; critical: boolean; armor: boolean; damage: number }[];
}

export class GunRange extends FirearmMotion {
  index = 0;
  aim = createFpsAimState();
  reserves = guns.map((w) => w.magSize * 3);
  private readonly random: () => number;
  constructor(random: () => number = Math.random) {
    super();
    this.random = random;
  }
  ammo = guns.map((w) => w.magSize);
  targets = newTargets();
  pointer = { x: 640, y: 360 };
  viewport: FpsViewport = { width: 1280, height: 720, worldW: 1280, worldH: 720, baseScale: 1 };
  feedback = true;
  motion = true;
  aiming = false;
  trigger = false;
  breath = false;
  left = false;
  right = false;
  position = 0;
  // Perspective displacement in range coordinates, before zoom and camera pan.
  offset(depth: number) {
    // Centered travel of ±240 units at the 10 m plane.
    return (-this.position * 2400) / depth;
  }
  get reserve() {
    return this.reserves[this.index];
  }
  last: Shot | null = null;
  stats = { fired: 0, hits: 0, critical: 0 };
  onShot?: (shot: Shot) => void;
  private cycle = 0;
  private resetPlates = 0;

  get weapon() {
    return guns[this.index];
  }
  get count() {
    return this.ammo[this.index];
  }
  get ready() {
    return this.aiming && !this.aim.reloading && this.aim.adsProgress >= WEAPON_RAISED;
  }
  get cam() {
    const a = this.aim;
    return {
      camX: a.camX,
      camY: a.camY,
      zoom: computeZoom(this.weapon, a.adsProgress),
      shakeX: this.feedback ? a.shakeX : 0,
      shakeY: this.feedback ? a.shakeY : 0,
    };
  }
  lower() {
    this.trigger = this.aiming = false;
    this.resetStability();
  }
  release() {
    this.lower();
    this.left = this.right = this.breath = false;
  }
  equip(index: number) {
    if (!guns[index]) return;
    this.release();
    this.index = index;
    this.aim = createFpsAimState();
    this.cycle = 0;
  }
  reset() {
    this.reserves = guns.map((w) => w.magSize * 3);
    this.fatigue = 0;
    this.position = 0;
    this.equip(this.index);
    this.ammo = guns.map((w) => w.magSize);
    this.targets = newTargets();
    this.last = null;
    this.stats = { fired: 0, hits: 0, critical: 0 };
    this.resetPlates = this.clock = 0;
  }
  reload() {
    if (!this.reserve || this.aim.reloading || this.count === this.weapon.magSize) return;
    this.trigger = false;
    this.aim.reloading = true;
    this.aim.reloadDuration = this.aim.reloadTimer = this.weapon.reloadTime;
  }
  press() {
    if (!this.ready) return;
    this.trigger = true;
    this.fire();
  }
  private fire() {
    const w = this.weapon,
      a = this.aim;
    if (!this.ready || a.fireCooldown > 0 || a.hitstopTimer > 0) return;
    if (!this.count) {
      this.reload();
      return;
    }
    const center = this.sight,
      cam = this.cam;
    const shot: Shot = { center, points: [], hits: [] };
    // Resolve the entire load before moving any struck plates.
    const impacted = new Set<RangeTarget>();
    for (const { sx, sy } of this.sampleShot(center, this.random)) {
      const point = screenToWorld(sx, sy, this.viewport, cam);
      shot.points.push(point);
      for (let j = this.targets.length - 1; j >= 0; j--) {
        const t = this.targets[j],
          hit = contact(t, { x: point.x - this.offset(t.depth), y: point.y });
        if (!hit) continue;
        const armor = hit.armor && !w.ap;
        const base = w.id === 'm870' ? pelletDamage(t.depth) : w.damage;
        const damage = Math.round(base * (armor ? 0.2 : hit.critical ? 2 : 1));
        shot.hits.push({ id: t.id, point, critical: hit.critical, armor, damage });
        t.holes.push({ dx: hit.x, dy: hit.y });
        if (t.holes.length > 45) t.holes.shift();
        impacted.add(t);
        break;
      }
    }
    for (const t of impacted) {
      const hits = shot.hits.filter((h) => h.id === t.id);
      t.hitFlash = this.feedback ? 1 : 0;
      if (t.swayVel !== undefined) t.swayVel += hits.some((h) => h.critical) ? 5 : 2.6;
      if (t.type === 'gong') t.swingVel = Math.min(10, (t.swingVel ?? 0) + 8.5);
      if (t.type === 'popper') {
        t.down = true;
        if (this.targets.every((p) => p.type !== 'popper' || p.down)) this.resetPlates = 1.6;
      }
      if (t.type === 'drone') {
        t.hp = (t.hp ?? 100) - hits.reduce((sum, h) => sum + h.damage, 0);
        if (t.hp <= 0) {
          t.respawn = 3.2;
          t.holes = [];
        }
      }
    }
    this.last = shot;
    this.shotFired();
    this.ammo[this.index]--;
    this.stats.fired++;
    const critical = shot.hits.some((h) => h.critical);
    if (shot.hits.length) this.stats.hits++;
    if (critical) this.stats.critical++;
    a.fireCooldown = 60 / w.rpm;
    applyRecoilImpulse(a, w, FPS_JUICE_PRESETS.tactical);
    a.vmKick = Math.min(48, w.recoilPitch * 1.4);
    if (!this.feedback) a.shakePower = a.flashTimer = 0;
    if (this.feedback && shot.hits.length) {
      a.hitmarkerTimer = 0.15;
      a.hitmarkerType = critical ? 'crit' : shot.hits[0].armor ? 'armor' : 'hit';
      a.hitstopTimer = critical ? 0.025 : shot.hits[0].armor ? 0.035 : 0;
    }
    this.cycle = w.id === 'm870' ? 0.2 : w.id === 'm24' ? 0.26 : 0;
    this.onShot?.(shot);
  }
  step(dt: number) {
    const a = this.aim,
      w = this.weapon;
    const cooldown = a.fireCooldown;
    // V2 uses the weapon's cone and accumulated firing bloom, without a flick penalty.
    a.lastMouseX = this.pointer.x;
    a.lastMouseY = this.pointer.y;
    const result = stepFpsAim(
      a,
      w,
      FPS_JUICE_PRESETS.tactical,
      {
        mouseX: this.pointer.x,
        mouseY: this.pointer.y,
        mouseDown: this.trigger,
        rmbActive: this.aiming,
        shiftDown: this.breath,
      },
      dt,
      this.viewport,
      { allowPan: this.follow, allowAds: true },
    );
    if (result.frozenByHitstop) return;
    const direction = Number(this.right) - Number(this.left);
    const next = Math.max(-1, Math.min(1, this.position + direction * dt * (this.aiming ? 0.96 : 1.6)));
    this.stepMotion(dt, next !== this.position);
    this.position = next;
    if (!this.follow) {
      a.camX = 640;
      a.camY = 360;
    }
    if (result.reloadCompleted) {
      const loaded = Math.min(this.reserve, w.magSize - this.count);
      this.ammo[this.index] += loaded;
      this.reserves[this.index] -= loaded;
    }
    this.clock += dt;
    if (this.cycle > 0 && (this.cycle -= dt) <= 0) {
      if (w.id === 'm870') a.vmPump = 1;
      if (w.id === 'm24') a.vmBolt = 1;
    }
    if (this.resetPlates > 0 && (this.resetPlates -= dt) <= 0) {
      for (const t of this.targets)
        if (t.type === 'popper') {
          t.down = false;
          t.tilt = 0;
        }
    }
    for (const t of this.targets) {
      if (t.type === 'moving') t.speed = this.motion ? 120 : 0;
    }
    stepRangeTargets(this.targets, dt, dt);
    if (this.trigger && w.auto && a.fireCooldown <= 0) {
      this.fire();
      // Carry fractional time across burst rounds instead of rounding to a frame.
      if (cooldown > 0 && a.fireCooldown > 0)
        a.fireCooldown = Math.max(0, a.fireCooldown - (dt - cooldown));
    }
  }
  snapshot() {
    const vp = this.viewport;
    return {
      coordinates: 'canvas CSS pixels from top left, right +x down +y',
      weapon: this.weapon.id,
      mag: this.count,
      ready: this.ready,
      reloading: this.aim.reloading,
      breath: this.aim.holdingBreath,
      follow: this.follow,
      feedback: this.feedback,
      moving: this.motion,
      stats: this.stats,
      position: this.position,
      gunPose: this.gunPose,
      amplitude: this.amplitude,
      fatigue: this.fatigue,
      reserve: this.reserve,
      camera: this.cam,
      scale: vp.baseScale * this.cam.zoom,
      sight: this.ready ? this.sight : null,
      last: this.last,
      targets: this.targets.map((t) => {
        const y = t.type === 'popper' ? -76 : t.radius ? 0 : -88;
        const { angle, sy } = targetPose(t);
        return {
          id: t.id,
          down: !isRangeTargetAlive(t),
          holes: t.holes.length,
          ...worldToScreen(
            t.x + this.offset(t.depth) - Math.sin(angle) * y * sy,
            t.y + Math.cos(angle) * y * sy,
            vp,
            this.cam,
          ),
        };
      }),
    };
  }
}
