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
  }
});

const selectedItem = computed(
  () => ownedItems.value.find((i) => i.id === selectedId.value) ?? ownedItems.value[0] ?? null,
);
const canCombineAny = computed(() => combines.value.length > 0 && ownedItems.value.length >= 2);

function closeDrawer() {
  store.inventoryOpen = false;
  store.inventorySelectedId = '';
  combiningSourceId.value = '';
  feedbackMsg.value = '';
}

function selectItem(id: string) {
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
          <span v-if="item.amount > 1" class="field-inv-qty">×{{ item.amount }}</span>
        </button>
      </div>
      <p v-else class="field-inv-empty">当前尚未搜集任何证物或关键道具。</p>

      <div v-if="selectedItem" class="field-inv-detail">
        <div class="field-inv-detail-text">
          <strong>{{ selectedItem.name }}</strong>
          <p>{{ selectedItem.description }}</p>
        </div>
        <div class="field-inv-detail-actions">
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
        </div>
      </div>

      <p v-if="feedbackMsg" class="field-inv-feedback" data-testid="inv-feedback" role="status">{{ feedbackMsg }}</p>
    </section>
  </div>
</template>
