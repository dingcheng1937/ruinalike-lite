import {
  createTargetStatus,
  stepTargetStatus,
  type TargetStatusState,
} from '../../packages/modules/depth-combat/engine/fps-ballistics.ts';
import type { ArenaEnemyDecal } from '../../packages/modules/depth-combat/engine/fps-arena-types.ts';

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
  spriteDecals: ArenaEnemyDecal[];
  sheet?: 'default' | 'brute';
}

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

export function isRangeTargetAlive(t: RangeTarget): boolean {
  if (t.type === 'popper' && t.down) return false;
  if (t.type === 'drone' && (t.respawn ?? 0) > 0) return false;
  return true;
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
