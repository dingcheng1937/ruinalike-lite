<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { resolveAsset, useGameStore } from '@core/stores/game';
import { AttacheCaseBoard, type CaseInstance } from '../../../shared/case/engine/case-board';
import { GRID_CASE_MODULE_ID } from '../hooks';
import CaseCanvas from '../../../shared/case/components/CaseCanvas.vue';

const store = useGameStore();
const board = shallowRef<AttacheCaseBoard>(new AttacheCaseBoard(store.bundle.gridCase));
const revision = ref(0);
const canvas = ref<InstanceType<typeof CaseCanvas>>();
const bagLayer = ref(false);
const preview = shallowRef<AttacheCaseBoard | null>(null);
const message = ref('');
const overflow = ref(false);
const detail = computed(
  () =>
    inspectedDef.value?.def ??
    board.value.getDef(bagLayer.value ? '__base' : (board.value.placed[0]?.id ?? '')),
);
let checkpoint: ReturnType<AttacheCaseBoard['snapshotLayout']>;
function returnToLayout() {
  if (picking.value) cancelPick();
  board.value.restoreLayout(checkpoint);
  overflow.value = false;
  selectedUid.value = null;
  saveBoard();
  store.resolveModuleInteraction({ closed: true });
}
const display = computed(() => preview.value ?? board.value);
function setPreview(next: AttacheCaseBoard | null, text: string) {
  preview.value = next;
  message.value = text;
}
function switchLayer() {
  cancelPick();
  selectedUid.value = null;
  hoveredInst.value = null;
  bagLayer.value = !bagLayer.value;
  statusToast.value = '';
}
function split(uid: string) {
  if (picking.value?.mode==='craft')return;
  if (picking.value) cancelPick();
  if (board.value.split(uid)) {
    saveBoard();
    statusToast.value = '已拆出一份至托盘';
  }
}
const fittings = computed(() => {
  void revision.value;
  const b = board.value;
  const links = b.beltLinks();
  return [...b.placed, ...b.tray].flatMap(item => {
    const def = b.getDef(item);
    const ids = def?.adjacencyMod?.targetIds;
    if (!def?.beltEffect || !ids || b.cells(item).length !== 1) return [];
    const targets = b.placed.filter(i => ids.includes(i.id) && b.getDef(i)?.grip);
    return [{ item, def, targets: targets.map((t, index) => ({
      ...t, label: b.getDef(t)?.grip?.label + (targets.filter(i => i.id === t.id).length > 1 ? String(index + 1) : ''),
      active: links.some(l => l.sourceUid === item.uid && l.targetUid === t.uid),
    })) }];
  });
});
function fit(item: CaseInstance, target: CaseInstance) {
  setPreview(null, '');
  if (board.value.fitAttachment(item.uid, target.uid)) {
    saveBoard();
    statusToast.value = board.value.getDef(item)?.name + ' 已生效 · 可撤销';
  } else {
    statusToast.value = '请先移开武器旁的配件，留出一格';
  }
}
const grips = computed(() => {
  void revision.value;
  return display.value.placed
    .filter((i) => display.value.inBelt(i))
    .flatMap((i) => {
      const g = display.value.resolveGrip(i);
      const base = board.value.resolveGrip(i);
      if (!g) return [];
      const stat = (v: number, old?: number) =>
        old !== undefined && v !== old ? old + ' → ' + v : String(v);
      return [
        {
          uid: i.uid,
          label: g.label,
          linked: g.linked,
          effects: [
            g.precisionBonus && '精准 +' + Math.round(g.precisionBonus * 100) + '%',
            g.interruptDamage && '打断 +' + g.interruptDamage,
            g.guardSaving && '格挡消耗 −' + g.guardSaving,
          ].filter(Boolean).join(' · '),
          interval: stat(g.cooldown / 1000, base && base.cooldown / 1000),
          cost: stat(g.stamina, base?.stamina),
        },
      ];
    });
});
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
  checkpoint = board.value.snapshotLayout();
  revision.value += 1;
}

function saveBoard() {
  store.setModuleState(GRID_CASE_MODULE_ID, board.value.serialize());
  revision.value += 1;
}

