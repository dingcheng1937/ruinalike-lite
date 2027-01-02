import { markFace, settleFall } from './enemy-revival.ts';
import {
  ATTACK_COST, AXE, DEFENSE_LOCK, EXECUTION_CONTACT_MS, FIST, KNIFE, MELEE,
  TRIAL_MELEE, chargedStrike, meleeCharge, sweepMelee, type MeleeAim, type ProneFinish, type Strike,
} from './melee.ts';
import {
  DUEL_CLEARANCE, DUEL_FIST, DUEL_GUARD, DUEL_MELEE, absorbDuelHit, advanceDuelGuard, deflected, duelContact,
  duelHitTitle, duelReply, duelStrike, duelSwing,
} from './melee-duel.ts';
import {
  CombatClock, FIXED_STEP_MS, FIXED_STEP_SEC, type ClockSnapshot,
} from './combat-clock.ts';
import { CombatTimelineRecorder, type TimelineSummary } from './combat-timeline.ts';
import {
  PlayerActionMachine,
  MELEE_TIMING_TABLE,
  type ActivePlayerAction,
  type BufferedCommand,
  type MeleeSwingKind,
  type PlayerActionSnapshot,
} from './action-state-machine.ts';
import {
  beginEnemyAttackWindup,
  transitionEnemyState,
  trySettleEnemyAttack,
} from './enemy-action-state.ts';
import { manualCycleDelay } from './firearm-motion.ts';
import { fatigueWalkScale } from './fatigue-breath.ts';
import { projectTacticalEnemy, TACTICAL_LANE_WIDTH, TACTICAL_ROOMS, type TacticalRoom } from '../../../combat-space/tactical-projection.ts';
import { RETREAT_MS, type CorridorRoomConfig } from '../../../combat-core/corridor-rooms.ts';
import {
  DrillCorridor,
  NO_MELEE_FLAGS,
  axePoint,
  type MeleeFeatureFlags,
} from './drill-corridor.ts';
import { kitBonus } from './field-kit.ts';
import type { GridCaseCatalog } from '../../../schema/grid-case.ts';
import { AttacheCaseBoard } from '../../../shared/case/engine/case-board.ts';
import type { Part } from './track.ts';
import { TacticalPlayer, approachPosition, createEnemyAttack, type TacticalAttack } from '../../../combat-core/tactical.ts';
import {
  SPECTRUM_RUN_WEAPONS,fieldWeapon,
  V2_SPECTRUM_WEAPONS,
  directShieldDamage,
  piercerDamage,
  resolveRe4WeaponSpec,
  resolveSpectrumModSummary,
  resolveSpectrumWeaponSpec,
  type FpsCaseAmmoId,
  type FpsWeaponSpec,
  type SpectrumModSummary,
} from './fps-weapons.ts';
import {
  createTargetStatus,
  resolveChainLightningTargets,
  stepTargetStatus,
  type ChainCandidate,
} from './fps-ballistics.ts';
import {
  ARENA_WAVES,
  ENEMY_SPECS,
  CORRIDOR_MUTATORS,
  type ArenaActionModel,
  type ArenaAmmoMode,
  type ArenaAmmoPool,
  type ArenaBattleReport,
  type ArenaEnemy,
  type ArenaEnvProp,
  type ArenaEvent,
  type ArenaIncomingAxe,
  type ArenaSlotEntry,
  type ArenaStats,
  type ArenaWaveDef,
  type ArenaWaveKey,
  type ArenaWeaponPack,
  type CorridorMutatorDef,
  type FpsArenaOptions,
  type PelletHitInput,
} from './fps-arena-types.ts';
import {
  buildArenaBattleReport,
  createEmptyArenaStats,
  resolveEnemyLaneSide,
} from './fps-arena-report.ts';
import {
  RPG_COMBAT_PACING,
  TACTICAL_FOCUS_SPEC,
  TacticalFocusController,
  inspectPartRpgIntel,
  type PartRpgIntel,
  type RpgCalloutCategory,
  type RpgCombatCallout,
} from './fps-rpg-focus.ts';

export * from './fps-arena-types.ts';
export {
  RPG_COMBAT_PACING,
  TACTICAL_FOCUS_SPEC,
  TacticalFocusController,
  buildArenaBattleReport,
  createEmptyArenaStats,
  inspectPartRpgIntel,
  resolveEnemyLaneSide,
};
export type { PartRpgIntel, RpgCalloutCategory, RpgCombatCallout };
export type { ClockSnapshot } from './combat-clock.ts';
export type { TimelineEntry, TimelineSummary } from './combat-timeline.ts';
export type {
  ActivePlayerAction,
  BufferedInputKind,
  MeleeSwingKind,
  PlayerActionPhase,
  PlayerActionSnapshot,
} from './action-state-machine.ts';

export interface ArenaFrameCallbacks {
  onBeforeTick?: (tickIndex: number, stepSec: number, simTimeMs: number) => void;
  sampleMeleeAim?: () => MeleeAim | undefined;
  onMeleeStrikeSettled?: (
    action: ActivePlayerAction,
    events: ArenaEvent[],
    sample?: MeleeAim,
  ) => void;
  onReloadCompleted?: (loaded: number) => void;
  onSlotSwapped?: (slotIndex: number) => void;
  onRangedCycleBeat?: (weaponId: string) => void;
  onBufferedRangedFire?: () => boolean;
}

export interface ArenaFrameResult {
  steps: number;
  alpha: number;
  simTimeMs: number;
  tickIndex: number;
  events: ArenaEvent[];
}

const KNOWN_SPECTRUM_WEAPON_IDS = new Set([
  'sls_pistol',
  'm870_shotgun',
  'vector_smg',
  'm24_sniper',
  'm79_launcher',
  'combat_knife',
  'simple_knife',
  'bow',
  'crossbow',
  'hand_axe',
  'steel_pipe',
  'x09_railgun',
  'helios_laser',
  'fire_tome',
  'frost_prism',
  'storm_staff',
  'astral_wand',
  'm14_dmr',
  'tesla_projector',
  'void_lance',
]);

/**
 * Shared pure TS real-time 2D FPS combat engine for both /re4-arena and /fps-run.
 * Zero DOM / zero Vue / zero audio dependencies so unit tests run directly in Node.
 */
export const CORRIDOR_GRAB = { gain: 20, decayPerSecond: 50, goal: 100, damage: 4 } as const;

export const GRAB = {
  retreatChance: .6, missMs: 1000,
  lateralChance: .7, latchMs: 260, presses: 4, tickMs: 500, damage: 5,
} as const;

function relativeSide(offset: number): 'left' | 'center' | 'right' {
  return offset < -.16 ? 'left' : offset > .16 ? 'right' : 'center';
}

export function attackWindupMs(e: ArenaEnemy): number {
  return e.tacticalAttack?.windupMs ?? e.spec.windupMs * (e.enraged ? 0.72 : 1);
}

// A cancelled tell cannot retain its target, parry mark or obstacle. Projectiles
// already in flight own a separate attack and keep their original trajectory.
function cancelEnemyWindup(
  foe: ArenaEnemy,
  timeline?: CombatTimelineRecorder,
  simTimeMs = 0,
  reason = 'cancelled',
) {
  const hadAttack = foe.chargeMs > 0 || !!foe.tacticalAttack;
  const interruptedId = foe.attackActionId;
  foe.chargeMs = 0;
  foe.tacticalAttack = undefined;
  foe.smashBay = undefined;
  foe.defended = null;
  foe.glintFired = false;
  foe.attackSettled = true;
  if (foe.aiState === 'windup' || foe.aiState === 'lunge') foe.aiState = 'approach';
  if (hadAttack && timeline?.enabled) {
    timeline.record({
      tick: Math.round(simTimeMs / FIXED_STEP_MS),
      timeMs: simTimeMs,
      actor: foe.uid,
      channel: 'interrupt',
      phase: foe.aiState ?? 'approach',
      actionId: interruptedId,
      hp: foe.hp,
      detail: `cancel windup (${reason})`,
    });
  }
}

// Tactical depth is measured along the corridor, not in range metres.
export function shotgunFalloff(distance: number): number {
  const smooth = (t: number) => t * t * (3 - 2 * t);
  if (distance <= 4) return 1;
  if (distance < 7) return 1 - 0.4 * smooth((distance - 4) / 3);
  if (distance < 11) return 0.6 - 0.35 * smooth((distance - 7) / 4);
  return 0.25;
}

const FIST_SLOT: ArenaSlotEntry = { key: 'unarmed', label: '双拳', kind: 'weapon', weaponId: 'unarmed' };
const FIST_WEAPON: FpsWeaponSpec = {
  ...SPECTRUM_RUN_WEAPONS.combat_knife, id: 'unarmed', short: '徒手', name: '徒手',
};

export class FpsArenaEngine {
  shotRandom(): number { return this.rng(); }
  private readonly catalog?: FpsArenaOptions['catalog'];
  private readonly weaponBases?: FpsArenaOptions['weaponBases'];
  private readonly weaponIds: Set<string>;
  readonly board: AttacheCaseBoard;
  readonly ammoMode: ArenaAmmoMode;
  readonly usePlacedWeaponsOnly: boolean;
  readonly tactical: TacticalPlayer | null;
  corridor?: DrillCorridor;
  interaction?: {
    kind: 'kick' | 'finish' | 'grab' | 'escape';
    finish?: ProneFinish;
    entryStagger?: ArenaEnemy['staggerKind'];
    foe: ArenaEnemy; start: number; ms: number; duration: number;
    swept?: { foe: ArenaEnemy; start: number; at: number }[];
  };
  get canStruggle() {
    return !!this.grabbedByUid && (!this.interaction || this.interaction.ms >= GRAB.latchMs);
  }

  get meleeTrial() { return this.corridor?.meleeTrial === true }
  get meleeFeatures(): Readonly<MeleeFeatureFlags> {
    return this.corridor?.meleeFeatures ?? NO_MELEE_FLAGS;
  }

  enableCorridor(
    seed: number,
    room?: CorridorRoomConfig,
    meleeTrial: boolean | Readonly<MeleeFeatureFlags> = false,
    practiceTrial = false,
  ) {
    this.corridor = new DrillCorridor(
      seed,
      room,
      () => !this.defenseLocked,
      meleeTrial,
      practiceTrial,
    );
    for (const e of this.enemies) {
      e.lanePosition = Math.max(-1.6, Math.min(1.6, e.lanePosition ?? 0));
      this.corridor.resolveEnemy(e, e.distance);
    }
  }
  private readonly rng: () => number;
  private customWave: ArenaWaveDef | null = null;

  waveKey: ArenaWaveKey;
  weaponPack: ArenaWeaponPack;
  hp = 100;
  maxHp = 100;
  stamina = 100;
  maxStamina = 100;
  // Legacy saves and runs keep the knife counter. Other melee gear owns its
  // condition on the equipped instance, even when a gun is in the player's hands.
  knifeReserve = 100;
  get alternateMelee() {
    if (!this.bladeUid || this.fieldEquipment) return;
    const item = this.blade;
    return item && item.id !== 'combat_knife' ? item : undefined;
  }
  get knife(): number { return this.alternateMelee?.durability ?? this.knifeReserve }
  set knife(value: number) {
    const item = this.alternateMelee;
    if (item) item.durability = value;
    else this.knifeReserve = value;
  }
  readonly equipmentCaps = new Map<string,number>();
  get meleeDurabilityMax() {
    if (this.alternateMelee) return this.alternateMelee.id === 'simple_knife' ? 36 : 60;
    const blade = this.fieldEquipment && this.blade;
    return blade ? this.equipmentCaps.get(blade.uid) ?? this.maxKnife : this.maxKnife;
  }
  get meleePercent() { return Math.max(0, Math.min(100, Math.round(100 * this.knife / Math.max(1,this.meleeDurabilityMax)))) }
  get attackCost() { return ATTACK_COST[this.meleeSpec.kind] }
  get proneFinish(): ProneFinish {
    if (this.unarmed) return { kind: 'stomp', label: '踩踏处决', cost: 0 };
    const { kind } = this.meleeSpec;
    if (kind === 'knife') {
      return { kind, label: '刀刺处决', cost: this.blade?.id === 'simple_knife' ? 4 : 18 };
    }
    return { kind, label: kind === 'axe' ? '短斧下劈处决' : '钢管下砸处决', cost: this.meleeAction('thrust').hitCost };
  }
  get finishBlocked() { return this.holstered && this.knife > 0 }
  get canFinish() { return !this.finishBlocked && this.knife >= this.proneFinish.cost }
  get finishWarning() {
    const { label, cost } = this.proneFinish;
    return this.finishBlocked ? '取出武器再处决' : label + '需 ' + cost + ' 耐久';
  }
  get meleeName() { return this.activeSpecs[this.blade?.id ?? 'combat_knife']?.short ?? '小刀' }

  maxKnife = 100;
  elapsedMs = 0;
  paused = false;
  outcome: 'victory' | 'defeated' | 'evacuated' | null = null;

  guardRemainingMs = 0;
  guardRecoveryMs = 0;
  private defenseReadyMs = 0;
  guardBrokenMs = 0;
  guardNeedsRelease = false;
  grabbedByUid: string | null = null;
  private grabTickMs = 0;
  struggleProgress = 0;
  struggleCount = 0;
  enemyMelee(foe: ArenaEnemy) {
    const id = foe.spec.meleeWeapon;
    return id ? this.activeSpecs[id]?.melee ?? KNIFE : undefined;
  }

  get meleeSpec() {
    const spec = this.activeSpecs[this.blade?.id ?? 'combat_knife']?.melee ?? KNIFE;
    if (this.meleeDuel) return DUEL_MELEE[spec.kind];
    return this.meleeFeatures.useTrialSpecs ? TRIAL_MELEE[spec.kind] : spec;
  }
  get fistAction() {
    const u = this.realtime?.unarmed;
    if (u) return { ...FIST, damage: u.fistDamage, stance: u.fistStance };
    return this.meleeDuel ? DUEL_FIST : FIST;
  }
  private get perfectWindowMs() { return this.unarmed ? KNIFE.parryWindowMs : this.meleeSpec.parryWindowMs }
  meleeAction(mode: 'light' | 'thrust'): Strike {
    const spec = this.meleeSpec;
    const action = mode === 'light' ? spec.light : spec.heavy;
    const hitCost = this.fieldEquipment ? 1 : action.hitCost;
    if (this.holstered || (mode === 'light' && this.knife < hitCost)) return this.fistAction;
    return this.fieldEquipment ? {...action, hitCost} : action;
  }

  private gear = new Map<string,{stagger:number;breakBonus:number;guard:number}>();

  private healthDamage(base: number, target?:ArenaEnemy) {
    if (target?.damageTakenMult) base = Math.round(base * target.damageTakenMult);
    return this.corridor ? Math.round(base * .8) : base;
  }

  playerInvulnMs = 0;
  blindMs = 0;
  shieldReadyMs = 0;
  shieldConsumed = false;
  retreatMs = 0;
  get exitMs() { return this.corridor?.room ? RETREAT_MS : 4500; }
  withdrawing = false;

  enemies: ArenaEnemy[] = [];
  props: ArenaEnvProp[] = [];
  mutator: CorridorMutatorDef | null = null;
  incomingAxes: ArenaIncomingAxe[] = [];
  private axeSeq = 0;
  private propSeq = 0;
  ammoPools: Record<string, ArenaAmmoPool> = {};
  flashCount = 2;
  healCount = 2;
  slots: ArenaSlotEntry[] = [];
  activeSlotIndex = 0;
  activeMods: Record<string, SpectrumModSummary> = {};
  activeSpecs: Record<string, FpsWeaponSpec> = {};
  activeModLinks: string[] = [];
  stats: ArenaStats = this.emptyStats();
  log: string[] = [];

  private readonly perfectMeleeMs = 185;
  private readonly perfectProjectileMs = 350;
  private readonly guardDurationMs = 520;
  readonly guardCooldownMs = 720;
  private readonly executeCost = 8;
  private readonly executeDamage = 105;
  readonly dashStaminaCost = 24;
  readonly perfectDefenseStaminaRefund = 25;
  readonly guardBreakRecoveryMs = 800;
  readonly counterWindowDurationMs = 1500;

  readonly fieldEquipment:boolean;
  readonly restrainedTorsoPush: boolean;
  readonly actionModel: ArenaActionModel;
  readonly clock = new CombatClock();
  readonly timeline: CombatTimelineRecorder;
  readonly playerAction: PlayerActionMachine;
  readonly rpgFocus = new TacticalFocusController();
  rpgCombatMode = false;
  get realtime() {
    return this.customWave?.realtime;
  }
  get paired() { return this.isUnified ? this.realtime?.paired : undefined }
  /** A tap has committed the blade to an incoming edge, even after keyup. */
  get parryCommitted() {
    return !!this.paired && (this.enemies.some(e => e.hp > 0 && e.defended === 'perfect') ||
      this.incomingAxes.some(e => e.defended === 'perfect'));
  }
  get hands() {
    const pair = this.paired;
    if (!pair) return;
    const right = this.playerAction.isReloading ? 'magazine'
      : this.knife > 0 && this.blade?.id === pair.blade ? 'knife' : 'empty';
    return { left: 'pistol', right, capacity: 2, occupied: right === 'empty' ? 1 : 2 } as const;
  }
  get kickCost() { return this.paired?.kickCost ?? 0 }
  get kickReady() {
    return this.stamina >= this.kickCost && (!this.paired || (!this.defenseLocked && !this.parryCommitted)) &&
      !!this.getExecutionTarget();
  }
  get meleeDuel() { return this.isUnified && !!this.realtime?.duel }
  private readonly baseEnemyMaxHp = new Map<string, number>();
  private pendingMeleeAim?: MeleeAim;
  private pendingFrameEvents: ArenaEvent[] = [];
  private inFixedAdvance = false;

  get isUnified(): boolean {
    return this.actionModel === 'unified';
  }

  actionSnapshot(): PlayerActionSnapshot {
    return this.playerAction.snapshot();
  }

  clockSnapshot(): ClockSnapshot {
    return this.clock.snapshot();
  }

  timelineSummary(): TimelineSummary {
    return this.timeline.exportSummary();
  }

  constructor(catalog: GridCaseCatalog, opts?: FpsArenaOptions) {
    this.fieldEquipment=!!opts?.fieldEquipment;
    this.restrainedTorsoPush = Boolean(opts?.restrainedTorsoPush);
    this.actionModel = opts?.actionModel ?? 'legacy';
    this.timeline = new CombatTimelineRecorder(Boolean(opts?.recordTimeline));
    this.playerAction = new PlayerActionMachine(this.timeline);
    this.catalog = opts?.catalog;
    this.weaponBases = opts?.weaponBases;
    this.weaponIds = this.catalog
      ? new Set(Object.keys(this.catalog.weapons).filter(id => id !== 'flare'))
      : KNOWN_SPECTRUM_WEAPON_IDS;
    this.board = opts?.existingBoard ?? new AttacheCaseBoard(catalog);
    this.ammoMode = opts?.ammoMode ?? 'pool';
    this.usePlacedWeaponsOnly = opts?.usePlacedWeaponsOnly ?? false;
    this.tactical = opts?.tacticalMovement ? new TacticalPlayer() : null;
    this.customWave = opts?.customWave ?? null;
    this.rng = opts?.rng ?? Math.random;
    this.maxHp = opts?.maxHp ?? 100;
    this.hp = opts?.initialHp ?? this.maxHp;
    this.knife = opts?.customWave?.realtime?.unarmed ? 0 : (opts?.initialKnife ?? 100);

    if (!opts?.existingBoard && !this.usePlacedWeaponsOnly) {
      this.ensureArenaAttachments();
    }

    this.waveKey = opts?.waveKey ?? 'mixed';
    this.weaponPack = opts?.weaponPack ?? (this.usePlacedWeaponsOnly ? 'grid_loadout' : 'rpd_case');
    this.syncFromBoard();
    this.resetWave(this.waveKey, this.customWave ?? undefined);
  }

  private ensureArenaAttachments(): void {
    const has = (id: string) =>
      this.board.placed.some((p) => p.id === id) || this.board.tray.some((t) => t.id === id);
    if (!has('laser_sight')) this.board.addItemToTray('laser_sight', 1);
    if (!has('speed_loader')) this.board.addItemToTray('speed_loader', 1);
    if (!has('shotgun_choke')) this.board.addItemToTray('shotgun_choke', 1);
    if (!has('precision_core')) this.board.addItemToTray('precision_core', 1);
    if (!has('disrupt_core')) this.board.addItemToTray('disrupt_core', 1);
    if (this.board.getDef('ward') && !has('ward')) this.board.addItemToTray('ward', 1);
    if (!has('flare')) this.board.addItemToTray('flare', 1);
    if (!has('m870_shotgun')) this.board.addItemToTray('m870_shotgun', 1);
    if (!has('combat_knife')) this.board.addItemToTray('combat_knife', 1);
  }

  private emptyStats(): ArenaStats {
    return createEmptyArenaStats();
  }

  private recordModTrigger(label: string): void {
    this.stats.modTriggers++;
    this.stats.modBreakdown[label] = (this.stats.modBreakdown[label] ?? 0) + 1;
  }

  private attackSide(x: number, depth: number) {
    const dx = x - (this.tactical?.position ?? 0);
    if (!this.meleeFeatures.directionalImpact) return relativeSide(dx);
    // Indicators face the camera, while the actual attack stays in world space.
    const yaw = this.corridor!.yaw * Math.PI / 180;
    return relativeSide(dx * Math.cos(yaw) - depth * Math.sin(yaw));
  }

  getEnemyLaneSide(uid?: string): 'left' | 'center' | 'right' {
    if (this.tactical) {
      const enemy = this.enemies.find((foe) => foe.uid === uid);
      return enemy ? this.attackSide(enemy.lanePosition ?? this.tactical.position, enemy.distance) : 'center';
    }
    return resolveEnemyLaneSide(this.livingEnemies, uid);
  }

  // Keep a single attacker through approach and windup; rotate by completed starts.
  room: TacticalRoom = 'corridor';
  private lead?: ArenaEnemy;

  private coordinateSquad(player: TacticalPlayer, dt: number, occupied?: ReadonlySet<ArenaEnemy>): void {
    const living = occupied ? this.livingEnemies.filter(e => !occupied.has(e)) : this.livingEnemies;
    if (this.grabbedByUid) return;
    if (this.corridor) {
      const approachScale = this.realtime && this.rpgCombatMode ? RPG_COMBAT_PACING.enemySpeedMult : 1;
      this.lead = this.corridor.coordinate(living, dt, this.lead, approachScale);
      return;
    }
    const ready = living.filter(e => e.downMs <= 0 && e.stunMs <= 0 && !e.frozenTimer && e.restMs <= 0 &&
      !e.proneMs && !e.getupMs && !e.recoveryMs);
    if (!this.lead || !ready.includes(this.lead)) {
      this.lead = ready.sort((a,b) => (a.attackIndex ?? 0) - (b.attackIndex ?? 0) ||
        (a.distance-a.spec.range) - (b.distance-b.spec.range))[0];
      if (this.lead) this.lead.visibleMs = 0;
    }
    let slot = 0;
    const room = TACTICAL_ROOMS[this.room];
    const waitLane = this.lead?.spec.ranged ? Math.max(room.flank, 1.72) : room.flank;
    for (const e of living) {
      e.waiting = e !== this.lead;
      if (!this.lead) continue;
      if (e.downMs > 0 || e.stunMs > 0 || e.frozenTimer > 0 || e.chargeMs > 0) continue;
      // Stay on the entry side while distant. Close toward the player before locking a strike.
      const wide = this.room !== 'corridor';
      const side = e.lane || (this.room === 'loading' ? -1 : 1);
      const track = Math.max(-1.08, Math.min(1.08, player.position));
      const blend = wide ? Math.min(1, Math.max(0, (e.distance - 2.8) / 5)) : 0;
      const approach = track * (1 - blend) + side * room.flank * .58 * blend;
      const waitingSide = this.room === 'loading' ? side : slot % 2 ? 1 : -1;
      const outward = player.position > .1 ? -1 : player.position < -.1 ? 1 : waitingSide;
      const flank = !e.spec.ranged && e.distance <= e.spec.range + .4
        ? outward * Math.max(2, waitLane) : waitingSide * waitLane;
      const target = e.waiting ? flank
        : e.spec.ranged ? -player.position * .4 : approach;
      if (e.waiting) slot++;
      e.lanePosition = approachPosition(e.lanePosition ?? 0, target, dt * 2.25);
      if (e.waiting && living.length > 1 && !e.spec.ranged) {
        // Keep the opening lanes clear, then close the formation once melee begins.
        // An attacker should never walk all the way back to its spawn after a swing.
        const engaged = (e.attackIndex ?? 0) > 0 || (this.lead.attackIndex ?? 0) > 0;
        const waitDepth = wide && engaged ? 3.6 : room.waitDepth;
        const depth = Math.max(waitDepth, this.lead.spec.ranged ? 4.4 : 0) + Math.floor((slot - 1) / 2) * 1.4;
        // Rotation only changes the attacker's lane, never grants free knockback.
        const paceSpeed = e.spec.speed * (this.rpgCombatMode ? RPG_COMBAT_PACING.enemySpeedMult : 1);
        if (e.distance > depth && e.visibleMs) e.distance = approachPosition(e.distance, depth, dt * paceSpeed);
      }
    }
    const projected = living.map(e => ({e, ...projectTacticalEnemy((e.lanePosition ?? 0)-player.position, e.visualDistance, 1280, 720, player.crouchProgress)}));
    for (const p of projected) {
      const e = p.e;
      // Require a readable windup. Once locked, a sidestep may clip an arm.
      const margin = 90 + Math.min(220, p.width * (e.chargeMs ? .1 : .28));
      const visible = p.x > margin && p.x < 1280-margin &&
        !projected.some(q => q.e !== e && q.e.distance > 0 && q.e.visualDistance < e.visualDistance && q.e.downMs <= 0 &&
          Math.abs(q.x-p.x) < .36*q.width + .16*p.width);
      e.visibleMs = visible ? (e.visibleMs ?? 0) + dt*1000 : 0;
      if (e.chargeMs > 0 && (!visible || e.waiting)) {
        e.chargeMs = 0;
        e.tacticalAttack = undefined;
        e.defended = null;
        e.restMs = 650;
      }
    }
  }

  shiftLane(direction: -1 | 1): boolean {
    if (this.paused || this.outcome || !this.tactical || this.grabbedByUid) return false;
    if (this.stamina < this.dashStaminaCost) return false;
    if (!this.tactical.shift(direction)) return false;
    this.stamina = Math.max(0, this.stamina - this.dashStaminaCost);
    return true;
  }

  private grantCounterReward(enemyUid: string): void {
    this.stamina = Math.min(this.maxStamina, this.stamina + this.perfectDefenseStaminaRefund);
    this.openCounterWindow(enemyUid);
  }

  private openCounterWindow(enemyUid: string): void {
    if (!this.tactical) return;
    const foe = this.enemies.find((e) => e.uid === enemyUid && e.hp > 0);
    if (foe) {
      foe.counterWindowMs = Math.max(foe.counterWindowMs ?? 0, this.counterWindowDurationMs+(this.bladePart==='guard'?500:0));
    }
  }

  toggleCrouch(): boolean {
    if (this.paused || this.outcome || !this.tactical || this.grabbedByUid) return false;
    this.tactical.toggleCrouch();
    return true;
  }

