import { headAnchors } from '@combat-art';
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

export interface EnemyPartRegion {
  part: Part;
  x: number; // center in 160x300 sprite space
  y: number;
  w: number;
  h: number;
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
const BUTTON_WIDTH_PX = 56;
const BUTTON_HEIGHT_PX = 24;
const BUTTON_GAP_X_PX = 6;
const BUTTON_GAP_Y_PX = 5;

export type CaseItemCategory =
  | 'weapon'
  | 'blade'
  | 'medical'
  | 'attachment'
  | 'tactical'
  | 'ammo'
  | 'other';

export interface CaseItemLayout {
  uid: string;
  name: string;
  category: CaseItemCategory;
  minX: number;
  minY: number;
  spanW: number;
  spanH: number;
  centerX: number; // normalized 0..1 inside board
  centerY: number; // normalized 0..1 inside board
  cells: readonly { x: number; y: number }[];
  consumed: boolean;
  durability?: number;
  bindable: boolean;
  boundSlots: number[]; // 1-based slot indices
  isBlade: boolean;
  isActiveWeapon: boolean;
  isAdjacentToActiveWeapon: boolean;
}

export interface CaseAdjacencyLink {
  fromUid: string;
  toUid: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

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
    return { kind: 'knife', x: 0.85, width: 0.22, muzzleX: 0.78, muzzleY: 0.72 };
  }
  if (/霰弹|shotgun|m870|散弹/i.test(weapon.name)) {
    return { kind: 'spread', x: 0.83, width: 0.29, muzzleX: 0.70, muzzleY: 0.60 };
  }
  return { kind: 'shot', x: 0.88, width: 0.22, muzzleX: 0.80, muzzleY: 0.68 };
}

/**
 * Continuous depth projection for up to 3 corridor enemies.
 * Grounds enemies onto the walkable perspective corridor floor (avoiding side walls).
 */
