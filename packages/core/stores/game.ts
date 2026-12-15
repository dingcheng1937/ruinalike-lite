import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import activeGame from 'virtual:active-game';
import { addFlagNumber, buildFlagTree, evaluateCondition, readFlag, writeFlag } from '@core/engine/conditions';
import { createInkHost, type InkHost } from '@core/engine/ink-runtime';
import { resolvePuzzlePreset } from '@core/engine/session';
import { getActiveModules } from '@core/modules/registry';
import {
  collectRouteMessages,
  findRoutePath,
  getLocationFloorId,
  getRegionFloors,
  isLocationVisible,
} from '@core/engine/routes';
import { deleteSave, hydrateSaveData, listSaves, readSave, writeSave } from '@core/engine/save';
import type {
  ChoiceOption,
  CombineRecipe,
  EvalContext,
  FlagPrimitive,
  FlagTree,
  GameBundle,
  HotspotDef,
  LocationDef,
  LogEntry,
  PuzzleRequest,
  QuestProgress,
  SaveSlotSummary,
  SaveSnapshot,
} from '@core/engine/types';

export function resolveAsset(relPath: string | undefined | null): string {
  if (!relPath) return '';
  if (/^(https?:|data:|blob:|\/)/.test(relPath)) return relPath;
  const base = import.meta.env.BASE_URL || '/';
  return `${base.endsWith('/') ? base : `${base}/`}${relPath.replace(/^\.?\//, '')}`;
}

let fxSeq = 0;

