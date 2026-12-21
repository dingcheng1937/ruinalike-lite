import {
  createTargetStatus,
  stepTargetStatus,
  type TargetStatusState,
} from '../../packages/modules/depth-combat/engine/fps-ballistics.ts';
import type {
  SpriteAssetBank,
  SpriteDecal,
  SpriteSheetKey,
} from '../../packages/modules/depth-combat/components/hud/fps-sprite-collider.ts';
import type { Part } from '../../packages/modules/depth-combat/engine/track.ts';

export const RANGE_WORLD_W = 1280;
export const RANGE_WORLD_H = 720;

export type RangeTargetType = 'gong' | 'bullseye' | 'moving' | 'armor' | 'drone' | 'paper' | 'popper';

export interface RangeDecal {
  dx: number;
  dy: number;
}

export interface RangeTarget extends TargetStatusState {
  id: string;
  type: RangeTargetType;
  depth: number;
  x: number;
  y: number;
  radius?: number;
  scale?: number;
  minX?: number;
  maxX?: number;
  dir?: number;
  speed?: number;
  baseY?: number;
  phase?: number;
  hp?: number;
  respawn?: number;
  down?: boolean;
  tilt?: number;
  swingAngle?: number;
  swingVel?: number;
  swayAngle?: number;
  swayVel?: number;
  hitFlash: number;
  holes: RangeDecal[];
  scorches: RangeDecal[];
  spriteDecals: SpriteDecal[];
  sheet?: SpriteSheetKey;
}

const STANDEE_BASE_W = 112;
const STANDEE_BASE_H = 210;
const STANDEE_PARTS: readonly Part[] = ['body', 'legs', 'head'];

export function createRangeTargets(): RangeTarget[] {
  return [
    // 50m far layer
    {
      id: 'gong50',
      type: 'gong',
      depth: 50,
      x: 500,
      y: 340,
      radius: 22,
      swingAngle: 0,
      swingVel: 0,
      hitFlash: 0,
      holes: [],
      scorches: [],
      spriteDecals: [],
      ...createTargetStatus(),
    },
    {
      id: 'bullseye50',
      type: 'bullseye',
      depth: 50,
      x: 770,
      y: 340,
      radius: 30,
      hitFlash: 0,
      holes: [],
      scorches: [],
      spriteDecals: [],
      ...createTargetStatus(),
    },

    // 25m mid layer (realistic Ganado moving standee + Chainsaw armored standee + drones)
    {
      id: 'moving25',
      type: 'moving',
      depth: 25,
      x: 640,
      y: 446,
      minX: 430,
      maxX: 850,
      dir: 1,
      speed: 120,
      scale: 0.82,
      swayAngle: 0,
      swayVel: 0,
      hitFlash: 0,
      holes: [],
      scorches: [],
      spriteDecals: [],
      sheet: 'default',
      ...createTargetStatus(),
    },
    {
      id: 'armor25',
      type: 'armor',
      depth: 25,
      x: 935,
      y: 472,
      scale: 0.88,
      swayAngle: 0,
      swayVel: 0,
      hitFlash: 0,
      holes: [],
      scorches: [],
      spriteDecals: [],
      sheet: 'brute',
      ...createTargetStatus(),
    },
    {
      id: 'drone1',
      type: 'drone',
      depth: 25,
      x: 350,
      y: 300,
      baseY: 300,
      phase: 0,
      radius: 22,
      hp: 100,
      respawn: 0,
      hitFlash: 0,
      holes: [],
      scorches: [],
      spriteDecals: [],
      ...createTargetStatus(),
    },
    {
      id: 'drone2',
      type: 'drone',
      depth: 25,
      x: 920,
      y: 290,
      baseY: 290,
      phase: 2.1,
      radius: 22,
      hp: 100,
      respawn: 0,
      hitFlash: 0,
      holes: [],
      scorches: [],
      spriteDecals: [],
      ...createTargetStatus(),
    },

    // 10m near layer (realistic Ganado standee + 3 steel poppers)
    {
      id: 'paper10',
      type: 'paper',
      depth: 10,
      x: 335,
      y: 558,
      scale: 1.08,
      swayAngle: 0,
      swayVel: 0,
      hitFlash: 0,
      holes: [],
      scorches: [],
      spriteDecals: [],
      sheet: 'default',
      ...createTargetStatus(),
    },
    {
      id: 'popper1',
      type: 'popper',
      depth: 10,
      x: 560,
      y: 558,
      down: false,
      tilt: 0,
      hitFlash: 0,
      holes: [],
      scorches: [],
      spriteDecals: [],
      ...createTargetStatus(),
    },
    {
      id: 'popper2',
      type: 'popper',
      depth: 10,
      x: 640,
      y: 558,
      down: false,
      tilt: 0,
      hitFlash: 0,
      holes: [],
      scorches: [],
      spriteDecals: [],
      ...createTargetStatus(),
    },
    {
      id: 'popper3',
      type: 'popper',
      depth: 10,
      x: 720,
      y: 558,
      down: false,
      tilt: 0,
      hitFlash: 0,
      holes: [],
      scorches: [],
      spriteDecals: [],
      ...createTargetStatus(),
    },
  ];
}

