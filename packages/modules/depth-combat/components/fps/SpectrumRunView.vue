<script setup lang="ts">
import { SPECTRUM_RUN_WEAPONS } from '../../engine/fps-weapons';
import { strikeMotion } from './close-combat';
import { FirearmMotion, firearmModel } from '../../engine/firearm-motion';
import { MOVE_LIMIT } from '../../../../combat-core/tactical';
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { movementSnapshot } from '../../../../combat-core/corridor-movement';
import { DrillView } from './drill-view';
import MovementHud from './MovementHud.vue';
import { loadRecord, saveRunResult, loadSpectrumStyle, STYLE_OPTIONS, type SavedRunRecord } from './spectrum-profile';
import art from '@combat-art';
import type { CaseInstance } from '../../../../shared/case/engine/case-board';
import CaseCanvas from '../../../../shared/case/components/CaseCanvas.vue';
import {
  CORRIDOR_STYLE_LABELS,
  saveCorridorStyle,
  type CorridorStylePresetId,
  type Ps1ResolutionTier,
} from '../hud/corridor-postfx';
import { FOAM_BG } from '../hud/combat-art/items';
import { CORRIDOR_TEXTURES } from '../hud/combat-art/corridor';
import { type TacticalCorridorTextures } from '../../../../combat-view/tactical-corridor';
import { roomSurface } from '../../../../combat-space/tactical-projection';
import {
  SPECTRUM_ENEMY_ART,
  SPECTRUM_HANDS_ART,
  SPECTRUM_PROP_ART,
  SPECTRUM_ROUTE_ART,
  resolveSpectrumItemArt,
} from '../hud/combat-art/spectrum';
import { legY, SpriteAssetBank } from '../hud/fps-sprite-collider';
import { FPS_JUICE_PRESETS, type FpsJuiceConfig, type FpsWeaponSpec } from '../../engine/fps-weapons';
import {
  applyRecoilImpulse,
  cancelReload,
  computeZoom,
  createFpsAimState,
  getAimScreenPos,
  spectrumShotPoints,
  WEAPON_RAISED,
  screenToWorld,
  stepFpsAim,
  stepProjectiles,
  worldToScreen,
  type FpsCamera,
  type FpsViewport,
} from '../../engine/fps-ballistics';
import { PlaceholderSfx } from './fps-placeholder-sfx';
import { FpsVfxPool, type ImpactMaterial } from '../hud/fps-vfx';
import { FALL_SECONDS } from './enemy-motion';
import type { Part } from '../../engine/track';
import {
  FPS_RUN_PRESETS,
  createFpsRunCatalog,
  diagnoseCaseAttachments,
  type FpsRunPresetId,
} from '../../engine/fps-run-catalog';
import {
  BENCHMARK_SEEDS,
  FpsRunController,
  loadingBayWave,
  type RunRouteChoice,
} from '../../engine/fps-run';
import {
  CORRIDOR_MUTATORS,
  CORRIDOR_GRAB, GRAB,
  ENEMY_SPECS,
  PART_DRILL_THROWER,
  type ArenaEvent,
  type FpsArenaEngine,
} from '../../engine/fps-arena-engine';
import {
  FPS_WORLD_H,
  FPS_WORLD_W,
  computeWorldEnemies,
  computeWorldProps,
  getWorldEnemyCenter,
  hitTestWorldAll,
  renderFpsCombatCanvas,
  spawnArenaEventFeedback,
  type WorldPropLayout,
} from './fps-stage-helpers';

declare const __RUINALIKE_TEST_HOOK__: boolean | undefined;

const props = withDefaults(
  defineProps<{
    initialPreset?: FpsRunPresetId;
    initialSeed?: number;
    standalone?: boolean;
    drill?: boolean;
    renderStyle?: CorridorStylePresetId;
    ps1Tier?: Ps1ResolutionTier;
  }>(),
  {
    initialPreset: 'precision_exec',
    initialSeed: 42,
    standalone: false,
    renderStyle: undefined,
    ps1Tier: undefined,
  },
);

const emit = defineEmits<{
  (e: 'exit-title'): void;
  (e: 'style-change', payload: { preset: CorridorStylePresetId; ps1Tier: Ps1ResolutionTier }): void;
  (e: 'record-updated', record: SavedRunRecord): void;
}>();

const runCatalog = createFpsRunCatalog();
for (const item of Object.values(runCatalog.items)) {
  item.icon = resolveSpectrumItemArt(item.id, item.name);
}

const run = new FpsRunController(props.initialSeed, runCatalog);
if (props.initialPreset && props.initialPreset !== 'precision_exec') {
  run.applyPreset(props.initialPreset);
}

const aim = createFpsAimState(FPS_WORLD_W, FPS_WORLD_H);
const vfx = new FpsVfxPool();
const spriteBank = new SpriteAssetBank();
const corridorTextures: TacticalCorridorTextures = {};
const sfx = new PlaceholderSfx();
const sfxEnabled = ref(false);
const juice: FpsJuiceConfig = { ...FPS_JUICE_PRESETS.tactical, flash: false, vfx: false, hitstop: false };

const stageEl = ref<HTMLElement | null>(null);
const fpsCanvasEl = ref<HTMLCanvasElement | null>(null);
const pauseCaseOpen = ref(false);
const uiTick = ref(0);
const caseRev = ref(0);
const statusToast = ref('箱内装备随身出战，托盘物品留在战间。将配件的星标对准武器。');
const selectedUid = ref<string | null>(null);
const packCanvas = ref<InstanceType<typeof CaseCanvas>>();
const hovered = ref<CaseInstance | null>(null);
const previewText = ref('');
const pick = ref<{ mode: 'board' | 'tray'; uid: string; itemId: string; rotation: number; originRot: number } | null>(null);
const stageSize = ref({ width: 960, height: 640 });
const baseScale = ref(1);
const record = ref<SavedRunRecord>(loadRecord());
let impact: {source?: string; kind: string; side: string; height: string; timer: number} | undefined;
let kickTimer = 0;
let knifeSlashTimer = 0;
let knifeHeldSinceMs = 0;
let knifeThrustProgress = 0;
const drillModes = ['1v1 博弈','快劈重劈','扑抓脱困','后排飞斧','三敌控场','最后一挡','部位拆解','四枪实战','双敌逼近'];
let drillView: DrillView | undefined;
let lookX = .5, lookY = .5;
let raisedView: { x: number; y: number; yaw: number; pitch: number } | undefined;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
function drillSnapshot(c: FpsArenaEngine) {
  const player = c.corridor!;
  return {
    position: movementSnapshot(player),
    front: c.frontEnemy?.uid,
    frontFlash: c.frontEnemy ? player.frontFlash : 0,
    grabWarning: !c.interaction && !c.grabbedByUid && c.livingEnemies.some(e => e.chargeMs > 0 && e.tacticalAttack?.isGrab),
    boxes: player.boxes,
    notice: c.interaction ? '' : c.getExecutionTarget() ? 'F  踢开' :
      c.getProneFinishTarget() ? (c.knife >= 18 ? 'F  处决' : '刀耐久不足') :
      player.frontBlocked ? '前排拦截 · 击退或击杀' :
      player.shelter ? (c.tactical?.aiming ? '探身中 · 松开右键缩回' : '蹲藏 · 右键探身') : '',
    enemies: c.livingEnemies.filter(e => e.distance >= -4 && e.distance <= 12)
      .map(e => ({ bay: e.uid, x: e.lanePosition ?? 0, z: player.z + e.distance })),
  };
}
const drillHud = shallowRef<ReturnType<typeof drillSnapshot>>();
const LOADING_DRILL = 8;
const LAST_GUARD_DRILL = 5;
const PARTS_DRILL = 6;
const FIREARMS_DRILL = 7;
const drillMode = ref(0);
const partsResult = ref('');
const previousPartsResult = ref('');

function togglePlaceholderSfx(): void {
  sfxEnabled.value = sfx.toggle();
}
const savedStyle = loadSpectrumStyle();
const renderStyle = ref<CorridorStylePresetId>(props.renderStyle ?? savedStyle.preset);
const ps1Tier = ref<Ps1ResolutionTier>(props.ps1Tier ?? savedStyle.ps1Tier);

watch(
  () => props.renderStyle,
  (val) => {
    if (val && val !== renderStyle.value) renderStyle.value = val;
  },
);
watch(
  () => props.ps1Tier,
  (val) => {
    if (val && val !== ps1Tier.value) ps1Tier.value = val;
  },
);

function setRenderStyle(preset: CorridorStylePresetId): void {
  renderStyle.value = preset;
  saveCorridorStyle(preset, ps1Tier.value);
  emit('style-change', { preset, ps1Tier: ps1Tier.value });
}



let worldSpriteCanvas: HTMLCanvasElement | null = null;
let propScratchCanvas: HTMLCanvasElement | null = null;
let resizeObserver: ResizeObserver | null = null;
let rafId = 0;
let lastFrameTs = 0;
let mouseDown = false;
let alternateDown = false;
let lastShot: { x: number; y: number } | null = null;
let rmbDown = false;
let breathDown = false;
const held = new Set<string>();
function direction() {
  return Number(held.has('KeyD') || held.has('ArrowRight')) - Number(held.has('KeyA') || held.has('ArrowLeft'));
}
let mouseX = 480;
let mouseY = 300;
let lastMuzzle = { x: 760, y: 460 };
let lockedEnemyUids: string[] = [];
let lockScanCooldown = 0;
let pendingCompleteTimer = 0;
let resultRecordedForRun = false;

function currentCombat(): FpsArenaEngine | null {
  return run.activeCombat;
}

function getViewport(): FpsViewport {
  return {
    width: stageSize.value.width,
    height: stageSize.value.height,
    worldW: FPS_WORLD_W,
    worldH: FPS_WORLD_H,
    baseScale: baseScale.value,
  };
}

function currentWeapon(): FpsWeaponSpec {
  const c = currentCombat();
  if (c) return c.activeWeapon;
  return {
    id: 'sls_pistol',
    tab: 0,
    name: '银鹰手枪',
    short: '手枪',
    badge: '',
    paradigm: 'hitscan',
    optic: 'iron',
    resType: 'ammo',
    magSize: 10,
    reloadTime: 1.1,
    rpm: 360,
    auto: false,
    damage: 24,
    pellets: 1,
    range: 14,
    hipSpread: 28,
    adsSpread: 4,
    focusDuration: 0.4,
    bloomPerShot: 14,
    maxBloom: 42,
    adsZoom: 1.24,
    adsSpeed: 8.6,
    recoilPitch: 14,
    recoilYaw: 4.5,
    shake: 6.2,
    kickBack: 26,
    swayAmp: 3.6,
    ap: false,
    shell: 'brass',
    flashColor: '#ffbe63',
    info: { tag: '', paradigm: '', ballistics: '', alt: '', feel: '' },
  };
}

function isFirearm(c: FpsArenaEngine) {
  return Boolean(c.tactical && c.activeSlot.kind === 'weapon' && firearmModel(c.activeWeapon.id));
}

const gun = new class extends FirearmMotion {
  feedback = true;
  shoulderAim = true;
  aim = aim;
  get weapon() { return currentWeapon(); }
  get viewport() { return getViewport(); }
  get pointer() { return { x: mouseX, y: mouseY }; }
  get position() { return (currentCombat()?.tactical?.position ?? 0) / MOVE_LIMIT; }
  get cam() { return getCam(); }
  get ready() { const c = currentCombat(); return !!c && weaponRaised(c); }
  get aiming() { const c = currentCombat(); return !!c && canRaise(c); }
  get reserve() { return currentCombat()?.activeAmmo?.reserve ?? 0; }
  get count() { return currentCombat()?.activeAmmo?.mag ?? 0; }
  get spreadMultiplier() { return this.weapon.id === 'm870_shotgun' ? this.weapon.adsSpread / SPECTRUM_RUN_WEAPONS.m870_shotgun.adsSpread : 1; }
}();
let cycleRemaining = 0;
function sightFor(c: FpsArenaEngine) {
  return isFirearm(c) ? gun.sight : getAimScreenPos({ mouseX, mouseY }, aim);
}

function getCam(): FpsCamera {
  const motion = strikeMotion(currentCombat()?.interaction, reducedMotion.matches);
  const recoil = !reducedMotion.matches && currentCombat()?.corridor && impact?.kind === 'hurt'
    ? Math.sin((.32-impact.timer)*30)*Math.pow(impact.timer/.32,2) : 0;
  const weapon = currentWeapon();
  const zoom = computeZoom(weapon, aim.adsProgress);
  const normal = Math.min(1.16, zoom);
  const scope = weapon.id === 'm24_sniper' && !aim.reloading && aim.adsProgress > 0.58;
  // Anchor ordinary magnification at the initial sight line, then magnify the scope around the live pointer.
  const vp = getViewport();
  const pivot = raisedView && vp.baseScale > 0 ? (1 - 1 / normal) / vp.baseScale : 0;
  const offset = scope && vp.baseScale > 0 ? (1 / normal - 1 / zoom) / vp.baseScale : 0;
  return {
    camX: aim.camX + ((raisedView?.x ?? .5) - .5) * vp.width * pivot + (mouseX - vp.width / 2) * offset,
    camY: aim.camY + ((raisedView?.y ?? .5) - .5) * vp.height * pivot + (mouseY - vp.height / 2) * offset,
    zoom: motion.zoom * (scope ? zoom : normal) * (reducedMotion.matches ? 1 : 1 - .074 * Math.sin((currentCombat()?.corridor?.pulse ?? 0) * Math.PI)),
    shakeX: motion.x + recoil * ((impact?.side === 'left' ? 1 : -1) * (impact?.source === 'heavy' ? 2 : 11)),
    shakeY: motion.y + recoil * (impact?.source === 'heavy' ? -16 : 6),
  };
}

function emitFeedback(c: FpsArenaEngine, events: readonly ArenaEvent[], fx: number, fy: number): void {
  for (const ev of events) {
    if (ev.sfx) sfx.play(ev.sfx);
    if (ev.focusBoost) {
      aim.focusProgress = 1;
      aim.bloom = 0;
    }
    if (!c.interaction && ev.hitSource !== 'wood' && ev.strikeHeight && ['hurt','block','parry','dodge','crouch_evade','safe'].includes(ev.kind)) {
      impact = {source:ev.hitSource,kind:ev.kind, side:ev.laneSide ?? 'center', height:ev.strikeHeight, timer:.32};
    }
  }
  spawnArenaEventFeedback(c, events, fx, fy, {
    aim,
    vfx,
    juice,
    applyResourceRefunds: true,
    respectJuiceToggles: true,
  });
}

// ---------- Prep Phase Computed & Actions ----------
const boardLinks = computed(() => {
  void caseRev.value;
  return run.board.beltLinks();
});

const modDiagnostics = computed(() => {
  void caseRev.value;
  return diagnoseCaseAttachments(run.board);
});

const unlinkedUids = computed(() =>
  modDiagnostics.value.filter((d) => d.status !== 'active').map((d) => d.uid),
);

const boardAmmoSummary = computed(() => {
  void caseRev.value;
  const sum = (id: string) =>
    run.board.placed.filter((i) => i.id === id).reduce((s, i) => s + (i.count ?? 1), 0);
  return {
    pistol: sum('pistol_round'),
    shell: sum('shell_round'),
    heavy: sum('heavy_round'),
  };
});

