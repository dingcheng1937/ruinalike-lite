import type { HudSnapshot } from '../../packages/modules/depth-combat/hud';
import type { Part } from '../../packages/modules/depth-combat/engine/track';

export type HudEnemy = HudSnapshot['enemies'][number];
export type HudWeapon = NonNullable<HudSnapshot['weapon']>;
export type HudStrike = HudSnapshot['strikes'][number];

export interface ProjectedEnemy {
  uid: string;
  x: number; // 0..1 normalized corridor width (with subtle walk sway)
  y: number; // 0..1 top of sprite (with subtle walk bob)
  baseX: number; // 0..1 stable lane X (no walk sway)
  baseY: number; // 0..1 stable sprite top Y (no walk bob)
  height: number; // 0..1 fraction of corridor height
  width: number; // 0..1 fraction of corridor width
  footY: number; // 0..1 bottom anchor
  headY: number; // 0..1 top anchor for badge/tell
  zIndex: number;
  lane: number; // -1..1
  scale: number;
  strideX: number;
  strideY: number;
}

export interface PartButtonLayout {
  key: string;
  enemy: string;
  part: Part;
  /** Button center in normalized corridor coords (0..1). */
  x: number;
  y: number;
  /** Anchor point on enemy body in normalized corridor coords (0..1). */
  anchorX: number;
  anchorY: number;
  side: -1 | 1;
}

export interface ActiveStrike {
  strike: HudStrike;
  age: number;
  duration: number;
  progress: number;
}

export interface EnemyVisualInfo {
  sheet: 'default' | 'brute';
  pose: number;
  unknown: boolean;
  silhouetteLabel: string;
}

export interface WeaponVisualInfo {
  kind: 'shot' | 'spread' | 'knife';
  x: number;
  width: number;
  muzzleX: number;
  muzzleY: number;
}

export const SPRITE_ASPECT = 160 / 300;
const BUTTON_WIDTH_PX = 64;
const BUTTON_HEIGHT_PX = 28;
const BUTTON_GAP_X_PX = 8;
const BUTTON_GAP_Y_PX = 6;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function isUnknownEnemy(enemy: HudEnemy): boolean {
  return enemy.parts.length === 1 && enemy.parts[0].part === 'shell';
}

export function distanceBandHint(distance: number): {
  label: string;
  tone: 'contact' | 'near' | 'mid' | 'far';
} {
  if (distance <= 1.6) return { label: '贴脸', tone: 'contact' };
  if (distance <= 4) return { label: '近距', tone: 'near' };
  if (distance <= 8) return { label: '中距', tone: 'mid' };
  return { label: '远距', tone: 'far' };
}

export function windupRatio(enemy: HudEnemy): number {
  if (enemy.windup <= 0 || enemy.charge <= 0) return 0;
  return clamp(enemy.charge / enemy.windup, 0, 1);
}

export function windupTone(enemy: HudEnemy): 'idle' | 'warm' | 'hot' | 'critical' | 'defended' {
  if (enemy.defended && enemy.charge > 0) return 'defended';
  const ratio = windupRatio(enemy);
  if (ratio <= 0) return 'idle';
  if (ratio >= 0.78 || enemy.pursuing) return 'critical';
  if (ratio >= 0.45) return 'hot';
  return 'warm';
}

/**
 * Pure visual fallback mapping from HudSnapshot v0.1 fields.
 * Does not affect gameplay or assume unexposed engine fields.
 */
export function resolveEnemyVisual(
  enemy: HudEnemy,
  hasRecentHit: boolean,
): EnemyVisualInfo {
  const unknown = isUnknownEnemy(enemy);
  const isHeavy = /重甲|守卫|电锯|屠夫|brute|heavy/i.test(enemy.name);
  let pose = 0;
  if (enemy.down > 0) pose = 3;
  else if (hasRecentHit) pose = 2;
  else if (enemy.charge > 0 || enemy.ranged) pose = 1;
  return {
    sheet: isHeavy ? 'brute' : 'default',
    pose,
    unknown,
    silhouetteLabel: unknown ? '未知躯壳' : isHeavy ? '重型威胁' : enemy.ranged ? '远程威胁' : '近战威胁',
  };
}

