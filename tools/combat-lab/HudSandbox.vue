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
  <main class="sandbox-shell">
    <nav class="sandbox-nav">
      <strong class="sandbox-brand">HUD LAB <span>/ 0.1</span></strong>
      <div class="sandbox-links">
        <a href="/hud-sandbox?live">真实战斗 ↻</a>
        <a href="/hud-sandbox?live=mixed">多怪</a>
        <a href="/hud-sandbox?live=elite">精英</a>
        <a href="/hud-sandbox">模拟状态</a>
      </div>
      <select v-if="!live" v-model="scene" class="sandbox-select" aria-label="场景">
        <option v-for="s in scenes" :key="s">{{ s }}</option>
      </select>
      <output class="sandbox-out" :title="last || '等待交互事件'">{{ last || '等待事件' }}</output>
    </nav>
    <div class="sandbox-stage">
      <HudView :state="state" @intent="send" />
    </div>
  </main>
</template>

<style scoped>
.sandbox-shell {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  gap: 8px;
  max-width: 1360px;
  width: 100%;
  height: 100vh;
  margin: 0 auto;
  padding: 10px 12px 12px;
  overflow: hidden;
}

.sandbox-nav {
  display: flex;
  gap: 12px;
  align-items: center;
  flex-wrap: nowrap;
  min-width: 0;
  padding: 6px 10px;
  background: rgba(12, 20, 24, 0.92);
  border: 1px solid rgba(142, 186, 194, 0.22);
  border-radius: 5px;
}

.sandbox-brand {
  font-size: 12px;
  letter-spacing: 0.12em;
  color: #f2c66d;
  white-space: nowrap;
}

.sandbox-brand span {
  color: #92a9ad;
  font-weight: 400;
}

.sandbox-links {
  display: flex;
  gap: 10px;
  flex-shrink: 0;
}

.sandbox-links a {
  color: #7ee6c8;
  font-size: 12px;
  text-decoration: none;
  white-space: nowrap;
}

.sandbox-links a:hover {
  color: #f2c66d;
  text-decoration: underline;
}

.sandbox-select {
  padding: 4px 8px;
  border-radius: 3px;
  border: 1px solid rgba(142, 186, 194, 0.35);
  background: #10191e;
  color: #e7eeec;
  font-size: 12px;
  flex-shrink: 0;
}

.sandbox-out {
  flex: 1;
  min-width: 0;
  margin-left: auto;
  text-align: right;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 11px;
  color: #7ee6c8;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sandbox-stage {
  min-width: 0;
  min-height: 0;
  height: 100%;
}

@media (max-width: 960px) {
  .sandbox-shell {
    padding: 6px 8px 8px;
    gap: 6px;
  }

  .sandbox-nav {
    gap: 8px;
    padding: 5px 8px;
  }
}
</style>
