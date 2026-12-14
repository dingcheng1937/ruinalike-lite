<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useGameStore } from '@core/stores/game';

const store = useGameStore();
const open = computed(() => Boolean(store.backlogOpen && store.screen === 'playing'));
const query = ref('');
const filterLocation = ref('all');

watch(open, (val) => {
  if (!val) {
    query.value = '';
    filterLocation.value = 'all';
  }
});

const locationOptions = computed(() => {
  const map = new Map<string, string>();
  for (const entry of store.log) {
    if (!map.has(entry.locationId)) map.set(entry.locationId, entry.locationName);
  }
  return [...map.entries()].map(([id, name]) => ({ id, name }));
});

const filteredLog = computed(() => {
  const q = query.value.trim().toLowerCase();
  return store.log.filter((entry) => {
    if (filterLocation.value !== 'all' && entry.locationId !== filterLocation.value) return false;
    if (!q) return true;
    return (
      entry.text.toLowerCase().includes(q) ||
      entry.speakerName.toLowerCase().includes(q) ||
      entry.locationName.toLowerCase().includes(q)
    );
  });
});

function close() {
  store.backlogOpen = false;
}
</script>

<template>
  <div v-if="open" class="modal-backdrop" data-testid="backlog-backdrop" @click.self="close">
    <section
      class="backlog-modal"
      data-testid="backlog-modal"
      role="dialog"
      aria-modal="true"
      aria-label="叙事对话回顾"
    >
      <header class="modal-head">
        <div>
          <span class="modal-eyebrow">NARRATIVE BACKLOG</span>
          <h3 class="modal-title">对话与事件回顾（{{ filteredLog.length }} / {{ store.log.length }}）</h3>
        </div>
        <button type="button" class="btn-mini" data-testid="backlog-close" @click="close">关闭 (Esc)</button>
      </header>

      <div class="backlog-filters">
        <input
          v-model="query"
          type="text"
          class="backlog-search"
          data-testid="backlog-search"
          placeholder="搜索对话关键字或发言人…"
        />
        <select v-model="filterLocation" class="backlog-loc-select" data-testid="backlog-loc-filter">
          <option value="all">全部房间</option>
          <option v-for="loc in locationOptions" :key="loc.id" :value="loc.id">{{ loc.name }}</option>
        </select>
      </div>

      <div class="backlog-entries">
        <article v-for="entry in filteredLog" :key="entry.id" class="hud-log-entry">
          <div class="hud-log-meta">
            <span class="hud-log-speaker">{{ entry.speakerName }}</span>
            <span class="hud-log-loc">{{ entry.locationName }}</span>
          </div>
          <p class="hud-log-text">{{ entry.text }}</p>
        </article>
        <p v-if="filteredLog.length === 0" class="files-empty">暂无匹配的对话记录。</p>
      </div>
    </section>
  </div>
</template>
