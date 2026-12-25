import type { AttacheCaseBoard } from '../../../shared/case/engine/case-board.ts';
import type { TargetStatusState } from './fps-ballistics.ts';
import type { Part } from './track.ts';
import type { TacticalAttack, TacticalLane } from '../../../combat-core/tactical.ts';

export type ArenaWaveKey = 'mixed' | 'near' | 'elite' | 'gauntlet';
export type ArenaWeaponPack = 'rpd_case' | 're4_expanded' | 'v2_experimental' | 'grid_loadout';
export type ArenaAmmoMode = 'pool' | 'grid';

export type CorridorMutatorId =
  | 'blackout'
  | 'red_alert'
  | 'wet_conduit'
  | 'cryo_leak'
  | 'crossfire_axes';

export interface CorridorMutatorDef {
  id: CorridorMutatorId;
  name: string;
  tag: string;
  desc: string;
  atmosphere: 'standard' | 'blackout' | 'red_alert' | 'cryo' | 'storm';
  headshotMult?: number;
  enemySpeedMult?: number;
  enemyStanceMult?: number;
  overloadSplashMult?: number;
  chillAddMult?: number;
  shatterBonusMult?: number;
  throwerRestMult?: number;
  axeBonusAmmo?: number;
  axeBonusMana?: number;
}

export const CORRIDOR_MUTATORS: Record<CorridorMutatorId, CorridorMutatorDef> = {
  blackout: {
    id: 'blackout',
    name: '断电暗廊',
    tag: '视野压暗 / 爆头+15%',
    desc: '应急供电失效，照明压暗；但专注瞄准头部额外 +15% 伤害。',
    atmosphere: 'blackout',
    headshotMult: 1.15,
  },
  red_alert: {
    id: 'red_alert',
    name: '应急红灯',
    tag: '敌速+12% / 架势-20%',
    desc: '封锁警报激活，敌人移速提升 12%，但失衡架势上限降低 20%。',
    atmosphere: 'red_alert',
    enemySpeedMult: 1.12,
    enemyStanceMult: 0.8,
  },
  wet_conduit: {
    id: 'wet_conduit',
    name: '潮湿导电',
    tag: '过载溅射+35%',
    desc: '积水覆盖走廊地面，燃烧过载与高压电箱连锁溅射伤害提升 35%。',
    atmosphere: 'storm',
    overloadSplashMult: 1.35,
  },
  cryo_leak: {
    id: 'cryo_leak',
    name: '冷库寒流',
    tag: '寒意+40% / 碎冰+15%',
    desc: '冷气管道泄漏，寒意累积速度提升 40%，碎冰暴击再增伤 15%。',
    atmosphere: 'cryo',
    chillAddMult: 1.4,
    shatterBonusMult: 1.15,
  },
  crossfire_axes: {
    id: 'crossfire_axes',
    name: '双斧压制',
    tag: '飞斧高频 / 断斧多返',
    desc: '投掷手出手频率提高 20%，凌空击落飞斧额外返还 1 发弹药或 12 魔力。',
    atmosphere: 'standard',
    throwerRestMult: 0.8,
    axeBonusAmmo: 1,
    axeBonusMana: 12,
  },
};

export interface ArenaEnvPropSpec {
  kind: 'barrel' | 'electric_box';
  distance: number;
  lane: -1 | 1;
}

export interface ArenaEnvProp extends ArenaEnvPropSpec {
  id: string;
  triggered: boolean;
}

export interface ArenaEnemySpec {
  meleeWeapon?: string;
  windupScale?: number;
  id: string;
  name: string;
  maxHp: number;
  maxStance: number;
  speed: number;
  range: number;
  damage: number;
  windupMs: number;
  restMs: number;
  ranged: boolean;
  elite: boolean;
  hidden: boolean;
  parts: Part[];
  limbBreakHits?: number;
  regenPerSec?: number;
  maxShield?: number;
  shieldRegenDelayMs?: number;
  enrageAtRatio?: number;
}

export interface ArenaEnemyDecal {
  lx: number;
  ly: number;
  kind: 'hole' | 'scorch' | 'blood';
}

