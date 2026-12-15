<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useGameStore } from '@core/stores/game';

const store = useGameStore();

const open = computed(() => Boolean(store.inventoryOpen && store.screen === 'playing'));
const ownedItems = computed(() => store.ownedItems);
const combines = computed(() => store.bundle.items.combines ?? []);

const selectedId = ref('');
const combiningSourceId = ref('');
const feedbackMsg = ref('');

watch(open, (val) => {
  feedbackMsg.value = '';
  combiningSourceId.value = '';
  if (val) {
    const preferred = store.inventorySelectedId;
    selectedId.value =
      preferred && ownedItems.value.some((i) => i.id === preferred)
        ? preferred
        : (ownedItems.value[0]?.id ?? '');
    if (selectedId.value) {
      store.markItemRead(selectedId.value);
    }
  }
});

const selectedItem = computed(
  () => ownedItems.value.find((i) => i.id === selectedId.value) ?? ownedItems.value[0] ?? null,
);
const canCombineAny = computed(() => combines.value.length > 0 && ownedItems.value.length >= 2);
const combinablePartners = computed(() => {
  const map = new Map<string, string[]>();
  for (const recipe of store.readyCombines) {
    const [a, b] = recipe.inputs;
    const nameA = store.bundle.items.items[a]?.name ?? a;
    const nameB = store.bundle.items.items[b]?.name ?? b;
    map.set(a, [...(map.get(a) ?? []), nameB]);
    map.set(b, [...(map.get(b) ?? []), nameA]);
  }
  return map;
});

function closeDrawer() {
  store.inventoryOpen = false;
  store.inventorySelectedId = '';
  combiningSourceId.value = '';
  feedbackMsg.value = '';
}

function selectItem(id: string) {
  store.markItemRead(id);
  if (combiningSourceId.value) {
    if (combiningSourceId.value === id) {
      combiningSourceId.value = '';
      feedbackMsg.value = '已取消组合选择。';
      return;
    }
    const a = combiningSourceId.value;
    const b = id;
    const recipe = combines.value.find(
      (r) => (r.inputs[0] === a && r.inputs[1] === b) || (r.inputs[0] === b && r.inputs[1] === a),
    );
    combiningSourceId.value = '';
    if (recipe) {
      void store.triggerCombine(recipe);
      return;
    }
    feedbackMsg.value = '这两件物品之间没有合适的接口，无法组合。';
    selectedId.value = id;
    return;
  }
  feedbackMsg.value = '';
  selectedId.value = id;
}

function startCombine() {
  if (!selectedItem.value) return;
  feedbackMsg.value = `请选择要与【${selectedItem.value.name}】组合的另一件物品。`;
  combiningSourceId.value = selectedItem.value.id;
}

function onKeyDown(e: KeyboardEvent) {
  if (open.value && e.key === 'Escape') {
    e.preventDefault();
    closeDrawer();
  }
}

onMounted(() => window.addEventListener('keydown', onKeyDown));
onUnmounted(() => window.removeEventListener('keydown', onKeyDown));
</script>

