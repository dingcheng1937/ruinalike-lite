<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { resolveAsset, useGameStore } from '@core/stores/game';

const store = useGameStore();
const open = computed(() => Boolean(store.filesOpen && store.screen === 'playing'));
const entries = computed(() => store.unlockedFileEntries);
const pageIdx = ref(0);

const CATEGORY_LABELS: Record<string, string> = {
  clue: '关键线索',
  memo: '警员备忘',
  manual: '执勤手册',
  map_note: '路线便条',
};

const activeEntry = computed(
  () => entries.value.find((e) => e.id === store.selectedFileId) ?? entries.value[0] ?? null,
);

const activePage = computed(() => activeEntry.value?.pages[pageIdx.value] ?? null);

watch(open, (val) => {
  if (val) {
    pageIdx.value = 0;
    if (activeEntry.value) {
      store.selectedFileId = activeEntry.value.id;
      store.markFileRead(activeEntry.value.id);
    }
  }
});

watch(
  () => store.selectedFileId,
  (id) => {
    pageIdx.value = 0;
    if (id) store.markFileRead(id);
  },
);

function selectFile(id: string) {
  store.selectedFileId = id;
  store.markFileRead(id);
}

function close() {
  store.filesOpen = false;
}
</script>

<template>
  <div v-if="open" class="modal-backdrop" data-testid="files-modal-backdrop" @click.self="close">
    <section
      class="files-modal"
      data-testid="files-modal"
      role="dialog"
      aria-modal="true"
      aria-label="档案与线索手册"
    >
      <header class="modal-head">
        <div>
          <span class="modal-eyebrow">FILES & CLUES</span>
          <h3 class="modal-title">档案线索册（{{ entries.length }} 份）</h3>
        </div>
        <button type="button" class="btn-mini" data-testid="files-close-btn" @click="close">关闭 (Esc)</button>
      </header>

      <div v-if="entries.length > 0" class="files-layout">
        <aside class="files-list">
          <button
            v-for="entry in entries"
            :key="entry.id"
            type="button"
            class="files-list-item"
            :class="{ active: activeEntry?.id === entry.id }"
            :data-testid="`file-item-${entry.id}`"
            @click="selectFile(entry.id)"
          >
            <div class="files-list-top">
              <span class="files-cat">{{ CATEGORY_LABELS[entry.category ?? 'clue'] ?? '档案' }}</span>
              <span v-if="entry.unread" class="files-unread-dot" aria-label="未读">NEW</span>
            </div>
            <strong>{{ entry.title }}</strong>
            <small v-if="entry.locationHint">{{ entry.locationHint }}</small>
          </button>
        </aside>

        <article v-if="activeEntry && activePage" class="files-reader">
          <div class="files-reader-head">
            <div>
              <h4>{{ activeEntry.title }}</h4>
              <p v-if="activeEntry.subtitle" class="files-subtitle">{{ activeEntry.subtitle }}</p>
            </div>
            <span class="files-page-indicator">
              第 {{ pageIdx + 1 }} / {{ activeEntry.pages.length }} 页
            </span>
          </div>

          <h5 v-if="activePage.heading" class="files-page-heading">{{ activePage.heading }}</h5>
          <p class="files-page-body">{{ activePage.body }}</p>

          <img
            v-if="activePage.diagram"
            :src="resolveAsset(activePage.diagram)"
            :alt="activePage.heading ?? activeEntry.title"
            class="files-diagram-img"
            data-testid="files-diagram-img"
          />

          <footer v-if="activeEntry.pages.length > 1" class="files-pager">
            <button
              type="button"
              class="btn-mini"
              data-testid="files-prev-page"
              :disabled="pageIdx === 0"
              @click="pageIdx = Math.max(0, pageIdx - 1)"
            >
              ← 上一页
            </button>
            <button
              type="button"
              class="btn-mini"
              data-testid="files-next-page"
              :disabled="pageIdx >= activeEntry.pages.length - 1"
              @click="pageIdx = Math.min(activeEntry.pages.length - 1, pageIdx + 1)"
            >
              下一页 →
            </button>
          </footer>
        </article>
      </div>

      <p v-else class="files-empty">目前尚未收录任何文件或线索笔记。</p>
    </section>
  </div>
</template>
