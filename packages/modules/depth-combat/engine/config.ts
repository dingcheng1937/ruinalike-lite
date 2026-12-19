import { attackLean } from './attack-motion.ts';
import type {
  DepthEnemyAnchor,
  DepthEnemyArchetypeDef,
  DepthHitboxRect,
  DepthTuning,
  DepthWaveUnit,
  DepthWeaponDef,
  DepthWeaponId,
} from '../../../schema/combat.ts';
import {
  depthT,
  perspectivePixels,
  projectWorldX,
  tacticalGroundAnchorY,
  VIEWPORT,
} from './projection.ts';

export { VIEWPORT } from './projection.ts';

export const DEPTH_TIERS = {
  CLOSE_MAX: 25,
  MID_MAX: 65,
  FAR_MAX: 100,
  MELEE_TRIGGER_MAX_DEPTH: 55,
} as const;

export type DepthTier = 'CLOSE' | 'MID' | 'FAR';
export type BodyPartName = 'HEAD' | 'TORSO' | 'WEAPON_ARM' | 'LEGS';

export interface ResolvedDepthTuning {
  enemyHpScale: number;
  enemySpeedScale: number;
  pistolBaseSpreadPx: number;
  parryWindowSec: number;
  evacDurationSec: number;
  retreatPullSpeed: number;
  focusTimeSec: number;
  inputBufferSec: number;
  attackTokenCooldownSec: number;
  aimSensitivity: number;
  aimRaiseSec: number;
  aimLowerSec: number;
  aimBreathAmplitude: number;
  cameraKickScale: number;
  alwaysAimTrackpad: boolean;
  showHitboxes: boolean;
}

export const TUNING_DEFAULTS: ResolvedDepthTuning = {
  enemySpeedScale: 1.0,
  enemyHpScale: 1,
  pistolBaseSpreadPx: 22,
  parryWindowSec: 0.28,
  evacDurationSec: 3.0,
  retreatPullSpeed: 18.0,
  focusTimeSec: 0.55,
  inputBufferSec: 0.15,
  attackTokenCooldownSec: 0.85,
  aimSensitivity: 0.0025,
  aimRaiseSec: 0.18,
  aimLowerSec: 0.22,
  aimBreathAmplitude: 0.35,
  cameraKickScale: 1,
  alwaysAimTrackpad: false,
  showHitboxes: false,
};

export function resolveTuning(overrides?: DepthTuning): ResolvedDepthTuning {
  return {
    ...TUNING_DEFAULTS,
    ...overrides,
  };
}

export const DEFAULT_WEAPONS: Record<DepthWeaponId, DepthWeaponDef> = {
  pistol: {
    id: 'pistol',
    name: '银鹰手枪 (9mm)',
    shortName: '手枪',
    dmg: 22,
    stag: 20,
    magSize: 10,
    startReserve: 50,
    fireRecovery: 0.22,
    reloadTime: 1.45,
    baseSpreadPx: 22,
    focusedSpreadPx: 2.5,
    recoilY: 10,
    pellets: 1,
    distMult: { CLOSE: 1.0, MID: 1.0, FAR: 0.7 },
    splashAdjDmg: 0,
    guaranteedCloseKnockdown: false,
  },
  shotgun: {
    id: 'shotgun',
    name: 'M870 泵动霰弹',
    shortName: '霰弹枪',
    dmg: 65,
    stag: 70,
    magSize: 6,
    startReserve: 18,
    fireRecovery: 0.75,
    reloadTime: 2.1,
    baseSpreadPx: 38,
    focusedSpreadPx: 18,
    recoilY: 22,
    pellets: 6,
    distMult: { CLOSE: 1.4, MID: 0.8, FAR: 0.3 },
    splashAdjDmg: 25,
    guaranteedCloseKnockdown: true,
  },
};

export const PART_MULTIPLIERS: Record<
  BodyPartName,
  { dmg: number; stag: number; label: string; color: string }
> = {
  HEAD: { dmg: 1.5, stag: 1.2, label: '头部', color: '#ff5252' },
  LEGS: { dmg: 0.8, stag: 1.3, label: '膝盖', color: '#ffca28' },
  WEAPON_ARM: { dmg: 0.7, stag: 1.4, label: '持械手', color: '#40c4ff' },
  TORSO: { dmg: 1.0, stag: 0.4, label: '躯干', color: '#b0bec5' },
};

export const HITBOX_PRIORITY: BodyPartName[] = ['WEAPON_ARM', 'HEAD', 'LEGS', 'TORSO'];

export const DEFAULT_HITBOXES: Record<BodyPartName, DepthHitboxRect> = {
  HEAD: { x: 0.34, y: 0.03, w: 0.32, h: 0.21 },
  TORSO: { x: 0.25, y: 0.24, w: 0.5, h: 0.35 },
  WEAPON_ARM: { x: 0.68, y: 0.22, w: 0.28, h: 0.3 },
  LEGS: { x: 0.22, y: 0.59, w: 0.56, h: 0.38 },
};