const boardPlacedWeapons = computed(() => {
  void caseRev.value;
  return run.board.placed
    .filter((i) => {
      const d = run.board.getDef(i);
      return d?.type === 'weapon' || i.id === 'combat_knife';
    })
    .map((i) => ({ uid: i.uid, id: i.id, name: run.board.getDef(i)?.name ?? i.id }));
});

const boardRecipes = computed(() => {
  void caseRev.value;
  return (runCatalog.recipes ?? []).map((r) => {
    const ok = r.ingredients.every((ing) =>
      [...run.board.placed, ...run.board.tray].some((i) => i.id === ing),
    );
    return { ...r, available: ok };
  });
});

const nextWaveMutator = computed(() => {
  void uiTick.value;
  return run.nextWave.mutator ? CORRIDOR_MUTATORS[run.nextWave.mutator] : null;
});

function selectPreset(id: FpsRunPresetId): void {
  pick.value = null;
  selectedUid.value = null;
  if (run.applyPreset(id)) {
    resetPackHistory();
    caseRev.value++;
    uiTick.value++;
    const p = FPS_RUN_PRESETS.find((x) => x.id === id);
    statusToast.value = `已载入流派「${p?.name ?? id}」：星标配件已自动连线生效！`;
  }
}

function switchSeed(newSeed: number): void {
  const preset = run.activePreset;
  run.restart(newSeed);
  if (preset) run.applyPreset(preset);
  resetPackHistory();
  resultRecordedForRun = false;
  vfx.clear();
  caseRev.value++;
  uiTick.value++;
  statusToast.value = `已切换至种子 #${newSeed}：走廊词条、敌距、蓝图与路线已确定性刷新！`;
}

function randomSeedRun(): void {
  switchSeed(Math.floor(1 + Math.random() * 9999));
}

function onCraft(recipeId: string): void {
  const res = run.craftRecipe(recipeId);
  if (res.ok) resetPackHistory();
  caseRev.value++;
  uiTick.value++;
  if (res.ok) {
    const name = run.board.getDef(res.resultId ?? '')?.name ?? res.resultId;
    statusToast.value = `合成成功：获得「${name}」（若箱内有空位已自动摆放）`;
  } else {
    statusToast.value = `合成失败：${res.reason ?? '材料不足或已互斥消耗'}`;
  }
}

function onSalvageTray(uid: string, mode: 'ammo' | 'knife'): void {
  if (pick.value?.uid === uid) pick.value = null;
  const res = run.salvageTrayItem(uid, mode);
  if (res.ok) resetPackHistory();
  caseRev.value++;
  uiTick.value++;
  statusToast.value = res.note;
}

const selectedItem = computed(() => {
  void caseRev.value;
  const item = pick.value?.itemId ?? hovered.value?.id ??
    [...run.board.placed, ...run.board.tray].find(i => i.uid === selectedUid.value)?.id;
  return item ? run.board.getDef(item) : undefined;
});

const trayItems = computed(() => {
  void caseRev.value;
  return run.board.tray.map((inst) => ({
    inst,
    ammo: (run.board.getDef(inst)?.stackLimit ?? 1) > 1,
    name: run.board.getDef(inst)?.name ?? inst.id,
    desc: run.board.getDef(inst)?.description ?? '',
    icon: resolveSpectrumItemArt(inst.id, run.board.getDef(inst)?.name ?? inst.id),
  }));
});

function transferItem(uid: string, toTray: boolean): void {
  const ok = toTray ? run.board.moveToTray(uid, true).ok : run.placeFirstFit(uid);
  if (!ok) {
    statusToast.value = '没有足够的连续空格。选中箱内物品，移回托盘后再试。';
    return;
  }
  selectedUid.value = null;
  pick.value = null;
  caseRev.value++;
  const link = modDiagnostics.value.find(d => d.uid === uid);
  statusToast.value = toTray ? '已放回托盘，本战不携带。' :
    link ? link.name + ' · ' + link.reason : '已入箱，本战可用。';
}

function resetPackHistory() {
  run.board.history.clear();
  hovered.value = null;
  selectedUid.value = null;
  pick.value = null;
}
resetPackHistory();
function undoPack() {
  if (pick.value || !run.board.undo()) return;
  selectedUid.value = null;
  hovered.value = null;
  caseRev.value++;
  statusToast.value = '已撤销上次摆放。';
}
function onPickBoard(inst: CaseInstance): void {
  selectedUid.value = inst.uid;
  pick.value = { mode: 'board', uid: inst.uid, itemId: inst.id, rotation: inst.rotation, originRot: inst.rotation };
}
function onPickTray(inst: CaseInstance, event: MouseEvent): void {
  packCanvas.value?.trayDrag(event);
  selectedUid.value = inst.uid;
  pick.value = { mode: 'tray', uid: inst.uid, itemId: inst.id, rotation: inst.rotation, originRot: inst.rotation };
}
function onPlaceAt(x: number, y: number): void {
  const p = pick.value;
  if (!p) return;
  const res =
    p.mode === 'board'
      ? run.board.moveOnBoard(p.uid, x, y, p.rotation)
      : run.board.placeFromTray(p.uid, x, y, p.rotation);
  if (res.ok) {
    pick.value = null;
    caseRev.value++;
    hovered.value = null;
    statusToast.value = '摆放已更新，星标诊断实时刷新！';
  } else {
    statusToast.value = '格位不足或重叠，按 R 旋转或换位置放置。';
  }
}
function rotatePick(): void {
  if (pick.value) pick.value.rotation = (pick.value.rotation + 1) % 4;
}

function startDrill(mode: number) {
  if (pendingCompleteTimer) window.clearTimeout(pendingCompleteTimer);
  pendingCompleteTimer = 0;
  drillMode.value = mode;
  if (partsResult.value) previousPartsResult.value = partsResult.value;
  partsResult.value = '';
  run.restart(42);
  run.board.placed = [];
  run.board.tray = [];
  run.board.rebuildOccupancy();
  const put = (id: string, x: number, y: number, count = 1) => {
    const added = run.board.addItemToTray(id, count);
    const inst = added[0] ?? run.board.tray.find((t) => t.id === id);
    if (inst) run.board.placeFromTray(inst.uid, x, y, 0);
  };
  put('sls_pistol', 0, 0);
  if (mode === FIREARMS_DRILL || mode === LOADING_DRILL) {
    put('vector_smg', 2, 0);
    put('m870_shotgun', 0, 2);
    put('m24_sniper', 3, 2);
    put('combat_knife', 6, 0);
    for (const x of [4, 5]) for (const y of [0, 1]) put('pistol_round', x, y, 10);
    put('shell_round', 6, 2, 4);
    put('heavy_round', 6, 3, 8);
  } else {
    put('combat_knife', 6, 0);
    if (mode === LAST_GUARD_DRILL) run.knife = 2;
    else for (const x of [3, 4, 5]) put('pistol_round', x, 0, 10);
  }
  run.board.rebuildOccupancy();
  run.nextWave = mode === LOADING_DRILL ? loadingBayWave() : {
    room: mode === FIREARMS_DRILL ? 'junction' : 'corridor',
    key: 'drill',
    label: mode === 0 ? '1v1 核心博弈' : '攻防练习',
    desc: '',
    enemies: mode === 4 ? [4, 4.2, 4.4].map(distance => ({ spec: ENEMY_SPECS.infected, distance }))
      : mode === FIREARMS_DRILL ? [
      {spec: ENEMY_SPECS.infected, distance: 4},
      {spec: ENEMY_SPECS.thrower, distance: 8.5},
      {spec: ENEMY_SPECS.infected, distance: 5.5},
    ] : mode === 3 ? [{spec: ENEMY_SPECS.thrower, distance: 7.5}]
      : mode === PARTS_DRILL ? [{spec: PART_DRILL_THROWER, distance: 5.2}]
      : [{spec: ENEMY_SPECS.infected, distance: mode === 0 ? 5.2 : 4}],
  };
  startRunCombat();
}

function startRunCombat(): void {
  impact = undefined;
  fallAge.clear();
  kickTimer = 0;
  knifeSlashTimer = 0;
  knifeHeldSinceMs = 0;
  knifeThrustProgress = 0;
  pick.value = null;
  pauseCaseOpen.value = false;
  vfx.clear();
  lockedEnemyUids = [];
  gun.clock = gun.fatigue = cycleRemaining = 0;
  Object.assign(aim, createFpsAimState(FPS_WORLD_W, FPS_WORLD_H));
  releaseCombatInputs();
  lastShot = null;
  selectedUid.value = null;
  const combat = run.startCombat(props.drill ? 'practice' : 'run');
  lookX = lookY = .5;
  drillHud.value = drillSnapshot(combat);
  if (props.drill && drillMode.value === LAST_GUARD_DRILL) {
    combat.selectSlot(combat.slots.findIndex((slot) => slot.key === 'combat_knife'));
  }
  uiTick.value++;
  caseRev.value++;
  window.setTimeout(() => {
    updateSizes();
  }, 30);
}

function finishCombatNow(): void {
  if (pendingCompleteTimer) {
    window.clearTimeout(pendingCompleteTimer);
    pendingCompleteTimer = 0;
  }
  run.completeCombat();
  if (run.phase === 'ended' && !resultRecordedForRun) {
    resultRecordedForRun = true;
    const sum = run.buildRunSummary();
    record.value = saveRunResult(sum.grade, sum.outcome === 'victory');
    emit('record-updated', record.value);
  }
  mouseDown = false;
  rmbDown = false;
  held.clear();
  breathDown = false;
  uiTick.value++;
  caseRev.value++;
}

function goToDraft(): void {
  run.advanceFromReport();
  uiTick.value++;
}

function pickDraft(draftId: string): void {
  if (run.chooseDraft(draftId)) {
    caseRev.value++;
    uiTick.value++;
    statusToast.value = '蓝图已加入备品托盘！';
  }
}

function skipDraft(): void {
  run.skipDraftForRest();
  uiTick.value++;
  statusToast.value = '跳过蓝图，休整恢复 +15 HP 与 +12 刀耐久！';
}

function pickRoute(routeId: RunRouteChoice['id']): void {
  run.chooseRoute(routeId);
  resetPackHistory();
  caseRev.value++;
  uiTick.value++;
  statusToast.value = `已领取路线补给，进入第 ${run.stageIndex + 1} 战整备！`;
}

function restartWholeRun(newSeed = run.seed): void {
  run.restart(newSeed);
  resetPackHistory();
  resultRecordedForRun = false;
  vfx.clear();
  pauseCaseOpen.value = false;
  caseRev.value++;
  uiTick.value++;
  statusToast.value = `已重置为种子 #${newSeed} 第 1 战初始整备状态。`;
}

function exitToTitle(): void {
  if (pendingCompleteTimer) {
    window.clearTimeout(pendingCompleteTimer);
    pendingCompleteTimer = 0;
  }
  mouseDown = false;
  rmbDown = false;
  held.clear();
  breathDown = false;
  pauseCaseOpen.value = false;
  emit('exit-title');
}

// ---------- Combat Fire & Simulation ----------
function startReload(): void {
  const c = currentCombat();
  if (!c) return;
  const w = c.activeWeapon;
  if (w.resType === 'heat') {
    if (aim.heat > 5) {
      aim.heat = 0;
      aim.overheated = false;
    }
    return;
  }
  if (w.resType === 'mana') {
    aim.mana = 100;
    return;
  }
  if (aim.reloading || c.tactical?.guardHeld || c.grabbedByUid || !c.canReload()) return;
  cancelTrigger();
  aim.reloading = true;
  aim.reloadDuration = w.reloadTime;
  aim.reloadTimer = w.reloadTime;
  uiTick.value++;
}

function fireLockedMissiles(c: FpsArenaEngine): void {
  if (lockedEnemyUids.length === 0) return;
  const vp = getViewport();
  const cam = getCam();
  const startW = screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, cam);
  aim.mana = Math.max(0, aim.mana - 16);
  const targets = [...lockedEnemyUids];
  lockedEnemyUids = [];
  for (const tid of targets) {
    vfx.projectiles.push({
      type: 'missile',
      x: startW.x + (Math.random() - 0.5) * 26,
      y: startW.y,
      vx: (Math.random() - 0.5) * 180,
      vy: -240 - Math.random() * 80,
      g: 0,
      life: 0.45,
      maxLife: 0.45,
      damage: 42,
      radius: 6,
      aoeRadius: 0,
      targetId: tid,
    });
  }
  uiTick.value++;
}

function performKnifeAttack(c: FpsArenaEngine, mode: 'light' | 'thrust'): void {
  const events = c.triggerQuickKnife(mode);
  if (!events.length) return;
  knifeSlashTimer = mode === 'thrust' ? 0.26 : 0.2;
  aim.vmKick = Math.max(aim.vmKick, mode === 'thrust' ? 24 : 15);
  emitFeedback(c, events, FPS_WORLD_W / 2, FPS_WORLD_H / 2);
  uiTick.value++;
  checkCombatEnd(c);
}

function canRaise(c: FpsArenaEngine): boolean {
  return rmbDown && !c.paused && !c.outcome && !aim.reloading && !c.grabbedByUid &&
    !c.corridor?.dodging && !c.tactical?.dashRemaining && !c.tactical?.guardHeld && !knifeHeldSinceMs &&
    knifeSlashTimer <= 0 && kickTimer <= 0 && c.activeSlot.kind !== 'heal' &&
    c.activeWeapon.paradigm !== 'melee';
}

function showFists(c: FpsArenaEngine): boolean {
  return c.unarmed && !!(c.activeWeapon.paradigm === 'melee' || c.tactical?.guardHeld ||
    knifeHeldSinceMs || knifeSlashTimer > 0);
}

function weaponRaised(c: FpsArenaEngine): boolean {
  return canRaise(c) && aim.adsProgress >= WEAPON_RAISED;
}

function cancelTrigger(): void {
  mouseDown = alternateDown = false;
  aim.railCharge = aim.fireCharge = 0;
  aim.beamActive = false;
  lockedEnemyUids.length = 0;
  lockScanCooldown = 0;
}

function selectCombatSlot(index: number): void {
  const c = currentCombat();
  if (!c || c.interaction || c.outcome || !c.slots[index] || index === c.activeSlotIndex) return;
  cancelTrigger();
  cancelReload(aim);
  aim.adsProgress = aim.focusProgress = 0;
  raisedView = undefined;
  gun.resetStability();
  cycleRemaining = aim.vmPump = aim.vmBolt = aim.vmKick = 0;
  aim.camX = FPS_WORLD_W / 2;
  aim.camY = FPS_WORLD_H / 2;
  aim.recoilPitch = aim.recoilYaw = 0;
  c.selectSlot(index);
  uiTick.value++;
}