  private staggerGuard(): void {
    if (!this.corridor?.room) return;
    this.releaseGuard();
    this.guardBrokenMs = 800;
    this.guardNeedsRelease = true;
    this.stats.guardBreaks++;
    if (this.isUnified) {
      this.playerAction.exitGuard(this.elapsedMs, 'guard_break');
      this.timeline.record({
        tick: Math.round(this.elapsedMs / FIXED_STEP_MS),
        timeMs: this.elapsedMs,
        actor: 'player',
        channel: 'defense',
        phase: 'guard_broken',
        stamina: Math.round(this.stamina),
        detail: 'guard broken (800ms)',
      });
    }
    // A queued perfect defense cannot survive a block that forced the guard down.
    for (const foe of this.enemies) foe.defended = null;
    for (const axe of this.incomingAxes) axe.defended = null;
  }

  releaseGuard(): void {
    this.guardNeedsRelease = false;
    // Letting go before the defense lock ends cancels only the pending hold.
    // A parry already marked on an incoming strike survives a short tap.
    if (this.isUnified && this.playerAction.buffered?.kind === 'guard') {
      this.playerAction.clearBuffer(this.elapsedMs, 'release');
    }
    if (this.tactical) {
      this.tactical.guardHeld = false;
      this.guardRemainingMs = 0;
    }
    if (this.isUnified && this.playerAction.phase === 'guard') {
      this.playerAction.exitGuard(this.elapsedMs, 'release');
    }
  }

  private resolveTacticalAvoidance(attack: TacticalAttack | undefined, enemyUid: string): ArenaEvent | null {
    if (!this.tactical || !attack) return null;
    // A corridor grab has already passed reach and cover checks. Only ducking clears it.
    const avoidance = this.tactical.avoid(attack, !!this.corridor && !!attack.isGrab);
    if (avoidance === 'hit') return null;
    const event = avoidance === 'dodge'
      ? { kind: 'dodge' as const, label: '横向避开!' }
      : avoidance === 'crouch'
        ? { kind: 'crouch_evade' as const, label: '蹲伏避险!' }
        : { kind: 'safe' as const, label: '避开攻击' };
    if (avoidance === 'dodge') {
      this.stats.dodges++;
      this.grantCounterReward(enemyUid);
      this.pushLog(`${enemyUid} ${event.label}`);
      return {
        ...event,
        enemyUid,
        color: '#98cc8b',
        big: true,
        focusBoost: true,
        staminaDelta: this.perfectDefenseStaminaRefund,
      };
    }
    if (avoidance === 'crouch') {
      this.stats.crouchEvades++;
      this.grantCounterReward(enemyUid);
      this.pushLog(`${enemyUid} ${event.label}`);
      return {
        ...event,
        enemyUid,
        color: '#98cc8b',
        big: true,
        focusBoost: true,
        staminaDelta: this.perfectDefenseStaminaRefund,
      };
    }
    this.stats.safeAvoids++;
    this.pushLog(`${enemyUid} ${event.label}`);
    return { ...event, enemyUid, color: '#98cc8b', big: false };
  }

  private hasAnyFluxConduit(): boolean {
    return this.board.beltLinks().some((l) => {
      const src = this.board.placed.find((i) => i.uid === l.sourceUid);
      return src?.id === 'flux_conduit';
    });
  }

  private triggerEnrageIfNeeded(foe: ArenaEnemy): ArenaEvent | null {
    const ratio = foe.spec.enrageAtRatio;
    if (!ratio || foe.enraged || foe.hp <= 0 || foe.hp > foe.spec.maxHp * ratio) return null;
    foe.enraged = true;
    foe.restMs = 0;
    foe.downMs = 0;
    foe.hitFlash = 1;
    this.pushLog(`${foe.uid} ${foe.spec.name} 进入狂暴二阶段！`);
    return {
      kind: 'enrage',
      enemyUid: foe.uid,
      label: '二阶段狂暴!',
      color: '#ef4444',
      big: true,
      isCrit: true,
    };
  }

  private pushLog(msg: string): void {
    this.log.unshift(`${(this.elapsedMs / 1000).toFixed(1)}s ${msg}`);
    if (this.log.length > 48) this.log.pop();
  }

  /** Counts total ammo rounds currently stored inside the physical grid case. */
  countGridAmmo(ammoId: FpsCaseAmmoId): number {
    return this.board.placed
      .filter((i) => i.id === ammoId)
      .reduce((sum, i) => sum + (i.count ?? 1), 0);
  }

  /** Removes N rounds of a specific stackable ammo item from placed grid stacks. */
  private consumeGridAmmo(ammoId: FpsCaseAmmoId, count: number): number {
    let remaining = Math.max(0, count);
    let consumed = 0;
    while (remaining > 0) {
      const stack = this.board.placed.filter((i) => i.id === ammoId).at(-1);
      if (!stack) break;
      const cur = stack.count ?? 1;
      const take = Math.min(cur, remaining);
      stack.count = cur - take;
      remaining -= take;
      consumed += take;
      if (stack.count <= 0) {
        this.board.placed = this.board.placed.filter((i) => i.uid !== stack.uid);
        this.board.rebuildOccupancy();
      }
    }
    return consumed;
  }

  /** Refunds rounds back into an existing stack or auto-places a new stack on the grid. */
  private refundGridAmmo(ammoId: FpsCaseAmmoId, count: number): void {
    if (count <= 0) return;
    const cap = this.board.getDef(ammoId)?.stackLimit ?? 10;
    let left = count;
    for (const st of this.board.placed) {
      if (st.id !== ammoId) continue;
      const cur = st.count ?? 1;
      const space = cap - cur;
      if (space > 0) {
        const add = Math.min(space, left);
        st.count = cur + add;
        left -= add;
        if (left <= 0) return;
      }
    }
    if (left > 0) {
      const res = this.board.autoPlaceInBoard(ammoId);
      if (res.ok && res.uid) {
        const added = this.board.placed.find((i) => i.uid === res.uid);
        if (added) added.count = Math.min(cap, left);
      }
    }
  }

  private getPoolKey(weapon: FpsWeaponSpec): string | null {
    if (this.ammoMode === 'grid') {
      if (!weapon.caseAmmoId) return null;
      if(weapon.instanceUid)return weapon.instanceUid;
      return this.tactical ? weapon.id : weapon.caseAmmoId;
    }
    return weapon.ammoPool ?? null;
  }

  /** Re-reads placed weapons, grid ammo stacks, and all star adjacency mods from the board. */
  syncFromBoard(): void {
    const legacyMods = this.board.computeWeaponMods();
    const links = this.board.beltLinks();
    this.activeModLinks = [];

    this.gear.clear();
    const byTargetId = new Map<
      string,
      {
        focusTimeMult: number;
        spreadMult: number;
        reloadTimeMult: number;
        magBonus: number;
        dmgMult: number;
        labels: Set<string>;
        srcIds: string[];
      }
    >();

    for (const l of links) {
      const src = this.board.placed.find((i) => i.uid === l.sourceUid);
      const dst = this.board.placed.find((i) => i.uid === l.targetUid);
      if (!src || !dst) continue;
      const srcDef = this.board.getDef(src);
      const dstDef = this.board.getDef(dst);
      if (!srcDef || !dstDef) continue;
      this.activeModLinks.push(`${srcDef.name} → ${dstDef.name}`);

      let entry = byTargetId.get(dst.id);
      if (!entry) {
        entry = {
          focusTimeMult: 1,
          spreadMult: 1,
          reloadTimeMult: 1,
          magBonus: 0,
          dmgMult: 1,
          labels: new Set<string>(),
          srcIds: [],
        };
        byTargetId.set(dst.id, entry);
      }
      const adj = srcDef.adjacencyMod;
      if (adj && this.catalog) {
        const bonus = this.gear.get(dst.id) ?? {stagger:1,breakBonus:0,guard:1};
        bonus.stagger *= adj.staggerMult ?? 1;
        bonus.breakBonus += adj.partBreakBonus ?? 0;
        bonus.guard *= adj.guardCostMult ?? 1;
        this.gear.set(dst.id,bonus);
      }
      if (adj?.focusTimeMult) entry.focusTimeMult *= adj.focusTimeMult;
      if (adj?.spreadMult) entry.spreadMult *= adj.spreadMult;
      if (adj?.reloadTimeMult) entry.reloadTimeMult *= adj.reloadTimeMult;
      if (adj?.magBonus) entry.magBonus += adj.magBonus;
      if (adj?.dmgMult) entry.dmgMult *= adj.dmgMult;
      entry.labels.add(srcDef.name);
      entry.srcIds.push(src.id);
    }

    const activeMods: Record<string, SpectrumModSummary> = {};
    const specs: Record<string, FpsWeaponSpec> = {};

    for (const id of this.weaponIds) {
      const entry = byTargetId.get(id);
      const baseLegacy =
        id === 'sls_pistol' ? legacyMods.pistol : id === 'm870_shotgun' ? legacyMods.shotgun : null;
      const summary = resolveSpectrumModSummary(
        entry
          ? {
              focusTimeMult: entry.focusTimeMult,
              spreadMult: entry.spreadMult,
              reloadTimeMult: entry.reloadTimeMult,
              magBonus: entry.magBonus,
              dmgMult: entry.dmgMult,
              activeLabels: [...entry.labels],
            }
          : baseLegacy,
        entry?.srcIds ?? [],
      );
      activeMods[id] = summary;
      specs[id] =
        this.usePlacedWeaponsOnly || id in SPECTRUM_RUN_WEAPONS
          ? resolveSpectrumWeaponSpec(id, summary, this.weaponBases?.[id] ?? this.catalog?.weapons[id])
          : resolveRe4WeaponSpec(id, summary);
    }

    // Duplicate guns share one combat slot. Only its first instance supplies the bag bonus.
    const seenGuns = new Set<string>();
    for (const item of this.board.placed) {
      if (!specs[item.id] || seenGuns.has(item.id)) continue;
      seenGuns.add(item.id);
      if (kitBonus(this.board, item) === 'reload') {
        const spec = specs[item.id];
        specs[item.id] = { ...spec, reloadTime: spec.reloadTime * 0.85 };
        this.activeModLinks.push(`快拔包 → ${this.board.getDef(item)?.name ?? item.id}`);
      }
    }
    const seenMeds = new Set<string>();
    for (const item of this.board.placed) {
      if (seenMeds.has(item.id) || kitBonus(this.board, item) !== 'heal') continue;
      seenMeds.add(item.id);
      this.activeModLinks.push(`急救包 → ${this.board.getDef(item)?.name ?? item.id}`);
    }
    if (!this.catalog || this.catalog.weapons.flare) {
      specs.flare = resolveSpectrumWeaponSpec('flare', null, this.catalog?.weapons.flare);
    }
    if (!this.catalog) for (const w of V2_SPECTRUM_WEAPONS) {
      if (!specs[w.id]) specs[w.id] = w;
    }

    if (!this.fieldEquipment) {
      for (const item of this.board.placed) {
        if (item.id === 'bow' || item.id === 'crossbow') {
          item.durability ??= 8;
        } else if (item.id === 'simple_knife') {
          item.durability ??= 36;
        }
      }
      if (specs.crossbow && this.ammoMode === 'grid') {
        const usePiercer = this.countGridAmmo('piercer') > 0;
        if (usePiercer) {
          specs.crossbow = {
            ...specs.crossbow,
            caseAmmoId: 'piercer',
            ap: true,
            damage: piercerDamage(specs.crossbow.damage),
          };
        }
      }
    }

    if(this.fieldEquipment){
      for(const i of this.board.placed){
        if(this.board.getDef(i)?.type!=='weapon')continue;
        const uid=links.find(l=>l.targetUid===i.uid)?.sourceUid;
        // An already loaded bolt keeps its type. Empty crossbows prefer the
        // armour-piercing stack, just like the shared grid weapon above.
        if (i.id === 'crossbow' && !(this.ammoPools[i.uid]?.mag ?? i.loaded)) {
          i.chamber = this.countGridAmmo('piercer') > 0 ? 'piercer' : 'bolt';
        }
        specs[i.uid]=fieldWeapon(i,this.board.placed.find(j=>j.uid===uid)?.id);
      }
    }
    this.activeMods = activeMods;
    this.activeSpecs = specs;

    if (this.ammoMode === 'grid') {
      this.syncGridAmmoPools();
      this.flashCount = this.board.placed.filter((i) => i.id === 'flare').length;
      this.healCount = this.board.placed.filter((i) => {
        const d = this.board.getDef(i);
        return d?.type === 'medical' && (d.healAmount ?? 0) > 0;
      }).length;
    } else {
      this.ensurePool('pistol', specs.sls_pistol.magSize, 40);
      this.ensurePool('shotgun', specs.m870_shotgun.magSize, 18);
      this.ensurePool('smg', specs.vector_smg.magSize, 99);
      this.ensurePool('rifle', specs.m24_sniper.magSize, 15);
      this.ensurePool('grenade', specs.m79_launcher.magSize, 6);
    }

    this.rebuildSlots();
  }

  private syncGridAmmoPools(): void {
    if (this.tactical) {
      // Grid stacks include loaded rounds. Only unallocated rounds are available for reload.
      const equipped = new Set(this.board.placed.map(item => this.fieldEquipment?item.uid:item.id));
      const key=(w:FpsWeaponSpec)=>w.instanceUid??w.id;
      const remaining = new Map<FpsCaseAmmoId, number>();
      const weapons = Object.values(this.activeSpecs).filter(w => w.caseAmmoId && equipped.has(key(w)));
      for (const id of Object.keys(this.ammoPools)) {
        if (!equipped.has(id)) delete this.ammoPools[id];
      }
      // Preserve existing magazines before loading newly equipped guns.
      weapons.sort((a,b) => Number(!this.ammoPools[key(a)]) - Number(!this.ammoPools[key(b)]));
      for (const w of weapons) {
        const ammo = w.caseAmmoId!;
        const available = remaining.get(ammo) ?? this.countGridAmmo(ammo);
        const instance=w.instanceUid?this.board.placed.find(i=>i.uid===w.instanceUid):undefined;
        const pool = this.ammoPools[key(w)] ??= {mag:instance?(instance.loaded??0):w.magSize,magMax:w.magSize,reserve:0};
        if(w.drawSeconds){
          // Drawing a bow doesn't reserve a physical arrow. Two bows can
          // both draw from the last stack until one actually fires.
          pool.mag=available>0?1:0;pool.reserve=Math.max(0,available-pool.mag);continue;
        }
        pool.magMax = w.magSize;
        pool.mag = Math.min(available, pool.mag, pool.magMax);
        remaining.set(ammo, available - pool.mag);
      }
      for (const w of weapons) {
        const p=this.ammoPools[key(w)];
        if(!w.drawSeconds)p.reserve=remaining.get(w.caseAmmoId!)??0;
      }
      return;
    }
    const map: Array<[FpsCaseAmmoId, number]> = [
      ['pistol_round', this.activeSpecs.sls_pistol.magSize],
      ['shell_round', this.activeSpecs.m870_shotgun.magSize],
      ['heavy_round', this.activeSpecs.m24_sniper.magSize],
    ];
    for (const [id, magCap] of map) {
      const total = this.countGridAmmo(id);
      const prev = this.ammoPools[id];
      if (!prev) {
        const mag = Math.min(magCap, total);
        this.ammoPools[id] = { mag, magMax: magCap, reserve: Math.max(0, total - mag) };
      } else {
        prev.magMax = magCap;
        const clampedMag = Math.min(prev.mag, magCap, total);
        prev.mag = clampedMag;
        prev.reserve = Math.max(0, total - clampedMag);
      }
    }
  }

  private ensurePool(poolId: string, magMax: number, defaultReserve: number): void {
    const prev = this.ammoPools[poolId];
    if (!prev) {
      this.ammoPools[poolId] = { mag: magMax, magMax, reserve: defaultReserve };
    } else {
      const bonusDiff = magMax - prev.magMax;
      prev.magMax = magMax;
      if (bonusDiff > 0) prev.mag = Math.min(magMax, prev.mag + bonusDiff);
      else prev.mag = Math.min(magMax, prev.mag);
    }
  }

  private rebuildSlots(): void {
    const prevKey = this.slots[this.activeSlotIndex]?.key;
    if (this.weaponPack === 'grid_loadout' || this.usePlacedWeaponsOnly) {
      const next: ArenaSlotEntry[] = [];
      const seen = new Set<string>();
      for (const inst of this.board.placed) {
        if(this.fieldEquipment){
          const spec=this.activeSpecs[inst.uid];
          if(spec)next.push({key:inst.uid,label:spec.short,kind:'weapon',weaponId:inst.id,caseUid:inst.uid});
          continue;
        }
        if (this.weaponIds.has(inst.id) && !seen.has(inst.id)) {
          seen.add(inst.id);
          const spec = this.activeSpecs[inst.id];
          next.push({
            key: inst.id,
            label: spec?.short ?? this.board.getDef(inst)?.name ?? inst.id,
            kind: 'weapon',
            weaponId: inst.id,
            caseUid: inst.uid,
          });
        }
      }
      if (this.flashCount > 0 && this.activeSpecs.flare) {
        next.push({
          key: 'flare',
          label: '闪光弹',
          kind: 'flash',
          weaponId: 'flare',
          count: this.flashCount,
        });
      }
      if (this.healCount > 0) {
        next.push({ key: 'heal', label: '草药/治疗', kind: 'heal', count: this.healCount });
      }
      if ((this.catalog || this.fieldEquipment || (this.usePlacedWeaponsOnly && !this.knife)) &&
          !next.some(slot => slot.kind === 'weapon')) {
        next.unshift({key:'unarmed',label:'徒手',kind:'weapon',weaponId:'unarmed'});
        this.activeSpecs.unarmed = { ...FIST_WEAPON };
      }
      this.slots =
        next.length > 0
          ? next
          : [{ key: 'combat_knife', label: '战术小刀', kind: 'weapon', weaponId: 'combat_knife' }];
    } else if (this.weaponPack === 'rpd_case') {
      this.slots = [
        { key: 'sls_pistol', label: '银鹰手枪', kind: 'weapon', weaponId: 'sls_pistol' },
        { key: 'm870_shotgun', label: 'M870 霰弹', kind: 'weapon', weaponId: 'm870_shotgun' },
        { key: 'combat_knife', label: '战术小刀', kind: 'weapon', weaponId: 'combat_knife' },
        { key: 'flare', label: '闪光弹', kind: 'flash', weaponId: 'flare', count: this.flashCount },
        { key: 'heal', label: '急救喷雾', kind: 'heal', count: this.healCount },
      ];
    } else if (this.weaponPack === 're4_expanded') {
      this.slots = [
        { key: 'sls_pistol', label: '银鹰手枪', kind: 'weapon', weaponId: 'sls_pistol' },
        { key: 'm870_shotgun', label: 'M870 霰弹', kind: 'weapon', weaponId: 'm870_shotgun' },
        { key: 'vector_smg', label: 'Vector 冲锋', kind: 'weapon', weaponId: 'vector_smg' },
        { key: 'm24_sniper', label: 'M24 狙击', kind: 'weapon', weaponId: 'm24_sniper' },
        { key: 'm79_launcher', label: 'M79 榴弹', kind: 'weapon', weaponId: 'm79_launcher' },
        { key: 'flare', label: '闪光弹', kind: 'flash', weaponId: 'flare', count: this.flashCount },
      ];
    } else {
      this.slots = [
        { key: 'x09', label: 'X-09 轨炮', kind: 'weapon', weaponId: 'x09' },
        { key: 'helios', label: 'Helios 激光', kind: 'weapon', weaponId: 'helios' },
        { key: 'fire_tome', label: '炽炎火球', kind: 'weapon', weaponId: 'fire_tome' },
        { key: 'storm_staff', label: '连锁闪电', kind: 'weapon', weaponId: 'storm_staff' },
        { key: 'astral_wand', label: '星界飞弹', kind: 'weapon', weaponId: 'astral_wand' },
        { key: 'frost_prism', label: '凛冬冰霜', kind: 'weapon', weaponId: 'frost_prism' },
      ];
    }

    const foundIdx = prevKey ? this.slots.findIndex((s) => s.key === prevKey) : 0;
    this.activeSlotIndex = foundIdx >= 0 ? foundIdx : 0;
    if (this.fieldEquipment && !this.bladeUid) {
      const first = this.blade;
      if (first) {
        this.bladeUid = first.uid;
        this.knife = first.durability ?? this.knife;
      } else {
        this.knife = 0;
      }
    }
    if (!this.fieldEquipment && this.usePlacedWeaponsOnly) {
      const melee = this.slots.filter(s => s.weaponId !== 'unarmed' && this.activeSpecs[s.key]?.paradigm === 'melee');
      const chosen = melee.find(s => s.caseUid === this.bladeUid) ?? melee[0];
      this.bladeUid = chosen?.caseUid;
      const item = this.alternateMelee;
      if (item) item.durability ??= item.id === 'simple_knife' ? 36 : 60;
    }
  }

  setWeaponPack(pack: ArenaWeaponPack): void {
    this.weaponPack = pack;
    this.rebuildSlots();
    this.pushLog(
      pack === 'rpd_case'
        ? '切换：RE4R 手提箱标准装备'
        : pack === 're4_expanded'
          ? '切换：RE4R 进阶军械库'
          : pack === 'grid_loadout'
            ? '切换：手提箱实装出战'
            : '切换：v2 重火与元素魔法实验包',
    );
  }

  // A holstered weapon stays in its numbered slot. Never model fists by
  // writing zero durability or inserting an extra slot into the case.
  private handsFree = false;
  get holstered() { return this.handsFree }

  holsterWeapon(): boolean {
    if (
      this.paired ||
      !this.meleeFeatures.manualHolsterOnly ||
      this.holstered ||
      this.paused ||
      this.outcome ||
      this.interaction ||
      this.grabbedByUid ||
      this.defenseLocked ||
      this.activeSlot.key === 'unarmed'
    )
      return false;
    this.cancelMeleeCharge();
    if (this.isUnified) {
      if (this.playerAction.isReloading) this.interruptReload('holster');
      else if (this.playerAction.isSwitching || this.playerAction.phase === 'cycle') {
        this.playerAction.interruptToIdle('holster', this.elapsedMs);
      }
    }
    this.drawTime = 0;
    this.meleeNotice = undefined;
    this.handsFree = true;
    return true;
  }

  unholsterWeapon(): boolean {
    if (
      !this.meleeFeatures.manualHolsterOnly ||
      !this.holstered ||
      this.paused ||
      this.outcome ||
      this.interaction ||
      this.grabbedByUid ||
      this.defenseLocked
    )
      return false;
    this.cancelMeleeCharge();
    this.drawTime = 0;
    this.meleeNotice = undefined;
    this.handsFree = false;
    return true;
  }

  toggleHolster(): boolean {
    return this.holstered ? this.unholsterWeapon() : this.holsterWeapon();
  }

  selectSlot(index: number): ArenaSlotEntry | null {
    if (this.interaction?.kind === 'finish' || index < 0 || index >= this.slots.length) return null;
    if (this.paired && this.slots[index].key !== this.paired.gun) return null;
    if (index !== this.activeSlotIndex || this.holstered) this.cancelMeleeCharge();
    this.handsFree = false;
    if (this.meleeFeatures.fatigueGripPose) this.meleeNotice = undefined;
    const slot = this.slots[index];
    if (this.fieldEquipment && slot.caseUid && this.activeSpecs[slot.caseUid]?.paradigm === 'melee') {
      const old=this.blade;
      if(old)old.durability=this.knife;
      this.bladeUid=slot.caseUid;
      this.knife=this.blade?.durability ?? (slot.weaponId === 'simple_knife' ? 36 : 60);
    }
    if (!this.fieldEquipment && slot.caseUid && this.activeSpecs[slot.key]?.paradigm === 'melee') {
      this.bladeUid = slot.caseUid;
      const item = this.alternateMelee;
      if (item) item.durability ??= item.id === 'simple_knife' ? 36 : 60;
    }
    this.drawTime=0;
    this.activeSlotIndex = index;
    return this.slots[index];
  }

  get activeSlot(): ArenaSlotEntry {
    if (this.holstered) return FIST_SLOT;
    return this.slots[this.activeSlotIndex] ?? this.slots[0];
  }

  private delayed=new WeakSet<object>();
  firstGuardSpent=false;
  firstAimSpent=false;
  firstAction='';
  halfReload=new Set<string>();
  drawTime=0;
  get bladePart(){return this.blade?this.activeSpecs[this.blade.uid]?.linkedPart:undefined}
  get preAiming(){return !this.firstAimSpent && this.activeWeapon.linkedPart==='scope' && !!this.activeItem?.loaded && !!this.activeAmmo?.mag}

  bladeUid?:string;
  get blade(){
    return this.board.placed.find(i=>this.bladeUid ? i.uid===this.bladeUid : this.activeSpecs[i.id]?.paradigm==='melee');
  }
  get activeItem(){return this.board.placed.find(i=>i.uid===this.activeSlot.caseUid)}
  get drawFraction(){return Math.min(1,this.drawTime/(this.activeWeapon.drawSeconds??1))}
  get activeWeapon(): FpsWeaponSpec {
    if (this.holstered) return FIST_WEAPON;
    if(this.fieldEquipment&&this.activeSlot?.caseUid)return this.activeSpecs[this.activeSlot.caseUid];
    const id = this.activeSlot?.weaponId ?? 'sls_pistol';
    return this.activeSpecs[id] ?? this.activeSpecs.sls_pistol ?? this.activeSpecs[this.slots[0].key];
  }

  get activeAmmo(): ArenaAmmoPool | null {
    const w = this.activeWeapon;
    if (w.resType !== 'ammo') return null;
    const key = this.getPoolKey(w);
    if (!key) return null;
    if (this.ammoMode === 'grid') this.syncGridAmmoPools();
    return this.ammoPools[key] ?? null;
  }

  hasCore(weaponId: string, coreId: string): boolean {
    const target = this.board.placed.find((i) => i.id === weaponId);
    if (!target) return false;
    return this.board.beltLinks().some((l) => {
      if (l.targetUid !== target.uid) return false;
      const src = this.board.placed.find((i) => i.uid === l.sourceUid);
      return src?.id === coreId;
    });
  }

  hasBoardItem(itemId: string): boolean {
    return this.board.placed.some((i) => i.id === itemId);
  }

  get frontEnemy(): ArenaEnemy | undefined {
    return this.livingEnemies[0];
  }

  get unarmed(): boolean {
    return !!this.corridor && (this.holstered || this.knife <= 0 || !!this.realtime?.unarmed);
  }

  get meleeExhausted() {
    return !!this.meleeFeatures.fatigueGripPose && this.activeWeapon.paradigm === 'melee' &&
      this.stamina < (this.meleeAction('light') === this.fistAction ? MELEE.fist : this.attackCost.light);
  }

  get livingEnemies(): ArenaEnemy[] {
    return this.enemies
      .filter((e) => e.hp > 0)
      .sort((a, b) => a.distance - b.distance);
  }

