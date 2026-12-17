import { addFlagNumber, buildFlagTree, evaluateCondition, readFlag, writeFlag } from './conditions.ts';
import { createInkHost, type CloseupPayload, type InkHost } from './ink-runtime.ts';
import type { HeadlessModuleHooks } from './module-hooks.ts';
import { findRoutePath, getRoomCompletionStatus, getVisibleLocations as resolveVisibleLocations } from './routes.ts';
import type {
  ChoiceOption,
  EvalContext,
  FlagPrimitive,
  FlagTree,
  GameBundle,
  HotspotDef,
  LocationDef,
  LogEntry,
  PuzzleRequest,
  QuestProgress,
  RegionDef,
  SaveStateData,
  WalkthroughAssert,
  WalkthroughDef,
  WalkthroughInitialState,
  WalkthroughStep,
} from './types.ts';

export interface HotspotRunOptions {
  puzzleAnswer?: string;
  puzzleFail?: boolean;
  choices?: number[];
  interactionOptions?: Record<string, unknown>;
}

export interface WalkthroughFailure {
  stepIndex: number;
  label?: string;
  message: string;
}

export interface WalkthroughRunResult {
  ok: boolean;
  stepsExecuted: number;
  durationMs: number;
  state: SaveStateData;
  failure?: WalkthroughFailure;
}

export interface HeadlessGameSession {
  readonly bundle: GameBundle;
  start: () => Promise<void>;
  getEvalContext: () => EvalContext;
  getCurrentLocation: () => LocationDef | undefined;
  getCurrentSceneImage: () => string;
  getActiveCloseup: () => CloseupPayload | null;
  getVisibleHotspots: () => HotspotDef[];
  getVisibleLocations: () => LocationDef[];
  getFlag: (path: string) => FlagPrimitive | undefined;
  getItemCount: (id: string) => number;
  getUnlockedFiles: () => string[];
  getLog: () => LogEntry[];
  clickHotspot: (hotspotId: string, opts?: HotspotRunOptions) => Promise<void>;
  travelTo: (
    targetId: string,
    opts?: { choices?: number[]; interactionOptions?: Record<string, unknown> },
  ) => Promise<{ allowed: boolean; path: string[]; message: string }>;
  combine: (recipeId: string) => Promise<void>;
  useItem: (itemId: string) => Promise<void>;
  discardItem: (itemId: string) => void;
  exportStateData: () => SaveStateData;
  importStateData: (data: SaveStateData) => void;
}

export function resolvePuzzlePreset(
  region: RegionDef,
  presetId: string,
): Omit<PuzzleRequest, 'resolve'> | undefined {
  const def = region.puzzles?.[presetId];
  if (!def) return undefined;
  const answer =
    def.mode === 'code' || def.mode === 'keypad'
      ? def.answer.trim()
      : def.answer.trim().replaceAll('/', '|');
  return {
    mode: def.mode,
    answer,
    options: def.options ?? [],
    title: def.title,
    hint: def.hint,
    image: def.image,
    imageHint: def.imageHint,
    okKnot: def.okKnot,
    failKnot: def.failKnot,
  };
}

function normalizePuzzleAnswer(mode: PuzzleRequest['mode'], raw: string): string {
  const trimmed = raw.trim();
  if (mode === 'code' || mode === 'keypad') {
    return trimmed.toUpperCase().replace(/\s+/g, '');
  }
  return trimmed.replaceAll('/', '|');
}

export interface GameSessionOptions {
  modules?: HeadlessModuleHooks[];
}

