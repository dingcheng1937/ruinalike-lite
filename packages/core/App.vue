<script setup lang="ts">
import { ref, onMounted, onUnmounted, watchEffect } from 'vue';
import devTools from 'virtual:dev-tools';
import { getActiveModules } from '@core/modules/registry';
import type { ModuleContext } from '@core/modules/types';
import { useGameStore } from '@core/stores/game';
import { useSettingsStore } from '@core/stores/settings';
import AcquireModal from './components/AcquireModal.vue';
import BacklogModal from './components/BacklogModal.vue';
import FilesModal from './components/FilesModal.vue';
import MapCanvas from './components/MapCanvas.vue';
import NarrativeSidebar from './components/NarrativeSidebar.vue';
import QuestLogModal from './components/QuestLogModal.vue';
import SaveLoadModal from './components/SaveLoadModal.vue';
import SceneOverlay from './components/SceneOverlay.vue';
import ScreenEffects from './components/ScreenEffects.vue';
import SettingsModal from './components/SettingsModal.vue';
import TitleScreen from './components/TitleScreen.vue';
import ToastStack from './components/ToastStack.vue';

const store = useGameStore();
const toasts = ref<InstanceType<typeof ToastStack> | null>(null);
const settings = useSettingsStore();
const activeModules = getActiveModules();
const devToolsEnabled = __RUINALIKE_DEV_TOOLS__;
const moduleCleanups: Array<() => void> = [];

watchEffect(() => {
  const root = document.documentElement;
  root.classList.toggle('high-contrast', settings.highContrast);
  root.classList.toggle('colorblind-safe', settings.colorBlindSafe);
  root.dataset.fontScale = settings.fontScale;
  root.classList.toggle('font-large', settings.fontScale === 'large');
});

const moduleContext: ModuleContext = {
  get gameId() {
    return store.gameId;
  },
  get bundle() {
    return store.bundle;
  },
  openInventoryModal: (itemId) => store.openInventoryModal(itemId),
  openModuleInteraction: (channel, payload) => store.openModuleInteraction(channel, payload),
  getModuleState: (moduleId) => store.getModuleState(moduleId),
  setModuleState: (moduleId, state) => store.setModuleState(moduleId, state),
  getFlagNumber: (path) => store.getFlagNumber(path),
  setFlag: (path, val) => store.setFlagValue(path, val),
  addItem: (id, count = 1) => store.addItemDirect(id, count),
  removeItem: (id, count = 1) => store.removeItemDirect(id, count),
  appendSystemLog: (text) => store.appendLog('system', text),
  triggerHotspot: (spot) => store.triggerHotspot(spot),
  travelTo: (targetId) => store.travelTo(targetId),
  isModalOpen: () =>
    Boolean(
      store.activePuzzle ||
        store.activeInteraction ||
        store.acquireQueue.length > 0 ||
        store.inventoryOpen ||
        store.inspectedItemId ||
        store.filesOpen ||
        store.questLogOpen ||
        store.backlogOpen ||
        store.settingsOpen ||
        store.saveModalMode,
    ),
};