  resetWave(waveKey: ArenaWaveKey = this.waveKey, customWave?: ArenaWaveDef): void {
    this.waveKey = waveKey;
    if (customWave) this.customWave = customWave;
    const def =
      customWave ?? this.customWave ?? ARENA_WAVES.find((w) => w.key === waveKey) ?? ARENA_WAVES[0];
    this.lead = undefined;
    this.corridor = undefined;
    this.room = def.room ?? 'corridor';
    this.mutator = def.mutator ? (this.catalog?.mutators ?? CORRIDOR_MUTATORS)[def.mutator] : null;
    const stanceMult = this.mutator?.enemyStanceMult ?? 1;
    const hpMult = this.rpgCombatMode ? RPG_COMBAT_PACING.enemyHpMult : 1;
    this.baseEnemyMaxHp.clear();
    this.enemies = def.enemies.map((item, idx) => {
      const uid = `E${idx + 1}`;
      this.baseEnemyMaxHp.set(uid, item.spec.maxHp);
      const scaledMaxHp = Math.max(1, Math.round(item.spec.maxHp * hpMult));
      const spec = hpMult !== 1 ? { ...item.spec, maxHp: scaledMaxHp } : item.spec;
      const maxStance = Math.max(10, Math.round(spec.maxStance * stanceMult));
      const lane = ([0, 1, -1] as const)[idx % 3];
      const lanePosition = this.room === 'loading' ? (idx ? TACTICAL_ROOMS.loading.flank : -1.05)
        : this.room === 'junction' ? [0, 2.2, -2.4][idx % 3] : lane * 1.8;
      return {
        uid,
        spec,
        ...(item.revival && { revival: { rule: item.revival, phase: 'standing' as const, since: 0 } }),
        limbHits: spec.limbBreakHits ? { hand: 0, legs: 0 } : undefined,
        hp: scaledMaxHp,
        stance: Math.min(maxStance, item.openingStance ?? maxStance),
        distance: item.distance,
        visualDistance: item.distance,
        chargeMs: 0,
        restMs: 420 + idx * 360,
        slowMs: 0,
        downMs: 0,
        hitFlash: 0,
        swayAngle: 0,
        swayVel: 0,
        legStagger: 0,
        decals: [],
        defended: null,
        revealed: !item.spec.hidden,
        recentHitMs: 0,
        shieldHp: item.spec.maxShield ?? 0,
        shieldRegenTimerMs: 0,
        enraged: false,
        stunMs: 0,
        regenTick: 0,
        ...(this.tactical ? { lane, lanePosition, attackIndex: 0 } : {}),
        ...createTargetStatus(),
      };
    });
    this.props = (def.props ?? []).map((p) => ({
      ...p,
      id: `prop_${++this.propSeq}`,
      triggered: false,
    }));
    this.incomingAxes = [];
    this.axeSeq = 0;
    this.stamina = this.maxStamina;
    this.handsFree = false;
    this.cancelMeleeCharge();
    this.meleeNotice = undefined;
    this.elapsedMs = 0;
    this.outcome = null;
    this.clock.reset();
    this.playerAction.reset();
    this.rpgFocus.reset();
    this.timeline.clear();
    this.pendingMeleeAim = undefined;
    this.pendingFrameEvents = [];
    this.guardRemainingMs = 0;
    this.guardRecoveryMs = 0;
    this.defenseReadyMs = 0;
    this.guardBrokenMs = 0;
    this.meleeReadyMs = 0;
    this.guardNeedsRelease = false;
    this.interaction = undefined;
    this.clearGrab();
    this.playerInvulnMs = 0;
    this.blindMs = 0;
    this.shieldReadyMs = 0;
    this.shieldConsumed = false;
    this.retreatMs = 0;
    this.withdrawing = false;
    this.tactical?.reset();
    this.stats = this.emptyStats();
    this.log = [];

    if (!this.usePlacedWeaponsOnly) {
      this.hp = this.maxHp;
      this.knife = this.maxKnife;
      this.flashCount = 2;
      this.healCount = 2;
    }

    if (this.ammoMode === 'pool') {
      this.refillAllAmmo();
    } else {
      this.ammoPools = {};
      this.syncGridAmmoPools();
    }
    this.rebuildSlots();
    this.pushLog(`开始波次：${def.label}`);
  }

  refillAllAmmo(): void {
    this.ammoPools.pistol = {
      mag: this.activeSpecs.sls_pistol.magSize,
      magMax: this.activeSpecs.sls_pistol.magSize,
      reserve: 40,
    };
    this.ammoPools.shotgun = {
      mag: this.activeSpecs.m870_shotgun.magSize,
      magMax: this.activeSpecs.m870_shotgun.magSize,
      reserve: 18,
    };
    this.ammoPools.smg = {
      mag: this.activeSpecs.vector_smg.magSize,
      magMax: this.activeSpecs.vector_smg.magSize,
      reserve: 99,
    };
    this.ammoPools.rifle = {
      mag: this.activeSpecs.m24_sniper.magSize,
      magMax: this.activeSpecs.m24_sniper.magSize,
      reserve: 15,
    };
    this.ammoPools.grenade = {
      mag: this.activeSpecs.m79_launcher.magSize,
      magMax: this.activeSpecs.m79_launcher.magSize,
      reserve: 6,
    };
  }

  canReload(): boolean {
    const pool = this.activeAmmo;
    return !this.activeWeapon.drawSeconds && this.activeItem?.durability!==0 && !!pool && pool.mag < pool.magMax && pool.reserve > 0;
  }

  completeReload(): number {
    const pool = this.activeAmmo;
    if (!pool || !this.canReload()) return 0;
    const needed = pool.magMax - pool.mag;
    const load = Math.min(needed, pool.reserve);
    pool.mag += load;
    pool.reserve -= load;
    if (this.hasCore(this.activeWeapon.id, 'speed_loader')) {
      this.recordModTrigger('快速装弹器');
    }
    const gunInst = this.board.placed.find((i) => i.id === this.activeWeapon.id);
    if (gunInst && kitBonus(this.board, gunInst) === 'reload') {
      this.recordModTrigger('快拔包');
    }
    this.pushLog(`换弹 +${load}（余备弹 ${pool.reserve}）`);
    return load;
  }

  useHeal(): ArenaEvent | null {
    if (this.outcome || this.grabbedByUid || this.healCount <= 0 || this.hp >= this.maxHp) return null;
    let amount = 60;
    if (this.ammoMode === 'grid') {
      const med = this.board.placed.find((i) => {
        const d = this.board.getDef(i);
        return d?.type === 'medical' && (d.healAmount ?? 0) > 0;
      });
      if (!med) return null;
      amount = this.board.getDef(med)?.healAmount ?? 35;
      if (kitBonus(this.board, med) === 'heal') {
        amount = Math.round(amount * 1.2);
        this.recordModTrigger('急救包');
      }
      this.board.placed = this.board.placed.filter((i) => i.uid !== med.uid);
      this.board.rebuildOccupancy();
      this.healCount = this.board.placed.filter((i) => {
        const d = this.board.getDef(i);
        return d?.type === 'medical' && (d.healAmount ?? 0) > 0;
      }).length;
    } else {
      this.healCount--;
    }
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    this.rebuildSlots();
    const healed = this.hp - before;
    this.pushLog(`使用治疗 +${healed} HP`);
    return { kind: 'heal', label: `恢复 +${healed}`, color: '#4ade80', big: true };
  }

  revealEnemy(uid: string): void {
    const foe = this.enemies.find((e) => e.uid === uid);
    if (foe && !foe.revealed) {
      foe.revealed = true;
      this.pushLog(`解析 ${foe.uid} ${foe.spec.name} 弱点`);
    }
  }

  triggerBackstep(): ArenaEvent | null {
    if (this.paused || this.outcome || !this.tactical) return null;
    if (this.grabbedByUid || !this.tactical.triggerBackstep()) return null;
    for (const e of this.livingEnemies) {
      e.distance = Math.min(12.2, e.distance + 1.35);
    }
    this.pushLog('后撤步拉开距离');
    return { kind: 'safe', label: '后撤拉距', color: '#cbd5e1' };
  }

  strikeBox(bay: number, damage: number): ArenaEvent {
    const broken = this.corridor?.damageBox(bay, damage);
    return {kind:'hit', hitSource:'wood', label:broken ? '掩体破碎' : '击中木箱', color:'#e6b070'};
  }

  private chargeStartMs?: number;
  private meleeNotice?: { text: string; until: number; source?: 'stab' };
  get meleeWarning() {
    return this.meleeWarningFor(false);
  }

  meleeWarningFor(stabReady: boolean) {
    const note = this.meleeNotice;
    if (!note || this.elapsedMs >= note.until || (stabReady && note.source === 'stab')) return '';
    return note.text;
  }

  private warnMelee(text: string, source?: 'stab') {
    this.meleeNotice = { text, until: this.elapsedMs + 750, source };
  }

  get meleeCharge() {
    if (this.chargeStartMs === undefined) return;
    const u = this.realtime?.unarmed;
    const cost = u && this.unarmed && u.heavyStaminaCost !== undefined
      ? { heavy: u.heavyStaminaCost, full: u.heavyFullStaminaCost ?? u.heavyStaminaCost }
      : undefined;
    return meleeCharge(this.elapsedMs - this.chargeStartMs, this.stamina, this.recoveringMelee, this.meleeSpec.kind, cost);
  }

  beginMeleeCharge() {
    if (this.paused || this.outcome || this.interaction || this.grabbedByUid ||
        !this.tactical || this.tactical.guardHeld || this.activeSlot.kind !== 'weapon' ||
        this.activeWeapon.paradigm !== 'melee' || this.holstered) return;
    if (this.isUnified && (this.playerAction.defenseLocked || this.playerAction.isSwitching)) return;
    const unarmedHeavy = this.unarmed ? this.realtime?.unarmed?.heavyStaminaCost : undefined;
    if (this.unarmed && !unarmedHeavy) {
      this.warnMelee(this.blade ? '耐久耗尽 · 左键出拳' : '徒手 · 左键出拳');
      return;
    }
    if (!this.unarmed && this.knife < this.meleeAction('thrust').hitCost) {
      this.warnMelee('耐久不足 · 仅可轻击');
      return;
    }
    if (unarmedHeavy && this.stamina < unarmedHeavy) {
      this.warnMelee('体力不足 · 重拳需 ' + unarmedHeavy);
      return;
    }
    if (!unarmedHeavy && this.meleeFeatures.fatigueGripPose && this.stamina < this.attackCost.heavy) {
      this.warnMelee('体力不足 · 重击需 ' + this.attackCost.heavy);
      return;
    }
    this.meleeNotice = undefined;
    this.chargeStartMs ??= this.elapsedMs;
    if (this.isUnified && this.playerAction.phase !== 'melee_charge') {
      this.playerAction.beginMeleeCharge(unarmedHeavy ? 'fist' : this.meleeSpec.kind, this.elapsedMs);
    }
  }

  cancelMeleeCharge() {
    this.chargeStartMs = undefined;
    if (this.isUnified && this.playerAction.phase === 'melee_charge') {
      this.playerAction.interruptToIdle('charge_cancelled', this.elapsedMs);
    }
  }

  releaseMeleeCharge(aim?: MeleeAim): ArenaEvent[] {
    const charge = this.meleeCharge;
    this.cancelMeleeCharge();
    if (!charge) return [];
    if (!charge.ready) {
      if (this.stamina < this.attackCost.heavy) this.warnMelee(`体力不足 · 重击需 ${this.attackCost.heavy}`);
      return [];
    }
    if (this.isUnified) {
      this.beginUnifiedMelee('thrust', charge, aim);
      return [];
    }
    return this.strikeMelee('thrust', charge, aim);
  }

  triggerQuickKnife(mode: 'light' | 'thrust' = 'light', aim?: MeleeAim): ArenaEvent[] {
    if (this.chargeStartMs !== undefined) return [];
    if (this.isUnified) {
      this.beginUnifiedMelee(mode, undefined, aim);
      return [];
    }
    return this.strikeMelee(mode, undefined, aim);
  }

  /**
   * Unified player melee command entry (light / charged thrust / formal V quick-knife).
   * Handles pure-logic input buffering (identical across normal & reduced-motion modes)
   * and starts deterministic windup -> single strike frame -> locked/open recovery.
   */
  requestMeleeAttack(
    mode: MeleeSwingKind,
    aim?: MeleeAim,
  ): { started: boolean; buffered: boolean; events: ArenaEvent[] } {
    if (!this.isUnified) {
      const evs =
        mode === 'thrust'
          ? this.releaseMeleeCharge(aim)
          : this.triggerQuickKnife('light', aim);
      return { started: evs.length > 0, buffered: false, events: evs };
    }
    if (this.paused || this.outcome || !this.tactical || this.grabbedByUid || this.interaction || this.parryCommitted) {
      return { started: false, buffered: false, events: [] };
    }
    if (mode === 'thrust') {
      const charge = this.meleeCharge;
      this.cancelMeleeCharge();
      if (!charge) return { started: false, buffered: false, events: [] };
      if (!charge.ready) {
        if (this.stamina < this.attackCost.heavy) this.warnMelee(`体力不足 · 重击需 ${this.attackCost.heavy}`);
        return { started: false, buffered: false, events: [] };
      }
      const started = this.beginUnifiedMelee('thrust', charge, aim);
      return { started, buffered: false, events: [] };
    }
    if (mode === 'light' && (this.chargeStartMs !== undefined || this.tactical.guardHeld)) {
      return { started: false, buffered: false, events: [] };
    }
    if (mode === 'quick_knife' && this.tactical.guardHeld) {
      this.releaseGuard();
    }
    if (this.playerAction.isRecoveringMelee || this.playerAction.isSwitching) {
      const base = this.meleeAction('light');
      const cost = base === this.fistAction
        ? (this.realtime?.unarmed?.lightStaminaCost ?? MELEE.fist)
        : this.attackCost.light;
      if (this.stamina >= cost && this.knife >= base.hitCost) {
        this.playerAction.queueBuffer(mode === 'quick_knife' ? 'quick_knife' : 'melee_light', this.elapsedMs);
        return { started: false, buffered: true, events: [] };
      }
      return { started: false, buffered: false, events: [] };
    }
    if (mode === 'quick_knife') {
      if (this.playerAction.isReloading) this.interruptReload('quick_knife');
      else if (this.playerAction.phase === 'cycle') {
        this.playerAction.interruptToIdle('quick_knife', this.elapsedMs);
      }
    } else if (this.playerAction.isReloading) {
      return { started: false, buffered: false, events: [] };
    }
    const started = this.beginUnifiedMelee(mode, undefined, aim);
    return { started, buffered: false, events: [] };
  }

  private beginUnifiedMelee(
    swingKind: MeleeSwingKind,
    charge?: ReturnType<typeof meleeCharge>,
    aim?: MeleeAim,
  ): boolean {
    if (this.paused || this.outcome || !this.tactical) return false;
    const mode: 'light' | 'thrust' = swingKind === 'thrust' ? 'thrust' : 'light';
    const offhand = this.paired && swingKind === 'quick_knife';
    if (offhand && !this.preciseStab) {
      this.warnMelee('刀刃已损，无法短刺');
      return false;
    }
    if (
      !offhand && this.meleeFeatures.manualHolsterOnly &&
      (this.activeWeapon.paradigm !== 'melee' || (this.holstered && mode !== 'light'))
    ) {
      return false;
    }
    if (this.grabbedByUid || this.interaction) return false;
    if (this.playerAction.isRecoveringMelee) return false;
    const u = this.realtime?.unarmed;
    const unarmedDrill = !!u && this.unarmed;
    const base = unarmedDrill ? this.fistAction : this.meleeAction(mode);
    const weak = unarmedDrill || base === this.fistAction;
    if (this.knife < base.hitCost) {
      this.warnMelee('耐久不足');
      return false;
    }
    const staminaCost = unarmedDrill
      ? mode === 'thrust'
        ? (charge?.cost ?? u.heavyStaminaCost ?? MELEE.fist)
        : (u.lightStaminaCost ?? MELEE.fist)
      : weak
        ? MELEE.fist
        : (charge?.cost ?? (mode === 'light' ? this.attackCost.light : this.attackCost.heavy));
    if (this.stamina < staminaCost) {
      this.warnMelee(`体力不足 · 需 ${staminaCost}`);
      return false;
    }
    this.meleeNotice = undefined;
    // Commit stamina once when entering windup; strike frame will not double-charge stamina.
    this.stamina -= staminaCost;
    if (this.fieldEquipment && !this.firstAction) {
      this.firstAction = this.knife
        ? this.meleeSpec.kind === 'knife'
          ? '突刺'
          : '挥砍'
        : '拳击';
    }
    const toolKind = weak ? 'fist' : this.meleeSpec.kind;
    const timingOverride = unarmedDrill
      ? mode === 'thrust'
        ? { windupMs: u.heavyWindupMs ?? 130, defenseLockMs: 80, recoveryTotalMs: u.heavyRecoveryMs ?? 620 }
        : { windupMs: u.lightWindupMs ?? 90, defenseLockMs: 30, recoveryTotalMs: u.lightRecoveryMs ?? 420 }
      : undefined;
    const action = this.playerAction.beginMeleeSwing({
      swingKind,
      toolKind,
      simTimeMs: this.elapsedMs,
      chargePower: charge?.power,
      chargeCost: charge?.cost,
      staminaPaid: staminaCost,
      returnSlotIndex: swingKind === 'quick_knife' ? this.activeSlotIndex : undefined,
      timingOverride,
    });
    this.pendingMeleeAim = aim;
    this.meleeReadyMs = this.elapsedMs + action.windupMs + action.recoveryTotalMs;
    this.defenseReadyMs =
      this.elapsedMs + action.windupMs + Math.min(action.recoveryTotalMs, action.defenseLockMs);
    this.timeline.record({
      tick: Math.round(this.elapsedMs / FIXED_STEP_MS),
      timeMs: this.elapsedMs,
      actor: 'player',
      channel: 'resource',
      phase: 'stamina_commit',
      actionId: action.actionId,
      stamina: Math.round(this.stamina),
      durability: this.knife,
      detail: `${swingKind} (${toolKind}) -${staminaCost} stam`,
    });
    return true;
  }

  private settleUnifiedMeleeStrike(act: ActivePlayerAction, aim?: MeleeAim): ArenaEvent[] {
    if (this.paused || this.outcome || !this.tactical || this.grabbedByUid || this.interaction) {
      return [];
    }
    const mode: 'light' | 'thrust' = act.swingKind === 'thrust' ? 'thrust' : 'light';
    const base = act.toolKind === 'fist' ? this.fistAction : this.meleeAction(mode);
    const action =
      act.chargePower !== undefined
        ? chargedStrike(base, this.meleeSpec.light.push, act.chargePower)
        : base;
    const weak = (!!this.realtime?.unarmed && this.unarmed) || action === this.fistAction;
    const staminaCost = act.staminaPaid ?? (weak ? MELEE.fist : this.attackCost.light);
    // Missing a sample must never turn a paired knife stab into a horizontal sweep.
    const { targets, box, obstacles, justShort } = this.sweep(action, this.paired ? aim ?? {} : aim);
    const precise = this.preciseStab;
    const point = precise ? aim?.hit : undefined;
    if (targets.length && !weak) this.corridor?.openFiringLane(mode, act.recoveryTotalMs);
    const cost = targets.length || box ? action.hitCost : action.missCost;
    this.knife = Math.max(0, this.knife - cost);
    const p = this.corridor;
    const yard = p?.yard;
    const strike = yard?.beginStrike(staminaCost, cost);
    const flights = new Map<number, number>();
    if (p && yard) {
      for (const hit of obstacles) {
        const barrel = hit.box && yard.barrels.get(hit.box.bay);
        if (barrel) flights.set(barrel.box.bay, yard.launch(p, barrel, this.livingEnemies, action.damage));
      }
    }
    const events: ArenaEvent[] = targets.map(({ foe, distance }, i) => {
      if (!i) return this.primaryStrike(foe, mode, action, distance, point, act.chargePower);
      const dealt = Math.min(
        foe.hp,
        this.healthDamage(Math.round(action.damage * action.pierceFalloff[i - 1]), foe),
      );
      foe.hp -= dealt;
      foe.hitFlash = 1;
      foe.recentHitMs = 240;
      if (this.meleeFeatures.directionalImpact) {
        foe.recentHitPart = 'body';
        this.reactToStrike(foe, mode, action, action.pierceFalloff[i - 1]);
      }
      this.stats.damageDealt += dealt;
      return {
        kind: 'hit' as const,
        enemyUid: foe.uid,
        dmg: dealt,
        label: '扫击 −' + dealt,
        color: '#cbd5e1',
        isQuickKnife: true,
        meleeStopMs: action.hitstopMs,
      };
    });
    if (events[0]?.duelHit?.defense === 'parry') {
      // Extend attack recovery only. The normal defense window is still available.
      act.recoveryTotalMs += DUEL_GUARD.reboundMs;
      this.meleeReadyMs += DUEL_GUARD.reboundMs;
    }
    if (strike) {
      strike.hits = events.map((ev, i) => ({ name: targets[i].foe.spec.name, damage: ev.dmg ?? 0 }));
    }
    if (p) {
      for (const { box: cover, angle, point: contact } of obstacles) {
        const metres = cover && flights.get(cover.bay);
        let event: ArenaEvent;
        if (cover && metres === undefined) {
          const before = p.integrity(cover.bay);
          event = this.strikeBox(cover.bay, weak ? 12 : mode === 'thrust' ? 65 : 40);
          strike?.contacts.push({
            name: p.solid(cover) ? '木箱' : '木箱破碎',
            damage: before - p.integrity(cover.bay),
          });
        } else {
          const label = cover ? '木桶' : '触墙';
          event = { kind: 'hit', hitSource: 'wood', label, color: '#ffa362' };
          if (cover && contact && yard?.fixedBarrel) {
            event.barrelImpact = { bay: cover.bay, power: action.damage, ...contact };
          }
          strike?.contacts.push({ name: label, metres });
        }
        if (this.meleeFeatures.directionalImpact) {
          event.meleeObstacle = { material: cover ? 'wood' : 'wall', angle: precise ? 0 : angle };
        }
        events.push({
          ...event,
          isQuickKnife: true,
          meleeStopMs: this.meleeFeatures.useTrialSpecs ? 32 : action.hitstopMs,
        });
      }
    }
    if (!events.length) {
      if (this.paired && point && this.corridor) {
        // The ray reached a visible body, but the shared sweep rejected the
        // path or distance. An empty ray must never suggest stepping closer.
        const foe = this.livingEnemies.find(e => e.uid === point.enemyUid);
        if (foe) this.warnMelee(this.corridor.reachable(foe) ? '短刺够不到 · 再靠近些' : '前方有掩体', 'stab');
      }
      events.push({
        kind: 'safe',
        label: weak ? '挥空' : mode === 'thrust' ? '空刺' : '挥刀',
        ...(justShort && this.realtime ? { meleeMiss: 'just-short' as const } : {}),
        color: '#cbd5e1',
        isQuickKnife: true,
        sfx: mode === 'thrust' ? 'stab' : 'slash',
      });
    }
    this.checkVictory();
    return events;
  }

  requestReload(): boolean {
    if (!this.isUnified) return this.canReload();
    if (
      this.paused ||
      this.outcome ||
      this.interaction ||
      this.grabbedByUid ||
      this.tactical?.guardHeld ||
      this.parryCommitted ||
      this.playerAction.isReloading ||
      this.playerAction.defenseLocked ||
      this.playerAction.isSwitching ||
      !this.canReload()
    ) {
      return false;
    }
    const w = this.activeWeapon;
    const durationSec = this.halfReload.delete(this.activeSlot.key)
      ? w.reloadTime / 2
      : w.reloadTime;
    this.playerAction.beginReload(w.id, Math.round(durationSec * 1000), this.elapsedMs);
    return true;
  }

  interruptReload(reason = 'interrupt'): boolean {
    if (!this.isUnified || !this.playerAction.isReloading) return false;
    const snap = this.playerAction.snapshot();
    if (
      this.activeWeapon.linkedPart === 'ratchet' &&
      snap.reloadDurationMs > 0 &&
      snap.reloadRemainingMs <= snap.reloadDurationMs / 2
    ) {
      this.halfReload.add(this.activeSlot.key);
    }
    this.playerAction.interruptToIdle(reason, this.elapsedMs);
    return true;
  }

  requestSlotSwitch(index: number, instant = false): boolean {
    if (
      this.paired ||
      this.interaction ||
      this.outcome ||
      index < 0 ||
      index >= this.slots.length ||
      (index === this.activeSlotIndex && !this.holstered)
    ) {
      return false;
    }
    if (!this.isUnified) {
      return this.selectSlot(index) !== null;
    }
    if (this.playerAction.defenseLocked) {
      this.playerAction.queueBuffer('slot_switch', this.elapsedMs, index);
      return true;
    }
    this.cancelMeleeCharge();
    if (this.playerAction.isReloading) this.interruptReload('slot_switch');
    if (this.tactical?.guardHeld) this.releaseGuard();
    this.playerAction.beginSlotSwitch(index, this.elapsedMs, instant);
    if (instant) this.selectSlot(index);
    return true;
  }

  commitUnifiedRangedFire(
    weapon: FpsWeaponSpec,
    pelletHits: readonly PelletHitInput[],
    opts?: {
      consumeResource?: boolean;
      damageMult?: number;
      apOverride?: boolean;
      chillAdd?: number;
      burn?: boolean;
      shatter?: boolean;
      focused?: boolean;
      hitObject?: boolean;
      allowBuffer?: boolean;
    },
  ): { fired: boolean; buffered: boolean; events: ArenaEvent[] } {
    if (!this.isUnified) {
      const before = this.stats.shotsFired;
      const evs = this.fireWeapon(weapon, pelletHits, opts);
      return { fired: this.stats.shotsFired !== before || opts?.consumeResource === false, buffered: false, events: evs };
    }
    if (this.paused || this.outcome || this.interaction || this.grabbedByUid) {
      return { fired: false, buffered: false, events: [] };
    }
    if (this.playerAction.isReloading || this.playerAction.isSwitching || this.playerAction.defenseLocked ||
        (this.paired && (this.tactical?.guardHeld || this.parryCommitted || !this.playerAction.canRaiseWeapon))) {
      return { fired: false, buffered: false, events: [] };
    }
    if (this.playerAction.fireCooldownMs > 0) {
      if (opts?.allowBuffer && !weapon.auto && this.playerAction.fireCooldownMs <= 120) {
        this.playerAction.queueBuffer('ranged_fire', this.elapsedMs, undefined, 120);
        return { fired: false, buffered: true, events: [] };
      }
      return { fired: false, buffered: false, events: [] };
    }
    const before = this.stats.shotsFired;
    const evs = this.fireWeapon(weapon, pelletHits, opts);
    const consumed = opts?.consumeResource ?? true;
    const fired = consumed ? this.stats.shotsFired !== before : evs.length > 0;
    if (fired) {
      this.playerAction.commitRangedShot({
        weaponId: weapon.id,
        fireIntervalMs:
          weapon.id === 'crossbow' ? 220 : 60000 / Math.max(1, weapon.rpm),
        cycleDelayMs: Math.round(manualCycleDelay(weapon.id) * 1000),
        simTimeMs: this.elapsedMs,
      });
    }
    return { fired, buffered: false, events: evs };
  }

