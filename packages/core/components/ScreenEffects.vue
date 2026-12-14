<script setup lang="ts">
import { useGameStore } from '@core/stores/game';

const store = useGameStore();
</script>

<template>
  <div
    v-if="store.screenFlash"
    :key="store.screenFlash.key"
    class="screen-flash"
    :class="`tone-${store.screenFlash.tone}`"
    aria-hidden="true"
  />

  <div
    v-if="store.titleCard"
    :key="store.titleCard.key"
    class="cinematic-title-card"
    data-testid="cinematic-title-card"
    role="status"
  >
    <span v-if="store.titleCard.eyebrow" class="cinematic-eyebrow">{{ store.titleCard.eyebrow }}</span>
    <strong class="cinematic-title">{{ store.titleCard.title }}</strong>
    <span v-if="store.titleCard.subtitle" class="cinematic-subtitle">{{ store.titleCard.subtitle }}</span>
  </div>
</template>
