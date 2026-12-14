<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import type { RegionDef } from '@schema/index';
import HotspotEditor from './components/HotspotEditor.vue';
import MapEditor from './components/MapEditor.vue';
import PuzzleGraphView from './components/PuzzleGraphView.vue';
import type { GameListItem, GamePayload, ValidationDiagnostic, ValidationReport } from './types';

const games = ref<GameListItem[]>([]);
const activeGameId = ref('');
const region = ref<RegionDef | null>(null);
const knots = ref<string[]>([]);
const validation = ref<ValidationReport | null>(null);

const activeTab = ref<'hotspots' | 'map' | 'graph'>('hotspots');
const dirty = ref(false);
const saving = ref(false);
const showDiagnostics = ref(false);
const toastText = ref('');
const currentLocationId = ref('');
const focusLocationId = ref('');
const focusHotspotId = ref('');
const focusRoadId = ref('');
const sseConnected = ref(false);

let toastTimer: number | undefined;
let draftTimer: number | undefined;
let eventSource: EventSource | null = null;

const errorCount = computed(() => validation.value?.errors.length ?? 0);
const warningCount = computed(() => validation.value?.warnings?.length ?? 0);

function showToast(msg: string) {
  toastText.value = msg;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastText.value = '';
  }, 2600);
}

function closeEventStream() {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  sseConnected.value = false;
}

function connectEventStream(gameId: string) {
  closeEventStream();
  const es = new EventSource(`/api/games/${encodeURIComponent(gameId)}/events`);
  es.onopen = () => {
    sseConnected.value = true;
  };
  es.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data) as {
        type: string;
        changedFile?: string;
        validation?: ValidationReport;
        knots?: string[];
      };
      if (msg.type === 'validation' && msg.validation) {
        if (msg.knots) knots.value = msg.knots;
        if (!dirty.value) {
          validation.value = msg.validation;
          if (msg.changedFile) {
            showToast(`实时校验已更新 (${msg.changedFile})`);
          }
        }
      }
    } catch {
      /* ignore malformed SSE */
    }
  };
  es.onerror = () => {
    sseConnected.value = false;
  };
  eventSource = es;
}

async function validateDraftNow() {
  if (!region.value || !activeGameId.value) return;
  try {
    const res = await fetch(`/api/games/${encodeURIComponent(activeGameId.value)}/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(region.value),
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      validation: ValidationReport;
      knots?: string[];
    };
    validation.value = data.validation;
    if (data.knots) knots.value = data.knots;
  } catch {
    /* ignore transient network errors */
  }
}

function onRegionDirty() {
  dirty.value = true;
  window.clearTimeout(draftTimer);
  draftTimer = window.setTimeout(() => {
    void validateDraftNow();
  }, 300);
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
  currentLocationId.value = data.region.locations[0]?.id ?? '';
  dirty.value = false;
  connectEventStream(gameId);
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
      validation.value = data.validation ?? {
        errors: data.errors ?? ['保存失败：Schema 校验未通过'],
        warnings: [],
        diagnostics: (data.errors ?? ['保存失败：Schema 校验未通过']).map((message) => ({
          severity: 'error',
          code: 'SCHEMA_INVALID',
          file: 'region.yaml',
          message,
        })),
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

function jumpToDiagnostic(diag: ValidationDiagnostic) {
  if (diag.context?.roadId) {
    activeTab.value = 'map';
    focusRoadId.value = diag.context.roadId;
  } else if (diag.context?.locationId) {
    activeTab.value = 'hotspots';
    focusLocationId.value = diag.context.locationId;
    if (diag.context.hotspotId) {
      focusHotspotId.value = diag.context.hotspotId;
    }
  }
}

function playtestCurrentRoom() {
  const loc = currentLocationId.value || region.value?.startLocation || '';
  const url = `http://127.0.0.1:5173/?debug=1${loc ? `&loc=${encodeURIComponent(loc)}` : ''}`;
  window.open(url, '_blank', 'noopener');
  showToast(`已打开试玩跳转: ${loc}（需已启动 pnpm dev）`);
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
  window.clearTimeout(draftTimer);
  closeEventStream();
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
        <span class="wb-sse-dot" :class="{ online: sseConnected }" :title="sseConnected ? '文件监听实时校验已连接' : '离线'">
          {{ sseConnected ? 'LIVE' : 'OFF' }}
        </span>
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
        <button
          type="button"
          class="wb-tab"
          :class="{ active: activeTab === 'graph' }"
          @click="activeTab = 'graph'"
        >
          谜题依赖图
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
          {{ errorCount === 0 ? (warningCount ? `✓ 通过 (${warningCount} 警告)` : '✓ 校验通过') : `✕ ${errorCount} 项错误` }}
        </button>
        <button type="button" class="wb-btn" @click="playtestCurrentRoom">试玩当前房间</button>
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
        :focus-location-id="focusLocationId"
        :focus-hotspot-id="focusHotspotId"
        @dirty="onRegionDirty"
        @select-location="(id) => { currentLocationId = id; }"
      />
      <MapEditor
        v-else-if="activeTab === 'map'"
        :game-id="activeGameId"
        :region="region"
        :focus-location-id="focusLocationId"
        :focus-road-id="focusRoadId"
        @dirty="onRegionDirty"
        @select-location="(id) => { currentLocationId = id; }"
      />
      <PuzzleGraphView
        v-else
        :game-id="activeGameId"
      />
    </template>

    <div v-if="showDiagnostics && validation" class="wb-drawer">
      <div class="wb-section-title">
        <span>实时静态校验报告 ({{ validation.locationsCount }} 房间 · {{ validation.roadsCount }} 道路 · {{ validation.knotsCount }} Ink 节点)</span>
        <button type="button" class="wb-btn" style="padding: 2px 6px" @click="showDiagnostics = false">
          关闭
        </button>
      </div>
      <p v-if="!validation.diagnostics?.length" style="color: var(--wb-ok); margin: 10px 0 0">
        全部 Zod Schema、Ink↔YAML 交叉引用、资源路径与图连通性检查通过。
      </p>
      <div v-else class="wb-diag-list">
        <button
          v-for="(diag, idx) in validation.diagnostics"
          :key="idx"
          type="button"
          class="wb-diag-item"
          :class="diag.severity"
          @click="jumpToDiagnostic(diag)"
        >
          <span class="wb-diag-head">
            <span class="wb-diag-badge">{{ diag.severity.toUpperCase() }}</span>
            <span class="wb-diag-loc">
              {{ diag.file }}{{ diag.line != null ? `:${diag.line}${diag.column != null ? `:${diag.column}` : ''}` : '' }}
            </span>
            <span class="wb-diag-code">[{{ diag.code }}]</span>
          </span>
          <span class="wb-diag-msg">{{ diag.message }}</span>
        </button>
      </div>
    </div>

    <div v-if="toastText" class="wb-toast">{{ toastText }}</div>
  </div>
</template>