export function createGameSession(
  bundle: GameBundle,
  options?: GameSessionOptions,
): HeadlessGameSession {
  let currentLocation = bundle.region.startLocation;
  let visited: Record<string, boolean> = { [bundle.region.startLocation]: true };
  let flags: FlagTree = buildFlagTree(bundle.region.flags);
  let inventory: Record<string, number> = {};
  let quests: Record<string, QuestProgress> = {};
  let unlockedFiles: string[] = [];
  let log: LogEntry[] = [];
  let nextLogId = 1;
  let activeChoices: ChoiceOption[] = [];
  let activeCloseup: CloseupPayload | null = null;
  let inkHost: InkHost | null = null;
  let moduleState: Record<string, unknown> = {};
  let pendingPuzzleHandler: ((req: Omit<PuzzleRequest, 'resolve'>) => boolean) | null = null;
  let pendingInteractionOpts: Record<string, unknown> | null = null;

  function appendLog(speakerId: string, text: string, mood?: string) {
    const loc = bundle.region.locations.find((l) => l.id === currentLocation);
    const speakerDef = bundle.region.speakers?.[speakerId];
    log.push({
      id: nextLogId++,
      speakerId,
      speakerName: speakerDef?.name ?? (speakerId === 'narrator' ? '旁白' : speakerId),
      ...(mood ? { mood } : {}),
      text,
      locationId: currentLocation,
      locationName: loc?.name ?? currentLocation,
    });
  }

  function ensureInkHost(): InkHost {
    if (inkHost) return inkHost;
    inkHost = createInkHost(bundle.story, {
      hasFlag: (path) => Boolean(readFlag(flags, path)),
      getFlagNumber: (path) => {
        const val = readFlag(flags, path);
        return typeof val === 'number' ? val : 0;
      },
      setFlag: (path, value) => {
        writeFlag(flags, path, value);
      },
      addFlag: (path, delta) => {
        addFlagNumber(flags, path, delta);
      },
      hasItem: (id, count) => (inventory[id] ?? 0) >= count,
      addItem: (id, count) => {
        inventory[id] = (inventory[id] ?? 0) + count;
      },
      removeItem: (id, count) => {
        const next = Math.max(0, (inventory[id] ?? 0) - count);
        if (next === 0) delete inventory[id];
        else inventory[id] = next;
      },
      startQuest: (questId) => {
        const def = bundle.quests.quests[questId];
        const objectives: Record<string, { started: boolean; completed: boolean }> = {};
        if (def) {
          Object.keys(def.objectives).forEach((k, idx) => {
            objectives[k] = { started: idx === 0, completed: false };
          });
        }
        quests[questId] = { started: true, completed: false, objectives };
      },
      startObjective: (questId, objId) => {
        const q = quests[questId];
        if (!q) return;
        q.objectives[objId] = { started: true, completed: q.objectives[objId]?.completed ?? false };
      },
      completeObjective: (questId, objId) => {
        const q = quests[questId];
        if (!q) return;
        q.objectives[objId] = { started: true, completed: true };
      },
      completeQuest: (questId) => {
        const q = quests[questId];
        if (q) q.completed = true;
      },
      hasFile: (id) => unlockedFiles.includes(id),
      unlockFile: (id) => {
        if (!unlockedFiles.includes(id)) unlockedFiles.push(id);
      },
      onLine: (speakerId, text, mood) => {
        appendLog(speakerId, text, mood);
      },
      onFlash: () => {},
      onTitleCard: () => {},
      onCloseup: (closeup) => {
        activeCloseup = closeup;
      },
      onChoices: (choices) => {
        activeChoices = choices;
      },
      onReturnToMap: () => {},
      onOpenSave: () => {},
      openPuzzle: async (req) => {
        if (!pendingPuzzleHandler) {
          throw new Error(`触发机关 "${req.title}"，但未提供 puzzleAnswer 或 puzzleFail 策略`);
        }
        return pendingPuzzleHandler(req);
      },
      getPuzzlePreset: (id) => resolvePuzzlePreset(bundle.region, id),
      getBundle: () => bundle,
      getInventory: () => ({ ...inventory }),
      getModuleState: (moduleId) => moduleState[moduleId],
      setModuleState: (moduleId, state) => {
        moduleState[moduleId] = state;
      },
      onSystemLog: (text) => appendLog('system', text),
      openInteraction: async <TResult = unknown>(channel: string, payload: unknown) => {
        return {
          headless: true,
          channel,
          payload,
          stepOptions: pendingInteractionOpts ?? {},
        } as TResult;
      },
    }, { modules: options?.modules });
    return inkHost;
  }

  function getEvalContext(): EvalContext {
    return { flags, inventory };
  }

  function getCurrentLocation(): LocationDef | undefined {
    return bundle.region.locations.find((l) => l.id === currentLocation);
  }

  function getCurrentSceneImage(): string {
    const loc = getCurrentLocation();
    if (!loc) return '';
    const ctx = getEvalContext();
    if (loc.variants) {
      for (const variant of loc.variants) {
        if (evaluateCondition(variant.when, ctx)) {
          return variant.sceneImage;
        }
      }
    }
    return loc.sceneImage;
  }

  function getActiveCloseup(): CloseupPayload | null {
    return activeCloseup;
  }

  function getVisibleHotspots(): HotspotDef[] {
    const loc = getCurrentLocation();
    if (!loc) return [];
    const ctx = getEvalContext();
    return loc.hotspots.filter((spot) => evaluateCondition(spot.when, ctx));
  }

  function getVisibleLocations(): LocationDef[] {
    const ctx = getEvalContext();
    return resolveVisibleLocations(bundle.region, ctx, visited);
  }

  function enterLocation(locId: string) {
    currentLocation = locId;
    visited[locId] = true;
    activeCloseup = null;
    const loc = bundle.region.locations.find((l) => l.id === locId);
    if (loc?.visitedFlag) {
      writeFlag(flags, loc.visitedFlag, true);
    }
  }

  async function drainChoices(choices?: number[]) {
    if (!choices || choices.length === 0) return;
    const host = ensureInkHost();
    for (const idx of choices) {
      if (activeChoices.length === 0) {
        throw new Error(`无待选分支，但脚本指定了选项索引 ${idx}`);
      }
      if (!activeChoices.some((c) => c.index === idx)) {
        throw new Error(`无效分支选项索引 ${idx}（可用: ${activeChoices.map((c) => c.index).join(', ')}）`);
      }
      await host.choose(idx);
    }
  }

  async function start(): Promise<void> {
    inkHost = null;
    currentLocation = bundle.region.startLocation;
    visited = { [bundle.region.startLocation]: true };
    flags = buildFlagTree(bundle.region.flags);
    inventory = {};
    quests = {};
    unlockedFiles = [];
    log = [];
    nextLogId = 1;
    activeChoices = [];
    activeCloseup = null;
    pendingPuzzleHandler = null;
    pendingInteractionOpts = null;
    moduleState = {};
    for (const mod of options?.modules ?? []) {
      if (mod.initModuleState) {
        moduleState[mod.id] = mod.initModuleState(bundle);
      }
    }

    const host = ensureInkHost();
    if (bundle.region.onStart) {
      await host.runKnot(bundle.region.onStart);
    }
  }

  async function clickHotspot(hotspotId: string, opts?: HotspotRunOptions): Promise<void> {
    const visible = getVisibleHotspots();
    const spot = visible.find((s) => s.id === hotspotId);
    if (!spot) {
      const loc = getCurrentLocation();
      const existsInRoom = loc?.hotspots.some((s) => s.id === hotspotId);
      throw new Error(
        existsInRoom
          ? `热点 "${hotspotId}" 当前在房间 "${currentLocation}" 中不可见（when 条件未满足）`
          : `房间 "${currentLocation}" 中不存在热点 "${hotspotId}"`,
      );
    }

    pendingPuzzleHandler = (req) => {
      if (opts?.puzzleFail) return false;
      if (opts?.puzzleAnswer !== undefined) {
        const expected = normalizePuzzleAnswer(req.mode, req.answer);
        const attempt = normalizePuzzleAnswer(req.mode, opts.puzzleAnswer);
        if (attempt !== expected) {
          throw new Error(
            `机关 "${req.title}" 提供的答案 "${opts.puzzleAnswer}" 与期望 "${req.answer}" 不匹配（若测试失败分支请设 puzzleFail: true）`,
          );
        }
        return true;
      }
      throw new Error(`机关 "${req.title}" 需要提供 puzzleAnswer 或 puzzleFail`);
    };

    activeCloseup = spot.closeupImage
      ? {
          src: spot.closeupImage,
          ...(spot.closeupCaption ? { caption: spot.closeupCaption } : {}),
        }
      : null;

    pendingInteractionOpts = opts?.interactionOptions ?? null;
    try {
      const host = ensureInkHost();
      await host.runKnot(spot.action);
      await drainChoices(opts?.choices);
    } finally {
      pendingPuzzleHandler = null;
      pendingInteractionOpts = null;
    }
  }

  async function travelTo(
    targetId: string,
    opts?: { choices?: number[]; interactionOptions?: Record<string, unknown> },
  ): Promise<{ allowed: boolean; path: string[]; message: string }> {
    if (targetId === currentLocation) {
      return { allowed: true, path: [currentLocation], message: '' };
    }
    const route = findRoutePath(bundle.region, currentLocation, targetId, getEvalContext());
    if (!route.allowed) {
      return route;
    }
    const steps = route.path.slice(1);
    let reachedId = currentLocation;
    for (let i = 0; i < steps.length; i++) {
      const nextId = steps[i];
      enterLocation(nextId);
      reachedId = nextId;
      const isIntermediate = i < steps.length - 1;
      if (isIntermediate) {
        const midLoc = bundle.region.locations.find((l) => l.id === nextId);
        if (midLoc?.resolvedWhen && !evaluateCondition(midLoc.resolvedWhen, getEvalContext())) {
          break;
        }
      }
    }
    const reachedLoc = bundle.region.locations.find((l) => l.id === reachedId);
    if (reachedLoc?.onEnter) {
      pendingInteractionOpts = opts?.interactionOptions ?? null;
      try {
        const host = ensureInkHost();
        await host.runKnot(reachedLoc.onEnter);
        await drainChoices(opts?.choices);
      } finally {
        pendingInteractionOpts = null;
      }
    }
    return route;
  }

  async function combine(recipeId: string): Promise<void> {
    const recipe = (bundle.items.combines ?? []).find((r) => r.id === recipeId);
    if (!recipe) {
      throw new Error(`未定义的物品组合配方: "${recipeId}"`);
    }
    const [a, b] = recipe.inputs;
    if ((inventory[a] ?? 0) <= 0 || (inventory[b] ?? 0) <= 0) {
      throw new Error(`组合 "${recipeId}" 缺少前置材料（需要 ${a} 与 ${b}）`);
    }
    const host = ensureInkHost();
    await host.runKnot(recipe.action);
  }

  async function useItem(itemId: string): Promise<void> {
    if ((inventory[itemId] ?? 0) <= 0) {
      throw new Error(`无法使用未持有的道具: "${itemId}"`);
    }
    const def = bundle.items.items[itemId];
    if (!def?.useAction) {
      throw new Error(`道具 "${itemId}" 未定义 useAction`);
    }
    const host = ensureInkHost();
    await host.runKnot(def.useAction);
  }

  function discardItem(itemId: string): void {
    if ((inventory[itemId] ?? 0) <= 0) {
      throw new Error(`无法丢弃未持有的道具: "${itemId}"`);
    }
    const def = bundle.items.items[itemId];
    const exhausted = Boolean(def?.exhaustedWhen && evaluateCondition(def.exhaustedWhen, getEvalContext()));
    if (!def?.discardable && !exhausted) {
      throw new Error(`道具 "${itemId}" 尚不可丢弃（未标记 discardable 且未用尽）`);
    }
    delete inventory[itemId];
  }

  function exportStateData(): SaveStateData {
    const host = ensureInkHost();
    return {
      currentLocation,
      visited: JSON.parse(JSON.stringify(visited)) as Record<string, boolean>,
      flags: JSON.parse(JSON.stringify(flags)) as FlagTree,
      inventory: JSON.parse(JSON.stringify(inventory)) as Record<string, number>,
      quests: JSON.parse(JSON.stringify(quests)) as Record<string, QuestProgress>,
      unlockedFiles: [...unlockedFiles],
      log: JSON.parse(JSON.stringify(log)) as LogEntry[],
      nextLogId,
      inkStateJson: host.exportStateJson(),
      ...(Object.keys(moduleState).length > 0
        ? { moduleState: JSON.parse(JSON.stringify(moduleState)) as Record<string, unknown> }
        : {}),
    };
  }

  function importStateData(data: SaveStateData): void {
    inkHost = null;
    const host = ensureInkHost();
    currentLocation = data.currentLocation;
    visited = JSON.parse(JSON.stringify(data.visited)) as Record<string, boolean>;
    flags = JSON.parse(JSON.stringify(data.flags)) as FlagTree;
    inventory = JSON.parse(JSON.stringify(data.inventory)) as Record<string, number>;
    quests = JSON.parse(JSON.stringify(data.quests)) as Record<string, QuestProgress>;
    unlockedFiles = Array.isArray(data.unlockedFiles) ? [...data.unlockedFiles] : [];
    log = JSON.parse(JSON.stringify(data.log)) as LogEntry[];
    nextLogId = data.nextLogId;
    moduleState = data.moduleState
      ? (JSON.parse(JSON.stringify(data.moduleState)) as Record<string, unknown>)
      : {};
    for (const mod of options?.modules ?? []) {
      if (moduleState[mod.id] === undefined && mod.initModuleState) {
        moduleState[mod.id] = mod.initModuleState(bundle);
      }
    }
    host.importStateJson(data.inkStateJson);
    activeChoices = [];
    activeCloseup = null;
    pendingPuzzleHandler = null;
    pendingInteractionOpts = null;
  }

  return {
    bundle,
    start,
    getEvalContext,
    getCurrentLocation,
    getCurrentSceneImage,
    getActiveCloseup,
    getVisibleHotspots,
    getVisibleLocations,
    getFlag: (path) => readFlag(flags, path),
    getItemCount: (id) => inventory[id] ?? 0,
    getUnlockedFiles: () => [...unlockedFiles],
    getLog: () => [...log],
    clickHotspot,
    travelTo,
    combine,
    useItem,
    discardItem,
    exportStateData,
    importStateData,
  };
}

