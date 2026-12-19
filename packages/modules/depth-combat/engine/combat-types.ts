import type {
  DepthEnemyAnchor,
  DepthEnemyArchetypeDef,
  DepthRailIntroDef,
  DepthRailTargetKind,
  DepthWaveUnit,
  DepthWeaponDef,
  DepthWeaponId,
} from '../../../schema/combat.ts';
import type { CombatCollisionCatalog } from '../../../schema/combat-frame.ts';
import type { WeaponModMap } from '../../../shared/case/engine/case-board.ts';
import type { BodyPartName, ResolvedDepthTuning } from './config.ts';

export type PlayerFacing = 'FRONT' | 'BACK';
export type PlayerCombatState =
  | 'IDLE_READY'
  | 'AIMING'
  | 'FIRE_RECOVERY'
  | 'RELOADING'
  | 'TURNING_180'
  | 'GUARDING'
  | 'MELEE_EXECUTION'
  | 'HITSTUN';

export type EnemyCombatState =
  | 'APPROACH'
  | 'WINDUP'
  | 'PARRY_WINDOW'
  | 'ATTACK_ACTIVE'
  | 'ATTACK_RECOVERY'
  | 'FLINCH'
  | 'STAGGER_HEAD'
  | 'STAGGER_KNEE'
  | 'STAGGER_PARRIED'
  | 'KNOCKED_DOWN'
  | 'GET_UP'
  | 'LATCHED'
  | 'DEAD';

export type CombatSceneState = 'RAIL_MOVE' | 'COMBAT_LOCK';

export type MatchStatus = 'PLAYING' | 'VICTORY' | 'EVACUATED' | 'DEFEATED';

export interface CombatRailTarget {
  id: string;
  label: string;
  kind: DepthRailTargetKind;
  amount: number;
  appearAtSec: number;
  durationSec: number;
  xNorm: number;
  yNorm: number;
  destroyed: boolean;
  screenX: number;
  screenY: number;
  radius: number;
}

export interface WeaponAmmoState {
  mag: number;
  reserve: number;
}

export interface PersistedEnemySnapshot {
  uid: string;
  archetypeId: string;
  slot: number;
  depth: number;
  hp: number;
  maxHp: number;
  anchor?: DepthEnemyAnchor;
  crippledLegs?: boolean;
  disarmed?: boolean;
}

export interface CombatMedicalItem {
  id: string;
  name: string;
  healAmount: number;
  count: number;
}

export interface CombatEffect {
  type: 'spark' | 'ring' | 'flash' | 'text';
  age: number;
  duration: number;
  x?: number;
  y?: number;
  maxR?: number;
  text?: string;
  color: string;
}

export interface Barrier {
  x: number;
  hp: number;
  max: number;
  kind: 'steel' | 'supply' | 'trap' | 'portable';
}
export interface Tactics {
  startingCover?: boolean;
  covers?: Barrier[];
  portable?: boolean;
  terrain?: 'normal' | 'open' | 'volatile' | 'fortified';
}

export interface CombatProjectile {
  crossedBarrier?: boolean;
  originX?: number;
  originDepth?: number;
  targetX?: number;
  high?: boolean;
  id: string;
  alive: boolean;
  slot: number;
  depth: number;
  speed: number;
  damage: number;
  spin: number;
  screenX: number;
  screenY: number;
  radius: number;
}

export interface CombatEnemy {
  worldX?: number;
  cameraX?: number;
  strikeX?: number;
  uid: string;
  archetypeId: string;
  slot: number;
  depth: number;
  hp: number;
  maxHp: number;
  anchor: DepthEnemyAnchor;
  inCover: boolean;
  coverHp: number;
  coverMaxHp: number;
  coverLabel: string;
  coverTimer: number;
  peekIntervalSec: number;
  peekDurationSec: number;
  crippledLegs: boolean;
  disarmed: boolean;
  isSpecialAttack: boolean;
  cancelGauge: number;
  cancelGaugeMax: number;
  windupTotal: number;
  latchTickTimer: number;
  latchHitsRemaining: number;
  poiseAccum: { HEAD: number; LEGS: number; WEAPON_ARM: number };
  lastHitTime: { HEAD: number; LEGS: number; WEAPON_ARM: number };
  state: EnemyCombatState;
  stateTimer: number;
  staggerImmuneTimer: number;
  hitFlash: number;
  lastHitPart: BodyPartName | null;
  lastHitTimer: number;
  walkPhase: number;
  attackDealt: boolean;
  parryCueShown: boolean;
}

export interface CombatLogItem {
  time: string;
  tag: string;
  text: string;
  tone: string;
}

export interface CombatDebugEvent {
  time: number;
  type: 'SHOT' | 'HIT' | 'STAGGER' | 'RELOAD' | 'MELEE' | 'PARRY';
  text: string;
  targetUid?: string;
  part?: BodyPartName;
  weapon?: DepthWeaponId;
  x?: number;
  y?: number;
  depth?: number;
  lateral?: number;
  u?: number;
  v?: number;
  collisionSource?: 'frame' | 'aabb';
  range?: { x: number; y: number; w: number; h: number; depth: number; lateral: number };
}

export interface DepthCombatStats {
  shotsFired: number;
  shotsHit: number;
  weakpointHits: number;
  staggers: number;
  parries: number;
  blocks: number;
  meleeExecutions: number;
  axesShotDown: number;
  kills: number;
  damageTaken: number;
  healsUsed: number;
  railTargetsHit: number;
  coversDestroyed: number;
  bossCancels: number;
  latchersCleared: number;
  pistolShots: number;
  shotgunShots: number;
  knifeSpent: number;
  evacuated: boolean;
}

export interface DepthCombatRunInput {
  hp: number;
  maxHp: number;
  knifeDurability: number;
  ammo: Record<DepthWeaponId, WeaponAmmoState>;
  availableWeapons?: DepthWeaponId[];
}

export interface DepthCombatResult {
  covers?: Barrier[];
  outcome: 'victory' | 'evacuated' | 'defeated';
  nextHp: number;
  nextKnifeDurability: number;
  nextAmmo: Record<DepthWeaponId, WeaponAmmoState>;
  remainingEnemies: PersistedEnemySnapshot[];
  inventoryDelta: Record<string, number>;
  stats: DepthCombatStats;
}

export interface DepthCombatInitOptions {
  guaranteeFirstLegStagger?: boolean;
  temporaryLegStagger?: boolean;
  primaryMeleeKnockback?: number;
  shoulderAim?: boolean;
  meleeReach?: { depth: number; lateral: number };
  tactical?: Tactics;
  wave?: DepthWaveUnit[];
  railIntro?: DepthRailIntroDef;
  enemiesSnapshot?: PersistedEnemySnapshot[] | null;
  weapons?: Record<string, DepthWeaponDef>;
  archetypes?: Record<string, DepthEnemyArchetypeDef>;
  tuning?: Partial<ResolvedDepthTuning>;
  seed?: string;
  canEvacuate?: boolean;
  runState?: Partial<DepthCombatRunInput>;
  weaponMods?: Partial<WeaponModMap>;
  medicalItems?: CombatMedicalItem[];
  collisionCatalog?: CombatCollisionCatalog;
}