  requestGuard(): ArenaEvent | null {
    if (!this.isUnified) return this.triggerGuard();
    if (this.paused || this.outcome || this.grabbedByUid || this.interaction) return null;
    if (this.defenseLocked) {
      this.playerAction.queueBuffer('guard', this.elapsedMs, undefined, 80);
      return null;
    }
    if (this.playerAction.isReloading) this.interruptReload('guard');
    else if (
      this.playerAction.phase === 'recovery_open' ||
      this.playerAction.phase === 'cycle' ||
      this.playerAction.phase === 'lower' ||
      this.playerAction.phase === 'raise'
    ) {
      this.playerAction.interruptToIdle('guard', this.elapsedMs);
    }
    const ev = this.triggerGuard();
    if ((ev || this.paired) && (this.tactical?.guardHeld || this.guardRemainingMs > 0)) {
      this.playerAction.enterGuard(this.elapsedMs);
      this.timeline.record({
        tick: Math.round(this.elapsedMs / FIXED_STEP_MS),
        timeMs: this.elapsedMs,
        actor: 'player',
        channel: 'defense',
        phase: 'guard',
        stamina: Math.round(this.stamina),
        detail: ev?.label ?? '普通格挡',
      });
    }
    return ev;
  }

  private stepPlayerActionTick(stepMs: number, callbacks?: ArenaFrameCallbacks): void {
    if (!this.isUnified) return;
    this.playerAction.stepTick(stepMs, this.elapsedMs, {
      onMeleeStrike: (act) => {
        const sample = this.pendingMeleeAim ?? callbacks?.sampleMeleeAim?.();
        this.pendingMeleeAim = undefined;
        const evs = this.settleUnifiedMeleeStrike(act, sample);
        if (evs.length) this.pendingFrameEvents.push(...evs);
        callbacks?.onMeleeStrikeSettled?.(act, evs, sample);
      },
      onReloadComplete: () => {
        const loaded = this.completeReload();
        callbacks?.onReloadCompleted?.(loaded);
      },
      onSlotSwap: (slotIndex) => {
        this.selectSlot(slotIndex);
        callbacks?.onSlotSwapped?.(slotIndex);
      },
      onRangedCycleBeat: () => {
        callbacks?.onRangedCycleBeat?.(this.activeWeapon.id);
      },
      onConsumeBuffer: (cmd: BufferedCommand) => {
        if (cmd.kind === 'melee_light') {
          return this.beginUnifiedMelee('light');
        }
        if (cmd.kind === 'quick_knife') {
          return this.beginUnifiedMelee('quick_knife');
        }
        if (cmd.kind === 'guard') {
          const ev = this.requestGuard();
          if (ev) this.pendingFrameEvents.push(ev);
          return !!ev;
        }
        if (cmd.kind === 'slot_switch' && cmd.slotIndex !== undefined) {
          return this.requestSlotSwitch(cmd.slotIndex);
        }
        if (cmd.kind === 'reload') {
          return this.requestReload();
        }
        if (cmd.kind === 'ranged_fire') {
          return callbacks?.onBufferedRangedFire?.() ?? false;
        }
        return false;
      },
    });
    // Crossbow automatically begins cocking the next bolt once idle after firing or switching.
    if (
      this.playerAction.phase === 'idle' &&
      !this.holstered &&
      this.activeWeapon.id === 'crossbow' &&
      (this.activeAmmo?.mag ?? 0) === 0 &&
      this.canReload()
    ) {
      this.requestReload();
    }
  }

  setRpgCombatMode(enabled: boolean): void {
    if (this.realtime?.unarmed) return;
    if (this.rpgCombatMode === enabled) return;
    this.rpgCombatMode = enabled;
    const hpMult = enabled ? RPG_COMBAT_PACING.enemyHpMult : 1;
    for (const e of this.enemies) {
      const baseMax = this.baseEnemyMaxHp.get(e.uid) ?? e.spec.maxHp;
      this.baseEnemyMaxHp.set(e.uid, baseMax);
      const prevMax = Math.max(1, e.spec.maxHp);
      const nextMax = Math.max(1, Math.round(baseMax * hpMult));
      const ratio = e.hp > 0 ? e.hp / prevMax : 0;
      e.spec = { ...e.spec, maxHp: nextMax };
      if (e.hp > 0) {
        e.hp = Math.max(1, Math.round(nextMax * ratio));
      }
    }
  }

  toggleTacticalFocus(): boolean {
    if (this.realtime && !this.paired?.focus) return false;
    return this.rpgFocus.toggle(
      !this.paused && !this.outcome && !this.grabbedByUid && !this.interaction,
    );
  }

  recordRpgEvents(events: readonly ArenaEvent[]): readonly RpgCombatCallout[] {
    return this.rpgFocus.ingestEvents(events, this.elapsedMs);
  }

  /**
   * Fixed-timestep frame driver (Glenn Fiedler accumulator, 10 ms ticks).
   * Guarantees identical combat simulation across 30/60/120/144 FPS or jittery frames.
   */
  advanceFrame(rawFrameMs: number, callbacks?: ArenaFrameCallbacks): ArenaFrameResult {
    if (this.paused || this.outcome) {
      return {
        steps: 0,
        alpha: this.clock.alpha,
        simTimeMs: this.clock.simTimeMs,
        tickIndex: this.clock.tickIndex,
        events: [],
      };
    }
    const effectiveFrameMs = this.rpgFocus.stepRealFrameMs(
      rawFrameMs,
      Boolean((this.realtime && !this.paired?.focus) || this.grabbedByUid || this.interaction),
    );
    const collected: ArenaEvent[] = [];
    this.inFixedAdvance = true;
    try {
      const res = this.clock.advance(effectiveFrameMs, (tickIndex, stepMs, simTimeMs) => {
        if (this.paused || this.outcome) return;
        callbacks?.onBeforeTick?.(tickIndex, FIXED_STEP_SEC, simTimeMs);
        this.stepPlayerActionTick(stepMs, callbacks);
        if (this.pendingFrameEvents.length) {
          collected.push(...this.pendingFrameEvents);
          this.pendingFrameEvents.length = 0;
        }
        const stepEvs = this.step(FIXED_STEP_SEC, FIXED_STEP_SEC);
        if (stepEvs.length) collected.push(...stepEvs);
        if (this.pendingFrameEvents.length) {
          collected.push(...this.pendingFrameEvents);
          this.pendingFrameEvents.length = 0;
        }
      });
      if (collected.length) {
        this.rpgFocus.ingestEvents(collected, this.elapsedMs);
      }
      return { ...res, events: collected };
    } finally {
      this.inFixedAdvance = false;
    }
  }

  get preciseStab() {
    return !!this.meleeFeatures.preciseKnifeAim &&
      (this.activeWeapon.paradigm === 'melee' || (!!this.paired && this.blade?.id === this.paired.blade)) &&
      this.meleeSpec.kind === 'knife' && this.meleeAction('light') !== this.fistAction;
  }

  private sweep(action: Strike, aim?: MeleeAim) {
    return sweepMelee(action, this.livingEnemies, this.tactical?.position ?? 0, this.corridor,
      this.preciseStab ? aim : undefined);
  }

  private strikeMelee(mode: 'light' | 'thrust', charge?: ReturnType<typeof meleeCharge>, aim?: MeleeAim): ArenaEvent[] {
    if (this.paused || this.outcome || !this.tactical) return [];
    if (this.meleeFeatures.manualHolsterOnly && (this.activeWeapon.paradigm !== 'melee' ||
        (this.holstered && mode !== 'light'))) return [];
    if (this.grabbedByUid || this.interaction) return [];
    const base = this.meleeAction(mode);
    const action = charge ? chargedStrike(base, this.meleeSpec.light.push, charge.power) : base;
    const weak = action === FIST;
    if (this.recoveringMelee) return [];
    if (this.knife < action.hitCost) {
      this.warnMelee('耐久不足');
      return [];
    }
    const staminaCost = weak ? MELEE.fist : charge?.cost ?? (mode === 'light' ? this.attackCost.light : this.attackCost.heavy);
    if (this.stamina < staminaCost) {
      this.warnMelee(`体力不足 · 需 ${staminaCost}`);
      return [];
    }
    this.meleeNotice = undefined;
    this.stamina -= staminaCost;
    if(this.fieldEquipment&&!this.firstAction)this.firstAction=this.knife?this.meleeSpec.kind==='knife'?'突刺':'挥砍':'拳击';
    this.meleeReadyMs = this.elapsedMs + action.recoveryMs;
    const lock = weak ? 0 : DEFENSE_LOCK[this.meleeSpec.kind][mode];
    this.defenseReadyMs = this.elapsedMs + Math.min(action.recoveryMs, lock);
    const { targets, box, obstacles } = this.sweep(action, aim);
    // Capture the tool before the durability debit can turn the final stab into fists.
    const precise = this.preciseStab;
    const point = precise ? aim?.hit : undefined;
    if (targets.length && !weak) this.corridor?.openFiringLane(mode, action.recoveryMs);
    const cost = targets.length || box ? action.hitCost : action.missCost;
    this.knife = Math.max(0, this.knife - cost);
    const p = this.corridor;
    const yard = p?.yard;
    const strike = yard?.beginStrike(staminaCost,cost);
    // Capture all flight paths before applying knockback or breaking a box.
    const flights = new Map<number,number>();
    if (p && yard) for (const hit of obstacles) {
      const barrel = hit.box && yard.barrels.get(hit.box.bay);
      if (barrel) flights.set(barrel.box.bay,yard.launch(p,barrel,this.livingEnemies,action.damage));
    }
    const events: ArenaEvent[] = targets.map(({foe, distance}, i) => {
      if (!i) return this.primaryStrike(foe, mode, action, distance, point);
      const dealt = Math.min(foe.hp, this.healthDamage(Math.round(action.damage * action.pierceFalloff[i-1]), foe));
      foe.hp -= dealt;
      foe.hitFlash = 1;
      foe.recentHitMs = 240;
      if (this.meleeFeatures.directionalImpact) {
        foe.recentHitPart = 'body';
        this.reactToStrike(foe, mode, action, action.pierceFalloff[i-1]);
      }
      this.stats.damageDealt += dealt;
      return {kind:'hit' as const, enemyUid:foe.uid, dmg:dealt, label:'扫击 −'+dealt,
        color:'#cbd5e1', isQuickKnife:true, meleeStopMs:action.hitstopMs};
    });
    if (strike) strike.hits = events.map((ev,i) => ({ name:targets[i].foe.spec.name, damage:ev.dmg ?? 0 }));
    if (p) for (const {box:cover, angle} of obstacles) {
      const metres = cover && flights.get(cover.bay);
      let event: ArenaEvent;
      if (cover && metres === undefined) {
        const before = p.integrity(cover.bay);
        event = this.strikeBox(cover.bay, weak ? 12 : mode === 'thrust' ? 65 : 40);
        strike?.contacts.push({name:p.solid(cover) ? '木箱' : '木箱破碎',damage:before-p.integrity(cover.bay)});
      } else {
        const label = cover ? '木桶' : '触墙';
        event = {kind:'hit',hitSource:'wood',label,color:'#ffa362'};
        strike?.contacts.push({name:label,metres});
      }
      if (this.meleeFeatures.directionalImpact) event.meleeObstacle = { material: cover ? 'wood' : 'wall', angle: precise ? 0 : angle };
      events.push({ ...event, isQuickKnife: true, meleeStopMs: this.meleeFeatures.useTrialSpecs ? 32 : action.hitstopMs });
    }
    if (!events.length) events.push({ kind:'safe', label:weak ? '挥空' : mode === 'thrust' ? '空刺' : '挥刀',
      color:'#cbd5e1', isQuickKnife:true, sfx:mode === 'thrust' ? 'stab' : 'slash' });
    this.checkVictory();
    return events;
  }

  private meleeReadyMs = 0;
  get defenseLocked() {
    return this.isUnified ? this.playerAction.defenseLocked : this.elapsedMs < this.defenseReadyMs;
  }

  // The cancellable part of recovery runs on arena time, even during local hitstop.
  get meleeReturnProgress() {
    if (this.isUnified) return this.playerAction.meleeReturnProgress;
    if (this.defenseLocked) return 0;
    if (!this.recoveringMelee) return 1;
    return (this.elapsedMs - this.defenseReadyMs) / (this.meleeReadyMs - this.defenseReadyMs);
  }

  // Preview and impact query the same geometry, without consuming stamina or RNG.
  meleePreview(aim?: MeleeAim, includeWindup = false) {
    const charge = this.meleeCharge;
    const swing = includeWindup && this.isUnified && this.playerAction.phase === 'windup'
      ? this.playerAction.active : undefined;
    const thrust = !!charge || swing?.swingKind === 'thrust';
    const action = this.meleeAction(thrust ? 'thrust' : 'light');
    const sweep = this.sweep(action, aim);
    const cost = swing?.staminaPaid ?? (action === this.fistAction ? MELEE.fist : charge?.cost ?? this.attackCost.light);
    const ready = (!this.meleeFeatures.preciseKnifeAim || (!this.paused && !this.outcome)) && !this.interaction && !this.grabbedByUid &&
      this.knife >= action.hitCost && !this.recoveringMelee && !this.tactical?.guardHeld && this.stamina >= cost &&
      (!charge || charge.ready);
    const part = this.preciseStab && sweep.targets.length ? aim?.hit?.part : undefined;
    const first = sweep.targets[0];
    let duel: ReturnType<typeof duelContact> | undefined;
    if (this.meleeDuel && first) {
      // Contact is processed before enemy timers on each fixed tick. Don't
      // advertise a punish or hand interrupt that would land a tick too late.
      const tool = action === this.fistAction ? 'fist' : this.meleeSpec.kind;
      const delay = swing ? swing.windupMs - this.playerAction.phaseElapsedMs
        : MELEE_TIMING_TABLE[tool][thrust ? 'thrust' : 'light'].windupMs;
      duel = duelContact(first.foe, tool, thrust, first.distance, part,
        charge?.power ?? swing?.chargePower, Math.max(0, delay - FIXED_STEP_MS));
      const left = attackWindupMs(first.foe) - first.foe.chargeMs;
      duel.counter &&= (first.foe.recoveryMs ?? 0) >= delay;
      duel.interrupt &&= Math.ceil(left / FIXED_STEP_MS) * FIXED_STEP_MS >= delay;
    }
    return { action, ready, cost, part, ...sweep, duel };
  }
  get recoveringMelee() {
    return this.isUnified ? this.playerAction.isRecoveringMelee : this.elapsedMs < this.meleeReadyMs;
  }

  private reactToStrike(target: ArenaEnemy, mode: 'light' | 'thrust', action: Strike, force = 1,
      duel?: ReturnType<typeof duelContact>) {
    if (deflected(duel) && absorbDuelHit(target, action.stance, duel?.defense === 'parry',
      this.elapsedMs, this.tactical?.crouchProgress ?? 0)) return false;
    if (this.meleeFeatures.directionalImpact) {
      target.hitDirection = this.meleeSpec.kind === 'knife' ? 1 : -1;
      target.hitPower = (mode === 'thrust' ? 1.4 : 1) * force;
      if (target.recentHitPart === 'legs') target.legStagger = 1;
    }
    target.swayVel = Math.max(-8, Math.min(8, target.swayVel + (mode === 'thrust' ? 7 : 5)));
    const inLunge = target.aiState === 'lunge';
    const noPunchStop = !!this.realtime?.unarmed?.noPunchInterrupt && this.unarmed;
    const interrupted = noPunchStop ? false : (duel?.interrupt ?? (target.chargeMs > 0 && !inLunge &&
      (mode === 'thrust' || (!target.spec.elite && (!this.meleeFeatures.useTrialSpecs || !target.winceGuardMs)))));
    // A non-interrupting poke must neither silently cancel a committed attack
    // via wince nor push its contact out of reach. Breaking stance still wins.
    const committed = (!!duel || noPunchStop) && target.chargeMs > 0 && !interrupted;
    if (interrupted) {
      if (this.isUnified) {
        transitionEnemyState(target, 'recovery', `melee_${mode}_interrupt`, this.timeline, this.elapsedMs, 520);
      } else {
        target.chargeMs = 0;
        target.defended = null;
        target.tacticalAttack = undefined;
        target.aiState = 'recovery';
      }
      target.recoveryMs = Math.max(target.recoveryMs ?? 0, 520);
      this.stats.interrupts++;
    }
    if (target.hp > 0) {
      const stanceLoss = Math.round(action.stance * force);
      target.stance = Math.max(0, target.stance - stanceLoss);
      const dest = target.distance + (committed ? 0 : action.push * force);
      if (this.corridor) this.corridor.push(target,dest);
      else target.distance = Math.min(12,dest);
      if (target.stance <= 0 && target.downMs <= 0 && (target.proneMs ?? 0) <= 0) {
        target.downMs = 2800;
        target.staggerKind = duel && target.recentHitPart === 'legs' ? 'knee' : 'face';
        if (duel) {
          if (committed) this.stats.interrupts++;
          target.recoveryMs = target.winceMs = 0;
        }
        if (this.isUnified) {
          transitionEnemyState(target, 'stagger', 'melee_stance_break', this.timeline, this.elapsedMs, 2800);
        } else {
          target.aiState = 'stagger';
          target.chargeMs = 0;
          target.defended = null;
        }
        if (!this.corridor) target.distance = Math.max(target.distance, 2.25);
        target.stance = target.spec.maxStance;
      } else if (!committed && (target.winceGuardMs ?? 0) <= 0 && !inLunge && (target.proneMs ?? 0) <= 0 && (target.getupMs ?? 0) <= 0 && target.downMs <= 0) {
        target.winceMs = 360;
        target.winceGuardMs = 950;
        if (!interrupted) {
          if (this.isUnified) {
            transitionEnemyState(target, 'wince', 'melee_wince', this.timeline, this.elapsedMs, 360);
          } else target.aiState = 'wince';
        }
      }
    }
    return interrupted || (committed && target.downMs > 0);
  }

  private primaryStrike(target: ArenaEnemy, mode: 'light' | 'thrust', action: Strike,
      distance: number, point?: MeleeAim['hit'], power?: number): ArenaEvent {
    const weak = (!!this.realtime?.unarmed && this.unarmed) || action === this.fistAction;
    // Outside the spacing drill a punch still deals chip damage only.
    if (weak && !this.meleeDuel) {
      const u = this.realtime?.unarmed;
      if (u && this.unarmed && mode === 'thrust') {
        // Right-click heavy: cumulative poise/stance damage uses the shared stance-break
        // window instead of a second break mechanic, and never hard-interrupts on one hit.
        const dealt = Math.min(this.healthDamage(u.heavyDamage ?? 7, target), target.hp);
        target.hp -= dealt;
        target.hitFlash = 1;
        target.recentHitMs = 240;
        target.recentHitPart = 'body';
        target.hitPower = 1;
        this.stats.damageDealt += dealt;
        const stanceBefore = target.stance;
        this.reactToStrike(target, mode, { ...action, stance: u.heavyStance ?? 28 }, 1);
        const broken = stanceBefore > 0 && target.downMs > 0;
        const label = broken ? `破防重拳 −${dealt}!` : `重拳削韧 −${dealt}`;
        this.pushLog(`${label} (${target.uid})`);
        return { kind: 'hit', meleeStopMs: action.hitstopMs, enemyUid: target.uid, dmg: dealt, label, color: '#ffca76', isQuickKnife: true };
      }
      const dealt = Math.min(this.healthDamage(action.damage,target), target.hp);
      target.hp -= dealt;
      target.hitFlash = 1;
      target.recentHitMs = 170;
      target.recentHitPart = 'body';
      target.hitPower = .5;
      this.stats.damageDealt += dealt;
      // Left jab cannot break poise; it only harasses, sometimes making a winding-up
      // enemy abandon its swing or grab and raise a guard instead.
      let feinted = false;
      if (u && this.unarmed && target.hp > 0 && target.chargeMs > 0 && this.rng() < (u.feintChance ?? 0.6)) {
        cancelEnemyWindup(target, this.timeline, this.elapsedMs, 'unarmed_jab_feint');
        target.duelGuard = { elapsedMs: 0, veteran: false };
        feinted = true;
        this.pushLog(`轻拳牵制 · ${target.uid} 转架防`);
      }
      const label = feinted ? `牵制 −${dealt}` : `${this.unarmed ? '拳击' : '柄击'} −${dealt}`;
      this.pushLog(`${label} (${target.uid})`);
      return { kind: 'hit', meleeStopMs:action.hitstopMs, enemyUid: target.uid, dmg: dealt, label, color: '#e2e8f0', isQuickKnife: true };
    }
    const duel = this.meleeDuel
      ? duelContact(target, weak ? 'fist' : this.meleeSpec.kind, mode === 'thrust', distance, point?.part, power)
      : undefined;
    const guarded = deflected(duel);
    if (duel) {
      action = duelStrike(action, duel, point?.part);
      if (!guarded) target.recentMeleeTool = duel.tool;
      if (duel.defense === 'break' || duel.defense === 'low') {
        target.duelGuard = undefined;
        target.winceGuardMs = 0;
      }
      // Once hit, the actor recovers from the blow, not a previous downswing.
      if (!target.chargeMs) {
        target.contactSwing = undefined;
        target.contactMs = 0;
      }
      if (duel.counter) {
        target.whiffOpen = false;
        this.stats.counterHits++;
      }
      if (point?.part === 'legs') {
        target.slowMs = Math.max(target.slowMs, 2200);
        this.stats.legHits++;
      }
      if (!guarded && point?.part === 'head') this.stats.headshots++;
    }
    const inOpening = duel ? duel.counter : (target.recoveryMs ?? 0) > 0 || (target.winceMs ?? 0) > 0;
    const finisher = target.downMs > 0 || (target.proneMs ?? 0) > 0 || target.stunMs > 0;
    const tip = !weak && this.meleeSpec.kind === 'knife' && distance >= action.reach * .9 && distance <= action.reach;
    let rawDmg = Math.round(action.damage * (tip ? 1.1 : 1));
    if (!duel && mode === 'thrust' && inOpening) rawDmg = Math.round(rawDmg * 1.35);
    if (finisher && !weak && duel?.zone !== 'haft') rawDmg = Math.max(rawDmg, mode === 'thrust' ? 58 : 42);
    const counter=this.fieldEquipment&&this.activeWeapon.id==='combat_knife'&&(target.counterWindowMs??0)>0;
    if(counter){target.counterWindowMs=0;this.stats.counterHits++;rawDmg=Math.max(rawDmg,65);this.pushLog('精防反刺')}
    rawDmg = this.healthDamage(rawDmg,target);
    const dealt = Math.min(target.hp, rawDmg);
    target.hp = Math.max(0, target.hp - rawDmg);
    if (!guarded) {
      target.hitFlash = 1;
      target.recentHitMs = 240;
      target.recentHitPart = point?.part ?? (finisher ? 'head' : 'body');
      if (target.revival && point?.part === 'head') markFace(target.revival);
    }
    if (point && !guarded) {
      target.decals.push({ lx: point.lx, ly: point.ly, kind: 'blood' });
      if (target.decals.length > 32) target.decals.shift();
    }
    const interrupted = this.reactToStrike(target, mode, action, 1, duel);
    if (duel) {
      if (!target.hp || target.downMs) target.duelGuard = undefined;
      // A genuine interrupt earns the original recovery and follow-up. Do
      // not add a full guard wait that re-syncs every swing with stamina regen.
      else if (!interrupted && !duel.defense && !duel.counter && !finisher && !target.chargeMs && !target.grabMissMs &&
          !target.getupMs && !target.duelGuard) {
        const veteran = this.realtime?.duel === 'veteran' && this.elapsedMs >= (target.nextEnemyParryMs ?? 0);
        target.duelGuard = { elapsedMs: 0, veteran };
      }
    }
    this.stats.damageDealt += dealt;
    const duelHit = duel && {
      zone: duel.zone, counter: duel.counter, defense: duel.defense,
      title: duelHitTitle(duel, interrupted, !finisher && target.downMs > 0, point?.part),
    };
    const label = duelHit ? duelHit.title + (dealt ? ' −' + dealt : '')
      : this.meleeSpec.kind !== 'knife'
      ? this.meleeName + (mode === 'thrust' ? '重击' : '轻击') + ' −' + dealt
      : interrupted
      ? `打断 −${dealt}!`
      : mode === 'thrust'
        ? inOpening
          ? `精准刺击 −${dealt}!`
          : `刺击 −${dealt}`
        : finisher
          ? `补刀 −${dealt}!`
          : `直刺 −${dealt}`;
    this.pushLog(`${label} (${target.uid})`);
    return {
        kind: 'hit',
        meleeStopMs: interrupted && !duel ? this.meleeSpec.heavy.hitstopMs : action.hitstopMs,
        ...(duelHit && { stoppedAttack: interrupted, duelHit }),
        enemyUid: target.uid,
        ...(point && { part: point.part, wx: point.wx, wy: point.wy }),
        dmg: dealt,
        label,
        color: guarded ? '#9fdaec' : mode === 'thrust' ? '#fde047' : '#e2e8f0',
        ...(guarded && { isArmor: true }),
        big: interrupted || finisher || (mode === 'thrust' && inOpening) || !!duel?.counter,
        isCrit: !guarded && (interrupted || (mode === 'thrust' && inOpening) || !!duel?.counter || duel?.zone === 'edge'),
        isQuickKnife: true,
        sfx: guarded ? 'block' : mode === 'thrust' ? 'stab' : 'slash',
      };
  }

  private clearGrab(): void {
    this.grabbedByUid = null;
    this.grabTickMs = 0;
    this.struggleCount = 0;
    this.struggleProgress = 0;
  }

  private pushGrabber(foe: ArenaEnemy): void {
    this.clearGrab();
    this.playerInvulnMs = Math.max(this.playerInvulnMs, 350);
    const dest = Math.max(2.8, foe.distance + 1.1);
    if (this.corridor) this.corridor.push(foe, dest);
    else foe.distance = dest;
    foe.recoveryMs = 600;
    foe.aiState = 'recovery';
  }

  struggle(): ArenaEvent | null {
    if (this.paused || this.outcome || !this.canStruggle) return null;
    const foe = this.livingEnemies.find(e => e.uid === this.grabbedByUid);
    if (!foe) return null;
    this.struggleCount++;
    if (this.corridor) {
      this.struggleProgress = Math.min(CORRIDOR_GRAB.goal, this.struggleProgress + CORRIDOR_GRAB.gain);
      if (this.struggleProgress < CORRIDOR_GRAB.goal - 1e-6) return null;
    } else if (this.struggleCount < GRAB.presses) return null;
    if (this.interaction) {
      this.interaction = { kind: 'escape', foe, ms: 0, duration: 340, start: foe.visualDistance };
      if (this.isUnified) this.playerAction.enterInteraction('escape', 340, this.elapsedMs);
    } else if (this.isUnified) {
      this.playerAction.exitInteraction(this.elapsedMs);
    }
    this.pushGrabber(foe);
    return { kind: 'safe', enemyUid: foe.uid, label: '挣脱', color: '#b5e7eb', strikeHeight: 'mid' };
  }

  enemyPerfectWindowMs(e: ArenaEnemy): number {
    return this.tactical
      ? this.perfectWindowMs
      : e.spec.ranged
        ? this.perfectProjectileMs
        : this.perfectMeleeMs;
  }

  isEnemyInYellowWindow(e: ArenaEnemy): boolean {
    if (this.paired && this.guardRecoveryMs > 0) return false;
    if (this.guardBrokenMs || this.guardNeedsRelease) return false;
    if (e.smashBay !== undefined || (this.corridor && e.tacticalAttack?.isGrab)) return false;
    if (e.hp <= 0 || e.downMs > 0 || (e.proneMs ?? 0) > 0 || e.chargeMs <= 0 || e.defended) return false;
    if (this.tactical && (e.spec.ranged || !this.canAffordParry)) return false;
    const windup = attackWindupMs(e);
    const perfectMs = this.enemyPerfectWindowMs(e);
    return windup - e.chargeMs <= perfectMs;
  }

