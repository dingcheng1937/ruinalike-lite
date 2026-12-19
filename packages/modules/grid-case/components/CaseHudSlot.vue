<script setup lang="ts">
import { computed } from 'vue';
import { useGameStore } from '@core/stores/game';
import { AttacheCaseBoard } from '../../../shared/case/engine/case-board';
import { GRID_CASE_MODULE_ID } from '../hooks';

const store = useGameStore();

const summary = computed(() => {
  const board = AttacheCaseBoard.deserialize(
    store.getModuleState(GRID_CASE_MODULE_ID),
    store.bundle.gridCase,
  );
  const links = board.getAdjacencyLinks().length;
  return {
    occupied: board.getOccupiedCount(),
    unlocked: board.getUnlockedCount(),
    trayCount: board.tray.length,
    links,
  };
});

function openCase() {
  if (store.busy || store.activeInteraction) return;
  void store.openModuleInteraction(GRID_CASE_MODULE_ID, { mode: 'manage' });
}
</script>

<template>
  <div class="grid-case-hud-slot" data-testid="grid-case-hud-slot">
    <button
      type="button"
      class="btn-mini grid-case-hud-btn"
      data-testid="open-grid-case-btn"
      @click="openCase"
    >
      <span>战术手提箱 (B)</span>
      <span class="grid-case-hud-meta">
        {{ summary.occupied }}/{{ summary.unlocked }}格
        <template v-if="summary.links > 0"> · {{ summary.links }}改装</template>
        <template v-if="summary.trayCount > 0"> · +{{ summary.trayCount }}待整理</template>
      </span>
    </button>
  </div>
</template>

<style scoped>
.grid-case-hud-slot {
  margin-top: 6px;
}

.grid-case-hud-btn {
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 10px;
}

.grid-case-hud-meta {
  font-size: 11px;
  color: var(--accent-cyan);
}
</style>
