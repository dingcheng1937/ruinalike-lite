<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import art from '@combat-art';
import type { CaseInstance } from '../../packages/shared/case/engine/case-board';
import CaseCanvas from '../../packages/shared/case/components/CaseCanvas.vue';
import { Corridor3D } from '../../packages/modules/depth-combat/components/hud/corridor3d';
import {
  CORRIDOR_STYLE_LABELS,
  computeSpriteFogFactor,
  loadSavedCorridorStyle,
  resolveCorridorAtmosphere,
  resolvePostFxConfig,
  saveCorridorStyle,
  type CorridorStylePresetId,
  type Ps1ResolutionTier,
} from '../../packages/modules/depth-combat/components/hud/corridor-postfx';
import fallbackBackdropUrl from '../../packages/modules/depth-combat/components/hud/combat-art/corridor_realistic.jpg?url';
import { FOAM_BG } from '../../packages/modules/depth-combat/components/hud/combat-art/items';
import {
  SPECTRUM_ENEMY_ART,
  SPECTRUM_HANDS_ART,
  SPECTRUM_HAND_QUAD,
  SPECTRUM_PROP_ART,
  SPECTRUM_ROUTE_ART,
  resolveSpectrumItemArt,
} from '../../packages/modules/depth-combat/components/hud/combat-art/spectrum';
import {
  projectEnemy,
  resolveEnemyVisual,
  type HudEnemy,
} from '../../packages/modules/depth-combat/components/hud/hudProjection';
import {
  SpriteAssetBank,
  type SpriteSheetKey,
} from '../../packages/modules/depth-combat/components/hud/fps-sprite-collider';
import {
  FPS_JUICE_PRESETS,
  type FpsJuiceConfig,
  type FpsWeaponSpec,
} from '../../packages/modules/depth-combat/engine/fps-weapons';
import {
  applyRecoilImpulse,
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
} from '../../packages/modules/depth-combat/engine/fps-ballistics';
import { FpsVfxPool } from '../../packages/modules/depth-combat/components/hud/fps-vfx';
import {
  drawDamageEdgeArc,
  drawDynamicReticle,
  drawEnemyTacticalHud,
  drawGrenadeArcPreview,
  drawHandsViewmodel,
  drawLaserSightBeam,
  drawLockOnReticles,
  drawSniperScopeOverlay,
  drawSpectrumHandsViewmodel,
  drawSpectrumViewmodel,
} from '../../packages/modules/depth-combat/components/hud/fps-viewmodel';
import { labels, type Part } from '../../packages/modules/depth-combat/engine/track';
import {
  FPS_RUN_PRESETS,
  createFpsRunCatalog,
  diagnoseCaseAttachments,
  type FpsRunPresetId,
} from '../../packages/modules/depth-combat/engine/fps-run-catalog';
import {
  BENCHMARK_SEEDS,
  FpsRunController,
  type RunRouteChoice,
} from '../../packages/modules/depth-combat/engine/fps-run';
import {
  CORRIDOR_MUTATORS,
  type ArenaEnemy,
  type ArenaEnvProp,
  type ArenaEvent,
  type ArenaIncomingAxe,
  type FpsArenaEngine,
} from '../../packages/modules/depth-combat/engine/fps-arena-engine';

const WORLD_W = 1280;
const WORLD_H = 720;
const RECORD_KEY = 'ruinalike_fps_run_record_v1';

interface SavedRunRecord {
  bestGrade: 'S' | 'A' | 'B' | 'C';
  wins: number;
  runs: number;
}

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

const run = new FpsRunController(42, runCatalog);
const aim = createFpsAimState(WORLD_W, WORLD_H);
const vfx = new FpsVfxPool();
const spriteBank = new SpriteAssetBank();
const juice = reactive<FpsJuiceConfig>({ ...FPS_JUICE_PRESETS.tactical });

const stageEl = ref<HTMLElement | null>(null);
const corridorHostEl = ref<HTMLElement | null>(null);
const fpsCanvasEl = ref<HTMLCanvasElement | null>(null);
const useFallback = ref(false);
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
const damageArc = ref<{ side: 'left' | 'center' | 'right'; timer: number }>({
  side: 'center',
  timer: 0,
});

const savedStyle = loadSavedCorridorStyle();
const renderStyle = ref<CorridorStylePresetId>(savedStyle.preset);
const ps1Tier = ref<Ps1ResolutionTier>(savedStyle.ps1Tier);
const STYLE_OPTIONS: readonly CorridorStylePresetId[] = ['ps1_retro', 'comic_ink', 'realistic'];

function setRenderStyle(preset: CorridorStylePresetId): void {
  renderStyle.value = preset;
  saveCorridorStyle(preset, ps1Tier.value);
}

function setPs1Tier(tier: Ps1ResolutionTier): void {
  ps1Tier.value = tier;
  saveCorridorStyle(renderStyle.value, tier);
}

let corridor3d: Corridor3D | null = null;
let worldSpriteCanvas: HTMLCanvasElement | null = null;
let propScratchCanvas: HTMLCanvasElement | null = null;
let resizeObserver: ResizeObserver | null = null;
let rafId = 0;
let lastFrameTs = 0;
let mouseDown = false;
let rmbDown = false;
let shiftDown = false;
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
    worldW: WORLD_W,
    worldH: WORLD_H,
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
    zoom: computeZoom(currentWeapon(), aim.adsProgress),
    shakeX: aim.shakeX,
    shakeY: aim.shakeY,
  };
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
  corridor3d?.dispose();
  corridor3d = null;
  run.restart(newSeed);
  resultRecordedForRun = false;
  pick.value = null;
  vfx.clear();
  caseRev.value++;
  uiTick.value++;
  statusToast.value = `已切换至种子 #${newSeed}：走廊词条、敌距、蓝图与路线已确定性刷新！`;
}

