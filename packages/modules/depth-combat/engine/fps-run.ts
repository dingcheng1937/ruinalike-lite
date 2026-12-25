import type { GridCaseCatalog } from '../../../schema/grid-case.ts';
import { AttacheCaseBoard } from '../../../shared/case/engine/case-board.ts';
import { startArena, makeSeededRng } from './corridor-adapter.ts';
import { AXE, PIPE } from './melee.ts';
import { combineKit, equipKit, formulas, isFieldKit, kitRecipes, organizeLoot } from './field-kit.ts';
import {
  CORRIDOR_MUTATORS,
  ENEMY_SPECS,
  type FpsArenaEngine,
  type ArenaBattleReport,
  type ArenaWaveDef,
  type CorridorMutatorId,
} from './fps-arena-engine.ts';
import {
  applyFpsRunPresetToBoard,
  createFpsRunCatalog,
  type FpsRunPresetId,
} from './fps-run-catalog.ts';

import type { CorridorRoomConfig } from '../../../combat-core/corridor-rooms.ts';

export type FpsRunPhase = 'prep' | 'combat' | 'report' | 'draft' | 'route' | 'ended';

export function loadingBayWave(front = 8, rear = 10): ArenaWaveDef {
  return {
    key: 'run_s1',
    room: 'loading',
    label: '装卸大厅 · 双线逼近',
    desc: '两名感染者从两翼逼近。趁远点射，等敌人靠近侧翼油桶时引爆，或打腿后近身处决。',
    props: [{ kind: 'barrel', distance: 7.9, lane: 1 }],
    enemies: [
      { spec: ENEMY_SPECS.infected, distance: front },
      { spec: ENEMY_SPECS.infected, distance: rear },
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
  rarity: 'relic' | 'weapon' | 'mod' | 'supply';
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
}

export interface RunSummary {
  outcome: 'victory' | 'defeated';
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
}

const DRAFT_POOL: readonly RunDraftOption[] = [
  {
    id: 'draft_frost_mag',
    itemId: 'frost_mag',
    title: '寒霜弹匣',
    tag: 'L 型跨系遗物',
    shapeLabel: '2格 L型 · 1☆',
    desc: '实弹枪械命中附寒 +26，冻结后可切霰弹或处决触发 2.2× 碎冰暴击。',
    rarity: 'relic',
  },
  {
    id: 'draft_flux_conduit',
    itemId: 'flux_conduit',
    title: '聚能转接环',
    tag: 'T 型双星遗物',
    shapeLabel: '2格 T型 · 2☆',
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
    shapeLabel: '3×2 格',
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
    shapeLabel: '3×2 格',
    desc: '重力抛射高爆榴弹，无视重甲范围破势与震退压制集群。',
    rarity: 'weapon',
  },
  {
    id: 'draft_astral_wand',
    itemId: 'astral_wand',
    title: '星界魔杖',
    tag: '多目标追踪',
    shapeLabel: '2×2 格',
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
    shapeLabel: '2×2 格',
    desc: '920 RPM 极速扫腿与叠加寒意，高速幼体群袭的克星。',
    rarity: 'weapon',
  },
  {
    id: 'draft_speed_loader',
    itemId: 'speed_loader',
    title: '快速装弹器',
    tag: '星标配件',
    shapeLabel: '1格 · 1☆',
    desc: '星标指向枪械：换弹时间 ×0.72，后坐回正速度显著加快。',
    rarity: 'mod',
  },
  {
    id: 'draft_shotgun_choke',
    itemId: 'shotgun_choke',
    title: '霰弹收束器',
    tag: '星标配件',
    shapeLabel: '1格 · 1☆',
    desc: '星标指向霰弹/手枪/冲锋：大幅收束散布圈 ×0.68，中距弹丸更集中。',
    rarity: 'mod',
  },
  {
    id: 'draft_precision_core',
    itemId: 'precision_core',
    title: '精准机芯',
    tag: '星标配件',
    shapeLabel: '1格 · 1☆',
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
    shapeLabel: '1格 + 1格',
    desc: '提供 +75 HP 紧急回复与一枚全场致盲 3.5s 的战术闪光弹。',
    rarity: 'supply',
  },
];

const MUTATOR_KEYS = Object.keys(CORRIDOR_MUTATORS) as CorridorMutatorId[];

/**
 * Pure TS 3-stage tactical 2D FPS roguelite run controller.
 * Connects AttacheCaseBoard crafting/packing/salvaging -> FpsArenaEngine combat ->
 * dual-dimension report -> 3-choice blueprint draft -> branching route rewards -> boss corridor.
 * Zero DOM / zero Vue / zero audio dependencies.
 */
export class FpsRunController {
  readonly catalog: GridCaseCatalog;
  readonly board: AttacheCaseBoard;
  readonly seed: number;
  private readonly encounterRng: () => number;

  phase: FpsRunPhase = 'prep';
  stageIndex = 0;
  readonly totalStages = 3;
  hp = 100;
  maxHp = 100;
  knife = 60;
  maxKnife = 100;
  outcome: 'victory' | 'defeated' | null = null;
  activePreset: FpsRunPresetId | null = 'precision_exec';
  activeCombat: FpsArenaEngine | null = null;
  reports: StageRunReport[] = [];
  currentDrafts: RunDraftOption[] = [];
  currentRoutes: RunRouteChoice[] = [];
  selectedRouteTitle = '';
  emergencyNote = '';
  nextWave: ArenaWaveDef;
  private draftPickedIds = new Set<string>();
  readonly lockedIngredients = new Set<string>();

  constructor(seed = 42, catalog?: GridCaseCatalog, battle?: {arena:FpsArenaEngine;wave:ArenaWaveDef}) {
    this.seed = seed;
    this.encounterRng = makeSeededRng(seed);
    this.catalog = catalog ?? createFpsRunCatalog();
    if (battle) {
      this.board = battle.arena.board;
      this.nextWave = battle.wave;
      this.activeCombat = battle.arena;
      this.phase = 'combat';
      return;
    }
    this.board = new AttacheCaseBoard(this.catalog);
    applyFpsRunPresetToBoard(this.board, 'precision_exec');
    this.nextWave = this.buildStageOneWave();
  }

  private jitterDist(base: number): number {
    return Number((base + (this.encounterRng() * 1.1 - 0.5)).toFixed(1));
  }

  private pickMutator(): CorridorMutatorId {
    const idx = Math.floor(this.encounterRng() * MUTATOR_KEYS.length);
    return MUTATOR_KEYS[Math.min(MUTATOR_KEYS.length - 1, Math.max(0, idx))];
  }

  private buildStageOneWave(): ArenaWaveDef {
    return {
      mutator: this.pickMutator(),
      ...loadingBayWave(this.jitterDist(8), this.jitterDist(10)),
    };
  }

  private buildStageTwoRoutePool(): RunRouteChoice[] {
    const mArmory = this.pickMutator();
    const mArcane = this.pickMutator();
    const mMarket = this.pickMutator();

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
          desc: '能量盾卫正面抗实弹：射击电箱破盾、AP 贯通或致盲绕盾，并留意后排飞斧。',
          mutator: mArmory,
          props: [
            { kind: 'electric_box', distance: 5.4, lane: 1 },
            { kind: 'barrel', distance: 7.4, lane: -1 },
          ],
          enemies: [
            { spec: ENEMY_SPECS.shield_guard, distance: this.jitterDist(5.2) },
            { spec: ENEMY_SPECS.thrower, distance: this.jitterDist(8.4) },
          ],
        },
      },
      {
        id: 'arcane',
        sceneKey: 'arcane',
        title: '异常魔导室',
        tag: '元素 / 控再生',
        desc: '遭遇再生体精英与高速幼体，入场前领取凛冬冰霜、炽炎法典与精密零件。',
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
          desc: '再生体精英会持续回血：射击油桶或用火焰压制再生，配合幼体压境控场。',
          mutator: mArcane,
          props: [
            { kind: 'barrel', distance: 5.6, lane: -1 },
            { kind: 'electric_box', distance: 6.9, lane: 1 },
          ],
          enemies: [
            { spec: ENEMY_SPECS.latcher, distance: this.jitterDist(4.3) },
            { spec: ENEMY_SPECS.regenerator, distance: this.jitterDist(6.4) },
            { spec: ENEMY_SPECS.latcher, distance: this.jitterDist(7.5) },
          ],
        },
      },
      {
        id: 'blackmarket',
        sceneKey: 'safehouse',
        title: '黑市改装间',
        tag: '混搭 / 跨系遗物',
        desc: '遭遇高速幼体与投掷手，入场前领取跨系遗物与高频火力补充。',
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
          desc: '幼体从近处扑来。击爆电箱拖住它，给拦截后排飞斧留出时间。',
          mutator: mMarket,
          props: [{ kind: 'electric_box', distance: 5.9, lane: -1 }],
          enemies: [
            { spec: ENEMY_SPECS.latcher, distance: this.jitterDist(4.2) },
            { spec: ENEMY_SPECS.thrower, distance: this.jitterDist(8.3) },
          ],
        },
      },
    ];
  }

  private buildFinalWave(mutator: CorridorMutatorId): ArenaWaveDef {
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
        { spec: ENEMY_SPECS.infected, distance: this.jitterDist(4.8) },
        { spec: ENEMY_SPECS.thrower, distance: this.jitterDist(8.6) },
        { spec: { ...ENEMY_SPECS.brute, hidden: false }, distance: this.jitterDist(9.4) },
      ],
    };
  }

  private buildDraftOptions(): RunDraftOption[] {
    const rewardRng = makeSeededRng(this.seed ^ (0x51a7 + this.stageIndex));
    const owned = new Set([...this.board.placed, ...this.board.tray].map((i) => i.id));
    const relics = DRAFT_POOL.filter(
      (o) => o.rarity === 'relic' && !this.draftPickedIds.has(o.id) && !owned.has(o.itemId),
    );
    const others = DRAFT_POOL.filter(
      (o) =>
        o.rarity !== 'relic' &&
        !this.draftPickedIds.has(o.id) &&
        (o.rarity === 'supply' || !owned.has(o.itemId)),
    );

    const shuffle = <T,>(arr: T[]): T[] => {
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(rewardRng() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };

    const picks: RunDraftOption[] = [];
    const sRelics = shuffle(relics);
    const sOthers = shuffle(others);
    if (sRelics.length > 0) picks.push(sRelics[0]);
    for (const cand of sOthers) {
      if (picks.length >= 3) break;
      if (!picks.some((p) => p.id === cand.id)) picks.push(cand);
    }
    for (const cand of shuffle([...DRAFT_POOL])) {
      if (picks.length >= 3) break;
      if (!picks.some((p) => p.id === cand.id)) picks.push(cand);
    }
    return picks;
  }

  private buildRouteChoicesForStage(stageIndex: number): RunRouteChoice[] {
    if (stageIndex === 0) {
      const pool = this.buildStageTwoRoutePool();
      // Deterministic seed-driven 2-of-3 selection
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
    // Presets occupy the entire grid, regardless of the last player's bag layout.
    if (isFieldKit(this.board)) this.board.bags = [{ id: '__base', uid: 'base', x: 0, y: 0, rotation: 0 }];
    const ok = applyFpsRunPresetToBoard(this.board, presetId);
    if (ok) this.activePreset = presetId;
    if (ok) this.lockedIngredients.clear();
    if (ok && isFieldKit(this.board)) equipKit(this.board, false);
    return ok;
  }

  prepareKit(starter: boolean) {
    if (this.phase !== 'prep' || this.stageIndex !== 0) return;
    if (starter) this.activePreset = null;
    this.lockedIngredients.clear();
    equipKit(this.board,starter);
  }

  private carriesKnife() {
    return !isFieldKit(this.board) || this.board.placed.some(i => i.id === 'combat_knife');
  }

  /** Move the existing stack, never mint a second item when the case is full. */
  placeFirstFit(uid: string): boolean {
    if (this.phase !== 'prep' && this.phase !== 'draft' && this.phase !== 'route') return false;
    const item = this.board.tray.find(t => t.uid === uid);
    if (!item) return false;
    const attachment = !!this.board.getDef(item)?.adjacencyMod;
    let fallback: [number, number, number] | undefined;
    for (let rot = 0; rot < 4; rot++) {
      for (let y = 0; y < this.board.rows; y++) {
        for (let x = 0; x < this.board.cols; x++) {
          if (!this.board.canPlaceDefAt(item.id, x, y, rot).ok) continue;
          if (attachment) {
            // Prefer a live star without moving any item the player already positioned.
            const trial = this.board.preview(uid, x, y, rot);
            if (!trial.board.beltLinks().some(link => link.sourceUid === uid)) {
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
      const target = this.board.placed.find(i=>i.id===mode);
      if (!target || (target.durability ?? 60) >= 60) return {ok:false,note:'没有需要修复的随身武器'};
      this.board.tray.splice(idx, 1);
      const before = target.durability ?? 60;
      target.durability = Math.min(60,before + 15);
      return {ok:true,note:this.board.getDef(target)?.name + '修复 +' + (target.durability-before) + ' 耐久'};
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

    // Smart ammo choice matching weapons currently placed in the case
    const placedIds = new Set(this.board.placed.map((i) => i.id));
    let ammoId: 'pistol_round' | 'shell_round' | 'heavy_round' = 'pistol_round';
    let count = 6;
    let label = '9mm 弹药 ×6';
    if (placedIds.has('m24_sniper') || placedIds.has('m79_launcher')) {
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
      const recipe = kitRecipes(this.board).find((r) => r.id === recipeId);
      if (!recipe) return { ok: false, reason: '未知配方' };
      const match = formulas(this.board, this.lockedIngredients).find((f) => f.id === recipeId);
      if (!match) return { ok: false, reason: '材料不足、已锁定或未同页贴边' };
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

    if (commit.uid) this.placeFirstFit(commit.uid);
    return { ok: true, resultId: recipe.resultId };
  }

  private ensurePlayableReserve(): void {
    this.emergencyNote = '';
    const hasMagicOrHeat = this.board.placed.some((i) =>
      ['x09_railgun', 'helios_laser', 'fire_tome', 'frost_prism', 'storm_staff', 'astral_wand'].includes(i.id),
    );
    const hasAmmo =
      (this.board.placed.some((i) => i.id === 'sls_pistol' || i.id === 'vector_smg') &&
        this.board.placed.some((i) => i.id === 'pistol_round')) ||
      (this.board.placed.some((i) => i.id === 'm870_shotgun') &&
        this.board.placed.some((i) => i.id === 'shell_round')) ||
      (this.board.placed.some((i) => i.id === 'm24_sniper' || i.id === 'm79_launcher') &&
        this.board.placed.some((i) => i.id === 'heavy_round'));
    const hasKnife = this.board.placed.some((i) => i.id === 'combat_knife') && this.knife >= 2;
    const backup = this.board.placed.filter(i=>i.id==='hand_axe'||i.id==='steel_pipe');
    if (hasMagicOrHeat || hasAmmo || hasKnife || backup.some(item => {
      const profile = item.id === 'hand_axe' ? AXE : PIPE;
      return (item.durability ?? 60) >= profile.light.hitCost;
    })) return;
    if (backup.length) {
      backup[0].durability = 12;
      this.emergencyNote = '应急修复' + this.board.getDef(backup[0])?.name + '至 12 耐久';
      return;
    }

    if (this.board.placed.some((i) => i.id === 'sls_pistol')) {
      const added = this.board.autoPlaceInBoard('pistol_round');
      if (added.ok && added.uid) {
        const st = this.board.placed.find((i) => i.uid === added.uid);
        if (st) st.count = 4;
      } else if (isFieldKit(this.board)) {
        organizeLoot(this.board);
      }
      this.emergencyNote = '弹尽防死档：应急配发 9mm 弹药 ×4';
    } else {
      this.knife = Math.max(this.knife, 12);
      this.emergencyNote = '无可用弹药：应急修复小刀至 12 耐久';
    }
  }

  startCombat(mode: 'run' | 'practice' = 'run', practiceRoom?: CorridorRoomConfig): FpsArenaEngine {
    if (this.phase !== 'prep') throw new Error('必须先整备才能开战');
    this.ensurePlayableReserve();
    const combat = startArena({
      grid:this.catalog, board:this.board, wave:this.nextWave, hp:this.hp, maxHp:this.maxHp,
      knife:this.carriesKnife() ? this.knife : 0,
      seed:this.seed ^ (0x473a + this.stageIndex),
      corridorSeed:mode==='practice'?42:this.seed + this.stageIndex * 10007,
      practice:mode==='practice',room: mode==='practice'?practiceRoom:undefined,
    });
    this.activeCombat = combat;
    this.phase = 'combat';
    return combat;
  }

  completeCombat(): StageRunReport | null {
    const combat = this.activeCombat;
    if (!combat || this.phase !== 'combat' || !combat.outcome) return null;
    this.hp = Math.max(0, Math.round(combat.hp));
    if (this.carriesKnife()) this.knife = Math.max(0, Math.round(combat.knifeReserve));

    const stageReport: StageRunReport = {
      stageIndex: this.stageIndex,
      stageLabel: this.nextWave.label,
      report: combat.buildBattleReport(),
      routeTitle: this.selectedRouteTitle || undefined,
      weapons: combat.slots.filter(s => s.kind === 'weapon').map(s => s.label),
    };
    this.reports.push(stageReport);
    this.activeCombat = null;

    if (combat.outcome !== 'victory' || this.hp <= 0) {
      this.outcome = 'defeated';
      this.phase = 'ended';
      return stageReport;
    }

    if (this.stageIndex >= this.totalStages - 1) {
      this.outcome = 'victory';
      this.phase = 'ended';
      return stageReport;
    }

    this.phase = 'report';
    return stageReport;
  }

  advanceFromReport(): void {
    if (this.phase !== 'report') return;
    this.currentDrafts = this.buildDraftOptions();
    this.phase = 'draft';
  }

  chooseDraft(draftId: string): boolean {
    if (this.phase !== 'draft') return false;
    const option = this.currentDrafts.find((d) => d.id === draftId);
    if (!option) return false;
    this.draftPickedIds.add(option.id);
    if (this.latestReport) this.latestReport.draftTitle = option.title;
    this.board.addItemToTray(option.itemId, 1);
    if (option.extraItemId) this.grant(option.extraItemId, option.extraCount ?? 1);
    this.currentDrafts = [];
    this.currentRoutes = this.buildRouteChoicesForStage(this.stageIndex);
    this.phase = 'route';
    return true;
  }

  skipDraftForRest(): void {
    if (this.phase !== 'draft') return;
    if (this.latestReport) this.latestReport.draftTitle = '休整';
    this.hp = Math.min(this.maxHp, this.hp + 15);
    this.knife = Math.min(this.maxKnife, this.knife + 12);
    this.currentDrafts = [];
    this.currentRoutes = this.buildRouteChoicesForStage(this.stageIndex);
    this.phase = 'route';
  }

  chooseRoute(routeId: RunRouteChoice['id']): boolean {
    if (this.phase !== 'route') return false;
    const choice = this.currentRoutes.find((r) => r.id === routeId);
    if (!choice) return false;

    for (const rw of choice.rewards) this.grant(rw.itemId, rw.count);
    if (choice.repairKnife) {
      this.knife = Math.min(this.maxKnife, this.knife + choice.repairKnife);
    }
    if (choice.healHp) {
      this.hp = Math.min(this.maxHp, this.hp + choice.healHp);
    }

    this.stageIndex += 1;
    this.selectedRouteTitle = choice.title;
    this.nextWave = choice.nextWave;
    if (isFieldKit(this.board)) organizeLoot(this.board);
    this.currentRoutes = [];
    this.phase = 'prep';
    return true;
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

    return {
      outcome: this.outcome ?? 'defeated',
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
    };
  }

  restart(seed = this.seed): void {
    // Replace the board (including undo history), encounter RNG and every per-run field.
    Object.assign(this, new FpsRunController(seed, this.catalog));
  }
}
