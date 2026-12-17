<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import { useGameStore, type ToastEntry } from '@core/stores/game';

const store = useGameStore();

interface TimerMeta {
  remainingMs: number;
  startedAt: number | null;
  paused: boolean;
  timerId?: number;
}

const metas = new Map<number, TimerMeta>();
const hoveredKey = ref<number | null>(null);
const focusedKey = ref<number | null>(null);
const summaryExpanded = ref(false);

const primaryToast = computed<ToastEntry | null>(() => {
  const queue = store.toastQueue;
  if (queue.length === 0) return null;
  const items = queue.filter((t) => t.kind === 'item');
  if (items.length > 0) return items[items.length - 1];
  const files = queue.filter((t) => t.kind === 'file');
  if (files.length > 0) return files[files.length - 1];
  return queue[queue.length - 1];
});

const groupedToasts = computed<ToastEntry[]>(() => {
  const primary = primaryToast.value;
  if (!primary) return [];
  return store.toastQueue.filter((t) => t.key !== primary.key);
});

const summaryDetail = computed(() =>
  groupedToasts.value
    .map((t) => `${t.kind === 'file' ? '《' : ''}${t.title}${t.kind === 'file' ? '》' : ''}${t.count && t.count > 1 ? ` ×${t.count}` : ''}`)
    .join('、'),
);

function clearTimer(key: number) {
  const meta = metas.get(key);
  if (meta?.timerId !== undefined) {
    window.clearTimeout(meta.timerId);
    meta.timerId = undefined;
  }
}

function scheduleToast(toast: ToastEntry) {
  let meta = metas.get(toast.key);
  if (!meta) {
    meta = { remainingMs: toast.durationMs, startedAt: null, paused: false };
    metas.set(toast.key, meta);
  }
  if (meta.paused) return;
  clearTimer(toast.key);
  meta.startedAt = performance.now();
  meta.timerId = window.setTimeout(() => {
    metas.delete(toast.key);
    store.dismissToast(toast.key);
  }, Math.max(80, meta.remainingMs));
}

function pauseKey(key: number) {
  const meta = metas.get(key);
  if (!meta || meta.paused) return;
  clearTimer(key);
  if (meta.startedAt !== null) {
    meta.remainingMs = Math.max(0, meta.remainingMs - (performance.now() - meta.startedAt));
  }
  meta.startedAt = null;
  meta.paused = true;
}

function resumeKey(toast: ToastEntry) {
  const meta = metas.get(toast.key);
  if (!meta) return;
  meta.paused = false;
  scheduleToast(toast);
}

function pauseToast(key: number) {
  hoveredKey.value = key;
  pauseKey(key);
}

function resumeToast(toast: ToastEntry) {
  if (hoveredKey.value === toast.key) hoveredKey.value = null;
  if (focusedKey.value !== toast.key) resumeKey(toast);
}

const summaryHover = ref(false);
const summaryFocus = ref(false);
function handleShortcut(code: string) {
  if (!store.toastQueue.length || store.activeChoices.length) return false;
  if (code === 'KeyT' && groupedToasts.value.length) summaryExpanded.value = !summaryExpanded.value;
  else if ((code === 'Escape' || code === 'KeyX') && summaryExpanded.value) summaryExpanded.value = false;
  else if (code === 'KeyX') store.toastQueue = [];
  else return false;
  return true;
}
defineExpose({ handleShortcut });

function onCardClick(toast: ToastEntry) {
  clearTimer(toast.key);
  metas.delete(toast.key);
  store.dismissToast(toast.key);
  if (toast.kind === 'item') {
    store.openInventoryModal(toast.id ?? '');
  } else if (toast.kind === 'file') {
    store.openFilesModal(toast.id ?? '');
  } else if (toast.id) {
    store.openInventoryModal(toast.id);
  }
}

function dismiss(key: number) {
  clearTimer(key);
  metas.delete(key);
  store.dismissToast(key);
}

function findLastKeyByKind(list: ToastEntry[], kind: ToastEntry['kind']): number | null {
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].kind === kind) return list[i].key;
  }
  return null;
}

function getTestId(toast: ToastEntry): string {
  const list = store.toastQueue;
  if (toast.kind === 'item') {
    return findLastKeyByKind(list, 'item') === toast.key ? 'ruina-item-banner' : 'ruina-toast-item';
  }
  if (toast.kind === 'file') {
    return findLastKeyByKind(list, 'file') === toast.key ? 'ruina-file-banner' : 'ruina-toast-file';
  }
  return 'ruina-info-banner';
}

