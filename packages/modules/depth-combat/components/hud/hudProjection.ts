import { actionGeometry, BEND } from './action-frames.ts';
import { headAnchors } from '@combat-art';
import type { Part } from '../../engine/track';
import { CORRIDOR_CAMERA_SPEC } from '../../../../combat-space/tactical-projection';

export interface HudEnemy {
  readonly uid: string;
  readonly name: string;
  readonly hp: number;
  readonly maxHp: number;
  readonly distance: number;
  readonly down: number;
  readonly ranged: boolean;
  readonly pursuing: boolean;
  readonly defended: boolean;
  readonly charge: number;
  readonly perfectMs: number;
  readonly yellow: boolean;
  readonly windup: number;
  readonly executable: boolean;
  readonly parts: readonly { readonly part: Part; readonly x: number; readonly y: number }[];
}

export interface HudWeapon {
  readonly uid: string;
  readonly name: string;
  readonly ammo: number | null;
  readonly draw: number;
  readonly cooldown: number;
  readonly remaining: number;
  readonly status: string;
  readonly cores: readonly {
    readonly uid: string;
    readonly name: string;
    readonly triggered: boolean;
    readonly remaining: number;
  }[];
}

export interface HudStrike {
  readonly seq: number;
  readonly time: number;
  readonly kind: string;
  readonly enemy?: string;
  readonly part?: Part;
  readonly hp: number;
  readonly stance: number;
  readonly effects: readonly string[];
}

export interface HudSnapshot {
  readonly time: number;
  readonly blade: string;
  readonly knife: number;
  readonly guardCost: number;
  readonly guardRecovery: number;
  readonly canGuard: boolean;
  readonly weapon?: HudWeapon;
  readonly slots: readonly { readonly uid: string; readonly name: string; readonly disabled: boolean }[];
  readonly board: {
    readonly cols: number;
    readonly rows: number;
    readonly items: readonly {
      readonly uid: string;
      readonly name: string;
      readonly cells: readonly { readonly x: number; readonly y: number }[];
      readonly consumed: boolean;
      readonly durability?: number;
      readonly bindable: boolean;
    }[];
  };
  readonly enemies: readonly HudEnemy[];
  readonly strikes: readonly HudStrike[];
}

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
  sheet: 'default' | 'brute' | 'latcher';
  pose: number;
  unknown: boolean;
  silhouetteLabel: string;
}

