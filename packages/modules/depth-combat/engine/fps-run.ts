import type { GridCaseCatalog } from '../../../schema/grid-case.ts';
import { AttacheCaseBoard } from '../../../shared/case/engine/case-board.ts';
import {
  ENEMY_SPECS,
  FpsArenaEngine,
  type ArenaBattleReport,
  type ArenaWaveDef,
} from './fps-arena-engine.ts';
import {
  applyFpsRunPresetToBoard,
  createFpsRunCatalog,
  type FpsRunPresetId,
} from './fps-run-catalog.ts';

export type FpsRunPhase = 'prep' | 'combat' | 'report' | 'route' | 'ended';

export interface RunRouteChoice {
  id: 'armory' | 'arcane' | 'safehouse';
  title: string;
  tag: string;
  desc: string;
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
}

function makeSeededRng(seed: number): () => number {
  let s = (Math.floor(seed) || 1) % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Pure TS 3-stage tactical 2D FPS roguelite run controller.
 * Connects AttacheCaseBoard crafting/packing -> FpsArenaEngine combat ->
 * dual-dimension report -> branching route rewards -> final boss corridor.
 * Zero DOM / zero Vue / zero audio dependencies.
 */
export class FpsRunController {
  readonly catalog: GridCaseCatalog;
  readonly board: AttacheCaseBoard;
  readonly seed: number;
  private readonly rng: () => number;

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
  currentRoutes: RunRouteChoice[] = [];
  selectedRouteTitle = '';
  emergencyNote = '';
  nextWave: ArenaWaveDef;

  constructor(seed = 42, catalog?: GridCaseCatalog) {
    this.seed = seed;
    this.rng = makeSeededRng(seed);
    this.catalog = catalog ?? createFpsRunCatalog();
    this.board = new AttacheCaseBoard(this.catalog);
    // Start with the precision preset already cleanly linked inside the 7x4 case
    applyFpsRunPresetToBoard(this.board, 'precision_exec');
    this.nextWave = this.buildStageOneWave();
  }

  private jitterDist(base: number): number {
    return Number((base + (this.rng() * 1.1 - 0.5)).toFixed(1));
  }

  private buildStageOneWave(): ArenaWaveDef {
    return {
      key: 'run_s1',
      label: '封锁前廊 · 双近敌',
      desc: '两名近战感染者前后压近：控腿破势后体术处决省弹，或开镜红点爆头速杀。',
      enemies: [
        { spec: ENEMY_SPECS.infected, distance: this.jitterDist(4.8) },
        { spec: ENEMY_SPECS.infected, distance: this.jitterDist(7.2) },
      ],
    };
  }

  private buildStageTwoRoutes(): RunRouteChoice[] {
    return [
      {
        id: 'armory',
        title: '军械重火库',
        tag: '重火 / 破甲线',
        desc: '遭遇飞斧投掷手与近敌，战后解锁 X-09 电磁轨炮、超导核与穿甲弹。',
        rewards: [
          { itemId: 'x09_railgun', count: 1, label: 'X-09 电磁轨炮' },
          { itemId: 'flux_core', count: 1, label: '超导核（可制线圈/护盾）' },
          { itemId: 'heavy_round', count: 6, label: '重型穿甲弹 ×6' },
        ],
        nextWave: {
          key: 'run_s2_armory',
          label: '军械外廊 · 飞斧伏击',
          desc: '投掷手掩护近战感染者：凌空击落飞斧或打手打断抢攻。',
          enemies: [
            { spec: ENEMY_SPECS.infected, distance: this.jitterDist(5.0) },
            { spec: ENEMY_SPECS.thrower, distance: this.jitterDist(8.4) },
          ],
        },
      },
      {
        id: 'arcane',
        title: '异常魔导室',
        tag: '元素 / 控场线',
        desc: '遭遇高速幼体与投掷手，战后解锁凛冬冰霜、炽炎法典与精密零件。',
        rewards: [
          { itemId: 'frost_prism', count: 1, label: '凛冬冰霜' },
          { itemId: 'fire_tome', count: 1, label: '炽炎法典' },
          { itemId: 'precision_parts', count: 1, label: '精密零件（破势/刀柄）' },
          { itemId: 'green_herb', count: 1, label: '绿色草药' },
        ],
        nextWave: {
          key: 'run_s2_arcane',
          label: '魔导隔间 · 疾速群袭',
          desc: '两只高速幼体配合后排飞斧手，适合霰弹压制或闪光弹控场。',
          enemies: [
            { spec: ENEMY_SPECS.latcher, distance: this.jitterDist(4.4) },
            { spec: ENEMY_SPECS.latcher, distance: this.jitterDist(5.9) },
            { spec: ENEMY_SPECS.thrower, distance: this.jitterDist(8.6) },
          ],
        },
      },
      {
        id: 'safehouse',
        title: '战术安全屋',
        tag: '续航 / 补给线',
        desc: '稳妥补充弹药、修刀与治疗草药，并获得一枚截击机芯强化反制。',
        rewards: [
          { itemId: 'pistol_round', count: 10, label: '9mm 弹药 ×10' },
          { itemId: 'shell_round', count: 4, label: '12G 霰弹 ×4' },
          { itemId: 'green_herb', count: 1, label: '绿色草药' },
        ],
        repairKnife: 30,
        healHp: 20,
        nextWave: {
          key: 'run_s3_final',
          label: '核心封锁线 · 交叉终战',
          desc: '感染者 + 投掷手 + 未知重甲电锯精英：综合考验破甲/碎冰/断斧/处决！',
          enemies: [
            { spec: ENEMY_SPECS.infected, distance: this.jitterDist(4.8) },
            { spec: ENEMY_SPECS.thrower, distance: this.jitterDist(8.6) },
            { spec: ENEMY_SPECS.brute, distance: this.jitterDist(9.4) },
          ],
        },
      },
    ];
  }

  private buildFinalWave(): ArenaWaveDef {
    return {
      key: 'run_s3_final',
      label: '核心封锁线 · 交叉终战',
      desc: '感染者 + 投掷手 + 未知重甲电锯精英：综合考验破甲/碎冰/断斧/处决！',
      enemies: [
        { spec: ENEMY_SPECS.infected, distance: this.jitterDist(4.8) },
        { spec: ENEMY_SPECS.thrower, distance: this.jitterDist(8.6) },
        { spec: ENEMY_SPECS.brute, distance: this.jitterDist(9.4) },
      ],
    };
  }

  get latestReport(): StageRunReport | null {
    return this.reports.at(-1) ?? null;
  }

  applyPreset(presetId: FpsRunPresetId): boolean {
    if (this.phase !== 'prep') return false;
    const ok = applyFpsRunPresetToBoard(this.board, presetId);
    if (ok) this.activePreset = presetId;
    return ok;
  }

  /** Transactional craft: consumes ingredients only when the crafted item successfully enters tray/board. */
  craftRecipe(recipeId: string): { ok: boolean; reason?: string; resultId?: string } {
    const recipe = this.catalog.recipes?.find((r) => r.id === recipeId);
    if (!recipe) return { ok: false, reason: '未知配方' };

    const begun = this.board.beginCraft(recipeId);
    if (!begun.ok) return { ok: false, reason: begun.reason ?? '材料不足' };

    const commit = this.board.commitCraftToTray();
    if (!commit.ok) {
      this.board.rollbackCraft();
      return { ok: false, reason: commit.reason ?? '合成失败已回滚' };
    }

    // Try auto-placing into an open cell for immediate UX feedback; otherwise keep safely in tray.
    const inst = this.board.tray.find((t) => t.uid === commit.uid);
    if (inst) {
      const def = this.board.getDef(inst);
      if (def) {
        const auto = this.board.autoPlaceInBoard(inst.id);
        if (auto.ok) {
          this.board.tray = this.board.tray.filter((t) => t.uid !== inst.uid);
        }
      }
    }
    return { ok: true, resultId: recipe.resultId };
  }

  private ensurePlayableReserve(): void {
    this.emergencyNote = '';
    const hasMagicOrHeat = this.board.placed.some((i) =>
      ['x09_railgun', 'helios_laser', 'fire_tome', 'frost_prism', 'storm_staff'].includes(i.id),
    );
    const hasAmmo =
      (this.board.placed.some((i) => i.id === 'sls_pistol' || i.id === 'vector_smg') &&
        this.board.placed.some((i) => i.id === 'pistol_round')) ||
      (this.board.placed.some((i) => i.id === 'm870_shotgun') &&
        this.board.placed.some((i) => i.id === 'shell_round')) ||
      (this.board.placed.some((i) => i.id === 'm24_sniper') &&
        this.board.placed.some((i) => i.id === 'heavy_round'));
    const hasKnife = this.board.placed.some((i) => i.id === 'combat_knife') && this.knife >= 2;
    if (hasMagicOrHeat || hasAmmo || hasKnife) return;

    if (this.board.placed.some((i) => i.id === 'sls_pistol')) {
      const added = this.board.autoPlaceInBoard('pistol_round');
      if (added.ok && added.uid) {
        const st = this.board.placed.find((i) => i.uid === added.uid);
        if (st) st.count = 4;
      }
      this.emergencyNote = '弹尽防死档：应急配发 9mm 弹药 ×4';
    } else {
      this.knife = Math.max(this.knife, 12);
      this.emergencyNote = '无可用弹药：应急修复小刀至 12 耐久';
    }
  }

  startCombat(): FpsArenaEngine {
    this.ensurePlayableReserve();
    const combat = new FpsArenaEngine(this.catalog, {
      existingBoard: this.board,
      customWave: this.nextWave,
      ammoMode: 'grid',
      weaponPack: 'grid_loadout',
      usePlacedWeaponsOnly: true,
      initialHp: this.hp,
      maxHp: this.maxHp,
      initialKnife: this.knife,
      rng: this.rng,
    });
    this.activeCombat = combat;
    this.phase = 'combat';
    return combat;
  }

  /** Commits finished combat results back to run state and opens the dual-dimension report. */
  completeCombat(): StageRunReport | null {
    const combat = this.activeCombat;
    if (!combat) return null;
    this.hp = Math.max(0, Math.round(combat.hp));
    this.knife = Math.max(0, Math.round(combat.knife));

    const stageReport: StageRunReport = {
      stageIndex: this.stageIndex,
      stageLabel: this.nextWave.label,
      report: combat.buildBattleReport(),
      routeTitle: this.selectedRouteTitle || undefined,
    };
    this.reports.push(stageReport);
    this.activeCombat = null;

    if (combat.outcome === 'defeated' || this.hp <= 0) {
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
    if (this.stageIndex === 0) {
      this.currentRoutes = this.buildStageTwoRoutes().slice(0, 2);
      this.phase = 'route';
    } else if (this.stageIndex === 1) {
      // Offer safehouse replenishment vs bonus core before the final boss corridor
      this.currentRoutes = [
        this.buildStageTwoRoutes()[2],
        {
          id: 'armory',
          title: '封锁前军械补给',
          tag: '强攻备战',
          desc: '领取重型穿甲弹、超导核与截击机芯，直面重甲电锯精英终战。',
          rewards: [
            { itemId: 'heavy_round', count: 6, label: '重型穿甲弹 ×6' },
            { itemId: 'flux_core', count: 1, label: '超导核' },
            { itemId: 'disrupt_core', count: 1, label: '截击机芯' },
          ],
          nextWave: this.buildFinalWave(),
        },
      ];
      this.phase = 'route';
    } else {
      this.outcome = 'victory';
      this.phase = 'ended';
    }
  }

  chooseRoute(routeId: RunRouteChoice['id']): boolean {
    if (this.phase !== 'route') return false;
    const choice = this.currentRoutes.find((r) => r.id === routeId);
    if (!choice) return false;

    for (const rw of choice.rewards) {
      const def = this.board.getDef(rw.itemId);
      if (!def) continue;
      if (def.stackLimit && def.stackLimit > 1) {
        const added = this.board.addItemToTray(rw.itemId, rw.count);
        const auto = this.board.autoPlaceInBoard(rw.itemId);
        if (auto.ok && added[0]) {
          this.board.tray = this.board.tray.filter((t) => t.uid !== added[0].uid);
        }
      } else {
        for (let i = 0; i < rw.count; i++) {
          this.board.addItemToTray(rw.itemId, 1);
        }
      }
    }
    if (choice.repairKnife) {
      this.knife = Math.min(this.maxKnife, this.knife + choice.repairKnife);
    }
    if (choice.healHp) {
      this.hp = Math.min(this.maxHp, this.hp + choice.healHp);
    }

    this.stageIndex += 1;
    this.selectedRouteTitle = choice.title;
    this.nextWave = this.stageIndex >= this.totalStages - 1 ? this.buildFinalWave() : choice.nextWave;
    this.currentRoutes = [];
    this.phase = 'prep';
    return true;
  }

  restart(seed = this.seed): void {
    const fresh = new FpsRunController(seed, this.catalog);
    this.board.placed = fresh.board.placed;
    this.board.tray = fresh.board.tray;
    this.board.rebuildOccupancy();
    this.phase = 'prep';
    this.stageIndex = 0;
    this.hp = 100;
    this.knife = 60;
    this.outcome = null;
    this.activePreset = 'precision_exec';
    this.activeCombat = null;
    this.reports = [];
    this.currentRoutes = [];
    this.selectedRouteTitle = '';
    this.emergencyNote = '';
    this.nextWave = this.buildStageOneWave();
  }
}