function impactMaterials(
  c: FpsArenaEngine, wp: { x: number; y: number }, q: ReturnType<typeof hitTestWorldAll>,
): ImpactMaterial[] {
  if (q.bay !== undefined) return ['wood'];
  if (q.axe || q.prop) return ['metal'];
  if (!q.hits.length) return [roomSurface(wp.x, wp.y, FPS_WORLD_W, FPS_WORLD_H,
    c.room, c.tactical?.position ?? 0, c.tactical?.crouchProgress ?? 0)];
  return q.hits.map(h => {
    const foe = h.layout.enemy;
    if ((foe.shieldHp > 0 && c.blindMs <= 0) || h.part === 'shell' ||
      (!c.activeWeapon.ap && foe.spec.elite && h.part === 'body')) return 'metal';
    return h.part === 'head' ? 'head' : 'body';
  });
}

function firePrimary(): void {
  const c = currentCombat();
  if (!c || c.interaction || c.paused || c.outcome || c.grabbedByUid || pauseCaseOpen.value) return;
  const slot = c.activeSlot;
  if (slot.kind === 'heal') {
    const ev = c.useHeal();
    if (ev) emitFeedback(c, [ev], FPS_WORLD_W / 2, FPS_WORLD_H / 2);
    caseRev.value++;
    uiTick.value++;
    return;
  }

  const w = c.activeWeapon;
  if (aim.reloading || aim.fireCooldown > 0) return;
  if (w.paradigm === 'melee') {
    performKnifeAttack(c, 'light');
    return;
  }
  if (!weaponRaised(c) || w.paradigm === 'charge_pierce' || w.paradigm === 'beam') return;

  if (w.resType === 'ammo') {
    const pool = c.activeAmmo;
    if (!pool || pool.mag <= 0) {
      aim.fireCooldown = 0.2;
      aim.dryFireTimer = 0.28;
      sfx.play('dry_fire');
      if (pool && pool.reserve > 0) startReload();
      return;
    }
  } else if (w.resType === 'mana') {
    const cost = w.manaCost ?? 14;
    if (aim.mana < cost) return;
    aim.mana -= cost;
  } else if (w.resType === 'consumable' && c.flashCount <= 0) {
    return;
  }

  aim.fireCooldown = 60 / w.rpm;
  const vp = getViewport();
  const cam = getCam();
  const screenAim = sightFor(c);
  const worldAim = screenToWorld(screenAim.x, screenAim.y, vp, cam);
  const noSway = !juice.sway;

  if (w.optic === 'flashbang') {
    c.fireWeapon(w, [], { consumeResource: true });
    const startW = screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, cam);
    vfx.projectiles.push({
      type: 'flashbang',
      x: startW.x,
      y: startW.y,
      vx: (worldAim.x - startW.x) / 0.36,
      vy: (worldAim.y - startW.y) / 0.36 - 140,
      g: 760,
      life: 0.36,
      maxLife: 0.36,
      damage: 12,
      radius: 8,
      aoeRadius: 210,
    });
    caseRev.value++;
    uiTick.value++;
    return;
  }

  if (w.id === 'm79_launcher') {
    c.fireWeapon(w, [], { consumeResource: true });
    applyRecoilImpulse(aim, w, juice);
    const startW = screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, cam);
    vfx.projectiles.push({
      type: 'grenade',
      x: startW.x,
      y: startW.y,
      vx: (worldAim.x - startW.x) / 0.4,
      vy: (worldAim.y - startW.y) / 0.4 - 160,
      g: 780,
      life: 0.4,
      maxLife: 0.4,
      damage: w.damage,
      radius: 10,
      aoeRadius: w.aoeRadius ?? 175,
    });
    caseRev.value++;
    uiTick.value++;
    return;
  }

  if (w.id === 'fire_tome') {
    applyRecoilImpulse(aim, w, juice);
    const startW = screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, cam);
    vfx.projectiles.push({
      type: 'fireball',
      x: startW.x,
      y: startW.y,
      vx: (worldAim.x - startW.x) / 0.3,
      vy: (worldAim.y - startW.y) / 0.3 - 40,
      g: 160,
      life: 0.3,
      maxLife: 0.3,
      damage: w.damage,
      radius: 13,
      aoeRadius: 110,
    });
    uiTick.value++;
    return;
  }

  if (w.id === 'astral_wand') {
    if (lockedEnemyUids.length) {
      fireLockedMissiles(c);
      return;
    }
    const q = hitTestWorldAll(c, spriteBank, worldAim.x, worldAim.y, false, noSway);
    const tid = q.hits[0]?.layout.enemy.uid ?? c.livingEnemies[0]?.uid;
    if (tid) {
      lockedEnemyUids = [tid];
      fireLockedMissiles(c);
    }
    return;
  }

  if (w.id === 'storm_staff') {
    applyRecoilImpulse(aim, w, juice);
    const q = hitTestWorldAll(c, spriteBank, worldAim.x, worldAim.y, false, noSway);
    const tid = q.hits[0]?.layout.enemy.uid ?? c.livingEnemies[0]?.uid;
    if (tid) {
      const endC = getWorldEnemyCenter(c, tid, noSway) ?? worldAim;
      vfx.spawnSparks(endC.x, endC.y, 9, '#c4b5fd');
      emitFeedback(c, c.resolveChainLightning(tid, w.damage, 3), endC.x, endC.y);
      checkCombatEnd(c);
    }
    uiTick.value++;
    return;
  }

  // The reticle at trigger time governs this shot. Recoil changes the next one.
  const focused = Boolean(c.tactical && aim.adsProgress > 0.55 && aim.focusProgress >= 0.85);
  const shared = isFirearm(c);
  const pellets = shared ? gun.sampleShot(screenAim, () => c.shotRandom()) : spectrumShotPoints(screenAim, w, aim, juice);
  lastShot = { ...screenAim };
  applyRecoilImpulse(aim, w, juice);
  if (shared) {
    gun.shotFired();
    aim.vmKick = Math.min(48, w.recoilPitch * 1.4);
    cycleRemaining = gun.model === 'm870' ? 0.2 : gun.model === 'm24' ? 0.26 : 0;
  }

  const pelletInputs: Array<{ enemyUid: string; part: Part; lx?: number; ly?: number; wx?: number; wy?: number }> = [];
  const axes = new Map<string, { x: number; y: number }>();
  const crates = new Map<number,number>();
  const propsHit = new Map<string, WorldPropLayout>();
  const contacts: { x: number; y: number; material: ImpactMaterial }[] = [];

  for (const pt of pellets) {
    const wp = screenToWorld(pt.sx, pt.sy, vp, cam);
    const q = hitTestWorldAll(c, spriteBank, wp.x, wp.y, !!w.pierce, noSway);
    for (const material of impactMaterials(c, wp, q)) contacts.push({ ...wp, material });
    if (q.bay !== undefined) crates.set(q.bay,(crates.get(q.bay)??0)+w.damage);
    if (q.axe) axes.set(q.axe.id, wp);
    if (q.prop) propsHit.set(q.prop.prop.id, q.prop);
    for (const h of q.hits) {
      pelletInputs.push({ enemyUid: h.layout.enemy.uid, part: h.part, lx: h.lx, ly: h.ly, wx: wp.x, wy: wp.y });
    }
  }

  const shotsBefore = c.stats.shotsFired;
  const events = c.fireWeapon(w, pelletInputs, {
    consumeResource: true, focused, hitObject: Boolean(crates.size || axes.size || propsHit.size),
  });
  if (c.stats.shotsFired === shotsBefore) return;
  for (const [bay,damage] of crates) events.push(c.strikeBox(bay,damage));
  if (shared) {
    aim.flashTimer = .055;
    vfx.ejectShell(w.shell, gun.gunPose);
  }
  for (const { x, y, material } of contacts) vfx.impact(x, y, material);
  for (const [id, p] of axes) {
    const intercepted = c.interceptAxe(id, p.x, p.y, false);
    if (intercepted) emitFeedback(c, [intercepted], p.x, p.y);
  }
  for (const [id, prop] of propsHit) {
    const y = prop.y - prop.size * 0.5;
    emitFeedback(c, c.triggerProp(id, prop.x, y), prop.x, y);
  }
  if (w.resType === 'ammo') sfx.play('shot');
  emitFeedback(c, events, worldAim.x, worldAim.y);
  caseRev.value++;
  uiTick.value++;
  checkCombatEnd(c);
}

function fireRailgun(c: FpsArenaEngine, charge: number): void {
  const w = c.activeWeapon;
  const heatCost = Math.round((w.heatPerShot ?? 50) * (0.65 + charge * 0.45));
  if (aim.overheated) return;
  aim.heat = Math.min(100, aim.heat + heatCost);
  if (aim.heat >= 100) aim.overheated = true;

  const vp = getViewport();
  const cam = getCam();
  const sa = getAimScreenPos({ mouseX, mouseY }, aim);
  const wp = screenToWorld(sa.x, sa.y, vp, cam);
  applyRecoilImpulse(aim, w, juice);

  const q = hitTestWorldAll(c, spriteBank, wp.x, wp.y, true, !juice.sway);
  for (const material of impactMaterials(c, wp, q)) vfx.impact(wp.x, wp.y, material);
  if (q.prop) {
    emitFeedback(c, c.triggerProp(q.prop.prop.id, q.prop.x, q.prop.y - q.prop.size * 0.5), wp.x, wp.y);
  }
  const events = c.fireWeapon(
    w,
    q.hits.map((h) => ({ enemyUid: h.layout.enemy.uid, part: h.part, lx: h.lx, ly: h.ly, wx: wp.x, wy: wp.y })),
    { consumeResource: true, damageMult: 0.75 + charge * 0.85, apOverride: true },
  );
  emitFeedback(c, events, wp.x, wp.y);
  uiTick.value++;
  checkCombatEnd(c);
}

function checkCombatEnd(c: FpsArenaEngine): void {
  if (c.outcome && !pendingCompleteTimer) {
    if (props.drill && drillMode.value === PARTS_DRILL) {
      const result = c.outcome === 'victory' ? '击杀' : '倒下';
      partsResult.value = `${result} · ${c.stats.shotsFired} 发 · 失血 ${c.stats.damageTaken} · ${(c.elapsedMs / 1000).toFixed(1)} 秒`;
      return;
    }
    pendingCompleteTimer = window.setTimeout(() => {
      pendingCompleteTimer = 0;
      if (props.drill) startDrill(drillMode.value);
      else finishCombatNow();
    }, 650);
  }
}

function updateSizes(): void {
  if (!stageEl.value) return;
  const rect = stageEl.value.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  stageSize.value = { width: rect.width, height: rect.height };
  baseScale.value = Math.min(rect.width / FPS_WORLD_W, rect.height / FPS_WORLD_H);
  const cv = fpsCanvasEl.value;
  if (cv) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.floor(rect.width * dpr);
    const height = Math.floor(rect.height * dpr);
    if (cv.width !== width) cv.width = width;
    if (cv.height !== height) cv.height = height;
    const ctx = cv.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  if (!worldSpriteCanvas) worldSpriteCanvas = document.createElement('canvas');
  if (!propScratchCanvas) propScratchCanvas = document.createElement('canvas');
  worldSpriteCanvas.width = Math.max(160, Math.floor(rect.width));
  worldSpriteCanvas.height = Math.max(120, Math.floor(rect.height));
}