export function getRangeTargetCenter(t: RangeTarget): { x: number; y: number } {
  if (t.type === 'paper' || t.type === 'moving' || t.type === 'armor') {
    return { x: t.x, y: t.y - STANDEE_BASE_H * 0.52 * (t.scale ?? 1) };
  }
  if (t.type === 'popper') return { x: t.x, y: t.y - 52 };
  return { x: t.x, y: t.y };
}

export function isRangeTargetAlive(t: RangeTarget): boolean {
  if (t.type === 'popper' && t.down) return false;
  if (t.type === 'drone' && (t.respawn ?? 0) > 0) return false;
  return true;
}

function standeeDimensions(t: RangeTarget): { width: number; height: number } {
  const s = t.scale ?? 1;
  return { width: STANDEE_BASE_W * s, height: STANDEE_BASE_H * s };
}

export interface RangeHitResult {
  target: RangeTarget;
  isHead: boolean;
  lx?: number;
  ly?: number;
  part?: Part;
}

export function queryRangeTargetsAtWorld(
  targets: readonly RangeTarget[],
  wx: number,
  wy: number,
  penetrate = false,
  spriteBank?: SpriteAssetBank | null,
): RangeHitResult[] {
  const ordered = [...targets].sort((a, b) => a.depth - b.depth);
  const hits: RangeHitResult[] = [];

  for (const t of ordered) {
    if (!isRangeTargetAlive(t)) continue;
    if (t.type === 'paper' || t.type === 'moving' || t.type === 'armor') {
      const sheet: SpriteSheetKey = t.sheet ?? (t.type === 'armor' ? 'brute' : 'default');
      const { width, height } = standeeDimensions(t);
      const pose = t.hitFlash > 0.25 ? 2 : t.type === 'moving' ? 1 : 0;

      if (spriteBank && spriteBank.getSpriteImage(sheet)) {
        const res = spriteBank.hitTestSprite(wx, wy, sheet, pose, STANDEE_PARTS, {
          x: t.x,
          y: t.y,
          width,
          height,
          swayAngle: t.swayAngle ?? 0,
        });
        if (res) {
          hits.push({
            target: t,
            isHead: res.part === 'head',
            lx: res.lx,
            ly: res.ly,
            part: res.part,
          });
          if (!penetrate) break;
        }
        continue;
      }

      // Fallback geometry before image decode finishes
      const s = t.scale ?? 1;
      const dx = (wx - t.x) / s;
      const dy = (wy - t.y) / s;
      if (Math.hypot(dx, dy + 150) <= 22) {
        hits.push({ target: t, isHead: true, part: 'head' });
        if (!penetrate) break;
      } else if (dx >= -32 && dx <= 32 && dy >= -132 && dy <= -4) {
        hits.push({ target: t, isHead: false, part: 'body' });
        if (!penetrate) break;
      }
    } else if (t.type === 'popper') {
      if (wx >= t.x - 19 && wx <= t.x + 19 && wy >= t.y - 98 && wy <= t.y) {
        hits.push({ target: t, isHead: false });
        if (!penetrate) break;
      }
    } else if (t.type === 'gong' || t.type === 'bullseye' || t.type === 'drone') {
      const r = t.radius ?? 22;
      const dist = Math.hypot(wx - t.x, wy - t.y);
      if (dist <= r + 4) {
        hits.push({ target: t, isHead: t.type === 'bullseye' && dist < 7 });
        if (!penetrate) break;
      }
    }
  }
  return hits;
}