<template>
  <div v-if="open" class="modal-backdrop" data-testid="field-inv-backdrop" @click.self="closeDrawer">
    <section
      class="field-inv-drawer"
      data-testid="field-inventory-drawer"
      role="dialog"
      aria-modal="true"
      aria-label="随身证物箱"
    >
      <header class="modal-head">
        <div>
          <span class="modal-eyebrow">EVIDENCE CASE</span>
          <h3 class="modal-title">随身证物与组合（{{ ownedItems.length }} 件）</h3>
        </div>
        <button type="button" class="btn-mini" data-testid="inv-close-btn" @click="closeDrawer">关闭 (Esc)</button>
      </header>

      <div v-if="ownedItems.length" class="field-inv-grid">
        <button
          v-for="item in ownedItems"
          :key="item.id"
          type="button"
          class="field-inv-slot"
          :class="{
            selected: selectedItem?.id === item.id,
            combining: combiningSourceId === item.id,
          }"
          :data-testid="`inv-item-${item.id}`"
          @click="selectItem(item.id)"
        >
          <img v-if="item.icon" :src="item.icon" :alt="item.name" class="field-inv-icon" />
          <span v-else class="field-inv-icon-fallback">◆</span>
          <span class="field-inv-name">{{ item.name }}</span>
          <span
            v-if="combinablePartners.has(item.id)"
            class="field-inv-combinable"
            :data-testid="`inv-combinable-${item.id}`"
          >
            ✦ 可合成
          </span>
          <span v-if="item.exhausted" class="field-inv-exhausted" :data-testid="`inv-exhausted-${item.id}`">✓ 已用尽</span>
          <span v-if="item.amount > 1" class="field-inv-qty">×{{ item.amount }}</span>
        </button>
      </div>
      <p v-else class="field-inv-empty">当前尚未搜集任何证物或关键道具。</p>

      <div v-if="selectedItem" class="field-inv-detail">
        <div class="field-inv-detail-text">
          <strong>
            {{ selectedItem.name }}
            <span v-if="selectedItem.exhausted" class="field-inv-exhausted-inline">（已用尽 · 可丢弃）</span>
          </strong>
          <p>{{ selectedItem.description }}</p>
          <p v-if="combinablePartners.has(selectedItem.id)" class="field-inv-combine-hint">
            ✦ 可与【{{ combinablePartners.get(selectedItem.id)?.join('、') }}】调配合成
          </p>
        </div>
        <div class="field-inv-detail-actions">
          <button
            v-if="selectedItem.canUse && !combiningSourceId"
            type="button"
            class="btn-primary"
            data-testid="inv-use-btn"
            :disabled="store.busy"
            @click="void store.useItem(selectedItem.id)"
          >
            使用
          </button>
          <button
            v-if="canCombineAny && !combiningSourceId"
            type="button"
            class="btn-primary"
            data-testid="inv-combine-btn"
            :disabled="store.busy"
            @click="startCombine"
          >
            选择组合…
          </button>
          <button
            v-else-if="combiningSourceId"
            type="button"
            class="btn-secondary"
            @click="combiningSourceId = ''; feedbackMsg = ''"
          >
            取消组合
          </button>
          <button
            v-if="selectedItem.canDiscard && !combiningSourceId"
            type="button"
            class="btn-secondary"
            data-testid="inv-discard-btn"
            :disabled="store.busy"
            @click="store.discardItem(selectedItem.id); feedbackMsg = ''"
          >
            丢弃
          </button>
        </div>
      </div>

      <p v-if="feedbackMsg" class="field-inv-feedback" data-testid="inv-feedback" role="status">{{ feedbackMsg }}</p>
    </section>
  </div>
</template>

<style scoped>
.field-inv-drawer {
  width: min(540px, 94vw);
  max-height: 90vh;
  overflow-y: auto;
  padding: 20px 22px;
  border-radius: 12px;
  background: var(--bg-panel);
  border: 1px solid var(--border-strong);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.8);
}

.field-inv-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
  gap: 8px;
}

.field-inv-slot {
  padding: 10px 8px;
  border-radius: 8px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-card);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.field-inv-slot.selected {
  border-color: var(--accent-amber);
  background: rgba(244, 203, 114, 0.1);
}

.field-inv-slot.combining {
  border-color: var(--accent-cyan);
  background: rgba(111, 227, 242, 0.12);
}

.field-inv-icon {
  width: 32px;
  height: 32px;
  object-fit: contain;
}

.field-inv-detail {
  margin-top: 14px;
  padding: 12px;
  border-radius: 8px;
  background: var(--bg-card);
  border: 1px solid var(--border-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.field-inv-detail-text p {
  margin: 4px 0 0;
  font-size: 12.5px;
  color: var(--text-muted);
  line-height: 1.5;
}

.field-inv-feedback {
  margin: 10px 0 0;
  font-size: 12.5px;
  color: var(--accent-cyan);
}

.field-inv-detail-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  flex-shrink: 0;
}

.field-inv-exhausted {
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(110, 231, 168, 0.16);
  color: var(--accent-emerald);
  font-size: 10px;
  font-weight: 700;
}

.field-inv-exhausted-inline {
  font-size: 11.5px;
  color: var(--accent-emerald);
  font-weight: 600;
}

.field-inv-combinable {
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(244, 203, 114, 0.16);
  border: 1px solid rgba(244, 203, 114, 0.45);
  color: var(--accent-amber);
  font-size: 10px;
  font-weight: 700;
}

.field-inv-combine-hint {
  margin-top: 6px !important;
  color: var(--accent-amber) !important;
  font-weight: 600;
}
</style>