function randomSeedRun(): void {
  const next = Math.floor(1 + Math.random() * 9999);
  switchSeed(next);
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

function startRunCombat(): void {
  pick.value = null;
  pauseCaseOpen.value = false;
  vfx.clear();
  lockedEnemyUids = [];
  aim.reloading = false;
  aim.heat = 0;
  aim.overheated = false;
  aim.mana = 100;
  aim.camX = WORLD_W / 2;
  aim.camY = WORLD_H / 2;
  aim.recoilPitch = 0;
  aim.recoilYaw = 0;
  damageArc.value = { side: 'center', timer: 0 };
  run.startCombat();
  uiTick.value++;
  caseRev.value++;
  window.setTimeout(() => {
    initCorridor();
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
  }
  mouseDown = false;
  rmbDown = false;
  corridor3d?.dispose();
  corridor3d = null;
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
  corridor3d?.dispose();
  corridor3d = null;
  run.restart(newSeed);
  resultRecordedForRun = false;
  vfx.clear();
  pauseCaseOpen.value = false;
  caseRev.value++;
  uiTick.value++;
  statusToast.value = `已重置为种子 #${newSeed} 第 1 战初始整备状态。`;
}

// ---------- Combat World Layout & Hit Testing ----------
function enemyToHudShape(e: ArenaEnemy, c: FpsArenaEngine): HudEnemy {
  const parts: Part[] = e.revealed ? e.spec.parts : ['shell'];
  return {
    uid: e.uid,
    name: e.revealed ? e.spec.name : '未知',
    hp: e.hp,
    maxHp: e.spec.maxHp,
    distance: e.visualDistance,
    down: e.downMs,
    ranged: e.spec.ranged,
    pursuing: false,
    defended: !!e.defended,
    charge: e.chargeMs,
    perfectMs: e.spec.ranged ? 350 : 185,
    yellow: c.isEnemyInYellowWindow(e),
    windup: e.spec.windupMs,
    executable: c.getExecutionTarget()?.uid === e.uid,
    parts: parts.map((part) => ({ part, x: 0.5, y: 0.45 })),
  };
}

interface WorldEnemyLayout {
  enemy: ArenaEnemy;
  hud: HudEnemy;
  sheet: SpriteSheetKey;
  pose: number;
  parts: Part[];
  x: number;
  y: number;
  width: number;
  height: number;
}

function computeWorldEnemies(c: FpsArenaEngine): WorldEnemyLayout[] {
  const living = [...c.livingEnemies].sort((a, b) => b.visualDistance - a.visualDistance);
  return living.map((e, idx) => {
    const hud = enemyToHudShape(e, c);
    const proj = projectEnemy(hud, idx, living.length, WORLD_W / WORLD_H, !juice.sway);
    const vis = resolveEnemyVisual(hud, e.recentHitMs > 0);
    return {
      enemy: e,
      hud,
      sheet: vis.sheet,
      pose: vis.pose,
      parts: e.revealed ? e.spec.parts : ['shell'],
      x: proj.x * WORLD_W,
      y: proj.footY * WORLD_H,
      width: proj.width * WORLD_W,
      height: proj.height * WORLD_H,
    };
  });
}

function getWorldEnemyCenter(c: FpsArenaEngine, uid: string): { x: number; y: number } | null {
  const l = computeWorldEnemies(c).find((item) => item.enemy.uid === uid);
  return l ? { x: l.x, y: l.y - l.height * 0.52 } : null;
}

interface WorldPropLayout {
  prop: ArenaEnvProp;
  x: number;
  y: number;
  size: number;
}

function computeWorldProps(c: FpsArenaEngine): WorldPropLayout[] {
  return c.props
    .filter((p) => !p.triggered)
    .map((p) => {
      const z = Math.max(2.2, p.distance);
      const scale = Math.max(0.45, Math.min(1.15, 4.6 / z));
      const size = Math.round(92 * scale);
      const x = WORLD_W * 0.5 + p.lane * (230 * (6.2 / z));
      const y = WORLD_H * (0.61 + (1 - Math.min(1, z / 10)) * 0.22);
      return { prop: p, x, y, size };
    });
}

function getAxeWorldState(c: FpsArenaEngine, axe: ArenaIncomingAxe): { x: number; y: number; r: number } {
  const thrower = computeWorldEnemies(c).find((l) => l.enemy.uid === axe.enemyUid);
  const startX = thrower ? thrower.x : WORLD_W * 0.5;
  const startY = thrower ? thrower.y - thrower.height * 0.72 : WORLD_H * 0.35;
  const t = Math.min(1, axe.progress);
  return {
    x: startX + (WORLD_W * 0.5 + axe.xOffset - startX) * t,
    y: startY + (WORLD_H * 0.52 - startY) * t + Math.sin(t * Math.PI) * -70,
    r: 14 + t * 28,
  };
}

function hitTestWorldAll(
  c: FpsArenaEngine,
  wx: number,
  wy: number,
  penetrate = false,
): {
  axe?: ArenaIncomingAxe;
  prop?: WorldPropLayout;
  hits: Array<{ layout: WorldEnemyLayout; part: Part; lx: number; ly: number }>;
} {
  for (const axe of c.incomingAxes) {
    const st = getAxeWorldState(c, axe);
    if (Math.hypot(wx - st.x, wy - st.y) <= st.r + 8) return { axe, hits: [] };
  }
  for (const pl of computeWorldProps(c)) {
    if (Math.abs(wx - pl.x) <= pl.size * 0.44 && wy >= pl.y - pl.size && wy <= pl.y + 6) {
      return { prop: pl, hits: [] };
    }
  }
  const layouts = [...computeWorldEnemies(c)].sort((a, b) => a.enemy.visualDistance - b.enemy.visualDistance);
  const hits: Array<{ layout: WorldEnemyLayout; part: Part; lx: number; ly: number }> = [];
  for (const l of layouts) {
    const res = spriteBank.hitTestSprite(wx, wy, l.sheet, l.pose, l.parts, {
      x: l.x,
      y: l.y,
      width: l.width,
      height: l.height,
      swayAngle: l.enemy.swayAngle,
    });
    if (res) {
      hits.push({ layout: l, part: res.part, lx: res.lx, ly: res.ly });
      if (!penetrate) break;
    }
  }
  return { hits };
}

function spawnEventFeedback(c: FpsArenaEngine, events: ArenaEvent[], fallbackWx: number, fallbackWy: number): void {
  for (const ev of events) {
    if (ev.resourceRefund) {
      if (ev.resourceRefund.kind === 'mana') aim.mana = Math.min(100, aim.mana + ev.resourceRefund.amount);
      if (ev.resourceRefund.kind === 'heat') aim.heat = Math.max(0, aim.heat - ev.resourceRefund.amount);
    }
    if (ev.secondaryRefund) {
      if (ev.secondaryRefund.mana) aim.mana = Math.min(100, aim.mana + ev.secondaryRefund.mana);
      if (ev.secondaryRefund.heat) aim.heat = Math.max(0, aim.heat - ev.secondaryRefund.heat);
    }
    const center = ev.enemyUid ? getWorldEnemyCenter(c, ev.enemyUid) : null;
    const wx = ev.wx ?? center?.x ?? fallbackWx;
    const wy = ev.wy ?? center?.y ?? fallbackWy;

    if (ev.kind === 'miss') {
      aim.hitmarkerTimer = 0.12;
      aim.hitmarkerType = 'miss';
      vfx.spawnSparks(wx, wy, 5, '#94a3b8', 'world');
      vfx.spawnText(wx, wy - 14, ev.label, ev.color, false, 0.55);
    } else if (ev.kind === 'hurt') {
      aim.shakePower = Math.max(aim.shakePower, 18 * juice.shakeScale);
      damageArc.value = { side: ev.laneSide ?? 'center', timer: 0.45 };
      vfx.spawnText(WORLD_W * 0.5, WORLD_H * 0.28, ev.label, ev.color, true);
    } else if (ev.kind === 'parry' || ev.kind === 'axe_intercept') {
      aim.hitstopTimer = 0.045;
      vfx.spawnShockwave(wx, wy, 90, ev.kind === 'axe_intercept' ? '#fbbf24' : '#7dd3fc', 0.3);
      vfx.spawnSparks(wx, wy, 18, ev.color, 'world');
      vfx.spawnText(wx, wy - 20, ev.label, ev.color, true);
    } else if (ev.kind === 'prop') {
      aim.hitstopTimer = 0.045;
      aim.shakePower = Math.max(aim.shakePower, 16 * juice.shakeScale);
      vfx.spawnShockwave(wx, wy, 200, ev.color, 0.42);
      vfx.spawnSparks(wx, wy, 26, ev.color, 'world');
      vfx.spawnText(wx, wy - 28, ev.label, ev.color, true, 1.0);
    } else if (ev.kind === 'enrage') {
      vfx.spawnShockwave(wx, wy, 150, '#ef4444', 0.4);
      vfx.spawnText(wx, wy - 36, ev.label, '#ef4444', true, 1.15);
    } else if (ev.kind === 'flash') {
      vfx.spawnShockwave(WORLD_W / 2, WORLD_H / 2, 520, '#f8fafc', 0.45);
      vfx.spawnText(WORLD_W / 2, WORLD_H * 0.34, ev.label, ev.color, true, 1.1);
    } else if (ev.kind === 'regen' || ev.kind === 'shield_absorb') {
      vfx.spawnText(wx, wy - 24, ev.label, ev.color, false, 0.7);
    } else if (
      ev.kind === 'execute' ||
      ev.kind === 'shatter' ||
      ev.kind === 'overload' ||
      ev.kind === 'ricochet' ||
      ev.kind === 'hit' ||
      ev.kind === 'aoe' ||
      ev.kind === 'chain' ||
      ev.kind === 'burn'
    ) {
      aim.hitmarkerTimer = 0.16;
      aim.hitmarkerType = ev.isArmor ? 'armor' : ev.isCrit ? 'crit' : 'hit';
      if (ev.isCrit) {
        aim.hitstopTimer = ev.kind === 'shatter' || ev.kind === 'overload' ? 0.045 : 0.03;
      }
      if (ev.kind === 'shatter') {
        vfx.spawnIceShards(wx, wy);
      } else if (ev.kind === 'overload') {
        vfx.spawnShockwave(wx, wy, 128, '#c084fc', 0.34);
        vfx.spawnSparks(wx, wy, 20, '#e879f9', 'world');
      } else if (ev.kind === 'ricochet' || ev.isArmor) {
        vfx.spawnRicochetSparks(wx, wy);
      } else if (ev.kind === 'execute' || ev.part === 'head') {
        vfx.spawnBloodMist(wx, wy, true);
      } else {
        vfx.spawnSparks(wx, wy, ev.isCrit ? 12 : 6, ev.color, 'world');
      }
      vfx.spawnText(wx + (Math.random() - 0.5) * 14, wy - 16, ev.label, ev.color, !!ev.big);
    }
  }
}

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
    if (ev) spawnEventFeedback(c, [ev], WORLD_W / 2, WORLD_H / 2);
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
      aim.fireCooldown = 0.18;
      startReload();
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
    const q = hitTestWorldAll(c, worldAim.x, worldAim.y, false);
    const tid = q.hits[0]?.layout.enemy.uid ?? c.livingEnemies[0]?.uid;
    if (tid) {
      lockedEnemyUids = [tid];
      fireLockedMissiles(c);
    }
    return;
  }

  if (w.id === 'storm_staff') {
    applyRecoilImpulse(aim, w, juice);
    const q = hitTestWorldAll(c, worldAim.x, worldAim.y, false);
    const tid = q.hits[0]?.layout.enemy.uid ?? c.livingEnemies[0]?.uid;
    if (tid) {
      const startW = screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, cam);
      const endC = getWorldEnemyCenter(c, tid) ?? worldAim;
      vfx.spawnLightning(startW.x, startW.y, endC.x, endC.y, '#38bdf8', 3.4);
      spawnEventFeedback(c, c.resolveChainLightning(tid, w.damage, 3), endC.x, endC.y);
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
    const q = hitTestWorldAll(c, wp.x, wp.y, !!w.pierce);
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
    if (intercepted) spawnEventFeedback(c, [intercepted], hitWx, hitWy);
    c.fireWeapon(w, [], { consumeResource: true });
    caseRev.value++;
    uiTick.value++;
    return;
  }

  if (hitProp) {
    c.fireWeapon(w, [], { consumeResource: true });
    const propEvents = c.triggerProp(hitProp.prop.id, hitWx, hitWy);
    spawnEventFeedback(c, propEvents, hitWx, hitWy);
    caseRev.value++;
    uiTick.value++;
    checkCombatEnd(c);
    return;
  }

  const events = c.fireWeapon(w, pelletInputs, { consumeResource: true });
  spawnEventFeedback(c, events, worldAim.x, worldAim.y);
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

  const q = hitTestWorldAll(c, wp.x, wp.y, true);
  if (q.prop) {
    spawnEventFeedback(c, c.triggerProp(q.prop.prop.id, q.prop.x, q.prop.y - q.prop.size * 0.5), wp.x, wp.y);
  }
  const events = c.fireWeapon(
    w,
    q.hits.map((h) => ({ enemyUid: h.layout.enemy.uid, part: h.part, lx: h.lx, ly: h.ly, wx: wp.x, wy: wp.y })),
    { consumeResource: true, damageMult: 0.75 + charge * 0.85, apOverride: true },
  );
  spawnEventFeedback(c, events, wp.x, wp.y);
  uiTick.value++;
  checkCombatEnd(c);
}