export interface ArenaIncomingAxe {
  flight?: { x: number; z: number; y: number; tx: number; tz: number; ty: number };
  id: string;
  enemyUid: string;
  startDist: number;
  progress: number;
  durationMs: number;
  damage: number;
  xOffset: number;
  defended: 'perfect' | 'normal' | null;
  tacticalAttack?: TacticalAttack;
  sourceLane?: number;
}

export interface ArenaEnemy extends TargetStatusState {
  training?: { kind: 'straw' | 'armored' | 'giant' | 'post' | 'bag'; size: number };

  damageTakenMult?: number;
  weakpointMarked?: boolean;
  coverBay?: number;
  duck?: number;
  turns?: number;
  hasThrown?: boolean;
  retreated?: boolean;
  smashBay?: number;
  blockedMs?: number;
  uid: string;
  spec: ArenaEnemySpec;
  limbHits?: { hand: number; legs: number };
  hp: number;
  stance: number;
  distance: number;
  visualDistance: number;
  chargeMs: number;
  restMs: number;
  slowMs: number;
  downMs: number;
  hitFlash: number;
  swayAngle: number;
  swayVel: number;
  legStagger: number;
  decals: ArenaEnemyDecal[];
  recentHitPart?: Part;
  hitDirection?: number;
  hitPower?: number;
  defended: 'perfect' | 'normal' | null;
  revealed: boolean;
  recentHitMs: number;
  shieldHp: number;
  shieldRegenTimerMs: number;
  enraged: boolean;
  stunMs: number;
  regenTick: number;
  lane?: TacticalLane;
  lanePosition?: number;
  tacticalAttack?: TacticalAttack;
  attackIndex?: number;
  visibleMs?: number;
  contactMs?: number;
  contactSwing?: TacticalAttack;
  parriedMs?: number;
  waiting?: boolean;
  counterWindowMs?: number;
  aiState?: 'approach' | 'windup' | 'lunge' | 'recovery' | 'wince' | 'stagger' | 'prone' | 'getup' | 'grabbing';
  staggerKind?: 'face' | 'knee' | 'knockdown';
  winceMs?: number;
  winceGuardMs?: number;
  proneMs?: number;
  getupMs?: number;
  recoveryMs?: number;
  grabMissMs?: number;
  strafePhase?: number;
  walkPhase?: number;
  walkWeight?: number;
  burstTimerMs?: number;
  glintFired?: boolean;
}

export interface ArenaEvent {
  hitSource?: 'heavy' | 'slash' | 'axe' | 'wood';
  kind:
    | 'shot'
    | 'hit'
    | 'miss'
    | 'hurt'
    | 'parry'
    | 'block'
    | 'execute'
    | 'flash'
    | 'burn'
    | 'shatter'
    | 'overload'
    | 'ricochet'
    | 'reload'
    | 'heal'
    | 'aoe'
    | 'chain'
    | 'axe_throw'
    | 'axe_intercept'
    | 'prop'
    | 'regen'
    | 'shield_absorb'
    | 'enrage'
    | 'dodge'
    | 'crouch_evade'
    | 'safe';
  enemyUid?: string;
  part?: Part;
  dmg?: number;
  wx?: number;
  wy?: number;
  label: string;
  color: string;
  big?: boolean;
  isArmor?: boolean;
  isCrit?: boolean;
  strikeHeight?: 'high' | 'mid' | 'low';
  laneSide?: 'left' | 'center' | 'right';
  resourceRefund?: { kind: 'ammo' | 'mana' | 'heat'; amount: number };
  secondaryRefund?: { mana?: number; heat?: number };
  focusBoost?: boolean;
  staminaDelta?: number;
  isFocused?: boolean;
  isQuickKnife?: boolean;
  meleeStopMs?: number;
  aoeKnockback?: boolean;
  isProneFinish?: boolean;
  sfx?:
    | 'shot'
    | 'dry_fire'
    | 'hit'
    | 'crit'
    | 'wince'
    | 'stagger'
    | 'parry'
    | 'block'
    | 'kick'
    | 'slash'
    | 'stab'
    | 'windup_glint'
    | 'grab'
    | 'escape'
    | 'reload'
    | 'hurt';
}

