<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { useGameStore } from '@core/stores/game';
import { AttacheCaseBoard, type CaseInstance } from '../../../shared/case/engine/case-board';
import { GRID_CASE_MODULE_ID } from '../hooks';
import CaseCanvas from '../../../shared/case/components/CaseCanvas.vue';

const store = useGameStore();
const board = shallowRef<AttacheCaseBoard>(new AttacheCaseBoard(store.bundle.gridCase));
const revision = ref(0);
const selectedUid = ref<string | null>(null);
const hoveredInst = ref<CaseInstance | null>(null);
const statusToast = ref('');

const picking = ref<{
  mode: 'board' | 'tray' | 'craft';
  uid: string;
  itemId: string;
  rotation: number;
  originX?: number;
  originY?: number;
  originRot?: number;
} | null>(null);

const isOpen = computed(() => store.activeInteraction?.channel === GRID_CASE_MODULE_ID);

function loadBoard() {
  board.value = AttacheCaseBoard.deserialize(
    store.getModuleState(GRID_CASE_MODULE_ID),
    store.bundle.gridCase,
  );
  board.value.syncFromExploreInventory(store.inventory);
  revision.value += 1;
}

function saveBoard() {
  store.setModuleState(GRID_CASE_MODULE_ID, board.value.serialize());
  revision.value += 1;
}

watch(isOpen, (open) => {
  if (open) {
    loadBoard();
    picking.value = null;
    selectedUid.value = null;
    statusToast.value = '';
  }
});

const weaponMods = computed(() => {
  void revision.value;
  return board.value.computeWeaponMods();
});

const beltLabels = computed(() => {
  void revision.value;
  return board.value.beltLinks().map(link => link.label);
});

const recipes = computed(() => {
  void revision.value;
  return board.value.listRecipes(true);
});

const inspectedDef = computed(() => {
  const uid = selectedUid.value;
  const inst =
    (uid &&
      (board.value.placed.find((p) => p.uid === uid) ??
        board.value.tray.find((t) => t.uid === uid))) ||
    hoveredInst.value;
  if (!inst) return null;
  return {
    inst,
    def: board.value.getDef(inst.id),
  };
});

function pickBoardItem(inst: CaseInstance) {
  if (picking.value) return;
  const originX = inst.x;
  const originY = inst.y;
  const originRot = inst.rotation;
  hoveredInst.value = null;
  picking.value = {
    mode: 'board',
    uid: inst.uid,
    itemId: inst.id,
    rotation: originRot,
    originX,
    originY,
    originRot,
  };
  revision.value += 1;
  statusToast.value = '点击手提箱空位落格，按 R 或右键旋转，Esc 放回原位';
}

function pickTrayItem(inst: CaseInstance) {
  if (picking.value) return;
  picking.value = {
    mode: 'tray',
    uid: inst.uid,
    itemId: inst.id,
    rotation: 0,
  };
  selectedUid.value = inst.uid;
  statusToast.value = '点击手提箱格子放置，按 R 或右键旋转';
}

function placeAt(x: number, y: number) {
  const p = picking.value;
  if (!p) return;
  if (p.mode === 'craft') {
    const txRecipe = board.value.craftTx.pending?.recipe;
    const res = board.value.commitCraftToBoard(x, y, p.rotation);
    if (!res.ok) {
      statusToast.value = res.reason ?? '此处无法放置';
      return;
    }
    if (txRecipe?.syncExplore) {
      for (const ing of txRecipe.ingredients) {
        const ingDef = board.value.getDef(ing);
        if (ingDef?.exploreItemId) store.removeItemDirect(ingDef.exploreItemId, 1);
      }
      const resDef = board.value.getDef(txRecipe.resultId);
      if (resDef?.exploreItemId) {
        store.addItemDirect(resDef.exploreItemId, 1);
      }
    }
    board.value.acknowledgeInventory(store.inventory);
    picking.value = null;
    saveBoard();
    statusToast.value = `合成完成并装入【${board.value.getDef(p.itemId)?.name ?? p.itemId}】`;
    return;
  }

  const res = p.mode === 'board' ? board.value.moveOnBoard(p.uid, x, y, p.rotation)
    : board.value.placeFromTray(p.uid, x, y, p.rotation);
  if (!res.ok) {
    statusToast.value = res.reason ?? '此处无法放置';
    return;
  }
  picking.value = null;
  selectedUid.value = res.uid ?? null;
  saveBoard();
  statusToast.value = '已调整位置';
}