function checkCombatEnd(c: FpsArenaEngine): void {
  if (c.outcome && !pendingCompleteTimer) {
    pendingCompleteTimer = window.setTimeout(() => {
      pendingCompleteTimer = 0;
      finishCombatNow();
    }, 650);
  }
}

function updateSizes(): void {
  if (!stageEl.value) return;
  const rect = stageEl.value.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  stageSize.value = { width: rect.width, height: rect.height };
  baseScale.value = Math.max(rect.width / WORLD_W, rect.height / WORLD_H);
  corridor3d?.resize(rect.width, rect.height);
  const cv = fpsCanvasEl.value;
  if (cv) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.floor(rect.width * dpr);
    cv.height = Math.floor(rect.height * dpr);
    const ctx = cv.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  if (!worldSpriteCanvas) {
    worldSpriteCanvas = document.createElement('canvas');
  }
  worldSpriteCanvas.width = Math.max(160, Math.floor(rect.width));
  worldSpriteCanvas.height = Math.max(120, Math.floor(rect.height));
}

function drawFoggedPropImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  size: number,
  fogAlpha: number,
  fogColor: string,
): void {
  ctx.drawImage(img, dx, dy, size, size);
  if (fogAlpha <= 0.02) return;
  if (!propScratchCanvas) {
    propScratchCanvas = document.createElement('canvas');
  }
  const dim = Math.max(16, Math.round(size));
  if (propScratchCanvas.width !== dim || propScratchCanvas.height !== dim) {
    propScratchCanvas.width = dim;
    propScratchCanvas.height = dim;
  }
  const pctx = propScratchCanvas.getContext('2d');
  if (!pctx) return;
  pctx.globalCompositeOperation = 'source-over';
  pctx.clearRect(0, 0, dim, dim);
  pctx.drawImage(img, 0, 0, dim, dim);
  pctx.globalCompositeOperation = 'source-in';
  pctx.fillStyle = fogColor;
  pctx.fillRect(0, 0, dim, dim);
  pctx.globalCompositeOperation = 'source-over';
  ctx.save();
  ctx.globalAlpha = Math.min(0.88, fogAlpha);
  ctx.drawImage(propScratchCanvas, dx, dy, size, size);
  ctx.restore();
}