function onKeyDown(e: KeyboardEvent) {
  if (store.screen !== 'playing') return;
  if (store.ending && !store.saveModalMode) return;
  if (e.isComposing || e.repeat || e.defaultPrevented) return;
  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (
    store.activePuzzle ||
    store.activeInteraction ||
    store.acquireQueue.length > 0 ||
    store.inventoryOpen ||
    store.inspectedItemId ||
    store.filesOpen ||
    store.questLogOpen ||
    store.backlogOpen ||
    store.settingsOpen ||
    store.saveModalMode
  ) {
    if (e.key === 'Escape') {
      store.saveModalMode = null;
      store.inspectedItemId = '';
      store.filesOpen = false;
      store.questLogOpen = false;
      store.backlogOpen = false;
      store.settingsOpen = false;
    }
    return;
  }

  if (e.key === 'Escape' && store.activeCloseup && !store.pendingBeat) {
    e.preventDefault();
    store.clearCloseup();
    return;
  }

  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (toasts.value?.handleShortcut(e.code)) {
    e.preventDefault();
    return;
  }
  const key = e.key.toLowerCase();
  if (key === ',') {
    e.preventDefault();
    store.settingsOpen = true;
    return;
  }
  if (key === 'f' && store.hasFilesCatalog) {
    e.preventDefault();
    store.openFilesModal();
    return;
  }
  if (key === 'j') {
    e.preventDefault();
    store.questLogOpen = true;
    return;
  }
  if (key === 'l') {
    e.preventDefault();
    store.backlogOpen = true;
    return;
  }
  if (key === 'h' && store.viewMode === 'scene') {
    e.preventDefault();
    store.showHotspotLabels = !store.showHotspotLabels;
    return;
  }
  if (key === 'm' && !store.busy) {
    e.preventDefault();
    store.viewMode = store.viewMode === 'scene' ? 'map' : 'scene';
    return;
  }

  for (const mod of activeModules) {
    const shortcut = mod.shortcuts?.find((s) => s.key.toLowerCase() === key);
    if (shortcut) {
      e.preventDefault();
      shortcut.handler(moduleContext);
      return;
    }
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  for (const mod of activeModules) {
    const cleanup = mod.setup?.(moduleContext);
    if (typeof cleanup === 'function') {
      moduleCleanups.push(cleanup);
    }
  }
  document.title = store.bundle.manifest.title;
  if (__RUINALIKE_TEST_HOOK__) {
    Object.assign(window, {
      render_game_to_text: () => JSON.stringify({
        screen: store.screen, mode: store.viewMode, room: store.curLocation?.name,
        inventory: store.inventory, flags: store.flags, modal: moduleContext.isModalOpen(),
        coordinates: 'screen pixels from top left, x right, y down',
      }),
      __ruinalikeLite: {
        getState: () => ({
          screen: store.screen,
          viewMode: store.viewMode,
          currentLocation: store.currentLocation,
          flags: store.flags,
          inventory: store.inventory,
          quests: store.quests,
          unlockedFiles: store.unlockedFiles,
          logCount: store.log.length,
          moduleState: store.moduleState,
        }),
        setFlag: (path: string, value: string | number | boolean | null) =>
          store.debugSetFlag(path, value),
        teleport: (locId: string) => store.debugTeleport(locId),
      },
    });
  }
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
  while (moduleCleanups.length > 0) {
    moduleCleanups.pop()?.();
  }
});
</script>

<template>
  <div
    class="app-shell"
    :class="{
      'reduce-effects': settings.effectiveReducedMotion,
      'high-contrast': settings.highContrast,
      'colorblind-safe': settings.colorBlindSafe,
      'font-large': settings.fontScale === 'large',
    }"
    :data-theme="store.bundle.manifest.theme ?? 'horror'"
  >
    <TitleScreen v-if="store.screen === 'title'" />

    <main v-else :inert="!!store.ending" class="dual-column-shell" data-testid="dual-column-shell">
      <div class="stage-column">
        <MapCanvas />
        <SceneOverlay />
      </div>
      <NarrativeSidebar>
        <ToastStack ref="toasts" />
      </NarrativeSidebar>
    </main>

    <section v-if="store.ending && !store.saveModalMode" class="ending-shade" role="dialog"
      aria-modal="true" aria-labelledby="end-heading" data-testid="run-ending">
      <div class="title-card-panel">
        <span class="title-eyebrow">{{ store.bundle.manifest.title }}</span>
        <h1 id="end-heading" class="title-heading">{{ store.ending.title }}</h1>
        <p class="title-subtitle">{{ store.ending.detail }}</p>
        <p>{{ Math.floor(store.ending.time / 60) }} 分 {{ store.ending.time % 60 }} 秒 · 走访 {{ Object.values(store.visited).filter(Boolean).length }} 处</p>
        <div class="title-actions">
          <button class="btn-primary" data-testid="ending-restart" @click="store.startNewGame()">重新出发</button>
          <button v-if="store.hasAnySave" class="btn-secondary" data-testid="ending-load"
            @click="store.saveModalMode = 'load'">读取存档</button>
        </div>
      </div>
    </section>
    <SaveLoadModal />
    <FilesModal />
    <QuestLogModal />
    <BacklogModal />
    <SettingsModal />
    <AcquireModal />
    <component
      :is="mod.modalComponent"
      v-for="mod in activeModules"
      :key="mod.id"
    />
    <component
      :is="mod.hudSlotComponent"
      v-for="mod in activeModules.filter((m) => Boolean(m.hudSlotComponent))"
      :key="`hud-${mod.id}`"
    />
    <ScreenEffects />
    <component
      :is="devTools.DebugDrawer"
      v-if="devToolsEnabled && devTools.DebugDrawer"
      :walkthrough="devTools.walkthrough"
    />
  </div>
</template>