export function stepRangeTargets(
  targets: RangeTarget[],
  dt: number,
  rawDt: number,
  onBurnTick?: (t: RangeTarget, dmg: number) => void,
): void {
  for (const t of targets) {
    if (t.hitFlash > 0) t.hitFlash = Math.max(0, t.hitFlash - rawDt * 7);
    const { burnDamage, slowMult } = stepTargetStatus(t, dt);
    if (burnDamage > 0 && isRangeTargetAlive(t) && onBurnTick) {
      onBurnTick(t, burnDamage);
    }

    if (t.type === 'moving' && t.minX !== undefined && t.maxX !== undefined) {
      t.x += (t.dir ?? 1) * (t.speed ?? 120) * slowMult * dt;
      if (t.x > t.maxX) {
        t.x = t.maxX;
        t.dir = -1;
      }
      if (t.x < t.minX) {
        t.x = t.minX;
        t.dir = 1;
      }
    }

    if (t.type === 'drone') {
      if ((t.respawn ?? 0) > 0) {
        t.respawn = Math.max(0, (t.respawn ?? 0) - dt);
        if (t.respawn <= 0) {
          t.hp = 100;
          t.chill = 0;
          t.frozenTimer = 0;
          t.burnTimer = 0;
        }
      } else {
        t.phase = (t.phase ?? 0) + dt * 2.4 * slowMult;
        t.y = (t.baseY ?? 300) + Math.sin(t.phase) * 18;
      }
    }

    if (t.swayVel !== undefined && t.swayAngle !== undefined) {
      t.swayVel += -t.swayAngle * 46 * dt;
      t.swayVel *= Math.pow(0.06, dt);
      t.swayAngle += t.swayVel * dt;
    }

    if (t.type === 'gong' && t.swingVel !== undefined && t.swingAngle !== undefined) {
      t.swingVel += -t.swingAngle * 34 * dt;
      t.swingVel *= Math.pow(0.18, dt);
      t.swingAngle += t.swingVel * dt;
    }

    if (t.type === 'popper' && t.down) {
      t.tilt = Math.min(1, (t.tilt ?? 0) + dt * 6.5);
    }
  }
}