function initCorridor(): void {
  if (!corridorHostEl.value || corridor3d) return;
  try {
    corridor3d = new Corridor3D(corridorHostEl.value);
    useFallback.value = false;
    updateSizes();
  } catch {
    corridor3d = null;
    useFallback.value = true;
  }
}

function tick(now: number): void {
  const rawDt = lastFrameTs > 0 ? Math.min(0.05, (now - lastFrameTs) / 1000) : 0.016;
  lastFrameTs = now;
  animTimeMs.value = now;
  if (damageArc.value.timer > 0) {
    damageArc.value.timer = Math.max(0, damageArc.value.timer - rawDt);
  }

  const c = currentCombat();
  if (run.phase === 'combat' && c) {
    const w = c.activeWeapon;
    const rmbActive = !pauseCaseOpen.value && !aim.reloading && rmbDown;
    const aimStep = stepFpsAim(
      aim,
      w,
      juice,
      { mouseX, mouseY, mouseDown: mouseDown && !pauseCaseOpen.value, rmbActive, shiftDown },
      rawDt,
      getViewport(),
      { allowPan: true, panScale: 0.2, canHoldBreath: w.optic === 'scope' || aim.adsProgress > 0.6 },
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
          const q = hitTestWorldAll(c, wp.x, wp.y, false);
          spawnEventFeedback(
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
          const q = hitTestWorldAll(c, wp.x, wp.y, false);
          spawnEventFeedback(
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
            const q = hitTestWorldAll(c, wp.x, wp.y, false);
            if (q.hits[0]) {
              lockedEnemyUids.push(q.hits[0].layout.enemy.uid);
              lockScanCooldown = 0.16;
            }
          }
        } else if (!rmbActive && lockedEnemyUids.length > 0) {
          fireLockedMissiles(c);
        }
      } else {
        lockedEnemyUids = [];
      }

      if (mouseDown && w.auto && aim.fireCooldown <= 0 && !aim.reloading) {
        firePrimary();
      }

      const impacts = stepProjectiles(vfx.projectiles, dt, (id) => getWorldEnemyCenter(c, id));
      for (const ev of impacts) {
        const p = ev.projectile;
        if (p.type === 'flashbang') {
          spawnEventFeedback(c, [c.triggerFlashbang()], ev.x, ev.y);
        } else if (p.type === 'grenade') {
          vfx.spawnShockwave(ev.x, ev.y, p.aoeRadius || 165, '#fbbf24');
          spawnEventFeedback(c, c.triggerAoeDamage(p.damage, { labelPrefix: '高爆', color: '#fbbf24' }), ev.x, ev.y);
        } else if (p.type === 'fireball') {
          vfx.spawnShockwave(ev.x, ev.y, p.aoeRadius || 120, '#f97316');
          spawnEventFeedback(c, c.triggerAoeDamage(p.damage, { burn: true, labelPrefix: '烈焰', color: '#fb923c' }), ev.x, ev.y);
        } else if (p.type === 'icelance') {
          const q = hitTestWorldAll(c, ev.x, ev.y, false);
          spawnEventFeedback(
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
          spawnEventFeedback(
            c,
            c.resolveAstralSalvo([p.targetId], p.damage),
            ev.x,
            ev.y,
          );
        }
        checkCombatEnd(c);
        uiTick.value++;
      }

      const simEvents = c.step(dt);
      if (simEvents.length > 0) {
        spawnEventFeedback(c, simEvents, WORLD_W / 2, WORLD_H / 2);
        uiTick.value++;
        checkCombatEnd(c);
      }
      vfx.step(dt, rawDt);
    }

    const closestDist = c.livingEnemies[0]?.visualDistance ?? 9;
    const zoom = computeZoom(w, aim.adsProgress);
    const activeAtm = c.mutator?.atmosphere ?? 'standard';
    const usePostFx = Boolean(corridor3d && !useFallback.value && renderStyle.value !== 'realistic');

    // Step 1: Render 2D world sprites + weapon viewmodel BEFORE WebGL post-fx so both fuse in the exact same frame
    renderCombatFrame(c, now, usePostFx);

    // Step 2: Render 3D corridor + unified post-fx shader (compositing worldSpriteCanvas in one pass)
    if (corridor3d && !pauseCaseOpen.value) {
      corridor3d.render({
        timeMs: now,
        closestDistance: closestDist,
        withdrawing: false,
        retreatRatio: 0,
        lightX: stageSize.value.width > 0 ? mouseX / stageSize.value.width : 0.5,
        lightY: stageSize.value.height > 0 ? mouseY / stageSize.value.height : 0.45,
        muzzleFlash: juice.flash ? Math.min(1, aim.flashTimer * 18) : 0,
        recoilKick: Math.min(1, aim.vmKick / 40),
        hitShake: Math.min(1, aim.shakePower / 18),
        parryFlash: 0,
        dangerIntensity: c.hp <= 35 || c.incomingAxes.length > 0 ? 0.85 : 0,
        reducedMotion: false,
        adsZoom: zoom,
        aimPanX: (aim.camX - WORLD_W / 2) / (WORLD_W * 0.45),
        aimPanY: (aim.camY - WORLD_H / 2) / (WORLD_H * 0.45),
        recoilPitch: -aim.recoilPitch * 0.0022,
        recoilYaw: aim.recoilYaw * 0.0022,
        atmospherePreset: activeAtm,
        stylePreset: usePostFx ? renderStyle.value : 'realistic',
        ps1Tier: ps1Tier.value,
        spriteCanvas: usePostFx ? worldSpriteCanvas : null,
      });
    }
  }

  rafId = requestAnimationFrame(tick);
}

