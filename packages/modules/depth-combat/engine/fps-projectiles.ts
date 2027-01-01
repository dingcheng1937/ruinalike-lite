import type { FpsArenaEngine } from './fps-arena-engine.ts';
import type { ArenaEvent, PelletHitInput } from './fps-arena-types.ts';

export type ProjectileKind = 'grenade' | 'flashbang' | 'fireball' | 'missile' | 'icelance';

export interface ProjectileEntity {
  type: ProjectileKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  life: number;
  maxLife: number;
  damage: number;
  radius: number;
  aoeRadius: number;
  charge?: number;
  targetId?: string | null;
  p0x?: number;
  p0y?: number;
  cx?: number;
  cy?: number;
  tx?: number;
  ty?: number;
  t?: number;
  speed?: number;
  trail?: Array<{ x: number; y: number }>;
}

export interface ProjectileImpactEvent {
  projectile: ProjectileEntity;
  x: number;
  y: number;
}

type Point = { x: number; y: number };
type AimedShot =
  | { type: 'flashbang' | 'icelance' | 'meteor' }
  | { type: 'grenade'; damage: number; aoeRadius?: number }
  | { type: 'fireball'; damage: number };

// Presets describe launch only. The caller owns the trigger, cooldown and ammo.
const trajectories = {
  flashbang: { life: 0.36, lift: 140, g: 760, radius: 8, aoeRadius: 210, damage: 12 },
  grenade: { life: 0.4, lift: 160, g: 780, radius: 10, aoeRadius: 175 },
  fireball: { life: 0.3, lift: 40, g: 160, radius: 13, aoeRadius: 110 },
  meteor: { life: 0.42, lift: 0, g: 0, radius: 26, aoeRadius: 210, damage: 145 },
  icelance: { life: 0.2, lift: 0, g: 0, radius: 6, aoeRadius: 0, damage: 55 },
} as const;

export function launchProjectile(from: Point, to: Point, shot: AimedShot): ProjectileEntity {
  const { life, lift, g, radius, aoeRadius } = trajectories[shot.type];
  return {
    type: shot.type === 'meteor' ? 'fireball' : shot.type,
    x: from.x,
    y: from.y,
    vx: (to.x - from.x) / life,
    vy: (to.y - from.y) / life - lift,
    g,
    life,
    maxLife: life,
    damage: shot.type === 'grenade' || shot.type === 'fireball' ? shot.damage : trajectories[shot.type].damage,
    radius,
    aoeRadius: shot.type === 'grenade' ? shot.aoeRadius ?? aoeRadius : aoeRadius,
  };
}

export function stepProjectiles(
  list: ProjectileEntity[],
  dt: number,
  resolveTargetCenter?: (id: string) => { x: number; y: number } | null,
): ProjectileImpactEvent[] {
  const impacts: ProjectileImpactEvent[] = [];

  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    if (p.type === 'missile') {
      const nextT = (p.t ?? 0) + dt * (p.speed ?? 2.2);
      p.t = nextT;
      if (p.targetId && resolveTargetCenter) {
        const c = resolveTargetCenter(p.targetId);
        if (c) {
          p.tx = c.x;
          p.ty = c.y;
        }
      }
      const p0x = p.p0x ?? p.x;
      const p0y = p.p0y ?? p.y;
      const cx = p.cx ?? (p0x + (p.tx ?? p.x)) / 2;
      const cy = p.cy ?? Math.min(p0y, p.ty ?? p.y) - 120;
      const tx = p.tx ?? p.x;
      const ty = p.ty ?? p.y;
      const clampedT = Math.min(1, nextT);
      const u = 1 - clampedT;
      p.x = u * u * p0x + 2 * u * clampedT * cx + clampedT * clampedT * tx;
      p.y = u * u * p0y + 2 * u * clampedT * cy + clampedT * clampedT * ty;
      if (!p.trail) p.trail = [];
      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > 14) p.trail.shift();

      if (nextT >= 1) {
        impacts.push({ projectile: p, x: tx, y: ty });
        list.splice(i, 1);
      }
      continue;
    }

    p.vy += p.g * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    if (p.life <= 0) {
      impacts.push({ projectile: p, x: p.x, y: p.y });
      list.splice(i, 1);
    }
  }

  return impacts;
}

// Resolve in stepProjectiles order. Only the lance samples the current scene
// at impact. Missiles keep their original target, including after a weapon swap.
export function resolveProjectileImpact(
  arena: FpsArenaEngine,
  impact: ProjectileImpactEvent,
  sample: (point: Point) => PelletHitInput[],
): ArenaEvent[] | undefined {
  const p = impact.projectile;
  switch (p.type) {
    case 'flashbang':
      return [arena.triggerFlashbang()];
    case 'grenade':
      return arena.triggerAoeDamage(p.damage, { labelPrefix: '高爆', color: '#fbbf24' });
    case 'fireball':
      return arena.triggerAoeDamage(p.damage, { burn: true, labelPrefix: '烈焰', color: '#fb923c' });
    case 'icelance':
      return arena.fireWeapon(arena.activeSpecs.frost_prism, sample(impact), {
        damageMult: 4.5, apOverride: true, shatter: true, chillAdd: 40,
      });
    case 'missile':
      return p.targetId ? arena.resolveAstralSalvo([p.targetId], p.damage) : undefined;
  }
}
