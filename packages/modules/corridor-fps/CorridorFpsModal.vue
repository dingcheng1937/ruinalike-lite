<script setup lang="ts">
import { computed, toRaw } from 'vue';
import { useGameStore } from '@core/stores/game';
import SpectrumRunView from '../depth-combat/components/fps/SpectrumRunView.vue';
import { FPS_ID, type CorridorBattle } from './hooks';

const store = useGameStore();
// Keep the live simulation outside Vue's deep proxy. The hook owns all settlement.
const battle = computed(() => store.activeInteraction?.channel === FPS_ID
  ? toRaw(store.activeInteraction.payload as CorridorBattle) : undefined);
</script>

<template>
  <Teleport to="body">
    <div v-if="battle" class="corridor-fps" role="dialog" aria-modal="true" :aria-label="battle.wave.label">
      <SpectrumRunView :key="battle.wave.key" :battle="battle" @settle="store.resolveModuleInteraction(true)" />
    </div>
  </Teleport>
</template>

<style scoped>
.corridor-fps { position: fixed; inset: 0; z-index: 9000; background: #090c0e; }
.corridor-fps :deep(.fr-shell) { width: 100%; height: 100%; }
</style>
