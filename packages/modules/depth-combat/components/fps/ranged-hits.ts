import { roomSurface } from '../../../../combat-space/tactical-projection.ts';
import type { FpsArenaEngine } from '../../engine/fps-arena-engine.ts';
import type { ArenaEnemy, PelletHitInput } from '../../engine/fps-arena-types.ts';
import { screenToWorld, type FpsCamera, type FpsViewport } from '../../engine/fps-ballistics.ts';
import type { FpsWeaponSpec } from '../../engine/fps-weapons.ts';
import type { ImpactMaterial } from '../hud/fps-vfx.ts';

type Point = { x: number; y: number };
type PropContact = Point & { prop: { id: string }; size: number };

// Only the data needed from hitTestWorldAll. Headless callers need no sprite
// bank, canvas or render pose to replay a trace.
export interface ShotTrace {
  bay?: number;
  axe?: { id: string };
  prop?: PropContact;
  hits: ReadonlyArray<{
    layout: { enemy: ArenaEnemy };
    part: PelletHitInput['part'];
    eye?: PelletHitInput['eye'];
    lx: number;
    ly: number;
  }>;
}

export function pelletHitsAt(query: ShotTrace, point: Point, hits: PelletHitInput[] = []): PelletHitInput[] {
  for (const { layout, part, lx, ly, eye } of query.hits) {
    hits.push({ enemyUid: layout.enemy.uid, part, lx, ly, wx: point.x, wy: point.y, ...(eye && { eye }) });
  }
  return hits;
}

export function impactMaterials(
  arena: FpsArenaEngine, point: Point, query: ShotTrace, viewport: FpsViewport,
): ImpactMaterial[] {
  if (query.bay !== undefined) return ['wood'];
  if (query.axe || query.prop) return ['metal'];
  if (!query.hits.length) {
    return [roomSurface(point.x, point.y, viewport.worldW, viewport.worldH, arena.room,
      arena.tactical?.position ?? 0, arena.tactical?.crouchProgress ?? 0)];
  }
  return query.hits.map(({ layout: { enemy }, part }) => {
    if ((enemy.shieldHp > 0 && arena.blindMs <= 0) || part === 'shell' ||
        (!arena.activeWeapon.ap && enemy.spec.elite && part === 'body')) return 'metal';
    return enemy.spec.impactMaterial ?? (part === 'head' ? 'head' : 'body');
  });
}

// Sample every pellet before committing the shot. The real scene query owns
// visibility and penetration. A rejected shot must not touch the environment.
export function collectHitscan(
  arena: FpsArenaEngine,
  weapon: FpsWeaponSpec,
  pellets: readonly { sx: number; sy: number }[],
  viewport: FpsViewport,
  camera: FpsCamera,
  trace: (x: number, y: number, penetrate: boolean) => ShotTrace,
) {
  const hits: PelletHitInput[] = [];
  const axes = new Map<string, Point>();
  const crates = new Map<number, number>();
  const props = new Map<string, PropContact>();
  const contacts: Array<Point & { material: ImpactMaterial }> = [];
  for (const { sx, sy } of pellets) {
    const point = screenToWorld(sx, sy, viewport, camera);
    const query = trace(point.x, point.y, !!weapon.pierce);
    for (const material of impactMaterials(arena, point, query, viewport)) {
      contacts.push({ ...point, material });
    }
    if (query.bay !== undefined) {
      crates.set(query.bay, (crates.get(query.bay) ?? 0) + weapon.damage);
    }
    if (query.axe) axes.set(query.axe.id, point);
    if (query.prop) props.set(query.prop.prop.id, query.prop);
    pelletHitsAt(query, point, hits);
  }
  return { hits, axes, crates, props, contacts, hitObject: Boolean(crates.size || axes.size || props.size) };
}
