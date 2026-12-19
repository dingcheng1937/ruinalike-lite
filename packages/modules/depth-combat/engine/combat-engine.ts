import { ShoulderAim } from './shoulder-aim.ts';
import { CONTACT_PHASE, meleeContactReached, phase } from './attack-motion.ts';
import { partAt } from './aim.ts';
import type {
  DepthCoverDef,
  DepthEnemyAnchor,
  DepthEnemyArchetypeDef,
  DepthWeaponDef,
  DepthWeaponId,
} from '../../../schema/combat.ts';
import type { CombatCollisionCatalog } from '../../../schema/combat-frame.ts';
import { findFrameCollision, isFrameOccluded, rayHitsWall, resolveFrameHit } from './collision.ts';
import { appendDebugEvent } from './debug.ts';
import { resolveCombatPose } from './pose.ts';
import { exportCombatResult } from './result.ts';
import type { WeaponModMap } from '../../grid-case/engine/case-board.ts';
import {
  DEFAULT_ENEMY_ARCHETYPES,
  DEFAULT_HITBOXES,
  DEFAULT_INITIAL_WAVE,
  DEFAULT_WEAPONS,
  DEPTH_TIERS,
  getDepthTier,
  getEnemyCoverRect,
  getEnemyScreenRect,
  getPartScreenRect,
  KNIFE_SPEC,
  MELEE_SPEC,
  PART_MULTIPLIERS,
  resolveTuning,
  VIEWPORT,
  type BodyPartName,
  type ResolvedDepthTuning,
} from './config.ts';

export type * from './combat-types.ts';
import type {
  PlayerFacing,
  PlayerCombatState,
  CombatSceneState,
  MatchStatus,
  CombatRailTarget,
  WeaponAmmoState,
  CombatMedicalItem,
  CombatEffect,
  Barrier,
  CombatProjectile,
  CombatEnemy,
  CombatLogItem,
  CombatDebugEvent,
  DepthCombatStats,
  DepthCombatResult,
  DepthCombatInitOptions,
} from './combat-types.ts';

function hashSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createMulberry32(seedStr: string): () => number {
  let a = hashSeed(seedStr) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class DepthCombatEngine {
  tuning: ResolvedDepthTuning;
  weaponsCatalog: Record<DepthWeaponId, DepthWeaponDef>;
  archetypes: Record<string, DepthEnemyArchetypeDef>;
  collisionCatalog?: CombatCollisionCatalog;
  weaponMods: Partial<WeaponModMap>;
  canEvacuate: boolean;
  medicalItems: CombatMedicalItem[];
  inventoryDelta: Record<string, number>;
  logs: CombatLogItem[];
  debugEvents: CombatDebugEvent[] = [];
  viewNoiseX = 0;
  viewNoiseY = 0;
  private viewRng: () => number;

  time: number;
  hitstop: number;
  screenShake: number;
  hitMarker: number;
  matchStatus: MatchStatus;

  sceneState: CombatSceneState;
  railDuration: number;
  railElapsed: number;
  railPrompt: string;
  railTargets: CombatRailTarget[];
  latchedEnemyUid: string | null;

  activeAttackTokenUid: string | null;
  attackTokenCooldown: number;

  player: {
    hp: number;
    maxHp: number;
    facing: PlayerFacing;
    state: PlayerCombatState;
    stateTimer: number;
    turnSwapped: boolean;
    weaponId: DepthWeaponId;
    availableWeapons: DepthWeaponId[];
    weapons: Record<DepthWeaponId, WeaponAmmoState>;
    focus: number;
    recoilOffsetY: number;
    knifeDurability: number;
    guardPressTime: number;
    invulnTimer: number;
    meleeTargetUid: string | null;
    meleeImpacted: boolean;
    evacProgress: number;
    isRetreating: boolean;
  };

  input: {
    aimHeld: boolean;
    guardHeld: boolean;
    retreatHeld: boolean;
    mouseX: number;
    mouseY: number;
    lastMouseX: number;
    lastMouseY: number;
    bufferedAction: { type: 'FIRE' | 'MELEE' | 'RELOAD' | 'TURN' | 'GUARD'; expireAt: number } | null;
  };

  enemies: CombatEnemy[];
  projectiles: CombatProjectile[];
  effects: CombatEffect[];
  stats: DepthCombatStats;
  private uidCounter: number;
  private nextRand: () => number;
  private firstLegStaggerUsed = false;
  private initialOptions: DepthCombatInitOptions;

  leftHeld = false;
  rightHeld = false;
  x = 0;
  dodgeTime = 0;
  cooldown = 0;
  perfect = 0;
  dashDirection = 0;
  covers: Barrier[] = [];
  portable = false;
  throws = 0;

  get terrain() { return this.initialOptions.tactical?.terrain ?? 'normal'; }
  cameraX = 0.62;
  stride = 0;
  get shoulder() { return this.cameraX - this.x; }
  readonly aimView?: ShoulderAim;
  get sighted() {
    return this.input.aimHeld && ['IDLE_READY', 'AIMING', 'FIRE_RECOVERY'].includes(this.player.state);
  }

  screenRect(enemy: CombatEnemy) {
    const arch = this.getArchetype(enemy.archetypeId);
    // During the swing, close the last gap towards the locked strike position.
    // Use the same pose for rendering and picking, without changing encounter depth.
    if (this.aimView && !arch.isRanged && enemy.worldX !== undefined &&
        (enemy.state === 'ATTACK_ACTIVE' || enemy.state === 'ATTACK_RECOVERY')) {
      const progress = enemy.state === 'ATTACK_ACTIVE'
        ? Math.min(1, phase(enemy.stateTimer, arch.activeDuration) / CONTACT_PHASE)
        : Math.min(1, enemy.stateTimer / arch.recoveryDuration);
      const reach = progress * progress * (3 - 2 * progress);
      const rect = getEnemyScreenRect({ ...enemy, depth: enemy.depth * (1 - 0.93 * reach),
        worldX: enemy.worldX - 0.38 * reach }, arch);
      return this.aimView.project(rect);
    }
    const rect = getEnemyScreenRect(enemy, arch);
    return this.aimView?.project(rect) ?? rect;
  }
  get lane() { return Math.round(this.x / 1.5) * 1.5; }
  coverAt(x: number) {
    return this.covers.find(c => c.hp > 0 && Math.abs(c.x - x) <= 0.61);
  }
  get hidden() {
    return this.sceneState === "COMBAT_LOCK" && this.player.facing === 'FRONT' && (!this.input.aimHeld || this.player.state === 'RELOADING') &&
      this.player.state !== 'FIRE_RECOVERY' && !this.dodgeTime && !!this.coverAt(this.x);
  }
  deployCover() {
    if (!this.portable || this.coverAt(this.lane) || this.player.facing !== 'FRONT' ||
        this.sceneState !== 'COMBAT_LOCK' || this.dodgeTime) return;
    this.covers.push({ x: this.lane, kind: 'portable', max: 80, hp: 80 });
    this.portable = false;
    this.inventoryDelta.portable_barrier = -1;
    this.log('部署', '已架设折叠路障');
  }
  dodge() {
    const dir = Number(this.rightHeld) - Number(this.leftHeld);
    const p = this.player;
    if (!dir || this.cooldown || p.facing !== 'FRONT' || this.x * dir >= 1.99 ||
        !['IDLE_READY','AIMING','GUARDING','RELOADING','FIRE_RECOVERY'].includes(p.state)) return;
    this.dashDirection = dir;
    this.dodgeTime = 0.5;
    this.cooldown = 1.4;
    this.input.bufferedAction = null;
    p.focus = 0;
    p.state = 'IDLE_READY';
    p.invulnTimer = Math.max(0.28, p.invulnTimer);
  }
  private evade() {
    if (this.dodgeTime > 0.38) {
      this.perfect = 1.2;
      this.addFloatText(480, 310, '极限闪避 · 稳瞄', '#ffdf80');
    }
  }
  private moveSide(dt: number) {
    const dash = Math.min(dt, Math.max(0, this.dodgeTime - 0.22));
    const before = this.x;
    const walk = !['MELEE_EXECUTION','HITSTUN','TURNING_180'].includes(this.player.state) && this.player.facing === 'FRONT' && !this.dodgeTime
      ? (Number(this.rightHeld) - Number(this.leftHeld)) * (this.input.aimHeld ? 1.2 : 2.8) : 0;
    this.x = Math.max(-2, Math.min(2, this.x + walk * dt + dash * this.dashDirection * 1.8 / 0.28));
    this.dodgeTime = Math.max(0, this.dodgeTime - dt);
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.perfect = Math.max(0, this.perfect - dt);
    this.stride += Math.abs(this.x - before) * 6;
    const ideal = Math.min(2.26, this.x + .62);
    const follow = this.cameraX + (ideal - this.cameraX) * (1 - Math.exp(-12 * dt));
    this.cameraX = Math.max(this.x + .18, Math.min(this.x + .94, follow));
    if (this.initialOptions.tactical) {
      for (const e of this.enemies) e.cameraX = this.cameraX;
    }
  }
  private breakCover(c: Barrier, amount: number) {
    c.hp = Math.max(0, c.hp - amount);
    this.addFloatText(this.coverScreenX(c), 365, '掩体受击 · −' + amount, '#a1f5e0');
    this.addEffect('spark', {x:this.coverScreenX(c), y:390, duration:.22, color:'#ffcb74'});
    if (c.hp) return;
    this.stats.coversDestroyed++;
    this.log('破损', '掩体已毁，后续攻击将失去遮挡。', 'warn');
    if (c.kind === 'supply') this.player.weapons.pistol.reserve += 4;
    if (c.kind === 'trap') {
      for (const e of this.enemies) {
        if (e.state === 'DEAD' || Math.hypot((e.worldX ?? (e.slot - 2) * .75) - c.x, e.depth / 10 - 1.5) > 3.8) continue;
        this.releaseAttackTokenIfOwned(e.uid);
        this.knockDownEnemy(e, 22);
      }
    }
    this.addFloatText(480, 350, c.kind === 'supply' ? '物资箱 · 手枪弹 +4' :
      c.kind === 'trap' ? '电击 · 范围击倒' : '掩体破裂', '#ffb077');
  }

  constructor(opts: DepthCombatInitOptions = {}) {
    this.initialOptions = opts;
    this.tuning = resolveTuning(opts.tuning);
    this.aimView = opts.shoulderAim ? new ShoulderAim(this.tuning) : undefined;
    this.weaponsCatalog = {
      pistol: opts.weapons?.pistol ?? DEFAULT_WEAPONS.pistol,
      shotgun: opts.weapons?.shotgun ?? DEFAULT_WEAPONS.shotgun,
    };
    this.archetypes = {
      ...DEFAULT_ENEMY_ARCHETYPES,
      ...opts.archetypes,
    };
    this.collisionCatalog = opts.collisionCatalog;
    for (const [id, arch] of Object.entries(this.archetypes)) {
      this.archetypes[id] = { ...arch, maxHp: Math.round(arch.maxHp * this.tuning.enemyHpScale) };
    }
    this.weaponMods = opts.weaponMods ?? {};
    this.canEvacuate = opts.canEvacuate ?? true;
    this.medicalItems = (opts.medicalItems ?? []).map((m) => ({ ...m }));
    this.inventoryDelta = {};
    const tac = opts.tactical;
    this.portable = !!tac?.portable;
    const rng = createMulberry32((opts.seed ?? 'lab') + '-cover');
    const slots = [-1.5, 0, 1.5];
    const count = !tac || tac.terrain === 'open' ? 0 : tac?.terrain === 'volatile' ? 2 : 1 + Math.floor(rng() * 2);
    this.covers = tac?.covers?.map(c => ({ ...c })) ?? Array.from({ length: count }, (_, index): Barrier => {
      const slot = tac?.startingCover && !index ? 1 : Math.floor(rng() * slots.length);
      const x = slots.splice(slot, 1)[0];
      const kind = tac?.terrain === 'volatile' ? 'trap' : tac?.terrain === 'fortified' ? 'steel' :
        (['steel','supply','trap'] as const)[Math.floor(rng() * 3)];
      const hp = kind === 'steel' ? 90 : kind === 'trap' ? 30 : 45;
      return { x, kind, hp, max: hp };
    });
    this.logs = [];
    this.uidCounter = 1;
    this.nextRand = createMulberry32(opts.seed ?? 'depth-combat-v3');
    this.viewRng = createMulberry32(`${opts.seed ?? 'depth-combat-v3'}-view`);
    this.viewNoiseX = this.viewRng() - 0.5;
    this.viewNoiseY = this.viewRng() - 0.5;
    this.time = 0;
    this.hitstop = 0;
    this.screenShake = 0;
    this.hitMarker = 0;
    this.matchStatus = 'PLAYING';
    this.sceneState = 'COMBAT_LOCK';
    this.railDuration = 0;
    this.railElapsed = 0;
    this.railPrompt = '';
    this.railTargets = [];
    this.latchedEnemyUid = null;
    this.activeAttackTokenUid = null;
    this.attackTokenCooldown = 0;

    const rs = opts.runState;
    const maxHp = rs?.maxHp ?? 100;
    const pistolMod = this.weaponMods.pistol;
    const shotgunMod = this.weaponMods.shotgun;
    const pistolSpec = this.weaponsCatalog.pistol;
    const shotgunSpec = this.weaponsCatalog.shotgun;
    const avail: DepthWeaponId[] =
      rs?.availableWeapons && rs.availableWeapons.length > 0
        ? [...rs.availableWeapons]
        : ['pistol', 'shotgun'];

    this.player = {
      hp: Math.max(1, Math.min(maxHp, rs?.hp ?? maxHp)),
      maxHp,
      facing: 'FRONT',
      state: 'IDLE_READY',
      stateTimer: 0,
      turnSwapped: false,
      weaponId: avail[0],
      availableWeapons: avail,
      weapons: {
        pistol: {
          mag: rs?.ammo?.pistol?.mag ?? pistolSpec.magSize + (pistolMod?.magBonus ?? 0),
          reserve: rs?.ammo?.pistol?.reserve ?? pistolSpec.startReserve,
        },
        shotgun: {
          mag: rs?.ammo?.shotgun?.mag ?? shotgunSpec.magSize + (shotgunMod?.magBonus ?? 0),
          reserve: rs?.ammo?.shotgun?.reserve ?? shotgunSpec.startReserve,
        },
      },
      focus: 0,
      recoilOffsetY: 0,
      knifeDurability: rs?.knifeDurability ?? KNIFE_SPEC.maxDurability,
      guardPressTime: -99,
      invulnTimer: 0,
      meleeTargetUid: null,
      meleeImpacted: false,
      evacProgress: 0,
      isRetreating: false,
    };

    // Removing an extended magazine must not destroy or duplicate loaded rounds.
    for (const id of ['pistol', 'shotgun'] as const) {
      const ammo = this.player.weapons[id];
      const excess = Math.max(0, ammo.mag - this.getWeaponSpec(id).magSize);
      ammo.mag -= excess;
      ammo.reserve += excess;
    }

    this.input = {
      aimHeld: false,
      guardHeld: false,
      retreatHeld: false,
      mouseX: VIEWPORT.width * 0.5,
      mouseY: VIEWPORT.height * (this.aimView ? 0.5 : 0.45),
      lastMouseX: VIEWPORT.width * 0.5,
      lastMouseY: VIEWPORT.height * 0.45,
      bufferedAction: null,
    };

    this.enemies = [];
    this.projectiles = [];
    this.effects = [];
    this.stats = {
      shotsFired: 0,
      shotsHit: 0,
      weakpointHits: 0,
      staggers: 0,
      parries: 0,
      blocks: 0,
      meleeExecutions: 0,
      axesShotDown: 0,
      kills: 0,
      damageTaken: 0,
      healsUsed: 0,
      railTargetsHit: 0,
      coversDestroyed: 0,
      bossCancels: 0,
      latchersCleared: 0,
      pistolShots: 0,
      shotgunShots: 0,
      knifeSpent: 0,
      evacuated: false,
    };

    this.deployEncounterWave();
    this.initRailIntro();
  }

  private initRailIntro(): void {
    const snap = this.initialOptions.enemiesSnapshot;
    const intro = this.initialOptions.railIntro;
    if (!intro || (snap && snap.length > 0)) {
      this.sceneState = 'COMBAT_LOCK';
      return;
    }
    this.sceneState = 'RAIL_MOVE';
    this.railDuration = intro.durationSec;
    this.railElapsed = 0;
    this.railPrompt = intro.prompt ?? '走廊推进中 · 快枪击碎闪光补给！';
    this.railTargets = intro.targets.map((t) => ({
      ...t,
      destroyed: false,
      screenX: t.xNorm * VIEWPORT.width,
      screenY: t.yNorm * VIEWPORT.height,
      radius: 30,
    }));
    this.log('推进', this.railPrompt, 'info');
  }

  reset(newOpts?: DepthCombatInitOptions): void {
    const merged = newOpts ?? this.initialOptions;
    const fresh = new DepthCombatEngine(merged);
    Object.assign(this, fresh);
  }

  private deployEncounterWave(): void {
    const snap = this.initialOptions.enemiesSnapshot;
    if (snap && snap.length > 0) {
      for (const s of snap) {
        if (s.hp <= 0) continue;
        // Prevent instant spawn-kill overlap on re-entry after evacuation.
        const safeDepth = Math.max(s.depth, 52);
        this.spawnEnemy(s.archetypeId, s.slot, safeDepth, s.hp, s.uid, {
          anchor: s.anchor,
          crippledLegs: s.crippledLegs,
          disarmed: s.disarmed,
        });
      }
      this.log('接敌', `残余敌群再度逼近（保留先前损伤）`, 'warn');
      return;
    }

    const wave = this.initialOptions.wave ?? DEFAULT_INITIAL_WAVE;
    for (const unit of wave) {
      this.spawnEnemy(unit.archetypeId, unit.slot, unit.depth, undefined, undefined, {
        anchor: unit.anchor,
        cover: unit.cover,
      });
    }
    this.log('接敌', `遭遇 ${this.enemies.length} 名敌对目标`, 'info');
  }

  log(tag: string, text: string, tone = 'info'): void {
    this.logs.unshift({
      time: this.time.toFixed(1),
      tag,
      text,
      tone,
    });
    if (this.logs.length > 16) this.logs.pop();
  }

  private recordDebugEvent(event: Omit<CombatDebugEvent, 'time'>): void {
    appendDebugEvent(this.debugEvents, event, this.time);
  }

  getArchetype(id: string): DepthEnemyArchetypeDef {
    return this.archetypes[id] ?? DEFAULT_ENEMY_ARCHETYPES.infected;
  }

  getHitboxes(arch: DepthEnemyArchetypeDef): Record<BodyPartName, { x: number; y: number; w: number; h: number }> {
    return arch.hitboxes ?? DEFAULT_HITBOXES;
  }

  spawnEnemy(
    archetypeId: string,
    preferredSlot: number,
    depth: number,
    initialHp?: number,
    fixedUid?: string,
    extra?: {
      anchor?: DepthEnemyAnchor;
      cover?: DepthCoverDef;
      crippledLegs?: boolean;
      disarmed?: boolean;
    },
  ): void {
    const arch = this.getArchetype(archetypeId);
    const slot = this.reserveSlot(preferredSlot, depth, null);
    const hp = initialHp !== undefined ? Math.min(arch.maxHp, initialHp) : arch.maxHp;
    const anchor: DepthEnemyAnchor = extra?.anchor ?? arch.defaultAnchor ?? 'FLOOR';
    const coverHp = extra?.cover?.hp ?? 0;
    const peekIntervalSec = extra?.cover?.peekIntervalSec ?? 1.8;
    const peekDurationSec = extra?.cover?.peekDurationSec ?? 1.9;
    this.enemies.push({
      uid: fixedUid ?? `E${this.uidCounter++}`,
      archetypeId: arch.id,
      cameraX: this.initialOptions.tactical ? this.cameraX : undefined,
      worldX: this.initialOptions.tactical ?
        (anchor === 'LEFT_WALL' ? -2.22 : anchor === 'RIGHT_WALL' ? 2.22 : (slot - 2) * .95) : undefined,
      slot,
      depth,
      hp,
      maxHp: arch.maxHp,
      anchor,
      inCover: coverHp > 0,
      coverHp,
      coverMaxHp: coverHp,
      coverLabel: extra?.cover?.label ?? '走廊掩体',
      coverTimer: coverHp > 0 ? peekIntervalSec * 0.65 : 0,
      peekIntervalSec,
      peekDurationSec,
      crippledLegs: Boolean(extra?.crippledLegs),
      disarmed: Boolean(extra?.disarmed),
      isSpecialAttack: false,
      cancelGauge: 0,
      cancelGaugeMax: arch.cancelGaugeMax ?? 0,
      windupTotal: arch.windupDuration,
      latchTickTimer: 0,
      latchHitsRemaining: 3,
      poiseAccum: { HEAD: 0, LEGS: 0, WEAPON_ARM: 0 },
      lastHitTime: { HEAD: -99, LEGS: -99, WEAPON_ARM: -99 },
      state: 'APPROACH',
      stateTimer: 0,
      staggerImmuneTimer: 0,
      hitFlash: 0,
      lastHitPart: null,
      lastHitTimer: 0,
      walkPhase: this.nextRand() * Math.PI * 2,
      attackDealt: false,
      parryCueShown: false,
    });
  }

  reserveSlot(preferredSlot: number, depth: number, ignoreUid: string | null): number {
    const isOccupied = (s: number) =>
      this.enemies.some(
        (e) =>
          e.uid !== ignoreUid &&
          e.state !== 'DEAD' &&
          e.state !== 'KNOCKED_DOWN' &&
          e.slot === s &&
          Math.abs(e.depth - depth) < 11,
      );

    if (!isOccupied(preferredSlot)) return preferredSlot;
    for (let offset = 1; offset <= 4; offset++) {
      const left = preferredSlot - offset;
      const right = preferredSlot + offset;
      if (left >= 0 && !isOccupied(left)) return left;
      if (right <= 4 && !isOccupied(right)) return right;
    }
    return preferredSlot;
  }

  refillSupplies(): void {
    this.player.hp = this.player.maxHp;
    this.player.knifeDurability = KNIFE_SPEC.maxDurability;
    const pSpec = this.getWeaponSpec('pistol');
    const sSpec = this.getWeaponSpec('shotgun');
    this.player.weapons.pistol.mag = pSpec.magSize;
    this.player.weapons.pistol.reserve = pSpec.startReserve;
    this.player.weapons.shotgun.mag = sSpec.magSize;
    this.player.weapons.shotgun.reserve = sSpec.startReserve;
    this.log('补给', '已回满体力、弹药与小刀耐久', 'good');
  }

  getWeaponSpec(weaponId: DepthWeaponId): DepthWeaponDef {
    const base = this.weaponsCatalog[weaponId] ?? DEFAULT_WEAPONS[weaponId];
    const mod = this.weaponMods[weaponId];
    const baseSpread =
      weaponId === 'pistol' ? this.tuning.pistolBaseSpreadPx : base.baseSpreadPx;
    const spreadMult = mod?.spreadMult ?? 1;
    const reloadMult = mod?.reloadTimeMult ?? 1;
    const dmgMult = mod?.dmgMult ?? 1;
    const magBonus = mod?.magBonus ?? 0;

    return {
      ...base,
      dmg: Math.round(base.dmg * dmgMult),
      magSize: base.magSize + magBonus,
      reloadTime: Math.max(0.4, Number((base.reloadTime * reloadMult).toFixed(2))),
      baseSpreadPx: Math.max(2, Number((baseSpread * spreadMult).toFixed(2))),
      focusedSpreadPx: Math.max(1.5, Number((base.focusedSpreadPx * spreadMult).toFixed(2))),
    };
  }

  getActiveWeaponSpec(): DepthWeaponDef {
    return this.getWeaponSpec(this.player.weaponId);
  }

  getEffectiveFocusTimeSec(): number {
    const mod = this.weaponMods[this.player.weaponId];
    return Math.max(0.15, this.tuning.focusTimeSec * (mod?.focusTimeMult ?? 1));
  }

  getCurrentSpreadRadiusPx(): number {
    const spec = this.getActiveWeaponSpec();
    const f = this.player.focus;
    if (spec.pellets === 1 && f >= 0.96) return 0;
    return spec.baseSpreadPx + (spec.focusedSpreadPx - spec.baseSpreadPx) * f;
  }

  inMeleeReach(enemy: CombatEnemy) {
    const reach = this.initialOptions.meleeReach;
    return reach ? enemy.depth <= reach.depth && Math.abs((enemy.worldX ?? this.x) - this.x) <= reach.lateral
      : enemy.depth <= DEPTH_TIERS.MELEE_TRIGGER_MAX_DEPTH;
  }

  canParry(enemy: CombatEnemy) {
    const limit = this.initialOptions.meleeReach
      ? this.getArchetype(enemy.archetypeId).attackRangeDepth : DEPTH_TIERS.CLOSE_MAX + 6;
    return !enemy.isSpecialAttack && enemy.state === 'PARRY_WINDOW' && enemy.depth <= limit &&
      Math.abs((enemy.strikeX ?? this.x) - this.x) <= 0.9 && !this.coverAt(enemy.strikeX ?? this.x);
  }

  getMeleeCandidate(): CombatEnemy | null {
    if (this.player.facing !== 'FRONT') return null;
    const candidates = this.enemies.filter(
      (e) =>
        e.state !== 'DEAD' &&
        this.inMeleeReach(e) &&
        (e.state === 'STAGGER_HEAD' ||
          e.state === 'STAGGER_KNEE' ||
          e.state === 'STAGGER_PARRIED'),
    );
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a.depth - b.depth);
    return candidates[0];
  }

  getClosestEnemyDepth(): number {
    let minD = 999;
    for (const e of this.enemies) {
      if (e.state !== 'DEAD' && e.depth < minD) minD = e.depth;
    }
    return minD;
  }

  setMousePos(x: number, y: number): void {
    if (this.aimView) return;
    this.input.mouseX = Math.max(0, Math.min(VIEWPORT.width, x));
    this.input.mouseY = Math.max(0, Math.min(VIEWPORT.height, y));
  }

  setAimHeld(held: boolean): void {
    this.input.aimHeld = held;
    if (this.aimView && !held) {
      if (this.input.bufferedAction?.type === 'FIRE') this.input.bufferedAction = null;
      this.player.focus = 0;
    }
  }

  setRetreatHeld(held: boolean): void {
    this.input.retreatHeld = held;
  }

  useMedicalItem(itemId?: string): boolean {
    if (this.matchStatus !== 'PLAYING') return false;
    if (this.player.hp >= this.player.maxHp) {
      this.log('医疗', '体力已满，暂无需用药', 'warn');
      return false;
    }
    const target = itemId
      ? this.medicalItems.find((m) => m.id === itemId && m.count > 0)
      : this.medicalItems.find((m) => m.count > 0);
    if (!target) {
      this.log('医疗', '随身无可用医疗补给', 'warn');
      return false;
    }
    target.count -= 1;
    this.inventoryDelta[target.id] = (this.inventoryDelta[target.id] ?? 0) - 1;
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + target.healAmount);
    this.stats.healsUsed += 1;
    this.addEffect('flash', { color: 'rgba(74, 222, 128, 0.28)', duration: 0.22 });
    this.addFloatText(VIEWPORT.width * 0.5, VIEWPORT.height - 90, `+${target.healAmount} HP`, '#4ade80');
    this.log('医疗', `使用【${target.name}】恢复 +${target.healAmount} HP`, 'good');
    return true;
  }

  pressGuard(): void {
    if (this.dodgeTime) return;
    if (this.matchStatus !== 'PLAYING') return;
    this.input.guardHeld = true;

    if (this.player.facing !== 'FRONT') return;
    if (this.player.knifeDurability <= 0) {
      this.log('防御', '小刀已损坏，无法格挡！', 'warn');
      this.addFloatText(VIEWPORT.width * 0.5, VIEWPORT.height - 110, '小刀已损毁!', '#f87171');
      return;
    }

    const canInterrupt = ['IDLE_READY', 'AIMING', 'RELOADING', 'GUARDING'].includes(
      this.player.state,
    );
    if (!canInterrupt) {
      this.bufferAction('GUARD');
      return;
    }

    this.player.state = 'GUARDING';
    this.player.focus = 0;
    this.player.guardPressTime = this.time;

    if (this.latchedEnemyUid) {
      const latched = this.enemies.find(
        (e) => e.uid === this.latchedEnemyUid && e.state === 'LATCHED',
      );
      if (latched) {
        this.clearLatchedEnemy(latched, true);
        return;
      }
      this.latchedEnemyUid = null;
    }

    for (const e of this.enemies) {
      if (this.canParry(e)) {
        this.triggerPerfectParry(e);
      }
    }

    for (const proj of this.projectiles) {
      if (proj.alive && !proj.high && Math.abs((proj.targetX ?? 0) - this.x) < 0.7 && proj.depth <= 10) {
        proj.alive = false;
        this.consumeKnife(KNIFE_SPEC.parryCost);
        this.stats.parries++;
        this.hitstop = 0.05;
        this.addEffect('flash', { color: 'rgba(64, 240, 255, 0.35)', duration: 0.22 });
        this.addFloatText(proj.screenX, proj.screenY, '精防弹飞!', '#40f0ff');
        this.log('精防', '挥刀弹开了迎面飞斧！', 'parry');
      }
    }
  }

  releaseGuard(): void {
    if (this.input.bufferedAction?.type === 'GUARD') this.input.bufferedAction = null;
    this.input.guardHeld = false;
    if (this.player.state === 'GUARDING') {
      this.player.state = this.isAimActive() ? 'AIMING' : 'IDLE_READY';
    }
  }

  pressReload(): void {
    if (this.dodgeTime) return;
    if (this.matchStatus !== 'PLAYING') return;
    const wState = this.player.weapons[this.player.weaponId];
    const spec = this.getActiveWeaponSpec();
    if (wState.mag >= spec.magSize) return;
    if (wState.reserve <= 0) {
      this.log('弹药', `${spec.shortName}无备用弹药`, 'warn');
      this.addFloatText(this.input.mouseX, this.input.mouseY - 18, '备弹耗尽', '#f87171');
      return;
    }

    const canStart = ['IDLE_READY', 'AIMING', 'GUARDING'].includes(this.player.state);
    if (!canStart) {
      this.bufferAction('RELOAD');
      return;
    }

    this.player.state = 'RELOADING';
    this.player.stateTimer = spec.reloadTime;
    this.player.focus = 0;
    this.recordDebugEvent({
      type: 'RELOAD',
      text: `开始换弹 ${spec.shortName}`,
      weapon: this.player.weaponId,
    });
    this.log('换弹', `正在为${spec.shortName}装填...`);
  }

  switchWeapon(weaponId: DepthWeaponId): void {
    if (this.matchStatus !== 'PLAYING') return;
    if (!this.player.availableWeapons.includes(weaponId)) return;
    if (!this.weaponsCatalog[weaponId] || this.player.weaponId === weaponId) return;
    if (['MELEE_EXECUTION', 'TURNING_180', 'HITSTUN'].includes(this.player.state)) return;

    this.player.weaponId = weaponId;
    this.player.focus = 0;
    if (this.player.state === 'RELOADING') {
      this.player.state = 'IDLE_READY';
    }
    this.log('武器', `切换至 ${this.getWeaponSpec(weaponId).name}`);
  }

  pressTurn180(): void {
    if (this.dodgeTime) return;
    if (this.matchStatus !== 'PLAYING') return;
    if (!this.canEvacuate && this.player.facing === 'FRONT') {
      this.log('战术', '当前通道后方被封锁，无法撤离！', 'warn');
      return;
    }
    const canTurn = ['IDLE_READY', 'AIMING', 'GUARDING', 'RELOADING'].includes(this.player.state);
    if (!canTurn) {
      this.bufferAction('TURN');
      return;
    }
    this.player.state = 'TURNING_180';
    this.player.stateTimer = 0.32;
    this.player.turnSwapped = false;
    this.player.focus = 0;
    this.player.evacProgress = 0;
  }

  pressMelee(): void {
    if (this.dodgeTime) return;
    if (this.matchStatus !== 'PLAYING') return;
    const target = this.getMeleeCandidate();
    if (!target) {
      if (this.player.facing === 'FRONT') {
        this.log('体术', this.initialOptions.meleeReach
          ? '需要靠近、对齐且处于硬直的目标'
          : '暂无可处决目标（需先打头/打腿或精防制造硬直，且纵深≤55）', 'warn');
      }
      return;
    }

    const canMelee = ['IDLE_READY', 'AIMING', 'GUARDING', 'RELOADING'].includes(this.player.state);
    if (!canMelee) {
      this.bufferAction('MELEE');
      return;
    }

    this.player.state = 'MELEE_EXECUTION';
    this.player.stateTimer = MELEE_SPEC.duration;
    this.player.meleeTargetUid = target.uid;
    this.player.meleeImpacted = false;
    this.player.invulnTimer = MELEE_SPEC.duration + 0.1;
    this.player.focus = 0;
    this.stats.meleeExecutions++;
  }

  coverScreenX(c: Barrier) { return 480 + (c.x - this.x - this.shoulder) * 136; }
  targetCover() {
    if (this.sceneState !== 'COMBAT_LOCK') return;
    const {mouseX, mouseY} = this.input;
    return this.covers.find(c => c.hp > 0 && mouseY >= 374 && mouseY <= 510 &&
      Math.abs(mouseX - this.coverScreenX(c)) < 82);
  }

  // Project the cursor onto the nearest enemy plane, then intersect the
  // muzzle-to-target segment with the player's barrier plane in camera space.
  muzzleBlocked() {
    if (this.sceneState !== 'COMBAT_LOCK') return false;
    const {mouseX, mouseY} = this.input;
    const focal = 290 / Math.tan(31 * Math.PI / 180);
    let depth = 44;
    for (const enemy of this.enemies) {
      if (enemy.state === 'DEAD' || enemy.state === 'LATCHED') continue;
      const rect = this.screenRect(enemy);
      if (mouseX < rect.x || mouseX > rect.x + rect.w || mouseY < rect.y || mouseY > rect.footY) continue;
      depth = Math.min(depth, 1.62 * focal / Math.max(1, rect.footY - 290));
    }
    const walls = this.collisionCatalog?.walls ?? [];
    if (walls.length > 0 && rayHitsWall(walls, { x: 480, y: 290 }, { x: mouseX, y: mouseY }, depth)) {
      return true;
    }
    if (!this.covers.length) return false;
    if (depth <= 3.55) return false;
    const t = (3.55 - 2.86) / (depth - 2.86);
    const x = this.x + .25 + t * ((mouseX - 480) * depth / focal + this.shoulder - .25);
    const y = -.34 + t * ((290 - mouseY) * depth / focal + .34);
    return y <= -.62 && !!this.coverAt(x);
  }
  pressFire(): void {
    if (this.aimView && (!this.sighted || this.aimView.raised < 1)) return;
    if (this.dodgeTime) return;
    if (this.matchStatus !== 'PLAYING') return;
    if (this.player.facing !== 'FRONT') return;

    const canFire = ['IDLE_READY', 'AIMING'].includes(this.player.state);
    if (!canFire) {
      if (this.player.state === 'FIRE_RECOVERY') {
        this.bufferAction('FIRE');
      }
      return;
    }

    const spec = this.getActiveWeaponSpec();
    const wState = this.player.weapons[this.player.weaponId];

    if (wState.mag <= 0) {
      if (!wState.reserve) {
        this.addFloatText(this.input.mouseX, this.input.mouseY - 16, this.player.availableWeapons.length === 1 && !this.canEvacuate ? '弹药耗尽' : '无弹药 · 1/2 换枪或 Q 转身撤离', '#f87171');
        return;
      }
      this.addFloatText(this.input.mouseX, this.input.mouseY - 16, '空仓 · 自动换弹', '#fbbf24');
      this.pressReload();
      return;
    }

    const barrier = this.targetCover();
    if (barrier ? barrier.kind !== 'supply' && barrier.kind !== 'trap' : this.muzzleBlocked()) {
      this.addFloatText(this.input.mouseX, this.input.mouseY - 18, '× 枪线受阻', '#ff8568');
      return;
    }
    wState.mag--;
    this.stats.shotsFired++;
    if (this.player.weaponId === 'shotgun') this.stats.shotgunShots++;
    else this.stats.pistolShots++;
    this.recordDebugEvent({
      type: 'SHOT',
      text: `发射 ${spec.shortName}`,
      weapon: this.player.weaponId,
      x: this.input.mouseX,
      y: this.input.mouseY,
    });

    if (barrier) {
      this.breakCover(barrier, this.player.weaponId === 'shotgun' ? 60 : 25);
      this.player.state = 'FIRE_RECOVERY';
      this.player.stateTimer = spec.fireRecovery;
      return;
    }
    const focusAtShot = this.player.focus;
    const spreadRadius = this.getCurrentSpreadRadiusPx();

    this.screenShake = Math.max(this.screenShake, this.player.weaponId === 'shotgun' ? 9 : 3.5);
    this.player.state = 'FIRE_RECOVERY';
    this.player.stateTimer = spec.fireRecovery;
    this.player.focus = this.isAimActive() && spec.pellets === 1 ? focusAtShot * 0.32 : 0;
    this.player.recoilOffsetY = spec.recoilY;

    const samplePoint = () => {
      const r = spreadRadius * Math.sqrt(this.nextRand());
      const theta = this.nextRand() * Math.PI * 2;
      return {
        x: this.input.mouseX + Math.cos(theta) * r,
        y: this.input.mouseY + Math.sin(theta) * r,
      };
    };

    const primaryPt = samplePoint();
    this.addEffect('spark', { x: primaryPt.x, y: primaryPt.y, duration: 0.28, color: '#ffe082' });

    if (spec.pellets > 1) {
      for (let i = 1; i < spec.pellets; i++) {
        const pt = samplePoint();
        this.addEffect('spark', { x: pt.x, y: pt.y, duration: 0.25, color: '#ffab40' });
      }
    }

    this.resolveShotAt(primaryPt.x, primaryPt.y, spec, focusAtShot);
    this.aimView?.kick(spec.recoilY * this.tuning.cameraKickScale, this.viewRng() * 2 - 1);
  }

  private bufferAction(type: 'FIRE' | 'MELEE' | 'RELOAD' | 'TURN' | 'GUARD'): void {
    this.input.bufferedAction = {
      type,
      expireAt: this.time + this.tuning.inputBufferSec,
    };
  }

  private consumeBufferedAction(): void {
    const buf = this.input.bufferedAction;
    if (!buf) return;
    if (this.time > buf.expireAt) {
      this.input.bufferedAction = null;
      return;
    }
    this.input.bufferedAction = null;
    if (buf.type === 'FIRE') this.pressFire();
    else if (buf.type === 'MELEE') this.pressMelee();
    else if (buf.type === 'RELOAD') this.pressReload();
    else if (buf.type === 'TURN') this.pressTurn180();
    else if (buf.type === 'GUARD') this.pressGuard();
  }

  getActiveRailTargets(): CombatRailTarget[] {
    if (this.sceneState !== 'RAIL_MOVE') return [];
    return this.railTargets.filter(
      (t) =>
        !t.destroyed &&
        this.railElapsed >= t.appearAtSec &&
        this.railElapsed <= t.appearAtSec + t.durationSec,
    );
  }

  private clearLatchedEnemy(enemy: CombatEnemy, byKnife: boolean): void {
    const arch = this.getArchetype(enemy.archetypeId);
    if (byKnife) {
      this.consumeKnife(6);
    }
    this.latchedEnemyUid = null;
    enemy.hp = 0;
    enemy.state = 'DEAD';
    this.stats.kills++;
    this.stats.latchersCleared++;
    this.hitstop = 0.05;
    this.hitMarker = 0.2;
    this.addEffect('flash', {
      color: byKnife ? 'rgba(64, 240, 255, 0.35)' : 'rgba(255, 224, 130, 0.28)',
      duration: 0.22,
    });
    this.addFloatText(
      VIEWPORT.width * 0.5,
      VIEWPORT.height * 0.44,
      byKnife ? '挥刀斩落!' : '击碎贴屏威胁!',
      byKnife ? '#40f0ff' : '#ffe082',
    );
    this.log('解围', `${byKnife ? '挥刀斩落' : '近距击落'}了贴屏的 ${arch.name}！`, 'good');
    this.checkVictory();
  }

  private grantRailTargetReward(target: CombatRailTarget): void {
    target.destroyed = true;
    this.stats.shotsHit++;
    this.stats.railTargetsHit++;
    this.hitstop = 0.035;
    this.hitMarker = 0.18;

    let rewardText = target.label;
    if (target.kind === 'ammo_pistol') {
      this.player.weapons.pistol.reserve += Math.round(target.amount);
      rewardText = `9mm 弹药 +${Math.round(target.amount)}`;
    } else if (target.kind === 'ammo_shotgun') {
      this.player.weapons.shotgun.reserve += Math.round(target.amount);
      rewardText = `霰弹 +${Math.round(target.amount)}`;
    } else if (target.kind === 'knife_kit') {
      this.player.knifeDurability = Math.min(
        KNIFE_SPEC.maxDurability,
        this.player.knifeDurability + Math.round(target.amount),
      );
      rewardText = `小刀耐久 +${Math.round(target.amount)}%`;
    } else if (target.kind === 'med_herb') {
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + Math.round(target.amount));
      rewardText = `体力 +${Math.round(target.amount)}`;
    }

    this.addEffect('ring', {
      x: target.screenX,
      y: target.screenY,
      maxR: 72,
      color: '#f4cb72',
      duration: 0.28,
    });
    this.addFloatText(target.screenX, target.screenY - 12, `快枪搜刮! ${rewardText}`, '#f4cb72');
    this.log('快枪', `推进中击碎【${target.label}】，获得 ${rewardText}！`, 'good');
  }

  private resolveShotAt(bx: number, by: number, spec: DepthWeaponDef, focusVal: number): void {
    if (this.sceneState === 'RAIL_MOVE') {
      for (const target of this.getActiveRailTargets()) {
        const dx = bx - target.screenX;
        const dy = by - target.screenY;
        const hitRad = Math.max(32, target.radius * 1.35);
        if (dx * dx + dy * dy <= hitRad * hitRad) {
          this.grantRailTargetReward(target);
          return;
        }
      }
    }

    if (this.latchedEnemyUid) {
      const latched = this.enemies.find(
        (e) => e.uid === this.latchedEnemyUid && e.state === 'LATCHED',
      );
      if (latched && bx >= 220 && bx <= 740 && by >= 90 && by <= 480) {
        this.stats.shotsHit++;
        latched.latchHitsRemaining -= spec.pellets > 1 ? 3 : 1;
        latched.hitFlash = 0.16;
        this.hitMarker = 0.16;
        if (latched.latchHitsRemaining <= 0) {
          this.clearLatchedEnemy(latched, false);
        } else {
          this.addFloatText(
            bx,
            by - 10,
            `贴屏挣脱 (${latched.latchHitsRemaining})`,
            '#ffca28',
          );
        }
        return;
      }
    }

    for (const proj of this.projectiles) {
      if (!proj.alive) continue;
      const dx = bx - proj.screenX;
      const dy = by - proj.screenY;
      const hitRad = Math.max(22, proj.radius * 1.45);
      if (dx * dx + dy * dy <= hitRad * hitRad) {
        proj.alive = false;
        this.stats.shotsHit++;
        this.stats.axesShotDown++;
        this.hitstop = 0.04;
        this.hitMarker = 0.16;
        this.addFloatText(proj.screenX, proj.screenY, '凌空击落!', '#40c4ff');
        this.log('拦截', '精准一枪击落空中飞斧！', 'good');
        return;
      }
    }

    const sorted = [...this.enemies]
      .filter((e) => e.state !== 'DEAD' && e.state !== 'LATCHED')
      .sort((a, b) => a.depth - b.depth);

    for (const enemy of sorted) {
      const arch = this.getArchetype(enemy.archetypeId);
      const eRect = this.screenRect(enemy);

      // Foreground destructible cover check: while in cover, shots hitting cover damage/shatter it
      if (enemy.coverHp > 0 && enemy.inCover) {
        const cRect = getEnemyCoverRect(eRect);
        if (
          bx >= cRect.x &&
          bx <= cRect.x + cRect.w &&
          by >= cRect.y &&
          by <= cRect.y + cRect.h
        ) {
          this.stats.shotsHit++;
          this.hitMarker = 0.14;
          const coverDmg = Math.round(spec.dmg * (spec.pellets > 1 ? 1.65 : 1.0));
          enemy.coverHp = Math.max(0, enemy.coverHp - coverDmg);
          this.addEffect('spark', { x: bx, y: by, duration: 0.24, color: '#cbd5e1' });
          if (enemy.coverHp <= 0) {
            enemy.inCover = false;
            this.stats.coversDestroyed++;
            this.hitstop = 0.045;
            this.screenShake = Math.max(this.screenShake, 7);
            this.addEffect('ring', {
              x: cRect.x + cRect.w * 0.5,
              y: cRect.y + cRect.h * 0.5,
              maxR: 92,
              color: '#ffab40',
              duration: 0.3,
            });
            this.addFloatText(bx, by - 14, `${enemy.coverLabel}击碎!`, '#ffab40');
            this.log('破掩', `轰碎了【${enemy.coverLabel}】，${arch.name}已完全暴露！`, 'good');
          } else {
            this.addFloatText(bx, by - 10, `掩体 -${coverDmg}`, '#94a3b8');
          }
          return;
        }
      }

      const frame = findFrameCollision(
        this.collisionCatalog,
        enemy.archetypeId,
        resolveCombatPose(enemy.state),
      );
      if (frame) {
        const frameHit = resolveFrameHit(eRect, frame, bx, by);
        const walls = this.collisionCatalog?.walls ?? [];
        const occluders = sorted
          .filter((other) => other !== enemy && other.depth < enemy.depth)
          .map((other) => ({
            rect: this.screenRect(other),
            depth: other.depth,
            frame: findFrameCollision(
              this.collisionCatalog,
              other.archetypeId,
              resolveCombatPose(other.state),
            ),
          }));
        const blocked =
          rayHitsWall(walls, { x: 480, y: 290 }, { x: bx, y: by }, enemy.depth) ||
          isFrameOccluded(enemy.depth, bx, by, occluders);
        if (frameHit && !blocked) {
          this.stats.shotsHit++;
          const lateral = (enemy.worldX ?? this.x) - this.x;
          const partRect = getPartScreenRect(eRect, frame.parts[frameHit.part], enemy.depth, frameHit.part);
          // The impact effect and hit record use the resolved frame UV point,
          // never a stale click coordinate or the AABB centre.
          const hitPoint = {
            x: eRect.x + frameHit.u * eRect.w,
            y: eRect.y + frameHit.v * eRect.h,
          };
          this.addEffect('spark', {
            x: hitPoint.x,
            y: hitPoint.y,
            duration: 0.22,
            color: PART_MULTIPLIERS[frameHit.part].color,
          });
          this.recordDebugEvent({
            type: 'HIT',
            text: `命中 ${arch.name} ${PART_MULTIPLIERS[frameHit.part].label}`,
            targetUid: enemy.uid,
            part: frameHit.part,
            weapon: this.player.weaponId,
            x: hitPoint.x,
            y: hitPoint.y,
            depth: enemy.depth,
            lateral,
            u: frameHit.u,
            v: frameHit.v,
            collisionSource: 'frame',
            range: { ...partRect, depth: enemy.depth, lateral },
          });
          this.applyBulletHit(enemy, arch, frameHit.part, spec, focusVal, hitPoint.x, hitPoint.y);
          if (spec.splashAdjDmg > 0 && enemy.depth <= DEPTH_TIERS.MID_MAX) {
            for (const other of this.enemies) {
              if (other.uid === enemy.uid || other.state === 'DEAD') continue;
              if (Math.abs(other.slot - enemy.slot) > 1 || Math.abs(other.depth - enemy.depth) > 22) continue;
              other.hp -= spec.splashAdjDmg;
              other.hitFlash = 0.14;
              other.lastHitPart = 'TORSO';
              other.lastHitTimer = 0.35;
              if (other.depth <= DEPTH_TIERS.CLOSE_MAX) this.knockDownEnemy(other, 24);
              this.checkEnemyDeath(other, this.getArchetype(other.archetypeId));
            }
          }
          return;
        }
        continue;
      }

      const hitboxes = this.getHitboxes(arch);

      const hitPart = partAt(bx, by, eRect, hitboxes, enemy.depth);
      if (hitPart) {
        if (this.collisionCatalog) {
          const walls = this.collisionCatalog.walls ?? [];
          const occluders = sorted
            .filter((other) => other !== enemy && other.depth < enemy.depth)
            .map((other) => ({
              rect: this.screenRect(other),
              depth: other.depth,
              frame: findFrameCollision(
                this.collisionCatalog!,
                other.archetypeId,
                resolveCombatPose(other.state),
              ),
            }));
          if (
            rayHitsWall(walls, { x: 480, y: 290 }, { x: bx, y: by }, enemy.depth) ||
            isFrameOccluded(enemy.depth, bx, by, occluders)
          ) {
            continue;
          }
        }
        this.stats.shotsHit++;
        const partRect = getPartScreenRect(eRect, hitboxes[hitPart], enemy.depth, hitPart);
        const lateral = (enemy.worldX ?? this.x) - this.x;
        this.recordDebugEvent({
          type: 'HIT',
          text: `命中 ${arch.name} ${PART_MULTIPLIERS[hitPart].label}`,
          targetUid: enemy.uid,
          part: hitPart,
          weapon: this.player.weaponId,
          x: bx,
          y: by,
          depth: enemy.depth,
          lateral,
          collisionSource: 'aabb',
          range: { ...partRect, depth: enemy.depth, lateral },
        });
        this.applyBulletHit(enemy, arch, hitPart, spec, focusVal, bx, by);

        if (spec.splashAdjDmg > 0 && enemy.depth <= DEPTH_TIERS.MID_MAX) {
          for (const other of this.enemies) {
            if (
              other.uid !== enemy.uid &&
              other.state !== 'DEAD' &&
              Math.abs(other.slot - enemy.slot) <= 1 &&
              Math.abs(other.depth - enemy.depth) <= 22
            ) {
              other.hp -= spec.splashAdjDmg;
              other.hitFlash = 0.14;
              other.lastHitPart = 'TORSO';
              other.lastHitTimer = 0.35;
              if (other.depth <= DEPTH_TIERS.CLOSE_MAX) {
                this.knockDownEnemy(other, 24);
              }
              this.checkEnemyDeath(other, this.getArchetype(other.archetypeId));
            }
          }
        }
        return;
      }
    }
  }

  private applyBulletHit(
    enemy: CombatEnemy,
    arch: DepthEnemyArchetypeDef,
    part: BodyPartName,
    spec: DepthWeaponDef,
    focusVal: number,
    bx: number,
    by: number,
  ): void {
    const tier = getDepthTier(enemy.depth);
    const partMult = PART_MULTIPLIERS[part];
    const distMult = spec.distMult[tier];
    const focusDmgMult = 1.0 + 0.25 * focusVal;
    const focusStagMult = 0.75 + 0.85 * focusVal;
    const isCounter = enemy.state === 'WINDUP' || enemy.state === 'PARRY_WINDOW';
    const counterMult = isCounter ? 1.5 : 1.0;

    const finalDmg = Math.round(spec.dmg * partMult.dmg * distMult * focusDmgMult);
    const stagBuild = spec.stag * partMult.stag * distMult * focusStagMult * counterMult;

    enemy.hp -= finalDmg;
    enemy.hitFlash = 0.15;
    enemy.lastHitPart = part;
    enemy.lastHitTimer = 0.5;
    this.hitMarker = 0.16;

    if (part !== 'TORSO') this.stats.weakpointHits++;

    if (this.checkEnemyDeath(enemy, arch)) {
      this.hitstop = 0.04;
      this.addFloatText(bx, by - 12, `-${finalDmg} 击杀`, '#ff5252');
      return;
    }

    // Boss Cancel Gauge: shooting glowing weakpoint during special windup cancels the super attack
    if (
      enemy.state === 'WINDUP' &&
      enemy.isSpecialAttack &&
      enemy.cancelGauge > 0 &&
      (part === 'HEAD' || part === 'WEAPON_ARM')
    ) {
      const cancelDmg = Math.round(finalDmg * (1 + 0.3 * focusVal));
      enemy.cancelGauge = Math.max(0, enemy.cancelGauge - cancelDmg);
      if (enemy.cancelGauge <= 0) {
        enemy.isSpecialAttack = false;
        enemy.state = 'STAGGER_HEAD';
        enemy.stateTimer = 3.2;
        enemy.poiseAccum = { HEAD: 0, LEGS: 0, WEAPON_ARM: 0 };
        this.releaseAttackTokenIfOwned(enemy.uid);
        this.stats.bossCancels++;
        this.stats.staggers++;
        this.hitstop = 0.08;
        this.screenShake = Math.max(this.screenShake, 9);
        const rect = this.screenRect(enemy);
        this.addEffect('ring', {
          x: rect.centerX,
          y: rect.y + rect.h * 0.25,
          maxR: 135,
          color: '#ffca28',
          duration: 0.34,
        });
        this.addFloatText(bx, by - 16, `大招打断! 按 [E] 处决`, '#ffca28');
        this.log('打断', `击破 ${arch.name} 弱点打断槽，重击被强行中止！`, 'good');
        return;
      }
    }

    if (spec.guaranteedCloseKnockdown && tier === 'CLOSE') {
      this.releaseAttackTokenIfOwned(enemy.uid);
      this.hitstop = 0.05;
      this.addFloatText(bx, by - 12, `-${finalDmg} 近距掀翻!`, '#ff9100');
      this.knockDownEnemy(enemy, 32);
      return;
    }

    let triggeredStagger = false;
    if (
      part !== 'TORSO' &&
      enemy.staggerImmuneTimer <= 0 &&
      enemy.state !== 'KNOCKED_DOWN' &&
      enemy.state !== 'GET_UP'
    ) {
      enemy.poiseAccum[part] += stagBuild * (enemy.state === 'WINDUP' &&
        this.coverAt(enemy.strikeX ?? this.x) ? 1.5 : 1);
      enemy.lastHitTime[part] = this.time;

      const guaranteed = part === 'LEGS' && this.initialOptions.guaranteeFirstLegStagger &&
        !this.firstLegStaggerUsed && this.player.weaponId === 'pistol';
      if (guaranteed || enemy.poiseAccum[part] >= arch.poiseMax[part]) {
        if (guaranteed) this.firstLegStaggerUsed = true;
        enemy.poiseAccum[part] = 0;
        triggeredStagger = true;
        this.releaseAttackTokenIfOwned(enemy.uid);
        this.stats.staggers++;
        this.recordDebugEvent({
          type: 'STAGGER',
          text: `${arch.name} ${PART_MULTIPLIERS[part].label}破韧`,
          targetUid: enemy.uid,
          part,
          x: bx,
          y: by,
          depth: enemy.depth,
          lateral: (enemy.worldX ?? this.x) - this.x,
        });
        this.hitstop = 0.045;

        const hint = !this.initialOptions.meleeReach || this.inMeleeReach(enemy) ? ' [E]' : '';
        if (part === 'HEAD') {
          enemy.state = 'STAGGER_HEAD';
          enemy.stateTimer = 2.5;
          this.addFloatText(bx, by - 14, `-${finalDmg} 爆头硬直!${hint}`, '#ff5252');
          this.log('破韧', `${arch.name} 头部破韧！${this.initialOptions.meleeReach ? '' : '纵深≤55 按 [E] 处决'}`, 'good');
        } else if (part === 'LEGS') {
          enemy.state = 'STAGGER_KNEE';
          enemy.stateTimer = 2.7;
          if (!this.initialOptions.temporaryLegStagger &&
              !arch.isBoss && enemy.anchor === 'FLOOR' && !enemy.crippledLegs) {
            enemy.crippledLegs = true;
            this.addFloatText(bx, by - 14, `-${finalDmg} 断腿爬行!${hint}`, '#ffca28');
            this.log('部位破坏', `${arch.name} 双腿受创转为低身位爬行，后排目标已暴露！`, 'good');
          } else {
            this.addFloatText(bx, by - 14, `-${finalDmg} 跪地硬直!${hint}`, '#ffca28');
            this.log('破韧', `${arch.name} 膝盖破韧跪地！${this.initialOptions.meleeReach ? '' : '按 [E] 体术'}`, 'good');
          }
        } else {
          enemy.state = 'STAGGER_HEAD';
          enemy.stateTimer = 2.2;
          if (arch.isRanged && !enemy.disarmed) {
            enemy.disarmed = true;
            this.addFloatText(bx, by - 14, `-${finalDmg} 缴械狂暴!${hint}`, '#40c4ff');
            this.log('部位破坏', `${arch.name} 持械手被废，放弃投掷转为狂暴冲锋！`, 'good');
          } else {
            this.addFloatText(bx, by - 14, `-${finalDmg} 破招打断!${hint}`, '#40c4ff');
            this.log('破招', `击中 ${arch.name} 持械手，打断攻击！`, 'good');
          }
        }
      }
    }

    if (!triggeredStagger) {
      const tag = isCounter ? '破招 ' : '';
      const partTag = part === 'TORSO' ? '' : `${partMult.label} `;
      this.addFloatText(
        bx,
        by - 10,
        `${tag}${partTag}-${finalDmg}`,
        part === 'TORSO' ? '#cfd8dc' : partMult.color,
      );

      if (enemy.state === 'APPROACH') {
        enemy.state = 'FLINCH';
        enemy.stateTimer = 0.24;
      }
    }
  }

  private releaseAttackTokenIfOwned(uid: string): void {
    if (this.activeAttackTokenUid === uid) {
      this.activeAttackTokenUid = null;
      this.attackTokenCooldown = this.tuning.attackTokenCooldownSec;
    }
  }

  private triggerPerfectParry(enemy: CombatEnemy): void {
    const arch = this.getArchetype(enemy.archetypeId);
    this.releaseAttackTokenIfOwned(enemy.uid);
    this.consumeKnife(KNIFE_SPEC.parryCost);
    this.stats.parries++;
    this.stats.staggers++;
    this.hitstop = 0.075;
    this.hitMarker = 0.22;
    this.screenShake = Math.max(this.screenShake, 7);

    enemy.state = 'STAGGER_PARRIED';
    enemy.stateTimer = KNIFE_SPEC.parryStaggerSec;
    enemy.hitFlash = 0.25;
    enemy.poiseAccum = { HEAD: 0, LEGS: 0, WEAPON_ARM: 0 };

    const rect = this.screenRect(enemy);
    this.recordDebugEvent({
      type: 'PARRY',
      text: `完美弹反 ${arch.name}`,
      targetUid: enemy.uid,
      x: rect.centerX,
      y: rect.y + rect.h * 0.4,
      depth: enemy.depth,
      lateral: (enemy.worldX ?? this.x) - this.x,
    });
    this.addEffect('flash', { color: 'rgba(64, 240, 255, 0.35)', duration: 0.24 });
    this.addEffect('ring', {
      x: rect.centerX,
      y: rect.y + rect.h * 0.4,
      maxR: 130,
      color: '#40f0ff',
      duration: 0.32,
    });
    const followUp = this.inMeleeReach(enemy) ? ' 按 [E] 体术' : '';
    this.addFloatText(rect.centerX, rect.y + 10, '精防弹反!' + followUp, '#40f0ff');
    this.log('精防', `完美弹反 ${arch.name}！${this.initialOptions.meleeReach ? followUp : '立刻按 [E] 发动体术清场'}`, 'parry');
  }

  private consumeKnife(cost: number): void {
    const before = this.player.knifeDurability;
    this.player.knifeDurability = Math.max(0, this.player.knifeDurability - cost);
    this.stats.knifeSpent += before - this.player.knifeDurability;
    if (this.player.knifeDurability === 0) {
      this.log('警告', '战术小刀耐久耗尽，已损坏！', 'danger');
    }
  }

  private knockDownEnemy(enemy: CombatEnemy, knockbackDist: number): void {
    this.releaseAttackTokenIfOwned(enemy.uid);
    enemy.depth = Math.min(100, enemy.depth + knockbackDist);
    enemy.state = 'KNOCKED_DOWN';
    enemy.stateTimer = 2.2;
    enemy.poiseAccum = { HEAD: 0, LEGS: 0, WEAPON_ARM: 0 };
  }

  private checkEnemyDeath(enemy: CombatEnemy, arch: DepthEnemyArchetypeDef): boolean {
    if (enemy.hp <= 0 && enemy.state !== 'DEAD') {
      enemy.hp = 0;
      enemy.state = 'DEAD';
      this.releaseAttackTokenIfOwned(enemy.uid);
      this.stats.kills++;
      this.log('击杀', `消灭了 ${arch.name}`, 'good');
      this.checkVictory();
      return true;
    }
    return false;
  }

  private checkVictory(): void {
    const alive = this.enemies.some((e) => e.state !== 'DEAD');
    if (!alive && this.matchStatus === 'PLAYING') {
      this.matchStatus = 'VICTORY';
      this.log('清场', '区域内所有威胁已肃清！', 'good');
    }
  }

  isAimActive(): boolean {
    return this.input.aimHeld || (!this.aimView && this.tuning.alwaysAimTrackpad);
  }

  update(dt: number): void {
    if (this.matchStatus !== 'PLAYING') {
      this.updateEffects(dt);
      return;
    }

    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - dt);
      this.updateEffects(dt * 0.25);
      return;
    }

    this.time += dt;
    this.viewNoiseX = this.viewRng() - 0.5;
    this.viewNoiseY = this.viewRng() - 0.5;
    this.hitMarker = Math.max(0, this.hitMarker - dt);
    this.screenShake = Math.max(0, this.screenShake - dt * 28);
    this.player.recoilOffsetY = Math.max(0, this.player.recoilOffsetY - dt * 84);
    if (this.player.invulnTimer > 0) {
      this.player.invulnTimer = Math.max(0, this.player.invulnTimer - dt);
    }
    if (this.attackTokenCooldown > 0) {
      this.attackTokenCooldown = Math.max(0, this.attackTokenCooldown - dt);
    }

    this.aimView?.update(dt, this.sighted);
    this.moveSide(dt);
    if (!this.dodgeTime) this.updatePlayer(dt);
    if (this.perfect && !this.dodgeTime) this.player.focus = 1;
    if (this.matchStatus !== 'PLAYING') return;
    if (this.sceneState === 'RAIL_MOVE') {
      this.updateRailMove(dt);
    } else {
      this.updateEnemies(dt);
    }
    this.updateProjectiles(dt);
    this.updateEffects(dt);

    if (this.aimView) this.aimView.motion = 0;
    this.input.lastMouseX = this.input.mouseX;
    this.input.lastMouseY = this.input.mouseY;
  }

  private updateRailMove(dt: number): void {
    this.railElapsed += dt;
    for (const t of this.railTargets) {
      if (t.destroyed) continue;
      const localAge = this.railElapsed - t.appearAtSec;
      if (localAge < 0 || localAge > t.durationSec) continue;
      const p = localAge / Math.max(0.01, t.durationSec);
      // Slight parallax drift outward from corridor center as camera moves forward
      const centerDrift = (t.xNorm - 0.5) * (1 + p * 0.28);
      t.screenX = Math.max(64, Math.min(VIEWPORT.width - 64, (0.5 + centerDrift) * VIEWPORT.width));
      t.screenY = Math.max(76, Math.min(VIEWPORT.height - 96, (t.yNorm + (p - 0.5) * 0.06) * VIEWPORT.height));
      t.radius = 24 + Math.sin(p * Math.PI) * 10;
    }
    if (this.railElapsed >= this.railDuration) {
      this.sceneState = 'COMBAT_LOCK';
      this.addEffect('flash', { color: 'rgba(244, 203, 114, 0.16)', duration: 0.22 });
      this.addFloatText(VIEWPORT.width * 0.5, VIEWPORT.height * 0.34, '遭遇锁定 · 开火!', '#f4cb72');
      this.log('接敌', '走廊推进结束，进入正面遭遇战！', 'warn');
    }
  }

  private updatePlayer(dt: number): void {
    const p = this.player;

    p.isRetreating = false;
    if (p.facing === 'BACK' && p.state === 'IDLE_READY' && this.input.retreatHeld) {
      p.isRetreating = true;
      p.evacProgress += dt;

      for (const e of this.enemies) {
        if (e.state !== 'DEAD') {
          if (this.coverAt(this.x) && e.depth <= 30 && !this.getArchetype(e.archetypeId).isRanged) continue;
          e.depth = Math.min(100, e.depth + this.tuning.retreatPullSpeed * dt);
        }
      }
      for (const proj of this.projectiles) {
        if (proj.alive) {
          proj.depth = Math.min(100, proj.depth + this.tuning.retreatPullSpeed * 0.7 * dt);
        }
      }

      if (p.evacProgress >= this.tuning.evacDurationSec) {
        p.evacProgress = this.tuning.evacDurationSec;
        this.matchStatus = 'EVACUATED';
        this.stats.evacuated = true;
        this.log('撤离', '已成功脱离接触并撤离战斗！', 'good');
        return;
      }
    } else if (p.facing === 'BACK') {
      p.evacProgress = Math.max(0, p.evacProgress - dt * 1.4);
    } else {
      p.evacProgress = 0;
    }

    switch (p.state) {
      case 'IDLE_READY': {
        if (p.facing === 'FRONT' && this.isAimActive()) {
          p.state = 'AIMING';
        } else {
          p.focus = Math.max(0, p.focus - dt * 2.5);
        }
        break;
      }

      case 'AIMING': {
        if (p.facing !== 'FRONT' || !this.isAimActive()) {
          p.state = 'IDLE_READY';
          break;
        }
        const moveDist = this.aimView?.motion ?? Math.hypot(
          this.input.mouseX - this.input.lastMouseX,
          this.input.mouseY - this.input.lastMouseY,
        );
        const speedPxPerSec = moveDist / Math.max(0.001, dt);
        if (moveDist > 8 && speedPxPerSec > 640) {
          p.focus = Math.max(0, p.focus - dt * 1.1);
        } else {
          p.focus = Math.min(1, p.focus + dt / this.getEffectiveFocusTimeSec());
        }
        break;
      }

      case 'FIRE_RECOVERY': {
        p.stateTimer -= dt;
        if (p.stateTimer <= 0) {
          p.state = p.facing === 'FRONT' && this.isAimActive() ? 'AIMING' : 'IDLE_READY';
          this.consumeBufferedAction();
        }
        break;
      }

      case 'RELOADING': {
        p.stateTimer -= dt;
        if (p.stateTimer <= 0) {
          const spec = this.getActiveWeaponSpec();
          const wState = p.weapons[p.weaponId];
          const needed = spec.magSize - wState.mag;
          const loaded = Math.min(needed, wState.reserve);
          wState.mag += loaded;
          wState.reserve -= loaded;
          p.state = p.facing === 'FRONT' && this.isAimActive() ? 'AIMING' : 'IDLE_READY';
          this.log('换弹', `${spec.shortName}装填完毕 (${wState.mag}/${wState.reserve})`);
          this.consumeBufferedAction();
        }
        break;
      }

      case 'TURNING_180': {
        p.stateTimer -= dt;
        if (!p.turnSwapped && p.stateTimer <= 0.16) {
          p.facing = p.facing === 'FRONT' ? 'BACK' : 'FRONT';
          p.turnSwapped = true;
        }
        if (p.stateTimer <= 0) {
          p.state = p.facing === 'FRONT' && this.isAimActive() ? 'AIMING' : 'IDLE_READY';
          this.consumeBufferedAction();
        }
        break;
      }

      case 'GUARDING': {
        if (!this.input.guardHeld || p.facing !== 'FRONT' || p.knifeDurability <= 0) {
          p.state = p.facing === 'FRONT' && this.isAimActive() ? 'AIMING' : 'IDLE_READY';
        }
        break;
      }

      case 'MELEE_EXECUTION': {
        p.stateTimer -= dt;
        const elapsed = MELEE_SPEC.duration - p.stateTimer;
        if (!p.meleeImpacted && meleeContactReached(elapsed, MELEE_SPEC.duration)) {
          p.meleeImpacted = true;
          this.executeMeleeImpact();
        }
        if (p.stateTimer <= 0) {
          p.meleeTargetUid = null;
          p.state = p.facing === 'FRONT' && this.isAimActive() ? 'AIMING' : 'IDLE_READY';
          this.consumeBufferedAction();
        }
        break;
      }

      case 'HITSTUN': {
        p.stateTimer -= dt;
        if (p.stateTimer <= 0) {
          p.state = p.facing === 'FRONT' && this.isAimActive() ? 'AIMING' : 'IDLE_READY';
        }
        break;
      }
    }
  }

  private executeMeleeImpact(): void {
    this.hitstop = 0.08;
    this.screenShake = 14;
    this.hitMarker = 0.24;

    const target = this.enemies.find(
      (e) => e.uid === this.player.meleeTargetUid && e.state !== 'DEAD',
    );
    let hitCount = 0;

    if (target && (!this.initialOptions.meleeReach || this.inMeleeReach(target))) {
      const arch = this.getArchetype(target.archetypeId);
      const rect = this.screenRect(target);
      target.hp -= MELEE_SPEC.primaryDmg;
      target.hitFlash = 0.25;
      hitCount++;
      this.recordDebugEvent({
        type: 'MELEE',
        text: `回旋踢命中 ${arch.name}`,
        targetUid: target.uid,
        x: rect.centerX,
        y: rect.y + rect.h * 0.45,
        depth: target.depth,
        lateral: (target.worldX ?? this.x) - this.x,
      });

      this.addEffect('ring', {
        x: rect.centerX,
        y: rect.y + rect.h * 0.45,
        maxR: 220,
        color: '#ffca28',
        duration: 0.35,
      });
      this.addFloatText(rect.centerX, rect.y, `回旋踢 -${MELEE_SPEC.primaryDmg}!`, '#ffca28');

      if (!this.checkEnemyDeath(target, arch)) {
        this.knockDownEnemy(target, this.initialOptions.primaryMeleeKnockback ?? MELEE_SPEC.primaryKnockback);
      }
    }

    for (const other of this.enemies) {
      if (other.uid === this.player.meleeTargetUid || other.state === 'DEAD') continue;
      if (this.initialOptions.meleeReach ? this.inMeleeReach(other) : other.depth <= DEPTH_TIERS.CLOSE_MAX + 5) {
        const arch = this.getArchetype(other.archetypeId);
        const rect = this.screenRect(other);
        other.hp -= MELEE_SPEC.aoeCloseDmg;
        other.hitFlash = 0.2;
        hitCount++;
        this.addFloatText(rect.centerX, rect.y + 18, `波及 -${MELEE_SPEC.aoeCloseDmg}`, '#ffab40');
        if (!this.checkEnemyDeath(other, arch)) {
          this.knockDownEnemy(other, MELEE_SPEC.aoeCloseKnockback);
        }
      }
    }

    this.log('体术', `回旋踢命中并扫倒 ${hitCount} 名敌人，清空近距阵线！`, 'good');
  }

  private updateEnemies(dt: number): void {
    const parts: Array<'HEAD' | 'LEGS' | 'WEAPON_ARM'> = ['HEAD', 'LEGS', 'WEAPON_ARM'];

    for (const e of this.enemies) {
      if (e.state === 'DEAD') continue;

      const arch = this.getArchetype(e.archetypeId);
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.staggerImmuneTimer > 0) e.staggerImmuneTimer = Math.max(0, e.staggerImmuneTimer - dt);
      if (e.lastHitTimer > 0) {
        e.lastHitTimer = Math.max(0, e.lastHitTimer - dt);
        if (e.lastHitTimer === 0) e.lastHitPart = null;
      }

      for (const part of parts) {
        if (e.poiseAccum[part] > 0 && this.time - e.lastHitTime[part] > 2.5) {
          e.poiseAccum[part] = Math.max(0, e.poiseAccum[part] - 8 * dt);
        }
      }

      switch (e.state) {
        case 'APPROACH': {
          const effRanged = arch.isRanged && !e.disarmed;
          const barrier = !effRanged && !arch.canLatch && this.coverAt(this.x);
          const effRange = barrier ? 24 : e.disarmed ? 19 : arch.attackRangeDepth;
          const speedMult = e.crippledLegs ? 0.45 : e.disarmed ? 1.45 : 1.0;
          const speed = arch.moveSpeed * this.tuning.enemySpeedScale * speedMult;

          if (e.coverHp > 0) {
            e.coverTimer -= dt;
            if (e.coverTimer <= 0) {
              e.inCover = !e.inCover;
              e.coverTimer = e.inCover ? e.peekIntervalSec : e.peekDurationSec;
            }
            if (e.inCover) {
              // Hunkered behind foreground cover: pauses advance & attacks until peeking
              break;
            }
          }

          if (e.worldX !== undefined && !effRanged && e.depth <= 45 && !arch.canLatch) {
            // Approach a physical point. Never teleport to a slot or attack from another lane.
            const targetX = barrier ? barrier.x : this.x;
            const delta = targetX - e.worldX;
            const step = dt * (e.crippledLegs ? .7 : arch.isBoss ? 1.55 : 1.95);
            const next = e.worldX + Math.max(-step, Math.min(step, delta));
            const queued = this.enemies.some(other => other !== e && other.worldX !== undefined &&
              other.state !== 'DEAD' && other.anchor === 'FLOOR' &&
              (other.depth < e.depth || (other.depth === e.depth && other.uid < e.uid)) &&
              e.depth - other.depth < 8 && Math.abs(other.worldX - next) < .74);
            if (queued) break;
            e.worldX = next;
            if (e.depth <= effRange && Math.abs(targetX - next) > .32) {
              e.walkPhase += dt * 6;
              break;
            }
          }
          if (e.depth > effRange) {
            e.depth = Math.max(effRange, e.depth - speed * dt);
            e.walkPhase += dt * (4.2 * Math.max(0.5, this.tuning.enemySpeedScale));
          } else if (arch.canLatch && !this.latchedEnemyUid) {
            e.state = 'LATCHED';
            e.latchTickTimer = 0.7;
            e.latchHitsRemaining = 3;
            this.latchedEnemyUid = e.uid;
            this.screenShake = Math.max(this.screenShake, 11);
            this.addEffect('flash', { color: 'rgba(239, 68, 68, 0.35)', duration: 0.26 });
            this.addFloatText(
              VIEWPORT.width * 0.5,
              VIEWPORT.height * 0.38,
              '贴屏干扰! 按 [F] 挥刀斩落或连射!',
              '#ff5252',
            );
            this.log('贴屏', `${arch.name} 扑上镜头遮挡视野！按 [F] 挥刀或连射挣脱！`, 'danger');
          } else if (effRanged) {
            if (this.enemies.some(o => o !== e && this.getArchetype(o.archetypeId).isRanged &&
              (o.state === 'WINDUP' || o.state === 'ATTACK_ACTIVE'))) break;
            e.state = 'WINDUP';
            e.isSpecialAttack = false;
            e.windupTotal = arch.windupDuration;
            e.stateTimer = arch.windupDuration;
            e.attackDealt = false;
            e.parryCueShown = false;
          } else if (!this.activeAttackTokenUid && this.attackTokenCooldown <= 0) {
            // Attack Token: only 1 melee attacker enters windup/parry at a time.
            e.strikeX = barrier ? barrier.x : this.x;
            this.activeAttackTokenUid = e.uid;
            e.state = 'WINDUP';
            if (arch.isBoss && arch.cancelGaugeMax && arch.cancelGaugeMax > 0) {
              e.isSpecialAttack = true;
              e.cancelGaugeMax = arch.cancelGaugeMax;
              e.cancelGauge = arch.cancelGaugeMax;
              e.windupTotal = this.coverAt(this.x) ? 0.9 : Math.max(1.9, arch.windupDuration * 2.2);
              e.stateTimer = e.windupTotal;
              this.log('警报', `${arch.name} 蓄力重击！瞄准头部打空打断槽，或按方向 + Space 闪避！`, 'danger');
            } else {
              e.isSpecialAttack = false;
              e.windupTotal = arch.windupDuration;
              e.stateTimer = arch.windupDuration;
            }
            e.attackDealt = false;
            e.parryCueShown = false;
          }
          break;
        }

        case 'LATCHED': {
          e.latchTickTimer -= dt;
          if (e.latchTickTimer <= 0) {
            e.latchTickTimer = 0.9;
            if (this.player.invulnTimer <= 0) {
              this.damagePlayer(arch.attackDamage, `${arch.name} 紧贴镜头持续撕咬！`);
            }
          }
          break;
        }

        case 'WINDUP': {
          const effRanged = arch.isRanged && !e.disarmed;
          const effRange = e.disarmed ? 19 : arch.attackRangeDepth;
          if (!effRanged && e.depth > effRange + 12) {
            this.releaseAttackTokenIfOwned(e.uid);
            e.isSpecialAttack = false;
            e.state = 'APPROACH';
            break;
          }
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) {
            if (effRanged) {
              e.state = 'ATTACK_ACTIVE';
              e.stateTimer = arch.activeDuration;
              this.spawnThrownAxe(e, arch);
            } else {
              e.state = 'PARRY_WINDOW';
              e.stateTimer = this.tuning.parryWindowSec;
              if (!e.parryCueShown) {
                e.parryCueShown = true;
                const rect = this.screenRect(e);
                this.addEffect('ring', {
                  x: rect.centerX,
                  y: rect.y + rect.h * 0.3,
                  maxR: 68,
                  color: e.isSpecialAttack ? '#ff433e' : '#40f0ff',
                  duration: this.tuning.parryWindowSec,
                });
              }
            }
          }
          break;
        }

        case 'PARRY_WINDOW': {
          const effRange = e.disarmed ? 19 : arch.attackRangeDepth;
          if (e.depth > effRange + 14) {
            this.releaseAttackTokenIfOwned(e.uid);
            e.isSpecialAttack = false;
            e.state = 'APPROACH';
            break;
          }
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) {
            e.state = 'ATTACK_ACTIVE';
            e.stateTimer = arch.activeDuration;
          }
          break;
        }

        case 'ATTACK_ACTIVE': {
          const effRanged = arch.isRanged && !e.disarmed;
          if (!e.attackDealt && !effRanged && phase(e.stateTimer - dt, arch.activeDuration) >= CONTACT_PHASE) {
            e.attackDealt = true;
            this.resolveEnemyMeleeHit(e, arch);
            // A trap can interrupt the attacker during this very strike.
            if (e.state !== 'ATTACK_ACTIVE') break;
          }
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) {
            this.releaseAttackTokenIfOwned(e.uid);
            e.isSpecialAttack = false;
            e.state = 'ATTACK_RECOVERY';
            e.stateTimer = arch.recoveryDuration;
          }
          break;
        }

        case 'ATTACK_RECOVERY':
        case 'FLINCH': {
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) {
            e.state = 'APPROACH';
          }
          break;
        }

        case 'STAGGER_HEAD':
        case 'STAGGER_KNEE':
        case 'STAGGER_PARRIED': {
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) {
            e.state = 'APPROACH';
            e.staggerImmuneTimer = 1.5;
          }
          break;
        }

        case 'KNOCKED_DOWN': {
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) {
            e.state = 'GET_UP';
            e.stateTimer = 0.8;
            e.slot = this.reserveSlot(e.slot, e.depth, e.uid);
          }
          break;
        }

        case 'GET_UP': {
          e.stateTimer -= dt;
          if (e.stateTimer <= 0) {
            e.state = 'APPROACH';
            e.staggerImmuneTimer = 1.5;
          }
          break;
        }
      }
    }
    this.separateEnemyLanes();
  }

  private separateEnemyLanes(): void {
    const floor = this.enemies.filter((e) =>
      e.state !== 'DEAD' && e.worldX !== undefined && e.anchor === 'FLOOR',
    );
    for (let i = 0; i < floor.length; i += 1) {
      for (let j = i + 1; j < floor.length; j += 1) {
        const a = floor[i];
        const b = floor[j];
        if (Math.abs(a.depth - b.depth) >= 8) continue;
        const gap = Math.abs(a.worldX! - b.worldX!);
        if (gap >= 0.74) continue;
        const direction = a.worldX! <= b.worldX! ? -1 : 1;
        const push = (0.74 - gap) / 2;
        a.worldX = Math.max(-2, Math.min(2, a.worldX! + direction * push));
        b.worldX = Math.max(-2, Math.min(2, b.worldX! - direction * push));
      }
    }
  }

  private resolveEnemyMeleeHit(enemy: CombatEnemy, arch: DepthEnemyArchetypeDef): void {
    if (enemy.depth > (this.initialOptions.meleeReach ? arch.attackRangeDepth : DEPTH_TIERS.CLOSE_MAX + 8)) return;
    const walls = this.collisionCatalog?.walls ?? [];
    if (walls.length > 0) {
      const rect = this.screenRect(enemy);
      if (rayHitsWall(walls, { x: 480, y: 290 }, { x: rect.centerX, y: rect.y + rect.h * 0.45 }, enemy.depth)) {
        return;
      }
    }
    const strike = enemy.strikeX ?? this.x;
    const c = this.coverAt(strike);
    if (c) {
      this.breakCover(c, enemy.isSpecialAttack ? c.hp : 30);
      return; // The barrier absorbs this entire swing, even at 1 HP.
    }
    if (Math.abs(strike - this.x) > (enemy.isSpecialAttack ? 1.45 : 0.9)) return;
    if (this.dodgeTime > 0.22) { this.evade(); return; }
    if (this.player.invulnTimer > 0) return;

    if (
      !enemy.isSpecialAttack && this.player.facing === 'FRONT' &&
      this.player.state === 'GUARDING' &&
      this.player.knifeDurability > 0
    ) {
      const heldFor = this.time - this.player.guardPressTime;
      if (heldFor <= KNIFE_SPEC.lateParryGraceSec) {
        this.triggerPerfectParry(enemy);
        return;
      }
      this.consumeKnife(KNIFE_SPEC.blockMeleeCost);
      this.stats.blocks++;
      this.screenShake = Math.max(this.screenShake, 6);
      this.addEffect('flash', { color: 'rgba(255, 202, 40, 0.25)', duration: 0.18 });
      this.log(
        '格挡',
        `举刀挡下 ${arch.name} 攻击（小刀耐久 -${KNIFE_SPEC.blockMeleeCost}）`,
        'warn',
      );
      return;
    }

    const fromBack = this.player.facing === 'BACK';
    const rawDmg = enemy.isSpecialAttack
      ? Math.round(arch.attackDamage * 1.35)
      : arch.attackDamage;
    this.damagePlayer(
      rawDmg,
      fromBack ? `${arch.name} 从背后偷袭打断了撤离！` : `${arch.name} 击中了你！`,
    );
  }

  private spawnThrownAxe(enemy: CombatEnemy, arch: DepthEnemyArchetypeDef): void {
    const rect = this.screenRect(enemy);
    this.projectiles.push({
      id: `P${this.uidCounter++}`,
      alive: true,
      slot: enemy.slot,
      originX: enemy.worldX,
      originDepth: enemy.depth,
      high: ++this.throws % 3 === 0,
      targetX: this.x,
      depth: enemy.depth,
      speed: 29 * Math.min(1.35, Math.max(0.55, this.tuning.enemySpeedScale)),
      damage: arch.attackDamage,
      spin: 0,
      screenX: rect.centerX,
      screenY: rect.y + rect.h * 0.35,
      radius: 18,
    });
  }

  private updateProjectiles(dt: number): void {
    for (const proj of this.projectiles) {
      if (!proj.alive) continue;
      proj.depth -= proj.speed * dt;
      proj.spin += dt * 15;

      const progress = Math.max(0, Math.min(1, 1 - proj.depth / 85));
      const startX = VIEWPORT.width * 0.5 + ((proj.slot - 2) / 2) * 180;
      proj.screenX = startX + (VIEWPORT.width * 0.5 - startX) * progress;
      proj.screenY = 265 + progress * 90 - Math.sin(progress * Math.PI) * 55;
      proj.screenX += ((proj.targetX ?? 0) - this.x) * 136 * progress;
      if (proj.high) proj.screenY -= Math.sin(progress * Math.PI) * 175;
      if (proj.originX !== undefined && proj.originDepth) {
        const t = Math.max(0, 1 - proj.depth / proj.originDepth);
        const x = proj.originX + ((proj.targetX ?? 0) - proj.originX) * t;
        proj.screenX = 480 + (x - this.cameraX) * 483 / (2.05 + proj.depth * .1);
      }
      proj.radius = 12 + progress * 24;

      if (proj.depth <= 15 && !proj.high && !proj.crossedBarrier) {
        proj.crossedBarrier = true;
        const target = proj.targetX ?? this.x;
        const c = this.coverAt(target);
        if (c && (this.hidden || this.player.facing === 'BACK' || Math.abs(target - this.x) > .62)) {
          proj.alive = false;
          this.breakCover(c, 18);
          continue;
        }
      }
      if (proj.depth <= 2) {
        proj.alive = false;
        if (Math.abs((proj.targetX ?? 0) - this.x) > (proj.high ? 1 : 0.62)) continue;
        if (this.dodgeTime > 0.22) { this.evade(); continue; }
        if (this.player.invulnTimer > 0) continue;
        if (proj.high) { this.damagePlayer(proj.damage, '高抛重击'); continue; }


        if (
          this.player.facing === 'FRONT' &&
          this.player.state === 'GUARDING' &&
          this.player.knifeDurability > 0
        ) {
          this.consumeKnife(KNIFE_SPEC.blockAxeCost);
          this.stats.blocks++;
          this.addEffect('flash', { color: 'rgba(255, 202, 40, 0.2)', duration: 0.14 });
          this.log('格挡', `用小刀磕飞了飞斧（耐久 -${KNIFE_SPEC.blockAxeCost}）`, 'warn');
        } else {
          this.damagePlayer(proj.damage, '被远程飞斧击中！');
        }
      }
    }
    this.projectiles = this.projectiles.filter((p) => p.alive);
  }

  private damagePlayer(dmg: number, reasonText: string): void {
    const p = this.player;
    p.hp = Math.max(0, p.hp - dmg);
    p.invulnTimer = 0.5;
    p.evacProgress = 0;
    p.focus = 0;
    this.stats.damageTaken += dmg;
    this.screenShake = 13;

    this.addEffect('flash', { color: 'rgba(239, 68, 68, 0.42)', duration: 0.28 });
    this.log('受击', `${reasonText} (-${dmg} HP)`, 'danger');

    if (p.hp <= 0) {
      this.matchStatus = 'DEFEATED';
      this.log('阵亡', reasonText + '（伤害 ' + dmg + ' HP）', 'danger');
    } else if (p.state !== 'MELEE_EXECUTION') {
      p.state = 'HITSTUN';
      p.stateTimer = 0.35;
    }
  }

  addEffect(
    type: CombatEffect['type'],
    payload: Omit<CombatEffect, 'type' | 'age'>,
  ): void {
    this.effects.push({
      type,
      age: 0,
      ...payload,
    });
  }

  addFloatText(x: number, y: number, text: string, color: string): void {
    this.addEffect('text', { x, y, text, color, duration: 0.85 });
  }

  private updateEffects(dt: number): void {
    for (const fx of this.effects) {
      fx.age += dt;
    }
    this.effects = this.effects.filter((fx) => fx.age < fx.duration);
  }

  exportResult(): DepthCombatResult {
    return exportCombatResult(this);
  }
}