/**
 * Pure visual fallback mapping for the held weapon foreground sprite.
 */
export function resolveWeaponVisual(weapon: HudWeapon): WeaponVisualInfo {
  if (weapon.ammo === null) {
    return { kind: 'knife', x: 0.76, width: 0.28, muzzleX: 0.69, muzzleY: 0.62 };
  }
  if (/霰弹|shotgun|m870|散弹/i.test(weapon.name)) {
    return { kind: 'spread', x: 0.56, width: 0.44, muzzleX: 0.53, muzzleY: 0.66 };
  }
  return { kind: 'shot', x: 0.76, width: 0.27, muzzleX: 0.7, muzzleY: 0.68 };
}

/**
 * Continuous depth projection for up to 3 corridor enemies.
 * Keeps lanes well separated even when distances nearly overlap (e.g. 2.0 / 2.2 / 2.4 m).
 */
export function projectEnemy(
  enemy: HudEnemy,
  index: number,
  total: number,
  stageAspect: number,
  reducedMotion = false,
): ProjectedEnemy {
  const count = Math.max(1, total);
  // Spread enemies symmetrically across the corridor width; keep outer lanes clear of edges.
  const laneSpan = count === 1 ? 0 : count === 2 ? 0.56 : 0.64;
  const lane = count === 1 ? 0 : ((index / (count - 1)) * 2 - 1) * laneSpan;
  const d = Math.max(0.6, enemy.distance);
  const chargeBoost = !reducedMotion && enemy.charge > 0 && !enemy.ranged
    ? Math.pow(windupRatio(enemy), 3) * 0.1
    : 0;
  const height = clamp(3.0 / (d + 3.25) + chargeBoost, 0.34, 0.66);
  const width = height * SPRITE_ASPECT * clamp(stageAspect, 0.4, 1.1);
  const depthPull = clamp(0.76 + 1.8 / (d + 3.2), 0.72, 1.02);
  const stride = !reducedMotion && enemy.down <= 0 && enemy.charge <= 0 && d > 1.8;
  const strideX = stride ? Math.sin(d * 5.2 + index * 1.4) * height * 0.012 : 0;
  const strideY = stride ? Math.abs(Math.sin(d * 5.2 + index * 1.4)) * height * 0.014 : 0;
  const baseX = clamp(0.5 + lane * 0.46 * depthPull, 0.15, 0.85);
  const baseFootY = clamp(0.72 + height * 0.28, 0.66, 0.96);
  const baseY = baseFootY - height;
  const x = clamp(baseX + strideX, 0.15, 0.85);
  const footY = clamp(baseFootY - strideY, 0.62, 0.96);
  const y = footY - height;
  const headY = clamp(baseY, 0.08, 0.62);
  const zIndex = 40 + Math.round((12 - Math.min(12, d)) * 4) + (enemy.charge > 0 ? 6 : 0);
  return {
    uid: enemy.uid,
    x,
    y,
    baseX,
    baseY,
    height,
    width,
    footY,
    headY,
    zIndex,
    lane,
    scale: height / 0.78,
    strideX,
    strideY,
  };
}

/** Map a normalized enemy-local part coord into normalized corridor coords. */
export function partAnchor(
  projected: ProjectedEnemy,
  part: { x: number; y: number },
): { x: number; y: number } {
  return {
    x: clamp(projected.x + (part.x - 0.5) * projected.width, 0.04, 0.96),
    y: clamp(projected.y + part.y * projected.height, 0.12, 0.92),
  };
}

/**
 * Generates reachable, non-overlapping part button coordinates for all living enemies.
 * Respects enemy local normalized coords while resolving collisions in pixel space.
 */