function cancelPick() {
  const p = picking.value;
  if (!p) return;
  if (p.mode === 'craft') {
    board.value.rollbackCraft();
    picking.value = null;
    saveBoard();
    statusToast.value = '已取消合成并无损回滚材料';
    return;
  }
  statusToast.value = '已取消，布局未改变';
  picking.value = null;
  saveBoard();
}

function rotateCurrent() {
  if (picking.value) {
    picking.value = { ...picking.value, rotation: (picking.value.rotation + 1) % 4 };
    revision.value += 1;
    return;
  }
  if (selectedUid.value) {
    const res = board.value.rotateOnBoard(selectedUid.value);
    if (!res.ok) {
      statusToast.value = res.reason ?? '原地旋转空间不足，请先拿起再旋转';
      return;
    }
    saveBoard();
    statusToast.value = '已顺时针旋转 90°';
  }
}

function moveSelectedToTray() {
  if (!selectedUid.value || (picking.value && picking.value.mode !== 'board')) return;
  const item = board.value.placed.find(p => p.uid === selectedUid.value);
  if (item && board.value.getDef(item.id)?.weaponId && board.value.getPlacedWeapons().length === 1) {
    statusToast.value = '至少保留一把枪在箱内';
    return;
  }
  picking.value = null;
  const res = board.value.moveToTray(selectedUid.value);
  if (res.ok) {
    saveBoard();
    statusToast.value = '已移至待整理托盘';
  }
}

function startCraft(recipeId: string) {
  if (picking.value) return;
  const res = board.value.beginCraft(recipeId);
  if (!res.ok || !res.recipe) {
    statusToast.value = res.reason ?? '无法开始合成';
    return;
  }
  picking.value = {
    mode: 'craft',
    uid: '__craft__',
    itemId: res.recipe.resultId,
    rotation: 0,
  };
  revision.value += 1;
  statusToast.value = `已预扣原料，点击手提箱落格完成合成（Esc 取消回滚）`;
}

function useMedicalInst(inst: CaseInstance) {
  const def = board.value.getDef(inst.id);
  if (!def?.healAmount) return;
  if (picking.value) return;
  const curHp = store.getFlagNumber('status.hp');
  const maxHp = store.bundle.combat?.runDefaults.maxHp ?? 100;
  if (curHp >= maxHp) {
    statusToast.value = '当前体力已满，无需使用医疗补给';
    return;
  }
  if (def.exploreItemId) {
    store.removeItemDirect(def.exploreItemId, 1);
  }
  if (def.exploreItemId) board.value.syncFromExploreInventory(store.inventory);
  else board.value.removeItemById(inst.id, 1);
  const nextHp = Math.min(maxHp, curHp + def.healAmount);
  store.setFlagValue('status.hp', nextHp);
  store.triggerFlash('amber');
  saveBoard();
  statusToast.value = `使用了【${def.name}】，体力恢复至 ${nextHp}/${maxHp}`;
}

function undoLayout() {
  if (picking.value) cancelPick();
  if (board.value.undo()) {
    saveBoard();
    statusToast.value = '已撤销上一步布局';
  }
}

function redoLayout() {
  if (picking.value) cancelPick();
  if (board.value.redo()) {
    saveBoard();
    statusToast.value = '已重做布局';
  }
}

function closeModal() {
  if (picking.value) {
    cancelPick();
  }
  saveBoard();
  store.resolveModuleInteraction({ closed: true });
}

