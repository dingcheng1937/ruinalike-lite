<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Story } from 'inkjs';
import { readFlag } from '@core/engine/conditions';
import { runWalkthroughSteps } from '@core/engine/session';
import type { FlagPrimitive, WalkthroughDef } from '@core/engine/types';
import { getActiveModules } from '@core/modules/registry';
import { useGameStore } from '@core/stores/game';

const props = defineProps<{
  walkthrough: WalkthroughDef | null;
}>();

const store = useGameStore();
const open = ref(false);
const activeSection = ref<'jump' | 'knots' | 'state'>('jump');
const knotFilter = ref('');
const statusMsg = ref('');

const checkpoints = computed(() =>
  (props.walkthrough?.steps ?? [])
    .filter((s) => Boolean(s.checkpoint))
    .map((s) => ({
      id: s.checkpoint!,
      label: s.label ?? s.checkpoint!,
    })),
);

const allKnots = computed<string[]>(() => {
  try {
    const story = new Story(JSON.stringify(store.bundle.story));
    return Array.from(story.mainContentContainer.namedContent.keys(), (k) => String(k))
      .filter((k) => !k.startsWith('global decl'))
      .sort();
  } catch {
    return [];
  }
});

const filteredKnots = computed(() => {
  const q = knotFilter.value.trim().toLowerCase();
  return q ? allKnots.value.filter((k) => k.toLowerCase().includes(q)) : allKnots.value;
});

const flagEntries = computed(() =>
  Object.entries(store.bundle.region.flags ?? {}).map(([path, initial]) => ({
    path,
    initial,
    current: readFlag(store.flags, path),
  })),
);

const itemEntries = computed(() =>
  Object.entries(store.bundle.items.items).map(([id, def]) => ({
    id,
    name: def.name,
    count: store.inventory[id] ?? 0,
  })),
);

async function jumpToCheckpoint(cpId: string) {
  if (!props.walkthrough) return;
  statusMsg.value = `重放至 ${cpId}…`;
  const res = await runWalkthroughSteps(store.bundle, props.walkthrough, {
    stopAtCheckpoint: cpId,
    modules: getActiveModules(),
  });
  if (!res.ok) {
    statusMsg.value = `重放失败: ${res.failure?.message ?? '未知错误'}`;
    return;
  }
  store.debugApplyState(res.state);
  statusMsg.value = `已直达检查点 [${cpId}] (${res.stepsExecuted} 步 · ${res.durationMs}ms)`;
}

function teleportRoom(locId: string) {
  store.debugTeleport(locId);
  statusMsg.value = `已传送至 ${locId}`;
}

async function runKnot(knot: string) {
  await store.debugRunKnot(knot);
  statusMsg.value = `已执行节点 ${knot}`;
}

function toggleBoolFlag(path: string, current: FlagPrimitive | undefined) {
  store.debugSetFlag(path, !current);
}

function setNumFlag(path: string, raw: string) {
  const num = Number.parseFloat(raw);
  if (Number.isFinite(num)) {
    store.debugSetFlag(path, num);
  }
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'F9') {
    e.preventDefault();
    open.value = !open.value;
  }
}

onMounted(async () => {
  window.addEventListener('keydown', onKeyDown);
  const params = new URLSearchParams(window.location.search);
  if (params.get('debug') === '1') {
    open.value = true;
  }
  const cp = params.get('checkpoint');
  if (cp && props.walkthrough) {
    await jumpToCheckpoint(cp);
  }
  const loc = params.get('loc');
  if (loc) {
    teleportRoom(loc);
  }
  const knot = params.get('knot');
  if (knot) {
    await runKnot(knot);
  }
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
});
</script>

