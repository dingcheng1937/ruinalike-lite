<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, triggerRef } from 'vue';
import { AttacheCaseBoard, type CaseInstance } from '../../../../shared/case/engine/case-board';
import { commitKitDrop, planKitDrop, type KitDrop } from '../../engine/kit-swap';
import { prologueTask } from '../../engine/fps-prologue';
import { shapeGeometry } from '../../../../shared/case/engine/shape';
import {
  carryCellsMax,
  carryCellsUsed,
  combineKit,
  discardToGround,
  formulas,
  groundTray,
  isFiniteCarry,
  kitBonus,
  kitEntries,
  kitRecipes,
  moveKit,
  organizeLoot,
  pickupFromGround,
  planCombineKit,
  planKitRepair,
  storagePage,
  storagePages,
  storeColsForPage,
  transferKit,
  type Formula,
  type Zone,
} from '../../engine/field-kit';
import {
  diagnoseCaseAttachments,
  estimateCaseInstanceValue,
  FPS_RUN_PRESETS,
  type FpsRunPresetId,
} from '../../engine/fps-run-catalog';
import { consumptionHint, departureNotices, lastMaterialHint, outputName, recipeObstacle } from './supply-preview';
import { BENCHMARK_SEEDS, type FpsRunController } from '../../engine/fps-run';
import { CORRIDOR_MUTATORS } from '../../engine/fps-arena-engine';
import {
  buyMetaUpgrade,
  availableStash,
  commitStashWithdrawals,
  loadMetaProfile,
  META_UPGRADE_DEFS,
  sellStashItem,
  STASH_CAPACITY,
  type MetaUpgradeKey,
  type ProfileStorage,
  type SpectrumMetaProfile,
} from './spectrum-profile';

type KitSession = Pick<FpsRunController, 'board'|'catalog'|'lockedIngredients'|'nextWave'|'hp'|'knife'|'stageIndex'|'seed'> &
  Partial<Pick<FpsRunController,'activePreset'|'salvageTrayItem'|'maxKnife'|'isExtractionMode'|'roomsUntilExtraction'|'pendingWithdrawals'|'importStashItemToTray'|'previewStashReturn'|'exportItemToStash'|'quickCraftStarterGear'|'repairWeaponWithMaterial'|'milestoneNote'>> & {totalStages:number};