function renderCombatFrame(c: FpsArenaEngine, now: number, usePostFx: boolean): void {
  const cv = fpsCanvasEl.value;
  if (!cv) return;
  const overlayCtx = cv.getContext('2d');
  if (!overlayCtx) return;

  const width = stageSize.value.width;
  const height = stageSize.value.height;
  overlayCtx.clearRect(0, 0, width, height);

  let spriteCtx: CanvasRenderingContext2D = overlayCtx;
  if (usePostFx && worldSpriteCanvas) {
    if (
      worldSpriteCanvas.width !== Math.max(160, Math.floor(width)) ||
      worldSpriteCanvas.height !== Math.max(120, Math.floor(height))
    ) {
      worldSpriteCanvas.width = Math.max(160, Math.floor(width));
      worldSpriteCanvas.height = Math.max(120, Math.floor(height));
    }
    const wctx = worldSpriteCanvas.getContext('2d');
    if (wctx) {
      wctx.clearRect(0, 0, worldSpriteCanvas.width, worldSpriteCanvas.height);
      wctx.imageSmoothingEnabled = renderStyle.value !== 'ps1_retro';
      spriteCtx = wctx;
    }
  }

  const w = c.activeWeapon;
  const vp = getViewport();
  const cam = getCam();
  const scale = baseScale.value * cam.zoom;
  const screenAim = getAimScreenPos({ mouseX, mouseY }, aim);
  const worldAim = screenToWorld(screenAim.x, screenAim.y, vp, cam);

  const hoverCheck = hitTestWorldAll(c, worldAim.x, worldAim.y, false);
  const hoveredHit = hoverCheck.hits[0];

  const atmSpec = resolveCorridorAtmosphere(
    c.mutator?.atmosphere ?? 'standard',
    usePostFx ? renderStyle.value : 'realistic',
    ps1Tier.value,
  );
  const fxCfg = resolvePostFxConfig(usePostFx ? renderStyle.value : 'realistic', ps1Tier.value);
  const props = computeWorldProps(c);
  const layouts = computeWorldEnemies(c);
  const propImgs = spriteBank.propImages;
  const axeImg = propImgs.flyingAxe;

  // ============== PASS A: WORLD SPRITES + VIEWMODEL (enters Post-FX Shader) ==============
  spriteCtx.save();
  spriteCtx.translate(width / 2 + cam.shakeX, height / 2 + cam.shakeY);
  spriteCtx.scale(scale, scale);
  spriteCtx.translate(-cam.camX, -cam.camY);

  // 1. Corridor interactive props (fog-matched)
  for (const pl of props) {
    const img = pl.prop.kind === 'barrel' ? propImgs.barrel : propImgs.electricBox;
    const propFog = computeSpriteFogFactor(pl.prop.distance, atmSpec.fogDensity, fxCfg.spriteFogMax);
    spriteCtx.save();
    spriteCtx.fillStyle = `rgba(0,0,0,${(0.45 * (1 - propFog * 0.65)).toFixed(3)})`;
    spriteCtx.beginPath();
    spriteCtx.ellipse(pl.x, pl.y + 3, pl.size * 0.38, 8, 0, 0, Math.PI * 2);
    spriteCtx.fill();
    if (img) {
      drawFoggedPropImage(
        spriteCtx,
        img,
        pl.x - pl.size / 2,
        pl.y - pl.size,
        pl.size,
        propFog,
        atmSpec.fogColorCss,
      );
    } else {
      spriteCtx.fillStyle = pl.prop.kind === 'barrel' ? '#b91c1c' : '#475569';
      spriteCtx.fillRect(pl.x - pl.size * 0.3, pl.y - pl.size * 0.9, pl.size * 0.6, pl.size * 0.9);
    }
    spriteCtx.restore();
  }

  // 2. Enemies (fog-matched to 3D corridor FogExp2)
  for (const l of layouts) {
    const e = l.enemy;
    const enemyFog = computeSpriteFogFactor(e.visualDistance, atmSpec.fogDensity, fxCfg.spriteFogMax);
    spriteBank.drawSpriteTarget(
      spriteCtx,
      l.sheet,
      l.pose,
      {
        x: l.x,
        y: l.y,
        width: l.width,
        height: l.height,
        swayAngle: e.swayAngle,
        hitFlash: e.hitFlash,
        chill: e.chill,
        frozen: e.frozenTimer > 0,
        burning: e.burnTimer > 0,
        down: e.downMs > 0,
        unknown: !e.revealed,
        legStagger: e.legStagger,
        fogAmount: enemyFog,
        fogColor: atmSpec.fogColorCss,
        shieldActive: e.shieldHp > 0 && c.blindMs <= 0,
        regenerating: !!e.spec.regenPerSec && e.burnTimer <= 0 && e.frozenTimer <= 0 && e.hp < e.spec.maxHp,
        enraged: e.enraged,
        stunned: e.stunMs > 0,
      },
      e.decals,
      {
        nowMs: now,
        parts: l.parts,
        hoverPart: hoveredHit?.layout.enemy.uid === e.uid ? hoveredHit.part : null,
      },
    );
  }

  // 3. Incoming flying axe bodies (warning ring & text live on crisp overlay pass)
  for (const axe of c.incomingAxes) {
    const st = getAxeWorldState(c, axe);
    spriteCtx.save();
    spriteCtx.translate(st.x, st.y);
    spriteCtx.rotate(now * 0.022);
    if (axeImg) {
      const sz = st.r * 2.1;
      spriteCtx.drawImage(axeImg, -sz / 2, -sz / 2, sz, sz);
    } else {
      spriteCtx.fillStyle = '#92400e';
      spriteCtx.fillRect(-3, -st.r * 0.8, 6, st.r * 1.6);
    }
    spriteCtx.restore();
  }

  const beamDraw = aim.beamActive
    ? {
        x1: screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, cam).x,
        y1: screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, cam).y,
        x2: worldAim.x,
        y2: worldAim.y,
        frost: w.id === 'frost_prism',
        focused: aim.adsProgress > 0.5,
      }
    : undefined;
  vfx.drawBeamsAndProjectiles(spriteCtx, beamDraw);
  vfx.drawParticles(spriteCtx, 'world');
  spriteCtx.restore();

  vfx.drawShells(spriteCtx);
  vfx.drawParticles(spriteCtx, 'screen');

  // 4. First-person weapon hands (enters the SAME Post-FX Shader as agreed!)
  const inScope = w.optic === 'scope' && aim.adsProgress > 0.58;
  const handsImg = spriteBank.handsImage;
  const specQuad = SPECTRUM_HAND_QUAD[w.id];
  const specSheetImg = specQuad
    ? specQuad.sheet === 'arcane'
      ? spriteBank.handsArcaneImage
      : spriteBank.handsScifiImage
    : null;
  if (inScope) {
    lastMuzzle = { x: width * 0.55, y: height * 0.8 };
  } else if (specQuad && specSheetImg) {
    const m = drawSpectrumHandsViewmodel(
      spriteCtx,
      specSheetImg,
      specQuad.qx,
      specQuad.qy,
      w,
      aim,
      screenAim,
      { width, height },
      juice,
      now,
    );
    lastMuzzle = { x: m.muzzleX, y: m.muzzleY };
  } else if (handsImg && w.re4HandKind) {
    const m = drawHandsViewmodel(
      spriteCtx,
      handsImg,
      w.re4HandKind,
      w,
      aim,
      screenAim,
      { width, height },
      juice,
      c.guardRemainingMs > 0,
    );
    lastMuzzle = { x: m.muzzleX, y: m.muzzleY };
  } else {
    drawSpectrumViewmodel(spriteCtx, w, aim, screenAim, { width, height }, juice, now);
    lastMuzzle = { x: width * 0.62, y: height * 0.72 };
  }

  // ============== PASS B: CRISP TACTICAL HUD OVERLAY (never pixelated or outlined) ==============
  overlayCtx.save();
  overlayCtx.translate(width / 2 + cam.shakeX, height / 2 + cam.shakeY);
  overlayCtx.scale(scale, scale);
  overlayCtx.translate(-cam.camX, -cam.camY);

  for (const pl of props) {
    const isHover = hoverCheck.prop?.prop.id === pl.prop.id;
    overlayCtx.save();
    if (isHover) {
      overlayCtx.strokeStyle = pl.prop.kind === 'barrel' ? '#fb923c' : '#38bdf8';
      overlayCtx.lineWidth = 2;
      overlayCtx.strokeRect(pl.x - pl.size * 0.44, pl.y - pl.size, pl.size * 0.88, pl.size);
    }
    overlayCtx.font = 'bold 9.5px "JetBrains Mono", Consolas, monospace';
    overlayCtx.textAlign = 'center';
    overlayCtx.fillStyle = pl.prop.kind === 'barrel' ? '#fdba74' : '#7dd3fc';
    overlayCtx.fillText(pl.prop.kind === 'barrel' ? '爆燃油桶' : '高压电箱', pl.x, pl.y - pl.size - 6);
    overlayCtx.restore();
  }

  for (const l of layouts) {
    const e = l.enemy;
    drawEnemyTacticalHud(overlayCtx, {
      x: l.x,
      y: l.y - l.height - 8,
      label: `${e.uid} ${e.revealed ? e.spec.name : '未知'}`,
      distance: e.distance,
      hp: e.hp,
      maxHp: e.spec.maxHp,
      stance: e.stance,
      maxStance: e.spec.maxStance,
      shieldHp: e.shieldHp,
      maxShield: e.spec.maxShield,
      chargeMs: e.chargeMs,
      windupMs: e.spec.windupMs * (e.enraged ? 0.72 : 1),
      perfectMs: e.spec.ranged ? 350 : 185,
      inYellow: c.isEnemyInYellowWindow(e),
      downMs: e.downMs,
      frozen: e.frozenTimer > 0,
      burning: e.burnTimer > 0,
      enraged: e.enraged,
      stunned: e.stunMs > 0,
    });
  }

  for (const axe of c.incomingAxes) {
    const st = getAxeWorldState(c, axe);
    const inYellow = c.isAxeInYellowWindow(axe);
    overlayCtx.save();
    overlayCtx.translate(st.x, st.y);
    overlayCtx.strokeStyle = inYellow ? '#fef08a' : '#f97316';
    overlayCtx.lineWidth = inYellow ? 3 : 2;
    overlayCtx.beginPath();
    overlayCtx.arc(0, 0, st.r + 5, 0, Math.PI * 2);
    overlayCtx.stroke();
    overlayCtx.restore();

    overlayCtx.save();
    overlayCtx.font = 'bold 10px "JetBrains Mono", Consolas, monospace';
    overlayCtx.textAlign = 'center';
    overlayCtx.fillStyle = inYellow ? '#fef08a' : '#fdba74';
    overlayCtx.fillText(inYellow ? '[SPACE] 弹斧!' : '射击拦截', st.x, st.y + st.r + 15);
    overlayCtx.restore();
  }

  vfx.drawTexts(overlayCtx);
  overlayCtx.restore();

  if (damageArc.value.timer > 0) {
    drawDamageEdgeArc(overlayCtx, { width, height }, damageArc.value.side, damageArc.value.timer * 1.8);
  }
  if (inScope) {
    drawSniperScopeOverlay(overlayCtx, aim, screenAim, { width, height }, now);
  }
  if (!inScope && w.hasLaser && c.guardRemainingMs <= 0) {
    drawLaserSightBeam(
      overlayCtx,
      lastMuzzle,
      screenAim,
      Boolean(hoveredHit),
      hoveredHit?.part === 'head' || hoveredHit?.part === 'weak',
    );
  }
  if ((w.id === 'flare' || w.id === 'm79_launcher') && aim.adsProgress > 0.25) {
    drawGrenadeArcPreview(
      overlayCtx,
      screenAim,
      { width, height },
      w.id === 'flare' ? 'rgba(125,211,252,0.72)' : 'rgba(251,191,36,0.72)',
      w.id === 'flare' ? 42 : 34,
    );
  }
  if (lockedEnemyUids.length > 0) {
    const pts = lockedEnemyUids
      .map((id) => getWorldEnemyCenter(c, id))
      .filter((p): p is { x: number; y: number } => !!p)
      .map((wp) => worldToScreen(wp.x, wp.y, vp, cam));
    drawLockOnReticles(overlayCtx, pts);
  }

  let hoverLabel = '';
  let isOutOfRange = false;
  if (hoverCheck.axe) {
    hoverLabel = '飞斧 · 射击击落!';
  } else if (hoverCheck.prop) {
    hoverLabel =
      hoverCheck.prop.prop.kind === 'barrel' ? '油桶 · 射击引爆挂火' : '电箱 · 射击麻痹过载';
  } else if (hoveredHit) {
    const foe = hoveredHit.layout.enemy;
    isOutOfRange = foe.distance > w.range;
    hoverLabel = `${foe.uid} ${labels[hoveredHit.part]} · ${foe.distance.toFixed(1)}m${isOutOfRange ? ' 超距' : ''}`;
  }

  const pool = c.activeAmmo;
  drawDynamicReticle(overlayCtx, w, aim, screenAim, juice, {
    inScope,
    re4Style: true,
    muzzleOrigin: lastMuzzle,
    isEmpty: w.resType === 'ammo' && !!pool && pool.mag <= 0,
    isOutOfRange,
    hoverLabel,
  });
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
  if (w.resType === 'heat') return { main: `${Math.round(aim.heat)}%`, sub: aim.overheated ? '过热' : 'HEAT', empty: aim.overheated };
  if (w.resType === 'mana') return { main: String(Math.round(aim.mana)), sub: 'MANA', empty: aim.mana < 10 };
  if (w.resType === 'consumable') return { main: String(c.flashCount), sub: '枚', empty: c.flashCount <= 0 };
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
    if (c && c.activeWeapon.id === 'frost_prism') {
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
    rmbDown = true;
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
  if (!c) return;
  if (e.code === 'Tab' || e.code === 'Escape') {
    e.preventDefault();
    pauseCaseOpen.value = !pauseCaseOpen.value;
    c.paused = pauseCaseOpen.value;
    uiTick.value++;
    return;
  }
  if (pauseCaseOpen.value) return;
  if (e.key >= '1' && e.key <= '8') {
    c.selectSlot(Number(e.key) - 1);
    aim.reloading = false;
    uiTick.value++;
  } else if (e.code === 'KeyR') {
    startReload();
  } else if (e.code === 'Space') {
    e.preventDefault();
    const ev = c.triggerGuard();
    if (ev) spawnEventFeedback(c, [ev], WORLD_W / 2, WORLD_H / 2);
    uiTick.value++;
  } else if (e.code === 'KeyF') {
    const ev = c.triggerExecute();
    if (ev) spawnEventFeedback(c, [ev], WORLD_W / 2, WORLD_H / 2);
    uiTick.value++;
    checkCombatEnd(c);
  } else if (e.key === 'Shift') {
    shiftDown = true;
  }
}