  meleeGlint(e: ArenaEnemy): number {
    if (e.spec.ranged || !this.isEnemyInYellowWindow(e)) return 0;
    const elapsed = this.enemyPerfectWindowMs(e) - (attackWindupMs(e) - e.chargeMs);
    return elapsed >= 0 && elapsed < 120 ? Math.sin(Math.PI * elapsed / 120) : 0;
  }

  isAxeInYellowWindow(axe: ArenaIncomingAxe): boolean {
    if (this.paired && this.guardRecoveryMs > 0) return false;
    if (this.guardBrokenMs || this.guardNeedsRelease) return false;
    const f = axe.flight;
    const reach = this.corridor && f ? (f.z - this.corridor.z) / (f.z - f.tz) : 1;
    return !axe.defended && (this.tactical
      ? this.canAffordParry && (reach - axe.progress) * axe.durationMs <= 360
      : axe.progress >= 0.6);
  }

  get canAffordParry(): boolean {
    return (!this.tactical || this.stamina >= MELEE.parry) &&
      (this.unarmed || this.knife >= this.getGuardKnifeCost(true));
  }

  private hasAnyBloodPact(): boolean {
    return (
      this.hasCore('combat_knife', 'blood_pact_grip') ||
      this.hasCore('hand_axe', 'blood_pact_grip') ||
      this.hasCore('steel_pipe', 'blood_pact_grip')
    );
  }

  private getGuardKnifeCost(perfect = false): number {
    if (this.holstered) return 0;
    if(this.fieldEquipment)return perfect?0:this.blade?.upgrade==='tactical'||(this.bladePart==='grip'&&!this.firstGuardSpent)?1:2;
    const blade = this.blade;
    const isSimpleKnife = blade?.id === 'simple_knife';
    const durable = this.meleeSpec.kind === 'knife' && this.hasCore(blade?.id ?? 'combat_knife', 'durable_grip');
    const bloodPact = this.hasAnyBloodPact();
    const cost = isSimpleKnife
      ? (perfect ? 1 : 4)
      : this.tactical && !perfect ? this.meleeSpec.guardCost : this.meleeSpec.parryCost;
    const mult = blade ? this.gear.get(blade.id)?.guard ?? 1 : 1;
    return Math.max(1, Math.round(cost * (durable ? .5 : 1) * mult) + (bloodPact ? 2 : 0));
  }

  /** Shoot a flying axe out of midair (RE4R skill moment + disrupt_core refund). */
  interceptAxe(axeId: string, wx?: number, wy?: number, countHit = true): ArenaEvent | null {
    const idx = this.incomingAxes.findIndex((a) => a.id === axeId);
    if (idx < 0) return null;
    const axe = this.incomingAxes[idx];
    this.incomingAxes.splice(idx, 1);
    this.stats.axesShotDown++;
    this.stats.interrupts++;
    if (countHit) this.stats.shotsHit++;

    const w = this.activeWeapon;
    const hasDisrupt = this.hasCore(w.id, 'disrupt_core');
    const bonusAmmo = this.mutator?.axeBonusAmmo ?? 0;
    const bonusMana = this.mutator?.axeBonusMana ?? 0;
    let refund: ArenaEvent['resourceRefund'];
    if (hasDisrupt) {
      this.recordModTrigger('截击机芯');
      if (w.resType === 'ammo') {
        const key = this.getPoolKey(w);
        if (key && this.ammoPools[key]) {
          const amt = 2 + bonusAmmo;
          this.ammoPools[key].mag = Math.min(this.ammoPools[key].magMax, this.ammoPools[key].mag + amt);
          if (this.ammoMode === 'grid' && w.caseAmmoId) this.refundGridAmmo(w.caseAmmoId, amt);
          refund = { kind: 'ammo', amount: amt };
        }
      } else if (w.resType === 'mana') {
        refund = { kind: 'mana', amount: 24 + bonusMana };
      } else if (w.resType === 'heat') {
        refund = { kind: 'heat', amount: 25 };
      }
      const thrower = this.enemies.find((e) => e.uid === axe.enemyUid && e.hp > 0);
      if (thrower) {
        thrower.restMs = Math.max(thrower.restMs, 2600);
        thrower.stance = Math.max(0, thrower.stance - 15);
      }
    } else if (bonusAmmo > 0 && w.resType === 'ammo') {
      const key = this.getPoolKey(w);
      if (key && this.ammoPools[key]) {
        this.ammoPools[key].mag = Math.min(this.ammoPools[key].magMax, this.ammoPools[key].mag + bonusAmmo);
        if (this.ammoMode === 'grid' && w.caseAmmoId) this.refundGridAmmo(w.caseAmmoId, bonusAmmo);
        refund = { kind: 'ammo', amount: bonusAmmo };
      }
    } else if (bonusMana > 0 && w.resType === 'mana') {
      refund = { kind: 'mana', amount: bonusMana };
    }

    let secondaryRefund: ArenaEvent['secondaryRefund'];
    if (this.hasAnyFluxConduit()) {
      this.recordModTrigger('聚能转接环');
      secondaryRefund = { mana: 22, heat: 28 };
    }

    this.pushLog(`凌空击落飞斧 (${axe.enemyUid})${hasDisrupt ? ' · 截击返弹' : ''}`);
    return {
      kind: 'axe_intercept',
      enemyUid: axe.enemyUid,
      wx,
      wy,
      label: hasDisrupt ? '截击断斧! +资源' : secondaryRefund ? '断斧聚能! +魔/散热' : '击落飞斧!',
      color: '#fbbf24',
      big: true,
      isCrit: true,
      resourceRefund: refund,
      secondaryRefund,
    };
  }

  triggerGuard(): ArenaEvent | null {
    if (this.paused || this.outcome || this.defenseLocked) return null;
    if (this.grabbedByUid || this.interaction) return null;
    this.cancelMeleeCharge();
    if (this.guardBrokenMs > 0 || this.guardNeedsRelease) {
      this.guardNeedsRelease = true;
      return null;
    }
    if (this.tactical) {
      if (this.stamina < MELEE.parry) {
        this.warnMelee('体力不足 · 无法防御');
        return null;
      }
      if (!this.corridor && this.knife <= 0) {
        return { kind: 'block', label: '短刀已损毁', color: '#f87171', sfx: 'dry_fire' };
      }
      this.tactical.guardHeld = true;
    }
    if (this.guardRecoveryMs > 0) return null;
    this.guardRemainingMs = this.guardDurationMs;
    this.meleeNotice = undefined;
    let markedPerfect = false;
    for (const e of this.livingEnemies) {
      if (e.chargeMs > 0 && !e.defended) {
        const perfect = this.isEnemyInYellowWindow(e);
        if (perfect || !this.tactical) e.defended = perfect ? 'perfect' : 'normal';
        if (perfect) markedPerfect = true;
      }
    }
    for (const axe of this.incomingAxes) {
      if (!axe.defended) {
        const perfect = this.isAxeInYellowWindow(axe);
        if (perfect || !this.tactical) axe.defended = perfect ? 'perfect' : 'normal';
        if (perfect) markedPerfect = true;
      }
    }
    this.guardRecoveryMs = this.guardCooldownMs;
    return {
      kind: 'block',
      label: this.tactical && this.stamina < MELEE.block && !markedPerfect ? '体力低 · 仅可精防' :
        this.unarmed ? (markedPerfect ? '徒手精防' : '徒手格挡') : markedPerfect ? '完美招架' : this.meleeName+'格挡',
      color: markedPerfect ? '#7dd3fc' : '#cbd5e1',
    };
  }

  getExecutionTarget(): ArenaEnemy | null {
    if (this.paused || this.outcome) return null;
    if (!this.tactical) {
      if (this.knife < this.executeCost) return null;
      return this.livingEnemies.find((e) => e.downMs > 0) ?? null;
    }
    return (
      this.livingEnemies
        .filter(
          (e) =>
            e.downMs > 0 && !e.grabMissMs &&
            (!this.corridor || (!this.interaction && this.corridor.frontTarget(e,this.livingEnemies))) &&
            e.distance <= 4.4 &&
            Math.abs((e.lanePosition ?? 0) - this.tactical!.position) <= 1.35,
        )
        .sort((a, b) => (this.corridor ? (b.parriedMs ?? 0) - (a.parriedMs ?? 0) : 0)
          || a.distance - b.distance)[0] ?? null
    );
  }

  getProneFinishTarget(): ArenaEnemy | null {
    if (this.paused || this.outcome || !this.tactical) return null;
    return (
      this.livingEnemies
        .filter(
          (e) =>
            (e.proneMs ?? 0) > 0 &&
            (!this.corridor || (!this.interaction && this.corridor.frontTarget(e,this.livingEnemies))) &&
            e.distance <= 5.2 &&
            Math.abs((e.lanePosition ?? 0) - this.tactical!.position) <= 1.4,
        )
        .sort((a, b) => a.distance - b.distance)[0] ?? null
    );
  }

  triggerExecute(): ArenaEvent | null {
    if (this.grabbedByUid) return this.struggle();
    const foe = this.getExecutionTarget();
    const prone = foe ? null : this.getProneFinishTarget();
    const target = foe ?? prone;
    if (this.paired && this.corridor && !target && !this.interaction && !this.paused && !this.outcome) {
      const opening = this.livingEnemies.find(e => (e.downMs > 0 && !e.grabMissMs) || e.proneMs);
      if (opening) this.warnMelee(!this.corridor.withinFinishReach(opening) ? '距离太远 · 再靠近些'
        : !this.corridor.reachable(opening) ? '前方有掩体' : '正面路线不通');
      return null;
    }
    const finish = prone ? this.proneFinish : undefined;
    if (finish && !this.canFinish) {
      return { kind: 'block', label: this.finishWarning, color: '#f87171', sfx: 'dry_fire' };
    }
    if (this.corridor && target) {
      if (this.paired) {
        if (this.defenseLocked || this.parryCommitted) return null;
        if (foe && this.stamina < this.kickCost) {
          this.warnMelee(`体力不足 · 追踢需 ${this.kickCost}`);
          return null;
        }
        if (this.playerAction.isReloading) this.interruptReload('interaction');
        this.meleeNotice = undefined;
        this.releaseGuard();
        this.rpgFocus.deactivate();
        if (foe) this.stamina -= this.kickCost;
      }
      // Keep the starting tool through recovery even if the hit consumes its last durability.
      const kind = foe ? 'kick' : 'finish';
      const duration = foe ? 550 : 850;
      this.interaction = {kind, foe: target, start: target.distance,
        ms: 0, duration, finish, ...(this.paired && { entryStagger: target.staggerKind })};
      if (this.isUnified) this.playerAction.enterInteraction(kind, duration, this.elapsedMs);
      return null;
    }
    return this.applyExecution(foe, prone, finish);
  }

  private applyExecution(foe: ArenaEnemy | null, prone: ArenaEnemy | null, finish?: ProneFinish): ArenaEvent | null {
    if (!foe && this.tactical) {
      if (!prone || !finish) return null;
      if (finish.cost) this.knife = Math.max(0, this.knife - finish.cost);
      prone.proneMs = 0;
      prone.getupMs = 0;
      prone.aiState = 'approach';
      const bloodPact = finish.kind !== 'stomp' && this.hasAnyBloodPact();
      let rawDmg: number;
      if (this.rpgCombatMode) {
        // FPS-RPG heavy finisher: inflicts large chunk damage without instant-killing.
        const baseHeavy = Math.max(
          RPG_COMBAT_PACING.finisherMinDamage,
          Math.round(prone.spec.maxHp * RPG_COMBAT_PACING.finisherHpRatio),
        );
        const boosted = Math.round(
          baseHeavy * (prone.frozenTimer > 0 ? 1.25 : 1) * (bloodPact ? 1.2 : 1),
        );
        const cap = Math.max(1, Math.round(prone.spec.maxHp * RPG_COMBAT_PACING.finisherMaxHpRatio));
        rawDmg = Math.min(cap, this.healthDamage(boosted, prone));
      } else {
        const stompOverride = finish.kind === 'stomp' ? this.realtime?.unarmed?.stompDamage : undefined;
        const baseExecDmg = stompOverride ?? Math.round((prone.frozenTimer > 0 ? 240 : 120) * (bloodPact ? 1.25 : 1));
        rawDmg = this.healthDamage(baseExecDmg, prone);
      }
      if (bloodPact) {
        this.hp = Math.min(this.maxHp, this.hp + 8);
        this.recordModTrigger('血契握把');
      }
      if (prone.frozenTimer > 0) {
        prone.frozenTimer = 0;
        prone.chill = 0;
        this.stats.shatters++;
        this.stats.elementalCombos++;
      }
      const nextHp = this.rpgCombatMode ? Math.max(1, prone.hp - rawDmg) : Math.max(0, prone.hp - rawDmg);
      const dealt = Math.max(0, prone.hp - nextHp);
      prone.hp = nextHp;
      if (this.rpgCombatMode && prone.hp > 0) {
        prone.recoveryMs = Math.max(prone.recoveryMs ?? 0, RPG_COMBAT_PACING.finisherSurviveRecoveryMs);
        prone.restMs = Math.max(prone.restMs, RPG_COMBAT_PACING.finisherSurviveRecoveryMs + 350);
        prone.aiState = 'recovery';
        if (this.corridor) {
          const prevZ = this.corridor.z + prone.distance;
          prone.distance = Math.min(8.5, prone.distance + 0.75);
          this.corridor.resolveEnemy(prone, prevZ);
          prone.visualDistance = prone.distance;
        }
      }
      prone.hitFlash = 1;
      prone.recentHitMs = 280;
      prone.recentMeleeTool = undefined;
      prone.recentHitPart = 'head';
      this.stats.executions++;
      this.stats.damageDealt += dealt;
      this.checkVictory();
      const finishLabel = this.rpgCombatMode ? `${finish.label}重创` : finish.label;
      this.pushLog(`${finishLabel} ${prone.uid} −${dealt}`);
      return {
        kind: 'execute',
        enemyUid: prone.uid,
        dmg: dealt,
        label: this.rpgCombatMode ? `${finishLabel} −${dealt} (存活)` : `${finish.label} −${dealt}!`,
        color: '#fde047',
        big: true,
        isCrit: true,
        isProneFinish: true,
        ...(this.realtime && { survivedFinish: prone.hp > 0 }),
        sfx: finish.kind === 'stomp' ? 'kick' : finish.kind === 'knife' ? 'stab' : 'hit',
      };
    }
    if (!foe) return null;
    if (!this.tactical) {
      this.knife = Math.max(0, this.knife - this.executeCost);
    } else {
      this.playerInvulnMs = Math.max(this.playerInvulnMs, 420);
    }
    foe.downMs = 0;
    foe.staggerKind = undefined;
    foe.stance = foe.spec.maxStance;
    foe.chargeMs = 0;
    foe.tacticalAttack = undefined;
    foe.restMs = this.tactical ? 1100 : 900;
    if (this.tactical) {
      foe.proneMs = this.rpgCombatMode ? 3800 : 3200;
      foe.aiState = 'prone';
    }

    const kickOverride = this.unarmed ? this.realtime?.unarmed?.kickDamage : undefined;
    let rawDmg = kickOverride ?? (this.tactical ? 70 : this.executeDamage);
    let shattered = false;
    if (foe.frozenTimer > 0) {
      rawDmg = Math.round(rawDmg * 2.2);
      foe.frozenTimer = 0;
      foe.chill = 0;
      shattered = true;
      this.stats.shatters++;
      this.stats.elementalCombos++;
    }

    rawDmg = this.healthDamage(rawDmg,foe);
    const path = this.corridor?.kickPath(foe, this.livingEnemies);
    const collided = path && (path.box || path.contacts.some(c => c.collision));
    if (collided && kickOverride === undefined) rawDmg += this.healthDamage(30, foe);
    const dealt = Math.min(foe.hp, rawDmg);
    foe.hp = Math.max(0, foe.hp - rawDmg);
    foe.hitFlash = 1;
    foe.recentHitMs = 280;
    foe.recentMeleeTool = undefined;
    foe.recentHitPart = 'body';
    this.stats.executions++;
    this.stats.damageDealt += dealt;
    const hitDist = foe.distance;
    if (this.corridor && path) {
      this.corridor.openFiringLane('kick');
      foe.distance = path.stop;
      for (const { other, at, collision } of path.contacts) {
        const splash = Math.round((18 - 2 * Math.min(3, other.distance)) * (other.damageTakenMult ?? 1));
        const dmg = Math.min(other.hp, collision ? Math.max(splash, this.healthDamage(30, other)) : splash);
        other.hp -= dmg;
        this.stats.damageDealt += dmg;
        other.chargeMs = 0;
        other.tacticalAttack = undefined;
        other.defended = null;
        other.smashBay = undefined;
        other.downMs = 0;
        other.staggerKind = undefined;
        other.recoveryMs = 0;
        other.stunMs = Math.max(other.stunMs, 1200);
        other.hitFlash = 1;
        other.recentHitMs = 260;
        other.recentHitPart = 'body';
        if (this.interaction) (this.interaction.swept ??= []).push({ foe: other, start: other.visualDistance, at });
        this.corridor.push(other, other.distance + 1.8);
      }
      if (path.box) this.corridor.damageBox(path.box.bay, 100);
    } else for (const other of this.livingEnemies) {
      if (other.uid === foe.uid) {
        other.distance = Math.min(12.2, Math.max(3.8, other.distance + (this.tactical ? 1.85 : 1.8)));
      } else if (this.tactical && Math.abs(other.distance - hitDist) <= 3.2) {
        const splash = Math.min(other.hp, 38);
        other.hp = Math.max(0, other.hp - 38);
        other.distance = Math.min(12.2, other.distance + 1.6);
        other.chargeMs = 0;
        other.tacticalAttack = undefined;
        other.defended = null;
        other.stunMs = Math.max(other.stunMs, 1200);
        other.hitFlash = 0.9;
        other.recentHitMs = 260;
        this.stats.damageDealt += splash;
      } else {
        other.distance = Math.min(12, other.distance + 0.9);
      }
    }
    this.checkVictory();
    const labelPrefix = path?.box ? '踹飞撞箱' : collided ? '踹飞撞击' : this.tactical ? '踹飞' : '体术处决';
    this.pushLog(`${shattered ? `碎冰${labelPrefix}` : labelPrefix} ${foe.uid} −${dealt}`);
    return {
      kind: shattered ? 'shatter' : 'execute',
      enemyUid: foe.uid,
      dmg: dealt,
      label: shattered ? `碎冰${labelPrefix} −${dealt}!` : `${labelPrefix} −${dealt}!`,
      color: shattered ? '#38bdf8' : '#facc15',
      big: true,
      isCrit: true,
      aoeKnockback: Boolean(this.tactical && !this.corridor),
      sfx: 'kick',
    };
  }

  private consumeResourceForWeapon(weapon: FpsWeaponSpec): boolean {
    if (weapon.resType === 'ammo') {
      const key = this.getPoolKey(weapon);
      if (!key) return false;
      if (this.ammoMode === "grid") this.syncGridAmmoPools();
      const pool = this.ammoPools[key];
      if (!pool || pool.mag <= 0) return false;
      const item = weapon.instanceUid
        ? this.board.placed.find((i) => i.uid === weapon.instanceUid)
        : weapon.id === 'bow' || weapon.id === 'crossbow'
          ? this.board.placed.find((i) => i.id === weapon.id)
          : undefined;
      if (item?.durability !== undefined) {
        if (item.durability <= 0) return false;
        item.durability--;
      }
      pool.mag--;
      if (this.ammoMode === 'grid' && weapon.caseAmmoId) {
        this.consumeGridAmmo(weapon.caseAmmoId, 1);
        if (weapon.id === 'crossbow' && weapon.caseAmmoId === 'piercer' && !this.countGridAmmo('piercer')) {
          // Keep the empty magazine. Only R can move a normal bolt into it.
          this.syncFromBoard();
        }
      }
      return true;
    }
    if (weapon.resType === 'durability') {
      if (this.knife < 2 || this.stamina < this.attackCost.light) return false;
      this.knife = Math.max(0, this.knife - 2);
      this.stamina -= this.attackCost.light;
      return true;
    }
    if (weapon.resType === 'consumable') {
      if (this.flashCount <= 0) return false;
      if (this.ammoMode === 'grid') {
        const fl = this.board.placed.find((i) => i.id === 'flare');
        if (!fl) return false;
        this.board.placed = this.board.placed.filter((i) => i.uid !== fl.uid);
        this.board.rebuildOccupancy();
        this.flashCount = this.board.placed.filter((i) => i.id === 'flare').length;
      } else {
        this.flashCount--;
      }
      this.rebuildSlots();
      return true;
    }
    return true;
  }