export interface WeaponVisualInfo {
  kind: 'shot' | 'spread' | 'knife';
  x: number; // horizontal center fraction (0..1)
  width: number; // square sprite width fraction of stageWidth
  bottomPx: number; // CSS bottom offset in px
  muzzleLocalX: number; // 0..1 inside the 2x2 quadrant
  muzzleLocalY: number; // 0..1 inside the 2x2 quadrant
  /** Fallback normalized coords used when stage dims aren't supplied. */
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

/** Luminous shared grid seam bar between an adjacent mod and the active weapon. */
export interface CaseBorderConnector {
  key: string;
  orientation: 'h' | 'v';
  x1: number; // normalized 0..1 inside board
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

export interface ParryWindowSpec {
  cursorRatio: number;
  yellowStartRatio: number;
  perfectMs: number;
  remainingMs: number;
  inYellow: boolean;
  ready: boolean;
  tone: 'defended' | 'ready' | 'cooldown' | 'broken';
  label: string;
}

export function parryWindowSpec(
  enemy: HudEnemy,
  state: Pick<HudSnapshot, 'canGuard' | 'blade' | 'knife' | 'guardCost' | 'guardRecovery'>,
): ParryWindowSpec {
  const windup = Math.max(1, enemy.windup);
  const charge = clamp(enemy.charge, 0, windup);
  const isProjectile = enemy.ranged && !enemy.pursuing;
  const perfectMs = enemy.perfectMs;
  const remainingMs = Math.max(0, windup - charge);
  const cursorRatio = clamp(charge / windup, 0, 1);
  const yellowStartRatio = clamp(1 - perfectMs / windup, 0, 1);
  const hasBlade = !!state.blade && state.knife >= state.guardCost;
  const ready = !enemy.defended && state.canGuard && hasBlade;
  const inYellow = enemy.yellow && !enemy.defended;

  let tone: ParryWindowSpec['tone'] = 'ready';
  if (enemy.defended) tone = 'defended';
  else if (!hasBlade) tone = 'broken';
  else if (!state.canGuard || state.guardRecovery > 0) tone = 'cooldown';

  let label: string;
  if (enemy.defended) {
    label = '已格挡';
  } else if (tone === 'cooldown') {
    label = '前摇 · 防御冷却';
  } else if (tone === 'broken') {
    label = '前摇 · 刀损';
  } else if (inYellow) {
    label = '弹反 · 空格';
  } else if (enemy.pursuing) {
    label = '狂暴 · 空格';
  } else if (isProjectile) {
    label = '飞斧 · 空格';
  } else {
    label = '前摇 · 空格';
  }

  return {
    cursorRatio,
    yellowStartRatio,
    perfectMs,
    remainingMs,
    inYellow,
    ready,
    tone,
    label,
  };
}

/**
 * Pure visual fallback mapping from HudSnapshot v0.1 fields.
 * Does not affect gameplay or assume unexposed engine fields.
 */
export function resolveEnemyVisual(enemy: HudEnemy, hasRecentHit: boolean): EnemyVisualInfo {
  const unknown = isUnknownEnemy(enemy);
  const isHeavy = /重甲|守卫|电锯|屠夫|盾卫|督军|铁幕|执行者|brute|bulwark|warden|heavy/i.test(enemy.name);
  const isLatcher = /幼体|潜伏|猎手|latcher|crawler/i.test(enemy.name);
  let pose = 0;
  if (enemy.down > 0) pose = 3;
  else if (hasRecentHit) pose = 2;
  else if (enemy.charge > 0 || enemy.ranged) pose = 1;
  return {
    sheet: isLatcher ? 'latcher' : isHeavy ? 'brute' : 'default',
    pose,
    unknown,
    silhouetteLabel: unknown
      ? '未知躯壳'
      : isHeavy
        ? '重型威胁'
        : isLatcher
          ? '疾速威胁'
          : enemy.ranged
            ? '远程威胁'
            : '近战威胁',
  };
}

/**
 * Pure visual fallback mapping for the held weapon foreground sprite.
 * Local muzzle coordinates match the 2x2 hands.png quadrant artwork precisely.
 */
export function resolveWeaponVisual(weapon: HudWeapon): WeaponVisualInfo {
  if (weapon.ammo === null) {
    return {
      kind: 'knife',
      x: 0.84,
      width: 0.21,
      bottomPx: -18,
      muzzleLocalX: 0.1,
      muzzleLocalY: 0.08,
      muzzleX: 0.76,
      muzzleY: 0.71,
    };
  }
  if (/霰弹|shotgun|m870|散弹/i.test(weapon.name)) {
    return {
      kind: 'spread',
      x: 0.78,
      width: 0.28,
      bottomPx: -26,
      muzzleLocalX: 0.058,
      muzzleLocalY: 0.062,
      muzzleX: 0.656,
      muzzleY: 0.59,
    };
  }
  return {
    kind: 'shot',
    x: 0.84,
    width: 0.215,
    bottomPx: -6,
    muzzleLocalX: 0.175,
    muzzleLocalY: 0.072,
    muzzleX: 0.77,
    muzzleY: 0.68,
  };
}

/**
 * Exact real-time pixel muzzle position derived from the rendered square `.hud-grip` box,
 * including CSS `bottomPx`, `lowerPct` translateY and `rotateDeg` around `transform-origin: 50% 85%`.
 */
export function computeWeaponMuzzle(
  wv: WeaponVisualInfo,
  stageWidth: number,
  stageHeight: number,
  lowerPct = 0,
  rotateDeg = 0,
): { x: number; y: number } {
  const sw = Math.max(320, stageWidth);
  const sh = Math.max(200, stageHeight);
  const sizePx = wv.width * sw;
  const cx = wv.x * sw;
  const leftPx = cx - sizePx / 2;
  const topPx = sh - wv.bottomPx - sizePx + (lowerPct / 100) * sizePx;

  // Pivot matches CSS `transform-origin: 50% 85%`
  const pivotX = leftPx + sizePx * 0.5;
  const pivotY = topPx + sizePx * 0.85;
  const dx = leftPx + wv.muzzleLocalX * sizePx - pivotX;
  const dy = topPx + wv.muzzleLocalY * sizePx - pivotY;
  const rad = (rotateDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  return {
    x: pivotX + dx * cos - dy * sin,
    y: pivotY + dx * sin + dy * cos,
  };
}

/**
 * True pinhole 3D perspective projection matching CORRIDOR_CAMERA_SPEC.
 * Grounds enemies onto the real corridor floor and pulls far lanes cleanly
 * toward the vanishing point so distant enemies never clip into foreground doors.
 */
export function projectEnemy(
  enemy: HudEnemy,
  index: number,
  total: number,
  stageAspect: number,
  reducedMotion = false,
): ProjectedEnemy {
  const count = Math.max(1, total);
  const safeAspect = clamp(stageAspect, 0.9, 2.6);
  const tanHalfV = Math.tan(((CORRIDOR_CAMERA_SPEC.fovDeg / 2) * Math.PI) / 180);

  // World lane X kept well inside walkable floor width (corridor half-width = 2.3m)
  const worldX =
    count === 1
      ? 0
      : count === 2
        ? index === 0
          ? -0.78
          : 0.78
        : index === 0
          ? -1.16
          : index === 1
            ? 0
            : 1.16;
  const lane = count === 1 ? 0 : worldX / 1.16;

  // Gentle depth mapping keeps 10m visibly far inside the vanishing corridor
  const z = Math.max(1.25, enemy.distance);
  const chargeBoost =
    !reducedMotion && enemy.charge > 0 && !enemy.ranged
      ? Math.pow(windupRatio(enemy), 3) * 0.08
      : 0;

  // Scale slightly up near combat (2m) for dramatic presence, shrink realistically at 8-12m
  const rawHeight = CORRIDOR_CAMERA_SPEC.humanH / (2 * z * tanHalfV);
  const height = clamp(rawHeight * 0.88 + chargeBoost, 0.14, 0.72);
  const width = (height * SPRITE_ASPECT) / safeAspect;

  // Ground line anchored accurately to camera horizon (y=0.5)
  const rawFootY = 0.5 + CORRIDOR_CAMERA_SPEC.eyeY / (2 * z * tanHalfV);
  const baseFootY = clamp(rawFootY * 0.95 + 0.04, 0.59, 0.93);
  const baseY = baseFootY - height;

  // Vanishing-point horizontal convergence
  const screenOffset = worldX / (2 * z * tanHalfV * safeAspect);
  const baseX = clamp(0.5 + screenOffset * 1.18, 0.18, 0.82);

  const stride = !reducedMotion && enemy.down <= 0 && enemy.charge <= 0 && z > 1.8;
  const strideX = stride ? Math.sin(z * 5.2 + index * 1.4) * height * 0.01 : 0;
  const strideY = stride ? Math.abs(Math.sin(z * 5.2 + index * 1.4)) * height * 0.012 : 0;
  const x = clamp(baseX + strideX, 0.16, 0.84);
  const footY = clamp(baseFootY - strideY, 0.58, 0.93);
  const y = footY - height;
  const headY = clamp(baseY, 0.09, 0.62);
  const zIndex = 40 + Math.round((14 - Math.min(14, z)) * 4) + (enemy.charge > 0 ? 6 : 0);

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
    scale: height / 0.72,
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
 * headAnchors and anatomy region coordinates.
 * Order goes back-to-front for hit layering: body -> legs -> head -> hand -> weak.
 */
export function enemyPartBoxes(
  sheet: 'default' | 'brute' | 'latcher',
  pose: number,
  parts: readonly HudEnemy['parts'][number][],
): EnemyPartRegion[] {
  const action = pose >= BEND ? actionGeometry(sheet, pose) : undefined;
  const safePose = action?.frame ?? clamp(pose, 0, 4);
  if (safePose === 4) {
    // Dedicated prone ground-struggle hitboxes matching the 5th sprite frame.
    const proneBoxes: Record<Part, EnemyPartRegion> = {
      shell: { part: 'shell', x: 82, y: 254, w: 146, h: 64 },
      head: { part: 'head', x: 136, y: 234, w: 46, h: 46 },
      body: { part: 'body', x: 94, y: 256, w: 68, h: 44 },
      legs: { part: 'legs', x: 42, y: 266, w: 66, h: 48 },
      hand: { part: 'hand', x: 118, y: 274, w: 40, h: 36 },
      weak: { part: 'weak', x: 102, y: 248, w: 36, h: 36 },
    };
    const order: Part[] = ['shell', 'body', 'legs', 'head', 'hand', 'weak'];
    const present = new Set(parts.map((p) => p.part));
    return order.filter((p) => present.has(p)).map((p) => proneBoxes[p]);
  }
  const head = action?.head ?? (
    sheet === 'latcher'
      ? ([
          [82, 118],
          [80, 102],
          [84, 128],
          [80, 186],
        ][safePose] ?? [80, 118])
      : (headAnchors[sheet]?.[safePose] ?? [80, 92]));
  const kneel = safePose === 3;
  const special = sheet === 'brute';
  const lowSlung = sheet === 'latcher';
  const regionFor = (part: Part): EnemyPartRegion => {
    const a = parts.find((p) => p.part === part);
    switch (part) {
      case 'shell':
        return { part, x: 80, y: 150, w: 128, h: 256 };
      case 'head':
        return {
          part,
          x: head[0],
          y: kneel ? head[1] : clamp(head[1] - (lowSlung ? 2 : 6), 48, 196),
          // Slight +8px forgiveness for low-res pseudo-3D pixel wobble
          w: special ? 60 : lowSlung ? 58 : 54,
          h: special ? 60 : lowSlung ? 52 : 56,
        };
      case 'legs': {
        const top = kneel ? 228 : lowSlung ? 206 : special ? 204 : 186;
        return { part, x: 80, y: (300 + top) / 2, w: 94, h: 300 - top - 6 };
      }
      case 'hand': {
        if (action?.follow && sheet === 'default') {
          return { part, x: 40 + 72 * action.t, y: 190, w: 44, h: 44 };
        }
        if (action?.fold) return {part,x:head[0]-15,y:head[1]+25,w:40,h:43};
        if (action?.grab) return {part,x:34,y:150-65*action.t+action.dy,w:44,h:48};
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
    const baseSide: -1 | 1 = total === 3 && eIdx === 1 ? 1 : p.baseX <= 0.5 ? -1 : 1;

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
    const columnTopPx = clamp(
      h * 0.31,
      padTop,
      h - padBottom - sorted.length * (BUTTON_HEIGHT_PX + 7),
    );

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
        total === 1 ? columnTopPx + (partObj.y - 0.1) * h * 0.52 : h * 0.34 + pIdx * rowStep,
        padTop,
        h - padBottom,
      );
      const halfW =
        (partObj.part === 'shell' || partObj.part === 'hand' ? 76 : BUTTON_WIDTH_PX) / 2;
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
    if (
      state.time < this.lastTime ||
      (state.strikes.length === 0 && (state.time === 0 || this.cache.size > 0))
    ) {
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
  if (/^霰弹$|手枪弹/.test(name)) return 'ammo';
  if (
    /霰弹|手枪|pistol|shotgun|m870|银鹰|9mm/i.test(name) &&
    !/弹药|弹匣|弹盒|ammo|shell/i.test(name)
  ) {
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
  borderConnectors: CaseBorderConnector[];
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
  const borderConnectors: CaseBorderConnector[] = [];
  const seenSeams = new Set<string>();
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
        for (const a of mod.cells) {
          for (const b of weapon.cells) {
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            if (Math.abs(dx) + Math.abs(dy) !== 1) continue;
            if (dx !== 0) {
              const seamX = Math.max(a.x, b.x) / safeCols;
              const y1 = a.y / safeRows;
              const y2 = (a.y + 1) / safeRows;
              const key = `v:${seamX.toFixed(4)}:${y1.toFixed(4)}`;
              if (!seenSeams.has(key)) {
                seenSeams.add(key);
                borderConnectors.push({ key, orientation: 'v', x1: seamX, y1, x2: seamX, y2 });
              }
            } else {
              const seamY = Math.max(a.y, b.y) / safeRows;
              const x1 = a.x / safeCols;
              const x2 = (a.x + 1) / safeCols;
              const key = `h:${x1.toFixed(4)}:${seamY.toFixed(4)}`;
              if (!seenSeams.has(key)) {
                seenSeams.add(key);
                borderConnectors.push({ key, orientation: 'h', x1, y1: seamY, x2, y2: seamY });
              }
            }
          }
        }
      }
    }
  }

  return { items, adjacencyLinks, borderConnectors };
}