// A fallen enemy is visual only, even during the delay before the combat report.
const fallAge = new Map<string, number>();
function tickFrame(now: number): void {
  const frameDt = lastFrameTs > 0 ? Math.min(0.05, (now - lastFrameTs) / 1000) : 0.016;
  lastFrameTs = now;
  const locked = !!currentCombat()?.interaction;
  const rawDt = locked ? 0 : frameDt;
  if (impact && !pauseCaseOpen.value) impact.timer = Math.max(0, impact.timer - rawDt);
  if (kickTimer > 0 && !pauseCaseOpen.value) kickTimer = Math.max(0, kickTimer - rawDt);
  if (knifeSlashTimer > 0 && !pauseCaseOpen.value) knifeSlashTimer = Math.max(0, knifeSlashTimer - rawDt);
  if (knifeHeldSinceMs > 0 && !pauseCaseOpen.value && (currentCombat()?.knife ?? 0) >= 4) {
    knifeThrustProgress = Math.min(1, (now - knifeHeldSinceMs) / 220);
  } else {
    knifeThrustProgress = Math.max(0, knifeThrustProgress - rawDt * 6);
  }
  const c = currentCombat();
  if (run.phase === 'combat' && c) {
    const w = c.activeWeapon;
    const priorHeat = Math.round(aim.heat);
    const priorMana = Math.round(aim.mana);
    const noSway = !juice.sway;
    const rmbActive = canRaise(c);
    if (!weaponRaised(c)) cancelTrigger();
    if (c.tactical) {
      if (!c.corridor) c.tactical.direction = direction();
      c.tactical.aiming = rmbActive;
    }
    const shifting = Boolean(c.corridor?.dodging || c.tactical?.dashRemaining);
    aim.strafing = !shifting && (c.corridor?.moved ?? Boolean(c.tactical?.moving));

    const cooldown = aim.fireCooldown;
    const aimStep = locked || pauseCaseOpen.value || c.outcome ? { dt: 0, frozenByHitstop: true, firedRailCharge: 0, firedMeteorCharge: 0, reloadCompleted: false, overheatedNow: false } : stepFpsAim(
      aim,
      w,
      juice,
      {
        mouseX, mouseY, mouseDown, rmbActive, shiftDown: breathDown && rmbActive,
        trigger: alternateDown ? 'alternate' : mouseDown ? 'primary' : 'released',
      },
      rawDt,
      getViewport(),
      {
        allowAds: true,
        aimActive: rmbActive,
        suspendFocus: shifting,
        allowPan: false,

        canHoldBreath: w.optic === 'scope' || aim.adsProgress > 0.6,
        crouchProgress: c.tactical?.crouchProgress ?? 0,
        pauseReload: Boolean(c.tactical?.guardHeld || knifeSlashTimer > 0 || kickTimer > 0),
      },
    );

    if (!aimStep.frozenByHitstop && aimStep.dt > 0) {
      const dt = aimStep.dt;
      gun.clock += dt;
      if (c.corridor) {
        c.corridor.lookAtPointer(lookX, lookY);
        const vp = getViewport();
        if (rmbActive && !raisedView && vp.width && vp.height) {
          raisedView = { x: mouseX / vp.width, y: mouseY / vp.height, yaw: c.corridor.yaw, pitch: c.corridor.pitch };
        }
        if (raisedView) {
          const held = rmbActive ? 1 : aim.adsProgress;
          c.corridor.yaw += (raisedView.yaw - c.corridor.yaw) * held;
          c.corridor.pitch += (raisedView.pitch - c.corridor.pitch) * held;
        }
        if (c.corridor.shelter && c.tactical) {
          // Lift the gaze a little when tucked directly against the front face.
          const below = c.corridor.shelter.height - 1.56 + .47*c.tactical.crouchProgress;
          c.corridor.pitch += Math.max(0,Math.min(1,below/.14))*19;
        }
        if (aim.adsProgress) {
          gun.followLimited(dt, raisedView);
        } else {
          raisedView = undefined;
          aim.camX = FPS_WORLD_W / 2;
          aim.camY = FPS_WORLD_H / 2;
        }
      } else gun.followLimited(dt);
      if (isFirearm(c)) {
        gun.stepMotion(dt, aim.strafing || shifting);
        if (cycleRemaining > 0 && (cycleRemaining -= dt) <= 0) {
          if (gun.model === 'm870') aim.vmPump = 1;
          if (gun.model === 'm24') aim.vmBolt = 1;
        }
      } else {
        gun.fatigue = Math.max(0, gun.fatigue - dt / 1.5);
      }
    }
    if (aimStep.reloadCompleted) {
      c.completeReload();
      uiTick.value++;
    }
    if (weaponRaised(c) && aimStep.firedRailCharge >= 0.25) fireRailgun(c, aimStep.firedRailCharge);
    if (weaponRaised(c) && aimStep.firedMeteorCharge > 0.15) {
      const vp = getViewport();
      const cam = getCam();
      const sa = getAimScreenPos({ mouseX, mouseY }, aim);
      const wp = screenToWorld(sa.x, sa.y, vp, cam);
      const startW = screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, cam);
      aim.mana = Math.max(0, aim.mana - 28);
      vfx.projectiles.push({
        type: 'fireball',
        x: startW.x,
        y: startW.y,
        vx: (wp.x - startW.x) / 0.42,
        vy: (wp.y - startW.y) / 0.42,
        g: 0,
        life: 0.42,
        maxLife: 0.42,
        damage: 145,
        radius: 26,
        aoeRadius: 210,
      });
    }

    if (locked && !pauseCaseOpen.value) {
      const events = c.step(frameDt);
      if (events.length) emitFeedback(c,events,FPS_WORLD_W/2,FPS_WORLD_H/2);
      uiTick.value++;
      checkCombatEnd(c);
    } else if (!pauseCaseOpen.value && !aimStep.frozenByHitstop) {
      const dt = aimStep.dt;
      aim.beamActive = false;

      if (w.id === 'helios_laser' && weaponRaised(c) && mouseDown && !aim.overheated) {
        aim.beamActive = true;
        aim.heat += dt * (alternateDown ? 42 : w.heatPerShot ?? 25);
        if (aim.heat >= 100) {
          aim.heat = 100;
          aim.overheated = true;
        }
        aim.beamTickTimer -= dt;
        if (aim.beamTickTimer <= 0) {
          aim.beamTickTimer = 0.085;
          const sa = getAimScreenPos({ mouseX, mouseY }, aim);
          const wp = screenToWorld(sa.x, sa.y, getViewport(), getCam());
          const q = hitTestWorldAll(c, spriteBank, wp.x, wp.y, false, noSway);
          vfx.spawnSparks(wp.x, wp.y, 4, '#ffbc73');
          emitFeedback(
            c,
            c.fireWeapon(
              w,
              q.hits.map((h) => ({ enemyUid: h.layout.enemy.uid, part: h.part, lx: h.lx, ly: h.ly, wx: wp.x, wy: wp.y })),
              { damageMult: alternateDown ? 1.6 : 1, apOverride: alternateDown },
            ),
            wp.x,
            wp.y,
          );
          uiTick.value++;
          checkCombatEnd(c);
        }
      }

      if (w.id === 'frost_prism' && weaponRaised(c) && mouseDown && aim.mana > 3) {
        aim.beamActive = true;
        aim.mana = Math.max(0, aim.mana - dt * 14);
        aim.beamTickTimer -= dt;
        if (aim.beamTickTimer <= 0) {
          aim.beamTickTimer = 0.09;
          const sa = getAimScreenPos({ mouseX, mouseY }, aim);
          const wp = screenToWorld(sa.x, sa.y, getViewport(), getCam());
          const q = hitTestWorldAll(c, spriteBank, wp.x, wp.y, false, noSway);
          vfx.spawnSparks(wp.x, wp.y, 4, '#98eaff');
          emitFeedback(
            c,
            c.fireWeapon(
              w,
              q.hits.map((h) => ({ enemyUid: h.layout.enemy.uid, part: h.part, lx: h.lx, ly: h.ly, wx: wp.x, wy: wp.y })),
              { chillAdd: 28 },
            ),
            wp.x,
            wp.y,
          );
          uiTick.value++;
          checkCombatEnd(c);
        }
      }

      if (w.id === 'astral_wand' && weaponRaised(c)) {
        if (lockedEnemyUids.length < 6) {
          lockScanCooldown -= rawDt;
          if (lockScanCooldown <= 0) {
            const sa = getAimScreenPos({ mouseX, mouseY }, aim);
            const wp = screenToWorld(sa.x, sa.y, getViewport(), getCam());
            const q = hitTestWorldAll(c, spriteBank, wp.x, wp.y, false, noSway);
            if (q.hits[0]) {
              lockedEnemyUids.push(q.hits[0].layout.enemy.uid);
              lockScanCooldown = 0.16;
            }
          }
        }
      }

      if (mouseDown && w.auto && aim.fireCooldown <= 0 && !aim.reloading) {
        firePrimary();
        if (isFirearm(c) && cooldown > 0 && aim.fireCooldown > 0)
          aim.fireCooldown = Math.max(0, aim.fireCooldown - (dt - cooldown));
      }

      const impacts = stepProjectiles(vfx.projectiles, dt, (id) => getWorldEnemyCenter(c, id, noSway));
      for (const ev of impacts) {
        const p = ev.projectile;
        vfx.spawnSparks(ev.x, ev.y, 12, p.type === 'icelance' ? '#98eaff' :
          p.type === 'missile' ? '#c4b5fd' : p.type === 'flashbang' ? '#fffad5' : '#ffbc73');
        if (p.type === 'flashbang') {
          emitFeedback(c, [c.triggerFlashbang()], ev.x, ev.y);
        } else if (p.type === 'grenade') {
          emitFeedback(c, c.triggerAoeDamage(p.damage, { labelPrefix: '高爆', color: '#fbbf24' }), ev.x, ev.y);
        } else if (p.type === 'fireball') {
          emitFeedback(c, c.triggerAoeDamage(p.damage, { burn: true, labelPrefix: '烈焰', color: '#fb923c' }), ev.x, ev.y);
        } else if (p.type === 'icelance') {
          const q = hitTestWorldAll(c, spriteBank, ev.x, ev.y, false, noSway);
          emitFeedback(
            c,
            c.fireWeapon(
              c.activeSpecs.frost_prism,
              q.hits.map((h) => ({ enemyUid: h.layout.enemy.uid, part: h.part, lx: h.lx, ly: h.ly, wx: ev.x, wy: ev.y })),
              { damageMult: 4.5, apOverride: true, shatter: true, chillAdd: 40 },
            ),
            ev.x,
            ev.y,
          );
        } else if (p.type === 'missile' && p.targetId) {
          emitFeedback(c, c.resolveAstralSalvo([p.targetId], p.damage), ev.x, ev.y);
        }
        checkCombatEnd(c);
        uiTick.value++;
      }

      if (props.drill && [1, 2, LAST_GUARD_DRILL].includes(drillMode.value) && c.enemies[0]) {
        c.enemies[0].attackIndex = drillMode.value === 2 ? 3 : (c.enemies[0].attackIndex ?? 0) % 2;
      }
      const heldBy = c.grabbedByUid;
      const simEvents = c.step(dt);
      if (c.interaction) {
        releaseCombatInputs();
        impact = undefined;
      } else if (heldBy !== c.grabbedByUid) {
        releaseCombatInputs();
        cancelReload(aim);
      }
      if (heldBy || c.grabbedByUid) uiTick.value++;
      if (simEvents.length > 0) {
        emitFeedback(c, simEvents, FPS_WORLD_W / 2, FPS_WORLD_H / 2);
        uiTick.value++;
        checkCombatEnd(c);
      }
      if (priorHeat !== Math.round(aim.heat) || priorMana !== Math.round(aim.mana)) uiTick.value++;
      if (!c.interaction) vfx.step(dt, rawDt);
    } else if (c.outcome && !pauseCaseOpen.value) {
      vfx.step(rawDt, rawDt);
    }

    if (!locked && !c.interaction && !pauseCaseOpen.value) {
      for (const e of c.enemies) {
        if (e.hp <= 0) fallAge.set(e.uid, (fallAge.get(e.uid) ?? 0) + rawDt);
      }
    }
    const usePostFx = renderStyle.value !== 'realistic';

    const cv = fpsCanvasEl.value;
    if (cv) {
      if (c.corridor) {
        drillHud.value = drillSnapshot(c);
        if (!drillView && Object.values(corridorTextures).every(img => img.complete)) {
          drillView = new DrillView(corridorTextures);
        }
      }
      const vp = getViewport();
      const cam = getCam();
      const screenAim = sightFor(c);
      const worldAim = screenToWorld(screenAim.x, screenAim.y, vp, cam);
      lastMuzzle = renderFpsCombatCanvas({
        canvas: cv,
        reducedMotion: reducedMotion.matches,
        drillView,
        worldSpriteCanvas,
        propScratchCanvas,
        corridorTextures,
        engine: c,
        spriteBank,
        vfx,
        aim,
        juice,
        weapon: w,
        viewport: vp,
        cam,
        baseScale: baseScale.value,
        width: stageSize.value.width,
        height: stageSize.value.height,
        now: c.corridor ? c.elapsedMs : now,
        usePostFx,
        renderStyle: renderStyle.value,
        ps1Tier: ps1Tier.value,
        screenAim,
        showReticle: weaponRaised(c),
        firearm: isFirearm(c) && !c.tactical?.guardHeld && !c.grabbedByUid &&
          !knifeHeldSinceMs && knifeSlashTimer <= 0 && kickTimer <= 0 ? gun : undefined,
        worldAim,
        lastMuzzle,
        lockedEnemyUids,
        impact,
        fallAge,
        kickTimer,
        knifeSlashTimer,
        fists: showFists(c),
        knifeThrustProgress,
      });
    }

  }
}

function tick(now: number): void {
  tickFrame(now);
  rafId = requestAnimationFrame(tick);
}

// ---------- UI Readouts ----------
const activeAmmoReadout = computed(() => {
  void uiTick.value;
  const c = currentCombat();
  if (!c) return { main: '--', sub: '', empty: false };
  const w = c.activeWeapon;
  if (c.activeSlot.kind === 'heal') {
    return { main: String(c.activeSlot.count ?? 0), sub: '份', empty: !c.activeSlot.count };
  }
  if (w.resType === 'ammo') {
    const pool = c.activeAmmo;
    return {
      main: pool ? String(pool.mag).padStart(2, '0') : '00',
      sub: pool ? `/ ${pool.reserve}` : '',
      empty: !!pool && pool.mag <= 0,
    };
  }
  if (w.resType === 'heat') {
    return { main: `${Math.round(aim.heat)}%`, sub: aim.overheated ? '过热' : 'HEAT', empty: aim.overheated };
  }
  if (w.resType === 'mana') {
    return { main: String(Math.round(aim.mana)), sub: 'MANA', empty: aim.mana < 10 };
  }
  if (w.resType === 'consumable') {
    return { main: String(c.flashCount), sub: '枚', empty: c.flashCount <= 0 };
  }
  return { main: String(c.knife), sub: '耐久', empty: c.knife < 2 };
});

const runPhase = computed(() => {
  void uiTick.value;
  return run.phase;
});
const runStageIndex = computed(() => {
  void uiTick.value;
  return run.stageIndex;
});
const runSeed = computed(() => {
  void uiTick.value;
  return run.seed;
});
const runHp = computed(() => {
  void uiTick.value;
  return run.hp;
});
const runKnife = computed(() => {
  void uiTick.value;
  return run.knife;
});
const runActivePreset = computed(() => {
  void uiTick.value;
  return run.activePreset;
});
const runNextWave = computed(() => {
  void uiTick.value;
  return run.nextWave;
});
const runDrafts = computed(() => {
  void uiTick.value;
  return run.currentDrafts;
});
const runRoutes = computed(() => {
  void uiTick.value;
  return run.currentRoutes;
});
const runActiveCombat = computed(() => {
  void uiTick.value;
  return run.activeCombat;
});
const grabHud = computed(() => {
  void uiTick.value;
  const c = currentCombat();
  const escaped = c?.interaction?.kind === 'escape';
  if (!c || c.outcome || (!c.canStruggle && !escaped)) return null;
  const { goal, damage } = CORRIDOR_GRAB;
  return { count: escaped ? goal : c.struggleProgress, goal, hp: c.hp, escaped, damage };
});
const partDrill = computed(() => {
  void uiTick.value;
  const foe = run.activeCombat?.enemies[0];
  if (!foe?.limbHits || !foe.spec.limbBreakHits) return null;
  return { ...foe.limbHits, limit: foe.spec.limbBreakHits };
});
const latestRep = computed(() => {
  void uiTick.value;
  return run.latestReport;
});
const runSummary = computed(() => {
  void uiTick.value;
  return run.buildRunSummary();
});

const hasShieldActive = computed(() => {
  void uiTick.value;
  void caseRev.value;
  return run.board.placed.some((i) => i.id === 'one_shot_shield');
});

function slotArt(key: string, label: string): string {
  return resolveSpectrumItemArt(key, label.replace(/\(9mm\)/gi, ''));
}

function onMouseMove(e: MouseEvent): void {
  if (currentCombat()?.interaction) return;
  const rect = stageEl.value?.getBoundingClientRect();
  if (!rect) return;
  mouseX = e.clientX - rect.left;
  mouseY = e.clientY - rect.top;
  if (currentCombat()?.corridor && !pauseCaseOpen.value && rect.width && rect.height) {
    lookX = mouseX / rect.width;
    lookY = mouseY / rect.height;
  }
}

function onMouseDown(e: MouseEvent): void {
  if (run.phase !== 'combat' || pauseCaseOpen.value) return;
  const c = currentCombat();
  if (!c || c.paused || c.outcome || c.grabbedByUid || c.interaction) return;
  onMouseMove(e);
  if (e.button === 2) {
    rmbDown = true;
    return;
  }
  if (e.button !== 0) return;
  if (c.activeSlot.kind === 'heal' || c.activeWeapon.paradigm === 'melee') {
    firePrimary();
    return;
  }
  // A premature click must never turn into a queued burst when the gun rises.
  if (!weaponRaised(c)) return;
  if (e.shiftKey && c.activeWeapon.id === 'fire_tome') {
    alternateDown = true;
    return;
  }
  if (e.shiftKey && c.activeWeapon.id === 'frost_prism') {
    const vp = getViewport();
    const cam = getCam();
    const startW = screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, cam);
    const dot = getAimScreenPos({ mouseX, mouseY }, aim);
    const wp = screenToWorld(dot.x, dot.y, vp, cam);
    vfx.projectiles.push({
      type: 'icelance',
      x: startW.x,
      y: startW.y,
      vx: (wp.x - startW.x) / 0.2,
      vy: (wp.y - startW.y) / 0.2,
      g: 0,
      life: 0.2,
      maxLife: 0.2,
      damage: 55,
      radius: 6,
      aoeRadius: 0,
    });
    return;
  }
  alternateDown = e.shiftKey && c.activeWeapon.id === 'helios_laser';
  mouseDown = true;
  firePrimary();
}

function onMouseUp(e: MouseEvent): void {
  if (e.button === 0) mouseDown = alternateDown = false;
  if (e.button === 2) {
    rmbDown = false;
    gun.resetStability();
    cancelTrigger();
  }
}