function onKeyUp(e: KeyboardEvent): void {
  if (e.key === 'Shift') shiftDown = false;
}

const debugHost = window as unknown as Record<string, unknown>;
onMounted(() => {
  // Preload route & spectrum icons so draft/route transitions never flash blank frames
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
    corridor: fallbackBackdropUrl,
  });
  if (typeof ResizeObserver !== 'undefined' && stageEl.value) {
    resizeObserver = new ResizeObserver(() => updateSizes());
    resizeObserver.observe(stageEl.value);
  }
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  debugHost.__fpsRunDebug = () => {
    const c = currentCombat();
    const rect = stageEl.value?.getBoundingClientRect();
    const vp = getViewport();
    const cam = getCam();
    return {
      phase: run.phase,
      stageIndex: run.stageIndex,
      seed: run.seed,
      outcome: run.outcome,
      assetsReady:
        spriteBank.spritesReady &&
        !!spriteBank.handsImage &&
        !!spriteBank.handsScifiImage &&
        !!spriteBank.handsArcaneImage,
      hp: c?.hp ?? run.hp,
      knife: c?.knife ?? run.knife,
      activePreset: run.activePreset,
      mutator: run.nextWave.mutator ?? null,
      renderStyle: renderStyle.value,
      ps1Tier: ps1Tier.value,
      postFxActive: Boolean(corridor3d && !useFallback.value && renderStyle.value !== 'realistic'),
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
            ammo: c.activeAmmo ? { ...c.activeAmmo } : null,
            activeWeaponId: c.activeWeapon.id,
            hasLaser: Boolean(c.activeWeapon.hasLaser),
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
              downMs: e.downMs,
              decals: e.decals.length,
            })),
            partPoint: (uid: string, part: Part) => {
              const l = computeWorldEnemies(c).find((item) => item.enemy.uid === uid);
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
  lastFrameTs = performance.now();
  rafId = requestAnimationFrame(tick);
});