  fireWeapon(
    weapon: FpsWeaponSpec,
    pelletHits: readonly PelletHitInput[],
    opts?: {
      consumeResource?: boolean;
      damageMult?: number;
      apOverride?: boolean;
      chillAdd?: number;
      burn?: boolean;
      shatter?: boolean;
      focused?: boolean;
      hitObject?: boolean;
    },
  ): ArenaEvent[] {
    if (this.paused || this.outcome) return [];

    const consume = opts?.consumeResource ?? true;
    if (this.interaction || (consume && this.grabbedByUid)) return [];
    if (consume) {
      if (!this.consumeResourceForWeapon(weapon)) return [];
      if(!this.firstAction)this.firstAction=weapon.short;
      this.stats.shotsFired++;
    }

    if (!pelletHits.length && opts?.hitObject) {
      if (consume) this.stats.shotsHit++;
      return [];
    }
    if (pelletHits.length === 0) {
      if (consume) this.stats.misses++;
      this.pushLog(`${weapon.short} 脱靶`);
      return [{ kind: 'miss', label: '脱靶', color: '#94a3b8' }];
    }

    if (consume) this.stats.shotsHit++;

    const totalPellets = Math.max(1, weapon.pellets);
    const basePerPellet = (weapon.damage * (opts?.damageMult ?? 1)) / totalPellets;
    const isAp = opts?.apOverride ?? weapon.ap;
    const hasLaser = this.hasCore(weapon.id, 'laser_sight');
    const hasPrecision = this.hasCore(weapon.id, 'precision_core');
    const hasDisrupt = this.hasCore(weapon.id, 'disrupt_core');
    const hasStagger = this.hasCore(weapon.id, 'stagger_muzzle');
    const hasSuper = this.hasCore(weapon.id, 'superconductor_coil');
    const hasChoke = this.hasCore(weapon.id, 'shotgun_choke');
    const hasFrostMag = this.hasCore(weapon.id, 'frost_mag');
    const hasCryoLens = this.hasCore(weapon.id, 'cryo_lens');
    const hasChainCap = this.hasCore(weapon.id, 'chain_capacitor');
    const hasVoidLens = this.hasCore(weapon.id, 'void_lens');
    const hasBloodPact = this.hasCore(weapon.id, 'blood_pact_grip');
    const hasThermalVent = this.hasCore(weapon.id, 'thermal_vent');
    const hasFlux = this.hasAnyFluxConduit();
    const canShatterWeapon =
      Boolean(opts?.shatter) ||
      weapon.optic === 'ghost_ring' ||
      weapon.optic === 'scope' ||
      weapon.optic === 'rail' ||
      weapon.paradigm === 'melee';
    const canOverloadWeapon =
      weapon.element === 'shock' || weapon.element === 'plasma' || hasSuper;

    const perEnemy = new Map<
      string,
      {
        enemy: ArenaEnemy;
        totalDmg: number;
        totalStance: number;
        pelletsLanded: number;
        parts: Set<Part>;
        eye?: PelletHitInput['eye'];
        isCrit: boolean;
        isArmor: boolean;
        shielded: boolean;
        interrupted: boolean;
        shattered: boolean;
        overloaded: boolean;
        countered: boolean;
        lastWx?: number;
        lastWy?: number;
      }
    >();

    const corridorShotgun = this.tactical && weapon.id === 'm870_shotgun';
    // The original nine-unit hard cutoff would discard the entire far falloff band.
    const maxRange = corridorShotgun ? 12.5 : weapon.range;
    for (const hit of pelletHits) {
      const foe = this.enemies.find((e) => e.uid === hit.enemyUid && e.hp > 0);
      if (!foe) continue;
      if (foe.distance > maxRange + 0.25) continue;

      let agg = perEnemy.get(foe.uid);
      if (!agg) {
        agg = {
          enemy: foe,
          totalDmg: 0,
          totalStance: 0,
          pelletsLanded: 0,
          parts: new Set<Part>(),
          isCrit: false,
          isArmor: false,
          shielded: false,
          interrupted: false,
          shattered: false,
          overloaded: false,
          countered: false,
          lastWx: hit.wx,
          lastWy: hit.wy,
        };
        perEnemy.set(foe.uid, agg);
      }
      agg.pelletsLanded++;
      if (hit.wx !== undefined) agg.lastWx = hit.wx;
      if (hit.wy !== undefined) agg.lastWy = hit.wy;

      const part = hit.part;
      agg.parts.add(part);
      if (foe.revival && part === 'head' && (weapon.paradigm === 'hitscan' || weapon.id === 'crossbow')) {
        agg.eye ??= hit.eye;
      }

      const dmgPerPellet = corridorShotgun
        ? basePerPellet * shotgunFalloff(foe.distance) : basePerPellet;
      // Armor / unrevealed shell ricochet check
      if ((part === 'shell' || (foe.spec.elite && part === 'body')) && !isAp && !opts?.shatter) {
        agg.totalDmg += Math.max(1, dmgPerPellet * 0.2);
        agg.totalStance += 2;
        agg.isArmor = true;
        if (hit.lx !== undefined && hit.ly !== undefined) {
          foe.decals.push({ lx: hit.lx, ly: hit.ly, kind: 'hole' });
          if (foe.decals.length > 32) foe.decals.shift();
        }
        continue;
      }

      if (hit.lx !== undefined && hit.ly !== undefined) {
        const decalKind =
          weapon.element === 'plasma' || weapon.element === 'fire' || opts?.burn
            ? 'scorch'
            : 'blood';
        foe.decals.push({ lx: hit.lx, ly: hit.ly, kind: decalKind });
        if (foe.decals.length > 32) foe.decals.shift();
      }

      let pelletDmg = dmgPerPellet;
      let stanceLoss = 10 / totalPellets;

      if (part === 'head') {
        const near = foe.distance <= 6.0;
        if (this.tactical) {
          const isFocused = Boolean(opts?.focused);
          const critRoll = this.rng() < (isFocused ? 0.3 : 0.08);
          pelletDmg *= (near ? 1.85 : 1.15) * (this.mutator?.headshotMult ?? 1) * (critRoll ? 1.55 : 1);
          if (near && hasPrecision) {
            pelletDmg *= 1.35;
            this.recordModTrigger('精准机芯');
          }
          if (hasVoidLens) {
            pelletDmg *= 1.25;
            this.recordModTrigger('裂隙透镜');
          }
          const baseStance = isFocused ? (critRoll ? 38 : 22) : critRoll ? 28 : 14;
          stanceLoss = (baseStance * (hasVoidLens ? 1.5 : 1) * ((foe.getupMs ?? 0) > 0 ? 0.25 : 1)) / totalPellets;
          if (critRoll) agg.isCrit = true;
        } else {
          pelletDmg *= (near ? 1.85 : 1.1) * (this.mutator?.headshotMult ?? 1);
          if (near && hasPrecision) {
            pelletDmg *= 1.35;
            this.recordModTrigger('精准机芯');
          }
          if (hasVoidLens) {
            pelletDmg *= 1.25;
            this.recordModTrigger('裂隙透镜');
          }
          stanceLoss = (14 * (hasVoidLens ? 1.5 : 1)) / totalPellets;
          agg.isCrit = true;
        }
      } else if (part === 'weak') {
        pelletDmg *= 2.4 * (hasPrecision ? 1.35 : 1) * (hasVoidLens ? 1.25 : 1);
        if (hasPrecision) this.recordModTrigger('精准机芯');
        if (hasVoidLens) this.recordModTrigger('裂隙透镜');
        stanceLoss = (22 * (hasVoidLens ? 1.5 : 1)) / totalPellets;
        agg.isCrit = true;
      } else if (part === 'legs') {
        pelletDmg *= 0.65;
        if (this.tactical) {
          const isFocused = Boolean(opts?.focused);
          const critRoll = this.rng() < (isFocused ? 0.3 : 0.08);
          const baseStance = isFocused ? (critRoll ? 42 : 28) : 20;
          stanceLoss = ((baseStance + (hasStagger && foe.distance <= 5.5 ? 14 : 0)) * ((foe.getupMs ?? 0) > 0 ? 0.25 : 1)) / totalPellets;
          if (critRoll) {
            pelletDmg *= 1.4;
            agg.isCrit = true;
          }
        } else {
          stanceLoss = (26 + (hasStagger && foe.distance <= 5.5 ? 14 : 0)) / totalPellets;
        }
        foe.slowMs = Math.max(foe.slowMs, 2200);
        foe.legStagger = 1;
      } else if (part === 'hand') {
        pelletDmg = Math.max(5 / totalPellets, pelletDmg * 0.4);
        if (foe.chargeMs > 0) {
          if (hasDisrupt) {
            pelletDmg += 20 / totalPellets;
            this.recordModTrigger('截击机芯');
          }
          agg.interrupted = true;
        }
      } else if (part === 'body') {
        if (this.tactical) {
          const baseStance = opts?.focused ? 12 : 8;
          stanceLoss = ((baseStance + (hasStagger && foe.distance <= 5.5 ? 28 : 0)) * ((foe.getupMs ?? 0) > 0 ? 0.25 : 1)) / totalPellets;
        } else if (hasStagger && foe.distance <= 5.5) {
          stanceLoss += 28 / totalPellets;
        }
      }
      if (weapon.paradigm === 'melee' && (part === 'body' || part === 'legs')) {
        stanceLoss += 10 / totalPellets;
      }

      agg.totalDmg += pelletDmg;
      agg.totalStance += stanceLoss;
    }

    const events: ArenaEvent[] = [];
    for (const agg of perEnemy.values()) {
      const foe = agg.enemy;
      if (agg.parts.has('legs')) this.stats.legHits++;
      if (agg.isArmor) this.stats.ricochets++;
      if (hasLaser && (agg.parts.has('head') || agg.parts.has('weak') || agg.parts.has('hand'))) {
        this.recordModTrigger('激光瞄具');
      }
      if (hasStagger && foe.distance <= 5.5 && (agg.parts.has('body') || agg.parts.has('legs'))) {
        this.recordModTrigger('破势枪口');
      }
      if (hasChoke && totalPellets >= 4 && agg.pelletsLanded >= 5) {
        this.recordModTrigger('霰弹收束器');
      }
      if (hasSuper && (weapon.resType === 'heat' || weapon.resType === 'mana')) {
        this.recordModTrigger('超导线圈');
      }
      if (hasThermalVent && (weapon.resType === 'heat' || weapon.resType === 'mana')) {
        this.recordModTrigger('散热阀门');
      }
      if (hasChainCap && (weapon.element === 'shock' || weapon.element === 'plasma')) {
        this.recordModTrigger('连锁电容');
      }
      if (hasBloodPact && weapon.paradigm === 'melee') {
        this.recordModTrigger('血契握把');
      }

      let totalDmg = agg.totalDmg;
      let totalStance = agg.totalStance * (this.gear.get(weapon.id)?.stagger ?? 1);

      if (this.tactical && (foe.counterWindowMs ?? 0) > 0 && !agg.isArmor) {
        totalDmg *= 1.35;
        totalStance *= 1.6;
        agg.isCrit = true;
        agg.countered = true;
        foe.counterWindowMs = 0;
        this.stats.counterHits++;
      }

      // Cross-system Combo 1: Frost Shatter (2.8x for ice lance, 2.2x for heavy/melee weapon shatter)
      if (!agg.isArmor && canShatterWeapon && foe.frozenTimer > 0) {
        const cryoBonus = this.mutator?.shatterBonusMult ?? 1;
        const lensAdd = hasCryoLens ? 0.3 : 0;
        totalDmg *= ((opts?.shatter ? 2.8 : 2.2) + lensAdd) * cryoBonus;
        if (hasCryoLens) this.recordModTrigger('寒冰棱镜');
        totalStance += 24;
        foe.frozenTimer = 0;
        foe.chill = 0;
        agg.shattered = true;
        agg.isCrit = true;
        this.stats.shatters++;
        this.stats.elementalCombos++;
      }

      // Cross-system Combo 2: Burn Overload (shock/plasma/superconductor detonates burning enemy)
      if (!agg.isArmor && canOverloadWeapon && foe.burnTimer > 0) {
        const splashMult = this.mutator?.overloadSplashMult ?? 1;
        const mainBase = hasChainCap ? 50 : 42;
        const splashBase = hasChainCap ? 38 : 28;
        totalDmg += mainBase * splashMult;
        totalStance += 25;
        foe.burnTimer = 0;
        agg.overloaded = true;
        agg.isCrit = true;
        this.stats.elementalCombos++;
        if (hasSuper) this.recordModTrigger('超导线圈');
        if (hasChainCap) this.recordModTrigger('连锁电容');
        for (const other of this.livingEnemies) {
          if (other.uid === foe.uid) continue;
          const splash = Math.round(splashBase * splashMult);
          if (other.shieldHp > 0 && this.blindMs <= 0 && other.downMs <= 0 && (other.proneMs ?? 0) <= 0) {
            other.shieldHp = Math.max(0, other.shieldHp - Math.round(splash * 2.5));
          } else {
            other.hp = Math.max(0, other.hp - splash);
          }
          other.stance = Math.max(0, other.stance - 25);
          other.hitFlash = 0.85;
          this.stats.damageDealt += splash;
          const enrageEv = this.triggerEnrageIfNeeded(other);
          if (enrageEv) events.push(enrageEv);
        }
      }

      let finalDmg = Math.max(1, Math.round(totalDmg));
      const finalStance = Math.round(totalStance*(weapon.stanceMultiplier??1));

      let shieldBreakRefund: ArenaEvent['secondaryRefund'];
      // Shield Guard front energy barrier (bypassed when blinded or staggered down; AP/overload shreds 2.5x)
      if (foe.shieldHp > 0 && this.blindMs <= 0 && foe.downMs <= 0 && (foe.proneMs ?? 0) <= 0) {
        const shieldDmg = directShieldDamage(finalDmg, isAp || agg.overloaded || agg.shattered);
        const absorbed = Math.min(foe.shieldHp, shieldDmg);
        foe.shieldHp = Math.max(0, foe.shieldHp - shieldDmg);
        foe.shieldRegenTimerMs = foe.spec.shieldRegenDelayMs ?? 4200;
        foe.hitFlash = 0.7;
        agg.shielded = true;
        this.stats.damageDealt += absorbed;
        if (foe.shieldHp <= 0) {
          foe.downMs = Math.max(foe.downMs, 2400);
          if (hasVoidLens) {
            this.recordModTrigger('裂隙透镜');
            shieldBreakRefund = { mana: 25, heat: 25 };
          }
          events.push({
            kind: 'overload',
            enemyUid: foe.uid,
            dmg: absorbed,
            wx: agg.lastWx,
            wy: agg.lastWy,
            label: `护盾击破!`,
            color: '#38bdf8',
            big: true,
            isCrit: true,
            secondaryRefund: shieldBreakRefund,
          });
          this.pushLog(`${foe.uid} 能量护盾被击破！`);
        } else {
          events.push({
            kind: 'shield_absorb',
            enemyUid: foe.uid,
            dmg: absorbed,
            wx: agg.lastWx,
            wy: agg.lastWy,
            label: isAp ? `破盾 −${absorbed}` : `能量盾 −${absorbed}`,
            color: '#38bdf8',
            isArmor: !isAp,
          });
          continue;
        }
        finalDmg = Math.max(1, Math.round(finalDmg * 0.25));
      }

      finalDmg = this.healthDamage(finalDmg,foe);
      if (foe.revival && agg.parts.has('head') && !agg.isArmor) markFace(foe.revival, agg.eye);
      foe.hp = Math.max(0, foe.hp - finalDmg);
      foe.stance = Math.max(0, foe.stance - finalStance);
      foe.hitFlash = 1;
      foe.recentHitMs = 260;
      foe.recentHitPart = agg.parts.has('head')
        ? 'head'
        : agg.parts.has('weak')
          ? 'weak'
          : agg.parts.has('hand')
            ? 'hand'
            : agg.parts.has('legs')
              ? 'legs'
              : 'body';
      const swayDir = this.tactical && agg.lastWx !== undefined
        ? (agg.lastWx < projectTacticalEnemy((foe.lanePosition ?? 0)-this.tactical.position,foe.visualDistance,1280,720).x ? 1 : -1)
        : this.rng() > 0.5 ? 1 : -1;
      const impulse = agg.isArmor ? 1.8 : agg.isCrit ? 6.8 : 3.5;
      if (this.tactical) {
        foe.hitDirection = swayDir;
        foe.hitPower = agg.isArmor ? .45 : weapon.pellets > 1
          ? Math.min(1.85, .7 + agg.pelletsLanded / totalPellets * 1.4)
          : weapon.id === 'm24_sniper' ? 1.65 : weapon.id === 'vector_smg' ? .68 : 1;
        const force = foe.recentHitPart === 'hand' ? 7 : foe.recentHitPart === 'legs' ? 2 : impulse;
        foe.swayVel = Math.max(-8, Math.min(8, foe.swayVel + swayDir * force));
        if (foe.recentHitPart === 'legs') foe.legStagger = 1;
      } else foe.swayVel += swayDir * impulse;
      this.stats.damageDealt += finalDmg;

      let secondaryRefund: ArenaEvent['secondaryRefund'];
      if (agg.parts.has('head')) {
        this.stats.headshots++;
        if (hasFlux && weapon.resType === 'ammo') {
          this.recordModTrigger('聚能转接环');
          secondaryRefund = { mana: 22, heat: 28 };
        }
      }

      if (opts?.burn || weapon.element === 'fire') {
        if (!agg.overloaded) {
          foe.burnTimer = 3.5;
          foe.burnTick = 0.4;
        }
      }

      const chillGain =
        (opts?.chillAdd ?? 0) +
        (hasFrostMag && weapon.resType === 'ammo' ? 26 : 0) +
        (hasCryoLens && weapon.resType === 'ammo' ? 34 : 0);
      if (chillGain > 0) {
        if (hasFrostMag && weapon.resType === 'ammo') this.recordModTrigger('寒霜弹匣');
        if (hasCryoLens && weapon.resType === 'ammo') this.recordModTrigger('寒冰棱镜');
        foe.chill = Math.min(100, foe.chill + chillGain * (this.mutator?.chillAddMult ?? 1));
        if (foe.chill >= 100 && foe.frozenTimer <= 0) {
          foe.frozenTimer = 4.0;
          cancelEnemyWindup(foe, this.timeline, this.elapsedMs, 'frozen');
          events.push({
            kind: 'hit',
            enemyUid: foe.uid,
            label: '已冻结!',
            color: '#7dd3fc',
            isCrit: true,
          });
        }
      }

      const enrageEv = this.triggerEnrageIfNeeded(foe);
      if (enrageEv) events.push(enrageEv);

      let refund: ArenaEvent['resourceRefund'];
      if(weapon.id==='crossbow'&&foe.spec.ranged)agg.interrupted=true;
      if(weapon.drawSeconds&&opts?.focused&&agg.parts.has('legs')&&foe.chargeMs>0&&foe.tacticalAttack && !this.delayed.has(foe.tacticalAttack)){
        this.delayed.add(foe.tacticalAttack);
        foe.chargeMs=Math.max(1,foe.chargeMs-360);
      }
      const stoppedAttack = agg.interrupted && foe.chargeMs > 0;
      if (stoppedAttack) {
        if (this.isUnified) {
          transitionEnemyState(foe, 'wince', 'ranged_interrupt', this.timeline, this.elapsedMs, 360);
        } else {
          foe.chargeMs = 0;
          foe.defended = null;
          foe.tacticalAttack = undefined;
          foe.glintFired = false;
        }
        foe.restMs = Math.max(foe.restMs, hasDisrupt ? 4600 : 2600);
        this.stats.interrupts++;
        if (hasDisrupt) {
          if (weapon.resType === 'ammo') {
            const key = this.getPoolKey(weapon);
            if (key && this.ammoPools[key]) {
              this.ammoPools[key].mag = Math.min(
                this.ammoPools[key].magMax,
                this.ammoPools[key].mag + 2,
              );
              if (this.ammoMode === 'grid' && weapon.caseAmmoId) {
                this.refundGridAmmo(weapon.caseAmmoId, 2);
              }
              refund = { kind: 'ammo', amount: 2 };
            }
          } else if (weapon.resType === 'mana') {
            refund = { kind: 'mana', amount: 24 };
          } else if (weapon.resType === 'heat') {
            refund = { kind: 'heat', amount: 25 };
          }
        }
      }

      // Count each limb once per shot, even when several pellets land there.
      const injuries: string[] = [];
      const limit = foe.spec.limbBreakHits;
      const hits = 1 + (this.gear.get(weapon.id)?.breakBonus ?? 0);
      const limbs = foe.limbHits;
      if (limbs && limit && foe.hp > 0 && !agg.isArmor) {
        if (agg.parts.has('hand') && limbs.hand < limit && (limbs.hand = Math.min(limit,limbs.hand+hits)) === limit) {
          // Replace this instance's attack profile. Axes already in flight keep their own attack.
          foe.spec = {
            ...foe.spec, ranged: false, range: ENEMY_SPECS.infected.range,
            parts: foe.spec.parts.filter((part) => part !== 'hand'),
          };
          foe.attackIndex = 0;
          foe.aiState = 'approach';
          injuries.push('投掷失效');
        }
        if (agg.parts.has('legs') && limbs.legs < limit && (limbs.legs = Math.min(limit,limbs.legs+hits)) === limit) {
          injuries.push('跛行');
        }
      }

      // Single aggregated knockback (stagger_muzzle keeps shotgun targets in execution range!)
      // In P2 extraction mode, plain torso firearm hits no longer push walking enemies backwards for free.
      const isPlainTorsoFirearm =
        this.restrainedTorsoPush &&
        this.tactical &&
        weapon.optic !== 'ghost_ring' &&
        weapon.paradigm !== 'melee' &&
        !weapon.drawSeconds &&
        weapon.id !== 'crossbow' &&
        !agg.isCrit &&
        !hasStagger &&
        agg.parts.size === 1 &&
        agg.parts.has('body');
      if (foe.hp > 0 && !agg.isArmor) {
        const isShotgun = weapon.optic === 'ghost_ring';
        const launch = isShotgun && !hasStagger && !foe.spec.elite && foe.distance <= 2.6;
        const push =
          this.tactical && foe.chargeMs > 0 && !stoppedAttack && !launch
            ? isShotgun && hasStagger
              ? 0.2
              : isShotgun
                ? 0.85
                : weapon.paradigm === 'melee'
                  ? 0.25
                  : this.restrainedTorsoPush
                    ? 0.08
                    : 0.1
            : isPlainTorsoFirearm
              ? 0.08
              : isShotgun && hasStagger
                ? 0.25
                : launch
                  ? 3.2
                  : isShotgun
                    ? 1.5
                    : weapon.paradigm === 'melee'
                      ? 0.65
                      : weapon.drawSeconds || weapon.id === 'crossbow'
                        ? 0.32
                        : this.restrainedTorsoPush
                          ? 0.3
                          : 0.45;
        if (this.corridor) this.corridor.push(foe,foe.distance+push);
        else foe.distance = Math.min(12.5,foe.distance+push);
        if (launch) {
          foe.chargeMs = 0;
          foe.defended = null;
          foe.downMs = Math.max(foe.downMs, 2600);
          if (this.tactical) foe.staggerKind = 'knockdown';
        }
      }

      let triggeredWince = false;
      let triggeredStagger = false;
      if (foe.hp > 0 && foe.stance <= 0 && foe.downMs <= 0 && (foe.proneMs ?? 0) <= 0) {
        foe.downMs = this.tactical ? 2800 : 3000;
        foe.stance = foe.spec.maxStance;
        foe.chargeMs = 0;
        foe.defended = null;
        if (this.tactical) {
          foe.staggerKind = agg.parts.has('legs') ? 'knee' : 'face';
          foe.aiState = 'stagger';
          if (!this.corridor) foe.distance = Math.max(foe.distance, 2.25);
          triggeredStagger = true;
        }
      } else if (
        this.tactical &&
        foe.hp > 0 &&
        !agg.isArmor &&
        foe.downMs <= 0 &&
        (foe.proneMs ?? 0) <= 0 &&
        (foe.getupMs ?? 0) <= 0 &&
        foe.aiState !== 'lunge' &&
        (foe.winceGuardMs ?? 0) <= 0
      ) {
        // Walking torso gunshots do not freeze approaching enemies; head/leg/crit/bow/shotgun or mid-windup hits still buy a beat.
        const headInterrupt = foe.chargeMs > 0 && agg.parts.has('head') && agg.isCrit;
        const committed = foe.chargeMs > 0 && attackWindupMs(foe) - foe.chargeMs <= this.perfectWindowMs;
        if (isPlainTorsoFirearm && foe.chargeMs <= 0) {
          foe.winceMs = 0;
        } else {
          foe.winceMs = headInterrupt || !foe.chargeMs ? 360 : committed ? 0 : 150;
          foe.winceGuardMs = 950;
        }
        if (headInterrupt) {
          foe.chargeMs = 0;
          foe.defended = null;
          foe.tacticalAttack = undefined;
          foe.aiState = 'wince';
        } else if (foe.chargeMs <= 0 && (foe.winceMs ?? 0) > 0) {
          foe.aiState = 'wince';
        }
        triggeredWince = (foe.winceMs ?? 0) > 0;
      }
      if (this.tactical && (foe.downMs > 0 || foe.hp <= 0)) {
        cancelEnemyWindup(foe, this.timeline, this.elapsedMs, foe.hp <= 0 ? 'dead' : 'stagger');
        foe.winceMs = 0;
        foe.recoveryMs = 0;
        if (foe.hp > 0) foe.aiState = 'stagger';
      }

      const hitTag = agg.shattered
        ? `碎冰 −${finalDmg}!`
        : agg.overloaded
          ? `过载 −${finalDmg}!`
          : stoppedAttack
            ? `打断 −${finalDmg}!`
            : agg.isArmor
              ? `跳弹 −${finalDmg}`
              : agg.countered
                ? agg.parts.has('head')
                  ? `反击爆头 −${finalDmg}!`
                  : agg.parts.has('weak')
                    ? `反击弱点 −${finalDmg}!`
                    : `反击 −${finalDmg}!`
                : agg.parts.has('head') && agg.isCrit
                  ? `爆头 −${finalDmg}!`
                  : agg.parts.has('weak')
                    ? `弱点 −${finalDmg}!`
                    : `−${finalDmg}`;
      const tag = injuries.length ? injuries.join(' · ') + ' ' + hitTag : hitTag;
      const color = agg.shattered
        ? '#38bdf8'
        : agg.overloaded
          ? '#c084fc'
          : agg.isArmor
            ? '#94a3b8'
            : agg.countered
              ? '#38bdf8'
              : agg.isCrit
                ? '#f43f5e'
                : agg.interrupted
                  ? '#fbbf24'
                  : '#f8fafc';

      events.push({
        kind: agg.shattered
          ? 'shatter'
          : agg.overloaded
            ? 'overload'
            : agg.isArmor
              ? 'ricochet'
              : 'hit',
        enemyUid: foe.uid,
        part: foe.recentHitPart,
        ...(this.realtime && { stoppedAttack }),
        dmg: finalDmg,
        wx: agg.lastWx,
        wy: agg.lastWy,
        label: tag,
        color,
        big: injuries.length > 0 || agg.isCrit || agg.interrupted || agg.shattered || agg.overloaded,
        isArmor: agg.isArmor,
        isCrit: agg.isCrit,
        resourceRefund: refund,
        secondaryRefund,
        sfx: triggeredStagger ? 'stagger' : agg.isCrit ? 'crit' : triggeredWince ? 'wince' : 'hit',
      });
      this.pushLog(`${foe.uid} ${tag}`);
    }

    if (events.length === 0) {
      events.push({ kind: 'miss', label: '超距', color: '#94a3b8' });
    }

    this.checkVictory();
    return events;
  }

  triggerFlashbang(): ArenaEvent {
    this.blindMs = 3500;
    for (const foe of this.livingEnemies) {
      cancelEnemyWindup(foe, this.timeline, this.elapsedMs, 'flashbang');
      foe.restMs = Math.max(foe.restMs, 3500);
      foe.hp = Math.max(1, foe.hp - 10);
      foe.hitFlash = 1;
    }
    this.pushLog('闪光弹 · 全场致盲 3.5s');
    return { kind: 'flash', label: '闪光致盲!', color: '#f8fafc', big: true };
  }

  triggerAoeDamage(
    damage: number,
    opts?: { burn?: boolean; labelPrefix?: string; color?: string },
  ): ArenaEvent[] {
    const out: ArenaEvent[] = [];
    for (const foe of this.livingEnemies) {
      const base = Math.round(damage * (foe.distance <= 6 ? 1 : 0.72));
      const dealt = this.healthDamage(base,foe);
      foe.hp = Math.max(0, foe.hp - dealt);
      foe.stance = Math.max(0, foe.stance - Math.round(base * 0.35));
      foe.hitFlash = 1;
      foe.recentHitMs = 260;
      if (this.corridor) this.corridor.push(foe,foe.distance+1.4);
      else foe.distance = Math.min(12.5, foe.distance + 1.4);
      if (opts?.burn) {
        foe.burnTimer = 3.5;
        foe.burnTick = 0.4;
      }
      if (foe.hp > 0 && foe.stance <= 0 && foe.downMs <= 0) {
        foe.downMs = 2800;
        foe.stance = foe.spec.maxStance;
        cancelEnemyWindup(foe);
      }
      this.stats.damageDealt += dealt;
      out.push({
        kind: 'aoe',
        enemyUid: foe.uid,
        dmg: dealt,
        label: `${opts?.labelPrefix ?? '爆炸'} −${dealt}`,
        color: opts?.color ?? '#fbbf24',
        big: true,
        isCrit: true,
      });
    }
    this.checkVictory();
    return out;
  }

  /** Triggers an interactive corridor prop (explosive barrel burn AOE or electric box stun/overload). */
  triggerProp(propId: string, wx?: number, wy?: number): ArenaEvent[] {
    const prop = this.props.find((p) => p.id === propId && !p.triggered);
    if (!prop) return [];
    prop.triggered = true;
    this.stats.propsTriggered++;

    const events: ArenaEvent[] = [];
    if (prop.kind === 'barrel') {
      this.pushLog('引爆燃爆油桶！局部火焰爆发');
      events.push({
        kind: 'prop',
        wx,
        wy,
        label: '油桶爆燃!',
        color: '#f97316',
        big: true,
        isCrit: true,
      });
      // Close-range barrel detonation risks splashing the player too.
      if (prop.distance > 0 && prop.distance <= 2.2 && this.hp > 0) {
        const selfDmg = Math.min(this.hp, 12);
        this.hp = Math.max(0, this.hp - selfDmg);
        this.stats.damageTaken += selfDmg;
        this.recordInjury('燃爆油桶', selfDmg, '贴近引爆波及', prop.lane < 0 ? 'left' : 'right');
        events.push({
          kind: 'hurt',
          dmg: selfDmg,
          label: `油桶波及 −${selfDmg}`,
          color: '#fb923c',
          laneSide: prop.lane < 0 ? 'left' : 'right',
          sfx: 'hurt',
        });
        if (this.hp <= 0) {
          this.outcome = 'defeated';
          return events;
        }
      }
      for (const foe of this.livingEnemies) {
        const radius = Math.hypot(
          (foe.lanePosition ?? 0) - prop.lane * TACTICAL_LANE_WIDTH,
          foe.distance - prop.distance,
        );
        if (radius > 2) continue;
        const falloff = radius <= 1 ? 1 : 1 - 0.55 * (radius - 1);
        const dmg = Math.round(30 * falloff);
        const stanceLoss = Math.round(24 * falloff);
        if (foe.shieldHp > 0 && this.blindMs <= 0 && foe.downMs <= 0 && (foe.proneMs ?? 0) <= 0) {
          foe.shieldHp = Math.max(0, foe.shieldHp - Math.round(dmg * 1.2));
        } else {
          foe.hp = Math.max(0, foe.hp - dmg);
        }
        foe.stance = Math.max(0, foe.stance - stanceLoss);
        foe.burnTimer = 2.5;
        foe.burnTick = 0.45;
        foe.hitFlash = 1;
        foe.recentHitMs = 260;
        if (foe.hp > 0 && foe.stance <= 0 && foe.downMs <= 0) {
          foe.downMs = 2600;
          foe.stance = foe.spec.maxStance;
          cancelEnemyWindup(foe);
        }
        this.stats.damageDealt += dmg;
        events.push({
          kind: 'aoe',
          enemyUid: foe.uid,
          dmg,
          label: `爆燃 −${dmg}`,
          color: '#fb923c',
          big: true,
          isCrit: true,
        });
        const enrageEv = this.triggerEnrageIfNeeded(foe);
        if (enrageEv) events.push(enrageEv);
      }
    } else {
      const splashMult = this.mutator?.overloadSplashMult ?? 1;
      this.pushLog('击爆高压电箱！局部电弧麻痹');
      events.push({
        kind: 'prop',
        wx,
        wy,
        label: '局部电弧!',
        color: '#38bdf8',
        big: true,
        isCrit: true,
      });
      for (const foe of this.livingEnemies) {
        const radius = Math.hypot(
          (foe.lanePosition ?? 0) - prop.lane * TACTICAL_LANE_WIDTH,
          foe.distance - prop.distance,
        );
        if (radius > 3.0) continue;
        let dmg = Math.round(18 * splashMult);
        const overloaded = foe.burnTimer > 0;
        if (overloaded) {
          dmg += Math.round(22 * splashMult);
          foe.burnTimer = 0;
          this.stats.elementalCombos++;
        }
        if (foe.shieldHp > 0 && this.blindMs <= 0 && foe.downMs <= 0 && (foe.proneMs ?? 0) <= 0) {
          foe.shieldHp = Math.max(0, foe.shieldHp - Math.round(dmg * 1.6));
        } else {
          foe.hp = Math.max(0, foe.hp - dmg);
        }
        foe.stunMs = Math.max(foe.stunMs, 1400);
        cancelEnemyWindup(foe);
        foe.hitFlash = 1;
        this.stats.damageDealt += dmg;
        events.push({
          kind: overloaded ? 'overload' : 'chain',
          enemyUid: foe.uid,
          dmg,
          label: overloaded ? `过载 −${dmg}!` : `麻痹 −${dmg}`,
          color: overloaded ? '#c084fc' : '#38bdf8',
          big: true,
          isCrit: true,
        });
        const enrageEv = this.triggerEnrageIfNeeded(foe);
        if (enrageEv) events.push(enrageEv);
      }
    }
    this.checkVictory();
    return events;
  }

