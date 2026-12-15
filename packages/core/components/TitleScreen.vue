<script setup lang="ts">
import { computed } from 'vue';
import { resolveAsset, useGameStore } from '@core/stores/game';

const store = useGameStore();
const bgImage = computed(() => {
  const startLoc = store.bundle.region.locations.find(
    (l) => l.id === store.bundle.region.startLocation,
  );
  return resolveAsset(startLoc?.sceneImage);
});

function openLoad() {
  store.refreshSaveList();
  store.saveModalMode = 'load';
}
</script>

<template>
  <main class="title-screen" data-testid="title-screen">
    <img v-if="bgImage" :src="bgImage" alt="" class="title-bg-img" aria-hidden="true" />
    <div class="title-scrim" aria-hidden="true" />
    <section class="title-card-panel">
      <span class="title-eyebrow">RUINALIKE LITE · VISUAL EXPLORATION</span>
      <h1 class="title-heading">{{ store.bundle.manifest.title }}</h1>
      <p v-if="store.bundle.manifest.subtitle" class="title-subtitle">{{ store.bundle.manifest.subtitle }}</p>
      <div class="title-actions">
        <button
          type="button"
          class="btn-primary title-btn"
          data-testid="btn-start-game"
          @click="store.startNewGame()"
        >
          开始探索
        </button>
        <button
          v-if="store.hasAnySave"
          type="button"
          class="btn-secondary title-btn"
          data-testid="btn-continue-game"
          @click="store.continueLatestSave()"
        >
          继续探索
        </button>
        <button
          type="button"
          class="btn-secondary title-btn"
          data-testid="btn-open-load"
          @click="openLoad"
        >
          读取存档
        </button>
        <button
          type="button"
          class="btn-secondary title-btn"
          data-testid="btn-open-settings-title"
          @click="store.settingsOpen = true"
        >
          偏好设置
        </button>
      </div>
    </section>
  </main>
</template>
