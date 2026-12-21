import type { GridCaseCatalog } from '../../../schema/grid-case.ts';
import { AttacheCaseBoard } from '../../../shared/case/engine/case-board.ts';
import type { Part } from './track.ts';
import {
  SPECTRUM_RUN_WEAPONS,
  V2_SPECTRUM_WEAPONS,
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
  type TargetStatusState,
} from './fps-ballistics.ts';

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
  id: string;
  enemyUid: string;
  startDist: number;
  progress: number;
  durationMs: number;
  damage: number;
  xOffset: number;
  defended: 'perfect' | 'normal' | null;
}

export interface ArenaEnemy extends TargetStatusState {
  uid: string;
  spec: ArenaEnemySpec;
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
  defended: 'perfect' | 'normal' | null;
  revealed: boolean;
  recentHitMs: number;
  shieldHp: number;
  shieldRegenTimerMs: number;
  enraged: boolean;
  stunMs: number;
  regenTick: number;
}

export interface ArenaEvent {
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
    | 'enrage';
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
  laneSide?: 'left' | 'center' | 'right';
  resourceRefund?: { kind: 'ammo' | 'mana' | 'heat'; amount: number };
  secondaryRefund?: { mana?: number; heat?: number };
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
  injuries: ArenaInjuryEntry[];
}

export interface ArenaBattleReport {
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
  waveKey?: ArenaWaveKey;
  weaponPack?: ArenaWeaponPack;
  ammoMode?: ArenaAmmoMode;
  customWave?: ArenaWaveDef;
  existingBoard?: AttacheCaseBoard;
  initialHp?: number;
  maxHp?: number;
  initialKnife?: number;
  usePlacedWeaponsOnly?: boolean;
  rng?: () => number;
}

const KNOWN_SPECTRUM_WEAPON_IDS = new Set([
  'sls_pistol',
  'm870_shotgun',
  'vector_smg',
  'm24_sniper',
  'm79_launcher',
  'combat_knife',
  'x09_railgun',
  'helios_laser',
  'fire_tome',
  'frost_prism',
  'storm_staff',
  'astral_wand',
]);

/**
 * Shared pure TS real-time 2D FPS combat engine for both /re4-arena and /fps-run.
 * Zero DOM / zero Vue / zero audio dependencies so unit tests run directly in Node.
 */
export class FpsArenaEngine {
  readonly board: AttacheCaseBoard;
  readonly ammoMode: ArenaAmmoMode;
  readonly usePlacedWeaponsOnly: boolean;
  private readonly rng: () => number;
  private customWave: ArenaWaveDef | null = null;

  waveKey: ArenaWaveKey;
  weaponPack: ArenaWeaponPack;
  hp = 100;
  maxHp = 100;
  stamina = 100;
  maxStamina = 100;
  knife = 100;
  maxKnife = 100;
  elapsedMs = 0;
  paused = false;
  outcome: 'victory' | 'defeated' | 'evacuated' | null = null;

  guardRemainingMs = 0;
  guardRecoveryMs = 0;
  blindMs = 0;
  shieldReadyMs = 0;
  shieldConsumed = false;
  retreatMs = 0;
  readonly exitMs = 4500;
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
  private readonly guardCooldownMs = 720;
  private readonly executeCost = 8;
  private readonly executeDamage = 105;

  constructor(catalog: GridCaseCatalog, opts?: FpsArenaOptions) {
    this.board = opts?.existingBoard ?? new AttacheCaseBoard(catalog);
    this.ammoMode = opts?.ammoMode ?? 'pool';
    this.usePlacedWeaponsOnly = opts?.usePlacedWeaponsOnly ?? false;
    this.customWave = opts?.customWave ?? null;
    this.rng = opts?.rng ?? Math.random;
    this.maxHp = opts?.maxHp ?? 100;
    this.hp = opts?.initialHp ?? this.maxHp;
    this.knife = opts?.initialKnife ?? 100;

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
    if (!has('ward')) this.board.addItemToTray('ward', 1);
    if (!has('flare')) this.board.addItemToTray('flare', 1);
    if (!has('m870_shotgun')) this.board.addItemToTray('m870_shotgun', 1);
    if (!has('combat_knife')) this.board.addItemToTray('combat_knife', 1);
  }