function checkAssertions(session: HeadlessGameSession, assertions: WalkthroughAssert): void {
  if (assertions.location !== undefined) {
    const actual = session.getCurrentLocation()?.id ?? '';
    if (actual !== assertions.location) {
      throw new Error(`位置断言失败: 期望 "${assertions.location}"，实际 "${actual}"`);
    }
  }
  if (assertions.flags) {
    for (const [path, expected] of Object.entries(assertions.flags)) {
      const actual = session.getFlag(path);
      if (actual !== expected) {
        throw new Error(
          `旗标断言失败 (${path}): 期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`,
        );
      }
    }
  }
  if (assertions.items) {
    for (const [itemId, expected] of Object.entries(assertions.items)) {
      const actual = session.getItemCount(itemId);
      if (actual !== expected) {
        throw new Error(`物品数量断言失败 (${itemId}): 期望 ${expected}，实际 ${actual}`);
      }
    }
  }
  if (assertions.files) {
    const unlocked = new Set(session.getUnlockedFiles());
    for (const fileId of assertions.files) {
      if (!unlocked.has(fileId)) {
        throw new Error(`档案解锁断言失败: "${fileId}" 尚未解锁`);
      }
    }
  }
  if (assertions.roomStatus) {
    const state = session.exportStateData();
    const ctx = session.getEvalContext();
    for (const [locId, expected] of Object.entries(assertions.roomStatus)) {
      const loc = session.bundle.region.locations.find((l) => l.id === locId);
      if (!loc) {
        throw new Error(`房间完成度断言失败: 未知房间 "${locId}"`);
      }
      const actual = getRoomCompletionStatus(loc, ctx, state.visited);
      if (actual !== expected) {
        throw new Error(`房间完成度断言失败 (${locId}): 期望 "${expected}"，实际 "${actual}"`);
      }
    }
  }
  if (assertions.questCompleted !== undefined) {
    const state = session.exportStateData();
    const q = state.quests[assertions.questCompleted];
    if (!q?.completed) {
      throw new Error(`任务完成断言失败: "${assertions.questCompleted}" 尚未 completed`);
    }
  }
  if (assertions.objectiveCompleted !== undefined) {
    const [qId, objId] = assertions.objectiveCompleted;
    const state = session.exportStateData();
    const obj = state.quests[qId]?.objectives[objId];
    if (!obj?.completed) {
      throw new Error(`子目标完成断言失败: "${qId}.${objId}" 尚未 completed`);
    }
  }
  if (assertions.visibleHotspots) {
    const visible = new Set(session.getVisibleHotspots().map((h) => h.id));
    for (const id of assertions.visibleHotspots) {
      if (!visible.has(id)) {
        throw new Error(`可见热点断言失败: "${id}" 当前不可见`);
      }
    }
  }
  if (assertions.hiddenHotspots) {
    const visible = new Set(session.getVisibleHotspots().map((h) => h.id));
    for (const id of assertions.hiddenHotspots) {
      if (visible.has(id)) {
        throw new Error(`隐藏热点断言失败: "${id}" 仍然可见`);
      }
    }
  }
  if (assertions.routeBlocked) {
    const [fromId, toId] = assertions.routeBlocked;
    const res = findRoutePath(session.bundle.region, fromId, toId, session.getEvalContext());
    if (res.allowed) {
      throw new Error(`通路封锁断言失败: "${fromId}" -> "${toId}" 预期被封锁，但实际可通行`);
    }
  }
  if (assertions.routePath) {
    const path = assertions.routePath;
    const fromId = path[0];
    const toId = path[path.length - 1];
    const res = findRoutePath(session.bundle.region, fromId, toId, session.getEvalContext());
    if (!res.allowed || JSON.stringify(res.path) !== JSON.stringify(path)) {
      throw new Error(
        `最短路径断言失败 (${fromId} -> ${toId}): 期望 ${JSON.stringify(path)}，实际 ${JSON.stringify(res.path)}`,
      );
    }
  }
  if (assertions.hpRange) {
    const [minHp, maxHp] = assertions.hpRange;
    const rawHp = session.getFlag('status.hp');
    const actualHp = typeof rawHp === 'number' ? rawHp : Number.NaN;
    if (!Number.isFinite(actualHp) || actualHp < minHp || actualHp > maxHp) {
      throw new Error(`HP 区间断言失败: 期望 [${minHp}, ${maxHp}]，实际 ${JSON.stringify(rawHp)}`);
    }
  }
}