export const DEFAULT_ENEMY_ARCHETYPES: Record<string, DepthEnemyArchetypeDef> = {
  infected: {
    id: 'infected',
    name: '感染者',
    maxHp: 100,
    poiseMax: { HEAD: 30, LEGS: 25, WEAPON_ARM: 20 },
    moveSpeed: 3.75,
    attackRangeDepth: 19,
    attackDamage: 18,
    windupDuration: 0.62,
    activeDuration: 0.16,
    recoveryDuration: 0.72,
    isRanged: false,
    bodyColor: '#6d7c8a',
    accentColor: '#9fb1c2',
    widthBase: 145,
    heightBase: 310,
    hitboxes: DEFAULT_HITBOXES,
  },
  thrower: {
    id: 'thrower',
    name: '投掷手',
    maxHp: 85,
    poiseMax: { HEAD: 25, LEGS: 22, WEAPON_ARM: 15 },
    moveSpeed: 3.0,
    attackRangeDepth: 72,
    attackDamage: 15,
    windupDuration: 0.95,
    activeDuration: 0.15,
    recoveryDuration: 1.35,
    isRanged: true,
    bodyColor: '#7c6278',
    accentColor: '#c39bc0',
    widthBase: 138,
    heightBase: 300,
    hitboxes: DEFAULT_HITBOXES,
  },
  brute: {
    id: 'brute',
    name: '重甲狂徒',
    maxHp: 420,
    poiseMax: { HEAD: 95, LEGS: 85, WEAPON_ARM: 70 },
    moveSpeed: 2.75,
    attackRangeDepth: 21,
    attackDamage: 32,
    windupDuration: 0.85,
    activeDuration: 0.18,
    recoveryDuration: 0.95,
    isRanged: false,
    isBoss: true,
    cancelGaugeMax: 60,
    bodyColor: '#7a4942',
    accentColor: '#d9786c',
    widthBase: 185,
    heightBase: 355,
    hitboxes: {
      HEAD: { x: 0.35, y: 0.04, w: 0.3, h: 0.19 },
      TORSO: { x: 0.2, y: 0.23, w: 0.6, h: 0.37 },
      WEAPON_ARM: { x: 0.72, y: 0.2, w: 0.26, h: 0.34 },
      LEGS: { x: 0.2, y: 0.6, w: 0.6, h: 0.37 },
    },
  },
  latcher: {
    id: 'latcher',
    name: '贴屏幼体',
    maxHp: 36,
    poiseMax: { HEAD: 16, LEGS: 16, WEAPON_ARM: 16 },
    moveSpeed: 6.8,
    attackRangeDepth: 16,
    attackDamage: 8,
    windupDuration: 0.42,
    activeDuration: 0.14,
    recoveryDuration: 0.6,
    isRanged: false,
    defaultAnchor: 'CEILING',
    canLatch: true,
    bodyColor: '#4c6d59',
    accentColor: '#8ef0b0',
    widthBase: 94,
    heightBase: 114,
    hitboxes: {
      HEAD: { x: 0.22, y: 0.12, w: 0.56, h: 0.44 },
      TORSO: { x: 0.16, y: 0.44, w: 0.68, h: 0.34 },
      WEAPON_ARM: { x: 0.72, y: 0.24, w: 0.24, h: 0.34 },
      LEGS: { x: 0.18, y: 0.72, w: 0.64, h: 0.24 },
    },
  },
};

export const DEFAULT_INITIAL_WAVE: DepthWaveUnit[] = [
  { archetypeId: 'infected', slot: 1, depth: 56 },
  { archetypeId: 'infected', slot: 3, depth: 68 },
  { archetypeId: 'infected', slot: 0, depth: 82 },
  { archetypeId: 'thrower', slot: 4, depth: 88 },
  { archetypeId: 'brute', slot: 2, depth: 94 },
];

export const MELEE_SPEC = {
  duration: 0.65,
  impactTime: 0.15,
  primaryDmg: 45,
  primaryKnockback: 40,
  aoeCloseDmg: 20,
  aoeCloseKnockback: 30,
} as const;

export const KNIFE_SPEC = {
  maxDurability: 100,
  parryCost: 5,
  blockMeleeCost: 18,
  blockAxeCost: 18,
  parryStaggerSec: 2.9,
  lateParryGraceSec: 0.2,
} as const;

export function getDepthTier(depth: number): DepthTier {
  if (depth <= DEPTH_TIERS.CLOSE_MAX) return 'CLOSE';
  if (depth <= DEPTH_TIERS.MID_MAX) return 'MID';
  return 'FAR';
}

export function getPerspectiveScale(depth: number): number {
  const clamped = Math.max(0, Math.min(100, depth));
  return 0.38 + 0.62 * Math.pow(1 - clamped / 100, 1.45);
}

export interface EnemyScreenRect {
  x: number;
  y: number;
  w: number;
  h: number;
  centerX: number;
  footY: number;
  scale: number;
  anchor: DepthEnemyAnchor;
}