export function drawIndoorRangeWorld(
  ctx: CanvasRenderingContext2D,
  flashGlow: { active: boolean; color: string },
  corridorImg?: HTMLImageElement | null,
): void {
  if (corridorImg) {
    // Unified RPD realistic wet corridor backdrop shared with /re4-arena
    ctx.drawImage(corridorImg, 0, 0, RANGE_WORLD_W, RANGE_WORLD_H);
    const shade = ctx.createRadialGradient(
      RANGE_WORLD_W / 2,
      RANGE_WORLD_H * 0.45,
      120,
      RANGE_WORLD_W / 2,
      RANGE_WORLD_H * 0.5,
      760,
    );
    shade.addColorStop(0, 'rgba(6, 10, 14, 0.25)');
    shade.addColorStop(1, 'rgba(4, 6, 10, 0.72)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, RANGE_WORLD_W, RANGE_WORLD_H);
  } else {
    ctx.fillStyle = '#0a0e15';
    ctx.fillRect(0, 0, RANGE_WORLD_W, RANGE_WORLD_H);

    const bL = 360;
    const bR = 920;
    const bT = 225;
    const bB = 415;

    const ceilG = ctx.createLinearGradient(0, 0, 0, bT);
    ceilG.addColorStop(0, '#0a0e15');
    ceilG.addColorStop(1, '#141c28');
    ctx.fillStyle = ceilG;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(RANGE_WORLD_W, 0);
    ctx.lineTo(bR, bT);
    ctx.lineTo(bL, bT);
    ctx.closePath();
    ctx.fill();

    const floorG = ctx.createLinearGradient(0, bB, 0, RANGE_WORLD_H);
    floorG.addColorStop(0, '#121822');
    floorG.addColorStop(1, '#1d2534');
    ctx.fillStyle = floorG;
    ctx.beginPath();
    ctx.moveTo(bL, bB);
    ctx.lineTo(bR, bB);
    ctx.lineTo(RANGE_WORLD_W, RANGE_WORLD_H);
    ctx.lineTo(0, RANGE_WORLD_H);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#151c27';
    ctx.fillRect(bL, bT, bR - bL, bB - bT);
  }

  // Distance lane lines (50m / 25m / 10m)
  for (const l of [
    { y: 418, label: '50m', lx: 340, rx: 940 },
    { y: 472, label: '25m', lx: 245, rx: 1035 },
    { y: 560, label: '10m', lx: 115, rx: 1165 },
  ]) {
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.34)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(l.lx, l.y);
    ctx.lineTo(l.rx, l.y);
    ctx.stroke();
    ctx.font = 'bold 12px "JetBrains Mono", Consolas, monospace';
    ctx.fillStyle = 'rgba(251, 191, 36, 0.85)';
    ctx.textAlign = 'left';
    ctx.fillText(l.label, l.lx + 6, l.y - 5);
    ctx.textAlign = 'right';
    ctx.fillText(l.label, l.rx - 6, l.y - 5);
  }

  // 25m overhead metal rail
  ctx.fillStyle = 'rgba(38, 50, 68, 0.92)';
  ctx.fillRect(410, 224, 460, 8);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.5)';
  ctx.fillRect(410, 228, 460, 2);

  if (flashGlow.active) {
    const fg = ctx.createRadialGradient(
      RANGE_WORLD_W / 2,
      RANGE_WORLD_H * 0.85,
      40,
      RANGE_WORLD_W / 2,
      RANGE_WORLD_H * 0.5,
      760,
    );
    fg.addColorStop(0, flashGlow.color);
    fg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = fg;
    ctx.fillRect(0, 0, RANGE_WORLD_W, RANGE_WORLD_H);
  }
}