const props = defineProps<{ run: KitSession; standalone: boolean; custom?:boolean; revision?:number; onRecipe?:(f:Formula)=>string; blocked?:boolean; lesson?:number; inherited?:boolean; profileStorage?: ProfileStorage }>();
const emit = defineEmits<{
  change: [];
  metaChange: [profile: SpectrumMetaProfile];
  exit: [];
  start: [];
  retry: [];
  preset: [id: FpsRunPresetId | null];
  seed: [id: number];
}>();
const run = props.run;
const showSupplyHints = !props.custom && run.isExtractionMode && run.stageIndex < 2;
const board = shallowRef(run.board);
const task = computed(() => props.lesson === undefined ? undefined : prologueTask(board.value, props.lesson));
function followTask() {
  const step = task.value;
  if (step?.item) return transfer(step.item);
  const recipe = recipes.value.find(f => f.id === step?.recipe);
  if (recipe) return craft(recipe);
  message.value = board.value.directCraft
    ? '请先解除材料锁定，或重试本段。'
    : '请先解除材料锁定，检查配方和相邻位置，或重试本段。';
}
const zones: Zone[] = ['gear', 'store'];
const page = ref(0);
const chain = shallowRef<KitDrop>();
const finiteCarry = computed(() => isFiniteCarry(board.value));
const storeCols = computed(() => storeColsForPage(board.value, page.value));
function zoneCols(z: Zone): number {
  return z === 'store' ? storeCols.value : board.value.cols;
}
const pages = computed(() =>
  finiteCarry.value ? 1 : Math.max(storagePages(board.value), storagePages(run.board)),
);
const groundItems = computed(() => groundTray(board.value));
const groundValue = computed(() => groundItems.value.reduce((s, i) => s + itemVal(i), 0));
const selected = ref('');
const locked = ref(run.lockedIngredients);
const message = ref('');
const panel = ref<'recipes' | 'options' | 'intel' | 'stash' | ''>('');
const metaProfile = ref(loadMetaProfile(props.profileStorage));
function reloadMeta(profile = loadMetaProfile(props.profileStorage)) {
  metaProfile.value = { ...profile, stash: availableStash(profile, run.pendingWithdrawals) };
  emit('metaChange', metaProfile.value);
}
function itemVal(i: CaseInstance): number {
  return estimateCaseInstanceValue(board.value, i);
}
function takeStashToBag(stashUid: string) {
  if (!showMetaDrawerBtn.value || !run.importStashItemToTray) return;
  reloadMeta();
  const entry = metaProfile.value.stash.find((item) => item.stashUid === stashUid);
  if (!entry) return;
  const res = run.importStashItemToTray(entry);
  if (!res.ok) {
    message.value = res.reason ?? '提取失败';
    return;
  }
  reloadMeta();
  const stack = board.value.tray.find((i) => i.uid === res.uid);
  if (stack && !finiteCarry.value) page.value = storagePage(board.value, stack);
  refresh(`已从局外仓库取出「${entry.name}」×${entry.count}，出发时扣除`);
}
function stowSelectedToStash() {
  if (!showMetaDrawerBtn.value || !current.value || !run.exportItemToStash) return;
  const res = run.exportItemToStash(current.value.uid);
  if (!res.ok || !res.item) {
    message.value = res.reason ?? '无法存入局外仓库';
    return;
  }
  reloadMeta();
  selected.value = '';
  refresh(`已将「${res.item.name}」×${res.item.count} 存入局外仓库`);
}
function depart() {
  if (run.pendingWithdrawals?.size) {
    const res = commitStashWithdrawals(run.pendingWithdrawals, props.profileStorage);
    reloadMeta(res.profile);
    if (!res.ok) {
      message.value = res.reason ?? '未能保存出发物资';
      return;
    }
  }
  emit('start');
}
function cashOutStash(stashUid: string) {
  const res = sellStashItem(stashUid, run.pendingWithdrawals, props.profileStorage);
  reloadMeta(res.profile);
  message.value = res.ok ? `已变现局外物资 +◆${res.gained}` : (res.reason ?? '变现失败');
}
function upgradeMetaInPrep(key: MetaUpgradeKey) {
  const res = buyMetaUpgrade(key, props.profileStorage);
  reloadMeta(res.profile);
  message.value = res.ok ? '特勤养成升级成功（下局/新整备全面生效）' : (res.reason ?? '升级失败');
}
const showMetaDrawerBtn = computed(
  () =>
    props.lesson === undefined &&
    !props.custom &&
    !!run.isExtractionMode &&
    !run.activePreset &&
    run.stageIndex === 0 &&
    !!run.importStashItemToTray &&
    metaProfile.value.unlocked,
);
const canQuickCraftStarter = computed(
  () =>
    props.lesson === undefined &&
    !props.custom &&
    !!run.isExtractionMode &&
    run.stageIndex === 0 &&
    !!run.quickCraftStarterGear &&
    !ready.value &&
    board.value.tray.some((i) => i.id === 'scrap') &&
    board.value.tray.some((i) => i.id === 'plank'),
);
const currentRepairInfo = computed(() => {
  const i = current.value;
  if (!i || !run.repairWeaponWithMaterial) return null;
  const plan = planKitRepair(board.value, i, locked.value);
  return plan && plan.cur < plan.max ? plan : null;
});
function runQuickCraftStarter() {
  if (!run.quickCraftStarterGear) return;
  const res = run.quickCraftStarterGear();
  selected.value = '';
  refresh(res.note);
}
function repairSelectedWeapon() {
  if (!current.value || !run.repairWeaponWithMaterial) return;
  const res = run.repairWeaponWithMaterial(current.value.uid);
  refresh(res.note);
}
const wave = run.nextWave;
const mod = wave.mutator ? CORRIDOR_MUTATORS[wave.mutator] : null;
const grids: Partial<Record<Zone, HTMLElement>> = {};
const entries = computed(() => ({
  gear: kitEntries(board.value, 'gear'),
  store: board.value.tray.filter((i) => storagePage(board.value, i) === page.value),
}));
const current = computed(() =>
  [...entries.value.gear, ...entries.value.store, ...groundItems.value].find(
    (i) => i.uid === selected.value,
  ),
);
const onGround = computed(() => groundItems.value.some((i) => i.uid === selected.value));
const stashReturn = computed(() => {
  if (!showMetaDrawerBtn.value || !current.value) return;
  if (locked.value.has(current.value.uid)) return { ok: false as const, reason: '已锁定保护' };
  return run.previewStashReturn?.(current.value.uid);
});
const inventory = computed(() => board.value.tray.some((i) => i.uid === selected.value));
const ready = computed(() =>
  board.value.placed.some((i) => def(i).type === 'weapon' || i.id === 'combat_knife'),
);
const departureHints = computed(() =>
  showSupplyHints ? departureNotices(board.value, locked.value) : [],
);
function inspectDepartureItem(item?: CaseInstance) {
  if (!item) {
    panel.value = 'recipes';
    return;
  }
  if (board.value.tray.includes(item) && !finiteCarry.value) goPage(storagePage(board.value, item));
  select(item);
}
const diag = computed(() => diagnoseCaseAttachments(board.value));
const recipes = computed(() =>
  formulas(board.value, locked.value).filter(
    (f) =>
      board.value.directCraft ||
      f.zone === 'gear' ||
      storagePage(board.value, f.input[0]) === page.value,
  ),
);
const matches = computed(() => recipes.value.filter((f) => f.input.some((i) => i.uid === selected.value)));
const focusRecipe = computed(
  () => matches.value[0] ?? (!current.value ? recipes.value.find((f) => f.input.length > 1) : undefined),
);
const hoveredRecipe = ref<Formula>();
function sameFormula(a?: Formula, b?: Formula) {
  return (
    !!a &&
    !!b &&
    a.id === b.id &&
    a.zone === b.zone &&
    a.input.length === b.input.length &&
    a.input.every((i, k) => i.uid === b.input[k]?.uid)
  );
}
const activeHoverRecipe = computed(() =>
  hoveredRecipe.value && recipes.value.some((f) => sameFormula(f, hoveredRecipe.value))
    ? hoveredRecipe.value
    : undefined,
);
// In the second room compare the actual, adjacent materials side by side.
// A selected item still limits the shortcuts to its own recipes. If two stacks
// could pay for the same recipe, let the player pick one on the board or in the book.
const supplyChoices = computed(() => {
  if (!showSupplyHints || run.stageIndex !== 1 || current.value) return [];
  const options: Formula[] = [];
  for (const id of ['craft_crossbow', 'craft_arrow', 'craft_bolt', 'craft_piercer']) {
    const available = recipes.value.filter(f => f.id === id);
    if (available.length === 1) options.push(available[0]);
  }
  return options;
});
const footerRecipes = computed(() => {
  if (current.value) return matches.value;
  if (supplyChoices.value.length) return supplyChoices.value;
  return focusRecipe.value ? [focusRecipe.value] : [];
});
const activeRecipe = computed(() => activeHoverRecipe.value ?? focusRecipe.value);
const relevant = computed(() => new Set(activeRecipe.value?.input.map((i) => i.uid)));
const recipeIndex = kitRecipes(board.value);
const recipeHints = computed(() => {
  if (!showSupplyHints || panel.value !== 'recipes') return {};
  return Object.fromEntries(recipeIndex.map((r) => [
    r.id, recipeObstacle(board.value, locked.value, r, recipes.value, page.value),
  ]));
});
function describeOutcome(
  layout: ReturnType<AttacheCaseBoard['snapshotLayout']>,
  item: CaseInstance,
  zone: Zone,
  includeUnlocked = true,
) {
  const tb = board.value.fork(layout);
  const notes: string[] = [];
  if (zone === 'gear') {
    if (def(item).adjacencyMod) {
      const info = diagnoseCaseAttachments(tb).find((d) => d.uid === item.uid);
      if (info?.status === 'active') notes.push('★ ' + info.reason);
      else if (info?.status === 'wrong_target') notes.push(info.reason);
      else notes.push('星标未对准目标 · 按 R 旋转');
    } else if (isBag(item) && (item.id === 'reload_pack' || item.id === 'aid_pack')) {
      const bagInst = tb.bags.find((b) => b.uid === item.uid) ?? item;
      const buffed = tb.contents(bagInst).filter((p) => kitBonus(tb, p));
      if (buffed.length) {
        notes.push(
          buffed
            .map((p) => def(p).name + ' ' + (kitBonus(tb, p) === 'heal' ? '治疗 +20%' : '换弹 −15%'))
            .join('、'),
        );
      } else {
        notes.push(item.id === 'reload_pack' ? '装入实弹枪械可缩短换弹 15%' : '装入治疗物品可增加恢复 20%');
      }
    } else {
      const bEff = kitBonus(tb, item);
      if (bEff === 'reload') notes.push('快拔包生效 · 换弹 −15%');
      else if (bEff === 'heal') notes.push('急救包生效 · 治疗 +20%');
    }
  }
  if (includeUnlocked) {
    const unlocked = formulas(tb, locked.value).filter(
      (f) => f.input.length > 1 && f.input.some((i) => i.uid === item.uid),
    );
    if (unlocked.length) {
      notes.push('可合成 ' + [...new Set(unlocked.map((f) => def(f.result).name))].join(' / '));
    }
  }
  return notes.join(' · ');
}
const craftPreview = computed(() => {
  const f = activeHoverRecipe.value;
  if (!f || drag.value?.active) return;
  if (props.onRecipe) return;
  const plan = planCombineKit(board.value, f, locked.value);
  const cost =
    '消耗 ' +
    f.input.map((i) => name(i)).join(' + ') +
    (plan.alternatives.length ? ' · 放弃 ' + plan.alternatives.join(' / ') : '');
  if (!plan.ok) {
    return {
      formula: f,
      zone: f.zone,
      bad: true,
      spot: f.input[0],
      detail: `${plan.error}（材料不扣除）` + (showSupplyHints ? '' : ' · ' + cost),
    };
  }
  const spotZone: Zone =
    plan.layout.placed.includes(plan.output) || plan.layout.bags.includes(plan.output)
      ? 'gear'
      : 'store';
  const effect = describeOutcome(plan.layout, plan.output, spotZone, false) || def(plan.output).description;
  return {
    formula: f,
    zone: spotZone,
    bad: false,
    spot: plan.output,
    detail: showSupplyHints
      ? consumptionHint(board.value, locked.value, plan.consumed, f.id)
      : `${effect} · ${cost}`,
  };
});
function formulaSuffix(f: Formula, list: Formula[]) {
  return list.filter((x) => x.result === f.result && x.zone === f.zone).length > 1
    ? `（${(f.input[0].y % board.value.rows) + 1}行）`
    : '';
}
const craftHeadline = computed(() => {
  if (activeHoverRecipe.value) {
    const f = activeHoverRecipe.value;
    return '预览合成　' + (showSupplyHints ? outputName(board.value, f.id, f.result) : def(f.result).name);
  }
  if (footerRecipes.value.length > 1) {
    return '可合成　' + [...new Set(footerRecipes.value.map((f) => def(f.result).name))].join(' / ');
  }
  if (focusRecipe.value) return '可合成　' + def(focusRecipe.value.result).name;
  return '';
});
const help = computed(() => {
  if (craftPreview.value) return craftPreview.value.detail;
  const i = current.value;
  if (!i && props.lesson !== undefined) return task.value?.text ??
    (props.lesson === 4 ? '选中物品可锁定或拆堆。拖动配件，让星标指向适配武器。选中受损武器可用材料维修。' : wave.desc);
  if (!i && props.custom) return '选择物品查看用途，双击穿戴。合成需要同页材料共边。';
  if (!i && run.isExtractionMode && run.stageIndex === 0 && !ready.value) {
    if (!board.value.bags.length) return '双击主背包里的基础包，展开装备栏的可用格，再放入武器和弹药。';
    return canQuickCraftStarter.value
      ? '点上方「一键制成并装备弓刀」，或打开「合成图鉴」直接制作。双击武器和木箭放入装备栏。'
      : board.value.directCraft
        ? '双击武器和弹药放入装备栏。打开「合成图鉴」可一键合成所需装备。'
        : '双击武器和弹药放入装备栏。打开「合成图鉴」可查看材料和摆放要求。';
  }
  if (!i && run.milestoneNote) return run.milestoneNote;
  if (!i && showSupplyHints && run.stageIndex === 1) {
    const hint = lastMaterialHint(board.value, locked.value);
    if (hint) return hint;
  }
  if (!i) return '注意备弹与空间：高价值战利品（◆）占格无战力，撑到第 5 房撤离可高额变现，也可在房后黑市折价换救命物资。';
  const repair = currentRepairInfo.value;
  if (showSupplyHints && repair) {
    if (!repair.material) {
      const held = [...board.value.placed, ...board.value.tray].some((m) => m.id === repair.mat);
      return `耐久 ${repair.cur}/${repair.max} · ` + (held ? repair.matName + '已锁定' : '修理缺少' + repair.matName);
    }
    return `修理后耐久 ${repair.cur} → ${repair.after}/${repair.max} · ` +
      consumptionHint(board.value, locked.value, [repair.material]);
  }
  const info = diag.value.find((d) => d.uid === i.uid);
  const valTag = run.stageIndex === 0 && run.isExtractionMode ? '' : `估值 ◆${itemVal(i)}`;
  return [valTag, info?.reason, def(i).description].filter(Boolean).join(' · ');
});
const bonusList = computed(() =>
  board.value.placed
    .filter((i) => kitBonus(board.value, i))
    .map((i) => def(i).name + ' ' + bonus(i))
    .join('　'),
);
function def(i: CaseInstance | string) {
  return board.value.getDef(i)!;
}
function isBag(i: CaseInstance) {
  return def(i).type === 'bag';
}
function name(i: CaseInstance) {
  return (
    ({ pistol_round: '9mm', shell_round: '12G', heavy_round: '穿甲弹' } as Record<string, string>)[i.id] ??
    def(i).name
  );
}
function bonus(i: CaseInstance) {
  const effect = kitBonus(board.value, i);
  return effect === 'heal' ? '治疗 +20%' : effect === 'reload' ? '换弹 −15%' : '';
}
function refresh(text = '') {
  hoveredRecipe.value = undefined;
  triggerRef(board);
  page.value = finiteCarry.value ? 0 : Math.min(page.value, pages.value - 1);
  message.value = text;
  emit('change');
}
function select(i: CaseInstance) {
  if (drag.value?.active) return;
  hoveredRecipe.value = undefined;
  selected.value = i.uid;
  message.value = '';
}
function goPage(n: number) {
  hoveredRecipe.value = undefined;
  page.value = finiteCarry.value ? 0 : n;
  selected.value = '';
  message.value = '';
}
function toggleLock() {
  const uid = selected.value;
  if (locked.value.has(uid)) locked.value.delete(uid);
  else locked.value.add(uid);
  if(props.custom)emit('change');
  message.value = locked.value.has(uid) ? '已锁定，不参与合成' : '合成锁定已解除';
}
function transfer(i: CaseInstance) {
  if (drag.value) return;
  const wasOnGround = groundItems.value.some((t) => t.uid === i.uid);
  select(i);
  const err = transferKit(board.value, i.uid);
  const stored = board.value.tray.find((t) => t.uid === i.uid);
  const spilled = !!stored && finiteCarry.value && storagePage(board.value, stored) >= 1;
  if (stored && !finiteCarry.value) page.value = storagePage(board.value, stored);
  refresh(
    err ||
      (spilled
        ? '主背包已满，已移至地面暂存（出发将舍弃）'
        : stored
          ? wasOnGround
            ? '已装回主背包'
            : '已收回主背包'
          : '已放入装备栏'),
  );
}
function discardSelectedToGround() {
  if (!current.value) return;
  const label = name(current.value);
  const err = discardToGround(board.value, current.value.uid, locked.value);
  refresh(err || `已将「${label}」移至地面暂存（出发将舍弃）`);
}
function pickupGroundItem(i: CaseInstance) {
  if (drag.value) return;
  select(i);
  const label = name(i);
  const err = pickupFromGround(board.value, i.uid);
  refresh(err || `已将「${label}」装回随身空间`);
}
function craft(f: Formula) {
  const error = props.onRecipe?props.onRecipe(f):combineKit(board.value, f, locked.value);
  panel.value = '';
  if (!error) selected.value = f.input[0].uid;
  refresh(error || '合成成功 · ' + def(f.result).name);
}
function salvage(mode: 'ammo' | 'knife' | 'hand_axe' | 'steel_pipe') {
  if (!run.salvageTrayItem) return;
  const res = run.salvageTrayItem(selected.value, mode);
  if (res.ok) {
    organizeLoot(board.value);
    selected.value = '';
  }
  refresh(res.note);
}
function undo() {
  if (drag.value) {
    cancel();
    return;
  }
  if (!board.value.undo()) return;
  selected.value = '';
  refresh('已撤销上一步');
}
function size(i: CaseInstance) {
  return board.value.getPreviewSize(i.id, i.rotation);
}
function position(i: CaseInstance) {
  const { width, height } = size(i);
  return {
    gridColumn: i.x + 1 + ' / span ' + width,
    gridRow: (i.y % board.value.rows) + 1 + ' / span ' + height,
    '--accent': def(i).color ?? '#6d96b0',
    '--w': width,
    '--h': height,
  };
}
function iconStyle(i: CaseInstance) {
  const { width: w, height: h } = size(i);
  return {
    transform: 'rotate(' + 90 * i.rotation + 'deg)',
    width: (i.rotation % 2 ? h / w : 1) * 94 + '%',
    height: (i.rotation % 2 ? w / h : 1) * 90 + '%',
  };
}
function marks(i: CaseInstance) {
  const { width, height } = size(i);
  return shapeGeometry(def(i).shapePattern, i.rotation, 0, 0).buffPoints.map((c) => ({
    left: ((c.x + 0.5) * 100) / width + '%',
    top: ((c.y + 0.5) * 100) / height + '%',
  }));
}
type Drag = {
  item: CaseInstance;
  zone: Zone;
  rotation: number;
  gx: number;
  gy: number;
  startX: number;
  startY: number;
  px: number;
  py: number;
  active: boolean;
  following: boolean;
};
const drag = ref<Drag>();
let ignoreDoubleClick = false;
let startPage = 0;
const carrying = computed(() => !!drag.value?.active);
const target = computed(() => {
  const d = drag.value;
  if (!d?.active) return;
  for (const z of zones) {
    const rect = grids[z]!.getBoundingClientRect();
    if (d.px < rect.left || d.py < rect.top || d.px >= rect.right || d.py >= rect.bottom) continue;
    const cols = zoneCols(z);
    const x = Math.floor(((d.px - rect.left) * cols) / rect.width) - d.gx;
    const y = Math.floor(((d.py - rect.top) * board.value.rows) / rect.height) - d.gy;
    const spot = {
      ...d.item,
      x,
      y: y + (z === 'store' ? page.value * board.value.rows : 0),
      rotation: d.rotation,
    };
    const extent = size(spot);
    if (y < 0 || y + extent.height > board.value.rows) return { z, spot, error: '超出网格边界' };
    if (isBag(spot)) {
      return { z, spot, error: moveKit(board.value, spot.uid, z, x, spot.y, spot.rotation, true) };
    }
    const result = planKitDrop(run.board, spot, z, chain.value);
    return typeof result === 'string' ? { z, spot, error: result } : { z, spot, error: '', plan: result };
  }
});
const preview = computed(() => target.value?.plan);
function backfill(z: Zone) {
  const plan = preview.value;
  return plan?.source === z
    ? plan.returned.filter((i) => z === 'gear' || storagePage(board.value, i) === page.value)
    : [];
}
const dropHint = computed(() => {
  const t = target.value;
  const p = preview.value;
  if (!t) return drag.value?.following ? '移回网格左键放下 · Esc 取消换位' : '拖回网格放下 · Esc 取消';
  if (t.error) return t.error;
  let outcome = '';
  if (p) {
    outcome = describeOutcome(p.layout, t.spot, t.z);
  } else if (isBag(t.spot) && t.z === 'gear') {
    const copy = board.value.fork();
    if (!moveKit(copy, t.spot.uid, 'gear', t.spot.x, t.spot.y, t.spot.rotation)) {
      outcome = describeOutcome(copy.snapshotLayout(), t.spot, 'gear', false);
    }
  }
  if (!p?.hits.length) {
    const base = drag.value?.following ? '左键放下 · Esc 取消整串换位' : '松开鼠标放下 · R 旋转';
    return outcome ? `${outcome} · ${base}` : base;
  }
  const result = [];
  if (p.returned.length) result.push('换回 ' + p.returned.length + ' 件');
  if (p.queue.length) result.push('待放置 ' + p.queue.length + ' 件，下一件为' + name(p.queue[0].item));
  if (outcome) result.push(outcome);
  return result.join(' · ');
});
function begin(e: PointerEvent, i: CaseInstance, z: Zone) {
  if (e.button !== 0 || drag.value) return;
  ignoreDoubleClick = false;
  startPage = page.value;
  select(i);
  const rect = grids[z]!.getBoundingClientRect();
  const cols = zoneCols(z);
  const gx = Math.floor(((e.clientX - rect.left) * cols) / rect.width) - i.x;
  const gy = Math.floor(((e.clientY - rect.top) * board.value.rows) / rect.height) - (i.y % board.value.rows);
  drag.value = {
    item: i,
    zone: z,
    rotation: i.rotation,
    gx,
    gy,
    startX: e.clientX,
    startY: e.clientY,
    px: e.clientX,
    py: e.clientY,
    active: false,
    following: false,
  };
}
const floating = computed(() => {
  const d = drag.value;
  if (!d) return {};
  const cell = grids[d.zone]!.getBoundingClientRect().width / zoneCols(d.zone);
  const { width, height } = board.value.getPreviewSize(d.item.id, d.rotation);
  return {
    left: d.px - (d.gx + 0.5) * cell + 'px',
    top: d.py - (d.gy + 0.5) * cell + 'px',
    width: width * cell + 'px',
    height: height * cell + 'px',
  };
});
function motion(e: PointerEvent) {
  const d = drag.value;
  if (!d) return;
  d.px = e.clientX;
  d.py = e.clientY;
  if (Math.hypot(d.px - d.startX, d.py - d.startY) > 4) d.active = true;
}
function cancel() {
  if (chain.value || drag.value?.following) {
    chain.value = undefined;
    board.value = run.board;
    page.value = startPage;
    selected.value = '';
    message.value = '已恢复换位前的布局';
  }
  drag.value = undefined;
}
function continueSwap(plan: KitDrop, d: Drag) {
  if (!chain.value) {
    // Use the normal board's geometry and modifiers for the provisional view.
    board.value = new AttacheCaseBoard({
      ...run.catalog,
      items: run.board.itemsById,
      initialLoadout: { placed: [], tray: [] },
    });
    board.value.carryCols = run.board.carryCols;
    board.value.directCraft = run.board.directCraft;
  }
  board.value.restoreLayout(plan.layout);
  triggerRef(board);
  chain.value = plan;
  const { item, zone } = plan.queue[0];
  const anchor = board.value.cells(item)[0];
  selected.value = '';
  drag.value = {
    ...d,
    item,
    zone,
    rotation: item.rotation,
    gx: anchor.x - item.x,
    gy: anchor.y - item.y,
    following: true,
  };
}
function release(e: PointerEvent) {
  if (e.button !== 0 || !drag.value) return;
  motion(e);
  const t = target.value,
    d = drag.value;
  if (!d.active) return cancel();
  ignoreDoubleClick = true;
  if (!t) {
    if (d.following) return;
    cancel();
    message.value = '已取消移动';
    return;
  }
  const i = t.spot;
  if (t.error) {
    message.value = t.error;
    if (isBag(i)) cancel();
    else d.following = true;
    return;
  }
  if (t.plan?.queue.length) return continueSwap(t.plan, d);
  const swapped = !!chain.value || !!t.plan?.hits.length;
  if (t.plan) {
    if (!commitKitDrop(run.board, t.plan)) return cancel();
    board.value = run.board;
    chain.value = undefined;
  } else {
    moveKit(board.value, i.uid, t.z, i.x, i.y, i.rotation);
  }
  drag.value = undefined;
  selected.value = i.uid;
  refresh(swapped ? '换位完成 · Ctrl Z 可整步撤销' : t.z === 'gear' ? '装备栏已更新' : '已收纳到主背包');
}
function rotate() {
  const d = drag.value;
  if (d) {
    const h = board.value.getPreviewSize(d.item.id, d.rotation).height;
    [d.gx, d.gy] = [h - 1 - d.gy, d.gx];
    d.rotation = (d.rotation + 1) % 4;
    d.active = true;
  } else if (current.value && !onGround.value) {
    const i = current.value;
    refresh(moveKit(board.value, i.uid, inventory.value ? 'store' : 'gear', i.x, i.y, (i.rotation + 1) % 4));
  }
}
function right(e: MouseEvent) {
  if (!drag.value) return;
  e.preventDefault();
  rotate();
}
function key(e: KeyboardEvent) {
  if (e.repeat) return;
  if (e.code === 'Escape') {
    cancel();
    panel.value = '';
    selected.value = '';
    message.value = '';
  }
  if (panel.value) return;
  if(props.blocked)return;
  if (e.code === 'KeyR') rotate();
  if (e.code === 'KeyZ' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    undo();
  }
}
onMounted(() => {
  window.addEventListener('pointermove', motion);
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', cancel);
  window.addEventListener('blur', cancel);
  window.addEventListener('keydown', key);
  window.addEventListener('contextmenu', right);
});
onUnmounted(() => {
  window.removeEventListener('pointermove', motion);
  window.removeEventListener('pointerup', release);
  window.removeEventListener('pointercancel', cancel);
  window.removeEventListener('blur', cancel);
  window.removeEventListener('keydown', key);
  window.removeEventListener('contextmenu', right);
});
defineExpose({
  dragging: computed(() => (drag.value?.active ? drag.value.item.id : undefined)),
  pending: computed(() => chain.value?.queue.map((p) => p.item) ?? []),
  displayBoard: () => board.value,
});
</script>

