import type { GridCaseCatalog } from '../../packages/schema/grid-case.ts';
import { AttacheCaseBoard } from '../../packages/shared/case/engine/case-board.ts';
import type { Part } from '../../packages/modules/depth-combat/engine/track.ts';
import {
  V2_SPECTRUM_WEAPONS,
  resolveRe4ModSummary,
  resolveRe4WeaponSpec,
  type FpsWeaponSpec,
  type Re4ModSummary,
} from '../../packages/modules/depth-combat/engine/fps-weapons.ts';
import {
  createTargetStatus,
  resolveChainLightningTargets,
  stepTargetStatus,
  type ChainCandidate,
  type TargetStatusState,
} from '../../packages/modules/depth-combat/engine/fps-ballistics.ts';

export type ArenaWaveKey = 'mixed' | 'near' | 'elite' | 'gauntlet';
export type ArenaWeaponPack = 'rpd_case' | 're4_expanded' | 'v2_experimental';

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
  progress: number; // 0 (at thrower) -> 1 (hits player)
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
  /** Smoothly interpolated distance for visual knockback sliding. */
  visualDistance: number;
  chargeMs: number;
  restMs: number;
  slowMs: number;
  downMs: number;
  hitFlash: number;
  swayAngle: number;
  swayVel: number;
  decals: ArenaEnemyDecal[];
  recentHitPart?: Part;
  defended: 'perfect' | 'normal' | null;
  revealed: boolean;
  recentHitMs: number;
}

export interface ArenaEvent {
  kind: 'shot' | 'hit' | 'miss' | 'hurt' | 'parry' | 'block' | 'execute' | 'flash' | 'burn' | 'shatter' | 'reload' | 'heal' | 'aoe' | 'chain' | 'axe_throw' | 'axe_intercept';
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
  key: ArenaWaveKey;
  label: string;
  desc: string;
  enemies: Array<{ spec: ArenaEnemySpec; distance: number }>;
}

const INFECTED: ArenaEnemySpec = {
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
};

const THROWER: ArenaEnemySpec = {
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
};

const LATCHER: ArenaEnemySpec = {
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
};

const BRUTE: ArenaEnemySpec = {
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
};

