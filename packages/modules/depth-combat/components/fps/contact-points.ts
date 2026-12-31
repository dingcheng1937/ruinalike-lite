import type { ArenaEvent, FpsArenaEngine } from '../../engine/fps-arena-engine';
import type { Part } from '../../engine/track';
import { legY, type SpriteAssetBank } from '../hud/fps-sprite-collider';
import { captureContact, projectContact, type DrillView } from './drill-view';
import type { ImpactPoint } from './duel-impact';
import type { WorldEnemyLayout } from './fps-stage-helpers';

export function partPosition(l: WorldEnemyLayout, spriteBank: SpriteAssetBank, part: Part) {
  const point = spriteBank.forEnemy(l.enemy.spec.id).getPartLocalCenter(l.sheet, l.pose, l.parts, part);
  return spritePoint(l, point);
}

export function spritePoint(l: WorldEnemyLayout, point: { lx: number; ly: number }) {
  const rise = l.height * (1 - legY(point.lx / 160, point.ly / 300, l.stride, false, l.crouchDrop));
  const angle = l.swayAngle * .08;
  const dx = (point.lx / 160 - .5) * l.width;
  return {
    x: l.x + dx * Math.cos(angle) + rise * Math.sin(angle),
    y: l.y - rise * Math.cos(angle) + dx * Math.sin(angle),
  };
}

export function bracerPoint(l: WorldEnemyLayout, bank: SpriteAssetBank) {
  const cuff = bank.forEnemy(l.enemy.spec.id).cels.get(l.pose)?.bracer;
  return cuff && spritePoint(l, cuff);
}

// A sweep has no pixel target. If the torso has left the viewport, use
// a visible part of the same silhouette. Precision and armor hits stay exact.
export function sweepPoint(l: WorldEnemyLayout, bank: SpriteAssetBank, part: Part = 'body') {
  const center = partPosition(l, bank, part);
  if (part !== 'body' || (center.y >= 110 && center.y <= 640)) return center;
  const edge = partPosition(l, bank, center.y < 110 ? 'legs' : 'head');
  const dy = edge.y - center.y;
  const t = dy ? Math.min(1, Math.max(0, ((center.y < 110 ? 110 : 640) - center.y) / dy)) : 0;
  return { x: center.x + (edge.x - center.x) * t, y: center.y + dy * t };
}

// Only a settled hit gets a contact point. For a sweep, use the visible
// pre-impact body. A thrust already has its exact alpha-tested coordinates.
export function contactPoint(a: FpsArenaEngine, bank: SpriteAssetBank,
  frames: readonly WorldEnemyLayout[], event: ArenaEvent, worldWidth: number): ImpactPoint | undefined {
  const l = frames.find(f => f.enemy.uid === event.enemyUid);
  if (!l || !a.corridor || !event.isQuickKnife || event.kind !== 'hit') return;
  const metal = event.duelHit && (event.isArmor || event.duelHit.defense === 'break');
  const point = metal ? bracerPoint(l, bank) ?? sweepPoint(l, bank)
    : event.wx !== undefined && event.wy !== undefined ? { x: event.wx, y: event.wy }
    : sweepPoint(l, bank, event.duelHit ? l.enemy.recentHitPart : event.part);
  const contact = captureContact(a.corridor, point.x, point.y, Math.max(.85, l.enemy.visualDistance),
    a.tactical?.crouchProgress ?? 0);
  // Choose the label side once so camera recoil cannot flip it across the face.
  const right = point.x < 150 || (point.x > worldWidth * .57 && point.x < worldWidth - 150);
  return { ...contact, labelSide: right ? 1 : -1 };
}

export function visibleContact(a: FpsArenaEngine, point: ImpactPoint, view?: DrillView) {
  if (!a.corridor) return;
  const p = projectContact(a.corridor, point, a.tactical?.crouchProgress ?? 0);
  if (p && !view?.covers(p.x, p.y, point.z - a.corridor.z)) return p;
}
