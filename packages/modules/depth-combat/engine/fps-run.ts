import type { GridCaseCatalog } from '../../../schema/grid-case.ts';
import { AttacheCaseBoard, type CaseInstance } from '../../../shared/case/engine/case-board.ts';
import { removeUnits } from '../../../shared/case/engine/stack.ts';
import { CORRIDOR_ROOMS, type CorridorRoomConfig } from '../../../combat-core/corridor-rooms.ts';
import { startArena, makeSeededRng } from './corridor-adapter.ts';
import {
  EXTRACTION_MELEE_FLAGS,
  FULL_MELEE_TRIAL_FLAGS,
  NO_MELEE_FLAGS,
} from './drill-corridor.ts';
import { AXE, PIPE } from './melee.ts';
import {
  carriedTray,
  clearGroundLoot,
  combineKit,
  equipKit,
  equipSurvivalStarterKit,
  formulas,
  isFieldKit,
  isFiniteCarry,
  kitRecipes,
  organizeLoot,
  planKitRepair,
  transferKit,
} from './field-kit.ts';
import {
  CORRIDOR_MUTATORS,
  ENEMY_SPECS,
  ROGUELITE_ENEMY_SPECS,
  type ArenaEnemySpec,
  type FpsArenaEngine,
  type FpsArenaOptions,
  type ArenaBattleReport,
  type ArenaWaveDef,
  type CorridorMutatorId,
} from './fps-arena-engine.ts';
import {
  applyFpsRunPresetToBoard,
  createFpsRunCatalog,
  estimateCaseInstanceValue,
  SURVIVAL_CRAFT_OUTPUTS,
  SURVIVAL_REPAIR_SPEC,
  type FpsRunPresetId,
} from './fps-run-catalog.ts';

export type FpsRunPhase =
  | 'prep'
  | 'combat'
  | 'report'
  | 'draft'
  | 'shop'
  | 'extract'
  | 'route'
  | 'ended';

export type FpsRunMode = 'classic' | 'extraction';

export interface FpsRunMetaBonuses {
  packTier?: number;
  safePocketTier?: number;
  barterTier?: number;
  bladeTier?: number;
}

export interface FpsRunOptions {
  mode?: FpsRunMode;
  weaponBases?: FpsArenaOptions['weaponBases'];
  maxRooms?: number;
  extractionInterval?: number;
  meta?: FpsRunMetaBonuses;
  meleeFeatures?: Readonly<import('./drill-corridor.ts').MeleeFeatureFlags>;
  finiteCarry?: boolean;
  directCraft?: boolean;
}

export interface ExtractedItemRecord {
  id: string;
  name: string;
  count: number;
  durability?: number;
  value: number;
  lootTier?: 'contraband' | 'relic' | 'gear';
}

export interface ShopOffer {
  id: string;
  title: string;
  tag: string;
  desc: string;
  baseValue: number;
  requiredValue: number;
  markupRatio: number;
  rewards?: Array<{ itemId: string; count: number; label: string }>;
  healHp?: number;
  repairKnife?: number;
  repairMelee?: number;
  purchased: boolean;
}

export interface BarterCandidate {
  uid: string;
  id: string;
  name: string;
  zone: 'gear' | 'store';
  count: number;
  value: number;
  cells: number;
  lootTier?: 'contraband' | 'relic' | 'gear';
  locked: boolean;
  protectedReason?: string;
}

export function loadingBayWave(
  front = 8,
  rear = 10,
  spec: ArenaEnemySpec = ENEMY_SPECS.infected,
): ArenaWaveDef {
  return {
    key: 'run_s1',
    room: 'loading',
    label: '装卸大厅 · 双线逼近',
    desc: '两名感染者从两翼稳步逼近。瞄准头部或腿部破势省弹，盲目泼射躯干会迅速耗尽备弹。',
    props: [{ kind: 'barrel', distance: 7.9, lane: 1 }],
    enemies: [
      { spec, distance: front },
      { spec, distance: rear },
    ],
  };
}
export type RunRouteSceneKey = 'armory' | 'arcane' | 'safehouse';

export const BENCHMARK_SEEDS = [17, 8, 42, 9, 91, 106] as const;

export interface RunDraftOption {
  id: string;
  itemId: string;
  extraItemId?: string;
  extraCount?: number;
  title: string;
  tag: string;
  shapeLabel: string;
  desc: string;
  rarity: 'relic' | 'weapon' | 'mod' | 'supply' | 'contraband';
}

export function draftRewards(option: RunDraftOption) {
  const items = [{ itemId: option.itemId, count: 1 }];
  if (option.extraItemId) items.push({ itemId: option.extraItemId, count: option.extraCount ?? 1 });
  return items;
}

export interface RunRouteChoice {
  id: 'armory' | 'arcane' | 'blackmarket' | 'safehouse';
  sceneKey: RunRouteSceneKey;
  title: string;
  tag: string;
  desc: string;
  tradeoffNote: string;
  mutator?: CorridorMutatorId;
  rewards: Array<{ itemId: string; count: number; label: string }>;
  repairKnife?: number;
  healHp?: number;
  nextWave: ArenaWaveDef;
}

export interface StageRunReport {
  stageIndex: number;
  stageLabel: string;
  report: ArenaBattleReport;
  routeTitle?: string;
  weapons: string[];
  draftTitle?: string;
  barterNotes?: string[];
}

export interface RunSummary {
  outcome: 'victory' | 'defeated';
  extractionStatus: 'extracted' | 'deep_extracted' | 'kia' | 'classic_win';
  seed: number;
  stagesCleared: number;
  totalStages: number;
  grade: 'S' | 'A' | 'B' | 'C';
  accuracyPct: number;
  totalModTriggers: number;
  totalCombos: number;
  totalPropsTriggered: number;
  totalDamageTaken: number;
  finalHp: number;
  finalKnife: number;
  medals: string[];
  extractionMultiplier: number;
  extractedValue: number;
  extractedItems: ExtractedItemRecord[];
  rescuedItems: ExtractedItemRecord[];
  lostValue: number;
}

const CLASSIC_DRAFT_POOL: readonly RunDraftOption[] = [
  {
    id: 'draft_frost_mag',
    itemId: 'frost_mag',
    title: '寒霜弹匣',
    tag: 'L 型跨系遗物',
    shapeLabel: '2格 L型 · 1☆ · ◆56',
    desc: '实弹枪械命中附寒 +26，冻结后可切霰弹或处决触发 2.2× 碎冰暴击。',
    rarity: 'relic',
  },
  {
    id: 'draft_flux_conduit',
    itemId: 'flux_conduit',
    title: '聚能转接环',
    tag: 'T 型双星遗物',
    shapeLabel: '2格 T型 · 2☆ · ◆64',
    desc: '任意实弹爆头或凌空断斧时，同步回魔 +22 并降低重火热量 28%。',
    rarity: 'relic',
  },
  {
    id: 'draft_m24_sniper',
    itemId: 'm24_sniper',
    extraItemId: 'heavy_round',
    extraCount: 6,
    title: 'M24 穿甲狙击 + AP×6',
    tag: '穿甲重狙',
    shapeLabel: '3×2 格 · ◆82',
    desc: '高倍光学镜 + 穿甲贯穿，一击击穿重甲精英与能量盾卫正面护盾。',
    rarity: 'weapon',
  },
  {
    id: 'draft_m79_launcher',
    itemId: 'm79_launcher',
    extraItemId: 'heavy_round',
    extraCount: 4,
    title: 'M79 榴弹发射器 + AP×4',
    tag: '高爆 AOE',
    shapeLabel: '3×2 格 · ◆84',
    desc: '重力抛射高爆榴弹，无视重甲范围破势与震退压制集群。',
    rarity: 'weapon',
  },
  {
    id: 'draft_astral_wand',
    itemId: 'astral_wand',
    title: '星界魔杖',
    tag: '多目标追踪',
    shapeLabel: '2×2 格 · ◆76',
    desc: '右键扫描锁定最多 6 个目标，左键齐射穿甲追踪飞弹引爆过载。',
    rarity: 'weapon',
  },
  {
    id: 'draft_vector_smg',
    itemId: 'vector_smg',
    extraItemId: 'pistol_round',
    extraCount: 10,
    title: 'Vector 冲锋枪 + 9mm×10',
    tag: '全自动压制',
    shapeLabel: '2×2 格 · ◆62',
    desc: '920 RPM 极速扫腿与叠加寒意，高速敌群压制的利器。',
    rarity: 'weapon',
  },
  {
    id: 'draft_speed_loader',
    itemId: 'speed_loader',
    title: '快速装弹器',
    tag: '星标配件',
    shapeLabel: '1格 · 1☆ · ◆38',
    desc: '星标指向枪械：换弹时间 ×0.72，后坐回正速度显著加快。',
    rarity: 'mod',
  },
  {
    id: 'draft_shotgun_choke',
    itemId: 'shotgun_choke',
    title: '霰弹收束器',
    tag: '星标配件',
    shapeLabel: '1格 · 1☆ · ◆36',
    desc: '星标指向霰弹/手枪/冲锋：大幅收束散布圈 ×0.68，中距弹丸更集中。',
    rarity: 'mod',
  },
  {
    id: 'draft_precision_core',
    itemId: 'precision_core',
    title: '精准机芯',
    tag: '星标配件',
    shapeLabel: '1格 · 1☆ · ◆42',
    desc: '星标指向任意武器：近距爆头与弱点伤害再乘 1.35×。',
    rarity: 'mod',
  },
  {
    id: 'draft_mixed_supply',
    itemId: 'mixed_herb',
    extraItemId: 'flare',
    extraCount: 1,
    title: '混合草药 + 闪光弹',
    tag: '救急补给',
    shapeLabel: '1格 + 1格 · ◆46',
    desc: '提供 +75 HP 紧急回复与一枚全场致盲 3.5s 的战术闪光弹。',
    rarity: 'supply',
  },
];