export function projectEnemy(
  enemy: HudEnemy,
  index: number,
  total: number,
  stageAspect: number,
  reducedMotion = false,
): ProjectedEnemy {
  const count = Math.max(1, total);
  // Keep outer lanes inside the walkable corridor floor width, not on side walls.
  const laneSpan = count === 1 ? 0 : count === 2 ? 0.36 : 0.44;
  const lane = count === 1 ? 0 : ((index / (count - 1)) * 2 - 1) * laneSpan;
  const d = Math.max(0.6, enemy.distance);
  const chargeBoost = !reducedMotion && enemy.charge > 0 && !enemy.ranged
    ? Math.pow(windupRatio(enemy), 3) * 0.08
    : 0;
  const height = clamp(2.85 / (d + 3.2) + chargeBoost, 0.34, 0.68);
  const width = (height * SPRITE_ASPECT) / clamp(stageAspect, 0.8, 3.0);
  const depthPull = clamp(0.76 + 1.8 / (d + 3.2), 0.72, 1.02);
  const stride = !reducedMotion && enemy.down <= 0 && enemy.charge <= 0 && d > 1.8;
  const strideX = stride ? Math.sin(d * 5.2 + index * 1.4) * height * 0.01 : 0;
  const strideY = stride ? Math.abs(Math.sin(d * 5.2 + index * 1.4)) * height * 0.012 : 0;
  const baseX = clamp(0.5 + lane * 0.56 * depthPull, 0.26, 0.74);
  const baseFootY = clamp(0.68 + height * 0.36, 0.62, 0.91);
  const baseY = baseFootY - height;
  const x = clamp(baseX + strideX, 0.26, 0.74);
  const footY = clamp(baseFootY - strideY, 0.60, 0.91);
  const y = footY - height;
  const headY = clamp(baseY, 0.09, 0.62);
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

/**
 * Quantized stable hit-target projection so continuously walking enemies
 * never wobble clickboxes under the cursor or fail click stability checks.
 */
export function projectEnemyStable(
  enemy: HudEnemy,
  index: number,
  total: number,
  stageAspect: number,
): ProjectedEnemy {
  const quantizedDistance = Math.round(enemy.distance * 2) / 2;
  return projectEnemy(
    { ...enemy, distance: quantizedDistance, charge: 0 },
    index,
    total,
    stageAspect,
    true,
  );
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
 * Computes anatomical part hit regions in 160x300 sprite space aligned with
 * headAnchors and TrackField.vue's region() coordinates.
 * Order goes back-to-front for hit layering: body -> legs -> head -> hand -> weak.
 */
export function enemyPartBoxes(
  sheet: 'default' | 'brute',
  pose: number,
  parts: readonly HudEnemy['parts'][number][],
): EnemyPartRegion[] {
  const safePose = clamp(pose, 0, 3);
  const head = headAnchors[sheet]?.[safePose] ?? [80, 92];
  const kneel = safePose === 3;
  const special = sheet === 'brute';
  const regionFor = (part: Part): EnemyPartRegion => {
    const a = parts.find((p) => p.part === part);
    switch (part) {
      case 'shell':
        return { part, x: 80, y: 150, w: 128, h: 256 };
      case 'head':
        return {
          part,
          x: head[0],
          y: kneel ? head[1] : clamp(head[1] - 6, 48, 180),
          w: special ? 52 : 46,
          h: special ? 52 : 48,
        };
      case 'legs': {
        const top = kneel ? 228 : special ? 204 : 186;
        return { part, x: 80, y: (300 + top) / 2, w: 94, h: 300 - top - 6 };
      }
      case 'hand': {
        const [x, y] = (special
          ? [
              [70, 170],
              [38, 96],
              [45, 183],
              [56, 244],
            ]
          : [
              [42, 182],
              [87, 56],
              [57, 166],
              [74, 254],
            ])[safePose] ?? [80, 150];
        return { part, x, y, w: safePose === 1 ? 66 : 48, h: safePose === 1 ? 58 : 48 };
      }
      case 'weak': {
        const defaultX = special ? 104 : 96;
        const defaultY = kneel ? 198 : 138;
        return {
          part,
          x: clamp(a ? defaultX : defaultX, 42, 120),
          y: defaultY,
          w: 36,
          h: 36,
        };
      }
      case 'body':
        return {
          part,
          x: kneel ? 80 : 88,
          y: kneel ? 210 : 168,
          w: 58,
          h: 52,
        };
    }
  };

  // Back-to-front draw order so precision targets (head/hand/weak) always sit above torso.
  const order: Part[] = ['shell', 'body', 'legs', 'head', 'hand', 'weak'];
  const present = new Set(parts.map((p) => p.part));
  return order.filter((p) => present.has(p)).map(regionFor);
}

/** Convert a 160x300 sprite-local box center into normalized stage coordinates. */
export function spriteRegionAnchor(
  projected: ProjectedEnemy,
  region: EnemyPartRegion,
): { x: number; y: number } {
  return {
    x: clamp(projected.x + (region.x / 160 - 0.5) * projected.width, 0.04, 0.96),
    y: clamp(projected.y + (region.y / 300) * projected.height, 0.08, 0.92),
  };
}

/** Compute clean floating placement for the single RE4R hover/preselect reticle tooltip. */
export function partTooltipPoint(
  projected: ProjectedEnemy,
  region: EnemyPartRegion,
): { x: number; y: number; side: 'left' | 'right' } {
  const anchor = spriteRegionAnchor(projected, region);
  const side: 'left' | 'right' = anchor.x > 0.68 ? 'left' : 'right';
  const offsetX = side === 'right' ? 0.028 : -0.028;
  return {
    x: clamp(anchor.x + offsetX, 0.08, 0.92),
    y: clamp(anchor.y, 0.14, 0.84),
    side,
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
  const padTop = 104; // Leave clean headroom for enemy overhead badge + windup bar
  const padBottom = BUTTON_HEIGHT_PX / 2 + 26;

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
            ? 0.34
            : 0.66
          : eIdx === 0
            ? 0.29
            : eIdx === 1
              ? 0.5
              : 0.71;
    const columnOffsetPx = total === 1 ? Math.max(w * 0.13, 108) : Math.max(w * 0.095, 72);
    const columnTopPx = clamp(h * 0.31, padTop, h - padBottom - sorted.length * (BUTTON_HEIGHT_PX + 7));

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

export function classifyItemCategory(name: string, durability?: number): CaseItemCategory {
  if (/霰弹|手枪|pistol|shotgun|m870|银鹰|9mm/i.test(name) && !/弹药|弹匣|弹盒|ammo|shell/i.test(name)) {
    return 'weapon';
  }
  if (/弹药|弹匣|弹盒|霰弹|ammo|shell/i.test(name)) return 'ammo';
  if (/刀|knife|blade/i.test(name) || durability !== undefined) return 'blade';
  if (/急救|草药|药|spray|herb|med/i.test(name)) return 'medical';
  if (/护盾|机芯|瞄具|装弹|收束|护腕|ward|core|laser|loader|choke|mod/i.test(name)) {
    return 'attachment';
  }
  if (/闪光|情报|flare|flash|intel|notes/i.test(name)) return 'tactical';
  return 'other';
}

function areCellsAdjacent(
  aCells: readonly { x: number; y: number }[],
  bCells: readonly { x: number; y: number }[],
): boolean {
  for (const a of aCells) {
    for (const b of bCells) {
      if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1) return true;
    }
  }
  return false;
}

/**
 * Merges multi-cell board items into single bounding-box tiles and computes
 * orthogonal attachment adjacency links to the active weapon (or any weapon).
 */
export function buildCaseItemLayouts(state: HudSnapshot): {
  items: CaseItemLayout[];
  adjacencyLinks: CaseAdjacencyLink[];
} {
  const { cols, rows } = state.board;
  const safeCols = Math.max(1, cols);
  const safeRows = Math.max(1, rows);
  const activeWeaponUid = state.weapon?.uid ?? '';

  const boundByUid = new Map<string, number[]>();
  state.slots.forEach((slot, idx) => {
    if (!slot.uid || slot.disabled) return;
    const list = boundByUid.get(slot.uid) ?? [];
    list.push(idx + 1);
    boundByUid.set(slot.uid, list);
  });

  const items: CaseItemLayout[] = [];
  for (const item of state.board.items) {
    if (!item.cells.length) continue;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const cell of item.cells) {
      if (cell.x < minX) minX = cell.x;
      if (cell.y < minY) minY = cell.y;
      if (cell.x > maxX) maxX = cell.x;
      if (cell.y > maxY) maxY = cell.y;
    }
    const spanW = maxX - minX + 1;
    const spanH = maxY - minY + 1;
    items.push({
      uid: item.uid,
      name: item.name,
      category: classifyItemCategory(item.name, item.durability),
      minX,
      minY,
      spanW,
      spanH,
      centerX: (minX + spanW / 2) / safeCols,
      centerY: (minY + spanH / 2) / safeRows,
      cells: item.cells,
      consumed: item.consumed,
      durability: item.durability,
      bindable: item.bindable,
      boundSlots: boundByUid.get(item.uid) ?? [],
      isBlade: item.uid === state.blade,
      isActiveWeapon: item.uid === activeWeaponUid,
      isAdjacentToActiveWeapon: false,
    });
  }

  const targetWeapons = activeWeaponUid
    ? items.filter((item) => item.uid === activeWeaponUid)
    : items.filter((item) => item.category === 'weapon');

  const adjacencyLinks: CaseAdjacencyLink[] = [];
  for (const mod of items) {
    if (mod.category !== 'attachment' || mod.consumed) continue;
    for (const weapon of targetWeapons) {
      if (weapon.uid === mod.uid) continue;
      if (areCellsAdjacent(mod.cells, weapon.cells)) {
        mod.isAdjacentToActiveWeapon = true;
        adjacencyLinks.push({
          fromUid: mod.uid,
          toUid: weapon.uid,
          x1: mod.centerX,
          y1: mod.centerY,
          x2: weapon.centerX,
          y2: weapon.centerY,
        });
      }
    }
  }

  return { items, adjacencyLinks };
}