  /** Fires 1-6 homing astral missiles at locked targets (triggers burn overload). */
  resolveAstralSalvo(targetUids: readonly string[], damagePerMissile = 42): ArenaEvent[] {
    const out: ArenaEvent[] = [];
    const wand = this.activeSpecs.astral_wand;
    if (!wand) return out;
    const validTargets =
      targetUids.length > 0
        ? targetUids
        : this.livingEnemies.slice(0, 3).map((e) => e.uid);
    validTargets.forEach((uid, idx) => {
      const evs = this.fireWeapon(wand, [{ enemyUid: uid, part: 'body' }], {
        consumeResource: idx === 0,
        damageMult: damagePerMissile / Math.max(1, wand.damage),
        apOverride: true,
      });
      out.push(...evs);
    });
    return out;
  }

  resolveChainLightning(originUid: string, baseDmg: number, maxChains = 3): ArenaEvent[] {
    const living = this.livingEnemies;
    const origin = living.find((e) => e.uid === originUid) ?? living[0];
    if (!origin) return [];
    const coords = living.map((e, i) => ({
      id: e.uid,
      x: i * 110,
      y: e.distance * 25,
    }));
    const start: ChainCandidate = coords.find((c) => c.id === origin.uid)!;
    const others = coords.filter((c) => c.id !== origin.uid);
    const chained = resolveChainLightningTargets(start, others, maxChains, 500);
    const targets = [origin.uid, ...chained.map((c) => c.id)];

    const out: ArenaEvent[] = [];
    targets.forEach((uid, idx) => {
      const dmg = Math.round(baseDmg * Math.pow(0.82, idx));
      const staff = this.activeSpecs.storm_staff;
      const res = this.fireWeapon(staff, [{ enemyUid: uid, part: 'body' }], {
        consumeResource: idx === 0,
        damageMult: dmg / staff.damage,
        apOverride: idx === 0,
      });
      out.push(...res);
    });
    return out;
  }

  private advanceGrab(dtMs: number, events: ArenaEvent[]) {
    const foe = this.enemies.find(e => e.uid === this.grabbedByUid && e.hp > 0);
    if (!foe) {
      this.clearGrab();
      this.interaction = undefined;
      return;
    }
    if (this.corridor) {
      this.struggleProgress = Math.max(0, this.struggleProgress - CORRIDOR_GRAB.decayPerSecond * dtMs / 1000);
    }
    this.grabTickMs += dtMs;
    while (this.grabTickMs + 1e-6 >= GRAB.tickMs) {
      this.grabTickMs = Math.max(0, this.grabTickMs - GRAB.tickMs);
      const dmg = Math.min(this.hp, this.corridor ? CORRIDOR_GRAB.damage : GRAB.damage);
      this.hp -= dmg;
      this.stats.damageTaken += dmg;
      this.recordInjury(foe.uid + ' ' + foe.spec.name, dmg, '抓抱', 'center');
      events.push({ kind: 'hurt', enemyUid: foe.uid, dmg, label: '抓抱 −' + dmg, color: '#ef4444' });
      if (this.hp <= 0) {
        this.clearGrab();
        this.interaction = undefined;
        this.outcome = 'defeated';
        return;
      }
    }
  }

  private shiftPlayerDepth(dz: number) {
    for (const enemy of this.enemies) {
      enemy.distance -= dz;
      enemy.visualDistance -= dz;
    }
    for (const prop of this.props) prop.distance -= dz;
    for (const axe of this.incomingAxes) axe.startDist -= dz;
  }

  /** Allow directional movement to cancel kick follow-through shortly after impact settles. */
  cancelKickRecovery(): boolean {
    const a = this.interaction;
    if (!a || a.kind !== 'kick' || a.ms < EXECUTION_CONTACT_MS.kick + 70) return false;
    a.foe.visualDistance = a.foe.distance;
    for (const swept of a.swept ?? []) swept.foe.visualDistance = swept.foe.distance;
    this.interaction = undefined;
    if (this.isUnified) this.playerAction.exitInteraction(this.elapsedMs);
    if (this.hp <= 0) this.outcome = 'defeated';
    this.checkVictory();
    return true;
  }

  private advanceInteraction(dtMs: number): ArenaEvent[] {
    const a = this.interaction!;
    const events: ArenaEvent[] = [];
    const before = a.ms;
    if (a.kind === 'grab') {
      // Only the initial pull has a fixed duration. Time under restraint is unbounded.
      a.ms += dtMs;
      this.advanceGrab(Math.max(0, a.ms - Math.max(before, GRAB.latchMs)), events);
      return events;
    }
    a.ms = Math.min(a.duration, a.ms + dtMs);
    const contact = a.kind === 'kick' ? EXECUTION_CONTACT_MS.kick : EXECUTION_CONTACT_MS.finish;
    if ((a.kind === 'kick' || a.kind === 'finish') && before < contact && a.ms >= contact) {
      if (this.isUnified && this.playerAction.active?.kind === 'interaction' && !this.playerAction.active.settled) {
        this.playerAction.active.settled = true;
        this.timeline.record({
          tick: Math.round(this.elapsedMs / FIXED_STEP_MS),
          timeMs: this.elapsedMs,
          actor: 'player',
          channel: 'strike',
          phase: 'interaction_contact',
          actionId: this.playerAction.active.actionId,
          settled: true,
          detail: `${a.kind} contact`,
        });
      }
      const hit = this.applyExecution(a.kind === 'kick' ? a.foe : null, a.foe, a.finish);
      if (hit) events.push(hit);
    }
    const travel = a.kind === 'kick' ? Math.max(0,(a.ms-contact)/(a.duration-contact)) : a.ms/a.duration;
    const ease = 1 - (1 - travel) ** 2;
    a.foe.visualDistance = a.start + (a.foe.distance - a.start) * ease;
    for (const swept of a.swept ?? []) {
      const progress = ease >= 1 ? 1 : Math.max(0, ease - swept.at) / Math.max(.001, 1 - swept.at);
      swept.foe.visualDistance = swept.start + (swept.foe.distance - swept.start) * progress;
    }
    if (a.ms >= a.duration) {
      this.interaction = undefined;
      if (this.isUnified) this.playerAction.exitInteraction(this.elapsedMs);
      if (this.hp <= 0) this.outcome = 'defeated';
      this.checkVictory();
    }
    return events;
  }

  step(dtSec: number, clockSec = dtSec): ArenaEvent[] {
    if (this.paused || this.outcome || dtSec <= 0) return [];
    const preEvents: ArenaEvent[] = [];
    if (this.isUnified && !this.inFixedAdvance) {
      this.stepPlayerActionTick(dtSec * 1000);
      if (this.pendingFrameEvents.length) {
        preEvents.push(...this.pendingFrameEvents);
        this.pendingFrameEvents.length = 0;
      }
      if (this.outcome) return preEvents;
    }
    const p = this.corridor;
    if (!p?.room) {
      const evs = this.stepCombat(dtSec);
      return preEvents.length ? [...preEvents, ...evs] : evs;
    }
    const from = p.z;
    const wasClear = p.cleared;
    const events = this.stepCombat(dtSec, clockSec * 1000);
    const merged = preEvents.length ? [...preEvents, ...events] : events;
    // Damage, death and the last kill take precedence over both exit clocks.
    if (p.yard || this.outcome || p.cleared !== wasClear || this.grabbedByUid) return merged;
    const outcome = p.updateExit(from, clockSec * 1000);
    if (outcome) {
      this.outcome = outcome;
      this.pushLog(outcome === 'victory' ? '已通过房间' : '成功撤离走廊');
    }
    return merged;
  }

  private stepCombat(dtSec: number, clockMs = dtSec * 1000): ArenaEvent[] {
    const dtMs = dtSec * 1000;
    this.guardBrokenMs = Math.max(0, this.guardBrokenMs - clockMs);
    // In the paired drill only the participants in a kick or finisher are
    // committed. Other actors and already released axes stay on the same clock.
    const contact = this.interaction;
    if (contact && (!this.paired || (contact.kind !== 'kick' && contact.kind !== 'finish'))) {
      return this.advanceInteraction(dtMs);
    }
    this.elapsedMs += dtMs;
    const events: ArenaEvent[] = contact ? this.advanceInteraction(dtMs) : [];
    if (this.outcome) return events;
    const occupied = contact && new Set([contact.foe, ...(contact.swept?.map(hit => hit.foe) ?? [])]);

    if (!this.corridor && this.knife <= 0 && this.tactical?.guardHeld) this.releaseGuard();
    const priorPosition = this.tactical?.position;
    const corridor = this.corridor;
    const priorDepths = corridor && this.enemies.map(e => corridor.z + e.distance);
    if (occupied && this.tactical) {
      this.coordinateSquad(this.tactical, dtSec, occupied);
    } else if (this.tactical && !this.grabbedByUid) {
      if (corridor) {
        const dz = corridor.advance(
          this.tactical,
          this.drawTime > 0 && !corridor.dodging ? dtSec * (this.activeWeapon.linkedPart === 'sling' ? .88 : .62) : dtSec,
          this.frontEnemy?.distance ?? this.enemies.find(e => e.revival?.willRise &&
            (e.revival.phase === 'fallen' || e.revival.phase === 'split'))?.distance ??
            (corridor.yard ? corridor.yard.room.forwardWall - corridor.z : Infinity),
          this.meleeDuel ? DUEL_CLEARANCE : undefined,
          fatigueWalkScale(this.stamina, this.maxStamina),
        );
        this.shiftPlayerDepth(dz);
        if (corridor.yard) corridor.yard.advance(dtSec);
        else corridor.updatePursuit(dz, clockMs);
      } else this.tactical.step(dtSec);
      if (!corridor?.yard) this.coordinateSquad(this.tactical, dtSec);
    }
    const moved = this.tactical && priorPosition !== this.tactical.position;
    this.playerInvulnMs = Math.max(0, this.playerInvulnMs - dtMs);
    if (this.grabbedByUid) {
      this.advanceGrab(dtMs, events);
      if (this.outcome) return events;
    }
    if (!contact) this.stamina = Math.min(this.maxStamina, this.stamina + dtSec * 10);
    this.guardRemainingMs = this.tactical?.guardHeld ? this.guardDurationMs : Math.max(0, this.guardRemainingMs - dtMs);
    this.guardRecoveryMs = Math.max(0, this.guardRecoveryMs - dtMs);
    this.blindMs = Math.max(0, this.blindMs - dtMs);
    this.shieldReadyMs = Math.max(0, this.shieldReadyMs - dtMs);

    if (!corridor?.room && this.withdrawing) {
      this.retreatMs = Math.min(this.exitMs, this.retreatMs + dtMs);
      if (this.retreatMs >= this.exitMs) {
        this.outcome = 'evacuated';
        this.pushLog('成功撤离走廊');
        return events;
      }
    } else if (!corridor?.room) {
      this.retreatMs = Math.max(0, this.retreatMs - dtMs * 0.6);
    }

    for (const foe of this.enemies) {
      if (foe.hp <= 0 || occupied?.has(foe)) continue;
      if (foe.walkWeight) foe.walkWeight = Math.max(0, foe.walkWeight - dtSec * 5);
      if (foe.contactMs) foe.contactMs = Math.max(0, foe.contactMs - dtMs);
      if (foe.parriedMs) foe.parriedMs = Math.max(0, foe.parriedMs - dtMs);
      if (foe.counterWindowMs) foe.counterWindowMs = Math.max(0, foe.counterWindowMs - dtMs);
      if (foe.winceGuardMs) foe.winceGuardMs = Math.max(0, foe.winceGuardMs - dtMs);
      if (foe.duelGuard) advanceDuelGuard(foe, dtMs, this.tactical?.crouchProgress ?? 0);
      if (foe.hitFlash > 0) {
        foe.hitFlash = Math.max(0, foe.hitFlash - dtSec * 6.5);
        if (this.tactical && !foe.hitFlash) foe.decals.length = 0;
      }
      if (foe.recentHitMs > 0) {
        foe.recentHitMs = Math.max(0, foe.recentHitMs - dtMs);
        if (!foe.recentHitMs && foe.recentMeleeTool) foe.recentMeleeTool = undefined;
      }
      if (foe.slowMs > 0) foe.slowMs = Math.max(0, foe.slowMs - dtMs);
      if (foe.legStagger > 0) foe.legStagger = Math.max(0, foe.legStagger - dtSec * 3.8);

      // Slow stance decay when untouched (RE4R Stopping Power bar recovers over time)
      if (
        this.tactical &&
        foe.recentHitMs <= 0 &&
        // In a paired opening comparison keep the selected stance until first blood.
        !(this.paired && foe.hp === foe.spec.maxHp) &&
        foe.downMs <= 0 &&
        (foe.proneMs ?? 0) <= 0 &&
        foe.stance < foe.spec.maxStance
      ) {
        foe.stance = Math.min(foe.spec.maxStance, foe.stance + dtSec * 7);
      }

      foe.swayVel += -foe.swayAngle * 46 * dtSec;
      foe.swayVel *= Math.pow(0.06, dtSec);
      foe.swayAngle += foe.swayVel * dtSec;
      if (!this.tactical) foe.visualDistance += (foe.distance - foe.visualDistance) * Math.min(1, dtSec * 9.5);

      const { burnDamage, slowMult } = stepTargetStatus(foe, dtSec);
      if (burnDamage > 0) {
        foe.hp = Math.max(0, foe.hp - burnDamage);
        this.stats.damageDealt += burnDamage;
        events.push({
          kind: 'burn',
          enemyUid: foe.uid,
          dmg: burnDamage,
          label: `燃烧 −${burnDamage}`,
          color: '#fb923c',
        });
        if (foe.hp <= 0) {
          this.checkVictory();
          continue;
        }
      }

      if (this.grabbedByUid) {
        if (this.grabbedByUid === foe.uid) foe.aiState = 'grabbing';
        continue;
      }
      if (foe.grabMissMs) {
        foe.grabMissMs = Math.max(0, foe.grabMissMs - dtMs);
        foe.aiState = foe.grabMissMs ? 'recovery' : 'approach';
        continue;
      }
      if ((foe.proneMs ?? 0) > 0) {
        foe.proneMs = Math.max(0, (foe.proneMs ?? 0) - dtMs);
        foe.aiState = 'prone';
        if (foe.proneMs <= 0) {
          foe.getupMs = 750;
          foe.aiState = 'getup';
        }
        continue;
      }
      if ((foe.getupMs ?? 0) > 0) {
        foe.getupMs = Math.max(0, (foe.getupMs ?? 0) - dtMs);
        foe.aiState = 'getup';
        if (foe.getupMs <= 0) foe.aiState = 'approach';
        continue;
      }
      if (foe.downMs > 0) {
        foe.downMs = Math.max(0, foe.downMs - dtMs);
        foe.aiState = 'stagger';
        if (foe.downMs <= 0) {
          foe.staggerKind = undefined;
          foe.aiState = 'approach';
        }
        continue;
      }
      if ((foe.winceMs ?? 0) > 0) {
        foe.winceMs = Math.max(0, (foe.winceMs ?? 0) - dtMs);
        if (foe.winceMs <= 0 && foe.chargeMs <= 0) foe.aiState = 'approach';
        continue;
      }
      if ((foe.recoveryMs ?? 0) > 0) {
        if (corridor && !foe.spec.ranged && !foe.whiffOpen && foe.distance < 1.6) {
          corridor.push(foe, Math.min(1.6, foe.distance + 2.6 * dtSec));
        }
        foe.recoveryMs = Math.max(0, (foe.recoveryMs ?? 0) - dtMs);
        foe.aiState = 'recovery';
        if (foe.recoveryMs <= 0) {
          foe.aiState = 'approach';
          if (foe.whiffOpen) foe.whiffOpen = false;
        }
        continue;
      }
      if (foe.stunMs > 0) {
        foe.stunMs = Math.max(0, foe.stunMs - dtMs);
        continue;
      }
      if (foe.training || this.blindMs > 0 || foe.frozenTimer > 0) continue;

      // Regenerator elite heals steadily unless suppressed by burn or freeze
      if (
        foe.spec.regenPerSec &&
        foe.spec.regenPerSec > 0 &&
        foe.hp < foe.spec.maxHp &&
        foe.burnTimer <= 0 &&
        foe.frozenTimer <= 0
      ) {
        foe.regenTick += dtSec;
        if (foe.regenTick >= 0.5) {
          foe.regenTick -= 0.5;
          const heal = Math.round(foe.spec.regenPerSec * 0.5);
          foe.hp = Math.min(foe.spec.maxHp, foe.hp + heal);
          events.push({
            kind: 'regen',
            enemyUid: foe.uid,
            dmg: heal,
            label: `再生 +${heal}`,
            color: '#4ade80',
          });
        }
      }

      // Shield guard recharges depleted barrier after quiet delay
      if (foe.spec.maxShield && foe.shieldHp < foe.spec.maxShield) {
        foe.shieldRegenTimerMs = Math.max(0, foe.shieldRegenTimerMs - dtMs);
        if (foe.shieldRegenTimerMs <= 0) {
          foe.shieldHp = Math.min(foe.spec.maxShield, foe.shieldHp + 22 * dtSec);
        }
      }

      const enemyMoveMult = this.rpgCombatMode ? RPG_COMBAT_PACING.enemySpeedMult : 1;
      const enemyAtkMult = this.rpgCombatMode && !this.realtime ? RPG_COMBAT_PACING.enemyAttackSpeedMult : 1;
      if (foe.restMs > 0) {
        foe.restMs = Math.max(0, foe.restMs - dtMs * enemyAtkMult);
        continue;
      }

      if (corridor && foe.distance <= 0) continue;
      const limping = foe.limbHits && foe.limbHits.legs === foe.spec.limbBreakHits;
      const legSlow = limping ? 0.5 : foe.slowMs > 0 ? 0.6 : 1;
      const enrageSpeed = foe.enraged ? 1.45 : 1;
      let burstMult = 1;
      if (this.tactical && !foe.spec.ranged && foe.chargeMs <= 0 && foe.distance > foe.spec.range && foe.distance < 6.5) {
        foe.strafePhase = (foe.strafePhase ?? 0) + dtSec;
        foe.burstTimerMs = (foe.burstTimerMs ?? 1200) - dtMs;
        if ((foe.burstTimerMs ?? 0) < 0) {
          burstMult = 1.35;
          if ((foe.burstTimerMs ?? 0) < -650) foe.burstTimerMs = 1500;
        }
        // Subtle weave so a stationary crosshair cannot camp one static pixel forever
        if (!corridor) foe.lanePosition = approachPosition(
          foe.lanePosition ?? 0,
          (foe.lanePosition ?? 0) + Math.sin(foe.strafePhase * 2.1) * 0.25,
          dtSec * 0.42,
        );
      }
      const chasing = corridor?.pursuing && foe.smashBay === undefined;
      const pace = chasing ? Math.max(foe.spec.speed, foe.spec.ranged ? 3.6 : 4.8)
        : foe.spec.speed * enrageSpeed * burstMult;
      const effSpeed = pace * slowMult * legSlow * (this.mutator?.enemySpeedMult ?? 1) * enemyMoveMult;
      const effWindupMs = attackWindupMs(foe);
      const sweep = foe.revival?.phase === 'risen' && foe.smashBay === undefined ? foe.revival.rule.sweep : undefined;

      if (foe.chargeMs > 0) {
        const remMs = effWindupMs - foe.chargeMs;
        if (this.tactical && !foe.spec.ranged) {
          const swing = this.meleeDuel && foe.smashBay === undefined ? duelSwing(foe.tacticalAttack) : undefined;
          const rush = foe.tacticalAttack?.retaliation && foe.tacticalAttack.isGrab;
          const stepMs = rush ? DUEL_GUARD.rushStepMs : swing?.stepMs;
          foe.aiState = remMs <= (stepMs ?? 140) ? 'lunge' : 'windup';
          if (remMs <= this.perfectWindowMs && !foe.glintFired && !(corridor && foe.tacticalAttack?.isGrab)) {
            foe.glintFired = true;
            events.push({ kind: 'safe', enemyUid: foe.uid, label: '', color: '#fef08a', sfx: 'windup_glint' });
          }
          if (corridor && foe.smashBay === undefined) {
            // Commit to a fixed stride along the locked line. Retreating buys real distance.
            const phase = (left: number) => Math.max(0, Math.min(1, 1 - left / (stepMs ?? 200))) ** 2;
            const progress = phase(remMs - dtMs * enemyAtkMult) - phase(remMs);
            if (progress > 0 && foe.tacticalAttack) {
              const oldZ = corridor.z + foe.distance;
              // A wounded leg shortens only the remaining step, without
              // rolling back movement or changing the blade's contact tick.
              const stride = foe.tacticalAttack.pursuit ? 2.55 * legSlow * slowMult
                : (swing || rush || sweep) && foe.tacticalAttack.lungeDist ? foe.tacticalAttack.lungeDist * legSlow : .7;
              const stop = sweep ? Math.min(foe.distance, 1.6) : .88;
              foe.distance = Math.max(stop, foe.distance - stride * progress);
              foe.lanePosition = approachPosition(foe.lanePosition ?? 0, foe.tacticalAttack.center, .35 * progress);
              corridor.resolveEnemy(foe, oldZ);
              foe.visualDistance = foe.distance;
            }
          } else if (foe.smashBay === undefined && remMs <= 140 && foe.distance > foe.spec.range - 0.15) {
            foe.distance = Math.max(1.55, foe.distance - dtSec * 1.45 * enemyMoveMult);
          } else if (foe.smashBay === undefined && foe.distance > foe.spec.range) {
            const remaining = Math.max(0, remMs) / 1000;
            foe.distance = Math.max(foe.spec.range, foe.distance - effSpeed * Math.min(dtSec, remaining));
          }
        }
        foe.chargeMs += dtMs * enemyAtkMult;
        if (foe.chargeMs >= effWindupMs) {
          const canSettle =
            !this.isUnified ||
            trySettleEnemyAttack(
              foe,
              this.timeline,
              this.elapsedMs,
              foe.spec.ranged ? 'axe_throw' : (foe.tacticalAttack?.name ?? 'melee_contact'),
            );
          foe.chargeMs = 0;
          foe.glintFired = false;
          if (!canSettle) continue;
          foe.restMs =
            foe.spec.restMs *
            (foe.spec.ranged ? (this.mutator?.throwerRestMult ?? 1) : 1) *
            (foe.enraged ? 0.75 : 1);
          if (foe.spec.ranged) {
            const axe: ArenaIncomingAxe = {
              id: `axe_${++this.axeSeq}`,
              enemyUid: foe.uid,
              startDist: foe.distance,
              progress: 0,
              durationMs: Math.round(
                950 * (this.rpgCombatMode && !this.realtime ? RPG_COMBAT_PACING.projectileDurationMult : 1),
              ),
              damage: foe.spec.damage,
              xOffset: (this.rng() - 0.5) * 40,
              defended: foe.defended,
              tacticalAttack: foe.tacticalAttack,
              sourceLane: foe.lanePosition,
            };
            if (corridor && axe.tacticalAttack) {
              foe.hasThrown = true;
              foe.contactMs = 180;
              foe.contactSwing = foe.tacticalAttack;
              const b = corridor.boxes.find(b => b.bay === foe.coverBay);
              axe.flight = { x: foe.lanePosition ?? 0, z: corridor.z + foe.distance,
                y: Math.max(1.52,(b?.height ?? 0)+.24), tx: axe.tacticalAttack.center,
                tz: corridor.z, ty: corridor.shelter ? (this.tactical?.aiming ? corridor.shelter.height+.14 : corridor.shelter.height-.35) : 1.28 };
            }
            foe.defended = null;
            foe.tacticalAttack = undefined;
            if (this.tactical) {
              foe.aiState = 'recovery';
              foe.recoveryMs = 360;
              foe.restMs = this.realtime?.throwBreathMs ?? Math.max(0, foe.restMs - foe.recoveryMs);
            }
            this.incomingAxes.push(axe);
            this.pushLog(`${foe.uid} 掷出飞斧！`);
            events.push({
              kind: 'axe_throw',
              enemyUid: foe.uid,
              label: '飞斧来袭!',
              color: '#fbbf24',
              sfx: 'windup_glint',
            });
          } else {
            if (this.tactical) foe.contactMs = 180;
            const locked = foe.tacticalAttack;
            const box = corridor && (foe.smashBay !== undefined
              ? corridor.boxes.find(b => b.bay === foe.smashBay)
              : locked && corridor.trace(foe.lanePosition ?? 0, corridor.z+foe.distance, locked.center,
                  corridor.z));
            const event = box ? this.strikeBox(box.bay,55) : foe.smashBay !== undefined
              ? {kind:'safe' as const, label:'挥空',color:'#ffffff'} as ArenaEvent
              : this.resolveEnemyAttack(foe);
            if (corridor) {
              corridor.contact(event.kind === 'parry');
              foe.contactSwing = !box && foe.smashBay === undefined ? locked : undefined;
              if (foe.revival) foe.revival.contact = foe.contactSwing
                ? { at: this.elapsedMs, guarded: event.kind === 'block' || event.kind === 'parry' } : undefined;
            }
            foe.smashBay = undefined;
            foe.tacticalAttack = undefined;
            if (locked && this.tactical) {
              const swing = this.meleeDuel && foe.contactSwing ? duelSwing(locked) : undefined;
              // A landed response regains footing. A grab deals its damage
              // later, so use actual capture rather than the initial zero HP.
              if (locked.retaliation && event.kind === 'hurt' &&
                  (locked.isGrab ? this.grabbedByUid === foe.uid : event.dmg)) {
                foe.stance = foe.spec.maxStance;
              }
              if (swing && (event.meleeMiss === 'enemy-whiff' || event.kind === 'dodge')) {
                foe.whiffOpen = true;
                foe.recoveryMs = swing.whiffMs;
              }
              if (foe.aiState !== 'grabbing' && !foe.downMs && !foe.recoveryMs && !foe.grabMissMs) {
                // Follow through within the existing rest interval after a connected strike.
                foe.recoveryMs = 340;
                foe.restMs = Math.max(0, foe.restMs - foe.recoveryMs);
                foe.aiState = 'recovery';
              }
              // The recovery bonus ends on the original clock. The actor can still be
              // breathing after that, while the rest of the encounter keeps running.
              if (this.realtime && !foe.downMs && !locked.isGrab && foe.recoveryMs) {
                foe.restMs = sweep?.restMs ?? this.realtime.meleeBreathMs;
              }
              event.strikeHeight = locked.height;
              event.laneSide ??= relativeSide(locked.center - this.tactical.position);
            }
            event.hitSource ??= locked?.windupKind === 'heavy' ? 'heavy' : 'slash';
            events.push(event);
            if (this.interaction && this.interaction !== contact) return events;
          }
        }
        continue;
      }

      if (this.tactical && (foe.waiting || (!corridor && !foe.visibleMs))) continue;
      const smash = corridor?.boxes.find(b => b.bay === foe.smashBay);
      const guard = foe.duelGuard;
      const reply = !smash && guard?.reply;
      const range = smash && corridor ? Math.max(1.55,smash.z+smash.half+.35-corridor.z)
        : reply ? DUEL_GUARD.replyRange : corridor ? Math.max(1.55,foe.spec.range) : foe.spec.range;
      if (foe.distance > range + 1e-6) {
        foe.aiState = guard ? 'guard' : 'approach';
        const previous = foe.distance;
        const approachSpeed = guard ? Math.max(1.25 * legSlow * slowMult, effSpeed) : effSpeed;
        foe.distance = Math.max(range, foe.distance - approachSpeed * dtSec);
        if (this.tactical && !foe.spec.ranged) {
          foe.walkPhase = ((foe.walkPhase ?? 0) + (previous - foe.distance) * 6.4) % (Math.PI * 2);
          foe.walkWeight = Math.min(1, (foe.walkWeight ?? 0) + dtSec * 10);
        }
        // A retreating target opens a gap every tick. Commit as soon as pursuit closes it.
        if (!chasing || foe.distance > range + 1e-6) continue;
      }
      if (guard && !reply) continue;
      if (this.tactical) {
        if ((foe.visibleMs ?? 0) < 400 || this.incomingAxes.length ||
            (corridor && !smash && !foe.spec.ranged && !corridor.reachable(foe)) ||
            (foe.spec.ranged ? !corridor && Math.abs((foe.lanePosition ?? 0) + this.tactical.position * .4) > .25 :
              Math.abs((foe.lanePosition ?? 0) - (smash?.x ?? this.tactical.position)) > (smash ? smash.half+.4 : .7))) continue;
        if (this.realtime && corridor && !corridor.canStartAfterContact(this.realtime.groupGapMs)) continue;
        const kind = foe.spec.ranged ? 'ranged' : foe.spec.elite ? 'elite' : 'melee';
        const pursuit = !sweep && !reply && chasing && !foe.spec.ranged;
        const wScale = foe.spec.windupScale ?? 1;
        const planned: TacticalAttack = sweep
          ? { ...this.tactical.lockAttack(sweep.width / 2, 'low', '贴地横扫'), windupKind: 'fast',
              windupMs: sweep.windupMs, lungeDist: sweep.step }
          : reply ? duelReply(this.tactical, foe, reply) : pursuit
          ? { ...this.tactical.lockAttack(.48, 'mid', '追扑'), pursuit: true, windupKind: 'heavy', windupMs: Math.round(650 * wScale) }
          : createEnemyAttack(this.tactical, kind, smash ? 0 : foe.attackIndex ?? 0);
        if (!sweep && !reply && !pursuit && planned.windupMs && wScale !== 1) {
          planned.windupMs = Math.round(planned.windupMs * wScale);
        }
        const weapon = this.enemyMelee(foe);
        if (weapon && !sweep && !reply && !pursuit && !smash && !foe.spec.ranged && !planned.isGrab) {
          const heavy = planned.windupKind === 'heavy';
          // Enemy tells have independent widths from the player sweep.
          const arc = weapon.kind === 'knife' ? 6 : weapon.kind === 'pipe' ? (heavy ? 27 : 55) : (heavy ? 21 : 32);
          const swing = this.meleeDuel ? duelSwing(planned) : undefined;
          planned.halfWidth = swing?.halfWidth ?? planned.halfWidth * Math.sqrt(arc / (heavy ? 21 : 32));
          planned.name = weapon.kind === 'axe' ? (heavy ? '蓄力重劈' : '斜劈')
            : weapon.kind === 'knife' ? (heavy ? '突刺' : '挥刀') : (heavy ? '重砸' : '横扫');
        }
        const canGrab = pursuit ? corridor.exitSide === 'rear' : moved && !this.meleeDuel;
        const grab = canGrab && !sweep && !foe.spec.ranged && !smash
          ? createEnemyAttack(this.tactical, kind, foe.spec.elite ? 2 : 3) : undefined;
        if (grab?.windupMs && wScale !== 1) {
          grab.windupMs = Math.round(grab.windupMs * wScale);
        }
        // Reserve time for the shortest possible strike, then roll once when committing.
        const windup = Math.min(planned.windupMs!, grab?.windupMs ?? Infinity);
        if (corridor && !foe.spec.ranged && !corridor.canStartMelee(
          windup, this.guardCooldownMs + this.perfectWindowMs)) continue;
        foe.defended = null;
        foe.glintFired = false;
        const chance = pursuit ? GRAB.retreatChance : GRAB.lateralChance;
        const chosenAttack = grab && this.rng() < chance ? (pursuit ? { ...grab, pursuit: true } : grab) : planned;
        // Only drills that explicitly opt into unarmed tuning slow the unblockable grab tell,
        // whether it came from the normal attack rotation or the extra grab roll.
        if (chosenAttack.isGrab && this.realtime?.unarmed?.grabWindupMs) {
          chosenAttack.windupMs = this.realtime.unarmed.grabWindupMs;
        }
        if (corridor) foe.turns = (foe.turns ?? 0) + 1;
        if (!reply) foe.attackIndex = (foe.attackIndex ?? 0) + 1;
        if (guard) foe.duelGuard = undefined;
        if (this.isUnified) {
          if (this.meleeDuel) {
            foe.contactSwing = undefined;
            foe.lastDuelAttackWasGrab = !!chosenAttack.isGrab;
          }
          beginEnemyAttackWindup(
            foe,
            chosenAttack,
            chosenAttack.windupMs ?? foe.spec.windupMs * (foe.enraged ? 0.72 : 1),
            this.playerAction.allocateActionId(),
            this.timeline,
            this.elapsedMs,
          );
          continue;
        }
        foe.tacticalAttack = chosenAttack;
        foe.aiState = 'windup';
      }
      if (this.isUnified) {
        beginEnemyAttackWindup(
          foe,
          undefined,
          foe.spec.windupMs * (foe.enraged ? 0.72 : 1),
          this.playerAction.allocateActionId(),
          this.timeline,
          this.elapsedMs,
        );
      } else {
        foe.chargeMs = 10;
      }
    }

    if (corridor && priorDepths) {
      this.enemies.forEach((e, i) => {
        if (!occupied?.has(e)) corridor.resolveEnemy(e, priorDepths[i]);
      });
    }
    if (this.tactical) {
      for (const e of this.livingEnemies) {
        if (occupied?.has(e)) continue;
        e.visualDistance = e.distance <= e.visualDistance ? e.distance
          : approachPosition(e.visualDistance, e.distance, dtSec * 9);
      }
    }
    for (let i = this.incomingAxes.length - 1; i >= 0; i--) {
      const axe = this.incomingAxes[i];
      const last = axe.progress;
      axe.progress += dtMs / axe.durationMs;
      if (corridor && axe.flight) {
        const f = axe.flight;
        const reach = (f.z-corridor.z)/(f.z-f.tz);
        const a = axePoint(f,last), b = axePoint(f,Math.min(axe.progress,reach));
        const box = corridor.trace(a.x,a.z,b.x,b.z,a.y,b.y);
        if (box) {
          this.incomingAxes.splice(i,1);
          events.push(this.strikeBox(box.bay,34));
          continue;
        }
        if (axe.progress < reach && axe.progress < 2) continue;
        if (axe.tacticalAttack) axe.tacticalAttack.center = b.x;
        if (axe.progress >= 2 || (corridor.shelter && b.y > 1.56-.47*(this.tactical?.crouchProgress ?? 0)+.13)) {
          this.incomingAxes.splice(i,1);
          events.push({kind:'safe',label:'飞斧掠过',color:'#cdefff'});
          continue;
        }
      }
      if (axe.flight || axe.progress >= 1) {
        this.incomingAxes.splice(i, 1);
        const event = this.resolveIncomingAxeHit(axe);
        corridor?.contact(false);
        event.hitSource = 'axe';
        if (axe.tacticalAttack && this.tactical) {
          event.laneSide ??= relativeSide(axe.tacticalAttack.center - this.tactical.position);
          event.strikeHeight = 'mid';
        }
        events.push(event);
      }
    }

    if (contact && this.hp <= 0 && this.interaction === contact) {
      this.interaction = undefined;
      this.playerAction.exitInteraction(this.elapsedMs);
    }
    this.checkVictory();
    return events;
  }