<template>
  <section class="kit" :data-rev="revision" data-testid="run-prep" @contextmenu.prevent>
    <div class="station">
      <header :inert="carrying">
        <div v-if="lesson !== undefined" class="index">0{{ lesson + 1 }} <small>/ 05</small></div>
        <div v-else class="index">
          {{ String(run.stageIndex + 1).padStart(2, '0') }} <small>/ {{ String(run.totalStages).padStart(2, '0') }}</small>
        </div>
        <div class="title">
          <h2>{{ lesson !== undefined ? wave.label : '战间整备' }}</h2>
          <small v-if="lesson !== undefined">序章 · 失守的装卸区</small>
          <small v-else>{{
            run.isExtractionMode
              ? `第 ${run.stageIndex + 1} 房 · 再战 ${run.roomsUntilExtraction} 房抵达撤离点`
              : 'SPECTRUM BREACH'
          }}</small>
        </div>
        <button class="intel" @click="panel = 'intel'">{{ wave.label }}　<span>敌情 ↗</span></button>
        <div class="vital">
          生命 <b>{{ run.hp }}</b>
          <template v-if="!run.isExtractionMode || board.placed.some((i) => i.id === 'combat_knife')">
            　刀耐久 <b>{{ run.knife }}</b>
          </template>
        </div>
        <button
          v-if="showMetaDrawerBtn"
          data-testid="kit-open-stash"
          @click="reloadMeta(); panel = 'stash'"
        >
          局外仓 ({{ metaProfile.stash.length }}) · ◆{{ metaProfile.supplyPoints }}
        </button>
        <button v-if="!custom" @click="panel = 'options'">设置</button>
        <button v-if="standalone" data-testid="spectrum-exit-title" @click="emit('exit')">返回标题</button>
      </header>
      <slot v-if="custom" name="controls" :busy="carrying" :selected="current" :refresh="refresh" />
      <nav v-else-if="lesson !== undefined" class="lesson" :inert="carrying" data-testid="prologue-task">
        <strong>{{ lesson === 4 ? '最后整备' : task ? '当前目标' : '整备完成' }}</strong>
        <span aria-live="polite">{{ task?.text ?? wave.desc }}</span>
        <button v-if="task?.label" class="active" data-testid="prologue-action" @click="followTask">{{ task.label }}</button>
        <button class="push" data-testid="prologue-reset-kit" @click="emit('retry')">重试本段</button>
      </nav>
      <nav v-else-if="inherited && run.stageIndex === 0" class="lesson" :inert="carrying" data-testid="prologue-inherited">
        <strong>序章物资已带入</strong><span>你的物品都在这里。装备栏内的武器和弹药才能在战斗中使用。</span>
        <span class="push">#{{ run.seed }}</span>
      </nav>
      <nav v-else-if="run.stageIndex === 0 && !run.isExtractionMode" :inert="carrying">
        <small>起始配置</small>
        <button
          :class="{ active: !run.activePreset }"
          data-testid="run-starter"
          @click="emit('preset', null)"
        >
          轻装出发
        </button>
        <button
          v-for="p in FPS_RUN_PRESETS"
          :key="p.id"
          :data-testid="'run-preset-' + p.id"
          :class="{ active: run.activePreset === p.id }"
          @click="emit('preset', p.id)"
        >
          {{ p.tag }}
        </button>
        <span class="push">#{{ run.seed }}</span>
      </nav>
      <nav v-else-if="run.stageIndex === 0 && run.isExtractionMode" :inert="carrying">
        <small>白手起步</small>
        <span>铁片+布条→小刀 · 木板+绳子→木弓 · 木条束→木箭×4</span>
        <button
          v-if="canQuickCraftStarter"
          class="active"
          data-testid="run-quick-starter"
          @click="runQuickCraftStarter"
        >
          一键制成并装备弓刀
        </button>
        <span class="push">#{{ run.seed }}</span>
      </nav>
      <div class="boards" :class="{ 'finite-carry': finiteCarry }" :inert="blocked">
        <article v-for="z in zones" :key="z" :class="z">
          <div class="label">
            <h3>{{ z === 'gear' ? '装备栏' : '主背包' }}</h3>
            <small>{{
              z === 'gear' ? '随身出战' : finiteCarry ? '限带 4×4 · 满格溢出落地' : '仅收纳'
            }}</small>
            <span class="push"></span>
            <template v-if="z === 'store' && !finiteCarry && pages > 1">
              <button :disabled="page === 0" @click="goPage(page - 1)">‹</button>{{ page + 1 }} / {{ pages }}
              <button :disabled="page >= pages - 1" @click="goPage(page + 1)">›</button>
            </template>
            <b
              :class="{
                'is-full':
                  z === 'store' && finiteCarry && carryCellsUsed(board) >= carryCellsMax(board),
              }"
              >{{
                z === 'gear'
                  ? board.getOccupiedCount()
                  : finiteCarry
                    ? carryCellsUsed(board)
                    : entries.store.reduce((sum, i) => sum + board.cells(i).length, 0)
              }}
              /
              {{
                z === 'gear'
                  ? board.getUnlockedCount()
                  : finiteCarry
                    ? carryCellsMax(board)
                    : board.cols * board.rows
              }}</b
            >
          </div>
          <div
            class="grid"
            :data-zone="z"
            :data-testid="z === 'gear' ? 'grid-case-canvas' : 'storage-grid'"
            :data-case-tray="z === 'store' ? '' : undefined"
            :ref="
              (el) => {
                if (el) grids[z] = el as HTMLElement;
              }
            "
            :style="{ '--cols': zoneCols(z), '--rows': board.rows }"
            @pointerdown.self="
              selected = '';
              message = '';
            "
          >
            <template v-for="i in entries[z]" :key="i.uid">
              <div
                v-if="isBag(i) && z === 'gear'"
                class="bag"
                :class="[i.id, { chosen: selected === i.uid, ready: relevant.has(i.uid) }]"
                :style="position(i)"
              >
                <button
                  class="handle"
                  :data-pack="i.id"
                  @pointerdown.prevent="begin($event, i, z)"
                  @click="select(i)"
                  @dblclick="!ignoreDoubleClick && transfer(i)"
                  @contextmenu="!drag && (select(i), rotate())"
                >
                  ⠿ {{ name(i) }}
                </button>
              </div>
              <button
                v-else
                class="item"
                :class="[
                  i.id,
                  {
                    'fr-tray-btn': z === 'store',
                    'is-contraband': def(i).lootTier === 'contraband',
                    'is-relic': def(i).lootTier === 'relic',
                    chosen: selected === i.uid,
                    ready: relevant.has(i.uid),
                    linked: diag.some((d) => d.uid === i.uid && d.status === 'active'),
                    moving: drag?.active && drag.item.uid === i.uid,
                    displaced: preview?.hits.some((hit) => hit.uid === i.uid),
                  },
                ]"
                :style="position(i)"
                :data-item="i.id"
                :data-uid="i.uid"
                :title="carrying ? undefined : name(i) + ' · ' + def(i).description"
                @pointerdown.prevent="begin($event, i, z)"
                @click="select(i)"
                @dblclick="!ignoreDoubleClick && transfer(i)"
                @contextmenu="!drag && (select(i), rotate())"
              >
                <div v-if="isBag(i)" class="pack-art">
                  <i></i><i></i><b>{{ i.id === 'aid_pack' ? '✚' : '❯❯' }}</b>
                </div>
                <img v-else :src="def(i).icon" :style="iconStyle(i)" draggable="false" alt="" />
                <span class="caption">{{ name(i) }}</span>
                <u
                  v-if="!isBag(i) && !(run.isExtractionMode && run.stageIndex === 0)"
                  class="val-tag"
                  :class="{ gold: def(i).lootTier === 'contraband' }"
                  >◆{{ itemVal(i) }}</u
                >
                <strong v-if="(i.count ?? 1) > 1">×{{ i.count }}</strong>
                <em v-if="locked.has(i.uid)">锁</em>
                <em v-else-if="i.durability!==undefined">耐 {{ i.durability }}</em>
                <em v-else-if="bonus(i)">{{ bonus(i) }}</em>
                <i v-for="(s, k) in z === 'gear' ? marks(i) : []" :key="k" class="star" :style="s">★</i>
              </button>
            </template>
            <div
              v-if="
                z === 'gear' &&
                !run.activePreset &&
                board.bags.length === 2 &&
                board.bags.every((i) => i.x === 0 && i.id === 'field_pack' && i.rotation % 2 === 0) &&
                !drag
              "
              class="empty-note"
            >
              ＋ 拖入装备包<br /><small>展开可用格</small>
            </div>
            <div v-for="i in backfill(z)" :key="'back-' + i.uid" class="item backfill" :style="position(i)">
              <img :src="def(i).icon" :style="iconStyle(i)" alt="" />
              <span class="caption">↩ {{ name(i) }}</span>
              <strong v-if="(i.count ?? 1) > 1">×{{ i.count }}</strong>
            </div>
            <template v-if="target?.z === z">
              <div
                v-for="c in board
                  .cells(target.spot)
                  .filter(
                    (c) =>
                      c.x >= 0 &&
                      c.x < zoneCols(z) &&
                      c.y >= (z === 'gear' ? 0 : page * board.rows) &&
                      c.y < (z === 'gear' ? board.rows : (page + 1) * board.rows),
                  )"
                :key="c.x + ',' + c.y"
                class="preview"
                :class="{ bad: target.error }"
                :style="{ gridColumn: c.x + 1, gridRow: (c.y % board.rows) + 1 }"
              ></div>
            </template>
            <template v-else-if="craftPreview && !panel && craftPreview.zone === z">
              <div
                v-for="c in board
                  .cells(craftPreview.spot)
                  .filter(
                    (c) =>
                      c.x >= 0 &&
                      c.x < zoneCols(z) &&
                      c.y >= (z === 'gear' ? 0 : page * board.rows) &&
                      c.y < (z === 'gear' ? board.rows : (page + 1) * board.rows),
                  )"
                :key="'craft-' + c.x + ',' + c.y"
                class="preview craft-preview"
                :class="{ bad: craftPreview.bad }"
                :style="{ gridColumn: c.x + 1, gridRow: (c.y % board.rows) + 1 }"
              ></div>
              <div
                v-if="!craftPreview.bad && z === 'gear' && !isBag(craftPreview.spot)"
                class="craft-stars"
                :style="position(craftPreview.spot)"
              >
                <i v-for="(s, k) in marks(craftPreview.spot)" :key="k" class="star" :style="s">★</i>
              </div>
            </template>
          </div>
          <div class="legend" v-if="z === 'gear'">
            <span>★ {{ board.beltLinks().length }} 连线</span>　{{
              bonusList || '拖动包柄移动整包 · 拖动图标移动单件'
            }}
          </div>
          <div v-else class="legend">
            {{
              finiteCarry
                ? '双击快速转移　·　可选中物品丢到地面腾格　·　Ctrl Z 撤销'
                : '双击快速转移　·　R / 右键旋转　·　Esc 取消'
            }}
          </div>
        </article>
      </div>
      <div
        v-if="finiteCarry && groundItems.length"
        class="ground-tray"
        data-testid="kit-ground-tray"
        :inert="blocked || carrying"
      >
        <div class="ground-head">
          <b>地面暂存 · {{ groundItems.length }} 件</b>
          <small
            >主背包限 4×4（16 格）；地面物品不可黑市抵扣或撤离折算，出发将永久舍弃（共
            ◆{{ groundValue }}）</small
          >
        </div>
        <div class="ground-list">
          <div
            v-for="g in groundItems"
            :key="g.uid"
            class="ground-chip"
            :class="{ chosen: selected === g.uid, ready: relevant.has(g.uid) }"
            :data-item="g.id"
            :data-uid="g.uid"
            @click="select(g)"
            @dblclick="pickupGroundItem(g)"
          >
            <img :src="def(g).icon" alt="" draggable="false" />
            <span
              >{{ name(g) }}<template v-if="(g.count ?? 1) > 1"> ×{{ g.count }}</template></span
            >
            <u v-if="!(run.isExtractionMode && run.stageIndex === 0)">◆{{ itemVal(g) }}</u>
            <button
              type="button"
              class="ground-pick"
              :data-testid="'kit-ground-pick-' + g.id"
              @click.stop="pickupGroundItem(g)"
            >
              装回
            </button>
          </div>
        </div>
      </div>
      <div v-if="drag?.active" class="inspect swapping" data-testid="kit-swap-preview">
        <div class="summary">
          <b>{{ name(drag.item) }}</b>
          <span v-if="chain" class="craft-note" data-testid="kit-pending"
            >待放置 {{ chain.queue.length }} 件</span
          >
          <p :class="{ invalid: target?.error }" aria-live="polite">{{ dropHint }}</p>
        </div>
        <div class="queue" v-if="chain?.queue.length">
          <div v-for="({ item }, k) in chain.queue" :key="item.uid" :class="{ first: k === 0 }">
            <img :src="def(item).icon" :alt="name(item)" /><span>{{ k + 1 }}</span>
          </div>
        </div>
      </div>
      <div v-else class="inspect" :inert="blocked">
        <div class="summary">
          <b>{{ current ? name(current) : '整备提示' }}</b>
          <span v-if="craftHeadline" class="craft-note" :class="{ invalid: craftPreview?.bad }">{{
            craftHeadline
          }}</span>
          <p data-testid="kit-item-hint" :class="{ invalid: craftPreview?.bad }">{{ help }}</p>
        </div>
        <div v-if="current" class="ops">
          <button
            @click="onGround ? pickupGroundItem(current) : transfer(current)"
            :data-testid="onGround ? 'kit-pickup-ground' : inventory ? 'run-equip' : 'run-stow'"
          >
            {{ onGround ? '装回背包' : inventory ? '放入装备栏' : '收回主背包' }}
          </button>
          <button v-if="!onGround" @click="rotate">旋转</button>
          <button
            v-if="finiteCarry && !custom && !isBag(current) && !onGround"
            :disabled="locked.has(selected)"
            data-testid="kit-discard-ground"
            @click="discardSelectedToGround"
          >
            丢到地面
          </button>
          <button @click="toggleLock">{{ locked.has(selected) ? '解除锁定' : '锁定合成' }}</button>
          <button
            v-if="currentRepairInfo"
            :disabled="!currentRepairInfo.material"
            data-testid="kit-repair-weapon"
            @click="repairSelectedWeapon"
          >
            用{{ currentRepairInfo.matName }}修理 (+{{ showSupplyHints ? currentRepairInfo.after - currentRepairInfo.cur : currentRepairInfo.gain }})
          </button>
          <button
            v-if="stashReturn && !isBag(current)"
            :disabled="!stashReturn.ok"
            :title="stashReturn.ok ? '按取出时的原值存回' : stashReturn.reason"
            data-testid="kit-stow-stash"
            @click="stowSelectedToStash"
          >
            {{ stashReturn.ok ? '存回局外仓 ×' + stashReturn.item.count + ' · ◆' + stashReturn.item.value : stashReturn.reason }}
          </button>
          <template
            v-if="
              !custom && inventory && !isBag(current) && !locked.has(selected) && (def(current).stackLimit ?? 1) === 1
            "
          >
            <template v-for="id in (['hand_axe','steel_pipe'] as const)" :key="id">
              <button v-if="board.placed.some(i=>i.id===id && (i.durability ?? 60)<60)"
                @click="salvage(id)">拆修{{ def(id).name }}</button>
            </template>
            <button @click="salvage('ammo')">拆成弹药</button>
            <button :disabled="run.knife >= (run.maxKnife ?? 100)" @click="salvage('knife')">拆解修刀</button>
          </template>
        </div>
      </div>
      <div v-if="departureHints.length" class="departure" data-testid="kit-departure" :inert="blocked || carrying">
        <b>出发提醒</b>
        <div v-for="hint in departureHints" :key="hint.target?.uid ?? hint.message">
          <span>{{ hint.message }}</span>
          <button @click="inspectDepartureItem(hint.target)">{{ hint.action }}</button>
        </div>
      </div>
      <footer :inert="blocked" :class="{ 'supply-choices': supplyChoices.length }">
        <button v-if="drag?.following" @click="cancel">取消换位 <small>Esc</small></button>
        <button v-else :disabled="carrying || !board.history.canUndo()" @click="undo">
          撤销 <small>Ctrl Z</small>
        </button>
        <button :disabled="carrying" @click="panel = 'recipes'" data-testid="kit-recipes">
          合成图鉴 · {{ recipes.length }}
        </button>
        <button
          v-for="(f, k) in !carrying ? footerRecipes : []"
          :key="f.id + ':' + f.input.map((i) => i.uid).join('/')"
          class="craft"
          :data-testid="k === 0 ? 'kit-combine' : 'kit-combine-' + k"
          :data-craft="f.id"
          @mouseenter="hoveredRecipe = f"
          @mouseleave="hoveredRecipe = undefined"
          @focus="hoveredRecipe = f"
          @blur="hoveredRecipe = undefined"
          @click="craft(f)"
        >
          合成{{ showSupplyHints ? outputName(board, f.id, f.result) : def(f.result).name }}{{ formulaSuffix(f, footerRecipes) }}
          <small v-if="supplyChoices.length">{{ f.zone === 'gear' ? '装备栏' : '主背包' }}</small>
        </button>
        <span class="msg" aria-live="polite">{{ carrying ? 'R / 右键旋转　·　Esc 取消' : message }}</span>
        <button
          class="start push"
          data-testid="run-start-combat"
          :disabled="(!custom && !ready) || !!drag || blocked || !!task"
          @click="depart"
        >
          {{
            task
              ? '请完成当前目标'
              : blocked
                ? '先选补给'
                : ready
                  ? lesson === 4
                    ? groundItems.length
                      ? `舍弃地面 ${groundItems.length} 件并进梯　→`
                      : '进入升降梯　→'
                    : groundItems.length
                      ? `舍弃地面 ${groundItems.length} 件出发　→`
                      : '出发迎战　→'
                  : custom
                    ? '徒手出战　→'
                    : '请装备武器'
          }}
        </button>
      </footer>
    </div>
    <div v-if="drag?.active" class="ghost" :style="floating">
      <div v-if="isBag(drag.item)" :class="['pack-art', drag.item.id]"><i></i><i></i><b>⠿</b></div>
      <template v-else>
        <img
          :src="def(drag.item).icon"
          :style="iconStyle({ ...drag.item, rotation: drag.rotation })"
          alt=""
        />
        <i
          v-for="(s, k) in marks({ ...drag.item, rotation: drag.rotation })"
          :key="k"
          class="star"
          :style="s"
          >★</i
        >
      </template>
      <span>{{ name(drag.item) }} · {{ drag.rotation * 90 }}°</span>
    </div>
    <div v-if="panel" class="shade" @click.self="panel = ''; hoveredRecipe = undefined">
      <div class="panel">
        <button class="close" @click="panel = ''; hoveredRecipe = undefined">关闭　×</button>
        <template v-if="panel === 'recipes'">
          <h2>合成图鉴</h2>
          <p class="recipe-preview" :class="{ active: !!craftPreview, invalid: craftPreview?.bad }">
            {{
              craftPreview
                ? (showSupplyHints ? craftHeadline : def(craftPreview.formula.result).name) + ' · ' + craftPreview.detail
                : board.directCraft
                  ? '材料齐备即可直接合成（无需挪动贴边）。锁定的物品不参与消耗，悬停可预览材料竞争与余量。'
                  : '在同一网格内让材料贴边相邻。锁定的物品不参与合成。悬停合成键可预览消耗与收益。'
            }}
          </p>
          <div class="recipe" v-for="r in recipeIndex" :key="r.id">
            <div>
              <b>{{ r.ingredients.map((id) => def(id).name).join(' ＋ ') }} → {{ showSupplyHints ? outputName(board, r.id, r.resultId) : def(r.resultId).name }}</b>
              <small v-if="recipeHints[r.id]" class="recipe-obstacle">{{ recipeHints[r.id] }}</small>
              <p>{{ def(r.resultId).description }}</p>
            </div>
            <button
              v-for="(f, idx) in recipes.filter((f) => f.id === r.id)"
              :key="f.input.map((i) => i.uid).join('/')"
              :data-testid="idx === 0 ? 'run-craft-' + f.id : 'run-craft-' + f.id + '-' + idx"
              class="craft"
              @mouseenter="hoveredRecipe = f"
              @mouseleave="hoveredRecipe = undefined"
              @focus="hoveredRecipe = f"
              @blur="hoveredRecipe = undefined"
              @click="craft(f)"
            >
              {{ f.zone === 'gear' ? '装备栏' : '主背包' }}合成{{
                formulaSuffix(
                  f,
                  recipes.filter((x) => x.id === r.id),
                )
              }}
            </button>
          </div>
        </template>
        <template v-if="panel === 'intel'">
          <h2>{{ wave.label }}</h2>
          <p>{{ wave.desc }}</p>
          <p v-if="mod">{{ mod.name }} · {{ mod.desc }}</p>
          <p v-for="(enemy, k) in wave.enemies" :key="k">
            {{ enemy.spec.hidden ? '未知重装目标' : enemy.spec.name }}　{{ enemy.distance.toFixed(1) }} m
          </p>
        </template>
        <template v-if="panel === 'stash'">
          <h2>局外整备仓 &amp; 特勤养成</h2>
          <p>
            配给点 <b>◆{{ metaProfile.supplyPoints }}</b>　·　仓库容量
            <b>{{ metaProfile.stash.length }} / {{ STASH_CAPACITY }}</b>　·　累计安全撤离
            <b>{{ metaProfile.extractions }}</b> 次（取出物资在出发时扣除，阵亡可能遗失）
          </p>
          <div v-if="metaProfile.stash.length === 0" class="recipe">
            <div>
              <b>局外仓库暂无存货</b>
              <p>成功在撤离点（每 5 房）带出的装备与异形遗物会存入此处，供下局出发前自由提取带入。</p>
            </div>
          </div>
          <div v-for="st in metaProfile.stash" :key="st.stashUid" class="recipe">
            <div>
              <b>{{ st.name }} <span v-if="st.count > 1">×{{ st.count }}</span> · ◆{{ st.value }}</b>
              <p>{{ def(st.id)?.description ?? '撤离缴获物资' }}</p>
            </div>
            <div class="ops">
              <button class="craft" :data-testid="'stash-take-' + st.id" @click="takeStashToBag(st.stashUid)">
                取出入包
              </button>
              <button @click="cashOutStash(st.stashUid)">变现 +◆{{ st.value }}</button>
            </div>
          </div>
          <h3 style="margin: 14px 0 6px; font-size: 15px">局外永久特勤养成</h3>
          <div v-for="up in META_UPGRADE_DEFS" :key="up.key" class="recipe">
            <div>
              <b>{{ up.title }}（Lv.{{ metaProfile.upgrades[up.key] }} / {{ up.costs.length }}）</b>
              <p>当前：{{ up.tiers[metaProfile.upgrades[up.key]] }}</p>
            </div>
            <button
              :disabled="
                metaProfile.upgrades[up.key] >= up.costs.length ||
                metaProfile.supplyPoints < up.costs[metaProfile.upgrades[up.key]]
              "
              :data-testid="'prep-upgrade-' + up.key"
              @click="upgradeMetaInPrep(up.key)"
            >
              {{
                metaProfile.upgrades[up.key] >= up.costs.length
                  ? '已满级'
                  : `升级 ◆${up.costs[metaProfile.upgrades[up.key]]}`
              }}
            </button>
          </div>
        </template>
        <template v-if="panel === 'options'">
          <h2>行动设置</h2>
          <p>画面风格</p>
          <slot />
          <template v-if="!custom && !run.stageIndex && lesson === undefined"
            ><p>切换种子将重置本局整备</p>
            <div class="ops">
              <button v-for="n in BENCHMARK_SEEDS" :key="n" @click="emit('seed', n)">#{{ n }}</button>
              <button @click="emit('seed', Math.floor(Math.random() * 9999) + 1)">随机新局</button>
            </div></template
          >
        </template>
      </div>
    </div>
  </section>
</template>

<style scoped src="./field-kit.css"></style>