const debugHost = window as Window & { render_game_to_text?: () => string };
let originalText: typeof debugHost.render_game_to_text;
function describePack() {
  return JSON.stringify({
    mode: bagLayer.value ? 'bags' : 'items',
    coordinates: '格位左上角 (0,0)，向右和向下递增',
    ...board.value.snapshotLayout(),
    picking: picking.value,
    grips: grips.value,
    feedback: message.value || statusToast.value,
  });
}
function releaseDebug() {
  if (debugHost.render_game_to_text === describePack) debugHost.render_game_to_text = originalText;
}
watch(isOpen, (open) => {
  if (!open) releaseDebug();
  else if (__RUINALIKE_TEST_HOOK__) {
    originalText = debugHost.render_game_to_text;
    debugHost.render_game_to_text = describePack;
  }
  if (open) {
    loadBoard();
    overflow.value = false;
    bagLayer.value = false;
    hoveredInst.value = null;
    setPreview(null, '');
    picking.value = null;
    selectedUid.value = null;
    statusToast.value = '';
  }
});

const weaponMods = computed(() => {
  void revision.value;
  return display.value.computeWeaponMods();
});

const activeLabels = computed(() => {
  void revision.value;
  return display.value.beltLinks().map((link) => link.label);
});

const recipes = computed(() => {
  void revision.value;
  return board.value.listRecipes(true);
});

