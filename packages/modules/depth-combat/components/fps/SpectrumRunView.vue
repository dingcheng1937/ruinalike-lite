<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import art from '@combat-art';
import type { CaseInstance } from '../../../../shared/case/engine/case-board';
import CaseCanvas from '../../../../shared/case/components/CaseCanvas.vue';
import {
  CORRIDOR_STYLE_LABELS,
  loadSavedCorridorStyle,
  saveCorridorStyle,
  type CorridorStylePresetId,
  type Ps1ResolutionTier,
} from '../hud/corridor-postfx';
import { FOAM_BG } from '../hud/combat-art/items';
import { CORRIDOR_TEXTURES } from '../hud/combat-art/corridor';
import { type TacticalCorridorTextures } from '../../../../combat-view/tactical-corridor';
import {
  SPECTRUM_ENEMY_ART,
  SPECTRUM_HANDS_ART,
  SPECTRUM_PROP_ART,
  SPECTRUM_ROUTE_ART,
  resolveSpectrumItemArt,
} from '../hud/combat-art/spectrum';
import { SpriteAssetBank } from '../hud/fps-sprite-collider';
import { FPS_JUICE_PRESETS, type FpsJuiceConfig, type FpsWeaponSpec } from '../../engine/fps-weapons';
import {
  applyRecoilImpulse,
  cancelReload,
  computeZoom,
  createFpsAimState,
  getAimScreenPos,
  samplePelletPoints,
  screenToWorld,
  stepFpsAim,
  stepProjectiles,
  worldToScreen,
  type FpsCamera,
  type FpsViewport,
} from '../../engine/fps-ballistics';
import { PlaceholderSfx } from './fps-placeholder-sfx';
import { FpsVfxPool } from '../hud/fps-vfx';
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
  type RunRouteChoice,
} from '../../engine/fps-run';
import {
  CORRIDOR_MUTATORS,
  ENEMY_SPECS,
  type ArenaEvent,
  type ArenaIncomingAxe,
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

export interface SavedRunRecord {
  bestGrade: 'S' | 'A' | 'B' | 'C';
  wins: number;
  runs: number;
}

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

const RECORD_KEY = 'ruinalike_fps_run_record_v1';
const GRADE_RANK: Record<SavedRunRecord['bestGrade'], number> = { C: 1, B: 2, A: 3, S: 4 };

function loadRecord(): SavedRunRecord {
  try {
    const raw = localStorage.getItem(RECORD_KEY);
    if (!raw) return { bestGrade: 'C', wins: 0, runs: 0 };
    const parsed = JSON.parse(raw) as Partial<SavedRunRecord>;
    return {
      bestGrade: parsed.bestGrade && parsed.bestGrade in GRADE_RANK ? parsed.bestGrade : 'C',
      wins: Number(parsed.wins) || 0,
      runs: Number(parsed.runs) || 0,
    };
  } catch {
    return { bestGrade: 'C', wins: 0, runs: 0 };
  }
}

function saveRunResult(grade: SavedRunRecord['bestGrade'], won: boolean): SavedRunRecord {
  const cur = loadRecord();
  const next: SavedRunRecord = {
    bestGrade: GRADE_RANK[grade] > GRADE_RANK[cur.bestGrade] ? grade : cur.bestGrade,
    wins: cur.wins + (won ? 1 : 0),
    runs: cur.runs + 1,
  };
  try {
    localStorage.setItem(RECORD_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage errors */
  }
  return next;
}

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
const juice = reactive<FpsJuiceConfig>({ ...FPS_JUICE_PRESETS.tactical });

const stageEl = ref<HTMLElement | null>(null);
const fpsCanvasEl = ref<HTMLCanvasElement | null>(null);
const pauseCaseOpen = ref(false);
const uiTick = ref(0);
const caseRev = ref(0);
const statusToast = ref('选择流派预设或调整 7×4 海绵手提箱星标连线，点击出发进入实时 2D FPS 封锁线！');
const selectedUid = ref<string | null>(null);
const pick = ref<{ mode: 'board' | 'tray'; uid: string; itemId: string; rotation: number } | null>(null);
const stageSize = ref({ width: 960, height: 640 });
const baseScale = ref(1);
const animTimeMs = ref(0);
const record = ref<SavedRunRecord>(loadRecord());
let impact: {kind: string; side: string; height: string; timer: number} | undefined;
let kickTimer = 0;
let knifeSlashTimer = 0;
let knifeHeldSinceMs = 0;
let knifeThrustProgress = 0;
const drillModes = ['1v1 博弈','快劈重劈','扑抓脱困','后排飞斧','三敌控场'];
const drillMode = ref(0);

function togglePlaceholderSfx(): void {
  sfxEnabled.value = sfx.toggle();
}
const damageArc = ref<{ side: 'left' | 'center' | 'right'; timer: number }>({
  side: 'center',
  timer: 0,
});

const savedStyle = loadSavedCorridorStyle();
const renderStyle = ref<CorridorStylePresetId>(props.renderStyle ?? 'realistic');
const ps1Tier = ref<Ps1ResolutionTier>(props.ps1Tier ?? savedStyle.ps1Tier);
const STYLE_OPTIONS: readonly CorridorStylePresetId[] = ['realistic', 'comic_ink'];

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

function getCam(): FpsCamera {

  return {
    camX: aim.camX,
    camY: aim.camY,
    zoom: Math.min(1.16, computeZoom(currentWeapon(), aim.adsProgress)),
    shakeX: aim.shakeX,
    shakeY: aim.shakeY,
  };
}

function emitFeedback(c: FpsArenaEngine, events: readonly ArenaEvent[], fx: number, fy: number): void {
  for (const ev of events) {
    if (ev.sfx) sfx.play(ev.sfx);
    if (ev.focusBoost) {
      aim.focusProgress = 1;
      aim.bloom = 0;
      vfx.spawnShockwave(FPS_WORLD_W * 0.5, FPS_WORLD_H * 0.5, 110, '#7dd3fc', 0.24);
    }
    if (ev.strikeHeight && ['hurt','block','parry','dodge','crouch_evade','safe'].includes(ev.kind)) {
      impact = {kind:ev.kind, side:ev.laneSide ?? 'center', height:ev.strikeHeight, timer:.32};
    }
  }
  spawnArenaEventFeedback(c, events, fx, fy, {
    aim,
    vfx,
    juice,
    applyResourceRefunds: true,
    onDamageArc: (side) => {
      damageArc.value = { side, timer: 0.45 };
    },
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
  if (run.applyPreset(id)) {
    caseRev.value++;
    uiTick.value++;
    const p = FPS_RUN_PRESETS.find((x) => x.id === id);
    statusToast.value = `已载入流派「${p?.name ?? id}」：星标配件已自动连线生效！`;
  }
}

function switchSeed(newSeed: number): void {
  run.restart(newSeed);
  resultRecordedForRun = false;
  pick.value = null;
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
  caseRev.value++;
  uiTick.value++;
  statusToast.value = res.note;
}

const trayItems = computed(() => {
  void caseRev.value;
  return run.board.tray.map((inst) => ({
    inst,
    name: run.board.getDef(inst)?.name ?? inst.id,
    desc: run.board.getDef(inst)?.description ?? '',
    icon: resolveSpectrumItemArt(inst.id, run.board.getDef(inst)?.name ?? inst.id),
  }));
});

function onPickBoard(inst: CaseInstance): void {
  selectedUid.value = inst.uid;
  pick.value = { mode: 'board', uid: inst.uid, itemId: inst.id, rotation: inst.rotation };
}
function onPickTray(inst: CaseInstance): void {
  selectedUid.value = inst.uid;
  pick.value = { mode: 'tray', uid: inst.uid, itemId: inst.id, rotation: inst.rotation };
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
    currentCombat()?.syncFromBoard();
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
  put('combat_knife', 6, 0);
  put('pistol_round', 3, 0, 10);
  put('pistol_round', 4, 0, 10);
  put('pistol_round', 5, 0, 10);
  run.board.rebuildOccupancy();
  Object.assign(aim, createFpsAimState(FPS_WORLD_W, FPS_WORLD_H));
  run.nextWave = {
    key: 'drill',
    label: mode === 0 ? '1v1 核心博弈' : '攻防练习',
    desc: '',
    enemies: mode === 4 ? [
      {spec: ENEMY_SPECS.infected, distance: 4},
      {spec: ENEMY_SPECS.thrower, distance: 8.5},
      {spec: ENEMY_SPECS.infected, distance: 5.5},
    ] : mode === 3 ? [{spec: ENEMY_SPECS.thrower, distance: 7.5}] : [{spec: ENEMY_SPECS.infected, distance: mode === 0 ? 5.2 : 4}],
  };
  startRunCombat();
}

function startRunCombat(): void {
  impact = undefined;
  kickTimer = 0;
  knifeSlashTimer = 0;
  pick.value = null;
  pauseCaseOpen.value = false;
  vfx.clear();
  lockedEnemyUids = [];
  aim.reloading = false;
  aim.adsProgress = 0;
  aim.focusProgress = 0;
  aim.focusSuspended = false;
  aim.railCharge = 0;
  aim.fireCharge = 0;
  mouseDown = false;
  rmbDown = false;
  held.clear();
  breathDown = false;
  aim.heat = 0;
  aim.overheated = false;
  aim.mana = 100;
  aim.camX = FPS_WORLD_W / 2;
  aim.camY = FPS_WORLD_H / 2;
  aim.recoilPitch = 0;
  aim.recoilYaw = 0;
  damageArc.value = { side: 'center', timer: 0 };
  run.startCombat();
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
  caseRev.value++;
  uiTick.value++;
  statusToast.value = `已领取路线补给，进入第 ${run.stageIndex + 1} 战整备！`;
}

function restartWholeRun(newSeed = run.seed): void {
  run.restart(newSeed);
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
      vfx.spawnSmoke(lastMuzzle.x, lastMuzzle.y, 12, 'steam');
    }
    return;
  }
  if (w.resType === 'mana') {
    aim.mana = 100;
    return;
  }
  if (aim.reloading || !c.canReload()) return;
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

function firePrimary(): void {
  const c = currentCombat();
  if (!c || c.paused || c.outcome || pauseCaseOpen.value) return;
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
  if (w.paradigm === 'charge_pierce' || w.paradigm === 'beam') return;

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
  const screenAim = getAimScreenPos({ mouseX, mouseY }, aim);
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
      const startW = screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, cam);
      const endC = getWorldEnemyCenter(c, tid, noSway) ?? worldAim;
      vfx.spawnLightning(startW.x, startW.y, endC.x, endC.y, '#38bdf8', 3.4);
      emitFeedback(c, c.resolveChainLightning(tid, w.damage, 3), endC.x, endC.y);
      checkCombatEnd(c);
    }
    uiTick.value++;
    return;
  }

  applyRecoilImpulse(aim, w, juice);
  if (w.shell) vfx.spawnShell(w.shell, lastMuzzle.x + 22, lastMuzzle.y + 10);
  vfx.spawnSmoke(lastMuzzle.x, lastMuzzle.y, w.optic === 'ghost_ring' ? 5 : 2);
  if (w.optic === 'ghost_ring') window.setTimeout(() => { aim.vmPump = 1; }, 190);
  if (w.optic === 'scope') window.setTimeout(() => { aim.vmBolt = 1; }, 220);

  const pellets = samplePelletPoints(screenAim, w, aim, juice);
  const pelletInputs: Array<{ enemyUid: string; part: Part; lx?: number; ly?: number; wx?: number; wy?: number }> = [];
  let hitAxe: ArenaIncomingAxe | undefined;
  let hitProp: WorldPropLayout | undefined;
  let hitWx = worldAim.x;
  let hitWy = worldAim.y;

  for (const pt of pellets) {
    const wp = screenToWorld(pt.sx, pt.sy, vp, cam);
    const q = hitTestWorldAll(c, spriteBank, wp.x, wp.y, !!w.pierce, noSway);
    if (q.axe && !hitAxe) {
      hitAxe = q.axe;
      hitWx = wp.x;
      hitWy = wp.y;
      break;
    }
    if (q.prop && !hitProp) {
      hitProp = q.prop;
      hitWx = q.prop.x;
      hitWy = q.prop.y - q.prop.size * 0.5;
      break;
    }
    for (const h of q.hits) {
      pelletInputs.push({ enemyUid: h.layout.enemy.uid, part: h.part, lx: h.lx, ly: h.ly, wx: wp.x, wy: wp.y });
    }
  }

  if (hitAxe) {
    const intercepted = c.interceptAxe(hitAxe.id, hitWx, hitWy);
    if (intercepted) emitFeedback(c, [intercepted], hitWx, hitWy);
    c.fireWeapon(w, [], { consumeResource: true });
    caseRev.value++;
    uiTick.value++;
    return;
  }

  if (hitProp) {
    c.fireWeapon(w, [], { consumeResource: true });
    const propEvents = c.triggerProp(hitProp.prop.id, hitWx, hitWy);
    emitFeedback(c, propEvents, hitWx, hitWy);
    caseRev.value++;
    uiTick.value++;
    checkCombatEnd(c);
    return;
  }

  const events = c.fireWeapon(w, pelletInputs, {
    consumeResource: true,
    focused: Boolean(c.tactical && aim.adsProgress > 0.55 && aim.focusProgress >= 0.85),
  });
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
  const startW = screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, cam);
  vfx.spawnRailBeam(startW.x, startW.y, wp.x, wp.y, 0.45);
  vfx.spawnShockwave(wp.x, wp.y, 120, '#22d3ee', 0.34);
  applyRecoilImpulse(aim, w, juice);

  const q = hitTestWorldAll(c, spriteBank, wp.x, wp.y, true, !juice.sway);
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
    cv.width = Math.floor(rect.width * dpr);
    cv.height = Math.floor(rect.height * dpr);
    const ctx = cv.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  if (!worldSpriteCanvas) worldSpriteCanvas = document.createElement('canvas');
  if (!propScratchCanvas) propScratchCanvas = document.createElement('canvas');
  worldSpriteCanvas.width = Math.max(160, Math.floor(rect.width));
  worldSpriteCanvas.height = Math.max(120, Math.floor(rect.height));
}