export interface ArenaAmmoPool {
  mag: number;
  magMax: number;
  reserve: number;
}

export interface ArenaSlotEntry {
  key: string;
  label: string;
  kind: 'weapon' | 'flash' | 'heal';
  weaponId?: string;
  caseUid?: string;
  count?: number;
}

export interface ArenaWaveDef {
  room?: import('../../../combat-space/tactical-projection.ts').TacticalRoom;
  key: string;
  label: string;
  desc: string;
  enemies: Array<{ spec: ArenaEnemySpec; distance: number }>;
  mutator?: CorridorMutatorId;
  props?: ArenaEnvPropSpec[];
}

export interface ArenaInjuryEntry {
  timeSec: number;
  source: string;
  dmg: number;
  note: string;
  laneSide: 'left' | 'center' | 'right';
}

export interface ArenaStats {
  shotsFired: number;
  shotsHit: number;
  misses: number;
  headshots: number;
  legHits: number;
  parries: number;
  blocks: number;
  executions: number;
  axesShotDown: number;
  shatters: number;
  elementalCombos: number;
  modTriggers: number;
  modBreakdown: Record<string, number>;
  propsTriggered: number;
  ricochets: number;
  damageDealt: number;
  damageTaken: number;
  interrupts: number;
  dodges: number;
  crouchEvades: number;
  safeAvoids: number;
  counterHits: number;
  guardBreaks: number;
  injuries: ArenaInjuryEntry[];
}

export interface CorridorSurvivor {
  uid: string;
  specId: string;
  hp: number;
  shieldHp: number;
  limbHits: { hand: number; legs: number };
}

export interface ArenaBattleReport {
  remainingEnemies?: CorridorSurvivor[];
  outcome: 'victory' | 'defeated' | 'evacuated';
  durationSec: number;
  mutator?: CorridorMutatorDef;
  buildSide: {
    activeWeapons: string[];
    activeModLinks: string[];
    modTriggers: number;
    modBreakdown: Record<string, number>;
    elementalCombos: number;
    shatters: number;
    propsTriggered: number;
    remainingAmmo: Record<string, number>;
    remainingHp: number;
    remainingKnife: number;
    shieldConsumed: boolean;
  };
  reactionSide: {
    shotsFired: number;
    shotsHit: number;
    misses: number;
    accuracyPct: number;
    headshots: number;
    legHits: number;
    parries: number;
    blocks: number;
    executions: number;
    axesShotDown: number;
    interrupts: number;
    dodges: number;
    crouchEvades: number;
    safeAvoids: number;
    counterHits: number;
    guardBreaks: number;
    ricochets: number;
    damageDealt: number;
    damageTaken: number;
    injuries: ArenaInjuryEntry[];
  };
  tacticalNotes: string[];
}

export const ENEMY_SPECS: Record<
  'infected' | 'thrower' | 'latcher' | 'brute' | 'regenerator' | 'shield_guard',
  ArenaEnemySpec
