<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue';
import devTools from 'virtual:dev-tools';
import { getActiveModules } from '@core/modules/registry';
import { useGameStore } from '@core/stores/game';
import MapCanvas from './components/MapCanvas.vue';
import NarrativeSidebar from './components/NarrativeSidebar.vue';
import SaveLoadModal from './components/SaveLoadModal.vue';
import SceneOverlay from './components/SceneOverlay.vue';
import ScreenEffects from './components/ScreenEffects.vue';
import TitleScreen from './components/TitleScreen.vue';

const store = useGameStore();
const activeModules = getActiveModules();
const devToolsEnabled = __RUINALIKE_DEV_TOOLS__;

function onKeyDown(e: KeyboardEvent) {
  if (store.screen !== 'playing') return;
  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (store.activePuzzle || store.inventoryOpen || store.saveModalMode) {
    if (e.key === 'Escape') {
      store.saveModalMode = null;
    }
    return;
  }

  const key = e.key.toLowerCase();
  if (key === 'h' && store.viewMode === 'scene') {
    e.preventDefault();
    store.showHotspotLabels = !store.showHotspotLabels;
  } else if (key === 'm' && !store.busy) {
    e.preventDefault();
    store.viewMode = store.viewMode === 'scene' ? 'map' : 'scene';
  } else if (key === 'i') {
    e.preventDefault();
    store.openInventoryModal();
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  document.title = store.bundle.manifest.title;
  if (__RUINALIKE_TEST_HOOK__) {
    Object.assign(window, {
      __ruinalikeLite: {
        getState: () => ({
          screen: store.screen,
          viewMode: store.viewMode,
          currentLocation: store.currentLocation,
          flags: store.flags,
          inventory: store.inventory,
          quests: store.quests,
          logCount: store.log.length,
        }),
      },
    });
  }
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
});
</script>

<template>
  <div class="app-shell" :data-theme="store.bundle.manifest.theme ?? 'horror'">
    <TitleScreen v-if="store.screen === 'title'" />

    <main v-else class="dual-column-shell" data-testid="dual-column-shell">
      <div class="stage-column">
        <MapCanvas />
        <SceneOverlay />
      </div>
      <NarrativeSidebar />
    </main>

    <SaveLoadModal />
    <component
      :is="mod.modalComponent"
      v-for="mod in activeModules"
      :key="mod.id"
    />
    <ScreenEffects />
    <component
      :is="devTools.DebugDrawer"
      v-if="devToolsEnabled && devTools.DebugDrawer"
      :walkthrough="devTools.walkthrough"
    />
  </div>
</template>
