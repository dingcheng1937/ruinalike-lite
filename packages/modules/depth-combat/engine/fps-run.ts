import type { GridCaseCatalog } from '../../../schema/grid-case.ts';
import { AttacheCaseBoard } from '../../../shared/case/engine/case-board.ts';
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
import type {
  FpsArenaEngine,
  FpsArenaOptions,
  ArenaWaveDef,
} from './fps-arena-engine.ts';
import {
  applyFpsRunPresetToBoard,
  createFpsRunCatalog,
  estimateCaseInstanceValue,
  SURVIVAL_CRAFT_OUTPUTS,
  type FpsRunPresetId,
} from './fps-run-catalog.ts';
import {
  BENCHMARK_SEEDS,
  draftRewards,
  type AgentContractId,
  type BarterCandidate,
  type ExtractedItemRecord,
  type FpsRunMetaBonuses,
  type FpsRunMode,
  type FpsRunOptions,
  type FpsRunPhase,
  type LockdownLevel,
  type RunDraftOption,
  type RunRiskEvent,
  type RunRiskEventId,
  type RunRouteChoice,
  type RunRouteSceneKey,
  type RunSummary,
  type ShopOffer,
  type StageRunReport,
} from './extraction-types.ts';
import {
  AGENT_CONTRACT_DEFS,
  applyContractStarterGear,
  getAgentContractDef,
  getLockdownDef,
  LOCKDOWN_LEVEL_DEFS,
  type AgentContractDef,
  type LockdownLevelDef,
} from './extraction-replay.ts';
import {
  buildDraftOptions,
  buildRouteChoicesForStage,
  buildStageOneWave,
  loadingBayWave,
  scaleEnemyForDepth,
} from './extraction-waves.ts';
import {
  buildShopOffers,
  listBarterCandidates,
  planBarter,
  planRecovery,
} from './extraction-shop.ts';
import {
  buildRunSummary,
  collectBoardInventoryRecords,
  previewExtraction,
} from './extraction-settlement.ts';