export const useGameStore = defineStore('game', () => {
  const bundle: GameBundle = activeGame;
  const gameId = bundle.manifest.id;

  // Persistent state
  const currentLocation = ref<string>(bundle.region.startLocation);
  const visited = ref<Record<string, boolean>>({});
  const visitCounts = ref<Record<string, number>>({});
  const flags = ref<FlagTree>(buildFlagTree(bundle.region.flags));
  const inventory = ref<Record<string, number>>({});
  const quests = ref<Record<string, QuestProgress>>({});
  const unlockedFiles = ref<string[]>([]);
  const unreadFileIds = ref<string[]>([]);
  const log = ref<LogEntry[]>([]);
  const nextLogId = ref(1);

  // Transient UI state
  const screen = ref<'title' | 'playing'>('title');
  const viewMode = ref<'scene' | 'map'>('scene');
  const showHotspotLabels = ref(false);
  const busy = ref(false);
  const activeChoices = ref<ChoiceOption[]>([]);
  const activePuzzle = ref<PuzzleRequest | null>(null);
  const inventoryOpen = ref(false);
  const inventorySelectedId = ref('');
  const inspectedItemId = ref('');
  const filesOpen = ref(false);
  const selectedFileId = ref('');
  const questLogOpen = ref(false);
  const backlogOpen = ref(false);
  const saveModalMode = ref<'save' | 'load' | null>(null);
  const saveSlots = ref<Record<string, SaveSlotSummary | null>>(listSaves(gameId));
  const itemBanner = ref<{ id: string; name: string; icon: string; count: number; key: number } | null>(null);
  const fileBanner = ref<{ id: string; title: string; key: number } | null>(null);
  const screenFlash = ref<{ tone: 'white' | 'red' | 'blue' | 'amber'; key: number } | null>(null);
  const titleCard = ref<{ eyebrow: string; title: string; subtitle: string; key: number } | null>(null);
  const highlightedMapTarget = ref<string | null>(null);
  const autoWalkHint = ref('');

  let inkHost: InkHost | null = null;
  let itemBannerTimer: number | undefined;
  let fileBannerTimer: number | undefined;
  let hintTimer: number | undefined;

  const evalCtx = computed<EvalContext>(() => ({
    flags: flags.value,
    inventory: inventory.value,
  }));

  const curLocation = computed<LocationDef | undefined>(() =>
    bundle.region.locations.find((loc) => loc.id === currentLocation.value),
  );

  const curSceneImage = computed<string>(() => {
    const loc = curLocation.value;
    if (!loc) return '';
    if (loc.variants) {
      for (const variant of loc.variants) {
        if (evaluateCondition(variant.when, evalCtx.value)) {
          return resolveAsset(variant.sceneImage);
        }
      }
    }
    return resolveAsset(loc.sceneImage);
  });

  const curDigest = computed<string>(() => {
    const loc = curLocation.value;
    if (!loc?.digest) return '';
    if (typeof loc.digest === 'string') return loc.digest;
    if (loc.digest.when) {
      for (const rule of loc.digest.when) {
        if (evaluateCondition(rule.condition, evalCtx.value)) {
          return rule.text;
        }
      }
    }
    if ((visitCounts.value[loc.id] ?? 1) > 1 && loc.digest.revisit) {
      return loc.digest.revisit;
    }
    return loc.digest.default;
  });

  const curHotspots = computed<HotspotDef[]>(() => {
    const loc = curLocation.value;
    if (!loc) return [];
    return loc.hotspots.filter((spot) => evaluateCondition(spot.when, evalCtx.value));
  });

  const visibleLocations = computed<LocationDef[]>(() =>
    bundle.region.locations.filter((loc) => isLocationVisible(loc, evalCtx.value, visited.value)),
  );

  const ownedItems = computed(() =>
    Object.entries(inventory.value)
      .filter(([, amount]) => amount > 0)
      .map(([id, amount]) => {
        const def = bundle.items.items[id];
        const exhausted = Boolean(
          def?.exhaustedWhen && evaluateCondition(def.exhaustedWhen, evalCtx.value),
        );
        return {
          id,
          name: def?.name ?? id,
          description: def?.description ?? '',
          icon: resolveAsset(def?.icon),
          category: def?.category ?? '',
          kind: def?.kind ?? 'tool',
          canUse: Boolean(def?.useAction),
          exhausted,
          canDiscard: Boolean(def?.discardable || exhausted),
          amount,
        };
      }),
  );

  const readyCombines = computed<CombineRecipe[]>(() =>
    (bundle.items.combines ?? []).filter(
      (recipe) =>
        (inventory.value[recipe.inputs[0]] ?? 0) > 0 &&
        (inventory.value[recipe.inputs[1]] ?? 0) > 0,
    ),
  );

  const activeQuestSummary = computed(() => {
    for (const [qId, progress] of Object.entries(quests.value)) {
      if (!progress.started) continue;
      const def = bundle.quests.quests[qId];
      if (!def) continue;
      const activeObjEntry = Object.entries(progress.objectives).find(
        ([, obj]) => obj.started && !obj.completed,
      );
      const objDesc = activeObjEntry
        ? def.objectives[activeObjEntry[0]]?.description ?? ''
        : progress.completed
          ? def.succeededDescription ?? def.description
          : def.description;
      return {
        id: qId,
        title: def.title,
        completed: progress.completed,
        objectiveText: objDesc,
      };
    }
    return null;
  });

  const defaultSpeakerId = computed(() => Object.keys(bundle.region.speakers ?? {})[0] ?? 'narrator');

  const latestSpeaker = computed(() => {
    const last = log.value[log.value.length - 1];
    const speakerId = last?.speakerId ?? defaultSpeakerId.value;
    const def = bundle.region.speakers?.[speakerId] ?? bundle.region.speakers?.[defaultSpeakerId.value];
    const mood = last?.mood;
    const portraitPath = (mood && def?.portraits?.[mood]) || def?.portrait;
    return {
      id: speakerId,
      mood: mood ?? 'default',
      name: def?.name ?? last?.speakerName ?? '旁白',
      portrait: resolveAsset(portraitPath),
    };
  });

  const hudBadge = computed(() => {
    const badge = bundle.region.hud?.badge;
    if (!badge) return { text: '', alert: false };
    const alert = Boolean(badge.alertFlag && readFlag(flags.value, badge.alertFlag));
    return {
      text: alert ? badge.alertLabel ?? badge.default : badge.default,
      alert,
    };
  });

  const hudPills = computed(() => {
    const defs = bundle.region.hud?.pills ?? [];
    return defs.map((pill) => {
      const val = readFlag(flags.value, pill.path);
      if (pill.type === 'boolean') {
        const isTrue = Boolean(val);
        return {
          id: pill.id,
          label: isTrue ? pill.trueLabel ?? '1/1' : pill.falseLabel ?? '0/1',
          lit: isTrue && pill.trueTone === 'lit',
        };
      }
      const num = typeof val === 'number' ? val : 0;
      return {
        id: pill.id,
        label: `${pill.prefix ?? ''} ${num}${pill.suffix ?? ''}`.trim(),
        lit: num > 0,
      };
    });
  });

  const hasInventoryModule = computed(() =>
    getActiveModules().some((mod) => mod.id === 'item-combine'),
  );

  const inspectedItem = computed(() =>
    inspectedItemId.value
      ? ownedItems.value.find((item) => item.id === inspectedItemId.value) ?? null
      : null,
  );

  const hasFilesCatalog = computed(
    () => Object.keys(bundle.files?.files ?? {}).length > 0,
  );

  const unlockedFileEntries = computed(() => {
    const catalog = bundle.files?.files ?? {};
    return unlockedFiles.value
      .map((id) => {
        const def = catalog[id];
        if (!def) return null;
        return {
          id,
          ...def,
          unread: unreadFileIds.value.includes(id),
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  });

  const questEntries = computed(() =>
    Object.entries(bundle.quests.quests).map(([id, def]) => {
      const progress = quests.value[id];
      return {
        id,
        title: def.title,
        description:
          progress?.completed && def.succeededDescription
            ? def.succeededDescription
            : def.description,
        started: Boolean(progress?.started),
        completed: Boolean(progress?.completed),
        objectives: Object.entries(def.objectives).map(([objId, objDef]) => {
          const objProg = progress?.objectives[objId];
          const completed = Boolean(objProg?.completed);
          const started = Boolean(objProg?.started);
          return {
            id: objId,
            description:
              completed && objDef.succeededDescription
                ? objDef.succeededDescription
                : objDef.description,
            started,
            completed,
          };
        }),
      };
    }),
  );

  const hasAnySave = computed(() =>
    Object.values(saveSlots.value).some((slot) => slot !== null),
  );

  function appendLog(speakerId: string, text: string, mood?: string) {
    const loc = curLocation.value;
    const speakerDef = bundle.region.speakers?.[speakerId];
    log.value.push({
      id: nextLogId.value++,
      speakerId,
      speakerName: speakerDef?.name ?? (speakerId === 'narrator' ? '旁白' : speakerId),
      ...(mood ? { mood } : {}),
      text,
      locationId: currentLocation.value,
      locationName: loc?.name ?? currentLocation.value,
    });
  }

  function triggerFlash(tone: 'white' | 'red' | 'blue' | 'amber') {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
    const key = ++fxSeq;
    screenFlash.value = { tone, key };
    window.setTimeout(() => {
      if (screenFlash.value?.key === key) screenFlash.value = null;
    }, 420);
  }

  function triggerTitleCard(eyebrow: string, title: string, subtitle: string) {
    const key = ++fxSeq;
    titleCard.value = { eyebrow, title, subtitle, key };
    const ms = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 120 : 2100;
    window.setTimeout(() => {
      if (titleCard.value?.key === key) titleCard.value = null;
    }, ms);
  }

  function showItemGain(id: string, count: number) {
    const def = bundle.items.items[id];
    const key = ++fxSeq;
    itemBanner.value = {
      id,
      name: def?.name ?? id,
      icon: resolveAsset(def?.icon),
      count,
      key,
    };
    if (itemBannerTimer) window.clearTimeout(itemBannerTimer);
    itemBannerTimer = window.setTimeout(() => {
      if (itemBanner.value?.key === key) itemBanner.value = null;
    }, 3400);
  }

  function showFileGain(id: string) {
    const def = bundle.files?.files?.[id];
    const key = ++fxSeq;
    fileBanner.value = {
      id,
      title: def?.title ?? id,
      key,
    };
    if (fileBannerTimer) window.clearTimeout(fileBannerTimer);
    fileBannerTimer = window.setTimeout(() => {
      if (fileBanner.value?.key === key) fileBanner.value = null;
    }, 3400);
  }

  function unlockFile(id: string) {
    if (!unlockedFiles.value.includes(id)) {
      unlockedFiles.value.push(id);
      if (!unreadFileIds.value.includes(id)) {
        unreadFileIds.value.push(id);
      }
      showFileGain(id);
    }
  }

  function markFileRead(id: string) {
    unreadFileIds.value = unreadFileIds.value.filter((f) => f !== id);
  }

  function openFilesModal(fileId = '') {
    if (!hasFilesCatalog.value) return;
    const target = fileId || unlockedFileEntries.value[0]?.id || '';
    selectedFileId.value = target;
    if (target) markFileRead(target);
    filesOpen.value = true;
  }

  function flashWalkHint(text: string) {
    autoWalkHint.value = text;
    if (hintTimer) window.clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => {
      autoWalkHint.value = '';
    }, 3400);
  }

  function ensureInkHost(): InkHost {
    if (inkHost) return inkHost;
    inkHost = createInkHost(bundle.story, {
      hasFlag: (path) => Boolean(readFlag(flags.value, path)),
      getFlagNumber: (path) => {
        const val = readFlag(flags.value, path);
        return typeof val === 'number' ? val : 0;
      },
      setFlag: (path, val: FlagPrimitive) => {
        writeFlag(flags.value, path, val);
      },
      addFlag: (path, delta) => {
        addFlagNumber(flags.value, path, delta);
      },
      hasItem: (id, count) => (inventory.value[id] ?? 0) >= count,
      addItem: (id, count) => {
        inventory.value[id] = (inventory.value[id] ?? 0) + count;
        showItemGain(id, count);
      },
      removeItem: (id, count) => {
        const next = Math.max(0, (inventory.value[id] ?? 0) - count);
        if (next === 0) delete inventory.value[id];
        else inventory.value[id] = next;
      },
      startQuest: (questId) => {
        const def = bundle.quests.quests[questId];
        const objectives: Record<string, { started: boolean; completed: boolean }> = {};
        if (def) {
          const objKeys = Object.keys(def.objectives);
          objKeys.forEach((k, idx) => {
            objectives[k] = { started: idx === 0, completed: false };
          });
        }
        quests.value[questId] = { started: true, completed: false, objectives };
      },
      startObjective: (questId, objId) => {
        const q = quests.value[questId];
        if (!q) return;
        q.objectives[objId] = { started: true, completed: q.objectives[objId]?.completed ?? false };
      },
      completeObjective: (questId, objId) => {
        const q = quests.value[questId];
        if (!q) return;
        q.objectives[objId] = { started: true, completed: true };
      },
      completeQuest: (questId) => {
        const q = quests.value[questId];
        if (q) q.completed = true;
      },
      hasFile: (id) => unlockedFiles.value.includes(id),
      unlockFile: (id) => {
        unlockFile(id);
      },
      onLine: (speakerId, text, mood) => {
        appendLog(speakerId, text, mood);
      },
      onFlash: (tone) => {
        triggerFlash(tone);
      },
      onTitleCard: (eyebrow, title, subtitle) => {
        triggerTitleCard(eyebrow, title, subtitle);
      },
      onChoices: (choices) => {
        activeChoices.value = choices;
      },
      onReturnToMap: (targetId) => {
        viewMode.value = 'map';
        highlightedMapTarget.value = targetId ?? null;
      },
      openPuzzle: (req) =>
        new Promise<boolean>((resolve) => {
          activePuzzle.value = { ...req, resolve };
        }),
      getPuzzlePreset: (id) => resolvePuzzlePreset(bundle.region, id),
    }, { modules: getActiveModules() });
    return inkHost;
  }

  function resolvePuzzle(ok: boolean) {
    const req = activePuzzle.value;
    activePuzzle.value = null;
    req?.resolve(ok);
  }

  function buildSummaryText(): string {
    const pills = hudPills.value.map((p) => p.label).join(' · ');
    return pills || bundle.manifest.title;
  }

  function refreshSaveList() {
    saveSlots.value = listSaves(gameId);
  }

  function currentFloorLabel(): string {
    const floors = getRegionFloors(bundle.region);
    const floorId = getLocationFloorId(bundle.region, curLocation.value);
    const fl = floors.find((f) => f.id === floorId);
    return fl?.shortLabel ?? fl?.label ?? '';
  }

  function saveToSlot(slotId: string) {
    if (!inkHost) return;
    const snap: SaveSnapshot = {
      schemaVersion: 2,
      gameId,
      slotId,
      savedAt: new Date().toISOString(),
      locationName: curLocation.value?.name ?? currentLocation.value,
      floorLabel: currentFloorLabel() || undefined,
      questSummary: activeQuestSummary.value?.objectiveText || undefined,
      summary: buildSummaryText(),
      data: {
        currentLocation: currentLocation.value,
        visited: JSON.parse(JSON.stringify(visited.value)) as Record<string, boolean>,
        flags: JSON.parse(JSON.stringify(flags.value)) as FlagTree,
        inventory: JSON.parse(JSON.stringify(inventory.value)) as Record<string, number>,
        quests: JSON.parse(JSON.stringify(quests.value)) as Record<string, QuestProgress>,
        unlockedFiles: [...unlockedFiles.value],
        log: JSON.parse(JSON.stringify(log.value)) as LogEntry[],
        nextLogId: nextLogId.value,
        inkStateJson: inkHost.exportStateJson(),
      },
    };
    writeSave(gameId, slotId, snap);
    refreshSaveList();
  }

  function loadFromSlot(slotId: string): boolean {
    const snap = readSave(gameId, slotId);
    if (!snap) return false;
    const hydrated = hydrateSaveData(snap.data, bundle);
    inkHost = null;
    const host = ensureInkHost();
    currentLocation.value = hydrated.currentLocation;
    visited.value = hydrated.visited;
    visitCounts.value = { [hydrated.currentLocation]: 1 };
    flags.value = hydrated.flags;
    inventory.value = hydrated.inventory;
    quests.value = hydrated.quests;
    unlockedFiles.value = hydrated.unlockedFiles ?? [];
    unreadFileIds.value = [];
    log.value = hydrated.log;
    nextLogId.value = hydrated.nextLogId;
    host.importStateJson(hydrated.inkStateJson);

    activeChoices.value = [];
    activePuzzle.value = null;
    inventoryOpen.value = false;
    inspectedItemId.value = '';
    filesOpen.value = false;
    questLogOpen.value = false;
    backlogOpen.value = false;
    saveModalMode.value = null;
    highlightedMapTarget.value = null;
    screen.value = 'playing';
    viewMode.value = 'scene';
    return true;
  }

  function removeSaveSlot(slotId: string) {
    deleteSave(gameId, slotId);
    refreshSaveList();
  }

  async function startNewGame() {
    inkHost = null;
    currentLocation.value = bundle.region.startLocation;
    visited.value = { [bundle.region.startLocation]: true };
    visitCounts.value = { [bundle.region.startLocation]: 1 };
    flags.value = buildFlagTree(bundle.region.flags);
    inventory.value = {};
    quests.value = {};
    unlockedFiles.value = [];
    unreadFileIds.value = [];
    log.value = [];
    nextLogId.value = 1;
    activeChoices.value = [];
    activePuzzle.value = null;
    inventoryOpen.value = false;
    inspectedItemId.value = '';
    filesOpen.value = false;
    questLogOpen.value = false;
    backlogOpen.value = false;
    saveModalMode.value = null;
    highlightedMapTarget.value = null;
    itemBanner.value = null;
    fileBanner.value = null;
    screen.value = 'playing';
    viewMode.value = 'scene';

    const host = ensureInkHost();
    if (bundle.region.onStart) {
      busy.value = true;
      try {
        await host.runKnot(bundle.region.onStart);
      } finally {
        busy.value = false;
      }
    }
    saveToSlot('auto');
  }

  function continueLatestSave(): boolean {
    const slots = ['slot-1', 'slot-2', 'slot-3', 'auto'];
    let latest: { slotId: string; ts: number } | null = null;
    for (const id of slots) {
      const s = saveSlots.value[id];
      if (!s) continue;
      const ts = Date.parse(s.savedAt) || 0;
      if (!latest || ts >= latest.ts) latest = { slotId: id, ts };
    }
    return latest ? loadFromSlot(latest.slotId) : false;
  }

  async function triggerHotspot(spot: HotspotDef) {
    if (busy.value) return;
    const host = ensureInkHost();
    busy.value = true;
    try {
      await host.runKnot(spot.action);
      saveToSlot('auto');
    } finally {
      busy.value = false;
    }
  }

  async function triggerCombine(recipe: CombineRecipe) {
    if (busy.value) return;
    const host = ensureInkHost();
    inventoryOpen.value = false;
    busy.value = true;
    try {
      await host.runKnot(recipe.action);
      saveToSlot('auto');
    } finally {
      busy.value = false;
    }
  }

  async function useItem(itemId: string) {
    if (busy.value || (inventory.value[itemId] ?? 0) <= 0) return;
    const def = bundle.items.items[itemId];
    if (!def?.useAction) return;
    const host = ensureInkHost();
    inventoryOpen.value = false;
    busy.value = true;
    try {
      await host.runKnot(def.useAction);
      saveToSlot('auto');
    } finally {
      busy.value = false;
    }
  }

  function discardItem(itemId: string) {
    if (busy.value || (inventory.value[itemId] ?? 0) <= 0) return;
    const def = bundle.items.items[itemId];
    const exhausted = Boolean(def?.exhaustedWhen && evaluateCondition(def.exhaustedWhen, evalCtx.value));
    if (!def?.discardable && !exhausted) return;
    delete inventory.value[itemId];
    appendLog(defaultSpeakerId.value, `已丢弃不再需要的【${def?.name ?? itemId}】。`);
    saveToSlot('auto');
  }

  async function chooseNarrativeOption(index: number) {
    if (busy.value) return;
    const host = ensureInkHost();
    busy.value = true;
    try {
      await host.choose(index);
      saveToSlot('auto');
    } finally {
      busy.value = false;
    }
  }

  function enterLocation(locId: string) {
    currentLocation.value = locId;
    visited.value[locId] = true;
    visitCounts.value[locId] = (visitCounts.value[locId] ?? 0) + 1;
    const loc = bundle.region.locations.find((l) => l.id === locId);
    if (loc?.visitedFlag) {
      writeFlag(flags.value, loc.visitedFlag, true);
    }
  }

  async function travelTo(targetId: string) {
    if (busy.value) return;
    if (targetId === currentLocation.value) {
      viewMode.value = 'scene';
      highlightedMapTarget.value = null;
      return;
    }

    const route = findRoutePath(bundle.region, currentLocation.value, targetId, evalCtx.value);
    if (!route.allowed) {
      appendLog(defaultSpeakerId.value, route.message);
      return;
    }

    const steps = route.path.slice(1);
    if (steps.length === 1) {
      enterLocation(steps[0]);
      if (route.message) appendLog(defaultSpeakerId.value, route.message);
      viewMode.value = 'scene';
      highlightedMapTarget.value = null;
      const reachedLoc = bundle.region.locations.find((l) => l.id === steps[0]);
      if (reachedLoc?.onEnter) {
        const host = ensureInkHost();
        busy.value = true;
        try {
          await host.runKnot(reachedLoc.onEnter);
        } finally {
          busy.value = false;
        }
      }
      saveToSlot('auto');
      return;
    }

    busy.value = true;
    const fast = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const stepDelayMs = fast ? 20 : 120;
    try {
      const traversedPath: string[] = [currentLocation.value];
      let reachedId = currentLocation.value;
      for (let i = 0; i < steps.length; i++) {
        const nextId = steps[i];
        await new Promise((r) => window.setTimeout(r, stepDelayMs));
        enterLocation(nextId);
        traversedPath.push(nextId);
        reachedId = nextId;

        const isIntermediate = i < steps.length - 1;
        if (isIntermediate) {
          const midLoc = bundle.region.locations.find((l) => l.id === nextId);
          if (midLoc?.resolvedWhen && !evaluateCondition(midLoc.resolvedWhen, evalCtx.value)) {
            flashWalkHint(`途经【${midLoc.name}】有未完成事件，已自动停步。`);
            break;
          }
        }
      }
      const routeMsgs = collectRouteMessages(bundle.region, traversedPath);
      const arrivalMsg = routeMsgs[routeMsgs.length - 1];
      if (arrivalMsg) appendLog(defaultSpeakerId.value, arrivalMsg);

      viewMode.value = 'scene';
      highlightedMapTarget.value = null;

      const reachedLoc = bundle.region.locations.find((l) => l.id === reachedId);
      if (reachedLoc?.onEnter) {
        const host = ensureInkHost();
        await host.runKnot(reachedLoc.onEnter);
      }
      saveToSlot('auto');
    } finally {
      busy.value = false;
    }
  }

  function openInventoryModal(itemId = '') {
    if (hasInventoryModule.value) {
      inventorySelectedId.value = itemId;
      inventoryOpen.value = true;
      return;
    }
    const targetId = itemId || ownedItems.value[0]?.id || '';
    if (!targetId) return;
    inspectedItemId.value = inspectedItemId.value === targetId ? '' : targetId;
  }

  function debugTeleport(locId: string) {
    if (!bundle.region.locations.some((l) => l.id === locId)) return;
    ensureInkHost();
    enterLocation(locId);
    activeChoices.value = [];
    activePuzzle.value = null;
    inventoryOpen.value = false;
    inspectedItemId.value = '';
    saveModalMode.value = null;
    highlightedMapTarget.value = null;
    screen.value = 'playing';
    viewMode.value = 'scene';
  }

  async function debugRunKnot(knotName: string) {
    if (busy.value) return;
    const host = ensureInkHost();
    if (!host.hasKnot(knotName)) return;
    screen.value = 'playing';
    busy.value = true;
    try {
      await host.runKnot(knotName);
      saveToSlot('auto');
    } finally {
      busy.value = false;
    }
  }

  function debugSetFlag(path: string, val: FlagPrimitive) {
    writeFlag(flags.value, path, val);
  }

  function debugSetItem(id: string, count: number) {
    const next = Math.max(0, Math.floor(count));
    if (next === 0) delete inventory.value[id];
    else inventory.value[id] = next;
  }

  function debugApplyState(data: import('@core/engine/types').SaveStateData) {
    const hydrated = hydrateSaveData(data, bundle);
    inkHost = null;
    const host = ensureInkHost();
    currentLocation.value = hydrated.currentLocation;
    visited.value = hydrated.visited;
    visitCounts.value = { [hydrated.currentLocation]: 1 };
    flags.value = hydrated.flags;
    inventory.value = hydrated.inventory;
    quests.value = hydrated.quests;
    unlockedFiles.value = hydrated.unlockedFiles ?? [];
    unreadFileIds.value = [];
    log.value = hydrated.log;
    nextLogId.value = hydrated.nextLogId;
    host.importStateJson(hydrated.inkStateJson);

    activeChoices.value = [];
    activePuzzle.value = null;
    inventoryOpen.value = false;
    inspectedItemId.value = '';
    filesOpen.value = false;
    questLogOpen.value = false;
    backlogOpen.value = false;
    saveModalMode.value = null;
    highlightedMapTarget.value = null;
    screen.value = 'playing';
    viewMode.value = 'scene';
  }

  return {
    bundle,
    gameId,
    currentLocation,
    visited,
    flags,
    inventory,
    quests,
    unlockedFiles,
    unreadFileIds,
    log,
    screen,
    viewMode,
    showHotspotLabels,
    busy,
    activeChoices,
    activePuzzle,
    inventoryOpen,
    inventorySelectedId,
    inspectedItemId,
    inspectedItem,
    hasInventoryModule,
    filesOpen,
    selectedFileId,
    questLogOpen,
    backlogOpen,
    saveModalMode,
    saveSlots,
    itemBanner,
    fileBanner,
    screenFlash,
    titleCard,
    highlightedMapTarget,
    autoWalkHint,
    evalCtx,
    curLocation,
    curSceneImage,
    curDigest,
    curHotspots,
    visibleLocations,
    ownedItems,
    readyCombines,
    hasFilesCatalog,
    unlockedFileEntries,
    questEntries,
    activeQuestSummary,
    latestSpeaker,
    hudBadge,
    hudPills,
    hasAnySave,
    startNewGame,
    continueLatestSave,
    triggerHotspot,
    triggerCombine,
    useItem,
    discardItem,
    chooseNarrativeOption,
    travelTo,
    resolvePuzzle,
    unlockFile,
    markFileRead,
    openFilesModal,
    saveToSlot,
    loadFromSlot,
    removeSaveSlot,
    refreshSaveList,
    openInventoryModal,
    debugTeleport,
    debugRunKnot,
    debugSetFlag,
    debugSetItem,
    debugApplyState,
  };
});