export function getEnemyScreenRect(
  enemy: {
    depth: number;
    slot: number;
    state: string;
    stateTimer?: number;
    windupTotal?: number;
    anchor?: DepthEnemyAnchor;
    worldX?: number;
    cameraX?: number;
    crippledLegs?: boolean;
  },
  archetype: DepthEnemyArchetypeDef,
): EnemyScreenRect {
  const anchor: DepthEnemyAnchor = enemy.anchor ?? archetype.defaultAnchor ?? 'FLOOR';
  const tactical = enemy.worldX !== undefined && enemy.cameraX !== undefined;
  const pixels = perspectivePixels(enemy.depth);
  const projected = projectWorldX(enemy.worldX ?? 0, enemy.cameraX ?? 0, enemy.depth);
  const scale = tactical && anchor === 'FLOOR' ? pixels * 1.84 / 310 : getPerspectiveScale(enemy.depth);
  const w = archetype.widthBase * scale;
  const h = archetype.heightBase * scale;
  const t = depthT(enemy.depth);

  if (anchor === 'CEILING') {
    const slotNorm = (enemy.slot - 2) / 2;
    const spreadHalfW = 130 + (1 - enemy.depth / 100) * 215;
    const centerX = tactical ? projected : VIEWPORT.width * 0.5 + slotNorm * spreadHalfW;
    const ceilY = VIEWPORT.horizonY - 52 - t * (VIEWPORT.horizonY - 76);
    const heightMult = enemy.state === 'KNOCKED_DOWN' ? 0.5 : 1.0;
    return {
      x: centerX - w * 0.5,
      y: Math.max(14, ceilY),
      w,
      h: h * heightMult,
      centerX,
      footY: Math.max(14, ceilY) + h * heightMult,
      scale,
      anchor,
    };
  }

  if (anchor === 'LEFT_WALL' || anchor === 'RIGHT_WALL') {
    const side = anchor === 'LEFT_WALL' ? -1 : 1;
    const wallOffset = 155 + t * 265;
    const centerX = tactical ? projected : VIEWPORT.width * 0.5 + side * wallOffset;
    const verticalBias = (enemy.slot - 2) * 26 * (0.55 + t * 0.45);
    const centerY = VIEWPORT.horizonY + 30 + verticalBias;
    const clampedX = Math.max(20, Math.min(VIEWPORT.width - w - 20, centerX - w * 0.5));
    const clampedY = Math.max(36, Math.min(VIEWPORT.floorBottomY - h - 20, centerY - h * 0.5));
    return {
      x: clampedX,
      y: clampedY,
      w,
      h,
      centerX: clampedX + w * 0.5,
      footY: clampedY + h,
      scale,
      anchor,
    };
  }

  const slotNorm = (enemy.slot - 2) / 2;
  const spreadHalfW = 140 + (1 - enemy.depth / 100) * 235;
  const lean = attackLean(enemy.state, enemy.stateTimer ?? 0,
    enemy.windupTotal ?? archetype.windupDuration, archetype.activeDuration, archetype.recoveryDuration);
  const centerX = (tactical ? projected : VIEWPORT.width * 0.5 + slotNorm * spreadHalfW) + w * lean;
  const footY = tactical ? tacticalGroundAnchorY(enemy.depth) : VIEWPORT.horizonY + 65 + t * (VIEWPORT.floorBottomY - (VIEWPORT.horizonY + 65));

  let heightMult = 1.0;
  let yShift = 0;
  if (enemy.state === 'STAGGER_KNEE' || enemy.state === 'GET_UP') {
    heightMult = 0.8;
    yShift = h * 0.2;
  } else if (enemy.state === 'KNOCKED_DOWN') {
    heightMult = 0.34;
    yShift = h * 0.66;
  } else if (enemy.crippledLegs) {
    heightMult = 0.48;
    yShift = h * 0.52;
  }

  return {
    x: centerX - w * 0.5,
    y: footY - h + yShift,
    w,
    h: h * heightMult,
    centerX,
    footY,
    scale,
    anchor,
  };
}

export function getEnemyCoverRect(enemyRect: EnemyScreenRect): DepthHitboxRect {
  const cw = enemyRect.w * 1.18;
  const ch = enemyRect.h * 0.68;
  return {
    x: enemyRect.centerX - cw * 0.5,
    y: enemyRect.footY - ch,
    w: cw,
    h: ch,
  };
}

export function getPartScreenRect(
  enemyRect: EnemyScreenRect,
  normRect: DepthHitboxRect,
  depth: number,
  partName: BodyPartName,
): DepthHitboxRect {
  const normY = enemyRect.anchor === 'CEILING' ? 1 - normRect.y - normRect.h : normRect.y;
  let rx = enemyRect.x + normRect.x * enemyRect.w;
  let ry = enemyRect.y + normY * enemyRect.h;
  let rw = normRect.w * enemyRect.w;
  let rh = normRect.h * enemyRect.h;

  if (partName !== 'TORSO' && depth > 45) {
    const padRatio = ((depth - 45) / 55) * 0.14;
    const dx = rw * padRatio;
    const dy = rh * padRatio;
    rx -= dx;
    ry -= dy;
    rw += dx * 2;
    rh += dy * 2;
  }

  return { x: rx, y: ry, w: rw, h: rh };
}