export const ARENA_WAVES: readonly ArenaWaveDef[] = [
  {
    key: 'mixed',
    label: '交叉火力',
    desc: '近距感染者 + 后排飞斧投掷手',
    enemies: [
      { spec: INFECTED, distance: 5.4 },
      { spec: THROWER, distance: 8.6 },
    ],
  },
  {
    key: 'near',
    label: '双近敌',
    desc: '练习打腿跪倒与体术处决省弹',
    enemies: [
      { spec: INFECTED, distance: 4.5 },
      { spec: INFECTED, distance: 7.2 },
    ],
  },
  {
    key: 'elite',
    label: '电锯精英',
    desc: '幼体 + 未知重甲电锯（非 AP 胸甲跳弹）',
    enemies: [
      { spec: LATCHER, distance: 5.0 },
      { spec: BRUTE, distance: 8.2 },
    ],
  },
  {
    key: 'gauntlet',
    label: '高压三敌',
    desc: '双感染者 + 投掷手满编压力测试',
    enemies: [
      { spec: INFECTED, distance: 4.4 },
      { spec: THROWER, distance: 8.8 },
      { spec: INFECTED, distance: 6.8 },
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

export interface ArenaStats {
  shotsFired: number;
  shotsHit: number;
  misses: number;
  headshots: number;
  parries: number;
  blocks: number;
  executions: number;
  axesShotDown: number;
  shatters: number;
  damageDealt: number;
  damageTaken: number;
  interrupts: number;
}

/**
 * Pure TS real-time 2D FPS RE4R combat simulation engine for /re4-arena.
 * Zero DOM / zero Vue / zero audio dependencies so unit tests run directly in Node.
 */
export class Re4ArenaEngine {
  readonly board: AttacheCaseBoard;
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
  retreatMs = 0;
  readonly exitMs = 4500;
  withdrawing = false;

  enemies: ArenaEnemy[] = [];
  incomingAxes: ArenaIncomingAxe[] = [];
  private axeSeq = 0;
  ammoPools: Record<string, ArenaAmmoPool> = {};
  flashCount = 2;
  healCount = 2;
  slots: ArenaSlotEntry[] = [];
  activeSlotIndex = 0;
  activeMods: Record<string, Re4ModSummary> = {};
  activeSpecs: Record<string, FpsWeaponSpec> = {};
  stats: ArenaStats = this.emptyStats();
  log: string[] = [];

  private readonly perfectMeleeMs = 185;
  private readonly perfectProjectileMs = 350;
  private readonly guardDurationMs = 520;
  private readonly guardCooldownMs = 720;
  private readonly executeCost = 8;
  private readonly executeDamage = 105;

  constructor(
    catalog: GridCaseCatalog,
    waveKey: ArenaWaveKey = 'mixed',
    weaponPack: ArenaWeaponPack = 'rpd_case',
  ) {
    this.board = new AttacheCaseBoard(catalog);
    // Give the arena a generous tactical loadout so players can test laser/choke/speed_loader right away.
    this.ensureArenaAttachments();
    this.waveKey = waveKey;
    this.weaponPack = weaponPack;
    this.syncFromBoard();
    this.resetWave(waveKey);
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
      parries: 0,
      blocks: 0,
      executions: 0,
      axesShotDown: 0,
      shatters: 0,
      damageDealt: 0,
      damageTaken: 0,
      interrupts: 0,
    };
  }

  private pushLog(msg: string): void {
    this.log.unshift(`${(this.elapsedMs / 1000).toFixed(1)}s ${msg}`);
    if (this.log.length > 40) this.log.pop();
  }

  /** Re-reads placed weapons and adjacency mods from the live attache case board. */
  syncFromBoard(): void {
    const mods = this.board.computeWeaponMods();
    const links = this.board.beltLinks();

    const collectLabels = (weaponCaseId: string, extra?: string[]) => {
      const target = this.board.placed.find((i) => i.id === weaponCaseId);
      const labels = new Set<string>(extra ?? []);
      if (target) {
        for (const l of links) {
          if (l.targetUid === target.uid) {
            const src = this.board.placed.find((i) => i.uid === l.sourceUid);
            if (src) labels.add(this.board.getDef(src)?.name ?? src.id);
          }
        }
      }
      return [...labels];
    };

    const pistolMod = resolveRe4ModSummary({
      ...mods.pistol,
      activeLabels: collectLabels('sls_pistol', mods.pistol.activeLabels),
    });
    const shotgunMod = resolveRe4ModSummary({
      ...mods.shotgun,
      activeLabels: collectLabels('m870_shotgun', mods.shotgun.activeLabels),
    });

    this.activeMods = {
      sls_pistol: pistolMod,
      m870_shotgun: shotgunMod,
      combat_knife: resolveRe4ModSummary({ activeLabels: collectLabels('combat_knife') }),
    };

    const specs: Record<string, FpsWeaponSpec> = {
      sls_pistol: resolveRe4WeaponSpec('sls_pistol', {
        ...mods.pistol,
        activeLabels: pistolMod.activeLabels,
      }),
      m870_shotgun: resolveRe4WeaponSpec('m870_shotgun', {
        ...mods.shotgun,
        activeLabels: shotgunMod.activeLabels,
      }),
      combat_knife: resolveRe4WeaponSpec('combat_knife'),
      flare: resolveRe4WeaponSpec('flare'),
      vector_smg: resolveRe4WeaponSpec('vector_smg'),
      m24_sniper: resolveRe4WeaponSpec('m24_sniper'),
      m79_launcher: resolveRe4WeaponSpec('m79_launcher'),
    };
    for (const w of V2_SPECTRUM_WEAPONS) {
      specs[w.id] = w;
    }
    this.activeSpecs = specs;

    // Update ammo pool caps while preserving current ammo ratios
    this.ensurePool('pistol', specs.sls_pistol.magSize, 40);
    this.ensurePool('shotgun', specs.m870_shotgun.magSize, 18);
    this.ensurePool('smg', specs.vector_smg.magSize, 99);
    this.ensurePool('rifle', specs.m24_sniper.magSize, 15);
    this.ensurePool('grenade', specs.m79_launcher.magSize, 6);

    this.rebuildSlots();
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
    if (this.weaponPack === 'rpd_case') {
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
      // Experimental pack exposes Heavy Sci-Fi + Elemental Magic directly in 3D corridor.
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
    if (w.resType !== 'ammo' || !w.ammoPool) return null;
    return this.ammoPools[w.ammoPool] ?? null;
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

  get livingEnemies(): ArenaEnemy[] {
    return this.enemies
      .filter((e) => e.hp > 0)
      .sort((a, b) => a.distance - b.distance);
  }

  resetWave(waveKey: ArenaWaveKey = this.waveKey): void {
    this.waveKey = waveKey;
    const def = ARENA_WAVES.find((w) => w.key === waveKey) ?? ARENA_WAVES[0];
    this.enemies = def.enemies.map((item, idx) => ({
      uid: `E${idx + 1}`,
      spec: item.spec,
      hp: item.spec.maxHp,
      stance: item.spec.maxStance,
      distance: item.distance,
      visualDistance: item.distance,
      chargeMs: 0,
      restMs: 400 + idx * 350,
      slowMs: 0,
      downMs: 0,
      hitFlash: 0,
      swayAngle: 0,
      swayVel: 0,
      decals: [],
      defended: null,
      revealed: !item.spec.hidden,
      recentHitMs: 0,
      ...createTargetStatus(),
    }));
    this.incomingAxes = [];
    this.axeSeq = 0;
    this.hp = this.maxHp;
    this.stamina = this.maxStamina;
    this.knife = this.maxKnife;
    this.flashCount = 2;
    this.healCount = 2;
    this.elapsedMs = 0;
    this.outcome = null;
    this.guardRemainingMs = 0;
    this.guardRecoveryMs = 0;
    this.blindMs = 0;
    this.shieldReadyMs = 0;
    this.retreatMs = 0;
    this.withdrawing = false;
    this.stats = this.emptyStats();
    this.log = [];
    this.refillAllAmmo();
    this.rebuildSlots();
    this.pushLog(`开始波次：${def.label}`);
  }

  refillAllAmmo(): void {
    this.ammoPools.pistol = { mag: this.activeSpecs.sls_pistol.magSize, magMax: this.activeSpecs.sls_pistol.magSize, reserve: 40 };
    this.ammoPools.shotgun = { mag: this.activeSpecs.m870_shotgun.magSize, magMax: this.activeSpecs.m870_shotgun.magSize, reserve: 18 };
    this.ammoPools.smg = { mag: this.activeSpecs.vector_smg.magSize, magMax: this.activeSpecs.vector_smg.magSize, reserve: 99 };
    this.ammoPools.rifle = { mag: this.activeSpecs.m24_sniper.magSize, magMax: this.activeSpecs.m24_sniper.magSize, reserve: 15 };
    this.ammoPools.grenade = { mag: this.activeSpecs.m79_launcher.magSize, magMax: this.activeSpecs.m79_launcher.magSize, reserve: 6 };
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
    this.pushLog(`换弹 +${load}（余备弹 ${pool.reserve}）`);
    return load;
  }

  useHeal(): ArenaEvent | null {
    if (this.outcome || this.healCount <= 0 || this.hp >= this.maxHp) return null;
    this.healCount--;
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + 60);
    this.rebuildSlots();
    const healed = this.hp - before;
    this.pushLog(`急救喷雾 +${healed} HP`);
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

  /** Shoot a flying axe out of midair (RE4R signature skill moment). */
  interceptAxe(axeId: string, wx?: number, wy?: number): ArenaEvent | null {
    const idx = this.incomingAxes.findIndex((a) => a.id === axeId);
    if (idx < 0) return null;
    const axe = this.incomingAxes[idx];
    this.incomingAxes.splice(idx, 1);
    this.stats.axesShotDown++;
    this.stats.interrupts++;
    this.stats.shotsHit++;
    this.pushLog(`凌空击落飞斧 (${axe.enemyUid})`);
    return {
      kind: 'axe_intercept',
      enemyUid: axe.enemyUid,
      wx,
      wy,
      label: '击落飞斧!',
      color: '#fbbf24',
      big: true,
      isCrit: true,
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
    const dealt = Math.min(foe.hp, this.executeDamage);
    foe.hp = Math.max(0, foe.hp - this.executeDamage);
    foe.hitFlash = 1;
    foe.recentHitMs = 260;
    this.stats.executions++;
    this.stats.damageDealt += dealt;
    // Knock back nearby enemies RE4R roundhouse style
    for (const other of this.livingEnemies) {
      other.distance = Math.min(12, other.distance + (other.uid === foe.uid ? 1.8 : 0.9));
    }
    this.checkVictory();
    this.pushLog(`体术处决 ${foe.uid} −${dealt}`);
    return {
      kind: 'execute',
      enemyUid: foe.uid,
      dmg: dealt,
      label: `体术处决 −${dealt}!`,
      color: '#facc15',
      big: true,
      isCrit: true,
    };
  }

  /**
   * Consumes ammo/durability for one trigger pull and resolves hits or true miss.
   * Multi-pellet weapons (M870 8 pellets) aggregate damage per target and apply knockback ONCE.
   */
  fireWeapon(
    weapon: FpsWeaponSpec,
    pelletHits: readonly PelletHitInput[],
    opts?: { consumeResource?: boolean; damageMult?: number; apOverride?: boolean; chillAdd?: number; burn?: boolean; shatter?: boolean },
  ): ArenaEvent[] {
    if (this.paused || this.outcome) return [];

    const consume = opts?.consumeResource ?? true;
    if (consume) {
      if (weapon.resType === 'ammo' && weapon.ammoPool) {
        const pool = this.ammoPools[weapon.ammoPool];
        if (!pool || pool.mag <= 0) return [];
        pool.mag--;
      } else if (weapon.resType === 'durability') {
        if (this.knife < 2 || this.stamina < 12) return [];
        this.knife = Math.max(0, this.knife - 2);
        this.stamina = Math.max(0, this.stamina - 12);
      } else if (weapon.resType === 'consumable') {
        if (this.flashCount <= 0) return [];
        this.flashCount--;
        this.rebuildSlots();
      }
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
    const hasPrecision = this.hasCore(weapon.id, 'precision_core');
    const hasDisrupt = this.hasCore(weapon.id, 'disrupt_core');

    // Aggregate per enemy so multi-pellet hits apply knockback only ONCE per target.
    const perEnemy = new Map<
      string,
      {
        enemy: ArenaEnemy;
        totalDmg: number;
        totalStance: number;
        parts: Set<Part>;
        isCrit: boolean;
        isArmor: boolean;
        interrupted: boolean;
        shattered: boolean;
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
          parts: new Set<Part>(),
          isCrit: false,
          isArmor: false,
          interrupted: false,
          shattered: false,
          lastWx: hit.wx,
          lastWy: hit.wy,
        };
        perEnemy.set(foe.uid, agg);
      }
      if (hit.wx !== undefined) agg.lastWx = hit.wx;
      if (hit.wy !== undefined) agg.lastWy = hit.wy;

      const part = hit.part;
      agg.parts.add(part);

      // Armor / unrevealed shell ricochet check
      if ((part === 'shell' || (foe.spec.elite && part === 'body')) && !isAp && !opts?.shatter) {
        agg.totalDmg += Math.max(1, dmgPerPellet * 0.22);
        agg.totalStance += 2;
        agg.isArmor = true;
        if (hit.lx !== undefined && hit.ly !== undefined) {
          foe.decals.push({ lx: hit.lx, ly: hit.ly, kind: 'hole' });
          if (foe.decals.length > 32) foe.decals.shift();
        }
        continue;
      }

      if (hit.lx !== undefined && hit.ly !== undefined) {
        const decalKind = weapon.id === 'helios' || weapon.id === 'x09' || opts?.burn ? 'scorch' : 'blood';
        foe.decals.push({ lx: hit.lx, ly: hit.ly, kind: decalKind });
        if (foe.decals.length > 32) foe.decals.shift();
      }

      let pelletDmg = dmgPerPellet;
      let stanceLoss = 10 / totalPellets;

      if (part === 'head') {
        const near = foe.distance <= 5.5;
        pelletDmg *= near ? 1.85 : 1.1;
        if (near && hasPrecision) pelletDmg *= 1.35;
        stanceLoss = 14 / totalPellets;
        agg.isCrit = true;
      } else if (part === 'weak') {
        pelletDmg *= 2.4 * (hasPrecision ? 1.35 : 1);
        stanceLoss = 22 / totalPellets;
        agg.isCrit = true;
      } else if (part === 'legs') {
        pelletDmg *= 0.65;
        stanceLoss = 26 / totalPellets;
        foe.slowMs = Math.max(foe.slowMs, 2200);
      } else if (part === 'hand') {
        pelletDmg = Math.max(5 / totalPellets, pelletDmg * 0.4);
        if (foe.chargeMs > 0) {
          pelletDmg += hasDisrupt ? 20 / totalPellets : 0;
          agg.interrupted = true;
        }
      }

      // Shatter frozen target (2.8x crit)
      if (opts?.shatter && foe.frozenTimer > 0) {
        pelletDmg *= 2.8;
        foe.frozenTimer = 0;
        foe.chill = 0;
        agg.shattered = true;
        agg.isCrit = true;
        this.stats.shatters++;
      }

      agg.totalDmg += pelletDmg;
      agg.totalStance += stanceLoss;
    }

    const events: ArenaEvent[] = [];
    for (const agg of perEnemy.values()) {
      const foe = agg.enemy;
      const finalDmg = Math.max(1, Math.round(agg.totalDmg));
      const finalStance = Math.round(agg.totalStance);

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
      // 2d_fps_v2 spring recoil impulse scaled by impact severity
      const swayDir = Math.random() > 0.5 ? 1 : -1;
      foe.swayVel += swayDir * (agg.isCrit ? 6.5 : agg.isArmor ? 1.8 : 3.5);
      this.stats.damageDealt += finalDmg;

      if (agg.parts.has('head') && agg.isCrit) this.stats.headshots++;

      if (opts?.burn) {
        foe.burnTimer = 3.5;
        foe.burnTick = 0.4;
      }
      if (opts?.chillAdd && opts.chillAdd > 0) {
        foe.chill = Math.min(100, foe.chill + opts.chillAdd);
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

      if (agg.interrupted && foe.chargeMs > 0) {
        foe.chargeMs = 0;
        foe.defended = null;
        foe.restMs = Math.max(foe.restMs, 2600);
        this.stats.interrupts++;
      }

      // Single aggregated knockback per weapon shot
      if (foe.hp > 0 && !agg.isArmor) {
        const launch = weapon.optic === 'ghost_ring' && !foe.spec.elite && foe.distance <= 2.6;
        const push = launch ? 3.2 : weapon.optic === 'ghost_ring' ? 1.5 : weapon.paradigm === 'melee' ? 0.65 : 0.45;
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
        : agg.isArmor
          ? '#94a3b8'
          : agg.isCrit
            ? '#f43f5e'
            : agg.interrupted
              ? '#fbbf24'
              : '#f8fafc';

      events.push({
        kind: agg.shattered ? 'shatter' : 'hit',
        enemyUid: foe.uid,
        dmg: finalDmg,
        wx: agg.lastWx,
        wy: agg.lastWy,
        label: tag,
        color,
        big: agg.isCrit || agg.interrupted || agg.shattered,
        isArmor: agg.isArmor,
        isCrit: agg.isCrit,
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
      const res = this.fireWeapon(
        this.activeSpecs.storm_staff,
        [{ enemyUid: uid, part: 'body' }],
        { consumeResource: idx === 0, damageMult: dmg / this.activeSpecs.storm_staff.damage, apOverride: idx === 0 },
      );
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

      // Spring-damped hit sway recoil (matching 2d_fps_v2 physics)
      foe.swayVel += -foe.swayAngle * 46 * dtSec;
      foe.swayVel *= Math.pow(0.06, dtSec);
      foe.swayAngle += foe.swayVel * dtSec;

      // Smooth knockback sliding instead of teleporting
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
      if (this.blindMs > 0) continue;
      if (foe.restMs > 0) {
        foe.restMs = Math.max(0, foe.restMs - dtMs);
        continue;
      }

      const legSlow = foe.slowMs > 0 ? 0.6 : 1;
      const effSpeed = foe.spec.speed * slowMult * legSlow;

      if (foe.chargeMs > 0) {
        foe.chargeMs += dtMs;
        if (foe.chargeMs >= foe.spec.windupMs) {
          foe.chargeMs = 0;
          foe.restMs = foe.spec.restMs;
          if (foe.spec.ranged) {
            // Thrower launches a physical rotating axe that can be shot down or parried!
            const axe: ArenaIncomingAxe = {
              id: `axe_${++this.axeSeq}`,
              enemyUid: foe.uid,
              startDist: foe.distance,
              progress: 0,
              durationMs: 950,
              damage: foe.spec.damage,
              xOffset: (Math.random() - 0.5) * 40,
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
            const ev = this.resolveEnemyAttack(foe);
            events.push(ev);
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

    // Advance incoming thrown axes
    for (let i = this.incomingAxes.length - 1; i >= 0; i--) {
      const axe = this.incomingAxes[i];
      axe.progress += dtMs / axe.durationMs;
      if (axe.progress >= 1) {
        this.incomingAxes.splice(i, 1);
        const ev = this.resolveIncomingAxeHit(axe);
        events.push(ev);
      }
    }

    this.checkVictory();
    return events;
  }

  private resolveIncomingAxeHit(axe: ArenaIncomingAxe): ArenaEvent {
    if (axe.defended === 'perfect' && this.knife >= 2) {
      this.knife = Math.max(0, this.knife - 2);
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
      const chip = Math.ceil(axe.damage * (this.knife >= 2 ? 0.3 : 0.65));
      if (this.knife >= 2) this.knife = Math.max(0, this.knife - 2);
      this.stats.blocks++;
      this.hp = Math.max(0, this.hp - chip);
      this.stats.damageTaken += chip;
      if (this.hp <= 0) this.outcome = 'defeated';
      return { kind: 'block', enemyUid: axe.enemyUid, dmg: chip, label: `挡斧 −${chip}`, color: '#e2e8f0' };
    }

    const hasWard = this.hasCore('sls_pistol', 'ward') || this.hasCore('m870_shotgun', 'ward');
    if (hasWard && this.shieldReadyMs <= 0) {
      this.shieldReadyMs = 8500;
      this.pushLog('护盾机芯抵挡飞斧');
      return { kind: 'block', enemyUid: axe.enemyUid, label: '护盾挡斧!', color: '#c084fc', big: true };
    }

    this.hp = Math.max(0, this.hp - axe.damage);
    this.stats.damageTaken += axe.damage;
    if (this.hp <= 0) this.outcome = 'defeated';
    this.pushLog(`被飞斧命中 −${axe.damage} HP`);
    return { kind: 'hurt', enemyUid: axe.enemyUid, dmg: axe.damage, label: `飞斧 −${axe.damage}`, color: '#f87171', big: true };
  }

  private resolveEnemyAttack(foe: ArenaEnemy): ArenaEvent {
    const def = foe.defended;
    foe.defended = null;

    if (def === 'perfect' && this.knife >= 2) {
      this.knife = Math.max(0, this.knife - 2);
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
      const chip = Math.ceil(foe.spec.damage * (this.knife >= 2 ? 0.3 : 0.65));
      if (this.knife >= 2) this.knife = Math.max(0, this.knife - 2);
      this.stats.blocks++;
      this.hp = Math.max(0, this.hp - chip);
      this.stats.damageTaken += chip;
      if (this.hp <= 0) this.outcome = 'defeated';
      return { kind: 'block', enemyUid: foe.uid, dmg: chip, label: `格挡 −${chip}`, color: '#e2e8f0' };
    }

    // Check ward shield core adjacency
    const hasWard = this.hasCore('sls_pistol', 'ward') || this.hasCore('m870_shotgun', 'ward');
    if (hasWard && this.shieldReadyMs <= 0) {
      this.shieldReadyMs = 8500;
      this.pushLog(`护盾机芯抵挡 ${foe.uid}`);
      return { kind: 'block', enemyUid: foe.uid, label: '护盾吸收!', color: '#c084fc', big: true };
    }

    this.hp = Math.max(0, this.hp - foe.spec.damage);
    this.stats.damageTaken += foe.spec.damage;
    if (this.hp <= 0) this.outcome = 'defeated';
    this.pushLog(`${foe.uid} 命中 −${foe.spec.damage} HP`);
    return {
      kind: 'hurt',
      enemyUid: foe.uid,
      dmg: foe.spec.damage,
      label: `受击 −${foe.spec.damage}`,
      color: '#f87171',
      big: true,
    };
  }

  private checkVictory(): void {
    if (!this.outcome && this.enemies.length > 0 && this.enemies.every((e) => e.hp <= 0)) {
      this.outcome = 'victory';
      this.pushLog('威胁已清除');
    }
  }
}