<template>
  <div class="dev-debug-root" data-testid="dev-debug-root">
    <button
      type="button"
      class="dev-pill-btn"
      data-testid="dev-debug-toggle"
      title="打开开发期状态跳转面板 (F9)"
      @click="open = !open"
    >
      DEV · F9
    </button>

    <aside v-if="open" class="dev-drawer" data-testid="dev-debug-drawer">
      <header class="dev-drawer-head">
        <div>
          <strong>DEV DEBUGGER</strong>
          <span>{{ store.bundle.manifest.id }} · {{ store.currentLocation }}</span>
        </div>
        <button type="button" class="dev-close" @click="open = false">✕</button>
      </header>

      <nav class="dev-tabs">
        <button
          type="button"
          :class="{ active: activeSection === 'jump' }"
          @click="activeSection = 'jump'"
        >
          节点/房间跳转
        </button>
        <button
          type="button"
          :class="{ active: activeSection === 'knots' }"
          @click="activeSection = 'knots'"
        >
          Ink 节点 ({{ allKnots.length }})
        </button>
        <button
          type="button"
          :class="{ active: activeSection === 'state' }"
          @click="activeSection = 'state'"
        >
          旗标/背包
        </button>
      </nav>

      <p v-if="statusMsg" class="dev-status">{{ statusMsg }}</p>

      <div class="dev-body">
        <template v-if="activeSection === 'jump'">
          <div v-if="checkpoints.length" class="dev-group">
            <div class="dev-group-title">剧情检查点 1 键直达 (Walkthrough Replay)</div>
            <div class="dev-btn-list">
              <button
                v-for="cp in checkpoints"
                :key="cp.id"
                type="button"
                class="dev-item-btn"
                :data-testid="`dev-cp-${cp.id}`"
                @click="jumpToCheckpoint(cp.id)"
              >
                <span class="dev-code">{{ cp.id }}</span>
                <span class="dev-desc">{{ cp.label }}</span>
              </button>
            </div>
          </div>

          <div class="dev-group">
            <div class="dev-group-title">房间传送 ({{ store.bundle.region.locations.length }})</div>
            <div class="dev-btn-list">
              <button
                v-for="loc in store.bundle.region.locations"
                :key="loc.id"
                type="button"
                class="dev-item-btn"
                :class="{ current: store.currentLocation === loc.id }"
                :data-testid="`dev-loc-${loc.id}`"
                @click="teleportRoom(loc.id)"
              >
                <span class="dev-code">{{ loc.name }}</span>
                <span class="dev-desc">{{ loc.id }}</span>
              </button>
            </div>
          </div>
        </template>

        <template v-else-if="activeSection === 'knots'">
          <input
            v-model="knotFilter"
            type="text"
            class="dev-input"
            placeholder="过滤 Ink knot 名称…"
          />
          <div class="dev-btn-list">
            <button
              v-for="k in filteredKnots"
              :key="k"
              type="button"
              class="dev-item-btn"
              @click="runKnot(k)"
            >
              <span class="dev-code">{{ k }}</span>
            </button>
          </div>
        </template>

        <template v-else>
          <div class="dev-group">
            <div class="dev-group-title">随身物品</div>
            <div v-for="item in itemEntries" :key="item.id" class="dev-row">
              <span class="dev-row-label">{{ item.name }} ({{ item.id }})</span>
              <div class="dev-qty-ctrl">
                <button type="button" @click="store.debugSetItem(item.id, item.count - 1)">-</button>
                <span>{{ item.count }}</span>
                <button type="button" @click="store.debugSetItem(item.id, item.count + 1)">+</button>
              </div>
            </div>
          </div>

          <div class="dev-group">
            <div class="dev-group-title">世界旗标</div>
            <div v-for="f in flagEntries" :key="f.path" class="dev-row">
              <span class="dev-row-label">{{ f.path }}</span>
              <input
                v-if="typeof f.initial === 'number'"
                type="number"
                class="dev-num-input"
                :value="Number(f.current ?? 0)"
                @change="setNumFlag(f.path, ($event.target as HTMLInputElement).value)"
              />
              <button
                v-else
                type="button"
                class="dev-bool-btn"
                :class="{ on: Boolean(f.current) }"
                @click="toggleBoolFlag(f.path, f.current)"
              >
                {{ Boolean(f.current) ? 'TRUE' : 'false' }}
              </button>
            </div>
          </div>
        </template>
      </div>
    </aside>
  </div>