  private recordInjury(
    source: string,
    dmg: number,
    note: string,
    laneSide: 'left' | 'center' | 'right' = 'center',
  ): void {
    this.stats.injuries.push({
      timeSec: Number((this.elapsedMs / 1000).toFixed(1)),
      source,
      dmg,
      note,
      laneSide,
    });
  }

  private tryConsumeShieldOrWard(sourceLabel: string, dmg: number): ArenaEvent | null {
    // One-shot shield absorbs >=20 unblocked hit and is consumed from the grid case
    const shieldInst = this.board.placed.find((i) => i.id === 'one_shot_shield');
    if (shieldInst && dmg >= 20) {
      this.board.placed = this.board.placed.filter((i) => i.uid !== shieldInst.uid);
      this.board.rebuildOccupancy();
      this.shieldConsumed = true;
      this.recordModTrigger('一次性护盾');
      this.pushLog(`一次性护盾吸收 ${sourceLabel} −${dmg}`);
      return {
        kind: 'block',
        label: '一次性护盾吸收!',
        color: '#c084fc',
        big: true,
      };
    }

    const hasWard = this.hasCore('sls_pistol', 'ward') || this.hasCore('m870_shotgun', 'ward');
    if (hasWard && this.shieldReadyMs <= 0) {
      this.shieldReadyMs = 8500;
      this.recordModTrigger('护盾机芯');
      this.pushLog(`护盾机芯抵挡 ${sourceLabel}`);
      return { kind: 'block', label: '护盾吸收!', color: '#c084fc', big: true };
    }
    return null;
  }

  private defense(mark: ArenaEnemy['defended']) {
    if (!this.tactical || mark === 'perfect') return mark;
    return this.tactical.guardHeld && (this.knife > 0 || this.unarmed) ? 'normal' : null;
  }

  // A marked parry is only a timing decision. Spend once, after reach and avoidance,
  // since another contact in this frame may already have consumed the budget.
  private payDefense(def: ArenaEnemy['defended']) {
    if (!def) return null;
    if (!this.tactical) {
      if (def === 'perfect') {
        if (!this.canAffordParry) return null;
        this.stamina = Math.min(this.maxStamina, this.stamina + this.perfectDefenseStaminaRefund);
      }
      return def;
    }
    const cost = def === 'perfect' ? MELEE.parry : MELEE.block;
    if (this.stamina < cost) {
      this.warnMelee('体力不足 · 防御失败');
      return null;
    }
    if (def === 'perfect' && !this.canAffordParry) return null;
    this.stamina -= cost;
    this.meleeNotice = undefined;
    return def;
  }

  private blockUnarmed(enemyUid: string, damage: number, source: string, laneSide: ArenaEvent['laneSide']): ArenaEvent {
    const dmg = this.takeGuardDamage(damage, source, laneSide);
    this.stats.blocks++;
    return { kind: 'block', enemyUid, dmg, label: `徒手格挡 −${dmg}`, color: '#fdba74', laneSide, sfx: 'block' };
  }

  private takeGuardDamage(damage: number, source: string, side: ArenaEvent['laneSide'], perfect = false) {
    const u = this.realtime?.unarmed;
    const ratio = u ? (perfect ? u.parryChipRatio : u.blockChipRatio) : (perfect ? .15 : .5);
    const chip = Math.ceil(damage * ratio);
    this.hp = Math.max(0, this.hp - chip);
    this.stats.damageTaken += chip;
    this.recordInjury(source, chip, perfect ? '徒手精防残伤' : '徒手格挡残伤', side);
    if (!this.hp) this.outcome = 'defeated';
    return chip;
  }

  private resolveIncomingAxeHit(axe: ArenaIncomingAxe): ArenaEvent {
    // In cover the actual head height has already been tested, including low crates.
    const attack = this.corridor?.shelter && axe.flight && axe.tacticalAttack
      ? {...axe.tacticalAttack, height:'mid' as const} : axe.tacticalAttack;
    const avoided = this.resolveTacticalAvoidance(attack, axe.enemyUid);
    if (avoided) return avoided;
    const damage = this.healthDamage(Math.ceil(axe.damage * (axe.tacticalAttack && this.tactical ? this.tactical.damageMultiplier(axe.tacticalAttack) : 1)));
    const def = this.payDefense(this.defense(axe.defended));
    const perfectCost = this.getGuardKnifeCost(true);
    const blockCost = this.getGuardKnifeCost(false);
    const laneSide = this.tactical && axe.sourceLane !== undefined
      ? this.attackSide(axe.sourceLane, axe.flight && this.corridor ? axe.flight.z - this.corridor.z : axe.startDist)
      : this.getEnemyLaneSide(axe.enemyUid);
    if (def === 'perfect') {
      if (!this.unarmed && this.meleeSpec.kind === 'knife' && this.hasCore('combat_knife', 'durable_grip')) {
        this.recordModTrigger('耐用刀柄');
      }
      const chip = this.unarmed ? this.takeGuardDamage(damage, `${axe.enemyUid} 飞斧`, laneSide, true) : 0;
      this.knife = Math.max(0, this.knife - perfectCost);
      this.stats.parries++;
      this.openCounterWindow(axe.enemyUid);
      this.pushLog(`完美弹开飞斧 (${axe.enemyUid})`);
      return {
        kind: 'parry',
        enemyUid: axe.enemyUid,
        ...(this.meleeFeatures.directionalImpact && { laneSide }),
        label: chip ? `徒手精防 −${chip}` : '弹开飞斧!',
        dmg: chip,
        color: '#fef08a',
        big: true,
        isCrit: true,
        focusBoost: true,
        staminaDelta: this.tactical ? -MELEE.parry : this.perfectDefenseStaminaRefund,
      };
    }
    if (def === 'normal') {
      this.staggerGuard();
      if(this.fieldEquipment&&!this.unarmed)this.firstGuardSpent=true;
      if (this.unarmed) return this.blockUnarmed(axe.enemyUid, damage, `${axe.enemyUid} 飞斧`, laneSide);
      const hasDurable = this.meleeSpec.kind === 'knife' && this.hasCore('combat_knife', 'durable_grip');
      if (hasDurable) this.recordModTrigger('耐用刀柄');
      const chip = Math.ceil(damage * (this.knife >= blockCost ? 0.3 : 0.65));
      if (this.knife >= blockCost) this.knife = Math.max(0, this.knife - blockCost);
      else this.knife = 0;
      this.stats.blocks++;
      this.hp = Math.max(0, this.hp - chip);
      this.stats.damageTaken += chip;
      this.recordInjury(`${axe.enemyUid} 飞斧`, chip, '普通格挡残伤', laneSide);
      if (this.hp <= 0) this.outcome = 'defeated';
      return {
        kind: 'block',
        enemyUid: axe.enemyUid,
        dmg: chip,
        label: `挡斧 −${chip}`,
        color: '#e2e8f0',
        laneSide,
      };
    }

    const shielded = this.tryConsumeShieldOrWard(`${axe.enemyUid} 飞斧`, damage);
    if (shielded) return { ...shielded, enemyUid: axe.enemyUid };

    this.hp = Math.max(0, this.hp - damage);
    this.stats.damageTaken += damage;
    this.recordInjury(`${axe.enemyUid} 飞斧`, damage, '未格挡或未击落', laneSide);
    if (this.hp <= 0) this.outcome = 'defeated';
    this.pushLog(`被飞斧命中 −${damage} HP`);
    return {
      kind: 'hurt',
      enemyUid: axe.enemyUid,
      dmg: damage,
      label: `飞斧 −${damage}`,
      color: '#f87171',
      big: true,
      laneSide,
    };
  }

  private resolveEnemyAttack(foe: ArenaEnemy): ArenaEvent {
    const grabContact = !!this.corridor && foe.tacticalAttack?.isGrab;
    if (!grabContact && this.tactical && this.playerInvulnMs > 0) {
      foe.tacticalAttack = undefined;
      foe.defended = null;
      return { kind: 'safe', label: '无敌闪过', enemyUid: foe.uid, color: '#a7e6d4' };
    }
    const attack = foe.tacticalAttack;
    const rawDef = this.defense(foe.defended);
    const guard = this.tactical && attack?.isGrab && (grabContact || rawDef === 'normal') ? null : rawDef;
    foe.defended = null;
    foe.tacticalAttack = undefined;
    const armed = !attack?.isGrab && !attack?.pursuit && this.enemyMelee(foe);
    const move = attack?.windupKind === 'heavy' ? 'heavy' : 'light';
    // Enemy lunges retain their own reach at the end of the approach.
    const lunge = armed && armed.kind === 'knife' ? (move === 'heavy' ? 2.95 : 2.75) : armed && armed[move].reach;
    const swing = this.meleeDuel ? duelSwing(attack) : undefined;
    const reach = foe.revival?.phase === 'risen' && attack?.height === 'low' ? foe.revival.rule.sweep.reach :
      swing?.reach ?? (lunge ? 1.12 * lunge / AXE[move].reach : 1.12);
    const tooFar = this.corridor
      ? Math.hypot(foe.distance, (foe.lanePosition ?? 0) - this.corridor.x) > reach ||
        !this.corridor.reachable(foe)
      : foe.distance > foe.spec.range + 1e-6;
    if (this.tactical && attack && tooFar) {
      this.stats.safeAvoids++;
      foe.recoveryMs = 520;
      foe.aiState = 'recovery';
      const label = attack.retaliation && attack.isGrab ? '冲抓扑空' : '挥空 · 可反击';
      return { kind: 'safe', label, enemyUid: foe.uid, color: '#a7e6d4',
        ...(this.realtime ? { meleeMiss: 'enemy-whiff' as const } : {}) };
    }
    const avoided = this.resolveTacticalAvoidance(attack, foe.uid);
    if (avoided) {
      if (this.tactical) {
        if (grabContact && this.corridor?.room) {
          // A confirmed grab can only miss by ducking, including a pre-emptive crouch.
          foe.grabMissMs = GRAB.missMs;
          foe.restMs = Math.max(0, foe.restMs - GRAB.missMs);
          avoided.label = '蹲躲成功 · 抓抱扑空';
        } else foe.recoveryMs = 520;
        foe.aiState = 'recovery';
      }
      return avoided;
    }
    const damageMultiplier = attack && this.tactical ? this.tactical.damageMultiplier(attack) : 1;
    const damage = this.healthDamage(Math.ceil(foe.spec.damage * damageMultiplier * (swing?.damage ?? 1)));
    const perfectCost = this.getGuardKnifeCost(true);
    const blockCost = this.getGuardKnifeCost(false);
    const laneSide = this.getEnemyLaneSide(foe.uid);

    const def = this.payDefense(guard);
    if (def === 'perfect') {
      if (!this.unarmed && this.meleeSpec.kind === 'knife' && this.hasCore('combat_knife', 'durable_grip')) {
        this.recordModTrigger('耐用刀柄');
      }
      const chip = this.unarmed ? this.takeGuardDamage(damage, `${foe.uid} ${foe.spec.name}`, laneSide, true) : 0;
      this.knife = Math.max(0, this.knife - perfectCost);
      this.stats.parries++;
      this.openCounterWindow(foe.uid);
      if (!foe.spec.ranged) {
        if (this.tactical && (this.corridor || !foe.spec.elite)) {
          foe.stance = 0;
        } else {
          const lossRatio = foe.spec.elite ? 0.6 : 0.85;
          const loss = Math.ceil(foe.spec.maxStance * lossRatio);
          foe.stance = Math.max(0, foe.stance - loss);
        }
        if (foe.stance <= 0) {
          foe.downMs = this.tactical ? 2800 : 3000;
          foe.stance = foe.spec.maxStance;
          if (this.tactical) {
            foe.staggerKind = 'face';
            foe.aiState = 'stagger';
            if (!this.corridor) foe.distance = Math.max(foe.distance, 2.35);
          }
        }
      }
      if (this.tactical) {
        foe.parriedMs = 320;
        foe.swayVel = -6;
      }
      this.pushLog(`完美弹反 ${foe.uid}`);
      return {
        kind: 'parry',
        enemyUid: foe.uid,
        ...(this.meleeFeatures.directionalImpact && { laneSide }),
        label: chip ? `徒手精防 −${chip}` : foe.spec.ranged ? '弹开飞斧!' : '完美弹反!',
        dmg: chip,
        color: '#fef08a',
        big: true,
        isCrit: true,
        focusBoost: true,
        staminaDelta: this.tactical ? -MELEE.parry : this.perfectDefenseStaminaRefund,
        sfx: 'parry',
      };
    }

    if (def === 'normal') {
      this.staggerGuard();
      if(this.fieldEquipment&&!this.unarmed)this.firstGuardSpent=true;
      if (this.unarmed) return this.blockUnarmed(foe.uid, damage, `${foe.uid} ${foe.spec.name}`, laneSide);
      const hasDurable = this.meleeSpec.kind === 'knife' && this.hasCore('combat_knife', 'durable_grip');
      if (hasDurable) this.recordModTrigger('耐用刀柄');
      const fullBlock = !this.tactical || this.knife >= blockCost;
      if (this.tactical && fullBlock) {
        this.knife = Math.max(0, this.knife - blockCost);
        if (!this.corridor) foe.distance = Math.max(foe.distance, 2.3);
        foe.recoveryMs = 450;
        foe.aiState = 'recovery';
        this.stats.blocks++;
        this.pushLog(`小刀招架 ${foe.uid} (−${blockCost} 刀耐久)`);
        return {
          kind: 'block',
          enemyUid: foe.uid,
          dmg: 0,
          label: `架刀 −${blockCost}耐久`,
          color: '#e2e8f0',
          laneSide,
          sfx: 'block',
        };
      }
      const chip = Math.ceil(damage * (this.tactical ? 0.5 : this.knife >= blockCost ? 0.3 : 0.65));
      if (this.knife >= blockCost) this.knife = Math.max(0, this.knife - blockCost);
      else this.knife = 0;
      this.stats.blocks++;
      this.hp = Math.max(0, this.hp - chip);
      this.stats.damageTaken += chip;
      this.recordInjury(`${foe.uid} ${foe.spec.name}`, chip, '普通格挡残伤', laneSide);
      if (this.hp <= 0) this.outcome = 'defeated';
      return {
        kind: 'block',
        enemyUid: foe.uid,
        dmg: chip,
        label: `格挡 −${chip}`,
        color: '#e2e8f0',
        laneSide,
        sfx: 'block',
      };
    }

    // A successful grab pins both hands until the struggle bar is full.
    if (this.tactical && attack?.isGrab) {
      if (this.corridor) this.interaction = {kind:'grab', foe, start:foe.distance, ms:0, duration:GRAB.latchMs};
      if (this.isUnified) this.playerAction.enterInteraction('grab', GRAB.latchMs, this.elapsedMs);
      this.grabbedByUid = foe.uid;
      this.cancelMeleeCharge();
      this.grabTickMs = 0;
      this.struggleCount = 0;
      this.struggleProgress = 0;
      this.tactical.direction = this.tactical.dashRemaining = 0;
      this.releaseGuard();
      foe.aiState = 'grabbing';
      this.pushLog(`${foe.uid} 扑抓命中！连按 [F] 填满挣脱条`);
      return {
        kind: 'hurt',
        enemyUid: foe.uid,
        dmg: 0,
        label: '被抓！连按 F 挣脱',
        color: '#fb923c',
        big: true,
        laneSide,
        sfx: 'grab',
      };
    }

    const shielded = this.tryConsumeShieldOrWard(`${foe.uid} ${foe.spec.name}`, damage);
    if (shielded) return { ...shielded, enemyUid: foe.uid };

    this.hp = Math.max(0, this.hp - damage);
    this.stats.damageTaken += damage;
    this.recordInjury(`${foe.uid} ${foe.spec.name}`, damage, '未防御近战命中', laneSide);
    if (this.hp <= 0) this.outcome = 'defeated';
    this.pushLog(`${foe.uid} 命中 −${damage} HP`);
    return {
      kind: 'hurt',
      enemyUid: foe.uid,
      dmg: damage,
      label: `受击 −${damage}`,
      color: '#f87171',
      big: true,
      laneSide,
      sfx: 'hurt',
    };
  }

  buildBattleReport(): ArenaBattleReport {
    const remainingAmmo: Record<string, number> = {};
    if (this.ammoMode === 'grid') {
      remainingAmmo['9mm'] = this.countGridAmmo('pistol_round');
      remainingAmmo['12G'] = this.countGridAmmo('shell_round');
      remainingAmmo['AP'] = this.countGridAmmo('heavy_round');
    } else {
      for (const [k, v] of Object.entries(this.ammoPools)) {
        remainingAmmo[k] = v.mag + v.reserve;
      }
    }

    const report = buildArenaBattleReport({
      outcome: this.outcome,
      elapsedMs: this.elapsedMs,
      mutator: this.mutator,
      slots: this.slots,
      activeModLinks: this.activeModLinks,
      stats: this.stats,
      remainingAmmo,
      hp: this.hp,
      knife: this.knifeReserve,
      shieldConsumed: this.shieldConsumed,
    });
    if (this.corridor?.room && this.outcome === 'evacuated') {
      report.remainingEnemies = this.livingEnemies.map(e => ({
        uid: e.uid, specId: e.spec.id, hp: e.hp, shieldHp: e.shieldHp,
        limbHits: { hand: e.limbHits?.hand ?? 0, legs: e.limbHits?.legs ?? 0 },
      }));
    }
    return report;
  }

  private checkVictory(): void {
    let resolving = false;
    for (const foe of this.enemies) {
      if (foe.hp <= 0 && (foe.chargeMs || foe.tacticalAttack)) {
        cancelEnemyWindup(foe, this.timeline, this.elapsedMs, 'dead');
      }
      if (foe.hp <= 0 && foe.revival && !this.outcome) {
        const pending = settleFall(foe, this.elapsedMs, this.rng,
          this.rpgCombatMode ? RPG_COMBAT_PACING.enemyHpMult : 1, this.corridor?.x);
        if (foe.hp > 0) this.baseEnemyMaxHp.set(foe.uid, foe.revival.rule.next.maxHp);
        resolving ||= pending;
      }
    }
    if (this.corridor?.yard || this.interaction) return;
    if (this.grabbedByUid && !this.enemies.some(e => e.uid === this.grabbedByUid && e.hp > 0)) this.clearGrab();
    if (resolving) return;
    if (!this.outcome && this.enemies.length > 0 && this.enemies.every((e) => e.hp <= 0)) {
      if (this.corridor?.room) {
        if (this.corridor.cleared) return;
        this.corridor.clearRoom();
        this.pushLog('威胁已清除 · 从任一端离开');
      } else {
        this.outcome = 'victory';
        this.pushLog('威胁已清除');
      }
    }
  }
}

/**
 * Compatibility subclass preserved for /re4-arena & existing unit tests.
 */
export class Re4ArenaEngine extends FpsArenaEngine {
  constructor(
    catalog: GridCaseCatalog,
    waveKey: ArenaWaveKey = 'mixed',
    weaponPack: ArenaWeaponPack = 'rpd_case',
  ) {
    super(catalog, {
      waveKey,
      weaponPack,
      ammoMode: 'pool',
      usePlacedWeaponsOnly: false,
    });
  }
}