  private emptyStats(): ArenaStats {
    return {
      shotsFired: 0,
      shotsHit: 0,
      misses: 0,
      headshots: 0,
      legHits: 0,
      parries: 0,
      blocks: 0,
      executions: 0,
      axesShotDown: 0,
      shatters: 0,
      elementalCombos: 0,
      modTriggers: 0,
      modBreakdown: {},
      propsTriggered: 0,
      ricochets: 0,
      damageDealt: 0,
      damageTaken: 0,
      interrupts: 0,
      injuries: [],
    };
  }

  private recordModTrigger(label: string): void {
    this.stats.modTriggers++;
    this.stats.modBreakdown[label] = (this.stats.modBreakdown[label] ?? 0) + 1;
  }

  private getEnemyLaneSide(uid?: string): 'left' | 'center' | 'right' {
    if (!uid) return 'center';
    const living = this.livingEnemies;
    const idx = living.findIndex((e) => e.uid === uid);
    if (living.length <= 1 || idx < 0) return 'center';
    if (living.length === 2) return idx === 0 ? 'left' : 'right';
    return idx === 0 ? 'left' : idx === 1 ? 'center' : 'right';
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
    if (this.ammoMode === 'grid') return weapon.caseAmmoId ?? null;
    return weapon.ammoPool ?? null;
  }