function tickFrame(now: number): void {
  const rawDt = lastFrameTs > 0 ? Math.min(0.05, (now - lastFrameTs) / 1000) : 0.016;
  lastFrameTs = now;
  animTimeMs.value = now;
  if (impact && !pauseCaseOpen.value) impact.timer = Math.max(0, impact.timer - rawDt);
  if (kickTimer > 0 && !pauseCaseOpen.value) kickTimer = Math.max(0, kickTimer - rawDt);
  if (knifeSlashTimer > 0 && !pauseCaseOpen.value) knifeSlashTimer = Math.max(0, knifeSlashTimer - rawDt);
  if (knifeHeldSinceMs > 0 && !pauseCaseOpen.value) {
    knifeThrustProgress = Math.min(1, (now - knifeHeldSinceMs) / 220);
  } else {
    knifeThrustProgress = Math.max(0, knifeThrustProgress - rawDt * 6);
  }
  if (damageArc.value.timer > 0) {
    damageArc.value.timer = Math.max(0, damageArc.value.timer - rawDt);
  }

  const c = currentCombat();
  if (run.phase === 'combat' && c) {
    const w = c.activeWeapon;
    const noSway = !juice.sway;
    if (c.tactical) {
      c.tactical.direction = direction();
      c.tactical.aiming = rmbDown;
    }
    const shifting = Boolean(c.tactical?.dashRemaining);
    aim.strafing = !shifting && Boolean(c.tactical?.moving);
    const rmbActive = !pauseCaseOpen.value && !aim.reloading && !shifting && rmbDown;
    const aimStep = pauseCaseOpen.value || c.outcome ? { dt: 0, frozenByHitstop: true, firedRailCharge: 0, firedMeteorCharge: 0, reloadCompleted: false, overheatedNow: false } : stepFpsAim(
      aim,
      w,
      juice,
      { mouseX, mouseY, mouseDown: mouseDown && !pauseCaseOpen.value, rmbActive, shiftDown: breathDown && rmbDown },
      rawDt,
      getViewport(),
      {
        allowAds: true,
        aimActive: rmbDown,
        suspendFocus: shifting,
        allowPan: false,
        panScale: 0.2,
        canHoldBreath: w.optic === 'scope' || aim.adsProgress > 0.6,
        crouchProgress: c.tactical?.crouchProgress ?? 0,
        pauseReload: Boolean(c.tactical?.guardHeld || knifeSlashTimer > 0 || kickTimer > 0),
      },
    );

    if (aimStep.reloadCompleted) {
      c.completeReload();
      uiTick.value++;
    }
    if (aimStep.firedRailCharge >= 0.25) fireRailgun(c, aimStep.firedRailCharge);
    if (aimStep.firedMeteorCharge > 0.15) {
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

    if (!pauseCaseOpen.value && !aimStep.frozenByHitstop) {
      const dt = aimStep.dt;
      aim.beamActive = false;

      if (w.id === 'helios_laser' && mouseDown && !aim.overheated) {
        aim.beamActive = true;
        aim.heat += dt * (rmbActive ? 42 : w.heatPerShot ?? 25);
        if (aim.heat >= 100) {
          aim.heat = 100;
          aim.overheated = true;
          vfx.spawnSmoke(lastMuzzle.x, lastMuzzle.y, 10, 'steam');
        }
        aim.beamTickTimer -= dt;
        if (aim.beamTickTimer <= 0) {
          aim.beamTickTimer = 0.085;
          const sa = getAimScreenPos({ mouseX, mouseY }, aim);
          const wp = screenToWorld(sa.x, sa.y, getViewport(), getCam());
          const q = hitTestWorldAll(c, spriteBank, wp.x, wp.y, false, noSway);
          emitFeedback(
            c,
            c.fireWeapon(
              w,
              q.hits.map((h) => ({ enemyUid: h.layout.enemy.uid, part: h.part, lx: h.lx, ly: h.ly, wx: wp.x, wy: wp.y })),
              { consumeResource: false, damageMult: rmbActive ? 1.6 : 1, apOverride: rmbActive },
            ),
            wp.x,
            wp.y,
          );
          uiTick.value++;
          checkCombatEnd(c);
        }
      }

      if (w.id === 'frost_prism' && mouseDown && aim.mana > 3) {
        aim.beamActive = true;
        aim.mana = Math.max(0, aim.mana - dt * 14);
        aim.beamTickTimer -= dt;
        if (aim.beamTickTimer <= 0) {
          aim.beamTickTimer = 0.09;
          const sa = getAimScreenPos({ mouseX, mouseY }, aim);
          const wp = screenToWorld(sa.x, sa.y, getViewport(), getCam());
          const q = hitTestWorldAll(c, spriteBank, wp.x, wp.y, false, noSway);
          emitFeedback(
            c,
            c.fireWeapon(
              w,
              q.hits.map((h) => ({ enemyUid: h.layout.enemy.uid, part: h.part, lx: h.lx, ly: h.ly, wx: wp.x, wy: wp.y })),
              { consumeResource: false, chillAdd: 28 },
            ),
            wp.x,
            wp.y,
          );
          uiTick.value++;
          checkCombatEnd(c);
        }
      }

      if (w.id === 'astral_wand') {
        if (rmbActive && lockedEnemyUids.length < 6) {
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
        } else if (!rmbActive && lockedEnemyUids.length > 0 && !shifting) {
          fireLockedMissiles(c);
        }
      } else {
        lockedEnemyUids = [];
      }

      if (mouseDown && w.auto && aim.fireCooldown <= 0 && !aim.reloading) {
        firePrimary();
      }

      const impacts = stepProjectiles(vfx.projectiles, dt, (id) => getWorldEnemyCenter(c, id, noSway));
      for (const ev of impacts) {
        const p = ev.projectile;
        if (p.type === 'flashbang') {
          emitFeedback(c, [c.triggerFlashbang()], ev.x, ev.y);
        } else if (p.type === 'grenade') {
          vfx.spawnShockwave(ev.x, ev.y, p.aoeRadius || 165, '#fbbf24');
          emitFeedback(c, c.triggerAoeDamage(p.damage, { labelPrefix: '高爆', color: '#fbbf24' }), ev.x, ev.y);
        } else if (p.type === 'fireball') {
          vfx.spawnShockwave(ev.x, ev.y, p.aoeRadius || 120, '#f97316');
          emitFeedback(c, c.triggerAoeDamage(p.damage, { burn: true, labelPrefix: '烈焰', color: '#fb923c' }), ev.x, ev.y);
        } else if (p.type === 'icelance') {
          const q = hitTestWorldAll(c, spriteBank, ev.x, ev.y, false, noSway);
          emitFeedback(
            c,
            c.fireWeapon(
              w,
              q.hits.map((h) => ({ enemyUid: h.layout.enemy.uid, part: h.part, lx: h.lx, ly: h.ly, wx: ev.x, wy: ev.y })),
              { consumeResource: false, damageMult: 4.5, apOverride: true, shatter: true, chillAdd: 40 },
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

      if (props.drill && (drillMode.value === 1 || drillMode.value === 2) && c.enemies[0]) {
        c.enemies[0].attackIndex = drillMode.value === 2 ? 3 : (c.enemies[0].attackIndex ?? 0) % 2;
      }
      const simEvents = c.step(dt);
      if (simEvents.length > 0) {
        emitFeedback(c, simEvents, FPS_WORLD_W / 2, FPS_WORLD_H / 2);
        uiTick.value++;
        checkCombatEnd(c);
      }
      vfx.step(dt, rawDt);
    }

    const usePostFx = renderStyle.value !== 'realistic';

    const cv = fpsCanvasEl.value;
    if (cv) {
      const vp = getViewport();
      const cam = getCam();
      const screenAim = getAimScreenPos({ mouseX, mouseY }, aim);
      const worldAim = screenToWorld(screenAim.x, screenAim.y, vp, cam);
      lastMuzzle = renderFpsCombatCanvas({
        canvas: cv,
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
        now,
        usePostFx,
        renderStyle: renderStyle.value,
        ps1Tier: ps1Tier.value,
        screenAim,
        worldAim,
        lastMuzzle,
        lockedEnemyUids,
        damageArc: damageArc.value,
        impact,
        kickTimer,
        knifeSlashTimer,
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

const ecgTone = computed(() => {
  void uiTick.value;
  const hp = currentCombat()?.hp ?? run.hp;
  return hp <= 35 ? 'danger' : hp <= 60 ? 'caution' : 'fine';
});

const ecgPolyline = computed(() => {
  const speed = ecgTone.value === 'danger' ? 0.0022 : ecgTone.value === 'caution' ? 0.0015 : 0.001;
  const shift = ((animTimeMs.value * speed) % 1) * 64;
  const pts = [
    [0, 15], [12, 15], [16, 11], [20, 15], [26, 15], [29, 21],
    [33, 3], [37, 25], [41, 14], [47, 14], [52, 9], [56, 15], [64, 15],
  ];
  const all: string[] = [];
  for (let rep = -1; rep <= 1; rep++) {
    for (const [x, y] of pts) {
      const px = x + rep * 64 + shift;
      if (px >= -4 && px <= 124) all.push(`${px.toFixed(1)},${y}`);
    }
  }
  return all.join(' ');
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
  const rect = stageEl.value?.getBoundingClientRect();
  if (!rect) return;
  mouseX = e.clientX - rect.left;
  mouseY = e.clientY - rect.top;
}

function onMouseDown(e: MouseEvent): void {
  if (run.phase !== 'combat' || pauseCaseOpen.value) return;
  if (e.button === 0) {
    mouseDown = true;
    firePrimary();
  } else if (e.button === 2) {
    const c = currentCombat();
    rmbDown = true;
    if (c && c.activeWeapon.id === 'frost_prism' && !c.tactical?.dashRemaining) {
      const vp = getViewport();
      const cam = getCam();
      const startW = screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, cam);
      const wp = screenToWorld(mouseX, mouseY, vp, cam);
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
  }
}

function onMouseUp(e: MouseEvent): void {
  if (e.button === 0) mouseDown = false;
  if (e.button === 2) rmbDown = false;
}

function onKeyDown(e: KeyboardEvent): void {
  if (run.phase === 'prep' && e.code === 'KeyR') {
    rotatePick();
    return;
  }
  if (run.phase !== 'combat') return;
  const c = currentCombat();
  if (!c || c.outcome) return;
  if (e.repeat) return;
  if (e.code === 'Tab' || e.code === 'Escape') {
    e.preventDefault();
    toggleTacticalPause();
    return;
  }
  if (pauseCaseOpen.value) return;
  if (e.code === 'KeyA' || e.code === 'KeyD' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
    e.preventDefault();
    held.add(e.code);
  } else if (e.code === 'KeyS') {
    e.preventDefault();
    const ev = c.triggerBackstep();
    if (ev) {
      aim.shakePower = Math.max(aim.shakePower, 5);
      emitFeedback(c, [ev], FPS_WORLD_W / 2, FPS_WORLD_H / 2);
      uiTick.value++;
    }
  } else if (e.code === 'KeyV') {
    e.preventDefault();
    cancelReload(aim);
    if (c.grabbedByUid) {
      const esc = c.triggerGrabEscape();
      if (esc) emitFeedback(c, [esc], FPS_WORLD_W / 2, FPS_WORLD_H / 2);
      uiTick.value++;
      checkCombatEnd(c);
      return;
    }
    knifeHeldSinceMs = performance.now();
  } else if (e.code === 'KeyE') {
    if (c.toggleCrouch()) {
      uiTick.value++;
    }
  } else if (e.key >= '1' && e.key <= '8') {
    c.selectSlot(Number(e.key) - 1);
    cancelReload(aim);
    uiTick.value++;
  } else if (e.code === 'KeyR') {
    sfx.play('reload');
    startReload();
  } else if (e.code === 'Space') {
    e.preventDefault();
    // High-priority cancel: parry/guard immediately interrupts reload & firing recovery
    cancelReload(aim);
    aim.fireCooldown = 0;
    const ev = c.triggerGuard();
    if (ev) emitFeedback(c, [ev], FPS_WORLD_W / 2, FPS_WORLD_H / 2);
    uiTick.value++;
  } else if (e.code === 'KeyC') {
    breathDown = true;
  } else if (e.code === 'KeyF') {
    const ev = c.triggerExecute();
    if (ev) {
      if (ev.isProneFinish) {
        knifeSlashTimer = 0.22;
        aim.hitstopTimer = Math.max(aim.hitstopTimer, 0.048);
      } else {
        kickTimer = 0.28;
        aim.hitstopTimer = Math.max(aim.hitstopTimer, 0.065);
        aim.shakePower = Math.max(aim.shakePower, 18);
      }
      emitFeedback(c, [ev], FPS_WORLD_W / 2, FPS_WORLD_H / 2);
    }
    uiTick.value++;
    checkCombatEnd(c);
  }
}

function onKeyUp(e: KeyboardEvent): void {
  held.delete(e.code);
  if (e.code === 'KeyC') breathDown = false;
  if (e.code === 'Space') currentCombat()?.releaseGuard();
  if (e.code === 'KeyV' && knifeHeldSinceMs > 0) {
    const heldMs = performance.now() - knifeHeldSinceMs;
    knifeHeldSinceMs = 0;
    const c = currentCombat();
    if (c && run.phase === 'combat' && !pauseCaseOpen.value && !c.outcome) {
      const mode = heldMs >= 220 ? 'thrust' : 'light';
      knifeSlashTimer = mode === 'thrust' ? 0.26 : 0.2;
      aim.vmKick = Math.max(aim.vmKick, mode === 'thrust' ? 24 : 15);
      const evs = c.triggerQuickKnife(mode);
      if (evs.length > 0) emitFeedback(c, evs, FPS_WORLD_W / 2, FPS_WORLD_H / 2);
      uiTick.value++;
      checkCombatEnd(c);
    }
  }
}

function releaseCombatInputs(): void {
  mouseDown = false;
  rmbDown = false;
  held.clear();
  breathDown = false;
  knifeHeldSinceMs = 0;
  currentCombat()?.releaseGuard();
}

function toggleTacticalPause(): void {
  const c = currentCombat();
  if (!c || c.outcome) return;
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
      return {
        phase: run.phase,
        stageIndex: run.stageIndex,
        seed: run.seed,
        outcome: run.outcome,
        assetsReady:
          spriteBank.spritesReady &&
          !!spriteBank.handsImage &&
          !!spriteBank.handsScifiImage &&
          !!spriteBank.handsArcaneImage &&
          Object.values(corridorTextures).every((texture) => texture.complete && texture.naturalWidth > 0),
        hp: c?.hp ?? run.hp,
        knife: c?.knife ?? run.knife,
        activePreset: run.activePreset,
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
              impact, drill: props.drill,
              hp: c.hp,
              knife: c.knife,
              kickTimer,
              knifeSlashTimer,
              grabbed: Boolean(c.grabbedByUid),
              sfxEnabled: sfxEnabled.value,
              reloading: aim.reloading,
              backstepCooldown: c.tactical?.backstepCooldown ?? 0,
              slots: c.slots.map((s) => s.key),
              ammo: c.activeAmmo ? { ...c.activeAmmo } : null,
              activeWeaponId: c.activeWeapon.id,
              hasLaser: Boolean(c.activeWeapon.hasLaser),
              view: 'first_person',
              adsProgress: aim.adsProgress,
              focusProgress: aim.focusProgress,
              focusSuspended: aim.focusSuspended,
              tactical: c.tactical ? { dash: c.tactical.dashRemaining, direction: c.tactical.direction, position: c.tactical.position, moving: c.tactical.moving, crouching: c.tactical.crouching, crouchProgress: c.tactical.crouchProgress, guardHeld: c.tactical.guardHeld } : null,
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
                hp: e.hp,
                stance: e.stance,
                distance: e.distance,
                visualDistance: e.visualDistance,
                downMs: e.downMs,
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
              partPoint: (uid: string, part: Part) => {
                const l = computeWorldEnemies(c, noSway).find((item) => item.enemy.uid === uid);
                if (!l || !rect) return null;
                const local = spriteBank.getPartLocalCenter(l.sheet, l.pose, l.parts, part);
                const rx = (local.lx / 160 - 0.5) * l.width;
                const ry = (local.ly / 300 - 1) * l.height;
                const rad = l.enemy.swayAngle * 0.08;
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
  if (props.drill) startDrill(0);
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
          <span class="fr-seed-label">种子：</span>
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
          <CaseCanvas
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
          <div v-if="trayItems.length > 0" class="fr-tray">
            <span class="fr-tray-label">备品托盘：</span>
            <div v-for="t in trayItems" :key="t.inst.uid" class="fr-tray-item">
              <button
                type="button"
                class="fr-tray-btn"
                :class="{ 'is-picked': pick?.uid === t.inst.uid }"
                :title="t.desc"
                @click="onPickTray(t.inst)"
              >
                <img class="fr-tray-ico" :src="t.icon" alt="" />
                {{ t.name }}<em v-if="(t.inst.count ?? 1) > 1"> ×{{ t.inst.count }}</em>
              </button>
              <button
                type="button"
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
          <span class="fr-tip">点选物品 → 按 R 旋转 → 点击格位放置</span>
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
          @click="startRunCombat"
        >
          出发迎战（第 {{ runStageIndex + 1 }}/{{ run.totalStages }} 战）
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
      <header class="fr-top">
        <div class="fr-chip">
          <span class="fr-dot" />
          <strong v-if="drill">练习</strong>
          <strong v-else>第 {{ runStageIndex + 1 }}/{{ run.totalStages }} 战</strong>
          <span v-if="!drill" class="fr-dim">{{ runNextWave.label }} · {{ currentWeapon().name }}</span>
          <span v-if="runActiveCombat.mutator" class="fr-mutator-mini">{{ runActiveCombat.mutator.name }}</span>
          <span v-if="hasShieldActive" class="fr-shield-mini">护盾就绪</span>
        </div>
        <div v-if="runActiveCombat.incomingAxes.length > 0" class="fr-alert is-yellow">
          <b>飞斧来袭!</b>
          <span>左键射落 / [SPACE] 弹反 / [E] 蹲伏</span>
        </div>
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
          <button
            type="button"
            class="fr-btn"
            @mousedown.stop
            @click="toggleTacticalPause"
          >
            <kbd>TAB</kbd> 战术暂停
          </button>
        </div>
      </header>

      <canvas ref="fpsCanvasEl" class="fr-fps-canvas" />
      <div v-if="runActiveCombat.blindMs > 0" class="fr-flash-veil" />

      <footer class="fr-bottom" @mousedown.stop>
        <div class="fr-ecg" :class="`tone-${ecgTone}`">
          <svg viewBox="0 0 120 28" preserveAspectRatio="none">
            <polyline :points="ecgPolyline" />
          </svg>
          <div class="fr-vitals">
            <span>HP <b>{{ runActiveCombat.hp }}</b></span>
            <span :class="{ 'is-low': runActiveCombat.knife < 15, 'is-broken': runActiveCombat.knife <= 0 }">
              刀 <b>{{ runActiveCombat.knife <= 0 ? '损毁' : runActiveCombat.knife }}</b>
            </span>
          </div>
          <div class="fr-sta-track" :class="{ 'is-broken': runActiveCombat.knife <= 0 }">
            <div
              class="fr-sta-fill is-knife"
              :class="{ 'is-low': runActiveCombat.knife < 15 }"
              :style="{ width: `${Math.max(0, Math.min(100, (runActiveCombat.knife / runActiveCombat.maxKnife) * 100))}%` }"
            />
          </div>
        </div>

        <div class="fr-belt">
          <button
            v-for="(s, idx) in runActiveCombat.slots"
            :key="s.key"
            type="button"
            class="fr-slot"
            :class="{ 'is-active': idx === runActiveCombat.activeSlotIndex }"
            @click="run.activeCombat?.selectSlot(idx); uiTick++"
          >
            <img class="fr-slot-art" :src="slotArt(s.weaponId ?? s.key, s.label)" alt="" />
            <kbd>{{ idx + 1 }}</kbd>
            <span class="fr-slot-label">{{ s.label.slice(0, 4) }}</span>
            <em v-if="s.count !== undefined">{{ s.count }}</em>
          </button>
        </div>

        <div class="fr-ammo-panel">
          <div class="fr-ammo-num" :class="{ 'is-empty': activeAmmoReadout.empty }">
            <strong>{{ activeAmmoReadout.main }}</strong>
            <span>{{ activeAmmoReadout.sub }}</span>
          </div>
          <small>[A/D] 走位 · [S] 后撤 · 右键 聚焦 · [V] 短轻挥/长刺击 · [Space] 弹反 · [E] 蹲伏 · [F] 踹飞/处决</small>
        </div>
      </footer>

      <div v-if="pauseCaseOpen" class="fr-modal-backdrop" @mousedown.stop>
        <div class="fr-modal">
          <h3>战术暂停 · 当前星标连线</h3>
          <p class="fr-desc">暂停期间冻结战斗推进，不可排队攻击。</p>
          <div class="fr-pill-list">
            <span v-for="(lk, i) in runActiveCombat.activeModLinks" :key="i" class="fr-pill">{{ lk }}</span>
            <span v-if="runActiveCombat.activeModLinks.length === 0" class="fr-sub">当前无星标连线</span>
          </div>
          <button
            type="button"
            class="fr-primary-btn"
            @click="pauseCaseOpen = false; if (run.activeCombat) run.activeCombat.paused = false;"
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
              <li><span>脱靶耗弹</span><b>{{ latestRep.report.reactionSide.misses }}</b></li>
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
            <h2>战后三选一蓝图战利品</h2>
            <p class="fr-sub">种子 #{{ runSeed }} 抽取 · 选择 1 项加入备品托盘，或跳过休整回复</p>
          </div>
          <button type="button" class="fr-btn" data-testid="run-draft-skip" @click="skipDraft">
            跳过蓝图（+15 HP / +12 刀耐久）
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
        <h2>选择下一步封锁路线</h2>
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
              选择此路线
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
        <div class="fr-end-actions">
          <button type="button" class="fr-primary-btn" data-testid="run-restart" @click="restartWholeRun(runSummary.seed)">
            同种子换流派重开
          </button>
          <button type="button" class="fr-btn" @click="restartWholeRun(Math.floor(1 + Math.random() * 9999))">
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
.fr-top-actions { display: flex; align-items: center; gap: 6px; }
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
.fr-board-wrap {
  flex: 1; min-height: 270px; background: rgba(2, 6, 23, 0.72);
  border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 8px; padding: 8px; overflow: auto;
}
.fr-ammo-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; font-size: 12px; color: #cbd5e1; }
.fr-ammo-bar b { color: #fde047; }
.fr-tip { margin-left: auto; color: #64748b; font-size: 11px; }
.fr-tray {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
  margin-top: 8px; padding-top: 8px; border-top: 1px solid rgba(148, 163, 184, 0.16);
}
.fr-tray-label { font-size: 11px; color: #94a3b8; }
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
.fr-fps-canvas, .fr-flash-veil {
  position: absolute; inset: 0; width: 100%; height: 100%;
}
.fr-flash-veil { pointer-events: none; background: rgba(248, 250, 252, 0.72); }
.fr-tactical-status { color: #9ad4b2; font-size: 11px; white-space: nowrap; }
.fr-top {
  position: absolute; top: 10px; left: 12px; right: 12px; z-index: 6;
  display: flex; justify-content: space-between; align-items: center; gap: 10px; pointer-events: none;
}
.fr-top > * { pointer-events: auto; }
.fr-chip, .fr-btn, .fr-alert {
  background: rgba(5, 8, 14, 0.78); border: 1px solid rgba(255,255,255,0.14);
  border-radius: 6px; padding: 5px 10px; font-size: 12px; color: #e2e8f0;
  display: flex; align-items: center; gap: 6px; cursor: pointer;
}
.fr-dot { width: 7px; height: 7px; border-radius: 50%; background: #fbbf24; }
.fr-dim { color: #94a3b8; }
.fr-alert.is-yellow { border-color: #fef08a; color: #fef08a; }
.fr-bottom {
  position: absolute; bottom: 10px; left: 12px; right: 12px; z-index: 6;
  display: flex; justify-content: space-between; align-items: flex-end; gap: 10px;
}
.fr-ecg {
  width: 148px; background: rgba(4,7,12,0.84); border: 1px solid rgba(74,222,128,0.4); border-radius: 6px; padding: 6px 8px;
}
.fr-ecg.tone-caution { border-color: rgba(250,204,21,0.6); }
.fr-ecg.tone-danger { border-color: rgba(248,113,113,0.75); }
.fr-ecg svg { width: 100%; height: 24px; fill: none; stroke: #4ade80; stroke-width: 2; }
.fr-vitals { display: flex; justify-content: space-between; font-size: 11px; }
.fr-vitals .is-low b { color: #fb923c; }
.fr-vitals .is-broken b { color: #f87171; }
.fr-sta-track {
  margin-top: 4px; height: 4px; width: 100%; border-radius: 2px;
  background: rgba(15, 23, 42, 0.9); overflow: hidden;
  border: 1px solid rgba(148, 163, 184, 0.25);
}
.fr-sta-track.is-broken { border-color: #ef4444; box-shadow: 0 0 6px rgba(239, 68, 68, 0.65); }
.fr-sta-fill { height: 100%; background: #38bdf8; transition: width 0.06s linear; }
.fr-sta-fill.is-knife { background: #cbd5e1; }
.fr-sta-fill.is-low { background: #fb923c; }
.fr-belt { display: flex; gap: 6px; }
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
.fr-ammo-panel {
  background: rgba(4,7,12,0.84); border: 1px solid rgba(255,255,255,0.12); border-radius: 6px; padding: 6px 10px; text-align: right;
}
.fr-ammo-num strong { font-size: 22px; color: #f8fafc; font-family: Consolas, monospace; }
.fr-ammo-num.is-empty strong { color: #f87171; }
.fr-ammo-num span { font-size: 11px; color: #94a3b8; margin-left: 4px; }
.fr-ammo-panel small { display: block; font-size: 10px; color: #a8b6c0; line-height: 1.3; max-width: 290px; }
.fr-threats { position: absolute; top: 38px; left: 50%; transform: translateX(-50%); display: flex; flex-wrap: wrap; justify-content: center; gap: 5px; width: min(94%, 600px); pointer-events: none; }
.fr-threats .fr-alert { color: #ffc48c; background: rgba(26, 13, 9, .85); }
.fr-threats .fr-alert.is-yellow { color: #fff2ac; border-color: #fef08a; }
.fr-modal-backdrop { position: absolute; inset: 0; background: rgba(2,6,23,0.72); z-index: 20; display: grid; place-items: center; }
.fr-modal { width: 360px; background: #0f172a; border: 1px solid rgba(251,191,36,0.5); border-radius: 10px; padding: 16px; display: flex; flex-direction: column; gap: 10px; }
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
