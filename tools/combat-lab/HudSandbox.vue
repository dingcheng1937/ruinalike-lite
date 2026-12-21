<script setup lang="ts">
import { computed, ref } from 'vue';
import type { HudSnapshot, HudIntent } from '../../packages/modules/depth-combat/hud';
import HudView from './HudView.vue';
import { fixture, scenes } from './hudFixtures';

const props = defineProps<{ live?: HudSnapshot }>();
const emit = defineEmits<{ intent: [HudIntent] }>();
const scene = ref<(typeof scenes)[number]>(scenes[0]);
const backdrop = ref<'ps2' | 'realistic'>('ps2');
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
      <strong class="sandbox-brand">HUD LAB <span>/ PS2·0.1</span></strong>
      <div class="sandbox-links">
        <a href="/hud-sandbox?live">真实战斗 ↻</a>
        <a href="/hud-sandbox?live=mixed">多怪</a>
        <a href="/hud-sandbox?live=elite">精英</a>
        <a href="/hud-sandbox">模拟状态</a>
      </div>
      <div class="sandbox-toggle" role="group" aria-label="走廊底图模式">
        <button
          type="button"
          :class="{ 'is-active': backdrop === 'ps2' }"
          @click="backdrop = 'ps2'"
        >
          PS2 像素
        </button>
        <button
          type="button"
          :class="{ 'is-active': backdrop === 'realistic' }"
          @click="backdrop = 'realistic'"
        >
          写实暗廊
        </button>
      </div>
      <select v-if="!live" v-model="scene" class="sandbox-select" aria-label="场景">
        <option v-for="s in scenes" :key="s">{{ s }}</option>
      </select>
      <output class="sandbox-out" :title="last || '等待交互事件'">{{ last || '等待事件' }}</output>
    </nav>
    <div class="sandbox-stage">
      <HudView :state="state" :backdrop="backdrop" @intent="send" />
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
  padding: 8px 12px 10px;
  overflow: hidden;
  background: #080706;
}

.sandbox-nav {
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: nowrap;
  min-width: 0;
  padding: 5px 10px;
  background: linear-gradient(180deg, #171512 0%, #100e0c 100%);
  border: 1px solid rgba(186, 165, 132, 0.28);
  border-radius: 2px;
  box-shadow: inset 0 1px 0 rgba(255, 240, 214, 0.06);
}

.sandbox-brand {
  font-size: 11px;
  letter-spacing: 0.14em;
  color: #ebaa42;
  white-space: nowrap;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
}

.sandbox-brand span {
  color: #9c9282;
  font-weight: 400;
}

.sandbox-links {
  display: flex;
  gap: 10px;
  flex-shrink: 0;
}

.sandbox-links a {
  color: #d6cbb8;
  font-size: 12px;
  text-decoration: none;
  white-space: nowrap;
}

.sandbox-links a:hover {
  color: #ebaa42;
  text-decoration: underline;
}

.sandbox-toggle {
  display: inline-flex;
  border: 1px solid rgba(186, 165, 132, 0.34);
  border-radius: 2px;
  overflow: hidden;
  flex-shrink: 0;
}

.sandbox-toggle button {
  padding: 3px 8px;
  border: 0;
  background: #12100e;
  color: #9c9282;
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s ease, color 0.12s ease;
}

.sandbox-toggle button + button {
  border-left: 1px solid rgba(186, 165, 132, 0.24);
}

.sandbox-toggle button.is-active {
  background: #ebaa42;
  color: #0d0b09;
  font-weight: 700;
}

.sandbox-select {
  padding: 3px 8px;
  border-radius: 2px;
  border: 1px solid rgba(186, 165, 132, 0.35);
  background: #12100e;
  color: #e8dfd0;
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
  color: #c8b89b;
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
    padding: 4px 8px;
  }

  .sandbox-out {
    display: none;
  }
}
</style>