function applyWalkthroughInitialState(
  session: HeadlessGameSession,
  initial: WalkthroughInitialState,
): void {
  const base = session.exportStateData();
  const visited: Record<string, boolean> = { [initial.location]: true };
  for (const locId of initial.visited ?? []) {
    visited[locId] = true;
  }
  const flags = buildFlagTree(session.bundle.region.flags);
  for (const locId of Object.keys(visited)) {
    const loc = session.bundle.region.locations.find((l) => l.id === locId);
    if (loc?.visitedFlag) {
      writeFlag(flags, loc.visitedFlag, true);
    }
  }
  for (const [path, val] of Object.entries(initial.flags ?? {})) {
    writeFlag(flags, path, val);
  }
  session.importStateData({
    currentLocation: initial.location,
    visited,
    flags,
    inventory: { ...initial.items },
    quests: JSON.parse(JSON.stringify(initial.quests ?? base.quests)) as Record<string, QuestProgress>,
    unlockedFiles: [...(initial.files ?? [])],
    log: [],
    nextLogId: 1,
    inkStateJson: base.inkStateJson,
  });
}

async function runStepSequence(
  bundle: GameBundle,
  steps: WalkthroughStep[],
  options?: {
    stopAtCheckpoint?: string;
    modules?: HeadlessModuleHooks[];
    initialState?: WalkthroughInitialState;
  },
): Promise<WalkthroughRunResult> {
  const started = performance.now();
  const session = createGameSession(bundle, { modules: options?.modules });
  await session.start();
  if (options?.initialState) {
    applyWalkthroughInitialState(session, options.initialState);
  }

  let stepsExecuted = 0;

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    try {
      const interactionOptions: Record<string, unknown> = {};
      if (step.combatOutcome !== undefined) interactionOptions.combatOutcome = step.combatOutcome;
      if (step.combatDamage !== undefined) interactionOptions.combatDamage = step.combatDamage;
      if (step.combatAmmoUsed !== undefined) interactionOptions.combatAmmoUsed = step.combatAmmoUsed;
      if (step.combatEnemyHpLeft !== undefined) interactionOptions.combatEnemyHpLeft = step.combatEnemyHpLeft;
      const hasInteractionOpts = Object.keys(interactionOptions).length > 0;

      if (step.hotspot) {
        await session.clickHotspot(step.hotspot, {
          puzzleAnswer: step.puzzleAnswer,
          puzzleFail: step.puzzleFail,
          choices: step.choices,
          ...(hasInteractionOpts ? { interactionOptions } : {}),
        });
      } else if (step.travel) {
        const res = await session.travelTo(step.travel, {
          choices: step.choices,
          ...(hasInteractionOpts ? { interactionOptions } : {}),
        });
        if (step.expectBlocked) {
          if (res.allowed) {
            throw new Error(`预期移动至 "${step.travel}" 被封锁，但实际可通行`);
          }
        } else if (!res.allowed) {
          throw new Error(`移动至 "${step.travel}" 失败: ${res.message}`);
        }
      } else if (step.combine) {
        await session.combine(step.combine);
      } else if (step.useItem) {
        await session.useItem(step.useItem);
      } else if (step.discardItem) {
        session.discardItem(step.discardItem);
      }

      if (step.assert) {
        checkAssertions(session, step.assert);
      }

      stepsExecuted++;

      if (options?.stopAtCheckpoint && step.checkpoint === options.stopAtCheckpoint) {
        return {
          ok: true,
          stepsExecuted,
          durationMs: Math.round(performance.now() - started),
          state: session.exportStateData(),
        };
      }
    } catch (err) {
      return {
        ok: false,
        stepsExecuted,
        durationMs: Math.round(performance.now() - started),
        state: session.exportStateData(),
        failure: {
          stepIndex: i + 1,
          label:
            step.label ??
            step.checkpoint ??
            step.hotspot ??
            step.travel ??
            step.combine ??
            step.useItem ??
            step.discardItem,
          message: err instanceof Error ? err.message : String(err),
        },
      };
    }
  }

  if (options?.stopAtCheckpoint) {
    return {
      ok: false,
      stepsExecuted,
      durationMs: Math.round(performance.now() - started),
      state: session.exportStateData(),
      failure: {
        stepIndex: steps.length,
        message: `未找到指定的检查点 "${options.stopAtCheckpoint}"`,
      },
    };
  }

  return {
    ok: true,
    stepsExecuted,
    durationMs: Math.round(performance.now() - started),
    state: session.exportStateData(),
  };
}

