<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue';
import { useGameStore } from '@core/stores/game';

const store = useGameStore();
const entry = computed(() =>
  store.screen === 'playing' ? (store.acquireQueue[0] ?? null) : null,
);

function onKeyDown(e: KeyboardEvent) {
  if (!entry.value) return;
  if (e.key === 'Escape' || e.key === 'Enter') {
    e.preventDefault();
    store.dismissAcquireModal(false);
  }
}

onMounted(() => window.addEventListener('keydown', onKeyDown));
onUnmounted(() => window.removeEventListener('keydown', onKeyDown));
</script>

<template>
  <div
    v-if="entry"
    class="modal-backdrop acquire-backdrop"
    data-testid="acquire-backdrop"
    @click.self="store.dismissAcquireModal(false)"
  >
    <section
      class="acquire-modal"
      :class="`kind-${entry.kind}`"
      data-testid="acquire-modal"
      :data-acquire-kind="entry.kind"
      :data-acquire-id="entry.id"
      role="dialog"
      aria-modal="true"
      :aria-label="entry.title"
    >
      <header class="acquire-head">
        <span class="acquire-badge">{{ entry.badge }}</span>
        <span v-if="store.acquireQueue.length > 1" class="acquire-queue-hint">
          待确认 {{ store.acquireQueue.length }} 项
        </span>
      </header>

      <div class="acquire-body">
        <div class="acquire-media">
          <img
            v-if="entry.image"
            :src="entry.image"
            :alt="entry.title"
            class="acquire-preview-img"
            :class="entry.kind === 'file' ? 'is-diagram' : 'is-icon'"
            data-testid="acquire-preview-img"
          />
          <div v-else class="acquire-doc-emblem" aria-hidden="true">
            <span>{{ entry.kind === 'file' ? 'FILE' : 'ITEM' }}</span>
          </div>
        </div>

        <div class="acquire-copy">
          <h3 class="acquire-title" data-testid="acquire-title">
            {{ entry.title }}
            <span v-if="entry.count && entry.count > 1" class="acquire-count">×{{ entry.count }}</span>
          </h3>
          <p v-if="entry.subtitle" class="acquire-subtitle">{{ entry.subtitle }}</p>
          <p class="acquire-desc">{{ entry.description }}</p>
        </div>
      </div>

      <footer class="acquire-actions">
        <button
          type="button"
          class="btn-secondary"
          data-testid="acquire-inspect-btn"
          @click="store.dismissAcquireModal(true)"
        >
          {{ entry.kind === 'item' ? '立即查看' : '立即阅读' }}
        </button>
        <button
          type="button"
          class="btn-primary"
          data-testid="acquire-confirm-btn"
          @click="store.dismissAcquireModal(false)"
        >
          {{ entry.kind === 'item' ? '收入证物箱' : '收进档案册' }}
        </button>
      </footer>
    </section>
  </div>
</template>