watch(
  () => store.toastQueue,
  (list) => {
    const activeKeys = new Set(list.map((t) => t.key));
    for (const [k] of metas) {
      if (!activeKeys.has(k)) {
        clearTimer(k);
        metas.delete(k);
      }
    }
    for (const t of list) {
      if (!metas.has(t.key)) {
        scheduleToast(t);
      }
    }
    if (!groupedToasts.value.length) {
      summaryExpanded.value = summaryHover.value = summaryFocus.value = false;
    }
  },
  { deep: true, immediate: true },
);

watch([groupedToasts, summaryExpanded, summaryHover, summaryFocus, focusedKey], () => {
  for (const t of store.toastQueue) {
    const pause = primaryToast.value?.key === t.key ? hoveredKey.value === t.key || focusedKey.value === t.key
      : summaryExpanded.value || summaryHover.value || summaryFocus.value;
    if (pause) pauseKey(t.key);
    else if (metas.get(t.key)?.paused) resumeKey(t);
  }
});

onUnmounted(() => {
  for (const [k] of metas) {
    clearTimer(k);
  }
  metas.clear();
});
</script>

<template>
  <section
    v-if="store.screen === 'playing' && store.toastQueue.length > 0 && !store.activeChoices.length"
    class="toast-stack"
    data-testid="toast-stack"
    aria-live="polite"
  >

    <div
      v-if="groupedToasts.length > 0"
      class="toast-summary-card"
      data-testid="ruina-toast-summary"
      :data-expanded="summaryExpanded ? 'true' : 'false'"
      @mouseenter="summaryHover = true"
      @mouseleave="summaryHover = false"
      @focusin="summaryFocus = true"
      @focusout="summaryFocus = false"
    >
      <button
        type="button"
        class="toast-summary-head"
        :aria-expanded="summaryExpanded"
        @click="summaryExpanded = !summaryExpanded"
      >
        <span class="toast-glyph" aria-hidden="true">📦</span>
        <span class="toast-copy">
          <strong class="toast-title">另有 {{ groupedToasts.length }} 条获得 / 收录提示</strong>
          <small class="toast-detail">{{ summaryDetail }}</small>
        </span>
        <span class="toast-summary-toggle">T · {{ summaryExpanded ? '收起' : '展开' }}</span>
      </button>
      <div v-if="summaryExpanded" class="toast-summary-list">
        <button
          v-for="toast in groupedToasts"
          :key="toast.key"
          type="button"
          class="toast-summary-row"
          :data-testid="getTestId(toast)"
          :data-toast-id="toast.id ?? ''"
          @click="onCardClick(toast)"
        >
          <img v-if="toast.icon" :src="toast.icon" :alt="toast.title" class="toast-summary-icon" />
          <span v-else class="toast-glyph" aria-hidden="true">{{ toast.kind === 'file' ? '📄' : '◆' }}</span>
          <span>
            {{ toast.kind === 'item' ? '获得：' : toast.kind === 'file' ? '收录：' : '' }}{{ toast.title }}
            <template v-if="toast.count && toast.count > 1"> ×{{ toast.count }}</template>
          </span>
          <span class="toast-summary-open">打开</span>
        </button>
      </div>
    </div>

    <article
      v-if="primaryToast"
      :key="primaryToast.key"
      class="toast-card"
      :class="[`kind-${primaryToast.kind}`, { paused: hoveredKey === primaryToast.key }]"
      :data-testid="getTestId(primaryToast)"
      :data-toast-id="primaryToast.id ?? ''"
      :data-paused="hoveredKey === primaryToast.key ? 'true' : 'false'"
      role="status"
      tabindex="0"
      @mouseenter="pauseToast(primaryToast.key)"
      @mouseleave="resumeToast(primaryToast)"
      @focusin="focusedKey = primaryToast.key"
      @focusout="focusedKey = null"
      @click="onCardClick(primaryToast)"
    >
      <img v-if="primaryToast.icon" :src="primaryToast.icon" :alt="primaryToast.title" class="toast-icon" />
      <span v-else-if="primaryToast.kind === 'file'" class="toast-glyph" aria-hidden="true">📄</span>
      <span v-else class="toast-glyph" aria-hidden="true">◆</span>

      <div class="toast-copy">
        <strong class="toast-title">
          {{ primaryToast.kind === 'item' ? '获得：' : primaryToast.kind === 'file' ? '收录：' : '' }}{{ primaryToast.title }}
          <span v-if="primaryToast.count && primaryToast.count > 1">×{{ primaryToast.count }}</span>
        </strong>
        <small v-if="primaryToast.detail" class="toast-detail">{{ primaryToast.detail }}</small>
      </div>

      <button
        type="button"
        class="toast-close"
        aria-label="关闭提示"
        @click.stop="dismiss(primaryToast.key)"
      >
        ×
      </button>
    </article>
    <button type="button" class="btn-mini toast-dismiss" data-testid="ruina-toast-dismiss-all"
      @click="store.toastQueue = []">清空提示 · X</button>
  </section>
</template>