function onKeyDown(e: KeyboardEvent): void {
  if (run.phase === 'prep') {
    if (e.repeat) return;
    if (e.code === 'KeyR') rotatePick();
    if (e.code === 'Escape') packCanvas.value?.abortDrag();
    if (e.code === 'KeyZ' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      undoPack();
    }
    return;
  }
  if (run.phase !== 'combat') return;
  const c = currentCombat();
  if (!c || (c.outcome && !props.drill)) return;
  if (e.repeat) return;
  if (e.code === 'Tab' || e.code === 'Escape') {
    e.preventDefault();
    toggleTacticalPause();
    return;
  }
  if (pauseCaseOpen.value || c.outcome) return;
  if (c.interaction && !c.canStruggle) return;
  if (c.grabbedByUid) {
    e.preventDefault();
    if (e.code !== 'KeyF') return;
    const ev = c.struggle();
    if (ev) {
      emitFeedback(c, [ev], FPS_WORLD_W / 2, FPS_WORLD_H / 2);
      releaseCombatInputs();
      if (!c.interaction) kickTimer = .22;
    }
    uiTick.value++;
    return;
  }
  if (c.corridor && c.corridor.key(e.code, true)) {
    e.preventDefault();
    if (c.corridor.dodging) cancelTrigger();
    return;
  }
  if (c.corridor && e.code.startsWith('Arrow')) return;
  if (e.code === 'KeyA' || e.code === 'KeyD' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
    e.preventDefault();
    held.add(e.code);
  } else if (e.code === 'KeyS') {
    e.preventDefault();
    const ev = c.triggerBackstep();
    if (ev) {
      cancelTrigger();
      emitFeedback(c, [ev], FPS_WORLD_W / 2, FPS_WORLD_H / 2);
      uiTick.value++;
    }
  } else if (e.code === 'KeyV') {
    e.preventDefault();
    cancelReload(aim);
    cancelTrigger();
    knifeHeldSinceMs = performance.now();
  } else if (e.code === 'KeyE') {
    if (c.toggleCrouch()) {
      uiTick.value++;
    }
  } else if (e.key >= '1' && e.key <= '8') {
    selectCombatSlot(Number(e.key) - 1);
  } else if (e.code === 'KeyR') {
    sfx.play('reload');
    startReload();
  } else if (e.code === 'Space') {
    e.preventDefault();
    cancelTrigger();
    // Interrupt immediately without resetting the weapon's mechanical fire interval.
    cancelReload(aim);
    gun.resetStability();
    const ev = c.triggerGuard();
    if (ev) emitFeedback(c, [ev], FPS_WORLD_W / 2, FPS_WORLD_H / 2);
    uiTick.value++;
  } else if (e.code === 'KeyC') {
    breathDown = true;
  } else if (e.code === 'KeyF') {
    const ev = c.triggerExecute();
    if (c.interaction) {
      releaseCombatInputs();
      impact = undefined;
    } else if (ev && ev.kind !== 'block') {
      cancelTrigger();
      cancelReload(aim);
      if (ev.isProneFinish) {
        knifeSlashTimer = 0.22;
      } else {
        kickTimer = 0.28;
      }
      emitFeedback(c, [ev], FPS_WORLD_W / 2, FPS_WORLD_H / 2);
    }
    uiTick.value++;
    checkCombatEnd(c);
  }
}

function onKeyUp(e: KeyboardEvent): void {
  currentCombat()?.corridor?.key(e.code, false);
  held.delete(e.code);
  if (e.code === 'KeyC') breathDown = false;
  if (e.code === 'Space') currentCombat()?.releaseGuard();
  if (e.code === 'KeyV' && knifeHeldSinceMs > 0) {
    const heldMs = performance.now() - knifeHeldSinceMs;
    knifeHeldSinceMs = 0;
    const c = currentCombat();
    if (c && run.phase === 'combat' && !pauseCaseOpen.value && !c.outcome) {
      performKnifeAttack(c, heldMs >= 220 && c.knife >= 4 ? 'thrust' : 'light');
    }
  }
}

function releaseCombatInputs(): void {
  const c = currentCombat();
  if (c?.corridor && c.tactical) {
    c.corridor.release();
    c.corridor.moved = false;
    c.tactical.direction = c.tactical.dashRemaining = 0;
  }
  gun.resetStability();
  cancelTrigger();
  aim.adsProgress = aim.focusProgress = 0;
  raisedView = undefined;
  aim.camX = FPS_WORLD_W / 2;
  aim.camY = FPS_WORLD_H / 2;
  rmbDown = false;
  held.clear();
  breathDown = false;
  knifeHeldSinceMs = 0;
  currentCombat()?.releaseGuard();
}

function toggleTacticalPause(): void {
  const c = currentCombat();
  if (!c || (c.outcome && !props.drill)) return;
  if (c.outcome && pendingCompleteTimer) {
    window.clearTimeout(pendingCompleteTimer);
    pendingCompleteTimer = 0;
  }
  if (c.outcome && pauseCaseOpen.value && !partsResult.value) {
    startDrill(drillMode.value);
    return;
  }
  pauseCaseOpen.value = !pauseCaseOpen.value;
  c.paused = pauseCaseOpen.value;
  if (c.paused) releaseCombatInputs();
  uiTick.value++;
}

const debugHost = window as unknown as Record<string, unknown>;
const enableTestHook = typeof __RUINALIKE_TEST_HOOK__ === 'undefined' || __RUINALIKE_TEST_HOOK__;

onMounted(() => {
  for (const key of Object.keys(CORRIDOR_TEXTURES) as (keyof TacticalCorridorTextures)[]) {
    const texture = new Image();
    texture.src = CORRIDOR_TEXTURES[key];
    corridorTextures[key] = texture;
  }
  for (const url of Object.values(SPECTRUM_ROUTE_ART)) {
    const pre = new Image();
    pre.src = url;
  }
  for (const item of Object.values(runCatalog.items)) {
    if (item.icon) {
      const pre = new Image();
      pre.src = item.icon;
    }
  }
  spriteBank.load({
    default: art.default,
    brute: art.brute,
    latcher: SPECTRUM_ENEMY_ART.latcher,
    hands: (art as Record<string, string>).hands,
    handsScifi: SPECTRUM_HANDS_ART.scifi,
    handsArcane: SPECTRUM_HANDS_ART.arcane,
    barrel: SPECTRUM_PROP_ART.barrel,
    electricBox: SPECTRUM_PROP_ART.electricBox,
    flyingAxe: SPECTRUM_PROP_ART.flyingAxe,
  });
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => updateSizes());
    if (stageEl.value) resizeObserver.observe(stageEl.value);
  }
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', releaseCombatInputs);
  if (enableTestHook) {
    debugHost.__fpsRunDebug = () => {
      const c = currentCombat();
      const rect = stageEl.value?.getBoundingClientRect();
      const vp = getViewport();
      const cam = getCam();
      const noSway = !juice.sway;
      const layouts = new Map(c ? computeWorldEnemies(c, noSway).map(l => [l.enemy.uid, l]) : []);
      const screenBounds = (uid: string) => {
        const l = layouts.get(uid);
        if (!l) return;
        const foot = worldToScreen(l.x, l.y, vp, cam);
        const scale = vp.baseScale * cam.zoom;
        return { ...foot, height: l.height * scale, width: l.width * scale };
      };
      return {
        phase: run.phase,
        stageIndex: run.stageIndex,
        seed: run.seed,
        outcome: run.outcome,
        assetsReady:
          (!c?.corridor || !!drillView) &&
          spriteBank.spritesReady &&
          !!spriteBank.handsImage &&
          !!spriteBank.handsScifiImage &&
          !!spriteBank.handsArcaneImage &&
          Object.values(corridorTextures).every((texture) => texture.complete && texture.naturalWidth > 0),
        hp: c?.hp ?? run.hp,
        knife: c?.knife ?? run.knife,
        activePreset: run.activePreset,
        record: record.value,
        stagesCleared: run.reports.filter(s => s.report.outcome === 'victory').length,
        layout: run.phase === 'prep' ? run.board.placed.map(({id,x,y,rotation})=>({id,x,y,rotation})) : undefined,
        dragging: pick.value?.itemId,
        tray: run.board.tray.map(i => ({ id: i.id, count: i.count ?? 1 })),
        ammoInCase: boardAmmoSummary.value,
        mutator: run.nextWave.mutator ?? null,
        renderStyle: renderStyle.value,
        ps1Tier: ps1Tier.value,
        resolution: [worldSpriteCanvas?.width, worldSpriteCanvas?.height],
        postFxActive: Boolean(fpsCanvasEl.value && renderStyle.value !== 'realistic'),
        placedWeapons: run.board.placed.filter((i) => {
          const d = run.board.getDef(i);
          return d?.type === 'weapon' || i.id === 'combat_knife';
        }).length,
        links: run.board.beltLinks().length,
        unlinkedCount: unlinkedUids.value.length,
        draftOptions: run.currentDrafts.map((d) => ({ id: d.id, title: d.title })),
        routes: run.currentRoutes.map((r) => ({ id: r.id, title: r.title, sceneKey: r.sceneKey })),
        latestReport: run.latestReport,
        combat: c
          ? {
              outcome: c.outcome,
              interaction: c.interaction ? {kind:c.interaction.kind,ms:c.interaction.ms} : null,
              cover: c.corridor?.boxes.map(b=>[b.bay,c.corridor!.integrity(b.bay)]),
              impact, drill: props.drill, room: c.room,
              movement: c.corridor ? drillSnapshot(c) : null,
              falling: [...fallAge.values()].filter(age => age < FALL_SECONDS).length,
              particles: vfx.particles.length, shells: vfx.shells.length,
              marker: aim.hitmarkerTimer > 0 && aim.hitmarkerType !== 'miss' ? aim.hitmarkerType : null,
              hp: c.hp,
              knife: c.knife,
              fists: showFists(c),
              kickTimer,
              knifeSlashTimer,
              grabbed: Boolean(c.grabbedByUid),
              struggle: c.struggleCount, struggleProgress: c.struggleProgress,
              struggleGoal: CORRIDOR_GRAB.goal,
              sfxEnabled: sfxEnabled.value,
              reloading: aim.reloading,
              backstepCooldown: c.tactical?.backstepCooldown ?? 0,
              slots: c.slots.map((s) => s.key),
              ammo: c.activeAmmo ? { ...c.activeAmmo } : null,
              activeWeaponId: c.activeWeapon.id,
              hasLaser: Boolean(c.activeWeapon.hasLaser),
              view: 'first_person',
              reticle: weaponRaised(c) ? sightFor(c) : null,
              camera: cam,
              firearm: isFirearm(c) ? { model: gun.model, pose: gun.gunPose, fatigue: gun.fatigue, amplitude: gun.amplitude, spread: gun.spread } : null,
              lastShot,
              railCharge: aim.railCharge,
              beamActive: aim.beamActive,
              projectiles: vfx.projectiles.length,
              adsProgress: aim.adsProgress,
              focusProgress: aim.focusProgress,
              focusSuspended: aim.focusSuspended,
              tactical: c.tactical ? { dash: c.tactical.dashRemaining, direction: c.tactical.direction, position: c.tactical.position, moving: c.corridor?.moved ?? c.tactical.moving, crouching: c.tactical.crouching, crouchProgress: c.tactical.crouchProgress, guardHeld: c.tactical.guardHeld } : null,
              stats: { ...c.stats },
              props: computeWorldProps(c).map((p) => {
                const sp = worldToScreen(p.x, p.y - p.size * 0.5, vp, cam);
                return {
                  id: p.prop.id,
                  kind: p.prop.kind,
                  x: rect ? rect.left + sp.x : sp.x,
                  y: rect ? rect.top + sp.y : sp.y,
                };
              }),
              enemies: c.livingEnemies.map((e) => ({
                uid: e.uid,
                limbHits: e.limbHits,
                ranged: e.spec.ranged,
                hp: e.hp,
                stance: e.stance,
                distance: e.distance,
                visualDistance: e.visualDistance,
                duck: e.duck, coverBay: e.coverBay,
                bounds: screenBounds(e.uid),
                downMs: e.downMs, stunMs: e.stunMs,
                proneMs: e.proneMs ?? 0,
                winceMs: e.winceMs ?? 0,
                getupMs: e.getupMs ?? 0,
                recoveryMs: e.recoveryMs ?? 0,
                aiState: e.aiState ?? 'approach',
                executable: c.getExecutionTarget()?.uid === e.uid,
                proneFinishable: c.getProneFinishTarget()?.uid === e.uid,
                lane: e.lane,
                lanePosition: e.lanePosition,
                attack: e.chargeMs > 0 ? e.tacticalAttack : undefined,
                chargeMs: e.chargeMs,
                counterWindowMs: e.counterWindowMs ?? 0,
                decals: e.decals.length,
              })),
              partAt: (x: number, y: number) => {
                if (!rect) return null;
                const point = screenToWorld(x - rect.left, y - rect.top, vp, cam);
                return hitTestWorldAll(c, spriteBank, point.x, point.y, false, noSway).hits[0]?.part ?? null;
              },
              partPoint: (uid: string, part: Part) => {
                const l = layouts.get(uid);
                if (!l || !rect) return null;
                const local = spriteBank.getPartLocalCenter(l.sheet, l.pose, l.parts, part);
                const rx = (local.lx / 160 - 0.5) * l.width;
                const ry = (legY(local.lx / 160, local.ly / 300, l.stride, false, l.crouchDrop) - 1) * l.height;
                const rad = l.swayAngle * 0.08;
                const wx = l.x + rx * Math.cos(rad) - ry * Math.sin(rad);
                const wy = l.y + rx * Math.sin(rad) + ry * Math.cos(rad);
                const sp = worldToScreen(wx, wy, vp, cam);
                return { x: rect.left + sp.x, y: rect.top + sp.y };
              },
            }
          : null,
      };
    };
    debugHost.render_game_to_text = () => JSON.stringify((debugHost.__fpsRunDebug as () => unknown)());
    debugHost.advanceTime = (ms: number) => {
      cancelAnimationFrame(rafId);
      const steps = Math.max(1, Math.round(ms / (1000 / 60)));
      for (let i = 0; i < steps; i++) tickFrame(lastFrameTs + 1000 / 60);
    };
  }
  if (props.drill) {
    const drill = new URLSearchParams(location.search).get('drill');
    const modes = new Map([
      ['melee', 1], ['grab', 2], ['loading', LOADING_DRILL], ['firearms', FIREARMS_DRILL],
      ['parts', PARTS_DRILL], ['last-guard', LAST_GUARD_DRILL],
      ['axe', 3], ['squad', 4],
    ]);
    startDrill(modes.get(drill ?? '') ?? 0);
  }
  lastFrameTs = performance.now();
  rafId = requestAnimationFrame(tick);
});

watch(stageEl, (next, previous) => {
  if (previous) resizeObserver?.unobserve(previous);
  if (next) {
    resizeObserver?.observe(next);
    updateSizes();
  }
});

onUnmounted(() => {
  cancelAnimationFrame(rafId);
  if (pendingCompleteTimer) window.clearTimeout(pendingCompleteTimer);
  resizeObserver?.disconnect();
  window.removeEventListener('mouseup', onMouseUp);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  window.removeEventListener('blur', releaseCombatInputs);
  if (enableTestHook) {
    delete debugHost.__fpsRunDebug;
    delete debugHost.render_game_to_text;
    delete debugHost.advanceTime;
  }
});
</script>

