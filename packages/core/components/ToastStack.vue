<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue';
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

function pauseToast(key: number) {
  hoveredKey.value = key;
  const meta = metas.get(key);
  if (!meta || meta.paused) return;
  clearTimer(key);
  if (meta.startedAt !== null) {
    meta.remainingMs = Math.max(0, meta.remainingMs - (performance.now() - meta.startedAt));
  }
  meta.startedAt = null;
  meta.paused = true;
}

function resumeToast(toast: ToastEntry) {
  if (hoveredKey.value === toast.key) hoveredKey.value = null;
  const meta = metas.get(toast.key);
  if (!meta) return;
  meta.paused = false;
  scheduleToast(toast);
}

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
  },
  { deep: true, immediate: true },
);

onUnmounted(() => {
  for (const [k] of metas) {
    clearTimer(k);
  }
  metas.clear();
});
</script>

<template>
  <section
    v-if="store.screen === 'playing' && store.toastQueue.length > 0"
    class="toast-stack"
    data-testid="toast-stack"
    aria-live="polite"
  >
    <article
      v-for="toast in store.toastQueue"
      :key="toast.key"
      class="toast-card"
      :class="[`kind-${toast.kind}`, { paused: hoveredKey === toast.key }]"
      :data-testid="getTestId(toast)"
      :data-toast-id="toast.id ?? ''"
      :data-paused="hoveredKey === toast.key ? 'true' : 'false'"
      role="status"
      tabindex="0"
      @mouseenter="pauseToast(toast.key)"
      @mouseleave="resumeToast(toast)"
      @focusin="pauseToast(toast.key)"
      @focusout="resumeToast(toast)"
      @click="onCardClick(toast)"
    >
      <img v-if="toast.icon" :src="toast.icon" :alt="toast.title" class="toast-icon" />
      <span v-else-if="toast.kind === 'file'" class="toast-glyph" aria-hidden="true">📄</span>
      <span v-else class="toast-glyph" aria-hidden="true">◆</span>

      <div class="toast-copy">
        <strong class="toast-title">
          {{ toast.kind === 'item' ? '获得：' : toast.kind === 'file' ? '收录：' : '' }}{{ toast.title }}
          <span v-if="toast.count && toast.count > 1">×{{ toast.count }}</span>
        </strong>
        <small v-if="toast.detail" class="toast-detail">{{ toast.detail }}</small>
      </div>

      <button
        type="button"
        class="toast-close"
        aria-label="关闭提示"
        @click.stop="dismiss(toast.key)"
      >
        ×
      </button>
    </article>
  </section>
</template>