> = {
  infected: {
    id: 'infected',
    name: '感染者',
    meleeWeapon: 'hand_axe',
    maxHp: 120,
    maxStance: 40,
    speed: 0.92,
    range: 1.6,
    damage: 15,
    windupMs: 1100,
    restMs: 1650,
    ranged: false,
    elite: false,
    hidden: false,
    parts: ['body', 'legs', 'head'],
  },
  thrower: {
    id: 'thrower',
    name: '投掷手',
    maxHp: 140,
    maxStance: 50,
    speed: 0.55,
    range: 8.5,
    damage: 24,
    windupMs: 1900,
    restMs: 3600,
    ranged: true,
    elite: false,
    hidden: false,
    parts: ['body', 'legs', 'head', 'hand'],
  },
  latcher: {
    id: 'latcher',
    name: '幼体',
    maxHp: 65,
    maxStance: 20,
    speed: 1.25,
    range: 1.3,
    damage: 10,
    windupMs: 880,
    restMs: 1400,
    ranged: false,
    elite: false,
    hidden: false,
    parts: ['body', 'legs', 'head'],
  },
  brute: {
    id: 'brute',
    name: '重甲电锯精英',
    maxHp: 340,
    maxStance: 65,
    speed: 0.65,
    range: 2.0,
    damage: 32,
    windupMs: 1850,
    restMs: 2100,
    ranged: false,
    elite: true,
    hidden: true,
    parts: ['body', 'legs', 'head', 'hand', 'weak'],
    enrageAtRatio: 0.5,
  },
  regenerator: {
    id: 'regenerator',
    name: '再生体精英',
    maxHp: 210,
    maxStance: 48,
    speed: 0.72,
    range: 1.7,
    damage: 19,
    windupMs: 1250,
    restMs: 1700,
    ranged: false,
    elite: true,
    hidden: false,
    parts: ['body', 'legs', 'head', 'weak'],
    regenPerSec: 18,
  },
  shield_guard: {
    id: 'shield_guard',
    name: '能量盾卫',
    maxHp: 170,
    maxStance: 55,
    speed: 0.68,
    range: 1.85,
    damage: 24,
    windupMs: 1450,
    restMs: 1850,
    ranged: false,
    elite: true,
    hidden: false,
    parts: ['body', 'legs', 'head', 'weak'],
    maxShield: 110,
    shieldRegenDelayMs: 4200,
  },
};

export type RogueliteEnemyId =
  | keyof typeof ENEMY_SPECS
  | 'hunter'
  | 'arcanist'
  | 'crawler'
  | 'bulwark'
  | 'warden';

/**
 * Roguelite extraction enemy table:
 * - ~22%-26% slower movement & ~25%-28% slower windup/recovery so players can read tells, aim weakpoints, and reposition.
 * - ~70%-90% thicker HP & higher stance so raw body-shot spray drains ammo fast, forcing weakpoint play, star relics, and high-markup shop tradeoffs.
 */
export const ROGUELITE_ENEMY_SPECS: Record<RogueliteEnemyId, ArenaEnemySpec> = {
  infected: {
    ...ENEMY_SPECS.infected,
    maxHp: 210,
    maxStance: 56,
    speed: 0.7,
    windupMs: 1380,
    restMs: 2050,
    windupScale: 1.26,
  },
  thrower: {
    ...ENEMY_SPECS.thrower,
    maxHp: 240,
    maxStance: 68,
    speed: 0.42,
    windupMs: 2350,
    restMs: 4200,
    windupScale: 1.25,
  },
  latcher: {
    ...ENEMY_SPECS.latcher,
    maxHp: 115,
    maxStance: 32,
    speed: 0.94,
    windupMs: 1120,
    restMs: 1750,
    windupScale: 1.26,
  },
  brute: {
    ...ENEMY_SPECS.brute,
    maxHp: 560,
    maxStance: 96,
    speed: 0.5,
    windupMs: 2280,
    restMs: 2550,
    windupScale: 1.24,
  },
  regenerator: {
    ...ENEMY_SPECS.regenerator,
    maxHp: 360,
    maxStance: 72,
    speed: 0.55,
    windupMs: 1560,
    restMs: 2100,
    regenPerSec: 16,
    windupScale: 1.25,
  },
  shield_guard: {
    ...ENEMY_SPECS.shield_guard,
    maxHp: 290,
    maxStance: 78,
    speed: 0.52,
    windupMs: 1800,
    restMs: 2250,
    maxShield: 160,
    shieldRegenDelayMs: 4500,
    windupScale: 1.25,
  },
  hunter: {
    id: 'hunter',
    name: '猎杀者',
    meleeWeapon: 'combat_knife',
    maxHp: 185,
    maxStance: 50,
    speed: 0.96,
    range: 1.5,
    damage: 16,
    windupMs: 1180,
    restMs: 1680,
    windupScale: 1.22,
    ranged: false,
    elite: false,
    hidden: false,
    parts: ['body', 'legs', 'head', 'hand'],
  },
  arcanist: {
    id: 'arcanist',
    name: '异常术士',
    maxHp: 220,
    maxStance: 58,
    speed: 0.38,
    range: 9.2,
    damage: 22,
    windupMs: 2450,
    restMs: 4400,
    windupScale: 1.25,
    ranged: true,
    elite: false,
    hidden: false,
    parts: ['body', 'legs', 'head', 'hand'],
  },
  crawler: {
    id: 'crawler',
    name: '潜伏爬行者',
    maxHp: 105,
    maxStance: 28,
    speed: 1.02,
    range: 1.25,
    damage: 11,
    windupMs: 1040,
    restMs: 1580,
    windupScale: 1.22,
    ranged: false,
    elite: false,
    hidden: true,
    parts: ['body', 'legs', 'head'],
  },
  bulwark: {
    id: 'bulwark',
    name: '重盾督军',
    meleeWeapon: 'steel_pipe',
    maxHp: 420,
    maxStance: 95,
    speed: 0.42,
    range: 2.0,
    damage: 28,
    windupMs: 2150,
    restMs: 2650,
    windupScale: 1.25,
    ranged: false,
    elite: true,
    hidden: false,
    parts: ['body', 'legs', 'head', 'weak'],
    maxShield: 210,
    shieldRegenDelayMs: 4000,
  },
  warden: {
    id: 'warden',
    name: '封锁执行者·铁幕',
    meleeWeapon: 'hand_axe',
    maxHp: 880,
    maxStance: 135,
    speed: 0.46,
    range: 2.25,
    damage: 34,
    windupMs: 2150,
    restMs: 2450,
    windupScale: 1.24,
    ranged: false,
    elite: true,
    hidden: false,
    parts: ['body', 'legs', 'head', 'hand', 'weak'],
    maxShield: 190,
    shieldRegenDelayMs: 4200,
    enrageAtRatio: 0.45,
  },
};