const EXTENDED_EXTRACTION_DRAFT_POOL: readonly RunDraftOption[] = [
  ...CLASSIC_DRAFT_POOL,
  {
    id: 'draft_m14_dmr',
    itemId: 'm14_dmr',
    extraItemId: 'heavy_round',
    extraCount: 6,
    title: 'M14 精确步枪 + AP×6',
    tag: '新武器 · 半自动精确',
    shapeLabel: '2×3 格 · ◆78',
    desc: '中距半自动高伤点射，兼顾爆头倍率与破势效率，也可在黑市高价抵扣。',
    rarity: 'weapon',
  },
  {
    id: 'draft_tesla_projector',
    itemId: 'tesla_projector',
    title: '弧光投射器',
    tag: '新武器 · 等离子过载',
    shapeLabel: '3×2 格 · ◆82',
    desc: '不消耗占格弹药的等离子重火，命中燃烧目标立即触发全场过载爆破。',
    rarity: 'weapon',
  },
  {
    id: 'draft_void_lance',
    itemId: 'void_lance',
    title: '虚空长矛',
    tag: '新武器 · 魔力穿甲',
    shapeLabel: '1×3 格 · ◆80',
    desc: '细长 3 格高单发穿甲雷击法器，自带 AP 贯穿直击重盾与精英弱点。',
    rarity: 'weapon',
  },
  {
    id: 'draft_cryo_lens',
    itemId: 'cryo_lens',
    title: '寒冰棱镜',
    tag: 'L 型异形遗物',
    shapeLabel: '2格 L型 · 1☆ · ◆62',
    desc: '星标指向现代枪械：实弹命中附寒 +34，碎冰暴击倍率再 +0.3×。',
    rarity: 'relic',
  },
  {
    id: 'draft_chain_capacitor',
    itemId: 'chain_capacitor',
    title: '连锁电容',
    tag: 'L 型异形遗物',
    shapeLabel: '2格 L型 · 1☆ · ◆62',
    desc: '星标指向电/等离子武器：增伤 +15%，过载爆破与全场溅射伤害显著强化。',
    rarity: 'relic',
  },
  {
    id: 'draft_void_lens',
    itemId: 'void_lens',
    title: '裂隙透镜',
    tag: 'T 型双星遗物',
    shapeLabel: '2格 T型 · 2☆ · ◆68',
    desc: '星标指向任意武器：爆头/弱点 ×1.25、破势 +50%，破盾瞬间回魔与排热。',
    rarity: 'relic',
  },
  {
    id: 'draft_blood_pact_grip',
    itemId: 'blood_pact_grip',
    title: '血契握把',
    tag: 'U 型异形遗物',
    shapeLabel: '5格 U型 · 1☆ · ◆65',
    desc: '星标指向近战武器：近战与处决伤害 +25%、处决回血 +8 HP，格挡刀耗 +2。',
    rarity: 'relic',
  },
  {
    id: 'draft_thermal_vent',
    itemId: 'thermal_vent',
    title: '散热阀门',
    tag: 'U 型异形遗物',
    shapeLabel: '3格 U型 · 1☆ · ◆60',
    desc: '星标指向重火/魔法武器：热耗与魔耗降低 22%，基础伤害 -5%。',
    rarity: 'relic',
  },
  {
    id: 'draft_cryo_arc_kit',
    itemId: 'cryo_catalyst',
    extraItemId: 'gunsmith_kit',
    extraCount: 1,
    title: '冷凝触媒 + 枪械保养组',
    tag: '双竞争原料',
    shapeLabel: '1格 + 1格 · ◆70',
    desc: '可在整备台分别二选一合成寒霜遗物与枪械配件，或拆单抵扣黑市补给。',
    rarity: 'mod',
  },
  {
    id: 'draft_sealed_isotope',
    itemId: 'sealed_isotope',
    title: '密封同位素罐',
    tag: '高价值撤离战利品',
    shapeLabel: '2×2 占4格 · ◆96',
    desc: '无战斗属性。撑到第 5 房撤离可获巨额局外配给，也可在黑市忍痛换大批救命弹药。',
    rarity: 'contraband',
  },
  {
    id: 'draft_blackbox_recorder',
    itemId: 'blackbox_recorder',
    title: '战术黑匣子',
    tag: '高价值撤离战利品',
    shapeLabel: '1×3 占3格 · ◆74',
    desc: '横向占 3 格的高价值军用黑匣。留着带出撤离，还是折价换一管急救喷雾？',
    rarity: 'contraband',
  },
  {
    id: 'draft_crystalline_sample',
    itemId: 'crystalline_sample',
    title: '异域晶簇',
    tag: '高价值撤离战利品',
    shapeLabel: 'L型 占3格 · ◆68',
    desc: 'L 型异常结晶，挤压星标走线，撤离变现与黑市抵扣的硬通货。',
    rarity: 'contraband',
  },
  {
    id: 'draft_encrypted_drive',
    itemId: 'encrypted_drive',
    extraItemId: 'spray',
    extraCount: 1,
    title: '加密军用盘 + 急救喷雾',
    tag: '战利品与急救',
    shapeLabel: '1×2 格 + 1 格 · ◆74',
    desc: '紧凑 2 格加密盘（◆48）配一罐 +60 HP 急救喷雾（◆26），进退皆宜。',
    rarity: 'contraband',
  },
];

const EARLY_SURVIVAL_DRAFTS: readonly RunDraftOption[] = [
  {
    id: 'draft_survival_bundle',
    itemId: 'sticks',
    extraItemId: 'string',
    extraCount: 1,
    title: '制箭木条束 + 备用弦绳',
    tag: '原始求生补给',
    shapeLabel: '1格 + 1格 · ◆18',
    desc: '补充削箭木条束与修弓弦绳，稳住前期弓/弩远程续航。',
    rarity: 'supply',
  },
  {
    id: 'draft_piercer_pack',
    itemId: 'piercer',
    extraItemId: 'scrap',
    extraCount: 1,
    title: '破甲弩矢 + 维修铁片',
    tag: '破盾穿甲备品',
    shapeLabel: '1格 + 1格 · ◆28',
    desc: '携带破甲弩矢应对护盾与重甲，附带铁片供修理小刀或简易弩。',
    rarity: 'supply',
  },
  {
    id: 'draft_early_drive',
    itemId: 'encrypted_drive',
    extraItemId: 'scrap',
    extraCount: 1,
    title: '加密军用盘 + 铁片',
    tag: '高价值战利品',
    shapeLabel: '1×2 格 + 1 格 · ◆58',
    desc: '2 格高价值战利品（◆48），留到第 5 房撤离变现或在黑市抵扣急需物资。',
    rarity: 'contraband',
  },
];

const LATE_TIER_WEAPON_IDS = new Set([
  'x09_railgun',
  'helios_laser',
  'tesla_projector',
  'astral_wand',
  'void_lance',
  'm24_sniper',
  'm79_launcher',
]);

const MUTATOR_KEYS = Object.keys(CORRIDOR_MUTATORS) as CorridorMutatorId[];

export function scaleEnemyForDepth(spec: ArenaEnemySpec, depthTier: number): ArenaEnemySpec {
  if (depthTier <= 0) return spec;
  return {
    ...spec,
    maxHp: Math.round(spec.maxHp * (1 + 0.24 * depthTier)),
    maxStance: Math.round(spec.maxStance * (1 + 0.18 * depthTier)),
    damage: Math.round(spec.damage * (1 + 0.15 * depthTier)),
    maxShield: spec.maxShield ? Math.round(spec.maxShield * (1 + 0.22 * depthTier)) : undefined,
  };
}

/**
 * Pure TS tactical 2D FPS roguelite run controller.
 * Supports both classic 3-stage verification and 5-room extraction cycles with
 * post-room high-markup barter shops, deep-sector push risk, and safe-pocket rescue.
 * Zero DOM / zero Vue / zero audio dependencies.
 */
export class FpsRunController {
  readonly catalog: GridCaseCatalog;
  readonly board: AttacheCaseBoard;
  readonly seed: number;
  readonly mode: FpsRunMode;
  readonly extractionInterval: number;
  readonly meta: Required<FpsRunMetaBonuses>;
  private readonly encounterRng: () => number;

  phase: FpsRunPhase = 'prep';
  stageIndex = 0;
  totalStages: number;
  hp = 100;
  maxHp = 100;
  knife = 60;
  maxKnife = 100;
  outcome: 'victory' | 'defeated' | null = null;
  extractionStatus: RunSummary['extractionStatus'] | null = null;
  activePreset: FpsRunPresetId | null = 'precision_exec';
  activeCombat: FpsArenaEngine | null = null;
  reports: StageRunReport[] = [];
  currentDrafts: RunDraftOption[] = [];
  currentShopOffers: ShopOffer[] = [];
  currentRoutes: RunRouteChoice[] = [];
  selectedRouteTitle = '';
  emergencyNote = '';
  milestoneNote = '';
  lastShopNote = '';
  nextWave: ArenaWaveDef;
  private draftPickedIds = new Set<string>();
  private readonly allRecipes: NonNullable<GridCaseCatalog['recipes']>;
  private readonly weaponBases?: FpsArenaOptions['weaponBases'];
  private readonly customMeleeFeatures?: Readonly<import('./drill-corridor.ts').MeleeFeatureFlags>;
  private readonly finiteCarryOpt: boolean;
  private readonly directCraftOpt: boolean;
  readonly lockedIngredients = new Set<string>();
  // Keep the full withdrawal reserved through crafting/undo. Only an explicit return releases it.
  readonly pendingWithdrawals = new Map<string, { id: string; count: number; value: number }>();

  constructor(
    seed = 42,
    catalog?: GridCaseCatalog,
    battle?: { arena: FpsArenaEngine; wave: ArenaWaveDef },
    options?: FpsRunOptions,
  ) {
    this.seed = seed;
    this.weaponBases = options?.weaponBases;
    this.customMeleeFeatures = options?.meleeFeatures;
    this.mode = options?.mode ?? 'classic';
    this.finiteCarryOpt = options?.finiteCarry ?? this.mode === 'extraction';
    this.directCraftOpt = options?.directCraft ?? this.mode === 'extraction';
    this.extractionInterval = Math.max(2, options?.extractionInterval ?? 5);
    this.meta = {
      packTier: Math.max(0, Math.min(2, options?.meta?.packTier ?? 0)),
      safePocketTier: Math.max(0, Math.min(2, options?.meta?.safePocketTier ?? 0)),
      barterTier: Math.max(0, Math.min(3, options?.meta?.barterTier ?? 0)),
      bladeTier: Math.max(0, Math.min(2, options?.meta?.bladeTier ?? 0)),
    };
    this.totalStages =
      this.mode === 'extraction' ? (options?.maxRooms ?? 10) : 3;
    this.maxHp = 100 + this.meta.bladeTier * 10;
    this.hp = this.maxHp;
    this.knife = Math.min(this.maxKnife, 60 + this.meta.bladeTier * 20);
    this.encounterRng = makeSeededRng(seed);
    this.catalog = catalog ?? createFpsRunCatalog();
    this.allRecipes = [...(this.catalog.recipes ?? [])];
    if (battle) {
      this.board = battle.arena.board;
      this.nextWave = battle.wave;
      this.activeCombat = battle.arena;
      this.phase = 'combat';
      return;
    }
    this.board = new AttacheCaseBoard(this.catalog);
    if (this.isExtractionMode) {
      this.activePreset = null;
      equipSurvivalStarterKit(
        this.board,
        this.meta.packTier,
        this.finiteCarryOpt,
        this.directCraftOpt,
      );
      this.syncExtractionRecipes();
    } else {
      applyFpsRunPresetToBoard(this.board, 'precision_exec');
    }
    this.nextWave = this.buildStageOneWave();
  }

  /** Progressively unlocks survival & mid-game recipes in extraction mode so Room 1 stays uncluttered. */
  extractionRecipesAt(stageIndex: number) {
    const all = this.allRecipes;
    const stage0 = new Set(['craft_simple_knife', 'craft_bow', 'craft_arrow', 'craft_mixed_herb']);
    const stage1 = new Set([...stage0, 'craft_crossbow', 'craft_bolt', 'craft_piercer']);
    if (stageIndex === 0) return all.filter((r) => stage0.has(r.id));
    if (stageIndex === 1) return all.filter((r) => stage1.has(r.id));
    return [...all];
  }

  syncExtractionRecipes(): void {
    if (!this.isExtractionMode) return;
    const allowed = this.extractionRecipesAt(this.stageIndex);
    if (this.board.recipes === this.catalog.recipes) {
      (this.board as unknown as { recipes: typeof allowed }).recipes = [...allowed];
    } else {
      this.board.recipes.splice(0, this.board.recipes.length, ...allowed);
    }
  }

  get isExtractionMode(): boolean {
    return this.mode === 'extraction';
  }

  get currentCycleNumber(): number {
    return Math.floor(this.stageIndex / this.extractionInterval) + 1;
  }

  get roomsUntilExtraction(): number {
    if (!this.isExtractionMode) return Math.max(0, this.totalStages - this.stageIndex);
    const rem = this.extractionInterval - (this.stageIndex % this.extractionInterval);
    return rem;
  }

  get extractionMultiplier(): number {
    if (!this.isExtractionMode) return 1;
    const completedCycles = Math.floor(
      this.reports.filter((r) => r.report.outcome === 'victory').length / this.extractionInterval,
    );
    return completedCycles >= 2 || this.stageIndex >= this.extractionInterval ? 1.35 : 1;
  }

  private enemyTable() {
    return this.isExtractionMode ? ROGUELITE_ENEMY_SPECS : ENEMY_SPECS;
  }