export function layoutPartButtons(
  enemies: readonly HudEnemy[],
  projectedMap: ReadonlyMap<string, ProjectedEnemy>,
  stageWidth: number,
  stageHeight: number,
): PartButtonLayout[] {
  const w = Math.max(480, stageWidth);
  const h = Math.max(280, stageHeight);
  const padX = BUTTON_WIDTH_PX / 2 + 8;
  const padTop = 112; // Leave generous headroom for enemy overhead badge + windup bar
  const padBottom = BUTTON_HEIGHT_PX / 2 + 12;

  const nodes: (PartButtonLayout & { px: number; py: number; halfW: number; halfH: number })[] = [];
  const total = enemies.length;

  enemies.forEach((enemy, eIdx) => {
    const p = projectedMap.get(enemy.uid);
    if (!p) return;

    // Sort enemy parts vertically by normalized Y so stacking order feels anatomical.
    const sorted = [...enemy.parts].sort((a, b) => a.y - b.y || a.x - b.x);
    // Choose default outward side per lane to keep center sightlines open.
    const baseSide: -1 | 1 = total === 3 && eIdx === 1
      ? 1
      : p.baseX <= 0.5
        ? -1
        : 1;

    // Anchor floating button columns steadily per lane so walking enemies never jitter click targets.
    const laneButtonX =
      total === 1
        ? 0.5
        : total === 2
          ? eIdx === 0
            ? 0.32
            : 0.68
          : eIdx === 0
            ? 0.21
            : eIdx === 1
              ? 0.5
              : 0.79;
    const columnOffsetPx = total === 1 ? Math.max(w * 0.14, 118) : Math.max(w * 0.11, 86);
    const columnTopPx = clamp(h * 0.32, padTop, h - padBottom - sorted.length * (BUTTON_HEIGHT_PX + 8));

    sorted.forEach((partObj, pIdx) => {
      const anchor = partAnchor(p, partObj);
      const isRightSidePart = partObj.part === 'hand' || partObj.part === 'weak';
      let side: -1 | 1 = baseSide;
      if (total === 1) {
        side = isRightSidePart ? 1 : -1;
      } else if (total === 3 && eIdx === 1) {
        // Middle enemy places left/right buttons tightly above shoulders/legs to avoid side enemies.
        side = isRightSidePart || pIdx % 2 === 1 ? 1 : -1;
      } else if (isRightSidePart && total <= 2) {
        side = 1;
      }

      const targetX = clamp(
        laneButtonX * w + side * (partObj.part === 'shell' ? columnOffsetPx + 14 : columnOffsetPx),
        padX,
        w - padX,
      );
      const rowStep = BUTTON_HEIGHT_PX + BUTTON_GAP_Y_PX + 10;
      const targetY = clamp(
        total === 1
          ? columnTopPx + (partObj.y - 0.1) * h * 0.52
          : h * 0.34 + pIdx * rowStep,
        padTop,
        h - padBottom,
      );
      const halfW = (partObj.part === 'shell' || partObj.part === 'hand' ? 76 : BUTTON_WIDTH_PX) / 2;
      const halfH = BUTTON_HEIGHT_PX / 2;

      nodes.push({
        key: `${enemy.uid}-${partObj.part}`,
        enemy: enemy.uid,
        part: partObj.part,
        x: targetX / w,
        y: targetY / h,
        anchorX: anchor.x,
        anchorY: anchor.y,
        side,
        px: targetX,
        py: targetY,
        halfW,
        halfH,
      });
    });
  });

  // First pass: keep same-side buttons packed cleanly and separated vertically.
  const groups = new Map<string, typeof nodes>();
  for (const node of nodes) {
    const gKey = `${node.enemy}:${node.side}`;
    const list = groups.get(gKey) ?? [];
    list.push(node);
    groups.set(gKey, list);
  }
  for (const list of groups.values()) {
    list.sort((a, b) => a.py - b.py);
    // For compact multi-button columns, center around the enemy's mid torso band.
    if (total === 3 && list.length <= 2) {
      const midY = h * 0.52;
      const step = BUTTON_HEIGHT_PX + BUTTON_GAP_Y_PX + 10;
      list.forEach((item, idx) => {
        item.py = midY + (idx - (list.length - 1) / 2) * step;
      });
    }
    for (let i = 1; i < list.length; i += 1) {
      const prev = list[i - 1];
      const curr = list[i];
      const minGap = prev.halfH + curr.halfH + BUTTON_GAP_Y_PX;
      if (curr.py - prev.py < minGap) {
        curr.py = prev.py + minGap;
      }
    }
    const maxAllowed = h - padBottom;
    const overflow = list[list.length - 1].py - maxAllowed;
    if (overflow > 0) {
      for (const item of list) item.py = Math.max(padTop, item.py - overflow);
    }
  }

  // Second pass: iterative AABB repulsion across all enemies (keeps all 15 buttons clickable).
  for (let iter = 0; iter < 8; iter += 1) {
    let moved = false;
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        const a = nodes[i];
        const b = nodes[j];
        const dx = b.px - a.px;
        const dy = b.py - a.py;
        const overlapX = a.halfW + b.halfW + BUTTON_GAP_X_PX - Math.abs(dx);
        const overlapY = a.halfH + b.halfH + BUTTON_GAP_Y_PX - Math.abs(dy);
        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          if (overlapY <= overlapX || a.enemy === b.enemy) {
            const push = overlapY / 2 + 0.5;
            const sign = dy >= 0 ? 1 : -1;
            a.py -= sign * push;
            b.py += sign * push;
          } else {
            const push = overlapX / 2 + 0.5;
            const sign = dx >= 0 ? 1 : -1;
            a.px -= sign * push;
            b.px += sign * push;
          }
          a.px = clamp(a.px, a.halfW + 6, w - a.halfW - 6);
          b.px = clamp(b.px, b.halfW + 6, w - b.halfW - 6);
          a.py = clamp(a.py, padTop, h - padBottom);
          b.py = clamp(b.py, padTop, h - padBottom);
        }
      }
    }
    if (!moved) break;
  }

  return nodes.map(({ key, enemy, part, px, py, anchorX, anchorY, side }) => ({
    key,
    enemy,
    part,
    x: px / w,
    y: py / h,
    anchorX,
    anchorY,
    side,
  }));
}

