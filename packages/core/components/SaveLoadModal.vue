<script setup lang="ts">
import { computed } from 'vue';
import { SAVE_SLOTS } from '@core/engine/save';
import { useGameStore } from '@core/stores/game';

const store = useGameStore();
const mode = computed(() => store.saveModalMode);

const slotLabels: Record<string, string> = {
  auto: '自动存档',
  'slot-1': '存档槽位 1',
  'slot-2': '存档槽位 2',
  'slot-3': '存档槽位 3',
};

function close() {
  store.saveModalMode = null;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('zh-CN', { hour12: false });
  } catch {
    return iso;
  }
}

function formatDuration(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function onSave(slotId: string) {
  store.saveToSlot(slotId);
}

function onLoad(slotId: string) {
  store.loadFromSlot(slotId);
}
</script>

<template>
  <div v-if="mode" class="modal-backdrop" data-testid="save-load-backdrop" @click.self="close">
    <section class="save-load-modal" data-testid="save-load-modal" role="dialog" aria-modal="true" aria-label="存档与读档">
      <header class="modal-head">
        <div>
          <span class="modal-eyebrow">LOCAL ARCHIVE</span>
          <h3 class="modal-title">{{ mode === 'save' ? '保存当前进度' : '读取本地存档' }}</h3>
        </div>
        <button type="button" class="btn-mini" data-testid="save-modal-close" @click="close">关闭 (Esc)</button>
      </header>

      <div class="save-slots-list">
        <div
          v-for="slotId in SAVE_SLOTS"
          :key="slotId"
          class="save-slot-row"
          :data-testid="`save-row-${slotId}`"
        >
          <div class="save-slot-info">
            <strong>{{ slotLabels[slotId] }}</strong>
            <template v-if="store.saveSlots[slotId]">
              <span class="save-slot-meta">
                <template v-if="store.saveSlots[slotId]?.floorLabel">[{{ store.saveSlots[slotId]?.floorLabel }}] </template>{{ store.saveSlots[slotId]?.locationName }}
              </span>
              <div class="save-slot-chips">
                <span v-if="store.saveSlots[slotId]?.playTimeSec !== undefined" class="save-slot-chip">
                  用时 {{ formatDuration(store.saveSlots[slotId]!.playTimeSec!) }}
                </span>
                <span v-if="store.saveSlots[slotId]?.statusSummary" class="save-slot-chip">
                  {{ store.saveSlots[slotId]?.statusSummary }}
                </span>
                <span class="save-slot-chip progress">
                  进度：{{ store.saveSlots[slotId]?.progressSummary ?? store.saveSlots[slotId]?.summary }}
                </span>
              </div>
              <span v-if="store.saveSlots[slotId]?.questSummary" class="save-slot-quest">
                目标：{{ store.saveSlots[slotId]?.questSummary }}
              </span>
              <small class="save-slot-time">{{ formatTime(store.saveSlots[slotId]!.savedAt) }}</small>
            </template>
            <span v-else class="save-slot-empty">空槽位</span>
          </div>

          <div class="save-slot-actions">
            <button
              v-if="mode === 'save' && slotId !== 'auto'"
              type="button"
              class="btn-primary"
              :data-testid="`save-slot-${slotId}`"
              @click="onSave(slotId)"
            >
              覆盖保存
            </button>
            <button
              v-if="store.saveSlots[slotId]"
              type="button"
              class="btn-secondary"
              :data-testid="`load-slot-${slotId}`"
              @click="onLoad(slotId)"
            >
              读取
            </button>
            <button
              v-if="store.saveSlots[slotId]"
              type="button"
              class="btn-mini"
              :data-testid="`delete-slot-${slotId}`"
              @click="store.removeSaveSlot(slotId)"
            >
              删除
            </button>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
