<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import type { RegionDef } from '@schema/index';
import HotspotEditor from './components/HotspotEditor.vue';
import MapEditor from './components/MapEditor.vue';
import type { GameListItem, GamePayload, ValidationReport } from './types';

const games = ref<GameListItem[]>([]);
const activeGameId = ref('');
const region = ref<RegionDef | null>(null);
const knots = ref<string[]>([]);
const validation = ref<ValidationReport | null>(null);

const activeTab = ref<'hotspots' | 'map'>('hotspots');
const dirty = ref(false);
const saving = ref(false);
const showDiagnostics = ref(false);
const toastText = ref('');
let toastTimer: number | undefined;

const errorCount = computed(() => validation.value?.errors.length ?? 0);

function showToast(msg: string) {
  toastText.value = msg;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastText.value = '';
  }, 2600);
}

async function fetchGames() {
  const res = await fetch('/api/games');
  const data = (await res.json()) as { games: GameListItem[] };
  games.value = data.games;
  if (!activeGameId.value && data.games.length > 0) {
    activeGameId.value = data.games[0].id;
    await loadGame(activeGameId.value);
  }
}

async function loadGame(gameId: string) {
  const res = await fetch(`/api/games/${encodeURIComponent(gameId)}`);
  if (!res.ok) {
    showToast(`加载失败: ${res.status}`);
    return;
  }
  const data = (await res.json()) as GamePayload;
  activeGameId.value = data.gameId;
  region.value = data.region;
  knots.value = data.knots;
  validation.value = data.validation;
  dirty.value = false;
}

async function saveRegion() {
  if (!region.value || !activeGameId.value || saving.value) return;
  saving.value = true;
  try {
    const res = await fetch(`/api/games/${encodeURIComponent(activeGameId.value)}/region`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(region.value),
    });
    const data = (await res.json()) as {
      ok: boolean;
      errors?: string[];
      validation?: ValidationReport;
      knots?: string[];
    };
    if (!res.ok || !data.ok) {
      validation.value = {
        errors: data.errors ?? ['保存失败：Schema 校验未通过'],
        locationsCount: region.value.locations.length,
        roadsCount: region.value.roads.length,
        knotsCount: knots.value.length,
        knots: knots.value,
      };
      showDiagnostics.value = true;
      showToast('保存被拦截：请修复校验错误');
      return;
    }
    if (data.validation) validation.value = data.validation;
    if (data.knots) knots.value = data.knots;
    dirty.value = false;
    showToast('已保存 region.yaml（保留注释 & Zod 校验通过）');
  } finally {
    saving.value = false;
  }
}

function onKeyDown(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    void saveRegion();
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  void fetchGames();
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
});
</script>

<template>
  <div class="wb-shell">
    <header class="wb-topbar">
      <div class="wb-brand">
        <span class="wb-brand-title">RUINALIKE WORKBENCH</span>
        <select
          :value="activeGameId"
          class="wb-select"
          @change="(e) => loadGame((e.target as HTMLSelectElement).value)"
        >
          <option v-for="g in games" :key="g.id" :value="g.id">
            {{ g.id }} — {{ g.title }}
          </option>
        </select>
      </div>

      <nav class="wb-tabs">
        <button
          type="button"
          class="wb-tab"
          :class="{ active: activeTab === 'hotspots' }"
          @click="activeTab = 'hotspots'"
        >
          16:9 场景热点标定
        </button>
        <button
          type="button"
          class="wb-tab"
          :class="{ active: activeTab === 'map' }"
          @click="activeTab = 'map'"
        >
          平面地图与道路
        </button>
      </nav>

      <div class="wb-actions">
        <span v-if="dirty" class="wb-pill dirty">● 未保存</span>
        <button
          type="button"
          class="wb-pill"
          :class="errorCount === 0 ? 'ok' : 'err'"
          @click="showDiagnostics = !showDiagnostics"
        >
          {{ errorCount === 0 ? '✓ 校验通过' : `✕ ${errorCount} 项错误` }}
        </button>
        <button type="button" class="wb-btn" @click="loadGame(activeGameId)">刷新</button>
        <button
          type="button"
          class="wb-btn wb-btn-primary"
          :disabled="!dirty || saving"
          @click="saveRegion"
        >
          {{ saving ? '保存中…' : '保存 (Ctrl+S)' }}
        </button>
      </div>
    </header>

    <template v-if="region">
      <HotspotEditor
        v-if="activeTab === 'hotspots'"
        :game-id="activeGameId"
        :region="region"
        :knots="knots"
        @dirty="dirty = true"
      />
      <MapEditor
        v-else
        :game-id="activeGameId"
        :region="region"
        @dirty="dirty = true"
      />
    </template>

    <div v-if="showDiagnostics && validation" class="wb-drawer">
      <div class="wb-section-title">
        <span>实时静态校验报告 ({{ validation.locationsCount }} 房间 · {{ validation.roadsCount }} 道路 · {{ validation.knotsCount }} Ink 节点)</span>
        <button type="button" class="wb-btn" style="padding: 2px 6px" @click="showDiagnostics = false">
          关闭
        </button>
      </div>
      <p v-if="validation.errors.length === 0" style="color: var(--wb-ok); margin: 10px 0 0">
        全部 Zod Schema、Ink 节点、资源路径与图连通性检查通过。
      </p>
      <ul v-else>
        <li v-for="(err, idx) in validation.errors" :key="idx">{{ err }}</li>
      </ul>
    </div>

    <div v-if="toastText" class="wb-toast">{{ toastText }}</div>
  </div>
</template>