  private jitterDist(base: number): number {
    return Number((base + (this.encounterRng() * 1.1 - 0.5)).toFixed(1));
  }

  private pickMutator(): CorridorMutatorId {
    const idx = Math.floor(this.encounterRng() * MUTATOR_KEYS.length);
    return MUTATOR_KEYS[Math.min(MUTATOR_KEYS.length - 1, Math.max(0, idx))];
  }

  private buildStageOneWave(): ArenaWaveDef {
    if (this.isExtractionMode) {
      return {
        key: 'extract_r1',
        room: 'corridor',
        corridorRoom: 'narrow_corridor',
        label: '第 1 房 · 装卸窄廊（白手求生）',
        desc: '有限后墙窄廊，无爆炸机关。用亲手制作的木弓拉满控腿或爆头，贴身切简易小刀格挡/精防接踢击。',
        mutator: this.pickMutator(),
        props: [],
        enemies: [
          { spec: ROGUELITE_ENEMY_SPECS.infected, distance: this.jitterDist(7.0) },
          { spec: ROGUELITE_ENEMY_SPECS.infected, distance: this.jitterDist(9.4) },
        ],
      };
    }
    return {
      mutator: this.pickMutator(),
      ...loadingBayWave(this.jitterDist(8), this.jitterDist(10), ENEMY_SPECS.infected),
    };
  }

  private buildStageTwoRoutePool(): RunRouteChoice[] {
    const mArmory = this.pickMutator();
    const mArcane = this.pickMutator();
    const mMarket = this.pickMutator();
    const E = this.enemyTable();

    return [
      {
        id: 'armory',
        sceneKey: 'armory',
        title: '军械重火库',
        tag: '重火 / 破盾线',
        desc: '遭遇能量盾卫与飞斧投掷手，入场前领取 X-09 电磁轨炮、超导核与穿甲弹。',
        tradeoffNote: '放弃魔导元素装备与草药补给，优先强化穿甲破盾。',
        mutator: mArmory,
        rewards: [
          { itemId: 'x09_railgun', count: 1, label: 'X-09 电磁轨炮' },
          { itemId: 'flux_core', count: 1, label: '超导核（可制线圈/护盾）' },
          { itemId: 'heavy_round', count: 6, label: '重型穿甲弹 ×6' },
        ],
        nextWave: {
          key: 'run_s2_armory',
          label: '军械外廊 · 盾卫伏击',
          desc: '能量盾卫正面抗实弹：射击电箱破盾、AP 贯通、打腿破势跪倒或致盲绕盾。',
          mutator: mArmory,
          props: [
            { kind: 'electric_box', distance: 5.4, lane: 1 },
            { kind: 'barrel', distance: 7.4, lane: -1 },
          ],
          enemies: [
            { spec: E.shield_guard, distance: this.jitterDist(5.2) },
            { spec: E.thrower, distance: this.jitterDist(8.4) },
          ],
        },
      },
      {
        id: 'arcane',
        sceneKey: 'arcane',
        title: '异常魔导室',
        tag: '元素 / 控再生',
        desc: '遭遇再生体精英与幼体，入场前领取凛冬冰霜、炽炎法典与精密零件。',
        tradeoffNote: '放弃重火破甲线，优先补齐冰火异常与燃烧压制。',
        mutator: mArcane,
        rewards: [
          { itemId: 'frost_prism', count: 1, label: '凛冬冰霜' },
          { itemId: 'fire_tome', count: 1, label: '炽炎法典' },
          { itemId: 'precision_parts', count: 1, label: '精密零件（破势/刀柄）' },
          { itemId: 'green_herb', count: 1, label: '绿色草药' },
        ],
        nextWave: {
          key: 'run_s2_arcane',
          label: '魔导隔间 · 再生狂潮',
          desc: '再生体精英会持续回血：射击油桶或用火焰/冰冻压制再生。',
          mutator: mArcane,
          props: [
            { kind: 'barrel', distance: 5.6, lane: -1 },
            { kind: 'electric_box', distance: 6.9, lane: 1 },
          ],
          enemies: [
            { spec: E.latcher, distance: this.jitterDist(4.3) },
            { spec: E.regenerator, distance: this.jitterDist(6.4) },
            { spec: E.latcher, distance: this.jitterDist(7.5) },
          ],
        },
      },
      {
        id: 'blackmarket',
        sceneKey: 'safehouse',
        title: '黑市改装间',
        tag: '混搭 / 跨系遗物',
        desc: '遭遇近敌与投掷手，入场前领取跨系遗物与高频火力补充。',
        tradeoffNote: '没有恢复草药，但可立刻搭建「实弹 × 元素」混搭。',
        mutator: mMarket,
        rewards: [
          { itemId: 'flux_conduit', count: 1, label: '聚能转接环（T型遗物）' },
          { itemId: 'vector_smg', count: 1, label: 'Vector 冲锋枪' },
          { itemId: 'pistol_round', count: 10, label: '9mm 弹药 ×10' },
        ],
        nextWave: {
          key: 'run_s2_market',
          label: '黑市暗廊 · 交叉火网',
          desc: '近敌逼近，击爆电箱拖住前排，给拦截后排飞斧留出时间。',
          mutator: mMarket,
          props: [{ kind: 'electric_box', distance: 5.9, lane: -1 }],
          enemies: [
            { spec: E.latcher, distance: this.jitterDist(4.2) },
            { spec: E.thrower, distance: this.jitterDist(8.3) },
          ],
        },
      },
    ];
  }

  private buildFinalWave(mutator: CorridorMutatorId): ArenaWaveDef {
    const E = this.enemyTable();
    return {
      key: 'run_s3_final',
      room: 'junction',
      label: '核心封锁线 · 交叉终战',
      desc: '感染者与投掷手掩护重甲电锯精英。瞄准头部或用穿甲武器破甲，半血后精英会狂暴。',
      mutator,
      props: [
        { kind: 'barrel', distance: 5.5, lane: -1 },
        { kind: 'electric_box', distance: 7.4, lane: 1 },
      ],
      enemies: [
        { spec: E.infected, distance: this.jitterDist(4.8) },
        { spec: E.thrower, distance: this.jitterDist(8.6) },
        { spec: { ...E.brute, hidden: false }, distance: this.jitterDist(9.4) },
      ],
    };
  }