</template>

<style scoped>
.dev-debug-root {
  position: fixed;
  top: 10px;
  right: 12px;
  z-index: 9500;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}

.dev-pill-btn {
  background: rgba(15, 23, 42, 0.9);
  color: #38bdf8;
  border: 1px solid rgba(56, 189, 248, 0.5);
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  backdrop-filter: blur(6px);
}

.dev-drawer {
  position: fixed;
  top: 44px;
  right: 12px;
  width: 360px;
  max-height: calc(100vh - 60px);
  display: flex;
  flex-direction: column;
  background: rgba(11, 16, 28, 0.96);
  color: #e2e8f0;
  border: 1px solid rgba(56, 189, 248, 0.4);
  border-radius: 10px;
  box-shadow: 0 18px 42px rgba(0, 0, 0, 0.6);
  overflow: hidden;
}

.dev-drawer-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 12px;
  background: rgba(15, 23, 42, 0.9);
  border-bottom: 1px solid rgba(148, 163, 184, 0.2);
}

.dev-drawer-head strong {
  display: block;
  color: #38bdf8;
  font-size: 12px;
}

.dev-drawer-head span {
  color: #94a3b8;
  font-size: 11px;
}

.dev-close {
  background: transparent;
  color: #94a3b8;
  border: 0;
  font-size: 15px;
  cursor: pointer;
}

.dev-tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  border-bottom: 1px solid rgba(148, 163, 184, 0.2);
}

.dev-tabs button {
  background: transparent;
  color: #94a3b8;
  border: 0;
  padding: 8px 4px;
  font-size: 11px;
  cursor: pointer;
}

.dev-tabs button.active {
  color: #38bdf8;
  background: rgba(56, 189, 248, 0.1);
  border-bottom: 2px solid #38bdf8;
}

.dev-status {
  margin: 0;
  padding: 6px 12px;
  background: rgba(16, 185, 129, 0.14);
  color: #6ee7b7;
  font-size: 11px;
  border-bottom: 1px solid rgba(16, 185, 129, 0.25);
}

.dev-body {
  padding: 10px 12px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.dev-group-title {
  color: #fbbf24;
  font-size: 11px;
  font-weight: 700;
  margin-bottom: 6px;
}

.dev-btn-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.dev-item-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  text-align: left;
  gap: 2px;
  padding: 6px 8px;
  background: rgba(30, 41, 59, 0.75);
  border: 1px solid rgba(148, 163, 184, 0.2);
  border-radius: 6px;
  color: #e2e8f0;
  cursor: pointer;
}

.dev-item-btn:hover {
  border-color: #38bdf8;
}

.dev-item-btn.current {
  border-color: #fbbf24;
  background: rgba(251, 191, 36, 0.12);
}

.dev-code {
  font-weight: 600;
}

.dev-desc {
  color: #94a3b8;
  font-size: 11px;
}

.dev-input {
  width: 100%;
  box-sizing: border-box;
  padding: 6px 8px;
  background: #0f172a;
  color: #e2e8f0;
  border: 1px solid rgba(148, 163, 184, 0.3);
  border-radius: 6px;
}

.dev-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 4px 0;
  border-bottom: 1px dashed rgba(148, 163, 184, 0.15);
}

.dev-row-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
}

.dev-qty-ctrl {
  display: flex;
  align-items: center;
  gap: 6px;
}

.dev-qty-ctrl button,
.dev-bool-btn {
  background: #1e293b;
  color: #e2e8f0;
  border: 1px solid rgba(148, 163, 184, 0.3);
  border-radius: 4px;
  padding: 2px 7px;
  cursor: pointer;
  font-size: 11px;
}

.dev-bool-btn.on {
  background: rgba(16, 185, 129, 0.2);
  border-color: #34d399;
  color: #6ee7b7;
}

.dev-num-input {
  width: 60px;
  background: #0f172a;
  color: #e2e8f0;
  border: 1px solid rgba(148, 163, 184, 0.3);
  border-radius: 4px;
  padding: 2px 6px;
  font-size: 11px;
}
</style>