export function drawRangeTargetsWorld(
  ctx: CanvasRenderingContext2D,
  targets: readonly RangeTarget[],
  nowMs = performance.now(),
  spriteBank?: SpriteAssetBank | null,
): void {
  const ordered = [...targets].sort((a, b) => b.depth - a.depth);
  for (const t of ordered) {
    if (t.type === 'drone' && (t.respawn ?? 0) > 0) continue;
    const isFrozen = t.frozenTimer > 0;
    const isChilled = t.chill > 15;

    if (t.type === 'paper' || t.type === 'moving' || t.type === 'armor') {
      const sheet: SpriteSheetKey = t.sheet ?? (t.type === 'armor' ? 'brute' : 'default');
      const { width, height } = standeeDimensions(t);
      const pose = t.hitFlash > 0.25 ? 2 : t.type === 'moving' ? 1 : 0;

      if (t.type === 'moving') {
        ctx.save();
        ctx.fillStyle = '#475569';
        ctx.fillRect(t.x - 12, 224, 24, 10);
        ctx.fillRect(t.x - 2, 234, 4, Math.max(8, t.y - height * 0.88 - 234));
        ctx.restore();
      }

      if (spriteBank) {
        spriteBank.drawSpriteTarget(
          ctx,
          sheet,
          pose,
          {
            x: t.x,
            y: t.y,
            width,
            height,
            swayAngle: t.swayAngle ?? 0,
            hitFlash: t.hitFlash,
            chill: t.chill,
            frozen: isFrozen,
            burning: t.burnTimer > 0,
            down: false,
            unknown: false,
          },
          t.spriteDecals,
          {
            nowMs,
            isStandee: t.type !== 'moving',
            armorBadge: t.type === 'armor',
          },
        );
        continue;
      }
    }

    ctx.save();
    if (t.type === 'gong') {
      const r = t.radius ?? 22;
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(t.x - 14, t.y - 48);
      ctx.lineTo(t.x - 9, t.y - 16);
      ctx.moveTo(t.x + 14, t.y - 48);
      ctx.lineTo(t.x + 9, t.y - 16);
      ctx.stroke();
      ctx.translate(t.x, t.y);
      ctx.scale(1, Math.cos((t.swingAngle ?? 0) * 0.35));
      const g = ctx.createRadialGradient(-6, -6, 3, 0, 0, r);
      g.addColorStop(0, t.hitFlash > 0.2 ? '#ffffff' : isFrozen ? '#bae6fd' : '#fde047');
      g.addColorStop(1, t.hitFlash > 0.2 ? '#fef08a' : isFrozen ? '#0284c7' : '#b45309');
      ctx.fillStyle = g;
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
    } else if (t.type === 'bullseye') {
      const r = t.radius ?? 30;
      ctx.translate(t.x, t.y);
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2;
      ctx.fillRect(-35, -35, 70, 70);
      ctx.strokeRect(-35, -35, 70, 70);
      const cols = ['#e2e8f0', '#0f172a', '#38bdf8', '#ef4444', '#facc15'];
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = t.hitFlash > 0.25 ? '#ffffff' : cols[i];
        ctx.beginPath();
        ctx.arc(0, 0, r * (1 - i * 0.2), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#020617';
      for (const h of t.holes) {
        ctx.beginPath();
        ctx.arc(h.dx, h.dy, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (t.type === 'drone') {
      const r = t.radius ?? 22;
      ctx.translate(t.x, t.y);
      ctx.fillStyle = t.hitFlash > 0.2 ? '#ffffff' : isFrozen ? '#38bdf8' : isChilled ? '#60a5fa' : '#334155';
      ctx.strokeStyle = isFrozen ? '#bae6fd' : '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-18, -32, 36, 4);
      ctx.fillStyle = '#10b981';
      ctx.fillRect(-18, -32, 36 * Math.max(0, (t.hp ?? 0) / 100), 4);
    } else if (t.type === 'popper') {
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.ellipse(t.x, t.y + 3, 24, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.translate(t.x, t.y);
      ctx.fillStyle = '#334155';
      ctx.fillRect(-18, -6, 36, 6);
      ctx.scale(1, 1 - (t.tilt ?? 0) * 0.86);
      const pg = ctx.createLinearGradient(-16, -96, 16, 0);
      pg.addColorStop(0, t.hitFlash > 0.2 ? '#fef08a' : isFrozen ? '#7dd3fc' : '#fbbf24');
      pg.addColorStop(1, t.hitFlash > 0.2 ? '#fde047' : isFrozen ? '#0284c7' : '#b45309');
      ctx.fillStyle = pg;
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-16, -96, 32, 90, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(0, -74, 8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    if (t.burnTimer > 0 && isRangeTargetAlive(t)) {
      const c = getRangeTargetCenter(t);
      const flick = Math.sin(nowMs * 0.02) * 3;
      ctx.save();
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(c.x, c.y - 26 + flick, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(c.x, c.y - 25 + flick, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}