  /**
   * 5-room extraction cycle route generator:
   * Tightens free ammo handouts so players feel real scarcity and must weigh carrying contraband
   * to the Room 5 extraction lift vs trading high-value loot in the post-room black-market shop.
   */
  private buildExtractionRoutesForNextRoom(nextRoomIdx: number): RunRouteChoice[] {
    const depthTier = Math.floor(nextRoomIdx / this.extractionInterval);
    const stepInCycle = nextRoomIdx % this.extractionInterval; // 1, 2, 3, 4 (0 is start of cycle 2)
    const S = (id: keyof typeof ROGUELITE_ENEMY_SPECS) =>
      scaleEnemyForDepth(ROGUELITE_ENEMY_SPECS[id], depthTier);
    const mA = this.pickMutator();
    const mB = this.pickMutator();
    const roomNum = nextRoomIdx + 1;

    // Room 5 or Room 10: Extraction Lift Boss Gate!
    if (stepInCycle === this.extractionInterval - 1) {
      const bossWave: ArenaWaveDef = {
        key: `extract_gate_r${roomNum}`,
        room: 'junction',
        corridorRoom: 'sealed_room',
        label: `第 ${roomNum} 房 · 升降梯封闭封锁线（守关战）`,
        desc: '封闭守关战！封锁执行者·铁幕镇守撤离升降梯，利用破甲矢/打腿跪倒开盾或侧翼电箱局部麻痹破局。',
        mutator: mA,
        props: [{ kind: 'electric_box', distance: 6.6, lane: 1 }],
        enemies: [
          { spec: { ...S('crawler'), hidden: false }, distance: this.jitterDist(4.8) },
          { spec: S('warden'), distance: this.jitterDist(8.4) },
        ],
      };
      return [
        {
          id: 'armory',
          sceneKey: 'armory',
          title: `强袭撤离井（第 ${roomNum} 房守关）`,
          tag: '高价值战利品 · 撤离门前',
          desc: '直扑升降梯主井，回收战术黑匣子（◆74）与破甲弩矢 ×2 + 铁片，迎战守关铁幕！',
          tradeoffNote: '无战前生命恢复，携带黑匣子会占去 3 格空间。',
          mutator: mA,
          rewards: [
            { itemId: 'blackbox_recorder', count: 1, label: '战术黑匣子（◆74 · 3格战利品）' },
            { itemId: 'piercer', count: 2, label: '破甲弩矢 ×2' },
            { itemId: 'scrap', count: 1, label: '铁片 ×1' },
          ],
          nextWave: bossWave,
        },
        {
          id: 'safehouse',
          sceneKey: 'safehouse',
          title: `维修旁道切入（第 ${roomNum} 房守关）`,
          tag: '应急喘息 · 撤离门前',
          desc: '绕行电梯检修井，拾取铁片/绳子各 1 与一枚闪光弹并包扎 +15 HP，稳妥迎战守关执行者。',
          tradeoffNote: '放弃额外黑匣子，优先修理装备与保命撤离。',
          mutator: mA,
          rewards: [
            { itemId: 'flare', count: 1, label: '战术闪光弹 ×1' },
            { itemId: 'scrap', count: 1, label: '铁片 ×1' },
            { itemId: 'string', count: 1, label: '绳子 ×1' },
          ],
          repairKnife: 18,
          healHp: 15,
          nextWave: bossWave,
        },
      ];
    }

    // Room 6 (start of Deep Sector Cycle 2)
    if (stepInCycle === 0) {
      return [
        {
          id: 'armory',
          sceneKey: 'armory',
          title: `深层军械封锁廊（第 ${roomNum} 房）`,
          tag: '深层区 · 估值×1.35',
          desc: '深入二层封锁区：猎杀者与能量盾卫协同防守，缴获加密军用盘（◆48）与枪械保养组。',
          tradeoffNote: '深层敌人生命与伤害显著提升，阵亡将损失全部未投保物品。',
          mutator: mA,
          rewards: [
            { itemId: 'encrypted_drive', count: 1, label: '加密军用盘（◆48）' },
            { itemId: 'gunsmith_kit', count: 1, label: '枪械保养组（二选一配件）' },
          ],
          nextWave: {
            key: `run_r${roomNum}_deep_armory`,
            room: 'loading',
            corridorRoom: 'wide_hall',
            label: `第 ${roomNum} 房 · 深层军械外廊`,
            desc: '深层猎杀者切入接敌，盾卫稳步压线。',
            mutator: mA,
            props: [{ kind: 'electric_box', distance: 6.4, lane: 1 }],
            enemies: [
              { spec: S('hunter'), distance: this.jitterDist(5.4) },
              { spec: S('shield_guard'), distance: this.jitterDist(7.6) },
            ],
          },
        },
        {
          id: 'arcane',
          sceneKey: 'arcane',
          title: `深层异常样本库（第 ${roomNum} 房）`,
          tag: '深层区 · 异形晶簇',
          desc: '潜伏爬行者与异常术士盘踞样本库，缴获异域晶簇（◆68）与冷凝触媒。',
          tradeoffNote: '无免费弹药补给，弹药缺口需靠黑市以物易物解决。',
          mutator: mB,
          rewards: [
            { itemId: 'crystalline_sample', count: 1, label: '异域晶簇（◆68 · L型3格）' },
            { itemId: 'cryo_catalyst', count: 1, label: '冷凝触媒（二选一冰系遗物）' },
          ],
          nextWave: {
            key: `run_r${roomNum}_deep_arcane`,
            room: 'corridor',
            corridorRoom: 'narrow_corridor',
            label: `第 ${roomNum} 房 · 深层样本管廊`,
            desc: '前排潜伏爬行者骚扰，后排异常术士远程蓄力。',
            mutator: mB,
            props: [],
            enemies: [
              { spec: { ...S('crawler'), hidden: false }, distance: this.jitterDist(4.8) },
              { spec: S('infected'), distance: this.jitterDist(6.6) },
              { spec: S('arcanist'), distance: this.jitterDist(9.4) },
            ],
          },
        },
      ];
    }

    // Step 1 in cycle (Room 2 or Room 7) — introduces Crossbow materials & first ranged threat!
    if (stepInCycle === 1) {
      return [
        {
          id: 'armory',
          sceneKey: 'armory',
          title: `机工整备间（第 ${roomNum} 房 · 解锁简易弩）`,
          tag: '投掷威胁 / 造弩原料',
          desc: '遭遇近敌与后排飞斧投掷手！回收弩机、木板、木条束、铁片与加密军用盘（◆48），可合成简易弩与破甲矢。',
          tradeoffNote: '简易弩可一箭打断投掷手蓄力；击破本房即可缴获首把稀缺弹药手枪。',
          mutator: mA,
          rewards: [
            { itemId: 'trigger', count: 1, label: '弩机（贴木板合成简易弩）' },
            { itemId: 'plank', count: 1, label: '木板 ×1' },
            { itemId: 'sticks', count: 1, label: '木条束（削箭/弩矢）' },
            { itemId: 'scrap', count: 1, label: '铁片（修刀/制破甲矢）' },
            { itemId: 'encrypted_drive', count: 1, label: '加密军用盘（◆48 · 2格战利品）' },
          ],
          nextWave: {
            key: `run_r${roomNum}_armory`,
            room: 'corridor',
            corridorRoom: 'wide_hall',
            label: `第 ${roomNum} 房 · 宽厅投掷威胁`,
            desc: '利用掩体躲飞斧或用简易弩直接打断后排投掷手，近敌逼近时切小刀格挡反击。',
            mutator: mA,
            props: [],
            enemies: [
              { spec: S('infected'), distance: this.jitterDist(5.4) },
              { spec: S('thrower'), distance: this.jitterDist(8.6) },
            ],
          },
        },
        {
          id: 'arcane',
          sceneKey: 'arcane',
          title: `冷凝暗廊（第 ${roomNum} 房 · 绳索修弓）`,
          tag: '猎杀者 / 异形晶簇',
          desc: '猎杀者与潜伏爬行者出没！回收木条束、绳子、铁片、红草与高价值异域晶簇（◆68）。',
          tradeoffNote: 'L 型晶簇占 3 格但估值丰厚；绳子与铁片可立即修满弓刀耐久。',
          mutator: mB,
          rewards: [
            { itemId: 'sticks', count: 1, label: '木条束 ×1' },
            { itemId: 'string', count: 1, label: '绳子（修弓）' },
            { itemId: 'scrap', count: 1, label: '铁片（修刀）' },
            { itemId: 'red_herb', count: 1, label: '红色草药（可合混药）' },
            { itemId: 'crystalline_sample', count: 1, label: '异域晶簇（◆68 · L型战利品）' },
          ],
          nextWave: {
            key: `run_r${roomNum}_cryo`,
            room: 'corridor',
            corridorRoom: 'narrow_corridor',
            label: `第 ${roomNum} 房 · 冷凝暗廊`,
            desc: '猎杀者快速突进，满蓄木弓打腿延后起手，或用精防接踢击稳住阵脚。',
            mutator: mB,
            props: [],
            enemies: [
              { spec: { ...S('crawler'), hidden: false }, distance: this.jitterDist(4.8) },
              { spec: S('hunter'), distance: this.jitterDist(7.0) },
            ],
          },
        },
      ];
    }

    // Step 2 in cycle (Room 3 or Room 8) — first real firearm vs bow/crossbow/melee mix!
    if (stepInCycle === 2) {
      return [
        {
          id: 'arcane',
          sceneKey: 'arcane',
          title: `审讯隔间（第 ${roomNum} 房 · 再生精英）`,
          tag: '再生精英 / 巨额战利品',
          desc: '再生体精英与异常术士把守，藏有密封同位素罐（◆96 · 4格战利品）与冷凝触媒！',
          tradeoffNote: '同位素罐占 2×2 四格且零战力；侧翼有 1 枚油桶可供控火压制再生（贴身引爆会误伤自己）。',
          mutator: mA,
          rewards: [
            { itemId: 'sealed_isotope', count: 1, label: '密封同位素罐（◆96 · 2×2战利品）' },
            { itemId: 'cryo_catalyst', count: 1, label: '冷凝触媒（二选一冰系遗物）' },
            { itemId: 'ammo_parts', count: 1, label: '弹药组件包（可压 9mm ×3）' },
          ],
          nextWave: {
            key: `run_r${roomNum}_interrogation`,
            room: 'corridor',
            corridorRoom: 'narrow_corridor',
            label: `第 ${roomNum} 房 · 审讯隔间`,
            desc: '再生体持续回血，利用油桶轻燃抑再生并集火弱点，用弩或手枪打断后排术士。',
            mutator: mA,
            props: [{ kind: 'barrel', distance: 6.4, lane: -1 }],
            enemies: [
              { spec: S('regenerator'), distance: this.jitterDist(6.0) },
              { spec: S('arcanist'), distance: this.jitterDist(9.2) },
            ],
          },
        },
        {
          id: 'blackmarket',
          sceneKey: 'safehouse',
          title: `封锁中庭（第 ${roomNum} 房 · 盾卫防线）`,
          tag: '能量盾卫 / 枪械改装',
          desc: '能量盾卫与猎杀者封锁中庭！拾取枪械保养组、精密零件与加密军用盘（◆48）。',
          tradeoffNote: '手枪弹稀缺：优先用破甲弩矢、打腿跪倒开盾或侧翼局部电箱打开护盾缺口。',
          mutator: mB,
          rewards: [
            { itemId: 'gunsmith_kit', count: 1, label: '枪械保养组（装弹器/收束器）' },
            { itemId: 'precision_parts', count: 1, label: '精密零件（破势/刀柄/快拔包）' },
            { itemId: 'encrypted_drive', count: 1, label: '加密军用盘（◆48）' },
          ],
          nextWave: {
            key: `run_r${roomNum}_courtyard`,
            room: 'loading',
            corridorRoom: 'wide_hall',
            label: `第 ${roomNum} 房 · 封锁中庭`,
            desc: '猎杀者掩护盾卫推进，注意有限后墙距离，切忌无脑后退触发追击。',
            mutator: mB,
            props: [{ kind: 'electric_box', distance: 6.5, lane: 1 }],
            enemies: [
              { spec: S('hunter'), distance: this.jitterDist(5.2) },
              { spec: S('shield_guard'), distance: this.jitterDist(7.8) },
            ],
          },
        },
      ];
    }

    // Step 3 in cycle (Room 4 or Room 9 — pre-extraction high pressure room)
    return [
      {
        id: 'armory',
        sceneKey: 'armory',
        title: `高压突围廊（第 ${roomNum} 房 · 撤离前哨）`,
        tag: '重甲电锯 / 高价值黑匣',
        desc: '撤离点前的重兵防线：重甲电锯精英与投掷手驻守，缴获战术黑匣子（◆74）与超导核。',
        tradeoffNote: '非 AP 打电锯躯干会跳弹，务必瞄头/打腿或备好破甲弩矢！',
        mutator: mA,
        rewards: [
          { itemId: 'blackbox_recorder', count: 1, label: '战术黑匣子（◆74 · 1×3战利品）' },
          { itemId: 'flux_core', count: 1, label: '超导核（可合超导线圈/一次性护盾）' },
          { itemId: 'ammo_parts', count: 1, label: '弹药组件包（可压 9mm ×3）' },
        ],
        nextWave: {
          key: `run_r${roomNum}_gauntlet`,
          room: 'junction',
          corridorRoom: 'junction',
          label: `第 ${roomNum} 房 · 撤离前哨交叉口`,
          desc: '重甲电锯稳步压上，先解决前排或用弩断投掷手，切忌贴身引爆油桶。',
          mutator: mA,
          props: [{ kind: 'barrel', distance: 6.6, lane: -1 }],
          enemies: [
            { spec: S('infected'), distance: this.jitterDist(5.2) },
            { spec: { ...S('brute'), hidden: false }, distance: this.jitterDist(8.4) },
            { spec: S('thrower'), distance: this.jitterDist(9.8) },
          ],
        },
      },
      {
        id: 'arcane',
        sceneKey: 'arcane',
        title: `反应堆旁道（第 ${roomNum} 房 · 撤离前哨）`,
        tag: '双精英压制 / 进阶主武',
        desc: '重盾督军与异常术士双线堵截，可拾取 M14 精确射手步枪（◆78）与电弧继电器。',
        tradeoffNote: 'M14 占 6 格且消耗稀缺重弹，需权衡自用还是到黑市折价换取救命补给。',
        mutator: mB,
        rewards: [
          { itemId: 'm14_dmr', count: 1, label: 'M14 精确射手步枪（◆78 · 2×3）' },
          { itemId: 'arc_relay', count: 1, label: '电弧继电器（可合转接环/电容）' },
          { itemId: 'red_herb', count: 1, label: '红色草药' },
        ],
        nextWave: {
          key: `run_r${roomNum}_reactor`,
          room: 'corridor',
          corridorRoom: 'junction',
          label: `第 ${roomNum} 房 · 反应堆交叉口`,
          desc: '重盾督军正面压境，利用破甲弩矢、打腿跪倒或侧翼局部电箱打开窗口。',
          mutator: mB,
          props: [{ kind: 'electric_box', distance: 6.8, lane: 1 }],
          enemies: [
            { spec: S('bulwark'), distance: this.jitterDist(6.0) },
            { spec: S('arcanist'), distance: this.jitterDist(9.2) },
          ],
        },
      },
    ];
  }