export async function runWalkthroughSteps(
  bundle: GameBundle,
  walkthrough: WalkthroughDef,
  options?: { stopAtCheckpoint?: string; modules?: HeadlessModuleHooks[] },
): Promise<WalkthroughRunResult> {
  return runStepSequence(bundle, walkthrough.steps ?? [], options);
}

export interface WalkthroughSuiteSegmentResult {
  id: string;
  title: string;
  result: WalkthroughRunResult;
}

export interface WalkthroughSuiteResult {
  ok: boolean;
  totalSteps: number;
  durationMs: number;
  segments: WalkthroughSuiteSegmentResult[];
}

export async function runWalkthroughSuite(
  bundle: GameBundle,
  walkthrough: WalkthroughDef,
  options?: { segmentId?: string; modules?: HeadlessModuleHooks[] },
): Promise<WalkthroughSuiteResult> {
  const started = performance.now();
  const segments: WalkthroughSuiteSegmentResult[] = [];
  let totalSteps = 0;

  if (!options?.segmentId && (walkthrough.steps?.length ?? 0) > 0) {
    const res = await runStepSequence(bundle, walkthrough.steps!, { modules: options?.modules });
    segments.push({ id: 'main', title: walkthrough.title, result: res });
    totalSteps += res.stepsExecuted;
  }

  for (const seg of walkthrough.segments ?? []) {
    if (options?.segmentId && seg.id !== options.segmentId) continue;
    const res = await runStepSequence(bundle, seg.steps, {
      modules: options?.modules,
      initialState: seg.initialState,
    });
    segments.push({ id: seg.id, title: seg.title, result: res });
    totalSteps += res.stepsExecuted;
  }

  if (options?.segmentId && segments.length === 0) {
    segments.push({
      id: options.segmentId,
      title: options.segmentId,
      result: {
        ok: false,
        stepsExecuted: 0,
        durationMs: 0,
        state: createGameSession(bundle, { modules: options.modules }).exportStateData(),
        failure: {
          stepIndex: 0,
          message: `未找到指定的分段测试 "${options.segmentId}"`,
        },
      },
    });
  }

  return {
    ok: segments.length > 0 && segments.every((s) => s.result.ok),
    totalSteps,
    durationMs: Math.round(performance.now() - started),
    segments,
  };
}
