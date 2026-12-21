<script setup lang="ts">
import { computed, ref } from 'vue';
import type { HudSnapshot, HudIntent } from '../../packages/modules/depth-combat/hud';
import HudView from '../../packages/modules/depth-combat/components/hud/HudView.vue';
import { fixture, scenes } from './hudFixtures';

const props = defineProps<{ live?: HudSnapshot }>();
const emit = defineEmits<{ intent: [HudIntent] }>();
const scene = ref<(typeof scenes)[number]>(scenes[0]);
const state = computed(() => props.live ?? fixture(scene.value));
const last = ref('');

function send(event: HudIntent) {
  if (event.type !== 'point') last.value = JSON.stringify(event);
  if (props.live) emit('intent', event);
}
</script>

<template>
  <main class="sandbox-shell">
    <nav class="sandbox-nav">
      <strong class="sandbox-brand">COMBAT HUD <span>/ RE·0.4</span></strong>
      <div class="sandbox-links">
        <a href="/re4-arena">RE4R 2D FPS</a>
        <a href="/range">全谱系靶场</a>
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
      <HudView :key="live ? 'live' : scene" :state="state" @intent="send" />
    </div>
  </main>
</template>

<style scoped>
.sandbox-shell {
  display: grid;
  grid-template-rows: 34px minmax(0, 1fr);
  width: 100%;
  height: 100vh;
  margin: 0;
  padding: 0;
  overflow: hidden;
  background: #06080a;
}

.sandbox-nav {
  display: flex;
  gap: 12px;
  align-items: center;
  flex-wrap: nowrap;
  min-width: 0;
  padding: 0 14px;
  background: #090b0e;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}

.sandbox-brand {
  font-size: 11px;
  letter-spacing: 0.16em;
  color: #e5e7eb;
  white-space: nowrap;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
}

.sandbox-brand span {
  color: #7d8590;
  font-weight: 400;
}

.sandbox-links {
  display: flex;
  gap: 12px;
  flex-shrink: 0;
}

.sandbox-links a {
  color: #9ca3af;
  font-size: 11.5px;
  text-decoration: none;
  white-space: nowrap;
  transition: color 0.14s ease;
}

.sandbox-links a:hover {
  color: #f3f4f6;
}

.sandbox-select {
  height: 22px;
  padding: 0 8px;
  border-radius: 2px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: #12151a;
  color: #e5e7eb;
  font-size: 11.5px;
  flex-shrink: 0;
}

.sandbox-out {
  flex: 1;
  min-width: 0;
  margin-left: auto;
  text-align: right;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 10.5px;
  color: #6b7280;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sandbox-stage {
  min-width: 0;
  min-height: 0;
  width: 100%;
  height: 100%;
  position: relative;
}

@media (max-width: 960px) {
  .sandbox-nav {
    gap: 8px;
    padding: 0 8px;
  }

  .sandbox-out {
    display: none;
  }
}
</style>