onUnmounted(() => {
  cancelAnimationFrame(rafId);
  if (pendingCompleteTimer) window.clearTimeout(pendingCompleteTimer);
  resizeObserver?.disconnect();
  corridor3d?.dispose();
  window.removeEventListener('mouseup', onMouseUp);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  delete debugHost.__fpsRunDebug;
});
</script>

<template>
  <div class="fr-shell" :style="{ '--foam-bg': `url(${FOAM_BG})` }" data-testid="fps-run-lab">
    <!-- ==================== PHASE 1: PREP ==================== -->
    <section v-if="runPhase === 'prep'" class="fr-prep" data-testid="run-prep">
      <div class="fr-prep-left">
        <header class="fr-prep-head">
          <div>
            <h2>第 {{ runStageIndex + 1 }} / {{ run.totalStages }} 战 · 战前手提箱整备</h2>
            <p class="fr-sub">{{ statusToast }}</p>
          </div>
          <div class="fr-vitals-badge">
            <span>HP <b>{{ runHp }}</b></span>
            <span>刀 <b>{{ runKnife }}</b></span>
            <span>连线 <b>{{ boardLinks.length }}</b></span>
            <span v-if="record.runs > 0">最高 <b>{{ record.bestGrade }}</b></span>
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
            <button
              v-if="renderStyle === 'ps1_retro'"
              type="button"
              class="fr-style-chip is-tier"
              data-testid="run-ps1-tier"
              @click="setPs1Tier(ps1Tier === '360p' ? '270p' : '360p')"
            >
              {{ ps1Tier === '360p' ? '640×360' : '480×270' }}
            </button>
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
      :class="{
        'is-fallback-ps1': useFallback && renderStyle === 'ps1_retro',
        'is-fallback-comic': useFallback && renderStyle === 'comic_ink',
      }"
      data-testid="run-combat"
      @mousemove="onMouseMove"
      @mousedown="onMouseDown"
      @contextmenu.prevent
    >
      <header class="fr-top">
        <div class="fr-chip">
          <span class="fr-dot" />
          <strong>第 {{ runStageIndex + 1 }}/{{ run.totalStages }} 战</strong>
          <span class="fr-dim">{{ runNextWave.label }} · {{ currentWeapon().name }}</span>
          <span v-if="runActiveCombat.mutator" class="fr-mutator-mini">{{ runActiveCombat.mutator.name }}</span>
          <span v-if="hasShieldActive" class="fr-shield-mini">护盾就绪</span>
        </div>
        <div v-if="runActiveCombat.incomingAxes.length > 0" class="fr-alert is-yellow">
          <b>飞斧来袭!</b>
          <span>左键凌空击落 / [SPACE] 弹反</span>
        </div>
        <div class="fr-top-actions" @mousedown.stop>
          <div class="fr-style-pills">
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
            <button
              v-if="renderStyle === 'ps1_retro'"
              type="button"
              class="fr-style-chip is-tier"
              data-testid="run-hud-ps1-tier"
              @click="setPs1Tier(ps1Tier === '360p' ? '270p' : '360p')"
            >
              {{ ps1Tier === '360p' ? '360p' : '270p' }}
            </button>
          </div>
          <button type="button" class="fr-btn" @mousedown.stop @click="pauseCaseOpen = !pauseCaseOpen; if (run.activeCombat) run.activeCombat.paused = pauseCaseOpen;">
            <kbd>TAB</kbd> 战术暂停
          </button>
        </div>
      </header>

      <div ref="corridorHostEl" class="fr-corridor-3d" />
      <img v-if="useFallback" class="fr-corridor-fallback" :src="fallbackBackdropUrl" alt="" />
      <div class="fr-vignette" />
      <div v-if="runActiveCombat.blindMs > 0" class="fr-flash-veil" />
      <canvas ref="fpsCanvasEl" class="fr-fps-canvas" />

      <footer class="fr-bottom" @mousedown.stop>
        <div class="fr-ecg" :class="`tone-${ecgTone}`">
          <svg viewBox="0 0 120 28" preserveAspectRatio="none">
            <polyline :points="ecgPolyline" />
          </svg>
          <div class="fr-vitals">
            <span>HP <b>{{ runActiveCombat.hp }}</b></span>
            <span>STA <b>{{ Math.round(runActiveCombat.stamina) }}</b></span>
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
          <small>[R] 换弹 · 右键开镜/副手 · [SPACE] 弹反 · [F] 处决</small>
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
          <button type="button" class="fr-primary-btn" @click="pauseCaseOpen = false; if (run.activeCombat) run.activeCombat.paused = false;">
            继续交战 (TAB)
          </button>
        </div>
      </div>
    </section>

    <!-- ==================== PHASE 3: REPORT ==================== -->
    <section v-else-if="runPhase === 'report' && latestRep" class="fr-center-panel" data-testid="run-report">
      <div class="fr-report-wrap">
        <h2>第 {{ latestRep.stageIndex + 1 }} 战结算 · {{ latestRep.stageLabel }}</h2>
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
.fr-prep-head h2 { margin: 0; font-size: 16px; color: #fbbf24; }
.fr-sub { margin: 2px 0 0; font-size: 12px; color: #94a3b8; }
.fr-vitals-badge {
  display: flex; gap: 10px; background: rgba(15, 23, 42, 0.85);
  border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 6px; padding: 5px 10px;
  font-size: 12px; white-space: nowrap;
}
.fr-vitals-badge b { color: #fbbf24; }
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
.fr-stage.is-fallback-ps1 .fr-corridor-fallback { filter: contrast(1.18) saturate(0.85) brightness(0.82); image-rendering: pixelated; }
.fr-stage.is-fallback-comic .fr-corridor-fallback { filter: contrast(1.35) saturate(1.22); }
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
.fr-stage { position: relative; width: 100%; height: 100%; overflow: hidden; cursor: crosshair; background: #04060a; }
.fr-corridor-3d, .fr-corridor-fallback, .fr-fps-canvas, .fr-vignette, .fr-flash-veil {
  position: absolute; inset: 0; width: 100%; height: 100%;
}
.fr-vignette { pointer-events: none; background: radial-gradient(circle at center, transparent 48%, rgba(0,0,0,0.72) 100%); }
.fr-flash-veil { pointer-events: none; background: rgba(248, 250, 252, 0.72); }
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
.fr-ammo-panel small { display: block; font-size: 9.5px; color: #64748b; }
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
.fr-end-actions { display: flex; gap: 10px; }
@media (max-width: 920px) {
  .fr-prep, .fr-report-grid, .fr-route-grid, .fr-draft-grid { grid-template-columns: 1fr; }
}
</style>