function onKeyDown(e: KeyboardEvent) {
  if (!isOpen.value || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'KeyB') {
    e.preventDefault();
    closeModal();
  } else if (e.code === 'KeyR') {
    e.preventDefault();
    rotateCurrent();
  } else if (e.code === 'Escape') {
    e.preventDefault();
    if (picking.value) {
      cancelPick();
    } else {
      closeModal();
    }
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="isOpen"
      class="grid-case-backdrop"
      data-testid="grid-case-modal"
      @click.self="closeModal"
    >
      <section class="grid-case-dialog" aria-label="战术手提箱">
        <header class="grid-case-header">
          <div>
            <span class="grid-case-eyebrow">TACTICAL ATTACHE CASE</span>
            <h3>战术手提箱整理与改装</h3>
          </div>
          <div class="grid-case-header-actions">
            <button
              type="button"
              class="btn-mini"
              :disabled="!board.history.canUndo()"
              data-testid="grid-case-undo"
              @click="undoLayout"
            >
              撤销
            </button>
            <button
              type="button"
              class="btn-mini"
              :disabled="!board.history.canRedo()"
              data-testid="grid-case-redo"
              @click="redoLayout"
            >
              重做
            </button>
            <button
              type="button"
              class="btn-mini"
              data-testid="grid-case-rotate"
              @click="rotateCurrent"
            >
              旋转 90° (R)
            </button>
            <button
              type="button"
              class="btn-mini primary"
              data-testid="grid-case-close"
              @click="closeModal"
            >
              完成整备 (Esc)
            </button>
          </div>
        </header>

        <div class="grid-case-body">
          <div class="grid-case-left">
            <CaseCanvas
              :board="board"
              :belt="board.beltRows > 0"
              :revision="revision"
              :picking="picking"
              :selected-uid="selectedUid"
              @pick-board-item="pickBoardItem"
              @select-item="(uid) => (selectedUid = uid)"
              @place-at="placeAt"
              @rotate-request="rotateCurrent"
              @cancel-pick="cancelPick"
              @hover-item="(inst) => (hoveredInst = inst)"
            />
            <div class="grid-case-status-bar">
              <span>
                拖动或点选移位 · 右键旋转 · Esc 取消<br />
                已用 {{ board.getOccupiedCount() }} 格 · 已解锁 {{ board.getUnlockedCount() }} /
                {{ board.cols * board.rows }} 格（拾取腰包等道具可继续扩容）
              </span>
              <span v-if="hoveredInst" class="grid-case-hover-name">
                {{ board.getDef(hoveredInst.id)?.name }} · {{ board.getDef(hoveredInst.id)?.description }}
              </span>
              <span v-if="statusToast" class="grid-case-toast">{{ statusToast }}</span>
            </div>
          </div>

          <aside class="grid-case-right">
            <div class="grid-case-panel">
              <h4>待整理物品 / 随身补给 ({{ board.tray.length }})</h4>
              <div class="grid-case-tray">
                <div
                  v-for="inst in board.tray"
                  :key="inst.uid"
                  class="grid-case-tray-item"
                  :data-testid="`grid-case-tray-${inst.id}`"
                >
                  <button
                    type="button"
                    class="btn-mini"
                    @click="pickTrayItem(inst)"
                  >
                    拿起 {{ board.getDef(inst.id)?.name ?? inst.id }}
                  </button>
                  <button
                    v-if="board.getDef(inst.id)?.healAmount"
                    type="button"
                    class="btn-mini primary"
                    :disabled="Boolean(picking)"
                    @click="useMedicalInst(inst)"
                  >
                    服用
                  </button>
                </div>
                <p v-if="board.tray.length === 0" class="grid-case-muted">暂存区空空如也。</p>
              </div>
              <button
                v-if="selectedUid && board.placed.some((p) => p.uid === selectedUid)"
                type="button"
                class="btn-mini"
                style="margin-top: 6px"
                @click="moveSelectedToTray"
              >
                将选中物品移回托盘
              </button>
            </div>

            <div v-if="board.beltRows" class="grid-case-panel">
              <h4>战斗腰带 · 金框内可用</h4>
              <div class="grid-case-mods">
                <div>武器、药品和配件需完整放入金框。下方只作储存。</div>
                <div class="grid-case-hover-name">{{ beltLabels.join(' · ') || '暂无生效配件 · 把星标对准腰带上的武器' }}</div>
              </div>
            </div>
            <div v-else class="grid-case-panel">
              <h4>邻接改装增益（★ 接线生效）</h4>
              <div class="grid-case-mods">
                <div class="grid-case-hover-name">{{ [...weaponMods.pistol.activeLabels, ...weaponMods.shotgun.activeLabels].join(' · ') || '旋转配件，让 ★ 落在对应枪械上' }}</div>
                <div>
                  <strong>手枪：</strong>
                  <span>弹容 +{{ weaponMods.pistol.magBonus }} · 散布 ×{{ weaponMods.pistol.spreadMult.toFixed(2) }} · </span>
                  <span>缩圈 ×{{ weaponMods.pistol.focusTimeMult.toFixed(2) }}</span> ·
                  <span>换弹 ×{{ weaponMods.pistol.reloadTimeMult.toFixed(2) }}</span> ·
                  <span>伤害 ×{{ weaponMods.pistol.dmgMult.toFixed(2) }}</span>
                </div>
                <div>
                  <strong>霰弹：</strong>
                  <span>散布 ×{{ weaponMods.shotgun.spreadMult.toFixed(2) }}</span> ·
                  <span>换弹 ×{{ weaponMods.shotgun.reloadTimeMult.toFixed(2) }}</span> ·
                  <span>伤害 ×{{ weaponMods.shotgun.dmgMult.toFixed(2) }}</span>
                </div>
              </div>
            </div>

            <div class="grid-case-panel">
              <h4>现场调配 / 合成</h4>
              <div class="grid-case-recipes">
                <div
                  v-for="r in recipes"
                  :key="r.id"
                  class="grid-case-recipe-row"
                >
                  <div>
                    <strong>{{ r.label ?? board.getDef(r.resultId)?.name ?? r.resultId }}</strong>
                    <div class="grid-case-muted">
                      原料：{{ r.ingredients.map((id) => board.getDef(id)?.name ?? id).join(' + ') }}
                      <span :class="r.canCraft ? 'grid-case-ready' : 'grid-case-short'">
                        · {{ r.canCraft ? '材料齐全，可合成' : '材料不足' }}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    class="btn-mini"
                    :class="{ primary: r.canCraft }"
                    :disabled="!r.canCraft || Boolean(picking)"
                    :data-testid="`grid-case-craft-${r.id}`"
                    @click="startCraft(r.id)"
                  >
                    合成
                  </button>
                </div>
                <p v-if="recipes.length === 0" class="grid-case-muted">此关卡未配置合成配方。</p>
              </div>
            </div>

            <div v-if="inspectedDef?.def" class="grid-case-panel">
              <h4>{{ inspectedDef.def.name }}</h4>
              <p class="grid-case-muted">{{ inspectedDef.def.description }}</p>
            </div>
          </aside>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.grid-case-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgba(5, 8, 13, 0.84);
  backdrop-filter: blur(4px);
  display: grid;
  place-items: center;
  padding: 16px;
}

.grid-case-dialog {
  width: min(980px, 96vw);
  max-height: 92vh;
  overflow: auto;
  background: #0d121b;
  border: 1px solid rgba(244, 203, 114, 0.4);
  border-radius: 10px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.grid-case-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  border-bottom: 1px solid rgba(148, 173, 214, 0.2);
  padding-bottom: 10px;
}

.grid-case-eyebrow {
  font-size: calc(10px * var(--ui-scale, 1));
  letter-spacing: 0.14em;
  color: var(--accent-cyan);
}

.grid-case-header h3 {
  margin: 2px 0 0;
  font-size: calc(17px * var(--ui-scale, 1));
}

.grid-case-header-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.grid-case-body {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 16px;
  align-items: start;
}

@media (max-width: 820px) {
  .grid-case-body {
    grid-template-columns: 1fr;
  }
}

.grid-case-left {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.grid-case-canvas {
  border-radius: 6px;
  cursor: crosshair;
}

.grid-case-status-bar {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: calc(12px * var(--ui-scale, 1));
  color: var(--text-muted);
}

.grid-case-toast {
  color: var(--accent-amber);
}

.grid-case-hover-name {
  color: var(--accent-cyan);
}

.grid-case-ready {
  color: var(--accent-emerald);
}

.grid-case-short {
  color: var(--text-muted);
}

.grid-case-right {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.grid-case-panel {
  background: rgba(19, 26, 40, 0.9);
  border: 1px solid rgba(148, 173, 214, 0.18);
  border-radius: 8px;
  padding: 10px 12px;
}

.grid-case-panel h4 {
  margin: 0 0 6px;
  font-size: calc(13px * var(--ui-scale, 1));
  color: var(--accent-amber);
}

.grid-case-tray {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.grid-case-tray-item {
  display: flex;
  gap: 4px;
}

.grid-case-mods {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: calc(12px * var(--ui-scale, 1));
}

.grid-case-recipes {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.grid-case-recipe-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: calc(12px * var(--ui-scale, 1));
}

.grid-case-muted {
  margin: 2px 0 0;
  font-size: calc(11px * var(--ui-scale, 1));
  color: var(--text-muted);
}
.grid-case-left { position: sticky; top: 0; }
.grid-case-status-bar { max-width: 420px; }
.grid-case-right { min-width: 0; }
@media(max-width:820px) { .grid-case-left { position: static; } }
</style>
