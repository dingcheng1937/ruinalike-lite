import type { AttacheCaseBoard } from '../../../shared/case/engine/case-board.ts';
import type { TargetStatusState } from './fps-ballistics.ts';
import type { Part } from './track.ts';
import type { TacticalAttack, TacticalLane } from '../../../combat-core/tactical.ts';
import type { MeleeToolKind } from './action-state-machine.ts';
import type { EyeSide, RevivalRule, RevivalState } from './enemy-revival.ts';

export type ArenaWaveKey = 'mixed' | 'near' | 'elite' | 'gauntlet';
export type ArenaWeaponPack = 'rpd_case' | 're4_expanded' | 'v2_experimental' | 'grid_loadout';
export type ArenaAmmoMode = 'pool' | 'grid';
export type ArenaActionModel = 'legacy' | 'unified';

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
  /** Optional impact surface for non-flesh targets. Armor still takes priority. */
  impactMaterial?: 'paper' | 'wood' | 'metal';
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

export type DuelReply = 'grab' | 'cut' | 'riposte';

export interface ArenaEnemy extends TargetStatusState {
  revival?: RevivalState;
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
  recentMeleeTool?: MeleeToolKind;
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
  /** A missed swing can be punished once, on its recovery clock only. */
  whiffOpen?: boolean;
  duelGuard?: { elapsedMs: number; veteran: boolean; reply?: DuelReply };
  nextEnemyParryMs?: number;
  lastDuelAttackWasGrab?: boolean;
  parriedMs?: number;
  waiting?: boolean;
  counterWindowMs?: number;
  aiState?: 'approach' | 'windup' | 'lunge' | 'recovery' | 'wince' | 'stagger' | 'prone' | 'getup' | 'grabbing' | 'guard';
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
  actionStateMs?: number;
  actionStateDurationMs?: number;
  attackActionId?: number;
  attackSettled?: boolean;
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
  stoppedAttack?: boolean;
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
  meleeObstacle?: { material: 'wood' | 'wall'; angle: number };
  /** Coordinates on the struck cover, captured before the player moves again. No HP debit. */
  barrelImpact?: { bay: number; x: number; z: number; power: number };
  /** Contact-frame outcomes only. Other safe events (e.g. invulnerability) are unrelated. */
  meleeMiss?: 'just-short' | 'enemy-whiff';
  duelHit?: {
    zone?: 'edge' | 'haft'; counter: boolean; title: string;
    defense?: 'block' | 'parry' | 'break' | 'low' | 'braced';
  };
  aoeKnockback?: boolean;
  isProneFinish?: boolean;
  survivedFinish?: boolean;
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
  /** Real-time encounters separate time between attacks from the attack clock itself. */
  realtime?: {
    meleeBreathMs: number;
    throwBreathMs: number;
    groupGapMs: number;
    duel?: 'regular' | 'veteran';
    fixedBarrel?: boolean;
    /** Two equipped one-handed tools share one action and one inventory. */
    paired?: { gun: string; blade: string; kickCost: number; focus: boolean };
    /** Opt-in unarmed duel tuning (isolated to drills that explicitly set it). */
    unarmed?: {
      fistDamage: number;
      fistStance: number;
      kickDamage: number;
      stompDamage: number;
      blockChipRatio: number;
      parryChipRatio: number;
      noPunchInterrupt?: boolean;
      /** Opt-in grab windup override (ms) for unarmed drills; other entries keep 680ms. */
      grabWindupMs?: number;
      /** Light jab: slower cadence, higher stamina cost, poke-only (harass/feint). */
      lightStaminaCost?: number;
      lightWindupMs?: number;
      lightRecoveryMs?: number;
      /** Chance a landed jab makes a winding-up enemy cancel into a guard. */
      feintChance?: number;
      /** Charged right-click heavy: cumulative poise/stance damage until break. */
      heavyStaminaCost?: number;
      heavyFullStaminaCost?: number;
      heavyDamage?: number;
      heavyStance?: number;
      heavyWindupMs?: number;
      heavyRecoveryMs?: number;
    };
  };
  room?: import('../../../combat-space/tactical-projection.ts').TacticalRoom;
  corridorRoom?: import('../../../combat-core/corridor-rooms.ts').CorridorRoomId;
  key: string;
  label: string;
  desc: string;
  enemies: Array<{ spec: ArenaEnemySpec; distance: number; openingStance?: number; revival?: RevivalRule }>;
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
 * - Balanced pressure pacing (readable 1.08x-1.10x windups, steady approach speeds that punish passive gun-spam).
 * - Compact HP pools tuned for bow/crossbow/knife opening and scarce firearm ammo transitions.
 */
export const ROGUELITE_ENEMY_SPECS: Record<RogueliteEnemyId, ArenaEnemySpec> = {
  infected: {
    ...ENEMY_SPECS.infected,
    maxHp: 125,
    maxStance: 44,
    speed: 0.86,
    windupMs: 1190,
    restMs: 1750,
    windupScale: 1.08,
  },
  thrower: {
    ...ENEMY_SPECS.thrower,
    maxHp: 135,
    maxStance: 50,
    speed: 0.5,
    windupMs: 2050,
    restMs: 3750,
    windupScale: 1.1,
  },
  latcher: {
    ...ENEMY_SPECS.latcher,
    maxHp: 75,
    maxStance: 24,
    speed: 1.12,
    windupMs: 950,
    restMs: 1500,
    windupScale: 1.08,
  },
  brute: {
    ...ENEMY_SPECS.brute,
    maxHp: 380,
    maxStance: 76,
    speed: 0.6,
    windupMs: 2020,
    restMs: 2250,
    windupScale: 1.1,
  },
  regenerator: {
    ...ENEMY_SPECS.regenerator,
    maxHp: 240,
    maxStance: 56,
    speed: 0.66,
    windupMs: 1380,
    restMs: 1850,
    regenPerSec: 8,
    windupScale: 1.1,
  },
  shield_guard: {
    ...ENEMY_SPECS.shield_guard,
    maxHp: 200,
    maxStance: 60,
    speed: 0.62,
    windupMs: 1580,
    restMs: 1980,
    maxShield: 110,
    shieldRegenDelayMs: 4200,
    windupScale: 1.1,
  },
  hunter: {
    id: 'hunter',
    name: '猎杀者',
    meleeWeapon: 'combat_knife',
    maxHp: 145,
    maxStance: 42,
    speed: 1.12,
    range: 1.5,
    damage: 16,
    windupMs: 1020,
    restMs: 1520,
    windupScale: 1.08,
    ranged: false,
    elite: false,
    hidden: false,
    parts: ['body', 'legs', 'head', 'hand'],
  },
  arcanist: {
    id: 'arcanist',
    name: '异常术士',
    maxHp: 140,
    maxStance: 46,
    speed: 0.46,
    range: 9.2,
    damage: 20,
    windupMs: 2180,
    restMs: 3950,
    windupScale: 1.1,
    ranged: true,
    elite: false,
    hidden: false,
    parts: ['body', 'legs', 'head', 'hand'],
  },
  crawler: {
    id: 'crawler',
    name: '潜伏爬行者',
    maxHp: 70,
    maxStance: 22,
    speed: 1.15,
    range: 1.25,
    damage: 11,
    windupMs: 920,
    restMs: 1450,
    windupScale: 1.08,
    ranged: false,
    elite: false,
    hidden: true,
    parts: ['body', 'legs', 'head'],
  },
  bulwark: {
    id: 'bulwark',
    name: '重盾督军',
    meleeWeapon: 'steel_pipe',
    maxHp: 300,
    maxStance: 80,
    speed: 0.52,
    range: 2.0,
    damage: 26,
    windupMs: 1880,
    restMs: 2350,
    windupScale: 1.1,
    ranged: false,
    elite: true,
    hidden: false,
    parts: ['body', 'legs', 'head', 'weak'],
    maxShield: 150,
    shieldRegenDelayMs: 4000,
  },
  warden: {
    id: 'warden',
    name: '封锁执行者·铁幕',
    meleeWeapon: 'hand_axe',
    maxHp: 580,
    maxStance: 110,
    speed: 0.58,
    range: 2.25,
    damage: 32,
    windupMs: 1920,
    restMs: 2250,
    windupScale: 1.1,
    ranged: false,
    elite: true,
    hidden: false,
    parts: ['body', 'legs', 'head', 'hand', 'weak'],
    maxShield: 140,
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
  eye?: EyeSide;
  lx?: number;
  ly?: number;
  wx?: number;
  wy?: number;
}

export interface FpsArenaOptions {
  fieldEquipment?:boolean;
  /** Per-run base specs for existing weapons. Keep the loadout, mods and ammo rules intact. */
  weaponBases?: Readonly<Partial<Record<string, import('./fps-weapons.ts').FpsWeaponSpec>>>;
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
  restrainedTorsoPush?: boolean;
  actionModel?: ArenaActionModel;
  recordTimeline?: boolean;
  rng?: () => number;
}