export function strikeDuration(strike: HudStrike): number {
  if (strike.kind === 'hurt') return strike.hp > 0 ? 680 : 620;
  if (strike.effects.length > 0) return 1100;
  return 760;
}

/**
 * Tracks seen strikes by seq and resets cleanly whenever simulated time rewinds (restart).
 * Presentation timing is derived strictly from simulated ms delta.
 */
export class StrikeTracker {
  private lastTime = -1;
  private seen = new Set<number>();
  private cache = new Map<number, HudStrike>();

  sync(state: HudSnapshot): ActiveStrike[] {
    if (state.time < this.lastTime || (state.strikes.length === 0 && state.time === 0)) {
      this.seen.clear();
      this.cache.clear();
    }
    this.lastTime = state.time;

    for (const strike of state.strikes) {
      if (!this.seen.has(strike.seq)) {
        this.seen.add(strike.seq);
        this.cache.set(strike.seq, strike);
      }
    }

    const active: ActiveStrike[] = [];
    for (const [seq, strike] of this.cache) {
      const age = state.time - strike.time;
      const duration = strikeDuration(strike);
      if (age < 0 || age > duration + 400) {
        if (age > duration + 400) this.cache.delete(seq);
        continue;
      }
      if (age <= duration) {
        active.push({
          strike,
          age,
          duration,
          progress: clamp(age / duration, 0, 1),
        });
      }
    }
    active.sort((a, b) => b.strike.seq - a.strike.seq);
    return active;
  }

  reset(): void {
    this.lastTime = -1;
    this.seen.clear();
    this.cache.clear();
  }
}

export function formatSeconds(ms: number): string {
  return (Math.max(0, ms) / 1000).toFixed(1) + 's';
}

export function defenseResultText(strike: HudStrike): string {
  if (strike.effects.includes('挥空')) return '挥空';
  if (strike.effects.includes('完美弹反')) return '精准弹反';
  if (strike.effects.some((item) => item.includes('护盾'))) return '护盾全挡';
  const guardLabel = strike.effects.find((item) => /格挡|招架/.test(item));
  return `${guardLabel ? `${guardLabel} ` : ''}${strike.hp > 0 ? `−${strike.hp} HP` : '全挡'}`;
}