export {
  AGENT_CONTRACT_DEFS,
  BENCHMARK_SEEDS,
  draftRewards,
  getAgentContractDef,
  getLockdownDef,
  loadingBayWave,
  LOCKDOWN_LEVEL_DEFS,
  scaleEnemyForDepth,
  type AgentContractDef,
  type AgentContractId,
  type BarterCandidate,
  type ExtractedItemRecord,
  type FpsRunMetaBonuses,
  type FpsRunMode,
  type FpsRunOptions,
  type FpsRunPhase,
  type LockdownLevel,
  type LockdownLevelDef,
  type RunDraftOption,
  type RunRiskEvent,
  type RunRiskEventId,
  type RunRouteChoice,
  type RunRouteSceneKey,
  type RunSummary,
  type ShopOffer,
  type StageRunReport,
};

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
  readonly lockdownLevel: LockdownLevel;
  readonly contractId: AgentContractId;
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
  activeRiskEvent: RunRiskEvent | null = null;
  private pendingRushShop = false;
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
    this.lockdownLevel =
      this.mode === 'extraction'
        ? (Math.max(0, Math.min(3, Math.floor(options?.lockdownLevel ?? 0))) as LockdownLevel)
        : 0;
    this.contractId = this.mode === 'extraction' ? (options?.contractId ?? 'standard') : 'standard';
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
      applyContractStarterGear(this.board, this.contractId, this.lockedIngredients);
      this.syncExtractionRecipes();
    } else {
      applyFpsRunPresetToBoard(this.board, 'precision_exec');
    }
    this.nextWave = buildStageOneWave(
      this.isExtractionMode,
      this.encounterRng,
      this.lockdownLevel,
    );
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
    return this.extractionInterval - (this.stageIndex % this.extractionInterval);
  }

  get extractionMultiplier(): number {
    if (!this.isExtractionMode) return 1;
    const completedCycles = Math.floor(
      this.reports.filter((r) => r.report.outcome === 'victory').length / this.extractionInterval,
    );
    const depthMult = completedCycles >= 2 || this.stageIndex >= this.extractionInterval ? 1.35 : 1;
    const lockdownMult = getLockdownDef(this.lockdownLevel).rewardMult;
    return Number((depthMult * lockdownMult).toFixed(4));
  }

  listBarterCandidates(board = this.board): BarterCandidate[] {
    return listBarterCandidates(board, this.lockedIngredients);
  }

  planRecovery(
    effect: Pick<ShopOffer, 'healHp' | 'repairKnife' | 'repairMelee'>,
    payments: readonly BarterCandidate[] = [],
  ) {
    return planRecovery({
      board: this.board,
      isExtractionMode: this.isExtractionMode,
      hp: this.hp,
      maxHp: this.maxHp,
      knife: this.knife,
      maxKnife: this.maxKnife,
      effect,
      payments,
    });
  }

  planRest() {
    return this.planRecovery({ healHp: 15, repairKnife: 12 });
  }

  planBarter(offerIds: readonly string[], paymentUids: readonly string[]) {
    return planBarter({
      phase: this.phase,
      board: this.board,
      currentShopOffers: this.currentShopOffers,
      lockedIngredients: this.lockedIngredients,
      offerIds,
      paymentUids,
    });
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
    this.currentRoutes = buildRouteChoicesForStage(
      this.isExtractionMode,
      this.stageIndex,
      this.extractionInterval,
      this.encounterRng,
      this.seed,
      this.lockdownLevel,
    );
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
    this.currentShopOffers = buildShopOffers({
      board: this.board,
      seed: this.seed,
      stageIndex: this.stageIndex,
      barterTier: this.meta.barterTier,
      lockdownLevel: this.lockdownLevel,
      contractId: this.contractId,
      includeRushOrder: this.pendingRushShop,
    });
    this.pendingRushShop = false;
    this.phase = 'shop';
    return true;
  }

  private get stashAvailable() {
    return (
      this.isExtractionMode &&
      !this.activePreset &&
      this.phase === 'prep' &&
      this.stageIndex === 0 &&
      !this.board.craftTx.pending
    );
  }

  /** The board returns one reference per added unit, including merges into existing stacks. */
  importStashItemToTray(entry: {
    id: string;
    count?: number;
    durability?: number;
    value?: number;
    stashUid?: string;
  }): {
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
    if (
      !Number.isSafeInteger(count) ||
      count < 1 ||
      count > (def.stackLimit ?? 1) ||
      (entry.value !== undefined && (!Number.isSafeInteger(entry.value) || entry.value < 0))
    ) {
      return { ok: false, reason: '仓库物资数量或估值异常' };
    }
    const added = this.board.addItemToTray(entry.id, count);
    if (!added.length) return { ok: false, reason: '无法取出物资' };
    const value =
      entry.value ??
      estimateCaseInstanceValue(this.board, {
        ...added[0],
        count,
        durability: entry.durability,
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

  previewStashReturn(
    uid: string,
  ): { ok: false; reason: string } | { ok: true; item: ExtractedItemRecord } {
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

  get latestReport(): StageRunReport | null {
    return this.reports.at(-1) ?? null;
  }

  /** Presets can only be swapped before Stage 1 begins so mid-run loot is never overwritten. */
  applyPreset(presetId: FpsRunPresetId): boolean {
    if (this.phase !== 'prep' || this.stageIndex !== 0) return false;
    if (isFieldKit(this.board))
      this.board.bags = [{ id: '__base', uid: 'base', x: 0, y: 0, rotation: 0 }];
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
      applyContractStarterGear(this.board, this.contractId, this.lockedIngredients);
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
    const stored = crafted.filter((id) => !this.board.placed.some((item) => item.id === id));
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
    mode: 'run' | 'practice' | 'melee-trial' | 'melee-crowd' | 'action-drill' = 'run',
    practiceRoom?: CorridorRoomConfig,
    magazines?: Record<string, number>,
    combatOpts?: {
      actionModel?: import('./fps-arena-types.ts').ArenaActionModel;
      recordTimeline?: boolean;
    },
  ): FpsArenaEngine {
    if (this.phase !== 'prep') throw new Error('必须先整备才能开战');
    if (mode === 'run' && isFiniteCarry(this.board)) {
      clearGroundLoot(this.board);
      const validUids = new Set(
        [...this.board.bags, ...this.board.placed, ...this.board.tray].map((i) => i.uid),
      );
      for (const uid of this.lockedIngredients) {
        if (!validUids.has(uid)) this.lockedIngredients.delete(uid);
      }
    }
    this.ensurePlayableReserve();
    const extractionRoom =
      mode === 'run' && this.isExtractionMode && this.nextWave.corridorRoom
        ? { ...CORRIDOR_ROOMS[this.nextWave.corridorRoom], canEvacuate: false }
        : undefined;
    const actionModel =
      combatOpts?.actionModel ??
      (mode === 'action-drill' || (mode === 'run' && this.isExtractionMode)
        ? 'unified'
        : 'legacy');
    const baseMeleeFeatures =
      mode === 'melee-trial'
        ? FULL_MELEE_TRIAL_FLAGS
        : mode === 'melee-crowd' || mode === 'action-drill'
          ? EXTRACTION_MELEE_FLAGS
          : mode === 'run' && this.isExtractionMode
            ? (this.customMeleeFeatures ?? EXTRACTION_MELEE_FLAGS)
            : NO_MELEE_FLAGS;
    const meleeFeatures =
      actionModel === 'legacy' && mode === 'run' && baseMeleeFeatures.rangedCoverPeek
        ? { ...baseMeleeFeatures, rangedCoverPeek: false, manualHolsterOnly: false }
        : baseMeleeFeatures;
    const recordTimeline = combatOpts?.recordTimeline ?? mode === 'action-drill';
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
      actionModel,
      recordTimeline,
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
      riskEventTitle: this.activeRiskEvent?.title,
      weapons: combat.slots.filter((s) => s.kind === 'weapon').map((s) => s.label),
    };
    this.reports.push(stageReport);
    this.activeCombat = null;
    this.milestoneNote = '';
    if (this.activeRiskEvent?.id === 'blackmarket_rush') {
      this.pendingRushShop = true;
    }
    this.activeRiskEvent = null;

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
      const ownsPistol = [...this.board.placed, ...this.board.tray].some(
        (i) => i.id === 'sls_pistol',
      );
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
    this.currentDrafts = buildDraftOptions({
      isExtractionMode: this.isExtractionMode,
      seed: this.seed,
      stageIndex: this.stageIndex,
      extractionInterval: this.extractionInterval,
      board: this.board,
      draftPickedIds: this.draftPickedIds,
    });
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
      this.currentShopOffers = buildShopOffers({
        board: this.board,
        seed: this.seed,
        stageIndex: this.stageIndex,
        barterTier: this.meta.barterTier,
        lockdownLevel: this.lockdownLevel,
        contractId: this.contractId,
        includeRushOrder: this.pendingRushShop,
      });
      this.pendingRushShop = false;
      this.phase = 'shop';
      return;
    }
    this.currentRoutes = buildRouteChoicesForStage(
      this.isExtractionMode,
      this.stageIndex,
      this.extractionInterval,
      this.encounterRng,
      this.seed,
      this.lockdownLevel,
    );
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
    for (const { item, after } of recovery.repairs) item.durability = after;

    this.stageIndex += 1;
    this.syncExtractionRecipes();
    this.selectedRouteTitle = choice.title;
    this.activeRiskEvent = choice.riskEvent ?? null;
    this.nextWave = choice.nextWave;
    if (isFieldKit(this.board)) organizeLoot(this.board);
    this.currentRoutes = [];
    this.phase = 'prep';
    return true;
  }

  collectBoardInventoryRecords(): ExtractedItemRecord[] {
    return collectBoardInventoryRecords(this.board);
  }

  previewExtraction() {
    return previewExtraction(this.board, this.extractionMultiplier);
  }

  buildRunSummary(): RunSummary {
    return buildRunSummary({
      board: this.board,
      seed: this.seed,
      lockdownLevel: this.lockdownLevel,
      contractId: this.contractId,
      outcome: this.outcome,
      extractionStatus: this.extractionStatus,
      isExtractionMode: this.isExtractionMode,
      totalStages: this.totalStages,
      hp: this.hp,
      knife: this.knife,
      extractionMultiplier: this.extractionMultiplier,
      safePocketTier: this.meta.safePocketTier,
      lockedIngredients: this.lockedIngredients,
      reports: this.reports,
    });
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
        lockdownLevel: this.lockdownLevel,
        contractId: this.contractId,
      }),
    );
  }
}