  private buildDraftOptions(): RunDraftOption[] {
    const pool = this.isExtractionMode ? EXTENDED_EXTRACTION_DRAFT_POOL : CLASSIC_DRAFT_POOL;
    const rewardRng = makeSeededRng(this.seed ^ (0x51a7 + this.stageIndex));
    const owned = new Set([...this.board.placed, ...this.board.tray].map((i) => i.id));
    const shuffle = <T,>(arr: T[]): T[] => {
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(rewardRng() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };

    if (this.isExtractionMode) {
      // Early rooms (1-2) keep the draft focused on survival materials, primitive ammo, mods & contraband;
      // high-tier sci-fi/magic/heavy firearms enter the draft pool from Room 3 onward.
      const stagePool =
        this.stageIndex < 2
          ? [
              ...EARLY_SURVIVAL_DRAFTS,
              ...pool.filter(
                (o) =>
                  !LATE_TIER_WEAPON_IDS.has(o.itemId) &&
                  o.rarity !== 'weapon',
              ),
            ]
          : pool;
      const contrabands = shuffle(
        stagePool.filter((o) => o.rarity === 'contraband' && !this.draftPickedIds.has(o.id)),
      );
      const relicsOrWeapons = shuffle(
        stagePool.filter(
          (o) =>
            (o.rarity === 'relic' || o.rarity === 'weapon' || o.rarity === 'mod') &&
            !this.draftPickedIds.has(o.id) &&
            !owned.has(o.itemId),
        ),
      );
      const others = shuffle(
        stagePool.filter(
          (o) =>
            o.rarity !== 'contraband' &&
            !this.draftPickedIds.has(o.id) &&
            (o.rarity === 'supply' || !owned.has(o.itemId)),
        ),
      );
      const picks: RunDraftOption[] = [];
      if (this.stageIndex === 0) {
        picks.push(EARLY_SURVIVAL_DRAFTS[0], EARLY_SURVIVAL_DRAFTS[1], EARLY_SURVIVAL_DRAFTS[2]);
        return picks;
      }
      if (contrabands.length > 0) picks.push(contrabands[0]);
      if (relicsOrWeapons.length > 0) picks.push(relicsOrWeapons[0]);
      for (const cand of [...others, ...shuffle([...stagePool])]) {
        if (picks.length >= 3) break;
        if (!picks.some((p) => p.id === cand.id)) picks.push(cand);
      }
      return picks;
    }

    const relics = pool.filter(
      (o) => o.rarity === 'relic' && !this.draftPickedIds.has(o.id) && !owned.has(o.itemId),
    );
    const others = pool.filter(
      (o) =>
        o.rarity !== 'relic' &&
        !this.draftPickedIds.has(o.id) &&
        (o.rarity === 'supply' || !owned.has(o.itemId)),
    );

    const picks: RunDraftOption[] = [];
    const sRelics = shuffle(relics);
    const sOthers = shuffle(others);
    if (sRelics.length > 0) picks.push(sRelics[0]);
    for (const cand of sOthers) {
      if (picks.length >= 3) break;
      if (!picks.some((p) => p.id === cand.id)) picks.push(cand);
    }
    for (const cand of shuffle([...pool])) {
      if (picks.length >= 3) break;
      if (!picks.some((p) => p.id === cand.id)) picks.push(cand);
    }
    return picks;
  }

  /**
   * Builds the high-markup black-market barter shop after each cleared room in extraction mode.
   * Low-intrinsic-value survival essentials carry a steep 2.2x-2.8x markup, forcing players to
   * sacrifice high-value contraband, spare weapons, or relics with zero change returned.
   */
  private buildShopOffers(): ShopOffer[] {
    const discountMult = [1, 0.9, 0.82, 0.75][this.meta.barterTier] ?? 1;
    const roomInflation = 1 + this.stageIndex * 0.06;
    const price = (rawMarkup: number) =>
      Math.max(16, Math.round(rawMarkup * roomInflation * discountMult));

    const allIds = new Set([...this.board.placed, ...this.board.tray].map((i) => i.id));
    const usesHeavy =
      allIds.has('m24_sniper') || allIds.has('m79_launcher') || allIds.has('m14_dmr');
    const usesShell = allIds.has('m870_shotgun');
    const shopRng = makeSeededRng(this.seed ^ (0x77b1 + this.stageIndex * 31));

    const secondaryAmmo: ShopOffer = usesHeavy
      ? {
          id: 'shop_heavy_ammo',
          title: '黑市穿甲弹包（AP ×6）',
          tag: '急需弹药 · 高溢价',
          desc: '基础估值 ◆14，黑市趁火打劫高价兜售。适合拿战利品或闲置副武器折价换取。',
          baseValue: 14,
          requiredValue: price(38),
          markupRatio: Number((price(38) / 14).toFixed(1)),
          rewards: [{ itemId: 'heavy_round', count: 6, label: '重型穿甲弹 ×6' }],
          purchased: false,
        }
      : usesShell
        ? {
            id: 'shop_shell_ammo',
            title: '黑市鹿弹盒（12G ×5）',
            tag: '急需弹药 · 高溢价',
            desc: '基础估值 ◆16，黑市高溢价供应，换取近距破势与清场火力。',
            baseValue: 16,
            requiredValue: price(36),
            markupRatio: Number((price(36) / 16).toFixed(1)),
            rewards: [{ itemId: 'shell_round', count: 5, label: '12G 霰弹 ×5' }],
            purchased: false,
          }
        : {
            id: 'shop_extra_9mm',
            title: '军规扩容手枪弹（9mm ×12 + 闪光弹）',
            tag: '弹药与控场 · 高溢价',
            desc: '基础估值 ◆24，补充主力备弹并附带一枚致盲救命闪光弹。',
            baseValue: 24,
            requiredValue: price(52),
            markupRatio: Number((price(52) / 24).toFixed(1)),
            rewards: [
              { itemId: 'pistol_round', count: 12, label: '9mm 弹药 ×12' },
              { itemId: 'flare', count: 1, label: '闪光弹 ×1' },
            ],
            purchased: false,
          };

    const componentPool = [
      { id: 'gunsmith_kit', name: '枪械保养组', desc: '可二选一合成快速装弹器或霰弹收束器。' },
      { id: 'cryo_catalyst', name: '冷凝触媒', desc: '可二选一合成 L 型寒霜弹匣或寒冰棱镜。' },
      { id: 'arc_relay', name: '电弧继电器', desc: '可二选一合成 T 型聚能转接环或 L 型连锁电容。' },
      { id: 'precision_parts', name: '精密零件', desc: '可合成破势枪口、耐用刀柄或改造快拔包。' },
    ];
    const pickedComp = componentPool[Math.floor(shopRng() * componentPool.length)];

    const primaryOffer: ShopOffer =
      this.stageIndex < 1
        ? {
            id: 'shop_survival_kit',
            title: '求生修补捆（铁片 + 绳子 + 木条束）',
            tag: '原始补给 · 高溢价',
            desc: '基础估值 ◆28，含修刀铁片、修弓弦绳与削箭木条束，稳住前期弓刀续航。',
            baseValue: 28,
            requiredValue: price(44),
            markupRatio: Number((price(44) / 28).toFixed(1)),
            rewards: [
              { itemId: 'scrap', count: 1, label: '铁片 ×1' },
              { itemId: 'string', count: 1, label: '绳子 ×1' },
              { itemId: 'sticks', count: 1, label: '木条束 ×1' },
            ],
            purchased: false,
          }
        : {
            id: 'shop_pistol_ammo',
            title: '应急手枪弹匣（9mm ×6）',
            tag: '稀缺枪弹 · 高溢价',
            desc: '基础估值仅 ◆10，黑市趁火打劫高价兜售。溢出差额概不找零。',
            baseValue: 10,
            requiredValue: price(30),
            markupRatio: Number((price(30) / 10).toFixed(1)),
            rewards: [{ itemId: 'pistol_round', count: 6, label: '9mm 弹药 ×6' }],
            purchased: false,
          };

    const earlyPiercerOffer: ShopOffer = {
      id: 'shop_piercer_bolts',
      title: '黑市破甲弩矢盒（破甲矢 ×4）',
      tag: '破盾穿甲 · 高溢价',
      desc: '基础估值 ◆18，专治能量盾卫与重甲精英，节省铁片与稀缺枪弹。',
      baseValue: 18,
      requiredValue: price(36),
      markupRatio: Number((price(36) / 18).toFixed(1)),
      rewards: [{ itemId: 'piercer', count: 4, label: '破甲弩矢 ×4' }],
      purchased: false,
    };

    return [
      primaryOffer,
      this.stageIndex < 2 ? earlyPiercerOffer : secondaryAmmo,
      {
        id: 'shop_med_spray',
        title: '战地急救喷雾（+60 HP 医疗罐）',
        tag: '救命医疗 · 高溢价',
        desc: '基础估值 ◆26，入箱仅占 1 格，战中可随时恢复 +60 生命。',
        baseValue: 26,
        requiredValue: price(56),
        markupRatio: Number((price(56) / 26).toFixed(1)),
        rewards: [{ itemId: 'spray', count: 1, label: '急救喷雾 ×1' }],
        purchased: false,
      },
      {
        id: 'shop_blade_service',
        title: '黑市砂轮整修（修刀/修弓弩，包扎最多 +15 HP）',
        tag: '即刻整修 · 不占格',
        desc: '当场修复全部随身冷兵器与弓弩耐久并简单包扎，不占用背包格位。',
        baseValue: 18,
        requiredValue: price(40),
        markupRatio: Number((price(40) / 18).toFixed(1)),
        healHp: 15,
        repairKnife: 35,
        repairMelee: 25,
        purchased: false,
      },
      {
        id: 'shop_special_comp',
        title: `黑市私货：${pickedComp.name} + 绿草`,
        tag: '稀缺原料 · 高溢价',
        desc: `${pickedComp.desc} 附赠一株绿色草药（+35 HP）。`,
        baseValue: 36,
        requiredValue: price(68),
        markupRatio: Number((price(68) / 36).toFixed(1)),
        rewards: [
          { itemId: pickedComp.id, count: 1, label: pickedComp.name },
          { itemId: 'green_herb', count: 1, label: '绿色草药 ×1' },
        ],
        purchased: false,
      },
    ];
  }

  listBarterCandidates(board = this.board): BarterCandidate[] {
    const allItems: Array<{ inst: CaseInstance; zone: 'gear' | 'store' }> = [
      ...carriedTray(board).map((inst) => ({ inst, zone: 'store' as const })),
      ...board.placed.map((inst) => ({ inst, zone: 'gear' as const })),
    ];
    const weaponInstances = allItems.filter(({ inst }) => {
      const def = board.getDef(inst);
      return def?.type === 'weapon' || inst.id === 'combat_knife';
    });

    return allItems.map(({ inst, zone }) => {
      const def = board.getDef(inst);
      const locked = this.lockedIngredients.has(inst.uid);
      const isWeapon = def?.type === 'weapon' || inst.id === 'combat_knife';
      let protectedReason: string | undefined;
      if (locked) protectedReason = '已锁定保护';
      else if (isWeapon && weaponInstances.length <= 1) {
        protectedReason = '最后一件防身武器，不可抵扣';
      }
      return {
        uid: inst.uid,
        id: inst.id,
        name: def?.name ?? inst.id,
        zone,
        count: inst.count ?? 1,
        value: estimateCaseInstanceValue(board, inst),
        cells: board.cells(inst).length,
        lootTier: def?.lootTier,
        locked,
        protectedReason,
      };
    });
  }

  /** The legacy knife reserve is separate from the crafted knife's per-item durability. */
  planRecovery(
    effect: Pick<ShopOffer, 'healHp' | 'repairKnife' | 'repairMelee'>,
    payments: readonly BarterCandidate[] = [],
  ) {
    const retained = [...this.board.placed, ...carriedTray(this.board)].filter(
      (item) => !payments.some((p) => p.uid === item.uid),
    );
    const hasKnife = !this.isExtractionMode || retained.some((i) => i.id === 'combat_knife');
    const repairs = [];
    if (effect.repairMelee) {
      for (const item of retained) {
        const spec = SURVIVAL_REPAIR_SPEC[item.id];
        if (!spec) continue;
        const before = item.durability ?? spec.max;
        repairs.push({ item, before, after: Math.min(spec.max, before + effect.repairMelee) });
      }
    }
    return {
      hp: effect.healHp ? Math.min(this.maxHp, this.hp + effect.healHp) : this.hp,
      knife: hasKnife && effect.repairKnife
        ? Math.min(this.maxKnife, this.knife + effect.repairKnife)
        : this.knife,
      repairs,
    };
  }

  planRest() {
    return this.planRecovery({ healHp: 15, repairKnife: 12 });
  }

  planBarter(
    offerIds: readonly string[],
    paymentUids: readonly string[],
  ): { ok: false; reason: string; spentValue?: number; requiredValue?: number } | {
    ok: true;
    offers: ShopOffer[];
    payments: BarterCandidate[];
    spentValue: number;
    requiredValue: number;
  } {
    if (this.phase !== 'shop') return { ok: false, reason: '当前不在黑市商店阶段' };
    const uniqueOffers = [...new Set(offerIds)]
      .map((id) => this.currentShopOffers.find((o) => o.id === id && !o.purchased))
      .filter((o): o is ShopOffer => Boolean(o));
    if (uniqueOffers.length === 0) return { ok: false, reason: '请至少选择一件待购补给' };

    const candidates = new Map(this.listBarterCandidates().map((c) => [c.uid, c]));
    const uniquePayments = [...new Set(paymentUids)];
    if (uniquePayments.length === 0) return { ok: false, reason: '请从背包勾选用于抵扣的物品' };

    const totalWeapons = [...this.board.placed, ...carriedTray(this.board)].filter((inst) => {
      const def = this.board.getDef(inst);
      return def?.type === 'weapon' || inst.id === 'combat_knife';
    });
    let weaponsSold = 0;
    let spentValue = 0;

    for (const uid of uniquePayments) {
      const cand = candidates.get(uid);
      if (!cand) return { ok: false, reason: '所选抵扣物品不存在' };
      if (cand.protectedReason) return { ok: false, reason: `「${cand.name}」${cand.protectedReason}` };
      const def = this.board.getDef(cand.id);
      if (def?.type === 'weapon' || cand.id === 'combat_knife') weaponsSold++;
      spentValue += cand.value;
    }
    if (weaponsSold >= totalWeapons.length) {
      return { ok: false, reason: '必须至少保留一件可用武器防身' };
    }

    const requiredValue = uniqueOffers.reduce((sum, o) => sum + o.requiredValue, 0);
    if (spentValue < requiredValue) {
      return {
        ok: false,
        reason: `抵扣估值不足（已选 ◆${spentValue} / 需 ◆${requiredValue}）`,
        spentValue,
        requiredValue,
      };
    }

    return {
      ok: true, offers: uniqueOffers, payments: uniquePayments.map((uid) => candidates.get(uid)!),
      spentValue, requiredValue,
    };
  }

  barterForShopOffers(
    offerIds: readonly string[],
    paymentUids: readonly string[],
  ): {
    ok: boolean;
    reason?: string;
    spentValue?: number;
    requiredValue?: number;
    forfeitedValue?: number;
  } {
    const plan = this.planBarter(offerIds, paymentUids);
    if (!plan.ok) return plan;
    const { offers: uniqueOffers, payments, spentValue, requiredValue } = plan;
    const paySet = new Set(payments.map((c) => c.uid));
    const tradedNames = payments.map((c) => `${c.name}(◆${c.value})`);
    this.board.placed = this.board.placed.filter((i) => !paySet.has(i.uid));
    this.board.tray = this.board.tray.filter((i) => !paySet.has(i.uid));
    this.board.rebuildOccupancy();

    for (const offer of uniqueOffers) {
      offer.purchased = true;
      if (offer.rewards) {
        for (const rw of offer.rewards) this.grant(rw.itemId, rw.count);
      }
      const service = this.planRecovery(offer, payments);
      this.hp = service.hp;
      this.knife = service.knife;
      for (const { item, after } of service.repairs) item.durability = after;
    }
    if (isFieldKit(this.board)) organizeLoot(this.board);

    const forfeitedValue = spentValue - requiredValue;
    const boughtNames = uniqueOffers.map((o) => o.title).join(' + ');
    this.lastShopNote = `已用 ${tradedNames.join('、')} 置换「${boughtNames}」${forfeitedValue > 0 ? `（黑市吞没溢价差额 ◆${forfeitedValue}）` : ''}`;
    if (this.latestReport) {
      this.latestReport.barterNotes ??= [];
      this.latestReport.barterNotes.push(this.lastShopNote);
    }

    return { ok: true, spentValue, requiredValue, forfeitedValue };
  }

  leaveShop(): void {
    if (this.phase !== 'shop') return;
    this.currentShopOffers = [];
    this.currentRoutes = this.buildRouteChoicesForStage(this.stageIndex);
    this.phase = 'route';
  }

  extractNow(): boolean {
    if (this.phase !== 'extract') return false;
    this.outcome = 'victory';
    this.extractionStatus =
      this.stageIndex + 1 >= this.extractionInterval * 2 ? 'deep_extracted' : 'extracted';
    this.phase = 'ended';
    return true;
  }

  continueDeeper(): boolean {
    if (this.phase !== 'extract') return false;
    if (this.stageIndex >= this.totalStages - 1) {
      return this.extractNow();
    }
    this.currentShopOffers = this.buildShopOffers();
    this.phase = 'shop';
    return true;
  }

  private get stashAvailable() {
    return this.isExtractionMode && !this.activePreset && this.phase === 'prep' &&
      this.stageIndex === 0 && !this.board.craftTx.pending;
  }

  /** The board returns one reference per added unit, including merges into existing stacks. */
  importStashItemToTray(entry: { id: string; count?: number; durability?: number; value?: number; stashUid?: string }): {
    ok: boolean;
    uid?: string;
    reason?: string;
  } {
    if (!this.stashAvailable) {
      return { ok: false, reason: '仅出发前（第 1 房整备）可从局外仓库提取物资' };
    }
    const def = this.board.getDef(entry.id);
    if (!def || def.type === 'bag') {
      return { ok: false, reason: '未知物资型号' };
    }
    const count = entry.count ?? 1;
    if (!Number.isSafeInteger(count) || count < 1 || count > (def.stackLimit ?? 1) ||
        (entry.value !== undefined && (!Number.isSafeInteger(entry.value) || entry.value < 0))) {
      return { ok: false, reason: '仓库物资数量或估值异常' };
    }
    const added = this.board.addItemToTray(entry.id, count);
    if (!added.length) return { ok: false, reason: '无法取出物资' };
    const value = entry.value ?? estimateCaseInstanceValue(this.board, {
      ...added[0], count, durability: entry.durability,
    });
    const source = entry.stashUid;
    if (source) {
      const previous = this.pendingWithdrawals.get(source);
      this.pendingWithdrawals.set(source, {
        id: entry.id,
        count: count + (previous?.count ?? 0),
        value: value + (previous?.value ?? 0),
      });
    }
    // Apportion the original price once. Repricing split stacks would apply the minimum repeatedly.
    added.forEach((inst, index) => {
      const share = Math.floor(value / count) + Number(index < value % count);
      if (entry.durability !== undefined) inst.durability = entry.durability;
      const origin = {
        value: share,
        ...(source && { source }),
        ...(inst.durability !== undefined && { durability: inst.durability }),
      };
      inst.origins = [...(inst.origins ?? []), origin];
    });
    if (isFieldKit(this.board)) organizeLoot(this.board);
    return { ok: true, uid: added[0].uid };
  }

  previewStashReturn(uid: string): { ok: false; reason: string } | { ok: true; item: ExtractedItemRecord } {
    if (!this.stashAvailable) {
      return { ok: false, reason: '仅限搜打撤第 1 房出发前存回' };
    }
    const inst = [...this.board.placed, ...this.board.tray].find((i) => i.uid === uid);
    if (!inst) return { ok: false, reason: '找不到该物品' };
    if (this.lockedIngredients.has(uid)) return { ok: false, reason: '已锁定保护' };
    const units = inst.origins;
    if (!units?.length || units.length > (inst.count ?? 1)) {
      return { ok: false, reason: '仅可存回从局外仓取出的物资' };
    }
    if (units.some((unit) => unit.durability !== inst.durability)) {
      return { ok: false, reason: '修理过的装备须撤离后带出' };
    }
    const def = this.board.getDef(inst);
    const record: ExtractedItemRecord = {
      id: inst.id,
      name: def?.name ?? inst.id,
      count: units.length,
      durability: inst.durability,
      value: units.reduce((sum, unit) => sum + unit.value, 0),
      lootTier: def?.lootTier,
    };
    return { ok: true, item: record };
  }

  /** Only the withdrawn portion of a mixed stack crosses the permanent inventory boundary. */
  exportItemToStash(uid: string): { ok: boolean; item?: ExtractedItemRecord; reason?: string } {
    const result = this.previewStashReturn(uid);
    if (!result.ok) return result;
    const inst = [...this.board.placed, ...this.board.tray].find((i) => i.uid === uid)!;
    for (const unit of inst.origins!) {
      if (!unit.source) continue;
      const held = this.pendingWithdrawals.get(unit.source)!;
      held.count--;
      held.value -= unit.value;
      if (!held.count) this.pendingWithdrawals.delete(unit.source);
    }
    const left = (inst.count ?? 1) - result.item.count;
    if (left) {
      inst.count = left;
      delete inst.origins;
    } else {
      this.board.placed = this.board.placed.filter((i) => i.uid !== uid);
      this.board.tray = this.board.tray.filter((i) => i.uid !== uid);
    }
    this.board.rebuildOccupancy();
    this.board.history.clear();
    return result;
  }

  private buildRouteChoicesForStage(stageIndex: number): RunRouteChoice[] {
    if (this.isExtractionMode) {
      return this.buildExtractionRoutesForNextRoom(stageIndex + 1);
    }

    if (stageIndex === 0) {
      const pool = this.buildStageTwoRoutePool();
      const dropIdx = Math.floor(this.encounterRng() * pool.length);
      return pool.filter((_, idx) => idx !== dropIdx).slice(0, 2);
    }

    const finalMutator = this.pickMutator();
    const finalWave = this.buildFinalWave(finalMutator);
    return [
      {
        id: 'safehouse',
        sceneKey: 'safehouse',
        title: '战术安全屋',
        tag: '续航 / 稳健备战',
        desc: '补充弹药、修刀 +30 与休整 +25 HP，确保稳健进入重甲终战。',
        tradeoffNote: '放弃额外穿甲弹与稀缺核心奖励。',
        mutator: finalMutator,
        rewards: [
          { itemId: 'pistol_round', count: 10, label: '9mm 弹药 ×10' },
          { itemId: 'shell_round', count: 4, label: '12G 霰弹 ×4' },
          { itemId: 'green_herb', count: 1, label: '绿色草药' },
        ],
        repairKnife: 30,
        healHp: 25,
        nextWave: finalWave,
      },
      {
        id: 'armory',
        sceneKey: 'armory',
        title: '封锁前军械补给',
        tag: '强攻 / 高收益',
        desc: '领取重型穿甲弹 ×6、超导核与截击机芯，直面二阶段狂暴重甲精英。',
        tradeoffNote: '无生命恢复与修刀补给，考验残血控场与护盾取舍。',
        mutator: finalMutator,
        rewards: [
          { itemId: 'heavy_round', count: 6, label: '重型穿甲弹 ×6' },
          { itemId: 'flux_core', count: 1, label: '超导核' },
          { itemId: 'disrupt_core', count: 1, label: '截击机芯' },
        ],
        nextWave: finalWave,
      },
    ];
  }

  get latestReport(): StageRunReport | null {
    return this.reports.at(-1) ?? null;
  }

  /** Presets can only be swapped before Stage 1 begins so mid-run loot is never overwritten. */
  applyPreset(presetId: FpsRunPresetId): boolean {
    if (this.phase !== 'prep' || this.stageIndex !== 0) return false;
    if (isFieldKit(this.board)) this.board.bags = [{ id: '__base', uid: 'base', x: 0, y: 0, rotation: 0 }];
    const ok = applyFpsRunPresetToBoard(this.board, presetId);
    if (ok) this.activePreset = presetId;
    if (ok) this.lockedIngredients.clear();
    if (ok && isFieldKit(this.board)) equipKit(this.board, false, this.meta.packTier);
    return ok;
  }

  prepareKit(starter: boolean) {
    if (this.phase !== 'prep' || this.stageIndex !== 0) return;
    if (starter) this.activePreset = null;
    this.lockedIngredients.clear();
    if (this.isExtractionMode && !this.activePreset) {
      equipSurvivalStarterKit(
        this.board,
        this.meta.packTier,
        this.finiteCarryOpt,
        this.directCraftOpt,
      );
      this.syncExtractionRecipes();
      return;
    }
    equipKit(this.board, starter, this.meta.packTier, this.isExtractionMode);
  }

  /** One-click Room 1 survival craft using real recipes (zero item minting). */
  quickCraftStarterGear(): { ok: boolean; note: string } {
    if (this.phase !== 'prep' || this.stageIndex !== 0 || !this.isExtractionMode) {
      return { ok: false, note: '仅第 1 房起步整备可使用一键制成' };
    }
    const crafted: string[] = [];
    for (const rid of ['craft_simple_knife', 'craft_bow', 'craft_arrow']) {
      const res = this.craftRecipe(rid);
      if (res.ok && res.resultId) crafted.push(res.resultId);
    }
    for (const id of ['simple_knife', 'bow', 'arrow', 'green_herb']) {
      const inst = this.board.tray.find((t) => t.id === id);
      if (inst) {
        if (isFieldKit(this.board)) transferKit(this.board, inst.uid);
        else this.placeFirstFit(inst.uid);
      }
    }
    if (isFieldKit(this.board)) organizeLoot(this.board);
    if (!crafted.length) return { ok: false, note: '请检查材料是否足够、已解锁并贴边相邻' };
    const name = (id: string) => this.board.getDef(id)?.name ?? id;
    const stored = crafted.filter(id => !this.board.placed.some(item => item.id === id));
    const note = stored.length
      ? `装备栏空间不足，制成的${stored.map(name).join('、')}仍在主背包`
      : `已合成并装入装备栏：${crafted.map(name).join('、')}`;
    return { ok: true, note };
  }

  /** Repairs a damaged primitive/melee weapon using scrap or string in prep. */
  repairWeaponWithMaterial(uid: string): { ok: boolean; note: string } {
    if (this.phase !== 'prep') return { ok: false, note: '仅整备期可修理武器' };
    const all = [...this.board.placed, ...this.board.tray];
    const target = all.find((i) => i.uid === uid);
    if (!target) return { ok: false, note: '找不到目标武器' };
    const spec = planKitRepair(this.board, target, this.lockedIngredients);
    if (!spec) return { ok: false, note: '该物品不支持素材修理' };
    if (spec.cur >= spec.max) return { ok: false, note: '耐久已满，无需修理' };
    const matInst = spec.material;
    if (!matInst) return { ok: false, note: `缺少未锁定的${spec.matName}` };

    this.board.history.push(this.board.snapshotLayout());
    if ((matInst.count ?? 1) > 1) {
      removeUnits(matInst, 1);
    } else {
      this.board.placed = this.board.placed.filter((i) => i.uid !== matInst.uid);
      this.board.tray = this.board.tray.filter((i) => i.uid !== matInst.uid);
      this.board.rebuildOccupancy();
    }
    target.durability = spec.after;
    return {
      ok: true,
      note: `消耗${spec.matName} ×1，${this.board.getDef(target)?.name ?? target.id}耐久恢复至 ${target.durability}/${spec.max}`,
    };
  }

  private carriesKnife() {
    return !isFieldKit(this.board) || this.board.placed.some((i) => i.id === 'combat_knife');
  }

  /** Move the existing stack, never mint a second item when the case is full. */
  placeFirstFit(uid: string): boolean {
    if (
      this.phase !== 'prep' &&
      this.phase !== 'draft' &&
      this.phase !== 'shop' &&
      this.phase !== 'route'
    )
      return false;
    const item = this.board.tray.find((t) => t.uid === uid);
    if (!item) return false;
    const attachment = !!this.board.getDef(item)?.adjacencyMod;
    let fallback: [number, number, number] | undefined;
    for (let rot = 0; rot < 4; rot++) {
      for (let y = 0; y < this.board.rows; y++) {
        for (let x = 0; x < this.board.cols; x++) {
          if (!this.board.canPlaceDefAt(item.id, x, y, rot).ok) continue;
          if (attachment) {
            const trial = this.board.preview(uid, x, y, rot);
            if (!trial.board.beltLinks().some((link) => link.sourceUid === uid)) {
              fallback ??= [x, y, rot];
              continue;
            }
          }
          return this.board.placeFromTray(uid, x, y, rot).ok;
        }
      }
    }
    return !!fallback && this.board.placeFromTray(uid, ...fallback).ok;
  }

  private grant(itemId: string, count: number): void {
    const stacks = new Set(this.board.addItemToTray(itemId, count));
    if ((this.board.getDef(itemId)?.stackLimit ?? 1) > 1) {
      for (const item of stacks) this.placeFirstFit(item.uid);
    }
  }

  salvageTrayItem(
    uid: string,
    mode: 'ammo' | 'knife' | 'hand_axe' | 'steel_pipe',
  ): { ok: boolean; note: string } {
    if (this.phase !== 'prep') return { ok: false, note: '仅整备期可拆解备品' };
    const idx = this.board.tray.findIndex((t) => t.uid === uid);
    if (idx < 0) return { ok: false, note: '只能拆解主背包中的物品' };
    const item = this.board.tray[idx];
    const def = this.board.getDef(item);
    if ((def?.stackLimit ?? 1) > 1) return { ok: false, note: '弹药不能重复拆解' };
    if (mode === 'hand_axe' || mode === 'steel_pipe') {
      const target = this.board.placed.find((i) => i.id === mode);
      if (!target || (target.durability ?? 60) >= 60)
        return { ok: false, note: '没有需要修复的随身武器' };
      this.board.tray.splice(idx, 1);
      const before = target.durability ?? 60;
      target.durability = Math.min(60, before + 15);
      return {
        ok: true,
        note: this.board.getDef(target)?.name + '修复 +' + (target.durability - before) + ' 耐久',
      };
    }
    this.board.tray.splice(idx, 1);

    if (mode === 'knife') {
      const before = this.knife;
      this.knife = Math.min(this.maxKnife, this.knife + 15);
      return {
        ok: true,
        note: `已拆解「${def?.name ?? item.id}」，小刀修复 +${this.knife - before} 耐久`,
      };
    }

    const placedIds = new Set(this.board.placed.map((i) => i.id));
    let ammoId: 'pistol_round' | 'shell_round' | 'heavy_round' = 'pistol_round';
    let count = 6;
    let label = '9mm 弹药 ×6';
    if (
      placedIds.has('m24_sniper') ||
      placedIds.has('m79_launcher') ||
      placedIds.has('m14_dmr')
    ) {
      ammoId = 'heavy_round';
      count = 4;
      label = '重型穿甲弹 ×4';
    } else if (placedIds.has('m870_shotgun') && !placedIds.has('sls_pistol')) {
      ammoId = 'shell_round';
      count = 3;
      label = '12G 霰弹 ×3';
    }
    this.grant(ammoId, count);
    return {
      ok: true,
      note: `已拆解「${def?.name ?? item.id}」，换得 ${label}`,
    };
  }

  /** Transactional craft: consumes ingredients only when the crafted item successfully enters tray/board. */
  craftRecipe(recipeId: string): { ok: boolean; reason?: string; resultId?: string } {
    if (this.phase !== 'prep') return { ok: false, reason: '只能在整备时合成' };
    if (isFieldKit(this.board)) {
      if (this.board.tray.some((t) => t.x < 0 || t.y < 0)) organizeLoot(this.board);
      const recipe = kitRecipes(this.board).find((r) => r.id === recipeId);
      if (!recipe) return { ok: false, reason: '未知配方' };
      const match = formulas(this.board, this.lockedIngredients).find((f) => f.id === recipeId);
      if (!match) {
        return {
          ok: false,
          reason: this.board.directCraft ? '材料不足或已锁定' : '材料不足、已锁定或未同页贴边',
        };
      }
      const error = combineKit(this.board, match, this.lockedIngredients);
      return error ? { ok: false, reason: error } : { ok: true, resultId: recipe.resultId };
    }
    const recipe = this.catalog.recipes?.find((r) => r.id === recipeId);
    if (!recipe) return { ok: false, reason: '未知配方' };

    const begun = this.board.beginCraft(recipeId);
    if (!begun.ok) return { ok: false, reason: begun.reason ?? '材料不足' };

    const commit = this.board.commitCraftToTray();
    if (!commit.ok) {
      this.board.rollbackCraft();
      return { ok: false, reason: commit.reason ?? '合成失败已回滚' };
    }

    if (commit.uid) {
      const meta = SURVIVAL_CRAFT_OUTPUTS[recipeId];
      const inst = this.board.tray.find((t) => t.uid === commit.uid);
      if (inst && meta) {
        if (meta.count > 1) inst.count = meta.count;
        if (meta.durability !== undefined) inst.durability = meta.durability;
      }
      this.placeFirstFit(commit.uid);
    }
    return { ok: true, resultId: recipe.resultId };
  }

  private ensurePlayableReserve(): void {
    this.emergencyNote = '';
    const hasMagicOrHeat = this.board.placed.some((i) =>
      [
        'x09_railgun',
        'helios_laser',
        'tesla_projector',
        'fire_tome',
        'frost_prism',
        'storm_staff',
        'astral_wand',
        'void_lance',
      ].includes(i.id),
    );
    const hasAmmo =
      (this.board.placed.some((i) => i.id === 'sls_pistol' || i.id === 'vector_smg') &&
        this.board.placed.some((i) => i.id === 'pistol_round')) ||
      (this.board.placed.some((i) => i.id === 'm870_shotgun') &&
        this.board.placed.some((i) => i.id === 'shell_round')) ||
      (this.board.placed.some(
        (i) => i.id === 'm24_sniper' || i.id === 'm79_launcher' || i.id === 'm14_dmr',
      ) &&
        this.board.placed.some((i) => i.id === 'heavy_round')) ||
      (this.board.placed.some((i) => i.id === 'bow' && (i.durability ?? 8) > 0) &&
        this.board.placed.some((i) => i.id === 'arrow')) ||
      (this.board.placed.some((i) => i.id === 'crossbow' && (i.durability ?? 8) > 0) &&
        this.board.placed.some((i) => i.id === 'bolt' || i.id === 'piercer'));
    const hasKnife = this.board.placed.some((i) => i.id === 'combat_knife') && this.knife >= 2;
    const hasSimpleKnife = this.board.placed.some(
      (i) => i.id === 'simple_knife' && (i.durability ?? 24) >= 2,
    );
    const backup = this.board.placed.filter(
      (i) => i.id === 'hand_axe' || i.id === 'steel_pipe' || i.id === 'simple_knife',
    );
    if (
      hasMagicOrHeat ||
      hasAmmo ||
      hasKnife ||
      hasSimpleKnife ||
      backup.some((item) => {
        if (item.id === 'simple_knife') return (item.durability ?? 24) >= 2;
        const profile = item.id === 'hand_axe' ? AXE : PIPE;
        return (item.durability ?? 60) >= profile.light.hitCost;
      })
    )
      return;
    if (backup.length) {
      backup[0].durability = backup[0].id === 'simple_knife' ? 8 : 12;
      this.emergencyNote =
        '应急修复' + this.board.getDef(backup[0])?.name + '至 ' + backup[0].durability + ' 耐久';
      return;
    }

    if (this.board.placed.some((i) => i.id === 'sls_pistol')) {
      const added = this.board.autoPlaceInBoard('pistol_round');
      if (added.ok && added.uid) {
        const st = this.board.placed.find((i) => i.uid === added.uid);
        if (st) st.count = 3;
      } else if (isFieldKit(this.board)) {
        organizeLoot(this.board);
      }
      this.emergencyNote = '弹尽防死档：应急配发 9mm 弹药 ×3';
    } else if (this.board.placed.some((i) => i.id === 'combat_knife')) {
      this.knife = Math.max(this.knife, 12);
      this.emergencyNote = '无可用弹药：应急修复小刀至 12 耐久';
    }
  }

  startCombat(
    mode: 'run' | 'practice' | 'melee-trial' | 'melee-crowd' = 'run',
    practiceRoom?: CorridorRoomConfig,
    magazines?: Record<string, number>,
  ): FpsArenaEngine {
    if (this.phase !== 'prep') throw new Error('必须先整备才能开战');
    if (mode === 'run' && isFiniteCarry(this.board)) {
      clearGroundLoot(this.board);
      const validUids = new Set([...this.board.bags, ...this.board.placed, ...this.board.tray].map((i) => i.uid));
      for (const uid of this.lockedIngredients) {
        if (!validUids.has(uid)) this.lockedIngredients.delete(uid);
      }
    }
    this.ensurePlayableReserve();
    const extractionRoom =
      mode === 'run' && this.isExtractionMode && this.nextWave.corridorRoom
        ? { ...CORRIDOR_ROOMS[this.nextWave.corridorRoom], canEvacuate: false }
        : undefined;
    const meleeFeatures =
      mode === 'melee-trial'
        ? FULL_MELEE_TRIAL_FLAGS
        : mode === 'melee-crowd'
          ? EXTRACTION_MELEE_FLAGS
          : mode === 'run' && this.isExtractionMode
            ? (this.customMeleeFeatures ?? EXTRACTION_MELEE_FLAGS)
            : NO_MELEE_FLAGS;
    const combat = startArena({
      grid: this.catalog,
      magazines,
      weaponBases: this.weaponBases,
      board: this.board,
      wave: this.nextWave,
      hp: this.hp,
      maxHp: this.maxHp,
      knife: this.carriesKnife() ? this.knife : 0,
      seed: this.seed ^ (0x473a + this.stageIndex),
      corridorSeed: mode === 'run' ? this.seed + this.stageIndex * 10007 : 42,
      practice: mode !== 'run',
      meleeTrial: mode === 'melee-trial',
      meleeFeatures: meleeFeatures === NO_MELEE_FLAGS ? undefined : meleeFeatures,
      restrainedTorsoPush: mode === 'run' && this.isExtractionMode,
      room: mode === 'run' ? extractionRoom : practiceRoom,
    });
    this.activeCombat = combat;
    this.phase = 'combat';
    return combat;
  }

  completeCombat(): StageRunReport | null {
    const combat = this.activeCombat;
    if (!combat || this.phase !== 'combat') return null;
    if (!combat.outcome && combat.corridor?.cleared) combat.outcome = 'victory';
    if (!combat.outcome) return null;
    this.hp = Math.max(0, Math.round(combat.hp));
    if (this.carriesKnife()) this.knife = Math.max(0, Math.round(combat.knifeReserve));

    const stageReport: StageRunReport = {
      stageIndex: this.stageIndex,
      stageLabel: this.nextWave.label,
      report: combat.buildBattleReport(),
      routeTitle: this.selectedRouteTitle || undefined,
      weapons: combat.slots.filter((s) => s.kind === 'weapon').map((s) => s.label),
    };
    this.reports.push(stageReport);
    this.activeCombat = null;
    this.milestoneNote = '';

    if (combat.outcome !== 'victory' || this.hp <= 0) {
      this.outcome = 'defeated';
      this.extractionStatus = 'kia';
      this.phase = 'ended';
      return stageReport;
    }

    if (!this.isExtractionMode && this.stageIndex >= this.totalStages - 1) {
      this.outcome = 'victory';
      this.extractionStatus = 'classic_win';
      this.phase = 'ended';
      return stageReport;
    }

    // Room 2 milestone in extraction mode: first firearm earned with strictly scarce ammo (only 4 rounds)!
    if (this.isExtractionMode && this.stageIndex === 1) {
      const ownsPistol = [...this.board.placed, ...this.board.tray].some((i) => i.id === 'sls_pistol');
      if (!ownsPistol) {
        this.board.addItemToTray('sls_pistol', 1);
      }
      this.grant('pistol_round', 4);
      if (isFieldKit(this.board)) organizeLoot(this.board);
      this.milestoneNote = ownsPistol
        ? '里程碑补给：已有银鹰手枪，补充 4 发 9mm 弹药。'
        : '里程碑缴获：银鹰手枪 + 仅 4 发 9mm 弹药（子弹稀缺，建议留作打断或救命，日常仍用弓/弩/小刀）';
    }

    this.phase = 'report';
    return stageReport;
  }

  advanceFromReport(): void {
    if (this.phase !== 'report') return;
    this.currentDrafts = this.buildDraftOptions();
    this.phase = 'draft';
  }

  private advanceAfterDraft(): void {
    this.currentDrafts = [];
    if (this.isExtractionMode) {
      const atExtractionPoint = (this.stageIndex + 1) % this.extractionInterval === 0;
      if (atExtractionPoint || this.stageIndex >= this.totalStages - 1) {
        this.phase = 'extract';
        return;
      }
      this.lastShopNote = '';
      this.currentShopOffers = this.buildShopOffers();
      this.phase = 'shop';
      return;
    }
    this.currentRoutes = this.buildRouteChoicesForStage(this.stageIndex);
    this.phase = 'route';
  }

  chooseDraft(draftId: string): boolean {
    if (this.phase !== 'draft') return false;
    const option = this.currentDrafts.find((d) => d.id === draftId);
    if (!option) return false;
    this.draftPickedIds.add(option.id);
    if (this.latestReport) this.latestReport.draftTitle = option.title;
    const [main, extra] = draftRewards(option);
    this.board.addItemToTray(main.itemId, main.count);
    if (extra) this.grant(extra.itemId, extra.count);
    if (isFieldKit(this.board)) organizeLoot(this.board);
    this.advanceAfterDraft();
    return true;
  }

  skipDraftForRest(): void {
    if (this.phase !== 'draft') return;
    if (this.latestReport) this.latestReport.draftTitle = '休整';
    const rest = this.planRest();
    this.hp = rest.hp;
    this.knife = rest.knife;
    this.advanceAfterDraft();
  }

  chooseRoute(routeId: RunRouteChoice['id']): boolean {
    if (this.phase !== 'route') return false;
    const choice = this.currentRoutes.find((r) => r.id === routeId);
    if (!choice) return false;

    for (const rw of choice.rewards) this.grant(rw.itemId, rw.count);
    const recovery = this.planRecovery(choice);
    this.knife = recovery.knife;
    this.hp = recovery.hp;

    this.stageIndex += 1;
    this.syncExtractionRecipes();
    this.selectedRouteTitle = choice.title;
    this.nextWave = choice.nextWave;
    if (isFieldKit(this.board)) organizeLoot(this.board);
    this.currentRoutes = [];
    this.phase = 'prep';
    return true;
  }

  collectBoardInventoryRecords(): ExtractedItemRecord[] {
    const all = [...this.board.placed, ...carriedTray(this.board)];
    return all.map((inst) => {
      const def = this.board.getDef(inst);
      return {
        id: inst.id,
        name: def?.name ?? inst.id,
        count: inst.count ?? 1,
        durability: inst.durability,
        value: estimateCaseInstanceValue(this.board, inst),
        lootTier: def?.lootTier,
      };
    });
  }

  /** Each item is rounded once, including items later sold or sent to the stash. */
  previewExtraction() {
    const multiplier = this.extractionMultiplier;
    const items = this.collectBoardInventoryRecords().map((item) => ({
      ...item,
      value: Math.round(item.value * multiplier),
    }));
    return { items, total: items.reduce((sum, item) => sum + item.value, 0) };
  }

  buildRunSummary(): RunSummary {
    let fired = 0;
    let hit = 0;
    let modTriggers = 0;
    let combos = 0;
    let props = 0;
    let dmgTaken = 0;
    let axes = 0;
    let parries = 0;
    let headshots = 0;

    for (const st of this.reports) {
      fired += st.report.reactionSide.shotsFired;
      hit += st.report.reactionSide.shotsHit;
      modTriggers += st.report.buildSide.modTriggers;
      combos += st.report.buildSide.elementalCombos;
      props += st.report.buildSide.propsTriggered;
      dmgTaken += st.report.reactionSide.damageTaken;
      axes += st.report.reactionSide.axesShotDown;
      parries += st.report.reactionSide.parries;
      headshots += st.report.reactionSide.headshots;
    }

    const accuracyPct = fired > 0 ? Math.round((hit / fired) * 100) : 0;
    const score =
      (this.outcome === 'victory' ? 50 : 0) +
      Math.round(accuracyPct * 0.25) +
      Math.min(20, modTriggers * 2 + combos * 4 + props * 3) +
      (dmgTaken === 0 ? 15 : dmgTaken <= 30 ? 8 : 0);
    const grade: RunSummary['grade'] =
      this.outcome !== 'victory'
        ? 'C'
        : score >= 88
          ? 'S'
          : score >= 70
            ? 'A'
            : score >= 52
              ? 'B'
              : 'C';

    const medals: string[] = [];
    if (this.outcome === 'victory' && dmgTaken === 0) medals.push('零伤突围');
    if (combos >= 2) medals.push('元素炼金');
    if (axes >= 1 || parries >= 1) medals.push('弹反大师');
    if (headshots >= 4 && accuracyPct >= 65) medals.push('精准死神');
    if (props >= 2) medals.push('爆破专家');

    const mult = this.extractionMultiplier;
    let extractedItems: ExtractedItemRecord[] = [];
    let rescuedItems: ExtractedItemRecord[] = [];
    let extractedValue = 0;
    let lostValue = 0;

    if (this.outcome === 'victory') {
      const extraction = this.previewExtraction();
      extractedItems = extraction.items;
      extractedValue = extraction.total;
      if (this.extractionStatus === 'deep_extracted') medals.push('深层满载撤离');
      else if (this.isExtractionMode) medals.push('安全撤离');
    } else if (this.isExtractionMode) {
      const safeSlots = this.meta.safePocketTier;
      const carried = [...this.board.placed, ...carriedTray(this.board)];
      const sorted = [...carried].sort((a, b) => {
        const lockA = this.lockedIngredients.has(a.uid) ? 1 : 0;
        const lockB = this.lockedIngredients.has(b.uid) ? 1 : 0;
        if (lockA !== lockB) return lockB - lockA;
        return estimateCaseInstanceValue(this.board, b) - estimateCaseInstanceValue(this.board, a);
      });
      const nonWeapons = sorted.filter((i) => this.board.getDef(i)?.type !== 'weapon');
      const rescuedSet = new Set(nonWeapons.slice(0, safeSlots).map((i) => i.uid));
      for (const inst of carried) {
        const def = this.board.getDef(inst);
        const val = estimateCaseInstanceValue(this.board, inst);
        const rec: ExtractedItemRecord = {
          id: inst.id,
          name: def?.name ?? inst.id,
          count: inst.count ?? 1,
          durability: inst.durability,
          value: val,
          lootTier: def?.lootTier,
        };
        if (rescuedSet.has(inst.uid)) {
          rescuedItems.push(rec);
          extractedValue += val;
        } else {
          lostValue += val;
        }
      }
    }

    return {
      outcome: this.outcome ?? 'defeated',
      extractionStatus:
        this.extractionStatus ?? (this.outcome === 'victory' ? 'classic_win' : 'kia'),
      seed: this.seed,
      stagesCleared: this.reports.filter((stage) => stage.report.outcome === 'victory').length,
      totalStages: this.totalStages,
      grade,
      accuracyPct,
      totalModTriggers: modTriggers,
      totalCombos: combos,
      totalPropsTriggered: props,
      totalDamageTaken: dmgTaken,
      finalHp: this.hp,
      finalKnife: this.knife,
      medals,
      extractionMultiplier: mult,
      extractedValue,
      extractedItems,
      rescuedItems,
      lostValue,
    };
  }

  restart(seed = this.seed, nextMeta?: FpsRunMetaBonuses): void {
    Object.assign(
      this,
      new FpsRunController(seed, this.catalog, undefined, {
        mode: this.mode,
        maxRooms: this.totalStages,
        extractionInterval: this.extractionInterval,
        meta: nextMeta ?? this.meta,
        meleeFeatures: this.customMeleeFeatures,
        finiteCarry: this.finiteCarryOpt,
        directCraft: this.directCraftOpt,
      }),
    );
  }
}
