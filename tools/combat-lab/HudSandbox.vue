<script setup lang="ts">
import { computed, ref } from 'vue';
import type { HudSnapshot, HudIntent } from '../../packages/modules/depth-combat/hud';
import HudView from './HudView.vue';
import { fixture, scenes } from './hudFixtures';
const props = defineProps<{ live?: HudSnapshot }>();
const emit = defineEmits<{ intent: [HudIntent] }>();
const scene = ref<(typeof scenes)[number]>(scenes[0]);
const state = computed(() => props.live ?? fixture(scene.value));
const last = ref('');
function send(event: HudIntent) {
  last.value = JSON.stringify(event);
  if (props.live) emit('intent', event);
}
</script>
<template>
  <main>
    <nav>
      <strong>HUD LAB　/　0.1</strong> <a href="/hud-sandbox?live">真实战斗 ↻</a
      ><a href="/hud-sandbox?live=mixed">多怪</a><a href="/hud-sandbox?live=elite">精英</a
      ><a href="/hud-sandbox">模拟状态</a>
      <select v-if="!live" v-model="scene" aria-label="场景">
        <option v-for="s in scenes" :key="s">{{ s }}</option>
      </select>
      <output>{{ last }}</output>
    </nav>
    <HudView :state="state" @intent="send" />
  </main>
</template>
<style scoped>
main {
  max-width: 1280px;
  margin: auto;
  padding: 2vw;
}
nav {
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  align-items: center;
  margin-bottom: 20px;
}
a,
output {
  color: #78dcd4;
}
select {
  padding: 8px;
}
</style>
