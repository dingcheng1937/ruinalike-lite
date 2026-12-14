<script setup lang="ts">
import { computed } from 'vue';
import { useGameStore } from '@core/stores/game';

const store = useGameStore();
const open = computed(() => Boolean(store.questLogOpen && store.screen === 'playing'));

function close() {
  store.questLogOpen = false;
}
</script>

<template>
  <div v-if="open" class="modal-backdrop" data-testid="quest-log-backdrop" @click.self="close">
    <section
      class="quest-log-modal"
      data-testid="quest-log-modal"
      role="dialog"
      aria-modal="true"
      aria-label="任务日志"
    >
      <header class="modal-head">
        <div>
          <span class="modal-eyebrow">MISSION OBJECTIVES</span>
          <h3 class="modal-title">任务与阶段目标</h3>
        </div>
        <button type="button" class="btn-mini" data-testid="quest-log-close" @click="close">关闭 (Esc)</button>
      </header>

      <div class="quest-log-list">
        <article
          v-for="q in store.questEntries"
          :key="q.id"
          class="quest-card"
          :class="{ completed: q.completed, unstarted: !q.started }"
        >
          <div class="quest-card-head">
            <strong>{{ q.title }}</strong>
            <span class="quest-status-pill" :class="{ done: q.completed }">
              {{ q.completed ? '已完成' : q.started ? '进行中' : '未开始' }}
            </span>
          </div>
          <p class="quest-card-desc">{{ q.description }}</p>

          <ul class="quest-obj-list">
            <li
              v-for="obj in q.objectives"
              :key="obj.id"
              class="quest-obj-item"
              :class="{ done: obj.completed, active: obj.started && !obj.completed }"
            >
              <span class="quest-obj-mark">{{ obj.completed ? '✓' : obj.started ? '▸' : '○' }}</span>
              <span>{{ obj.description }}</span>
            </li>
          </ul>
        </article>
      </div>
    </section>
  </div>
</template>