<template>
  <div
    class="fr-shell"
    :class="{ 'is-standalone': props.standalone }"
    :style="{ '--foam-bg': `url(${FOAM_BG})` }"
    data-testid="fps-run-lab"
  >
    <!-- ==================== PHASE 1: PREP ==================== -->
    <section v-if="runPhase === 'prep'" class="fr-prep" data-testid="run-prep">
      <div class="fr-prep-left">
        <header class="fr-prep-head">
          <div>
            <h2>第 {{ runStageIndex + 1 }} / {{ run.totalStages }} 战 · 战前手提箱整备</h2>
            <p class="fr-sub">{{ statusToast }}</p>
          </div>
          <div class="fr-head-right">
            <div class="fr-vitals-badge">
              <span>HP <b>{{ runHp }}</b></span>
              <span>刀 <b>{{ runKnife }}</b></span>
              <span>连线 <b>{{ boardLinks.length }}</b></span>
              <span v-if="record.runs > 0">最高 <b>{{ record.bestGrade }}</b></span>
            </div>
            <button
              v-if="props.standalone"
              type="button"
              class="fr-exit-btn"
              data-testid="spectrum-exit-title"
              @click="exitToTitle"
            >
              返回标题
            </button>
          </div>
        </header>

        <div class="fr-seed-bar">
          <span class="fr-seed-label">种子 #{{ runSeed }}</span>
          <template v-if="runStageIndex === 0">
            <button
              v-for="s in BENCHMARK_SEEDS"
              :key="s"
              type="button"
              class="fr-seed-chip"
              :class="{ 'is-active': runSeed === s }"
              @click="switchSeed(s)"
            >
              #{{ s }}
            </button>
            <button type="button" class="fr-seed-chip" @click="randomSeedRun">随机新局</button>
          </template>
          <span v-if="nextWaveMutator" class="fr-mutator-pill" :title="nextWaveMutator.desc">
            词条：{{ nextWaveMutator.name }}（{{ nextWaveMutator.tag }}）
          </span>
          <div class="fr-style-pills" data-testid="run-style-switcher">
            <button
              v-for="st in STYLE_OPTIONS"
              :key="st"
              type="button"
              class="fr-style-chip"
              :class="{ 'is-active': renderStyle === st }"
              :data-testid="`run-style-${st}`"
              @click="setRenderStyle(st)"
            >
              {{ CORRIDOR_STYLE_LABELS[st] }}
            </button>
            <small>720P</small>
          </div>
        </div>

        <div v-if="runStageIndex === 0" class="fr-presets">
          <button
            v-for="p in FPS_RUN_PRESETS"
            :key="p.id"
            type="button"
            class="fr-preset-btn"
            :class="{ 'is-active': runActivePreset === p.id }"
            :data-testid="`run-preset-${p.id}`"
            @click="selectPreset(p.id)"
          >
            <strong>{{ p.name }}</strong>
            <span>{{ p.tag }}</span>
          </button>
        </div>

        <div class="fr-board-wrap">
          <div class="fr-pack-tools">
            <span>{{ pick ? previewText || '拖至空位 · R / 右键旋转 · Esc 取消' : '拖动摆放 · R / 右键旋转 · 单击查看' }}</span>
            <button v-if="!pick && selectedUid && run.board.placed.some(i => i.uid === selectedUid)" class="fr-style-chip" data-testid="run-stow" @click="transferItem(selectedUid, true)">移回托盘</button>
            <button class="fr-style-chip" :disabled="!!pick || !run.board.history.canUndo()" @click="undoPack">撤销 Ctrl Z</button>
          </div>
          <div class="fr-pack-layout">
          <CaseCanvas
            ref="packCanvas"
            organize drag-only
            @stow="transferItem($event, true)"
            @hover-item="hovered = $event"
            @preview="(board, msg) => previewText = board ? '可放置 · ' + board.beltLinks().length + ' 条连线' : msg"
            :board="run.board"
            :revision="caseRev"
            :picking="pick"
            :selected-uid="selectedUid"
            :foam-bg-url="FOAM_BG"
            :unlinked-uids="unlinkedUids"
            @pick-board-item="onPickBoard"
            @select-item="(uid) => (selectedUid = uid)"
            @place-at="onPlaceAt"
            @rotate-request="rotatePick"
            @cancel-pick="pick = null"
          />
          <section class="fr-pack-info">
            <h3>{{ selectedItem?.name || '行动路线' }}</h3>
            <p v-if="selectedItem">{{ selectedItem.description || '放入手提箱后可在本战使用。' }}</p>
            <template v-else>
              <div v-for="(label, i) in ['装卸大厅', '分支遭遇', '核心封锁线']" :key="label"
                class="fr-stop" :class="{ current: i === runStageIndex }">
                <b>0{{ i + 1 }}</b>
                <span>{{ run.reports[i]?.stageLabel || (i === runStageIndex ? runNextWave.label : label) }}</span>
                <small>{{ i === runStageIndex ? '整备中' : i < runStageIndex ? '已突破' : '' }}</small>
              </div>
              <p>生命和刀耐久跨战保留。入箱优先匹配星标，空间不足时可将旧装备移回托盘。</p>
            </template>
          </section>
          </div>
          <div data-case-tray class="fr-tray" :class="{ receiving: pick?.mode === 'board' }">
            <span v-if="!trayItems.length" class="fr-tray-label">拖到这里卸下装备 · 托盘物品不随身出战</span>
            <span v-if="trayItems.length" class="fr-tray-label">备品托盘</span>
            <div v-for="t in trayItems" :key="t.inst.uid" class="fr-tray-item">
              <button
                type="button"
                class="fr-tray-btn"
                :class="{ 'is-picked': pick?.uid === t.inst.uid }"
                :title="t.desc"
                @mousedown.left.prevent="onPickTray(t.inst, $event)"
                @mouseenter="hovered = t.inst"
                @mouseleave="hovered = null"
                @click="selectedUid = t.inst.uid"
              >
                <img class="fr-tray-ico" draggable="false" :src="t.icon" alt="" />
                {{ t.name }}<em v-if="(t.inst.count ?? 1) > 1"> ×{{ t.inst.count }}</em>
              </button>
              <button
                type="button"
                class="fr-salvage-btn fr-equip"
                :data-testid="`equip-${t.inst.id}`"
                @click="transferItem(t.inst.uid, false)"
              >入箱</button>
              <button v-if="!t.ammo" type="button"
                class="fr-salvage-btn"
                title="拆解为当前急需弹药"
                :data-testid="`salvage-ammo-${t.inst.id}`"
                @click="onSalvageTray(t.inst.uid, 'ammo')"
              >
                拆弹
              </button>
              <button
                type="button"
                class="fr-salvage-btn"
                v-if="!t.ammo"
                title="拆解修复 +15 小刀耐久"
                @click="onSalvageTray(t.inst.uid, 'knife')"
              >
                修刀
              </button>
            </div>
          </div>
        </div>

        <div class="fr-ammo-bar">
          <span>占格弹药：</span>
          <b>9mm ×{{ boardAmmoSummary.pistol }}</b>
          <b>12G ×{{ boardAmmoSummary.shell }}</b>
          <b>AP ×{{ boardAmmoSummary.heavy }}</b>
          <span class="fr-tip">仅携带箱内弹药，弹匣计入总量</span>
        </div>
      </div>

      <aside class="fr-prep-right">
        <div class="fr-card">
          <h3>下一战敌情预告</h3>
          <p class="fr-wave-title">{{ runNextWave.label }}</p>
          <p class="fr-desc">{{ runNextWave.desc }}</p>
          <ul class="fr-enemy-list">
            <li v-for="(en, idx) in runNextWave.enemies" :key="idx">
              <span>E{{ idx + 1 }} {{ en.spec.hidden ? '未知重装目标' : en.spec.name }}</span>
              <b>{{ en.distance.toFixed(1) }}m</b>
            </li>
            <li v-if="runNextWave.props && runNextWave.props.length > 0">
              <span>走廊机关</span>
              <b>{{ runNextWave.props.map((p) => (p.kind === 'barrel' ? '爆燃油桶' : '高压电箱')).join(' + ') }}</b>
            </li>
          </ul>
        </div>

        <div class="fr-card">
          <h3>星标连线诊断（{{ boardLinks.length }} 生效）</h3>
          <ul v-if="modDiagnostics.length > 0" class="fr-diag-list">
            <li
              v-for="dg in modDiagnostics"
              :key="dg.uid"
              :class="dg.status === 'active' ? 'is-ok' : 'is-warn'"
            >
              <strong>{{ dg.status === 'active' ? '★' : '☆' }} {{ dg.name }}</strong>
              <span>{{ dg.reason }}</span>
            </li>
          </ul>
          <p v-else class="fr-desc">当前箱内暂无方向型星标配件。</p>
        </div>

        <div class="fr-card">
          <h3>竞争配方合成（稀缺原料二选一）</h3>
          <div class="fr-recipes">
            <button
              v-for="rc in boardRecipes"
              :key="rc.id"
              type="button"
              class="fr-recipe-btn"
              :disabled="!rc.available"
              :data-testid="`run-craft-${rc.id}`"
              @click="onCraft(rc.id)"
            >
              <strong>{{ rc.label }}</strong>
              <span>{{ rc.description }}</span>
            </button>
          </div>
        </div>

        <div class="fr-card">
          <h3>已入箱出战武器（{{ boardPlacedWeapons.length }}）</h3>
          <div class="fr-pill-list">
            <span v-for="wp in boardPlacedWeapons" :key="wp.uid" class="fr-pill">{{ wp.name }}</span>
          </div>
        </div>

        <button
          type="button"
          class="fr-primary-btn"
          data-testid="run-start-combat"
          :disabled="!boardPlacedWeapons.length"
          @click="startRunCombat"
        >
          {{ boardPlacedWeapons.length ? '出发迎战 · 第 ' + (runStageIndex + 1) + ' 战' : '请先将武器放入箱内' }}
        </button>
      </aside>
    </section>

    <!-- ==================== PHASE 2: COMBAT ==================== -->
    <section
      v-else-if="runPhase === 'combat' && runActiveCombat"
      ref="stageEl"
      class="fr-stage"
      :class="{ 'is-paused': pauseCaseOpen }"
      data-testid="run-combat"
      @mousemove="onMouseMove"
      @mousedown="onMouseDown"
      @contextmenu.prevent
    >
      <canvas ref="fpsCanvasEl" class="fr-fps-canvas" />
      <MovementHud v-if="drillHud && !pauseCaseOpen && !partsResult" v-bind="drillHud" combat />
      <div v-if="!pauseCaseOpen && drillHud?.grabWarning" class="fr-duck" data-testid="grab-warning">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 4h18M12 8v12m-6-6 6 6 6-6" />
        </svg>
        扑抓 · E 蹲下
      </div>
      <div v-if="!pauseCaseOpen && drillHud?.frontFlash" class="fr-front-flash" :style="{opacity: drillHud.frontFlash}" />
      <aside v-if="partDrill && partsResult" class="fr-parts" data-testid="part-drill">
        <strong>投掷手 · 部位拆解</strong>
        <div :class="{ broken: partDrill.hand === partDrill.limit }">
          <b>手 {{ partDrill.hand }}/{{ partDrill.limit }}</b>
          {{ partDrill.hand === partDrill.limit ? '无法投掷 · 仅近战' : '打断蓄力，重伤后无法投掷' }}
        </div>
        <div :class="{ broken: partDrill.legs === partDrill.limit }">
          <b>腿 {{ partDrill.legs }}/{{ partDrill.limit }}</b>
          {{ partDrill.legs === partDrill.limit ? '已跛行 · 移速减半' : '短暂减速，重伤跛行' }}
        </div>
        <small v-if="previousPartsResult">上轮 {{ previousPartsResult }}</small>
        <strong>本轮 {{ partsResult }}</strong>
        <button class="fr-btn" data-testid="parts-retry" @mousedown.stop @click="startDrill(PARTS_DRILL)">再练一次</button>
      </aside>
      <aside v-if="!pauseCaseOpen && grabHud" class="fr-grab" data-testid="grab-prompt">
        <div class="fr-grab-label">
          <strong v-if="grabHud.escaped">已挣脱</strong>
          <strong v-else>连按 <kbd>F</kbd> 挣脱</strong>
          <span>{{ Math.floor(grabHud.count) }}%</span>
        </div>
        <div class="fr-grab-bar" role="progressbar" aria-label="挣脱进度"
          :aria-valuenow="Math.floor(grabHud.count)" :aria-valuemax="grabHud.goal" aria-valuemin="0">
          <i :style="{ transform: 'scaleX(' + grabHud.count / grabHud.goal + ')' }" />
        </div>
        <div class="fr-grab-health">生命 {{ grabHud.hp }}<span v-if="!grabHud.escaped">　每 {{ GRAB.tickMs / 1000 }} 秒 −{{ grabHud.damage }}</span></div>
      </aside>
      <footer v-if="!pauseCaseOpen && !runActiveCombat.outcome" class="fr-bottom">
        <span>生命 {{ runActiveCombat.hp }}　
          <span v-if="runActiveCombat.unarmed" class="fr-unarmed">刀已损坏 · 徒手防御会扣血</span>
          <template v-else>刀 {{ runActiveCombat.knife }}</template>
        </span>
        <span v-if="runActiveCombat.unarmed && runActiveCombat.activeWeapon.paradigm === 'melee'">双拳</span>
        <span v-else-if="!isFirearm(runActiveCombat)" class="fr-ammo-num" :class="{ 'is-empty': activeAmmoReadout.empty }">
          {{ runActiveCombat.activeSlot.label }}
          <strong>{{ activeAmmoReadout.main }}</strong><span>{{ activeAmmoReadout.sub }}</span>
        </span>
      </footer>
      <button v-if="!pauseCaseOpen && (!runActiveCombat.outcome || drill)" class="fr-pause"
        @mousedown.stop @click="toggleTacticalPause">Tab 暂停</button>

      <div v-if="pauseCaseOpen" class="fr-modal-backdrop" @mousedown.stop>
        <div class="fr-modal">
          <h3>战术暂停 · {{ drill ? drillModes[drillMode] : runNextWave.label }}</h3>
          <p class="fr-desc">按住右键举枪，准星出现后按左键射击。松开右键取消。R 换弹，C 屏息，数字键切换装备。</p>
          <p class="fr-desc">鼠标观察，WASD 四向行走，Shift + WASD 闪避。撞箱后按住方向半速绕行。E 蹲伏，空格格挡或弹反，V 挥刀，F 踢击或处决。刀损坏后改用双拳，格挡和精防都会扣血。红线标记最前排活敌，击退后可追击。</p>
          <p class="fr-desc">精防后按敌人头顶的 F 踢开前方人群。扑抓只能按 E 蹲避，不能格挡或精防。被抓时快速连按 F 挣脱，停手后进度会回落，生命会持续减少。</p>
          <p v-if="!drill" class="fr-desc">举枪后按住左键给轨炮蓄力，松开左键发射。Shift + 左键使用冰矛、蓄力陨石或强化激光。星杖举起扫过敌人后按左键齐射。</p>
          <span v-if="hasShieldActive">护盾就绪</span>
          <span v-if="runActiveCombat.mutator">{{ runActiveCombat.mutator.name }}</span>
          <div class="fr-top-actions" @mousedown.stop>
            <div v-if="drill" class="fr-style-pills">
              <button v-for="(name,i) in drillModes" :key="name" type="button" class="fr-style-chip"
                :data-testid="'drill-'+i" :class="{ 'is-active':drillMode===i }" @click="startDrill(i)">{{ name }}</button>
              <button class="fr-style-chip" @click="exitToTitle">退出</button>
            </div>
            <div v-else class="fr-style-pills">
              <button
                v-for="st in STYLE_OPTIONS"
                :key="st"
                type="button"
                class="fr-style-chip"
                :class="{ 'is-active': renderStyle === st }"
                :data-testid="`run-hud-style-${st}`"
                @click="setRenderStyle(st)"
              >
                {{ CORRIDOR_STYLE_LABELS[st] }}
              </button>
              <small>720P</small>
            </div>
            <button
              type="button"
              class="fr-btn"
              data-testid="run-sfx-toggle"
              @mousedown.stop
              @click="togglePlaceholderSfx"
            >
              占位音：{{ sfxEnabled ? '开' : '关' }}
            </button>
          </div>
          <div class="fr-belt">
            <button
              v-for="(s, idx) in runActiveCombat.slots"
              :key="s.key"
              type="button"
              class="fr-slot"
              :class="{ 'is-active': idx === runActiveCombat.activeSlotIndex }"
              @click="selectCombatSlot(idx)"
            >
              <svg v-if="s.key === 'combat_knife' && runActiveCombat.unarmed" class="fr-slot-art" viewBox="0 0 40 32" fill="#f9bc84" aria-hidden="true">
                <path d="M9 13V6q3-4 5 0v6H9m6 0V4q3-4 5 0v8zm6 0V5q3-4 5 0v7zm6 0V7q3-4 5 0v7h-5zM8 14h14q1 5-7 5v2q10 0 9-7h2v2h6l-3 9H13l-6-6zM13 26h16v4H13z" />
              </svg>
              <img v-else class="fr-slot-art" :src="slotArt(s.weaponId ?? s.key, s.label)" alt="" />
              <kbd>{{ idx + 1 }}</kbd>
              <span class="fr-slot-label">{{ s.key === 'combat_knife' && runActiveCombat.unarmed ? '双拳' : s.label.slice(0, 4) }}</span>
              <em v-if="s.count !== undefined">{{ s.count }}</em>
            </button>
          </div>
          <p class="fr-desc">暂停期间冻结战斗推进，不可排队攻击。</p>
          <div class="fr-pill-list">
            <span v-for="(lk, i) in runActiveCombat.activeModLinks" :key="i" class="fr-pill">{{ lk }}</span>
            <span v-if="runActiveCombat.activeModLinks.length === 0" class="fr-sub">当前无星标连线</span>
          </div>
          <button
            type="button"
            class="fr-primary-btn"
            @click="toggleTacticalPause"
          >
            继续交战 (TAB)
          </button>
          <button
            v-if="props.standalone"
            type="button"
            class="fr-btn"
            data-testid="spectrum-pause-exit"
            @click="exitToTitle"
          >
            退出至标题页
          </button>
        </div>
      </div>
    </section>

    <!-- ==================== PHASE 3: REPORT ==================== -->
    <section v-else-if="runPhase === 'report' && latestRep" class="fr-center-panel" data-testid="run-report">
      <div class="fr-report-wrap">
        <div class="fr-prep-head">
          <h2>第 {{ latestRep.stageIndex + 1 }} 战结算 · {{ latestRep.stageLabel }}</h2>
          <button
            v-if="props.standalone"
            type="button"
            class="fr-exit-btn"
            data-testid="spectrum-exit-title"
            @click="exitToTitle"
          >
            返回标题
          </button>
        </div>
        <div class="fr-report-grid">
          <div class="fr-card">
            <h3>RPG 构筑贡献</h3>
            <ul class="fr-stat-list">
              <li><span>星标配件触发</span><b>{{ latestRep.report.buildSide.modTriggers }} 次</b></li>
              <li><span>元素联动 / 机关触发</span><b>{{ latestRep.report.buildSide.elementalCombos }} / {{ latestRep.report.buildSide.propsTriggered }} 次</b></li>
              <li><span>碎冰暴击</span><b>{{ latestRep.report.buildSide.shatters }} 次</b></li>
              <li><span>剩余生命 / 刀耐久</span><b>{{ latestRep.report.buildSide.remainingHp }} / {{ latestRep.report.buildSide.remainingKnife }}</b></li>
              <li><span>一次性护盾</span><b>{{ latestRep.report.buildSide.shieldConsumed ? '已触发消耗' : '完好/未带' }}</b></li>
            </ul>
            <div v-if="Object.keys(latestRep.report.buildSide.modBreakdown).length > 0" class="fr-pill-list" style="margin-top:8px">
              <span v-for="(cnt, name) in latestRep.report.buildSide.modBreakdown" :key="name" class="fr-pill">
                {{ name }} ×{{ cnt }}
              </span>
            </div>
            <div class="fr-ammo-bar" style="margin-top:8px">
              <span>余弹：</span>
              <b v-for="(v, k) in latestRep.report.buildSide.remainingAmmo" :key="k">{{ k }} ×{{ v }}</b>
            </div>
          </div>

          <div class="fr-card">
            <h3>实时反应表现</h3>
            <ul class="fr-stat-list">
              <li><span>命中率</span><b>{{ latestRep.report.reactionSide.accuracyPct }}%（{{ latestRep.report.reactionSide.shotsHit }}/{{ latestRep.report.reactionSide.shotsFired }}）</b></li>
              <li><span>爆头 / 打腿 / 断斧</span><b>{{ latestRep.report.reactionSide.headshots }} / {{ latestRep.report.reactionSide.legHits }} / {{ latestRep.report.reactionSide.axesShotDown }}</b></li>
              <li><span>未命中次数</span><b>{{ latestRep.report.reactionSide.misses }}</b></li>
              <li><span>完美弹反 / 格挡</span><b>{{ latestRep.report.reactionSide.parries }} / {{ latestRep.report.reactionSide.blocks }}</b></li>
              <li><span>横向闪避 / 蹲伏</span><b>{{ latestRep.report.reactionSide.dodges }} / {{ latestRep.report.reactionSide.crouchEvades }}</b></li>
              <li><span>反击暴击 / 破防</span><b>{{ latestRep.report.reactionSide.counterHits }} / {{ latestRep.report.reactionSide.guardBreaks }}</b></li>
              <li><span>体术处决 / 跳弹</span><b>{{ latestRep.report.reactionSide.executions }} / {{ latestRep.report.reactionSide.ricochets }}</b></li>
            </ul>
            <div v-if="latestRep.report.tacticalNotes.length > 0" class="fr-notes">
              <small v-for="(note, i) in latestRep.report.tacticalNotes" :key="i">• {{ note }}</small>
            </div>
          </div>
        </div>
        <button type="button" class="fr-primary-btn" data-testid="run-to-draft" @click="goToDraft">
          前往战后三选一蓝图
        </button>
      </div>
    </section>

    <!-- ==================== PHASE 4: 3-CHOICE BLUEPRINT DRAFT ==================== -->
    <section v-else-if="runPhase === 'draft'" class="fr-center-panel" data-testid="run-draft">
      <div class="fr-report-wrap">
        <header class="fr-prep-head">
          <div>
            <h2>第 {{ runStageIndex + 1 }} 战后 · 选择战利品</h2>
            <p class="fr-sub">生命 {{ runHp }}/100 · 刀耐久 {{ runKnife }}/100 · 选一件加入托盘，或放弃奖励休整</p>
          </div>
          <button type="button" class="fr-btn" data-testid="run-draft-skip" @click="skipDraft">
            休整（+{{ Math.min(15, 100 - runHp) }} 生命 / +{{ Math.min(12, 100 - runKnife) }} 刀耐久）
          </button>
        </header>
        <div class="fr-draft-grid">
          <div v-for="(dr, idx) in runDrafts" :key="dr.id" class="fr-card fr-draft-card" :class="`is-${dr.rarity}`">
            <img class="fr-draft-art" :src="resolveSpectrumItemArt(dr.itemId, dr.title)" alt="" />
            <div class="fr-draft-meta">
              <span class="fr-tag">{{ dr.tag }}</span>
              <small class="fr-dim">{{ dr.shapeLabel }}</small>
            </div>
            <h3>{{ dr.title }}</h3>
            <p class="fr-desc">{{ dr.desc }}</p>
            <button
              type="button"
              class="fr-primary-btn"
              :data-testid="`run-draft-${idx}`"
              @click="pickDraft(dr.id)"
            >
              收入托盘
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- ==================== PHASE 5: BRANCHING ROUTES ==================== -->
    <section v-else-if="runPhase === 'route'" class="fr-center-panel" data-testid="run-route">
      <div class="fr-report-wrap">
        <h2>{{ runStageIndex === 0 ? '第二战 · 选择路线' : '终战前 · 选择补给' }}</h2>
        <p class="fr-sub">生命 {{ runHp }} · 刀耐久 {{ runKnife }}　/　{{ latestRep?.draftTitle }}　/　选定后立即领取，进入下一战整备。</p>
        <div class="fr-route-grid">
          <div v-for="(rt, idx) in runRoutes" :key="rt.id" class="fr-card fr-route-card">
            <img class="fr-route-img" :src="SPECTRUM_ROUTE_ART[rt.sceneKey]" alt="" />
            <div class="fr-draft-meta">
              <span class="fr-tag">{{ rt.tag }}</span>
              <small v-if="rt.mutator" class="fr-mutator-mini">{{ CORRIDOR_MUTATORS[rt.mutator].name }}</small>
            </div>
            <h3>{{ rt.title }}</h3>
            <p class="fr-desc">{{ rt.desc }}</p>
            <p class="fr-tradeoff">取舍代价：{{ rt.tradeoffNote }}</p>
            <ul class="fr-enemy-list">
              <li v-for="(rw, ri) in rt.rewards" :key="ri">
                <span>奖励</span><b>{{ rw.label }}</b>
              </li>
              <li v-if="rt.repairKnife"><span>修刀</span><b>+{{ rt.repairKnife }} 耐久</b></li>
              <li v-if="rt.healHp"><span>休整</span><b>+{{ rt.healHp }} HP</b></li>
            </ul>
            <button
              type="button"
              class="fr-primary-btn"
              :data-testid="`run-route-${idx}`"
              @click="pickRoute(rt.id)"
            >
              领取并整备
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- ==================== PHASE 6: RUN ENDED ==================== -->
    <section v-else class="fr-center-panel" data-testid="run-ended">
      <div class="fr-report-wrap">
        <div class="fr-end-head">
          <div>
            <h2>{{ runSummary.outcome === 'victory' ? '封锁线突破成功！' : '行动失败' }}</h2>
            <p class="fr-desc">
              种子 #{{ runSummary.seed }} · 已完成 {{ runSummary.stagesCleared }} / {{ runSummary.totalStages }} 战 · 最终 HP {{ runSummary.finalHp }} · 刀耐久 {{ runSummary.finalKnife }}
            </p>
          </div>
          <div class="fr-grade-badge" :class="`grade-${runSummary.grade}`">{{ runSummary.grade }}</div>
        </div>
        <div class="fr-card">
          <h3>三战总览</h3>
          <div class="fr-pill-list" style="margin-bottom:8px">
            <span v-for="m in runSummary.medals" :key="m" class="fr-pill">★ {{ m }}</span>
            <span v-if="runSummary.medals.length === 0" class="fr-sub">继续优化构筑与弹反可解锁战术勋章</span>
          </div>
          <p class="fr-sub">
            总命中率 {{ runSummary.accuracyPct }}% · 配件触发 {{ runSummary.totalModTriggers }} · 元素联动 {{ runSummary.totalCombos }} · 机关引爆 {{ runSummary.totalPropsTriggered }} · 总受伤 {{ runSummary.totalDamageTaken }}
          </p>
          <p class="fr-dim" style="margin:6px 0 0;font-size:11px">
            本地战绩：累计 {{ record.runs }} 局 · 突破 {{ record.wins }} 次 · 历史最高评级 {{ record.bestGrade }}
          </p>
        </div>
        <div class="fr-card">
          <h3>行动回顾</h3>
          <div v-for="st in run.reports" :key="st.stageIndex" class="fr-stage-line">
            <b>{{ st.stageIndex + 1 }}　{{ st.stageLabel }}</b>
            <span>{{ st.routeTitle || '初始装备' }} · {{ st.weapons.join(' / ') }}</span>
            <span>失血 {{ st.report.reactionSide.damageTaken }}</span>
            <strong>{{ st.draftTitle || (st.report.outcome === 'victory' ? '突破' : '阵亡') }}</strong>
          </div>
        </div>
        <div class="fr-end-actions">
          <button type="button" class="fr-primary-btn" data-testid="run-restart" @click="restartWholeRun(runSummary.seed)">
            同种子换流派重开
          </button>
          <button type="button" class="fr-btn" data-testid="run-random-restart" @click="restartWholeRun((runSeed + Math.floor(Math.random() * 9998)) % 9999 + 1)">
            随机新种子开局
          </button>
          <button
            v-if="props.standalone"
            type="button"
            class="fr-btn"
            data-testid="spectrum-exit-title"
            @click="exitToTitle"
          >
            返回标题页
          </button>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.fr-shell {
  width: 100%;
  height: 100%;
  background: radial-gradient(circle at top, #121826 0%, #05070b 70%);
  color: #e2e8f0;
  font-family: 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  overflow: hidden;
}
.fr-prep {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(260px, 340px);
  gap: 12px;
  height: 100%;
  padding: 12px;
  box-sizing: border-box;
  overflow: auto;
}
.fr-prep-left,
.fr-prep-right {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.fr-prep-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}
.fr-head-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.fr-prep-head h2 { margin: 0; font-size: 16px; color: #fbbf24; }
.fr-sub { margin: 2px 0 0; font-size: 12px; color: #94a3b8; }
.fr-vitals-badge {
  display: flex; gap: 10px; background: rgba(15, 23, 42, 0.85);
  border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 6px; padding: 5px 10px;
  font-size: 12px; white-space: nowrap;
}
.fr-vitals-badge b { color: #fbbf24; }
.fr-exit-btn {
  background: rgba(15, 23, 42, 0.88);
  border: 1px solid rgba(148, 163, 184, 0.35);
  color: #cbd5e1;
  border-radius: 6px;
  padding: 5px 10px;
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
}
.fr-exit-btn:hover {
  border-color: #fbbf24;
  color: #fde68a;
}
.fr-seed-bar {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 11px;
}
.fr-seed-label { color: #cbd5e1; font-weight: 600; }
.fr-seed-chip {
  background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(148, 163, 184, 0.28);
  color: #cbd5e1; border-radius: 4px; padding: 2px 7px; font-size: 11px; cursor: pointer;
}
.fr-seed-chip.is-active { border-color: #fbbf24; color: #fbbf24; background: rgba(251, 191, 36, 0.12); }
.fr-mutator-pill {
  margin-left: auto; padding: 2px 8px; border-radius: 4px;
  background: rgba(244, 63, 94, 0.14); border: 1px solid rgba(244, 63, 94, 0.35); color: #fda4af;
}
.fr-style-pills { display: inline-flex; align-items: center; gap: 4px; flex-wrap: nowrap; }
.fr-style-chip {
  background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(148, 163, 184, 0.28);
  color: #cbd5e1; border-radius: 4px; padding: 2px 7px; font-size: 10.5px; cursor: pointer; white-space: nowrap;
}
.fr-style-chip.is-active { border-color: #fbbf24; color: #fde68a; background: rgba(251, 191, 36, 0.16); }
.fr-style-chip.is-tier { border-color: rgba(56, 189, 248, 0.45); color: #7dd3fc; }
.fr-dim { color: #94a3b8; }
.fr-mutator-mini, .fr-shield-mini {
  font-size: 10px; padding: 1px 6px; border-radius: 4px;
  background: rgba(56, 189, 248, 0.16); border: 1px solid rgba(56, 189, 248, 0.35); color: #7dd3fc;
}
.fr-shield-mini { background: rgba(192, 132, 252, 0.18); border-color: rgba(192, 132, 252, 0.45); color: #e9d5ff; }
.fr-presets { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.fr-preset-btn {
  text-align: left; background: rgba(15, 23, 42, 0.8); border: 1px solid rgba(148, 163, 184, 0.2);
  border-radius: 6px; padding: 6px 9px; color: #e2e8f0; cursor: pointer;
}
.fr-preset-btn.is-active { border-color: #fbbf24; background: rgba(251, 191, 36, 0.12); }
.fr-preset-btn strong { display: block; font-size: 12px; }
.fr-preset-btn span { font-size: 10px; color: #94a3b8; }
.fr-pack-layout { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; }
.fr-pack-info { flex: 1 1 245px; padding: 8px; color: #cbd5e1; font-size: 13px; }
.fr-pack-info h3 { font-size: 14px; margin: 0 0 10px; color: #fcd34d; }
.fr-pack-info p { color: #a6b6cc; line-height: 1.65; margin-bottom: 0; }
.fr-stop { display: flex; gap: 10px; padding: 10px 0; border-bottom: 1px solid #263044; }
.fr-stop b { font-family: monospace; color: #94a3b8; }
.fr-stop small { margin-left: auto; }
.fr-stop.current, .fr-stop.current b { color: #5eead4; }
.fr-pack-tools {
  display: flex; gap: 8px; align-items: center; min-height: 30px;
  font-size: 12px; color: #cbd5e1; margin-bottom: 4px;
}
.fr-pack-tools span { margin-right: auto; }
.fr-stage-line {
  display: grid; grid-template-columns: 1.2fr 2fr .55fr 1fr;
  gap: 10px; padding: 10px 0; font-size: 12px; color: #cbd5e1;
  border-top: 1px solid #334155;
}
.fr-stage-line strong { color: #fcd34d; text-align: right; }
.fr-primary-btn:disabled { opacity: .55; cursor: not-allowed; }
.fr-board-wrap {
  flex: 1; min-height: 270px; background: rgba(2, 6, 23, 0.72);
  border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 8px; padding: 8px; overflow: auto;
}
.fr-ammo-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; font-size: 12px; color: #cbd5e1; }
.fr-ammo-bar b { color: #fde047; }
.fr-tip { margin-left: auto; color: #64748b; font-size: 11px; }
.fr-tray {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
  margin-top: 6px; min-height: 38px; padding: 5px 10px; border: 1px dashed #41556b;
  background: #101b29; border-radius: 6px; user-select: none;
}
.fr-tray.receiving { border-color: #5eead4; }
.fr-tray.receiving:hover { background: #124038; }
.fr-tray-label { font-size: 12px; color: #b3c7dc; }
.fr-pack-layout :deep(canvas) { max-width: 100%; height: auto !important; cursor: grab; }
.fr-pack-layout :deep(canvas:active), .fr-tray .fr-tray-btn:active { cursor: grabbing; }
.fr-pack-tools { user-select: none; }
.fr-pack-tools button:disabled { opacity: .45; }
.fr-tray .fr-tray-btn { cursor: grab; padding: 5px 9px; font-size: 12px; }
.fr-tray .fr-tray-ico { width: 26px; height: 26px; }
.fr-tray-item { display: inline-flex; align-items: center; gap: 2px; }
.fr-tray-btn {
  display: inline-flex; align-items: center; gap: 4px;
  background: rgba(30, 41, 59, 0.85); border: 1px solid rgba(148, 163, 184, 0.28);
  border-radius: 5px; padding: 3px 7px; color: #e2e8f0; font-size: 11px; cursor: pointer;
}
.fr-tray-ico { width: 16px; height: 16px; object-fit: cover; border-radius: 2px; }
.fr-tray-btn.is-picked { border-color: #fbbf24; background: rgba(251, 191, 36, 0.2); }
.fr-tray-btn em { font-style: normal; color: #fbbf24; }
.fr-salvage-btn {
  background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(148, 163, 184, 0.25);
  border-radius: 4px; padding: 2px 5px; color: #94a3b8; font-size: 10px; cursor: pointer;
}
.fr-salvage-btn.fr-equip { color: #99f6e4; border-color: #115e59; }
.fr-salvage-btn:hover { color: #fbbf24; border-color: rgba(251, 191, 36, 0.5); }
.fr-card {
  background: rgba(15, 23, 42, 0.82); border: 1px solid rgba(148, 163, 184, 0.18);
  border-radius: 8px; padding: 9px 11px;
}
.fr-card h3 { margin: 0 0 5px; font-size: 12.5px; color: #f8fafc; }
.fr-wave-title { margin: 0 0 3px; font-weight: 700; color: #fbbf24; font-size: 12px; }
.fr-desc { margin: 0 0 5px; font-size: 11px; color: #94a3b8; line-height: 1.45; }
.fr-tradeoff { margin: 0 0 6px; font-size: 11px; color: #fca5a5; }
.fr-enemy-list, .fr-stat-list, .fr-diag-list {
  list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; font-size: 11.5px;
}
.fr-enemy-list li, .fr-stat-list li {
  display: flex; justify-content: space-between; border-bottom: 1px dashed rgba(148, 163, 184, 0.15); padding-bottom: 2px;
}
.fr-diag-list li {
  display: flex; flex-direction: column; gap: 1px; padding: 4px 6px; border-radius: 4px; font-size: 11px;
}
.fr-diag-list li.is-ok { background: rgba(16, 185, 129, 0.1); border-left: 2px solid #34d399; }
.fr-diag-list li.is-ok strong { color: #6ee7b7; }
.fr-diag-list li.is-warn { background: rgba(245, 158, 11, 0.12); border-left: 2px solid #f59e0b; }
.fr-diag-list li.is-warn strong { color: #fcd34d; }
.fr-diag-list span { color: #cbd5e1; font-size: 10.5px; }
.fr-recipes { display: flex; flex-direction: column; gap: 5px; }
.fr-recipe-btn {
  text-align: left; background: rgba(30, 41, 59, 0.85); border: 1px solid rgba(56, 189, 248, 0.35);
  border-radius: 6px; padding: 5px 8px; color: #e2e8f0; cursor: pointer;
}
.fr-recipe-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.fr-recipe-btn strong { display: block; font-size: 11.5px; color: #7dd3fc; }
.fr-recipe-btn span { font-size: 10px; color: #94a3b8; }
.fr-pill-list { display: flex; flex-wrap: wrap; gap: 5px; }
.fr-pill {
  background: rgba(251, 191, 36, 0.14); border: 1px solid rgba(251, 191, 36, 0.35);
  border-radius: 4px; padding: 2px 6px; font-size: 11px; color: #fde68a;
}
.fr-primary-btn {
  margin-top: auto; background: linear-gradient(135deg, #d97706, #b45309);
  border: 1px solid #fbbf24; color: #fff; font-weight: 700; font-size: 13px;
  border-radius: 7px; padding: 9px 14px; cursor: pointer;
}
.fr-stage { position: relative; width: 100%; height: 100%; overflow: hidden; cursor: none; background: #04060a; }
.fr-stage.is-paused { cursor: default; }
.fr-fps-canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.fr-pause {
  position: absolute; right: 18px; top: 12px; padding: 4px; background: none; border: 0;
  color: #cbd5e1; font-size: 12px; cursor: pointer; text-shadow: 0 1px 3px #000;
}
.fr-top-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.fr-top-actions .fr-style-pills { flex-wrap: wrap; }
.fr-parts {
  position: absolute; z-index: 5; top: 58px; left: 12px; display: grid; gap: 8px;
  padding: 12px 14px; background: rgba(8, 10, 13, .85); border-left: 2px solid #c7a466;
  color: #dddcd6; font-size: 13px; pointer-events: none; font-variant-numeric: tabular-nums;
}
.fr-parts strong, .fr-parts .broken { color: #f0c781; }
.fr-parts b { display: inline-block; width: 52px; }
.fr-parts small { color: #b6bdc5; font-size: 12px; }
.fr-parts button { justify-content: center; pointer-events: auto; }
.fr-btn {
  background: rgba(5, 8, 14, 0.78); border: 1px solid rgba(255,255,255,0.14);
  border-radius: 6px; padding: 5px 10px; font-size: 12px; color: #e2e8f0;
  display: flex; align-items: center; gap: 6px; cursor: pointer;
}
.fr-grab {
  position: absolute; left: 50%; bottom: 11%; transform: translateX(-50%);
  width: min(294px, 85%); padding: 12px 18px; pointer-events: none;
  color: #fff1db; background: linear-gradient(100deg, #25130eea, #090e14ee);
  border-top: 2px solid #f48856; box-shadow: 0 6px 26px #0007;
  display: grid; gap: 8px; font-size: 14px; font-variant-numeric: tabular-nums;
}
.fr-grab strong { color: #ffb57f; letter-spacing: .15em; }
.fr-grab kbd { color: #fff; font-weight: 700; padding: 1px 5px; border: 1px solid #a19b90; border-radius: 3px; }
.fr-grab-label { display: flex; justify-content: space-between; align-items: center; font-size: 16px; }
.fr-grab-bar { background: #ffffff30; height: 12px; }
.fr-grab-bar i { display: block; height: 100%; transform-origin: left; background: #ffbd72; box-shadow: 0 0 8px #ff8a4244; }
.fr-grab-health { color: #ffa497; font-weight: 600; }
.fr-duck {
  position: absolute; top: 18%; left: 50%; transform: translateX(-50%);
  display: flex; align-items: center; gap: 7px; padding: 6px 13px;
  color: #ffb05e; background: #231308eb; border-bottom: 2px solid #ff8529;
  font-weight: 800; letter-spacing: 1px; pointer-events: none;
}
.fr-unarmed { color: #ffbb81; }
.fr-front-flash {
  position: absolute; inset: auto 10% 0; height: 4px; pointer-events: none;
  background: linear-gradient(90deg, transparent, #ff4134 35%, #ff4134 65%, transparent);
}
.fr-bottom {
  position: absolute; bottom: 18px; left: 22px; right: 22px; pointer-events: none;
  display: flex; justify-content: space-between; align-items: baseline;
  font-variant-numeric: tabular-nums; font-size: 14px; color: #e2e8f0;
  text-shadow: 0 1px 3px #000, 0 0 6px #000;
}
.fr-belt { display: flex; gap: 6px; flex-wrap: wrap; }
.fr-slot {
  position: relative; width: 68px; height: 50px; overflow: hidden;
  display: flex; align-items: flex-end; justify-content: center; padding-bottom: 3px;
  background: rgba(5,8,14,0.88); border: 1px solid rgba(148,163,184,0.28); border-radius: 6px;
  color: #e2e8f0; font-size: 10.5px; cursor: pointer;
}
.fr-slot-art {
  position: absolute; inset: 3px 6px 14px; width: calc(100% - 12px); height: calc(100% - 17px);
  object-fit: contain; pointer-events: none; filter: drop-shadow(0 2px 3px rgba(0,0,0,0.85));
}
.fr-slot-label { position: relative; z-index: 1; text-shadow: 0 1px 2px #000; }
.fr-slot.is-active { border-color: #fbbf24; background: rgba(251,191,36,0.16); }
.fr-slot kbd { position: absolute; top: 2px; left: 4px; font-size: 9px; color: #94a3b8; z-index: 2; }
.fr-slot em { position: absolute; top: 2px; right: 4px; font-style: normal; font-size: 9px; color: #7dd3fc; z-index: 2; }
.fr-ammo-num strong { font-size: 22px; color: #f8fafc; font-family: Consolas, monospace; }
.fr-ammo-num.is-empty strong { color: #f87171; }
.fr-ammo-num span { font-size: 11px; color: #94a3b8; margin-left: 4px; }
.fr-modal-backdrop { position: absolute; inset: 0; background: rgba(2,6,23,0.72); z-index: 20; display: grid; place-items: center; }
.fr-modal { width: min(600px, 90%); max-height: 90%; overflow: auto; box-sizing: border-box; background: #0f172a; border: 1px solid rgba(251,191,36,0.5); border-radius: 10px; padding: 16px; display: flex; flex-direction: column; gap: 10px; }
.fr-center-panel { width: 100%; height: 100%; display: grid; place-items: center; padding: 16px; box-sizing: border-box; overflow: auto; }
.fr-report-wrap { width: min(920px, 100%); display: flex; flex-direction: column; gap: 12px; }
.fr-report-wrap h2 { margin: 0; color: #fbbf24; font-size: 20px; }
.fr-report-grid, .fr-route-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.fr-draft-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.fr-draft-card { display: flex; flex-direction: column; gap: 7px; }
.fr-draft-card.is-relic { border-color: rgba(45, 212, 191, 0.65); }
.fr-draft-art { width: 100%; height: 128px; object-fit: contain; border-radius: 6px; background: #0c1017; }
.fr-draft-meta { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.fr-route-card { display: flex; flex-direction: column; gap: 7px; overflow: hidden; }
.fr-route-img { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 6px; }
.fr-tag { align-self: flex-start; font-size: 10px; padding: 2px 6px; border-radius: 4px; background: rgba(56,189,248,0.16); color: #7dd3fc; }
.fr-notes { margin-top: 8px; display: flex; flex-direction: column; gap: 3px; color: #fde68a; font-size: 11px; }
.fr-end-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.fr-grade-badge {
  width: 64px; height: 64px; border-radius: 12px; display: grid; place-items: center;
  font-size: 36px; font-weight: 900; border: 2px solid #fbbf24; background: rgba(251,191,36,0.16); color: #fde047;
}
.fr-grade-badge.grade-A { border-color: #38bdf8; color: #7dd3fc; background: rgba(56,189,248,0.14); }
.fr-grade-badge.grade-B { border-color: #4ade80; color: #86efac; background: rgba(74,222,128,0.14); }
.fr-grade-badge.grade-C { border-color: #94a3b8; color: #cbd5e1; background: rgba(148,163,184,0.14); }
.fr-end-actions { display: flex; gap: 10px; flex-wrap: wrap; }
@media (max-width: 920px) {
  .fr-prep, .fr-report-grid, .fr-route-grid, .fr-draft-grid { grid-template-columns: 1fr; }
}
</style>