export const PART_DRILL_THROWER: ArenaEnemySpec = {
  ...ENEMY_SPECS.thrower,
  range: 4.2,
  speed: 1.1,
  maxStance: 110,
  limbBreakHits: 2,
};

export const ARENA_WAVES: readonly ArenaWaveDef[] = [
  {
    key: 'mixed',
    label: '交叉火力',
    desc: '近距感染者 + 后排飞斧投掷手',
    enemies: [
      { spec: ENEMY_SPECS.infected, distance: 5.4 },
      { spec: ENEMY_SPECS.thrower, distance: 8.6 },
    ],
  },
  {
    key: 'near',
    label: '双近敌',
    desc: '练习打腿跪倒与体术处决省弹',
    enemies: [
      { spec: ENEMY_SPECS.infected, distance: 4.5 },
      { spec: ENEMY_SPECS.infected, distance: 7.2 },
    ],
  },
  {
    key: 'elite',
    label: '电锯精英',
    desc: '幼体 + 未知重甲电锯（非 AP 胸甲跳弹）',
    enemies: [
      { spec: ENEMY_SPECS.latcher, distance: 5.0 },
      { spec: ENEMY_SPECS.brute, distance: 8.2 },
    ],
  },
  {
    key: 'gauntlet',
    label: '高压三敌',
    desc: '双感染者 + 投掷手满编压力测试',
    enemies: [
      { spec: ENEMY_SPECS.infected, distance: 4.4 },
      { spec: ENEMY_SPECS.thrower, distance: 8.8 },
      { spec: ENEMY_SPECS.infected, distance: 6.8 },
    ],
  },
];

export interface PelletHitInput {
  enemyUid: string;
  part: Part;
  lx?: number;
  ly?: number;
  wx?: number;
  wy?: number;
}

export interface FpsArenaOptions {
  fieldEquipment?:boolean;
  catalog?: Pick<import('../../../schema/corridor-fps.ts').CorridorFpsCatalog,'weapons'|'mutators'>;
  waveKey?: ArenaWaveKey;
  weaponPack?: ArenaWeaponPack;
  ammoMode?: ArenaAmmoMode;
  customWave?: ArenaWaveDef;
  existingBoard?: AttacheCaseBoard;
  initialHp?: number;
  maxHp?: number;
  initialKnife?: number;
  usePlacedWeaponsOnly?: boolean;
  tacticalMovement?: boolean;
  rng?: () => number;
}
