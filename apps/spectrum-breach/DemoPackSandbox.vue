<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import FieldKit from '../../packages/modules/depth-combat/components/fps/FieldKit.vue';
import { createDemoProfileStorage } from '../../packages/modules/depth-combat/components/fps/spectrum-profile';
import { resolveSpectrumItemArt } from '../../packages/modules/depth-combat/components/hud/combat-art/spectrum';
import {
  buildPackDemoRun,
  type PackDemoScenario,
} from '../../packages/modules/depth-combat/engine/demo-presets';

const props = withDefaults(
  defineProps<{
    initialScenario?: PackDemoScenario;
  }>(),
  {
    initialScenario: 'overflow',
  },
);

const emit = defineEmits<{
  (e: 'exit'): void;
}>();

const SCENARIOS: Array<{ id: PackDemoScenario; label: string; tip: string }> = [
  {
    id: 'starter',
    label: '1. 白手首房合成',
    tip: '2 基础包 + 6 原始素材，测一键合成与免贴边直合。',
  },
  {
    id: 'overflow',
    label: '2. 4×4 满包溢出取舍',
    tip: '战利品溢出至地面暂存，测取回/丢弃/修刀与舍弃取舍。',
  },
  {
    id: 'links',
    label: '3. 星标配件连线',
    tip: '枪械 + 红点/装弹器/收束器/寒霜弹匣，测旋转拖拽与星标预览。',
  },
];

function createPackRun(sc: PackDemoScenario) {
  const run = buildPackDemoRun(sc, 17);
  for (const item of Object.values(run.catalog.items)) {
    item.icon = resolveSpectrumItemArt(item.id, item.name);
  }
  return run;
}

const scenario = ref<PackDemoScenario>(props.initialScenario);
let profileStorage = createDemoProfileStorage();
const run = shallowRef(createPackRun(props.initialScenario));
const kitKey = ref(0);
const rev = ref(0);
const startNotice = ref('');

function selectScenario(next: PackDemoScenario) {
  scenario.value = next;
  profileStorage = createDemoProfileStorage();
  run.value = createPackRun(next);
  startNotice.value = '';
  kitKey.value++;
  rev.value++;
}

function resetScenario() {
  selectScenario(scenario.value);
}

function onMockStart() {
  startNotice.value = '当前为 D4 背包纯整备沙盒（不进战斗）。如需切换测试场景请点上方按钮。';
}
</script>

<template>
  <div class="dp-root" data-testid="demo-pack-sandbox">
    <header class="dp-bar">
      <button type="button" class="dp-btn" data-testid="demo-back-hub" @click="emit('exit')">
        ← 返回 DEMO 检视台
      </button>
      <span class="dp-title">D4 · 4×4 背包整备沙盒（零战斗）</span>
      <div class="dp-pills">
        <button
          v-for="sc in SCENARIOS"
          :key="sc.id"
          type="button"
          class="dp-btn"
          :class="{ 'is-active': scenario === sc.id }"
          :data-testid="`demo-pack-${sc.id}`"
          @click="selectScenario(sc.id)"
        >
          {{ sc.label }}
        </button>
        <button type="button" class="dp-btn" @click="resetScenario">重置场景</button>
      </div>
      <span class="dp-tip">{{ SCENARIOS.find((s) => s.id === scenario)?.tip }}</span>
      <span v-if="startNotice" class="dp-notice">{{ startNotice }}</span>
    </header>
    <div class="dp-body">
      <FieldKit
        :key="kitKey"
        :run="run"
        :profile-storage="profileStorage"
        :standalone="true"
        :revision="rev"
        @change="rev++"
        @start="onMockStart"
        @exit="emit('exit')"
      />
    </div>
  </div>
</template>

<style scoped>
.dp-root {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  background: #070b12;
  color: #e2e8f0;
  overflow: hidden;
}

.dp-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  background: rgba(15, 23, 42, 0.96);
  border-bottom: 1px solid rgba(251, 191, 36, 0.35);
}

.dp-title {
  font-size: 12px;
  font-weight: 700;
  color: #fbbf24;
}

.dp-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.dp-btn {
  background: rgba(10, 15, 26, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.32);
  color: #cbd5e1;
  border-radius: 4px;
  padding: 4px 9px;
  font-size: 11px;
  cursor: pointer;
}

.dp-btn:hover {
  border-color: #fbbf24;
  color: #fde68a;
}

.dp-btn.is-active {
  border-color: #fbbf24;
  background: rgba(251, 191, 36, 0.16);
  color: #fde68a;
}

.dp-tip {
  font-size: 11px;
  color: #94a3b8;
  margin-left: auto;
}

.dp-notice {
  width: 100%;
  font-size: 11px;
  color: #7dd3fc;
}

.dp-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
}
</style>