const inspectedDef = computed(() => {
  void revision.value;
  const uid = picking.value?.uid ?? hoveredInst.value?.uid ?? selectedUid.value;
  const inst =
    (uid &&
      (board.value.bags.find((b) => b.uid === uid) ??
        board.value.placed.find((p) => p.uid === uid) ??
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
  statusToast.value = bagLayer.value
    ? '移动包袋 · 非空包袋不能旋转'
    : '选择落点，重叠时预览合并或互换';
}

function pickTrayItem(inst: CaseInstance, e?: MouseEvent) {
  if (picking.value) return;
  bagLayer.value = board.value.getDef(inst)?.type === 'bag';
  if (e) canvas.value?.trayDrag(e);
  picking.value = {
    mode: 'tray',
    uid: inst.uid,
    itemId: inst.id,
    rotation: inst.rotation,
  };
  selectedUid.value = inst.uid;
  statusToast.value = '选择落点，绿色可放置，红色不可放置';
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
    checkpoint = board.value.snapshotLayout();
    picking.value = null;
    saveBoard();
    statusToast.value = `合成完成并装入【${board.value.getDef(p.itemId)?.name ?? p.itemId}】`;
    return;
  }

  const res = board.value.drop(p.uid, x, y, p.rotation);
  if (!res.ok) {
    statusToast.value = res.reason ?? '此处无法放置';
    return;
  }
  picking.value = null;
  selectedUid.value = res.uid ?? null;
  saveBoard();
  statusToast.value = res.reason ?? '已调整位置';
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
    const bag = board.value.bags.find((b) => b.uid === selectedUid.value);
    const res = bag
      ? board.value.moveBag(bag.uid, bag.x, bag.y, (bag.rotation + 1) % 4)
      : board.value.rotateOnBoard(selectedUid.value);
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
  const item = board.value.placed.find((p) => p.uid === selectedUid.value);
  if (
    item &&
    board.value.getDef(item.id)?.weaponId &&
    board.value.getPlacedWeapons().length === 1
  ) {
    statusToast.value = '至少保留一把枪在箱内';
    return;
  }
  picking.value = null;
  const res = board.value.moveToTray(selectedUid.value);
  if (res.ok) {
    saveBoard();
    statusToast.value = '已移至待整理托盘';
  } else statusToast.value = res.reason ?? '';
}

function startCraft(recipeId: string) {
  if (picking.value) return;
  bagLayer.value = false;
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
  if (picking.value?.mode === 'craft') return;
  if (picking.value) cancelPick();
  const curHp = store.getFlagNumber('status.hp');
  const maxHp = store.bundle.combat?.runDefaults.maxHp ?? 100;
  if (curHp >= maxHp) {
    statusToast.value = '当前体力已满，无需使用医疗补给';
    return;
  }
  if (!board.value.consumeOne(inst.uid)) return;
  if (def.exploreItemId) {
    store.removeItemDirect(def.exploreItemId, 1);
  }
  board.value.acknowledgeInventory(store.inventory);
  checkpoint = board.value.snapshotLayout();
  hoveredInst.value = null;
  selectedUid.value = null;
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
  if (board.value.tray.length && !board.value.stowTray()) {
    overflow.value = true;
    statusToast.value = '空间不足，整理托盘后再完成整备';
    return;
  }
  saveBoard();
  store.resolveModuleInteraction({ closed: true });
}

function onKeyDown(e: KeyboardEvent) {
  if (!isOpen.value || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (bagLayer.value && !picking.value && e.code.startsWith('Arrow')) {
    e.preventDefault();
    const dx = Number(e.code === 'ArrowRight') - Number(e.code === 'ArrowLeft');
    const dy = Number(e.code === 'ArrowDown') - Number(e.code === 'ArrowUp');
    if (board.value.shiftAll(dx, dy)) {
      saveBoard();
      statusToast.value = '已平移全部包袋';
    } else statusToast.value = '已到达边界';
    return;
  }
  if (e.code === 'KeyZ') {
    undoLayout();
    return;
  }
  if (e.code === 'KeyY') {
    redoLayout();
    return;
  }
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
  for (const def of Object.values(store.bundle.gridCase?.items ?? {})) {
    if (def.icon) new Image().src = resolveAsset(def.icon);
  }
});

onUnmounted(() => {
  releaseDebug();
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
      <section class="grid-case-dialog" aria-label="战术背包">
        <header class="grid-case-header">
          <div>
            <span class="grid-case-eyebrow">TACTICAL LOADOUT</span>
            <h3>战术背包</h3>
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
            <div class="case-layer">
              <button
                class="btn-mini"
                :class="{ primary: !bagLayer }"
                @click="bagLayer && switchLayer()"
              >
                物品层
              </button>
              <button
                data-testid="case-bags"
                class="btn-mini"
                :class="{ primary: bagLayer }"
                @click="!bagLayer && switchLayer()"
              >
                包袋层
              </button>
              <span>{{ board.getOccupiedCount() }} / {{ board.getUnlockedCount() }} 格已用</span>
            </div>
            <CaseCanvas
              :board="board"
              ref="canvas"
              organize
              :bag-layer="bagLayer"
              @preview="setPreview"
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
              <span>{{
                bagLayer
                  ? '方向键平移全部 · 跨包物品需先移开'
                  : '拖动或点击拿取 · 右键 / R 旋转 · Esc 取消'
              }}</span>
              <span class="grid-case-toast">{{ message || statusToast }}</span>
            </div>
            <div class="grid-case-panel">
              <button v-if="overflow" class="btn-mini" @click="returnToLayout">
                撤销本轮整理并退出
              </button>
              <h4>临时托盘 ({{ board.tray.length }})</h4>
              <div
                class="grid-case-tray"
                @mouseup.left="picking?.mode === 'board' && moveSelectedToTray()"
              >
                <div
                  v-for="inst in board.tray"
                  :key="inst.uid"
                  class="grid-case-tray-item"
                  :data-testid="`grid-case-tray-${inst.id}`"
                >
                  <button
                    type="button"
                    class="btn-mini"
                    @mousedown.left.prevent="pickTrayItem(inst, $event)"
                    @dragstart.prevent
                    @click="$event.detail === 0 && pickTrayItem(inst)"
                    @mouseenter="hoveredInst = inst"
                    @mouseleave="hoveredInst = null"
                  >
                    <img
                      v-if="board.getDef(inst)?.icon"
                      :src="resolveAsset(board.getDef(inst)?.icon)"
                      width="24"
                      height="24"
                      alt=""
                    />
                    {{ board.getDef(inst.id)?.name ?? inst.id
                    }}{{ (inst.count ?? 1) > 1 ? ' ×' + inst.count : '' }}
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
                <p v-if="board.tray.length === 0" class="grid-case-muted">
                  拖入物品可暂存，完成整备时自动收纳。
                </p>
              </div>
              <button
                v-if="
                  selectedUid && [...board.bags, ...board.placed].some((p) => p.uid === selectedUid)
                "
                type="button"
                class="btn-mini"
                style="margin-top: 6px"
                @click="moveSelectedToTray"
              >
                将选中物品移回托盘
              </button>
            </div>
          </div>
          <aside class="grid-case-right">
            <div v-if="fittings.length && !bagLayer" class="grid-case-panel">
              <h4>快速装配 · 亮色已生效</h4>
              <div v-for="f in fittings" :key="f.item.uid" class="case-fit" :title="f.def.description">
                <span>{{ f.def.name }}<br /><small>{{ f.def.adjacencyMod?.description }}</small></span>
                <button v-for="t in f.targets" :key="t.uid" class="btn-mini"
                  :data-testid="'fit-' + f.item.id + '-' + t.id"
                  :aria-pressed="t.active" :disabled="!!picking || t.active"
                  @click="fit(f.item, t)">{{ t.active ? '✓ ' : '' }}{{ t.label }}</button>
              </div>
            </div>
            <div v-if="detail" class="grid-case-panel case-detail">
              <img v-if="detail.icon" :src="resolveAsset(detail.icon)" width="72" height="72" alt="" />
              <div>
                <h4>{{ detail.name }}</h4>
                <p class="grid-case-muted">{{ detail.description }}</p>
                <button
                  v-if="
                    inspectedDef?.def?.healAmount &&
                    selectedUid === inspectedDef.inst.uid &&
                    board.placed.some((i) => i.uid === selectedUid)
                  "
                  class="btn-mini"
                  @click="useMedicalInst(inspectedDef.inst)"
                >
                  使用补给
                </button>
                <button
                  v-if="inspectedDef && (inspectedDef.inst.count ?? 1) > 1"
                  class="btn-mini"
                  @click="split(inspectedDef.inst.uid)"
                >
                  拆出一份
                </button>
              </div>
            </div>
            <div class="grid-case-panel">
              <h4>
                全包联动 · 武器状态
              </h4>
              <div class="grid-case-mods">
                <div
                  v-for="g in grips"
                  :key="g.uid"
                  class="case-weapon"
                  :class="{ 'grid-case-ready': g.linked }"
                >
                  <strong>{{ g.label }} {{ g.effects }}</strong
                  ><span>{{ g.interval }} 秒 / 次</span><span>体力 {{ g.cost }}</span>
                </div>
                <div class="grid-case-hover-name">{{ activeLabels.join(' · ') || '暂无生效配件' }}</div>
                <div v-if="!grips.length">
                  <strong>手枪：</strong>
                  <span
                    >弹容 +{{ weaponMods.pistol.magBonus }} · 散布 ×{{
                      weaponMods.pistol.spreadMult.toFixed(2)
                    }}
                    ·
                  </span>
                  <span>缩圈 ×{{ weaponMods.pistol.focusTimeMult.toFixed(2) }}</span> ·
                  <span>换弹 ×{{ weaponMods.pistol.reloadTimeMult.toFixed(2) }}</span> ·
                  <span>伤害 ×{{ weaponMods.pistol.dmgMult.toFixed(2) }}</span>
                </div>
                <div v-if="!grips.length">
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
                <div v-for="r in recipes" :key="r.id" class="grid-case-recipe-row">
                  <div>
                    <strong>{{ r.label ?? board.getDef(r.resultId)?.name ?? r.resultId }}</strong>
                    <div class="grid-case-muted">
                      原料：{{
                        r.ingredients.map((id) => board.getDef(id)?.name ?? id).join(' + ')
                      }}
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

.case-fit { display: flex; gap: 6px; align-items: center; margin-top: 4px; }
.case-fit span { flex: 1; }
.case-fit small { color: var(--text-muted); }
.case-fit button[aria-pressed="true"] { color: var(--accent-emerald); opacity: 1; }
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
.grid-case-left {
  position: sticky;
  top: 0;
}
.grid-case-status-bar {
  max-width: 420px;
}
.grid-case-right {
  min-width: 0;
}
@media (max-width: 820px) {
  .grid-case-left {
    position: static;
  }
}
.case-layer,
.case-weapon {
  display: flex;
  align-items: center;
  gap: 8px;
}
.case-layer span {
  margin-left: auto;
  font-size: 13px;
}
.case-weapon {
  justify-content: space-between;
  padding: 7px 0;
  border-bottom: 1px solid #ffffff19;
}
.case-detail,
.grid-case-tray-item button {
  display: flex;
  align-items: center;
  gap: 10px;
}
.case-detail {
  min-height: 94px;
}
.case-detail img {
  border-radius: 5px;
}
.grid-case-left :deep(.grid-case-canvas) {
  width: 100% !important;
  height: auto !important;
  max-width: 100%;
}
.grid-case-status-bar {
  min-height: 36px;
}
.grid-case-left {
  min-width: 0;
}
@media (min-width: 821px) {
  .grid-case-body {
    grid-template-columns: minmax(0, 1.2fr) minmax(310px, 1fr);
  }
}
</style>