  /** Re-reads placed weapons, grid ammo stacks, and all star adjacency mods from the board. */
  syncFromBoard(): void {
    const legacyMods = this.board.computeWeaponMods();
    const links = this.board.beltLinks();
    this.activeModLinks = [];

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

    for (const id of KNOWN_SPECTRUM_WEAPON_IDS) {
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
          ? resolveSpectrumWeaponSpec(id, summary)
          : resolveRe4WeaponSpec(id, summary);
    }

    specs.flare = resolveSpectrumWeaponSpec('flare');
    for (const w of V2_SPECTRUM_WEAPONS) {
      if (!specs[w.id]) specs[w.id] = w;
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
        if (KNOWN_SPECTRUM_WEAPON_IDS.has(inst.id) && !seen.has(inst.id)) {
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
      if (this.flashCount > 0) {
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

  selectSlot(index: number): ArenaSlotEntry | null {
    if (index < 0 || index >= this.slots.length) return null;
    this.activeSlotIndex = index;
    return this.slots[index];
  }

  get activeSlot(): ArenaSlotEntry {
    return this.slots[this.activeSlotIndex] ?? this.slots[0];
  }

  get activeWeapon(): FpsWeaponSpec {
    const id = this.activeSlot?.weaponId ?? 'sls_pistol';
    return this.activeSpecs[id] ?? this.activeSpecs.sls_pistol;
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
    this.mutator = def.mutator ? CORRIDOR_MUTATORS[def.mutator] : null;
    const stanceMult = this.mutator?.enemyStanceMult ?? 1;
    this.enemies = def.enemies.map((item, idx) => {
      const maxStance = Math.max(10, Math.round(item.spec.maxStance * stanceMult));
      return {
        uid: `E${idx + 1}`,
        spec: item.spec,
        hp: item.spec.maxHp,
        stance: maxStance,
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
    this.elapsedMs = 0;
    this.outcome = null;
    this.guardRemainingMs = 0;
    this.guardRecoveryMs = 0;
    this.blindMs = 0;
    this.shieldReadyMs = 0;
    this.shieldConsumed = false;
    this.retreatMs = 0;
    this.withdrawing = false;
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
    return !!pool && pool.mag < pool.magMax && pool.reserve > 0;
  }

  completeReload(): number {
    const pool = this.activeAmmo;
    if (!pool || pool.reserve <= 0 || pool.mag >= pool.magMax) return 0;
    const needed = pool.magMax - pool.mag;
    const load = Math.min(needed, pool.reserve);
    pool.mag += load;
    pool.reserve -= load;
    if (this.hasCore(this.activeWeapon.id, 'speed_loader')) {
      this.recordModTrigger('快速装弹器');
    }
    this.pushLog(`换弹 +${load}（余备弹 ${pool.reserve}）`);
    return load;
  }

  useHeal(): ArenaEvent | null {
    if (this.outcome || this.healCount <= 0 || this.hp >= this.maxHp) return null;
    let amount = 60;
    if (this.ammoMode === 'grid') {
      const med = this.board.placed.find((i) => {
        const d = this.board.getDef(i);
        return d?.type === 'medical' && (d.healAmount ?? 0) > 0;
      });
      if (!med) return null;
      amount = this.board.getDef(med)?.healAmount ?? 35;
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

  isEnemyInYellowWindow(e: ArenaEnemy): boolean {
    if (e.hp <= 0 || e.downMs > 0 || e.chargeMs <= 0 || e.defended) return false;
    const perfectMs = e.spec.ranged ? this.perfectProjectileMs : this.perfectMeleeMs;
    return e.spec.windupMs - e.chargeMs <= perfectMs;
  }

  isAxeInYellowWindow(axe: ArenaIncomingAxe): boolean {
    return !axe.defended && axe.progress >= 0.6;
  }

  private getGuardKnifeCost(): number {
    return this.hasCore('combat_knife', 'durable_grip') ? 1 : 2;
  }

  /** Shoot a flying axe out of midair (RE4R skill moment + disrupt_core refund). */
  interceptAxe(axeId: string, wx?: number, wy?: number): ArenaEvent | null {
    const idx = this.incomingAxes.findIndex((a) => a.id === axeId);
    if (idx < 0) return null;
    const axe = this.incomingAxes[idx];
    this.incomingAxes.splice(idx, 1);
    this.stats.axesShotDown++;
    this.stats.interrupts++;
    this.stats.shotsHit++;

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
    if (this.paused || this.outcome || this.guardRecoveryMs > 0) return null;
    this.guardRemainingMs = this.guardDurationMs;
    this.guardRecoveryMs = this.guardCooldownMs;
    let markedPerfect = false;
    for (const e of this.livingEnemies) {
      if (e.chargeMs > 0 && !e.defended) {
        const perfect = this.isEnemyInYellowWindow(e);
        e.defended = perfect ? 'perfect' : 'normal';
        if (perfect) markedPerfect = true;
      }
    }
    for (const axe of this.incomingAxes) {
      if (!axe.defended) {
        const perfect = this.isAxeInYellowWindow(axe);
        axe.defended = perfect ? 'perfect' : 'normal';
        if (perfect) markedPerfect = true;
      }
    }
    return {
      kind: 'block',
      label: markedPerfect ? '完美架刀' : '短刀格挡',
      color: markedPerfect ? '#7dd3fc' : '#cbd5e1',
    };
  }

  getExecutionTarget(): ArenaEnemy | null {
    if (this.paused || this.outcome || this.knife < this.executeCost) return null;
    return this.livingEnemies.find((e) => e.downMs > 0) ?? null;
  }

  triggerExecute(): ArenaEvent | null {
    const foe = this.getExecutionTarget();
    if (!foe) return null;
    this.knife = Math.max(0, this.knife - this.executeCost);
    foe.downMs = 0;
    foe.stance = foe.spec.maxStance;
    foe.chargeMs = 0;
    foe.restMs = 900;

    let rawDmg = this.executeDamage;
    let shattered = false;
    if (foe.frozenTimer > 0) {
      rawDmg = Math.round(rawDmg * 2.2);
      foe.frozenTimer = 0;
      foe.chill = 0;
      shattered = true;
      this.stats.shatters++;
      this.stats.elementalCombos++;
    }

    const dealt = Math.min(foe.hp, rawDmg);
    foe.hp = Math.max(0, foe.hp - rawDmg);
    foe.hitFlash = 1;
    foe.recentHitMs = 260;
    this.stats.executions++;
    this.stats.damageDealt += dealt;
    for (const other of this.livingEnemies) {
      other.distance = Math.min(12, other.distance + (other.uid === foe.uid ? 1.8 : 0.9));
    }
    this.checkVictory();
    this.pushLog(`${shattered ? '碎冰处决' : '体术处决'} ${foe.uid} −${dealt}`);
    return {
      kind: shattered ? 'shatter' : 'execute',
      enemyUid: foe.uid,
      dmg: dealt,
      label: shattered ? `碎冰处决 −${dealt}!` : `体术处决 −${dealt}!`,
      color: shattered ? '#38bdf8' : '#facc15',
      big: true,
      isCrit: true,
    };
  }

  private consumeResourceForWeapon(weapon: FpsWeaponSpec): boolean {
    if (weapon.resType === 'ammo') {
      const key = this.getPoolKey(weapon);
      if (!key) return false;
      const pool = this.ammoPools[key];
      if (!pool || pool.mag <= 0) return false;
      pool.mag--;
      if (this.ammoMode === 'grid' && weapon.caseAmmoId) {
        this.consumeGridAmmo(weapon.caseAmmoId, 1);
      }
      return true;
    }
    if (weapon.resType === 'durability') {
      if (this.knife < 2 || this.stamina < 12) return false;
      this.knife = Math.max(0, this.knife - 2);
      this.stamina = Math.max(0, this.stamina - 12);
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
    },
  ): ArenaEvent[] {
    if (this.paused || this.outcome) return [];

    const consume = opts?.consumeResource ?? true;
    if (consume) {
      if (!this.consumeResourceForWeapon(weapon)) return [];
      this.stats.shotsFired++;
    }

    if (pelletHits.length === 0) {
      if (consume) this.stats.misses++;
      this.pushLog(`${weapon.short} 脱靶`);
      return [{ kind: 'miss', label: '脱靶', color: '#94a3b8' }];
    }

    if (consume) this.stats.shotsHit++;

    const totalPellets = Math.max(1, weapon.pellets);
    const dmgPerPellet = (weapon.damage * (opts?.damageMult ?? 1)) / totalPellets;
    const isAp = opts?.apOverride ?? weapon.ap;
    const hasLaser = this.hasCore(weapon.id, 'laser_sight');
    const hasPrecision = this.hasCore(weapon.id, 'precision_core');
    const hasDisrupt = this.hasCore(weapon.id, 'disrupt_core');
    const hasStagger = this.hasCore(weapon.id, 'stagger_muzzle');
    const hasSuper = this.hasCore(weapon.id, 'superconductor_coil');
    const hasChoke = this.hasCore(weapon.id, 'shotgun_choke');
    const hasFrostMag = this.hasCore(weapon.id, 'frost_mag');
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
        isCrit: boolean;
        isArmor: boolean;
        shielded: boolean;
        interrupted: boolean;
        shattered: boolean;
        overloaded: boolean;
        lastWx?: number;
        lastWy?: number;
      }
    >();

    for (const hit of pelletHits) {
      const foe = this.enemies.find((e) => e.uid === hit.enemyUid && e.hp > 0);
      if (!foe) continue;
      if (foe.distance > weapon.range + 0.25) continue;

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
        const near = foe.distance <= 5.5;
        pelletDmg *= (near ? 1.85 : 1.1) * (this.mutator?.headshotMult ?? 1);
        if (near && hasPrecision) {
          pelletDmg *= 1.35;
          this.recordModTrigger('精准机芯');
        }
        stanceLoss = 14 / totalPellets;
        agg.isCrit = true;
      } else if (part === 'weak') {
        pelletDmg *= 2.4 * (hasPrecision ? 1.35 : 1);
        if (hasPrecision) this.recordModTrigger('精准机芯');
        stanceLoss = 22 / totalPellets;
        agg.isCrit = true;
      } else if (part === 'legs') {
        pelletDmg *= 0.65;
        stanceLoss = (26 + (hasStagger && foe.distance <= 5.5 ? 14 : 0)) / totalPellets;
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
      } else if (part === 'body' && hasStagger && foe.distance <= 5.5) {
        stanceLoss += 28 / totalPellets;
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

      let totalDmg = agg.totalDmg;
      let totalStance = agg.totalStance;

      // Cross-system Combo 1: Frost Shatter (2.8x for ice lance, 2.2x for heavy/melee weapon shatter)
      if (!agg.isArmor && canShatterWeapon && foe.frozenTimer > 0) {
        const cryoBonus = this.mutator?.shatterBonusMult ?? 1;
        totalDmg *= (opts?.shatter ? 2.8 : 2.2) * cryoBonus;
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
        totalDmg += 42 * splashMult;
        totalStance += 25;
        foe.burnTimer = 0;
        agg.overloaded = true;
        agg.isCrit = true;
        this.stats.elementalCombos++;
        if (hasSuper) this.recordModTrigger('超导线圈');
        for (const other of this.livingEnemies) {
          if (other.uid === foe.uid) continue;
          const splash = Math.round(28 * splashMult);
          if (other.shieldHp > 0 && this.blindMs <= 0) {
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
      const finalStance = Math.round(totalStance);

      // Shield Guard front energy barrier (bypassed when blinded; AP/overload shreds 2.5x)
      if (foe.shieldHp > 0 && this.blindMs <= 0) {
        const shieldDmg = isAp || agg.overloaded || agg.shattered ? Math.round(finalDmg * 2.5) : Math.max(1, Math.round(finalDmg * 0.3));
        const absorbed = Math.min(foe.shieldHp, shieldDmg);
        foe.shieldHp = Math.max(0, foe.shieldHp - shieldDmg);
        foe.shieldRegenTimerMs = foe.spec.shieldRegenDelayMs ?? 4200;
        foe.hitFlash = 0.7;
        agg.shielded = true;
        this.stats.damageDealt += absorbed;
        if (foe.shieldHp <= 0) {
          foe.downMs = Math.max(foe.downMs, 2400);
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
      const swayDir = this.rng() > 0.5 ? 1 : -1;
      foe.swayVel += swayDir * (agg.isCrit ? 6.8 : agg.isArmor ? 1.8 : 3.5);
      this.stats.damageDealt += finalDmg;

      let secondaryRefund: ArenaEvent['secondaryRefund'];
      if (agg.parts.has('head') && agg.isCrit) {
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

      const chillGain = (opts?.chillAdd ?? 0) + (hasFrostMag && weapon.resType === 'ammo' ? 26 : 0);
      if (chillGain > 0) {
        if (hasFrostMag && weapon.resType === 'ammo') this.recordModTrigger('寒霜弹匣');
        foe.chill = Math.min(100, foe.chill + chillGain * (this.mutator?.chillAddMult ?? 1));
        if (foe.chill >= 100 && foe.frozenTimer <= 0) {
          foe.frozenTimer = 4.0;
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
      if (agg.interrupted && foe.chargeMs > 0) {
        foe.chargeMs = 0;
        foe.defended = null;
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

      // Single aggregated knockback (stagger_muzzle keeps shotgun targets in execution range!)
      if (foe.hp > 0 && !agg.isArmor) {
        const isShotgun = weapon.optic === 'ghost_ring';
        const launch = isShotgun && !hasStagger && !foe.spec.elite && foe.distance <= 2.6;
        const push = isShotgun && hasStagger
          ? 0.25
          : launch
            ? 3.2
            : isShotgun
              ? 1.5
              : weapon.paradigm === 'melee'
                ? 0.65
                : 0.45;
        foe.distance = Math.min(12.5, foe.distance + push);
        if (launch) {
          foe.chargeMs = 0;
          foe.defended = null;
          foe.downMs = Math.max(foe.downMs, 2600);
        }
      }

      if (foe.hp > 0 && foe.stance <= 0 && foe.downMs <= 0) {
        foe.downMs = 3000;
        foe.stance = foe.spec.maxStance;
        foe.chargeMs = 0;
        foe.defended = null;
      }

      const tag = agg.shattered
        ? `碎冰 −${finalDmg}!`
        : agg.overloaded
          ? `过载 −${finalDmg}!`
          : agg.interrupted
            ? `打断 −${finalDmg}!`
            : agg.isArmor
              ? `跳弹 −${finalDmg}`
              : agg.parts.has('head') && agg.isCrit
                ? `爆头 −${finalDmg}!`
                : agg.parts.has('weak')
                  ? `弱点 −${finalDmg}!`
                  : `−${finalDmg}`;
      const color = agg.shattered
        ? '#38bdf8'
        : agg.overloaded
          ? '#c084fc'
          : agg.isArmor
            ? '#94a3b8'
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
        dmg: finalDmg,
        wx: agg.lastWx,
        wy: agg.lastWy,
        label: tag,
        color,
        big: agg.isCrit || agg.interrupted || agg.shattered || agg.overloaded,
        isArmor: agg.isArmor,
        isCrit: agg.isCrit,
        resourceRefund: refund,
        secondaryRefund,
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
      foe.chargeMs = 0;
      foe.defended = null;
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
      const dealt = Math.round(damage * (foe.distance <= 6 ? 1 : 0.72));
      foe.hp = Math.max(0, foe.hp - dealt);
      foe.stance = Math.max(0, foe.stance - Math.round(dealt * 0.35));
      foe.hitFlash = 1;
      foe.recentHitMs = 260;
      foe.distance = Math.min(12.5, foe.distance + 1.4);
      if (opts?.burn) {
        foe.burnTimer = 3.5;
        foe.burnTick = 0.4;
      }
      if (foe.hp > 0 && foe.stance <= 0 && foe.downMs <= 0) {
        foe.downMs = 2800;
        foe.stance = foe.spec.maxStance;
        foe.chargeMs = 0;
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
      this.pushLog('引爆燃爆油桶！范围火焰爆发');
      events.push({
        kind: 'prop',
        wx,
        wy,
        label: '油桶爆燃!',
        color: '#f97316',
        big: true,
        isCrit: true,
      });
      for (const foe of this.livingEnemies) {
        const distDiff = Math.abs(foe.distance - prop.distance);
        const falloff = distDiff <= 2.8 ? 1 : distDiff <= 5.2 ? 0.68 : 0.4;
        const dmg = Math.round(88 * falloff);
        const stanceLoss = Math.round(36 * falloff);
        if (foe.shieldHp > 0 && this.blindMs <= 0) {
          foe.shieldHp = Math.max(0, foe.shieldHp - Math.round(dmg * 1.4));
        } else {
          foe.hp = Math.max(0, foe.hp - dmg);
        }
        foe.stance = Math.max(0, foe.stance - stanceLoss);
        foe.burnTimer = 4.0;
        foe.burnTick = 0.4;
        foe.hitFlash = 1;
        foe.recentHitMs = 260;
        if (foe.hp > 0 && foe.stance <= 0 && foe.downMs <= 0) {
          foe.downMs = 3000;
          foe.stance = foe.spec.maxStance;
          foe.chargeMs = 0;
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
      this.pushLog('击爆高压电箱！全场电弧麻痹');
      events.push({
        kind: 'prop',
        wx,
        wy,
        label: '高压电弧!',
        color: '#38bdf8',
        big: true,
        isCrit: true,
      });
      for (const foe of this.livingEnemies) {
        let dmg = Math.round(45 * splashMult);
        const overloaded = foe.burnTimer > 0;
        if (overloaded) {
          dmg += Math.round(42 * splashMult);
          foe.burnTimer = 0;
          this.stats.elementalCombos++;
        }
        if (foe.shieldHp > 0 && this.blindMs <= 0) {
          foe.shieldHp = Math.max(0, foe.shieldHp - Math.round(dmg * 2.2));
        } else {
          foe.hp = Math.max(0, foe.hp - dmg);
        }
        foe.stunMs = Math.max(foe.stunMs, 2200);
        foe.chargeMs = 0;
        foe.defended = null;
        foe.hitFlash = 1;
        this.stats.damageDealt += dmg;
        events.push({
          kind: overloaded ? 'overload' : 'chain',
          enemyUid: foe.uid,
          dmg,
          label: overloaded ? `连锁过载 −${dmg}!` : `麻痹 −${dmg}`,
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

  step(dtSec: number): ArenaEvent[] {
    if (this.paused || this.outcome) return [];
    const dtMs = dtSec * 1000;
    this.elapsedMs += dtMs;
    const events: ArenaEvent[] = [];

    this.stamina = Math.min(this.maxStamina, this.stamina + dtSec * 10);
    this.guardRemainingMs = Math.max(0, this.guardRemainingMs - dtMs);
    this.guardRecoveryMs = Math.max(0, this.guardRecoveryMs - dtMs);
    this.blindMs = Math.max(0, this.blindMs - dtMs);
    this.shieldReadyMs = Math.max(0, this.shieldReadyMs - dtMs);

    if (this.withdrawing) {
      this.retreatMs = Math.min(this.exitMs, this.retreatMs + dtMs);
      if (this.retreatMs >= this.exitMs) {
        this.outcome = 'evacuated';
        this.pushLog('成功撤离走廊');
        return events;
      }
    } else {
      this.retreatMs = Math.max(0, this.retreatMs - dtMs * 0.6);
    }

    for (const foe of this.enemies) {
      if (foe.hp <= 0) continue;
      if (foe.hitFlash > 0) foe.hitFlash = Math.max(0, foe.hitFlash - dtSec * 6.5);
      if (foe.recentHitMs > 0) foe.recentHitMs = Math.max(0, foe.recentHitMs - dtMs);
      if (foe.slowMs > 0) foe.slowMs = Math.max(0, foe.slowMs - dtMs);
      if (foe.legStagger > 0) foe.legStagger = Math.max(0, foe.legStagger - dtSec * 3.8);

      foe.swayVel += -foe.swayAngle * 46 * dtSec;
      foe.swayVel *= Math.pow(0.06, dtSec);
      foe.swayAngle += foe.swayVel * dtSec;
      foe.visualDistance += (foe.distance - foe.visualDistance) * Math.min(1, dtSec * 9.5);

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

      if (foe.downMs > 0) {
        foe.downMs = Math.max(0, foe.downMs - dtMs);
        continue;
      }
      if (foe.stunMs > 0) {
        foe.stunMs = Math.max(0, foe.stunMs - dtMs);
        continue;
      }
      if (this.blindMs > 0) continue;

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

      if (foe.restMs > 0) {
        foe.restMs = Math.max(0, foe.restMs - dtMs);
        continue;
      }

      const legSlow = foe.slowMs > 0 ? 0.6 : 1;
      const enrageSpeed = foe.enraged ? 1.45 : 1;
      const effSpeed =
        foe.spec.speed * slowMult * legSlow * enrageSpeed * (this.mutator?.enemySpeedMult ?? 1);
      const effWindupMs = foe.spec.windupMs * (foe.enraged ? 0.72 : 1);

      if (foe.chargeMs > 0) {
        foe.chargeMs += dtMs;
        if (foe.chargeMs >= effWindupMs) {
          foe.chargeMs = 0;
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
              durationMs: 950,
              damage: foe.spec.damage,
              xOffset: (this.rng() - 0.5) * 40,
              defended: foe.defended,
            };
            foe.defended = null;
            this.incomingAxes.push(axe);
            this.pushLog(`${foe.uid} 掷出飞斧！`);
            events.push({
              kind: 'axe_throw',
              enemyUid: foe.uid,
              label: '飞斧来袭!',
              color: '#fbbf24',
            });
          } else {
            events.push(this.resolveEnemyAttack(foe));
          }
        }
        continue;
      }

      if (foe.distance > foe.spec.range) {
        foe.distance = Math.max(foe.spec.range, foe.distance - effSpeed * dtSec);
      } else {
        foe.chargeMs = 10;
      }
    }

    for (let i = this.incomingAxes.length - 1; i >= 0; i--) {
      const axe = this.incomingAxes[i];
      axe.progress += dtMs / axe.durationMs;
      if (axe.progress >= 1) {
        this.incomingAxes.splice(i, 1);
        events.push(this.resolveIncomingAxeHit(axe));
      }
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

  private resolveIncomingAxeHit(axe: ArenaIncomingAxe): ArenaEvent {
    const cost = this.getGuardKnifeCost();
    const laneSide = this.getEnemyLaneSide(axe.enemyUid);
    if (axe.defended === 'perfect' && this.knife >= cost) {
      this.knife = Math.max(0, this.knife - cost);
      this.stats.parries++;
      this.pushLog(`完美弹开飞斧 (${axe.enemyUid})`);
      return {
        kind: 'parry',
        enemyUid: axe.enemyUid,
        label: '弹开飞斧!',
        color: '#7dd3fc',
        big: true,
        isCrit: true,
      };
    }
    if (axe.defended === 'normal') {
      const hasDurable = this.hasCore('combat_knife', 'durable_grip');
      if (hasDurable) this.recordModTrigger('耐用刀柄');
      const chip = Math.ceil(axe.damage * (this.knife >= cost ? 0.3 : 0.65));
      if (this.knife >= cost) this.knife = Math.max(0, this.knife - cost);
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

    const shielded = this.tryConsumeShieldOrWard(`${axe.enemyUid} 飞斧`, axe.damage);
    if (shielded) return { ...shielded, enemyUid: axe.enemyUid };

    this.hp = Math.max(0, this.hp - axe.damage);
    this.stats.damageTaken += axe.damage;
    this.recordInjury(`${axe.enemyUid} 飞斧`, axe.damage, '未格挡或未击落', laneSide);
    if (this.hp <= 0) this.outcome = 'defeated';
    this.pushLog(`被飞斧命中 −${axe.damage} HP`);
    return {
      kind: 'hurt',
      enemyUid: axe.enemyUid,
      dmg: axe.damage,
      label: `飞斧 −${axe.damage}`,
      color: '#f87171',
      big: true,
      laneSide,
    };
  }

  private resolveEnemyAttack(foe: ArenaEnemy): ArenaEvent {
    const def = foe.defended;
    foe.defended = null;
    const cost = this.getGuardKnifeCost();
    const laneSide = this.getEnemyLaneSide(foe.uid);

    if (def === 'perfect' && this.knife >= cost) {
      this.knife = Math.max(0, this.knife - cost);
      this.stats.parries++;
      if (!foe.spec.ranged) {
        const loss = Math.ceil(foe.spec.maxStance * 0.6);
        foe.stance = Math.max(0, foe.stance - loss);
        if (foe.stance <= 0) {
          foe.downMs = 3000;
          foe.stance = foe.spec.maxStance;
        }
      }
      this.pushLog(`完美弹反 ${foe.uid}`);
      return {
        kind: 'parry',
        enemyUid: foe.uid,
        label: foe.spec.ranged ? '弹开飞斧!' : '完美弹反!',
        color: '#7dd3fc',
        big: true,
        isCrit: true,
      };
    }

    if (def === 'normal') {
      const hasDurable = this.hasCore('combat_knife', 'durable_grip');
      if (hasDurable) this.recordModTrigger('耐用刀柄');
      const chip = Math.ceil(foe.spec.damage * (this.knife >= cost ? 0.3 : 0.65));
      if (this.knife >= cost) this.knife = Math.max(0, this.knife - cost);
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
      };
    }

    const shielded = this.tryConsumeShieldOrWard(`${foe.uid} ${foe.spec.name}`, foe.spec.damage);
    if (shielded) return { ...shielded, enemyUid: foe.uid };

    this.hp = Math.max(0, this.hp - foe.spec.damage);
    this.stats.damageTaken += foe.spec.damage;
    this.recordInjury(`${foe.uid} ${foe.spec.name}`, foe.spec.damage, '未防御近战命中', laneSide);
    if (this.hp <= 0) this.outcome = 'defeated';
    this.pushLog(`${foe.uid} 命中 −${foe.spec.damage} HP`);
    return {
      kind: 'hurt',
      enemyUid: foe.uid,
      dmg: foe.spec.damage,
      label: `受击 −${foe.spec.damage}`,
      color: '#f87171',
      big: true,
      laneSide,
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

    const notes: string[] = [];
    const topMod = Object.entries(this.stats.modBreakdown).sort((a, b) => b[1] - a[1])[0];
    if (topMod) {
      notes.push(`配件「${topMod[0]}」本战共触发 ${topMod[1]} 次。`);
    }
    if (this.stats.propsTriggered > 0) {
      notes.push(`本战引爆/触发走廊机关 ${this.stats.propsTriggered} 次，联动爆发 ${this.stats.elementalCombos} 次。`);
    }
    if (this.stats.axesShotDown > 0) {
      notes.push(`凌空击落飞斧 ${this.stats.axesShotDown} 次，成功化解远程施压。`);
    }
    if (this.stats.injuries.length > 0) {
      const worst = [...this.stats.injuries].sort((a, b) => b.dmg - a.dmg)[0];
      notes.push(`${worst.timeSec}s 因「${worst.note}」承受 ${worst.source} −${worst.dmg} HP。`);
    } else if (this.stats.misses >= 4) {
      notes.push(`本战零受伤，但脱靶消耗了 ${this.stats.misses} 发资源。`);
    } else {
      notes.push('本战零受伤完成清场。');
    }

    return {
      outcome: this.outcome ?? 'victory',
      durationSec: Number((this.elapsedMs / 1000).toFixed(1)),
      mutator: this.mutator ?? undefined,
      buildSide: {
        activeWeapons: this.slots.filter((s) => s.kind === 'weapon').map((s) => s.label),
        activeModLinks: [...this.activeModLinks],
        modTriggers: this.stats.modTriggers,
        modBreakdown: { ...this.stats.modBreakdown },
        elementalCombos: this.stats.elementalCombos,
        shatters: this.stats.shatters,
        propsTriggered: this.stats.propsTriggered,
        remainingAmmo,
        remainingHp: this.hp,
        remainingKnife: this.knife,
        shieldConsumed: this.shieldConsumed,
      },
      reactionSide: {
        shotsFired: this.stats.shotsFired,
        shotsHit: this.stats.shotsHit,
        misses: this.stats.misses,
        accuracyPct:
          this.stats.shotsFired > 0
            ? Math.round((this.stats.shotsHit / this.stats.shotsFired) * 100)
            : 0,
        headshots: this.stats.headshots,
        legHits: this.stats.legHits,
        parries: this.stats.parries,
        blocks: this.stats.blocks,
        executions: this.stats.executions,
        axesShotDown: this.stats.axesShotDown,
        interrupts: this.stats.interrupts,
        ricochets: this.stats.ricochets,
        damageDealt: this.stats.damageDealt,
        damageTaken: this.stats.damageTaken,
        injuries: [...this.stats.injuries],
      },
      tacticalNotes: notes.slice(0, 4),
    };
  }

  private checkVictory(): void {
    if (!this.outcome && this.enemies.length > 0 && this.enemies.every((e) => e.hp <= 0)) {
      this.outcome = 'victory';
      this.pushLog('威胁已清除');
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
