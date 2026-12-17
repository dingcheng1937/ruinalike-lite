import { computed, ref, watch } from 'vue';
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
import { useSettingsStore } from './settings';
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

export interface AcquireModalEntry {
  key: number;
  kind: 'item' | 'file';
  id: string;
  title: string;
  subtitle?: string;
  description: string;
  image: string;
  count?: number;
  badge: string;
}

export interface ToastEntry {
  key: number;
  kind: 'item' | 'file' | 'info';
  id?: string;
  title: string;
  detail?: string;
  icon?: string;
  count?: number;
  durationMs: number;
}

export const useGameStore = defineStore('game', () => {
  const bundle: GameBundle = activeGame;
  const gameId = bundle.manifest.id;
  const settings = useSettingsStore();

  // Persistent state
  const currentLocation = ref<string>(bundle.region.startLocation);
  const visited = ref<Record<string, boolean>>({});
  const visitCounts = ref<Record<string, number>>({});
  const flags = ref<FlagTree>(buildFlagTree(bundle.region.flags));
  const inventory = ref<Record<string, number>>({});
  const quests = ref<Record<string, QuestProgress>>({});
  const unlockedFiles = ref<string[]>([]);
  const unreadFileIds = ref<string[]>([]);
  const unreadItemIds = ref<string[]>([]);
  const log = ref<LogEntry[]>([]);
  const nextLogId = ref(1);
  const moduleState = ref<Record<string, unknown>>({});

  // Transient UI state
  const screen = ref<'title' | 'playing'>('title');
  const viewMode = ref<'scene' | 'map'>('scene');
  const showHotspotLabels = ref(false);
  const busy = ref(false);
  const activeChoices = ref<ChoiceOption[]>([]);
  const activePuzzle = ref<PuzzleRequest | null>(null);
  const activeInteraction = ref<{
    channel: string;
    payload: unknown;
    resolve: (result: unknown) => void;
  } | null>(null);
  const activeCloseup = ref<{ src: string; caption?: string; key: number } | null>(null);
  const inventoryOpen = ref(false);
  const inventorySelectedId = ref('');
  const inspectedItemId = ref('');
  const filesOpen = ref(false);
  const selectedFileId = ref('');
  const questLogOpen = ref(false);
  const backlogOpen = ref(false);
  const settingsOpen = ref(false);
  const saveModalMode = ref<'save' | 'load' | null>(null);
  const saveSlots = ref<Record<string, SaveSlotSummary | null>>(listSaves(gameId));
  const acquireQueue = ref<AcquireModalEntry[]>([]);
  const toastQueue = ref<ToastEntry[]>([]);
  const screenFlash = ref<{ tone: 'white' | 'red' | 'blue' | 'amber'; key: number } | null>(null);
  const screenShake = ref<{ intensity: 'light' | 'heavy'; key: number } | null>(null);
  const pendingBeat = ref<{ label: string; resolve: () => void } | null>(null);
  const ending = ref<{ title: string; detail: string; time: number } | null>(null);
  const titleCard = ref<{ eyebrow: string; title: string; subtitle: string; key: number } | null>(null);
  const highlightedMapTarget = ref<string | null>(null);
  const autoWalkHint = ref('');

  let inkHost: InkHost | null = null;
  let hintTimer: number | undefined;
  let shakeTimer: number | undefined;
  let sessionEpoch = 0;
  const runBasePlayTimeSec = ref(0);
  let runClockStartedAt = performance.now();

  function currentPlayTimeSec(): number {
    const delta = Math.max(0, performance.now() - runClockStartedAt) / 1000;
    return Math.max(0, Math.floor(runBasePlayTimeSec.value + delta));
  }

  function buildStatusSummary(): string | undefined {
    const hp = readFlag(flags.value, 'status.hp');
    if (typeof hp !== 'number' || !Number.isFinite(hp)) return undefined;
    return `体力 ${Math.round(hp)}/${bundle.combat?.runDefaults.maxHp ?? 100}`;
  }


  watch(viewMode, (next) => {
    if (next === 'map') {
      activeCloseup.value = null;
    }
  });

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
    let last: LogEntry | undefined;
    for (let i = log.value.length - 1; i >= 0; i--) {
      if (log.value[i].speakerId !== 'system') {
        last = log.value[i];
        break;
      }
    }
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
    const speakerName =
      speakerDef?.name ??
      (speakerId === 'system' ? '系统记录' : speakerId === 'narrator' ? '旁白' : speakerId);
    log.value.push({
      id: nextLogId.value++,
      speakerId,
      speakerName,
      ...(mood ? { mood } : {}),
      text,
      locationId: currentLocation.value,
      locationName: loc?.name ?? currentLocation.value,
    });
  }

  function triggerFlash(tone: 'white' | 'red' | 'blue' | 'amber') {
    if (settings.effectiveReducedMotion) return;
    const key = ++fxSeq;
    screenFlash.value = { tone, key };
    window.setTimeout(() => {
      if (screenFlash.value?.key === key) screenFlash.value = null;
    }, 420);
  }

  function triggerShake(intensity: 'light' | 'heavy') {
    if (settings.effectiveReducedMotion) return;
    const key = ++fxSeq;
    screenShake.value = { intensity, key };
    if (shakeTimer !== undefined) window.clearTimeout(shakeTimer);
    shakeTimer = window.setTimeout(() => {
      if (screenShake.value?.key === key) screenShake.value = null;
    }, intensity === 'heavy' ? 520 : 360);
  }

  function advanceBeat() {
    const current = pendingBeat.value;
    if (!current) return;
    pendingBeat.value = null;
    current.resolve();
  }

  function resetPendingSessionEffects() {
    ending.value = null;
    titleCard.value = null;
    sessionEpoch += 1;
    pendingBeat.value = null;
    screenShake.value = null;
    if (activeInteraction.value) {
      const pending = activeInteraction.value;
      activeInteraction.value = null;
      pending.resolve(undefined);
    }
    busy.value = false;
  }

  function getModuleState(moduleId: string): unknown {
    return moduleState.value[moduleId];
  }

  function setModuleState(moduleId: string, state: unknown): void {
    moduleState.value = { ...moduleState.value, [moduleId]: state };
  }

  function getFlagNumber(path: string): number {
    const val = readFlag(flags.value, path);
    return typeof val === 'number' ? val : 0;
  }

  function setFlagValue(path: string, val: FlagPrimitive): void {
    writeFlag(flags.value, path, val);
  }

  function buildStoreModuleContext() {
    return {
      hasFlag: (path: string) => Boolean(readFlag(flags.value, path)),
      getFlagNumber,
      setFlag: setFlagValue,
      addFlag: (path: string, delta: number) => addFlagNumber(flags.value, path, delta),
      hasItem: (id: string, count = 1) => (inventory.value[id] ?? 0) >= count,
      addItem: (id: string, count = 1) => addItemDirect(id, count),
      removeItem: (id: string, count = 1) => removeItemDirect(id, count),
      openPuzzle: (req: Omit<PuzzleRequest, 'resolve'>) =>
        new Promise<boolean>((resolve) => {
          activePuzzle.value = { ...req, resolve };
        }),
      getPuzzlePreset: (id: string) => resolvePuzzlePreset(bundle.region, id),
      flash: (tone: 'white' | 'red' | 'blue' | 'amber') => triggerFlash(tone),
      shake: (intensity: 'light' | 'heavy') => triggerShake(intensity),
      jumpToKnot: () => {},
      getBundle: () => bundle,
      getInventory: () => ({ ...inventory.value }),
      openInteraction: openModuleInteraction,
      getModuleState,
      setModuleState,
      appendSystemLog: (text: string) => appendLog('system', text),
    };
  }

  function addItemDirect(id: string, count = 1): void {
    if (count <= 0) return;
    inventory.value[id] = (inventory.value[id] ?? 0) + count;
    showItemGain(id, count);
    const modCtx = buildStoreModuleContext();
    for (const mod of getActiveModules()) {
      mod.onItemAdded?.(id, count, modCtx);
    }
  }

  function removeItemDirect(id: string, count = 1): void {
    if (count <= 0) return;
    const next = Math.max(0, (inventory.value[id] ?? 0) - count);
    if (next === 0) {
      delete inventory.value[id];
      markItemRead(id);
    } else {
      inventory.value[id] = next;
    }
    const modCtx = buildStoreModuleContext();
    for (const mod of getActiveModules()) {
      mod.onItemRemoved?.(id, count, modCtx);
    }
  }

  function openModuleInteraction<TResult = unknown>(
    channel: string,
    payload: unknown,
  ): Promise<TResult> {
    const reqEpoch = sessionEpoch;
    return new Promise<TResult>((resolve) => {
      if (reqEpoch !== sessionEpoch) {
        resolve(undefined as TResult);
        return;
      }
      activeInteraction.value = {
        channel,
        payload,
        resolve: (val) => resolve(val as TResult),
      };
    });
  }

  function resolveModuleInteraction(result: unknown): void {
    const cur = activeInteraction.value;
    if (!cur) return;
    activeInteraction.value = null;
    cur.resolve(result);
  }

  function triggerTitleCard(eyebrow: string, title: string, subtitle: string) {
    const key = ++fxSeq;
    titleCard.value = { eyebrow, title, subtitle, key };
    const ms = settings.effectiveReducedMotion ? 120 : 2100;
    window.setTimeout(() => {
      if (titleCard.value?.key === key) titleCard.value = null;
    }, ms);
  }

  function clearCloseup() {
    activeCloseup.value = null;
  }

  function pushToast(toast: Omit<ToastEntry, 'key' | 'durationMs'> & { durationMs?: number }) {
    const entry: ToastEntry = {
      ...toast,
      key: ++fxSeq,
      durationMs: toast.durationMs ?? settings.toastDurationMs,
    };
    toastQueue.value = [...toastQueue.value.slice(-3), entry];
  }

  function dismissToast(key: number) {
    toastQueue.value = toastQueue.value.filter((t) => t.key !== key);
  }

  function markItemRead(id: string) {
    if (!id) return;
    unreadItemIds.value = unreadItemIds.value.filter((x) => x !== id);
  }

  function dismissAcquireModal(openTarget = false) {
    const current = acquireQueue.value[0];
    if (!current) return;
    acquireQueue.value = acquireQueue.value.slice(1);
    if (!openTarget) return;
    if (current.kind === 'item') {
      openInventoryModal(current.id);
    } else {
      openFilesModal(current.id);
    }
  }

  function showItemGain(id: string, count: number) {
    const def = bundle.items.items[id];
    const name = def?.name ?? id;
    const icon = resolveAsset(def?.icon);
    if (!unreadItemIds.value.includes(id)) {
      unreadItemIds.value.push(id);
    }
    appendLog('system', `【获得道具】${name} ×${count}`);

    if ((def?.acquireMode ?? 'toast') === 'modal') {
      const badgeMap: Record<string, string> = {
        key: '关键钥匙',
        quest: '剧情证物',
        tool: '关键工具',
        consumable: '补给物品',
        component: '调配材料',
      };
      acquireQueue.value.push({
        key: ++fxSeq,
        kind: 'item',
        id,
        title: name,
        description: def?.description ?? '',
        image: icon,
        count,
        badge: badgeMap[def?.kind ?? 'tool'] ?? '获得物品',
      });
      return;
    }

    pushToast({
      kind: 'item',
      id,
      title: name,
      detail: '点击打开证物箱查看',
      icon,
      count,
    });
  }

  function showFileGain(id: string) {
    const def = bundle.files?.files?.[id];
    const title = def?.title ?? id;
    appendLog('system', `【收录档案】《${title}》`);

    if ((def?.acquireMode ?? 'toast') === 'modal') {
      const catMap: Record<string, string> = {
        clue: '关键线索',
        memo: '内部备忘',
        manual: '指南手册',
        map_note: '巡检记录',
      };
      acquireQueue.value.push({
        key: ++fxSeq,
        kind: 'file',
        id,
        title,
        subtitle: def?.subtitle,
        description: def?.pages?.[0]?.body ?? '',
        image: resolveAsset(def?.pages?.[0]?.diagram),
        badge: catMap[def?.category ?? 'clue'] ?? '收录档案',
      });
      return;
    }

    pushToast({
      kind: 'file',
      id,
      title,
      detail: '点击查阅档案内容',
    });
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
    const hostEpoch = sessionEpoch;
    inkHost = createInkHost(bundle.story, {
      hasFlag: (path) => Boolean(readFlag(flags.value, path)),
      getFlagNumber: (path) => {
        const val = readFlag(flags.value, path);
        return typeof val === 'number' ? val : 0;
      },
      setFlag: (path, val: FlagPrimitive) => {
        if (hostEpoch !== sessionEpoch) return;
        writeFlag(flags.value, path, val);
      },
      addFlag: (path, delta) => {
        if (hostEpoch !== sessionEpoch) return;
        addFlagNumber(flags.value, path, delta);
        if (path === 'status.knife_uses' && delta !== 0 && screen.value === 'playing') {
          const val = readFlag(flags.value, path);
          const remaining = typeof val === 'number' ? val : 0;
          const msg =
            remaining <= 0
              ? '战斗小刀防身耐久已耗尽（0/3）'
              : `战斗小刀防身耐久：剩余 ${remaining} 次`;
          appendLog('system', `【状态变化】${msg}`);
          pushToast({
            kind: 'info',
            id: 'combat_knife',
            title: msg,
            detail: remaining <= 0 ? '已无法继续用于防身格挡' : '点击查看证物箱',
            icon: resolveAsset(bundle.items.items.combat_knife?.icon),
          });
        }
      },
      hasItem: (id, count) => (inventory.value[id] ?? 0) >= count,
      addItem: (id, count) => {
        inventory.value[id] = (inventory.value[id] ?? 0) + count;
        showItemGain(id, count);
      },
      removeItem: (id, count) => {
        const next = Math.max(0, (inventory.value[id] ?? 0) - count);
        if (next === 0) {
          delete inventory.value[id];
          markItemRead(id);
        } else {
          inventory.value[id] = next;
        }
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
        if (hostEpoch !== sessionEpoch) return;
        appendLog(speakerId, text, mood);
      },
      onFlash: (tone) => {
        if (hostEpoch !== sessionEpoch) return;
        triggerFlash(tone);
      },
      onShake: (intensity) => {
        if (hostEpoch !== sessionEpoch) return;
        triggerShake(intensity);
      },
      onBeat: (label) =>
        new Promise<void>((resolve) => {
          if (hostEpoch !== sessionEpoch) return;
          pendingBeat.value = { label: label?.trim() || '继续', resolve };
        }),
      onEnding: (title, detail) => {
        if (hostEpoch !== sessionEpoch) return;
        ending.value = { title, detail, time: currentPlayTimeSec() };
        toastQueue.value = [];
      },
      onTitleCard: (eyebrow, title, subtitle) => {
        if (hostEpoch !== sessionEpoch) return;
        triggerTitleCard(eyebrow, title, subtitle);
      },
      onCloseup: (closeup) => {
        if (hostEpoch !== sessionEpoch) return;
        if (!closeup) {
          clearCloseup();
          return;
        }
        const resolved = resolveAsset(closeup.src);
        if (!resolved) {
          clearCloseup();
          return;
        }
        activeCloseup.value = {
          src: resolved,
          ...(closeup.caption ? { caption: closeup.caption } : {}),
          key: ++fxSeq,
        };
      },
      onChoices: (choices) => {
        activeChoices.value = choices;
      },
      onReturnToMap: (targetId) => {
        clearCloseup();
        viewMode.value = 'map';
        highlightedMapTarget.value = targetId ?? null;
      },
      onOpenSave: () => {
        saveModalMode.value = 'save';
      },
      openPuzzle: (req) =>
        new Promise<boolean>((resolve) => {
          activePuzzle.value = { ...req, resolve };
        }),
      getPuzzlePreset: (id) => resolvePuzzlePreset(bundle.region, id),
      getBundle: () => bundle,
      getInventory: () => ({ ...inventory.value }),
      getModuleState,
      setModuleState,
      onSystemLog: (text) => appendLog('system', text),
      openInteraction: openModuleInteraction,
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
    if (!inkHost || ending.value) return;
    const snap: SaveSnapshot = {
      schemaVersion: 2,
      gameId,
      slotId,
      savedAt: new Date().toISOString(),
      locationName: curLocation.value?.name ?? currentLocation.value,
      floorLabel: currentFloorLabel() || undefined,
      questSummary: activeQuestSummary.value?.objectiveText || undefined,
      summary: buildSummaryText(),
      progressSummary: buildSummaryText(),
      statusSummary: buildStatusSummary(),
      playTimeSec: currentPlayTimeSec(),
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
        ...(Object.keys(moduleState.value).length > 0
          ? {
              moduleState: JSON.parse(JSON.stringify(moduleState.value)) as Record<string, unknown>,
            }
          : {}),
      },
    };
    writeSave(gameId, slotId, snap);
    refreshSaveList();
  }

  function loadFromSlot(slotId: string): boolean {
    const snap = readSave(gameId, slotId);
    if (!snap) return false;
    const hydrated = hydrateSaveData(snap.data, bundle);
    runBasePlayTimeSec.value = snap.playTimeSec ?? 0;
    runClockStartedAt = performance.now();
    resetPendingSessionEffects();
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
    unreadItemIds.value = [];
    log.value = hydrated.log;
    nextLogId.value = hydrated.nextLogId;
    const loadedModState = hydrated.moduleState
      ? (JSON.parse(JSON.stringify(hydrated.moduleState)) as Record<string, unknown>)
      : {};
    for (const mod of getActiveModules()) {
      if (loadedModState[mod.id] === undefined && mod.initModuleState) {
        loadedModState[mod.id] = mod.initModuleState(bundle);
      }
    }
    moduleState.value = loadedModState;
    host.importStateJson(hydrated.inkStateJson);

    activeChoices.value = [];
    activePuzzle.value = null;
    activeInteraction.value = null;
    activeCloseup.value = null;
    acquireQueue.value = [];
    toastQueue.value = [];
    inventoryOpen.value = false;
    inspectedItemId.value = '';
    filesOpen.value = false;
    questLogOpen.value = false;
    backlogOpen.value = false;
    settingsOpen.value = false;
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
    resetPendingSessionEffects();
    inkHost = null;
    runBasePlayTimeSec.value = 0;
    runClockStartedAt = performance.now();
    currentLocation.value = bundle.region.startLocation;
    visited.value = { [bundle.region.startLocation]: true };
    visitCounts.value = { [bundle.region.startLocation]: 1 };
    flags.value = buildFlagTree(bundle.region.flags);
    inventory.value = {};
    quests.value = {};
    unlockedFiles.value = [];
    unreadFileIds.value = [];
    unreadItemIds.value = [];
    log.value = [];
    nextLogId.value = 1;
    const initialModState: Record<string, unknown> = {};
    for (const mod of getActiveModules()) {
      if (mod.initModuleState) {
        initialModState[mod.id] = mod.initModuleState(bundle);
      }
    }
    moduleState.value = initialModState;
    activeChoices.value = [];
    activePuzzle.value = null;
    activeInteraction.value = null;
    activeCloseup.value = null;
    inventoryOpen.value = false;
    inspectedItemId.value = '';
    filesOpen.value = false;
    questLogOpen.value = false;
    backlogOpen.value = false;
    settingsOpen.value = false;
    saveModalMode.value = null;
    highlightedMapTarget.value = null;
    acquireQueue.value = [];
    toastQueue.value = [];
    screen.value = 'playing';
    viewMode.value = 'scene';

    const host = ensureInkHost();
    const runEpoch = sessionEpoch;
    if (bundle.region.onStart) {
      busy.value = true;
      try {
        await host.runKnot(bundle.region.onStart);
      } finally {
        if (runEpoch === sessionEpoch) busy.value = false;
      }
    }
    if (runEpoch === sessionEpoch) saveToSlot('auto');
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
    clearCloseup();
    if (spot.closeupImage) {
      const resolved = resolveAsset(spot.closeupImage);
      if (resolved) {
        activeCloseup.value = {
          src: resolved,
          ...(spot.closeupCaption ? { caption: spot.closeupCaption } : {}),
          key: ++fxSeq,
        };
      }
    }
    const runEpoch = sessionEpoch;
    busy.value = true;
    try {
      await host.runKnot(spot.action);
      if (runEpoch === sessionEpoch) saveToSlot('auto');
    } finally {
      if (runEpoch === sessionEpoch) busy.value = false;
    }
  }

  async function triggerCombine(recipe: CombineRecipe) {
    if (busy.value) return;
    const host = ensureInkHost();
    inventoryOpen.value = false;
    const runEpoch = sessionEpoch;
    busy.value = true;
    try {
      await host.runKnot(recipe.action);
      if (runEpoch === sessionEpoch) saveToSlot('auto');
    } finally {
      if (runEpoch === sessionEpoch) busy.value = false;
    }
  }

  async function useItem(itemId: string) {
    if (busy.value || (inventory.value[itemId] ?? 0) <= 0) return;
    const def = bundle.items.items[itemId];
    if (!def?.useAction) return;
    const host = ensureInkHost();
    inventoryOpen.value = false;
    const runEpoch = sessionEpoch;
    busy.value = true;
    try {
      await host.runKnot(def.useAction);
      if (runEpoch === sessionEpoch) saveToSlot('auto');
    } finally {
      if (runEpoch === sessionEpoch) busy.value = false;
    }
  }

  function discardItem(itemId: string) {
    if (busy.value || (inventory.value[itemId] ?? 0) <= 0) return;
    const def = bundle.items.items[itemId];
    const exhausted = Boolean(def?.exhaustedWhen && evaluateCondition(def.exhaustedWhen, evalCtx.value));
    if (!def?.discardable && !exhausted) return;
    delete inventory.value[itemId];
    markItemRead(itemId);
    appendLog('system', `【丢弃道具】已丢弃不再需要的【${def?.name ?? itemId}】。`);
    saveToSlot('auto');
  }

  async function chooseNarrativeOption(index: number) {
    if (busy.value) return;
    const host = ensureInkHost();
    const runEpoch = sessionEpoch;
    busy.value = true;
    try {
      await host.choose(index);
      if (runEpoch === sessionEpoch) saveToSlot('auto');
    } finally {
      if (runEpoch === sessionEpoch) busy.value = false;
    }
  }

  function enterLocation(locId: string) {
    currentLocation.value = locId;
    visited.value[locId] = true;
    visitCounts.value[locId] = (visitCounts.value[locId] ?? 0) + 1;
    clearCloseup();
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
        const runEpoch = sessionEpoch;
        busy.value = true;
        try {
          await host.runKnot(reachedLoc.onEnter);
        } finally {
          if (runEpoch === sessionEpoch) busy.value = false;
        }
        if (runEpoch !== sessionEpoch) return;
      }
      saveToSlot('auto');
      return;
    }

    const runEpoch = sessionEpoch;
    busy.value = true;
    const fast = settings.effectiveReducedMotion;
    const stepDelayMs = fast ? 20 : 120;
    try {
      const traversedPath: string[] = [currentLocation.value];
      let reachedId = currentLocation.value;
      for (let i = 0; i < steps.length; i++) {
        const nextId = steps[i];
        await new Promise((r) => window.setTimeout(r, stepDelayMs));
        if (runEpoch !== sessionEpoch) return;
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
      if (runEpoch === sessionEpoch) saveToSlot('auto');
    } finally {
      if (runEpoch === sessionEpoch) busy.value = false;
    }
  }

  function openInventoryModal(itemId = '') {
    if (itemId) {
      markItemRead(itemId);
    }
    if (hasInventoryModule.value) {
      inventorySelectedId.value = itemId;
      inventoryOpen.value = true;
      return;
    }
    const targetId = itemId || ownedItems.value[0]?.id || '';
    if (!targetId) return;
    markItemRead(targetId);
    inspectedItemId.value = inspectedItemId.value === targetId ? '' : targetId;
  }

  function debugTeleport(locId: string) {
    if (!bundle.region.locations.some((l) => l.id === locId)) return;
    ensureInkHost();
    enterLocation(locId);
    activeChoices.value = [];
    activePuzzle.value = null;
    activeCloseup.value = null;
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
    resetPendingSessionEffects();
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
    unreadItemIds.value = [];
    log.value = hydrated.log;
    nextLogId.value = hydrated.nextLogId;
    const loadedModState = hydrated.moduleState
      ? (JSON.parse(JSON.stringify(hydrated.moduleState)) as Record<string, unknown>)
      : {};
    for (const mod of getActiveModules()) {
      if (loadedModState[mod.id] === undefined && mod.initModuleState) {
        loadedModState[mod.id] = mod.initModuleState(bundle);
      }
    }
    moduleState.value = loadedModState;
    host.importStateJson(hydrated.inkStateJson);

    activeChoices.value = [];
    activePuzzle.value = null;
    activeInteraction.value = null;
    activeCloseup.value = null;
    acquireQueue.value = [];
    toastQueue.value = [];
    inventoryOpen.value = false;
    inspectedItemId.value = '';
    filesOpen.value = false;
    questLogOpen.value = false;
    backlogOpen.value = false;
    settingsOpen.value = false;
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
    unreadItemIds,
    log,
    moduleState,
    screen,
    viewMode,
    showHotspotLabels,
    busy,
    activeChoices,
    activePuzzle,
    activeInteraction,
    activeCloseup,
    inventoryOpen,
    inventorySelectedId,
    inspectedItemId,
    inspectedItem,
    hasInventoryModule,
    filesOpen,
    selectedFileId,
    questLogOpen,
    backlogOpen,
    settingsOpen,
    saveModalMode,
    saveSlots,
    acquireQueue,
    toastQueue,
    screenFlash,
    screenShake,
    pendingBeat,
    ending,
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
    getModuleState,
    setModuleState,
    getFlagNumber,
    setFlagValue,
    addItemDirect,
    removeItemDirect,
    openModuleInteraction,
    resolveModuleInteraction,
    triggerFlash,
    triggerShake,
    appendLog,
    clearCloseup,
    advanceBeat,
    pushToast,
    dismissToast,
    markItemRead,
    dismissAcquireModal,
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
