<script setup lang="ts">
import { SPECTRUM_RUN_WEAPONS } from '../../engine/fps-weapons';
import { ImpactCamera, MeleeFeedback, type TrialSwing } from './melee-feedback';
import { deflected, duelGuardPhase } from '../../engine/melee-duel';
import MeleeHud from './MeleeHud.vue';
import BarrelPanel from './BarrelPanel.vue';
import { BarrelLab, barrelFrame } from './barrel-lab';
import { archeryReadout, ammoReadout } from './combat-readouts';
import { contactPoint, partPosition } from './contact-points';
import { PartFocus } from './part-focus';
import { duelImpactFrame, extractionContacts, readDuelImpact, type DuelStrike } from './duel-impact';
import { strikeMotion } from './close-combat';
import { preloadIndustrialGear } from './industrial-gear';
import { FirearmMotion, firearmModel, manualCycleDelay } from '../../engine/firearm-motion';
import { MOVE_LIMIT } from '../../../../combat-core/tactical';
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { CORRIDOR_ROOMS, LEAVE_MS, RETREAT_MS, type CorridorRoomConfig, type CorridorRoomId } from '../../../../combat-core/corridor-rooms';
import { LOOK_SENSITIVITY, movementSnapshot } from '../../../../combat-core/corridor-movement';
import { DrillView } from './drill-view';
import { MeleeYard, STATIONS } from '../../engine/melee-yard';
import {
  meleeCrowdWave,
  meleeTrialWave,
  STARTER_CROWD_LOADOUT,
  TRIAL_LOADOUT,
} from '../../engine/melee-trial';
import {
  ACTION_MELEE_LOADOUT,
  ACTION_MELEE_SINGLE_WAVE,
  ACTION_MIXED_LOADOUT,
  ACTION_MIXED_TRIO_WAVE,
  ACTION_RANGED_LOADOUT,
  ACTION_RANGED_SINGLE_WAVE,
  buildEconomyDemoRun,
  buildVisualDemoWave,
  RANGED_DEMO_LOADOUT,
  RANGED_DEMO_STATIONS,
  VISUAL_DEMO_LOADOUT,
  type EconomyDemoStage,
} from '../../engine/demo-presets';
import ActionTimelinePanel, { type TimelinePanelData } from './ActionTimelinePanel.vue';
import MeleeYardHud from './MeleeYardHud.vue';
import MovementHud from './MovementHud.vue';
import CorridorLookHud from './CorridorLookHud.vue';
import ExtractionControls from './ExtractionControls.vue';
import { lastInjuryReview } from './injury-review';
import { useRelativeMouse } from './use-relative-mouse';
import {
  buyMetaUpgrade,
  createDemoProfileStorage,
  loadMetaProfile,
  loadRecord,
  loadSpectrumStyle,
  META_UPGRADE_DEFS,
  planExtractionSettlement,
  saveRunResult,
  settleRunExtractionToMeta,
  STYLE_OPTIONS,
  type MetaUpgradeKey,
  type SavedRunRecord,
  type SpectrumMetaProfile,
} from './spectrum-profile';
import art from '@combat-art';
import FieldKit from './FieldKit.vue';
import {
  carryCellsMax,
  carryCellsUsed,
  clearGroundLoot,
  groundTray,
} from '../../engine/field-kit';
import PrologueCheckpoint from './PrologueCheckpoint.vue';
import { FpsPrologue, PROLOGUE_SEED, prologueMagazines, rememberPrologueMagazines } from '../../engine/fps-prologue';
import { consumePrologueKit, rememberUnplayedPrologue, restorePrologueKit, savePrologueKit, type PrologueMode } from './prologue-save';
import { barterPreview, draftPreview, restPreview, weaponCondition } from './supply-preview';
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
  SPECTRUM_MELEE_ART,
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
  createFpsRunCatalog,
  diagnoseCaseAttachments,
  type FpsRunPresetId,
  SURVIVAL_REPAIR_SPEC,
} from '../../engine/fps-run-catalog';
import {
  FpsRunController,
  getAgentContractDef,
  getLockdownDef,
  loadingBayWave,
  type AgentContractId,
  type LockdownLevel,
  type RunRouteChoice,
} from '../../engine/fps-run';
import {
  attackWindupMs,
  CORRIDOR_MUTATORS,
  CORRIDOR_GRAB, GRAB,
  ENEMY_SPECS,
  PART_DRILL_THROWER,
  type ActivePlayerAction,
  type ArenaActionModel,
  type ArenaEvent,
  type FpsArenaEngine,
} from '../../engine/fps-arena-engine';
import {
  FPS_WORLD_H,
  FPS_WORLD_W,
  computeWorldEnemies,
  computeWorldProps,
  getAxeWorldState,
  getWorldEnemyCenter,
  hitTestWorldAll,
  sampleStab,
  renderFpsCombatCanvas,
  spawnArenaEventFeedback,
  type WorldPropLayout,
} from './fps-stage-helpers';

declare const __RUINALIKE_TEST_HOOK__: boolean | undefined;

const props = withDefaults(
  defineProps<{
    battle?: {arena:FpsArenaEngine; wave:import('../../engine/fps-arena-types').ArenaWaveDef; more:boolean; notices:string[]};
    initialPreset?: FpsRunPresetId;
    initialSeed?: number;
    lockdownLevel?: LockdownLevel;
    contractId?: AgentContractId;
    prologue?: PrologueMode;
    demoStage?: EconomyDemoStage;
    fromDemoHub?: boolean;
    standalone?: boolean;
    industrial?: boolean;
    drill?: boolean;
    extractionHud?: import('./visor-combat-hud').VisorHudRenderer;
    presentation?: import('./drill-presentation').DrillPresentation;
    worldHeight?: number;
    renderStyle?: CorridorStylePresetId;
    ps1Tier?: Ps1ResolutionTier;
  }>(),
  {
    initialPreset: 'precision_exec',
    initialSeed: 42,
    lockdownLevel: 0,
    contractId: 'standard',
    standalone: false,
    renderStyle: undefined,
    ps1Tier: undefined,
  },
);

const emit = defineEmits<{
  (e: 'settle'): void;
  (e: 'exit-title'): void;
  (e: 'style-change', payload: { preset: CorridorStylePresetId; ps1Tier: Ps1ResolutionTier }): void;
  (e: 'record-updated', record: SavedRunRecord): void;
}>();

const runCatalog = createFpsRunCatalog();
for (const item of Object.values(runCatalog.items)) {
  item.icon = resolveSpectrumItemArt(item.id, item.name);
}

const entryParams = new URLSearchParams(location.search);
// A standalone kit is the original classic prep. Inside a drill, kit=melee
// only selects equipment and must not change the drill's rules or F4 access.
const standaloneKit = props.standalone && !props.drill && !props.battle &&
  !props.demoStage && !props.prologue && entryParams.has('kit');
const classicModeParam = entryParams.has('classic') || standaloneKit;
const realtime = !!props.presentation?.wave.realtime;
const visorMode = ref(realtime || (!classicModeParam && entryParams.get('visor') === '1'));
const weaponIconCache = new Map<string, HTMLImageElement>();
let weaponSwitchBanner: {
  label: string;
  hint: string;
  accent: string;
  startMs: number;
  durationMs: number;
} | null = null;

function switchClock(): number {
  // A paused drill must not consume the time available to read the expanded belt.
  return presentation?.visorHud?.integratedSight ? currentCombat()?.elapsedMs ?? 0 : performance.now();
}

function announceWeaponSwitch(label: string, hint: string, accent: string): void {
  weaponSwitchBanner = {
    label,
    hint,
    accent,
    startMs: switchClock(),
    durationMs: 850,
  };
}

function resolveWeaponIconImage(weaponId: string, weaponName: string): HTMLImageElement | null {
  let img = weaponIconCache.get(weaponId);
  if (!img) {
    const src = resolveSpectrumItemArt(weaponId, weaponName);
    if (!src) return null;
    img = new Image();
    img.src = src;
    weaponIconCache.set(weaponId, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

function toggleVisorMode(): void {
  if (classicModeParam) return;
  fieldContacts = [];
  visorMode.value = !visorMode.value;
  const c = currentCombat();
  if (c) {
    c.setRpgCombatMode(visorMode.value);
    if (!visorMode.value) c.rpgFocus.deactivate();
  }
  if (typeof history !== 'undefined' && typeof location !== 'undefined') {
    const url = new URL(location.href);
    if (visorMode.value) url.searchParams.set('visor', '1');
    else url.searchParams.delete('visor');
    history.replaceState(null, '', url);
  }
  uiTick.value++;
}
let profileStorage = props.demoStage || props.drill ? createDemoProfileStorage() : undefined;
const metaState = ref<SpectrumMetaProfile>(loadMetaProfile(profileStorage));
const extractionSettlement = ref<{ pointsGained: number; stashedCount: number } | null>(null);
const metaError = ref('');
const selectedShopOffers = ref<string[]>([]);
const selectedBarterPayments = ref<string[]>([]);
const shopFeedback = ref('');

const teaching = props.prologue === 'first' || props.prologue === 'replay';
const activeDemoStage = ref<EconomyDemoStage | undefined>(props.demoStage);
const run = props.demoStage
  ? buildEconomyDemoRun(props.demoStage, props.initialSeed)
  : new FpsRunController(teaching ? PROLOGUE_SEED : props.initialSeed, runCatalog, props.battle, {
      mode: !props.drill && !props.battle && !classicModeParam ? 'extraction' : 'classic',
      meta: teaching ? undefined : metaState.value.upgrades,
      lockdownLevel: teaching ? 0 : props.lockdownLevel,
      contractId: teaching ? 'standard' : props.contractId,
    });
if (props.demoStage) {
  for (const item of Object.values(run.catalog.items)) {
    item.icon = resolveSpectrumItemArt(item.id, item.name);
  }
}
function switchDemoEconomyStage(next: EconomyDemoStage) {
  activeDemoStage.value = next;
  profileStorage = createDemoProfileStorage();
  metaState.value = loadMetaProfile(profileStorage);
  record.value = loadRecord(profileStorage);
  resultRecordedForRun = false;
  metaError.value = '';
  const fresh = buildEconomyDemoRun(next, props.initialSeed);
  for (const item of Object.values(fresh.catalog.items)) {
    item.icon = resolveSpectrumItemArt(item.id, item.name);
  }
  Object.assign(run, fresh);
  selectedShopOffers.value = [];
  selectedBarterPayments.value = [];
  shopFeedback.value = '';
  extractionSettlement.value = null;
  packKey.value++;
  caseRev.value++;
  uiTick.value++;
}
const lesson = shallowRef(teaching ? new FpsPrologue(run) : undefined);
const inherited = ref(props.prologue === 'pending' && restorePrologueKit(run.board, run.lockedIngredients));
const atExit = ref(false);
if (!run.isExtractionMode && props.initialPreset && props.initialPreset !== 'precision_exec') {
  run.applyPreset(props.initialPreset);
}

const aim = createFpsAimState(FPS_WORLD_W, FPS_WORLD_H);
const vfx = new FpsVfxPool();
const presentation = props.presentation;
const partFocus = presentation?.wave.realtime?.paired ? new PartFocus() : undefined;
const spriteBank = presentation?.sprites ?? new SpriteAssetBank();
const corridorTextures: TacticalCorridorTextures = presentation?.textures ?? {};
const sfx = new PlaceholderSfx();
const sfxEnabled = ref(false);
const barrelLab = presentation?.wave.realtime?.fixedBarrel ? new BarrelLab() : undefined;
const barrelSettings = shallowRef(barrelLab?.settings());
const duelImpact = !!presentation?.duelImpact;
let fieldContacts: DuelStrike[] = [];
let duelContact: DuelStrike | undefined;
function currentImpact(c: FpsArenaEngine, hit: DuelStrike | undefined) {
  if (hit) return duelImpactFrame(hit, c, reducedMotion.matches, (fallAge.get(hit.uid) ?? 0) * 1000);
}
function fieldImpacts(c: FpsArenaEngine) {
  return fieldContacts.map(hit => currentImpact(c, hit)).filter(f => f !== undefined);
}
const juice: FpsJuiceConfig = { ...FPS_JUICE_PRESETS.tactical, flash: false, vfx: false, hitstop: false };

const stageEl = ref<HTMLElement | null>(null);
const fpsCanvasEl = ref<HTMLCanvasElement | null>(null);
const pauseCaseOpen = ref(false);
const uiTick = ref(0);
const caseRev = ref(0);
const packView = ref<InstanceType<typeof FieldKit>>();
const packKey = ref(0);
const meleeKit = entryParams.get('kit') === 'melee';
const pointer = useRelativeMouse(stageEl, releaseCombatInputs);
const { waiting: waitingForMouse, mode: mouseMode } = pointer;
let deltaX = 0, deltaY = 0;
let travelX = 0, travelY = 0;
if (meleeKit && !props.drill && !props.battle) run.applyPreset('melee');
const kitEntry = standaloneKit && !meleeKit;
if (!props.drill && !props.battle && !run.isExtractionMode) run.prepareKit(kitEntry);
const stageSize = ref({ width: 960, height: 640 });
const baseScale = ref(1);
const record = ref<SavedRunRecord>(loadRecord(profileStorage));
let impact: {source?: string; kind: string; side: string; height: string; timer: number} | undefined;
let damageArc: { side: 'left' | 'center' | 'right'; timer: number } | undefined;
let kickTimer = 0;
let gripFatigue = 0;
let knifeSlashTimer = 0;
let meleeDuration = .2;
let heavySwing = false;
let fistHand: -1 | 1 = -1;
let swingUnarmed = false;
let swingContact: 'miss' | 'enemy' | 'solid' = 'miss';
const meleeFeedback = new MeleeFeedback();
const impactCamera = new ImpactCamera();
let meleeResult: { until: number; text: string } | undefined;
const roomNames: Record<CorridorRoomId, string> = {
  narrow_corridor: '窄走廊', wide_hall: '宽大厅', junction: '交叉口', sealed_room: '封闭房间',
};
const roomParam = new URLSearchParams(location.search).get('room');
const roomId = props.drill && roomParam && Object.hasOwn(CORRIDOR_ROOMS, roomParam)
  ? roomParam as CorridorRoomId : undefined;
const selectedRoom: CorridorRoomConfig | undefined = presentation?.room ?? props.battle?.arena.corridor?.room ?? (roomId && CORRIDOR_ROOMS[roomId]);
const rearCanvas = ref<HTMLCanvasElement>();
const roomResult = ref('');

const drillModes = ['1v1 博弈','快劈重劈','扑抓脱困','后排飞斧','三敌控场','最后一挡','部位拆解','四枪实战','双敌逼近','近战演武场','近战试验 · 单挑','近战试验 · 三敌','近战试验 · 群战','弓弩枪械靶场','画面与HUD检视','动作基准 · 单敌近战','动作基准 · 单敌远程','动作基准 · 三敌混合'];
const YARD = 9;
const RANGED_DRILL = 13;
const VISUAL_DRILL = 14;
const ACTION_MELEE_DRILL = 15;
const ACTION_RANGED_DRILL = 16;
const ACTION_MIXED_DRILL = 17;
const rangedStationIdx = ref(0);
const timelinePanelOpen = ref(false);
const timelineData = shallowRef<TimelinePanelData | null>(null);
let renderFpsSmooth = 60;
let lastTimelineRefreshMs = 0;
let yard: MeleeYard | undefined;
let drillView: DrillView | undefined;
watch(() => props.worldHeight, height => { if (height) drillView?.resize(height); });
const reducedMotion = presentation?.reducedMotion ? { matches: true } : window.matchMedia('(prefers-reduced-motion: reduce)');
function secondsLeft(ms: number) {
  return (Math.ceil(Math.max(0, ms - 1e-6) / 100) / 10).toFixed(1);
}

function drillSnapshot(c: FpsArenaEngine) {
  const player = c.corridor!;
  return {
    position: movementSnapshot(player),
    yard: barrelLab ? undefined : player.yard?.snapshot(c),
    melee: {
      stamina: c.stamina, max: c.maxStamina, charge: c.meleeCharge,
      trial: !!c.meleeFeatures.preciseKnifeAim && c.activeWeapon.paradigm === 'melee', exhausted: c.meleeExhausted,
      warning: c.meleeWarning, guard: !!c.tactical?.guardHeld,
      result: meleeResult && c.elapsedMs < meleeResult.until ? meleeResult.text : '',
    },
    lines: player.room ? {
      roomId, cleared: player.cleared, sealed: player.rearSealed, side: player.exitSide,
      rear: player.z - player.room.backwardLimit,
      front: player.room.forwardWall - player.z,
      mapTop: Math.max(player.room.forwardWall, player.z) + 1.5,
      mapBottom: Math.min(player.room.backwardLimit, player.z) - 1.5,
      alertMs: player.alertMs, pursuing: player.pursuing,
      retreatPaused: !!c.grabbedByUid,
      guardBrokenMs: c.guardBrokenMs, guardNeedsRelease: c.guardNeedsRelease,
      retreatMs: player.exitProgressMs, leaveMs: player.leaveMs,
      progress: player.cleared ? player.leaveMs / LEAVE_MS : player.exitProgressMs / RETREAT_MS,
    } : undefined,
    front: c.frontEnemy?.uid,
    frontFlash: c.frontEnemy ? player.frontFlash : 0,
    grabWarning: !c.interaction && !c.grabbedByUid && c.livingEnemies.some(e => e.chargeMs > 0 && e.tacticalAttack?.isGrab),
    boxes: player.boxes,
    notice: c.meleeTrial && player.cleared ? '已清场 · T 重练 · Tab 选择练习' :
      c.interaction ? '' : c.getExecutionTarget() ? 'F  踢开' :
      c.getProneFinishTarget() ? (c.canFinish
        ? `F  ${c.proneFinish.label}`
        : c.finishWarning) :
      player.rearBlocked ? '已抵后墙' :
      player.frontBlocked ? '前排拦截 · 击退或击杀' :
      player.shelter ? (c.tactical?.aiming ? '探身中 · 松开右键缩回' :
        c.activeWeapon.paradigm === 'melee' ? '蹲藏' : '蹲藏 · 右键探身') : '',
    enemies: c.livingEnemies.filter(e => player.room || (e.distance >= -4 && e.distance <= 12))
      .map(e => ({ bay: e.uid, x: e.lanePosition ?? 0, z: player.z + e.distance })),
  };
}
const drillHud = shallowRef<ReturnType<typeof drillSnapshot>>();
const LOADING_DRILL = 8;
const LAST_GUARD_DRILL = 5;
const PARTS_DRILL = 6;
const FIREARMS_DRILL = 7;
const drillMode = ref(0);
const DUEL_DRILL = 10;
const COMBO_DRILL = 11;
const CROWD_DRILL = 12;
const isActionDrill = computed(() =>
  props.drill &&
  !presentation &&
  (drillMode.value === ACTION_MELEE_DRILL ||
    drillMode.value === ACTION_RANGED_DRILL ||
    drillMode.value === ACTION_MIXED_DRILL),
);
const actionDrillModel = (): ArenaActionModel =>
  typeof location !== 'undefined' && new URLSearchParams(location.search).get('model') === 'legacy'
    ? 'legacy'
    : 'unified';
const trial = computed(() => props.drill && !presentation &&
  (drillMode.value === DUEL_DRILL || drillMode.value === COMBO_DRILL || drillMode.value === CROWD_DRILL));
const crowdCount = (): 4 | 6 =>
  typeof location !== 'undefined' && new URLSearchParams(location.search).get('enemies') === '6' ? 6 : 4;
const crowdFullLoadout = (): boolean =>
  typeof location !== 'undefined' && new URLSearchParams(location.search).get('loadout') === 'full';
const practiceRoom = computed(() =>
  selectedRoom ??
  (drillMode.value === ACTION_MELEE_DRILL
    ? CORRIDOR_ROOMS.wide_hall
    : drillMode.value === ACTION_RANGED_DRILL
      ? CORRIDOR_ROOMS.narrow_corridor
      : drillMode.value === ACTION_MIXED_DRILL
        ? CORRIDOR_ROOMS.junction
        : drillMode.value === CROWD_DRILL && crowdCount() === 6
          ? CORRIDOR_ROOMS.junction
          : trial.value
            ? CORRIDOR_ROOMS.wide_hall
            : undefined),
);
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
// Display only. A held physical button is not a valid trigger until a fresh
// press after raising the weapon. Never pass this flag to combat or aiming.
let archeryButtonHeld = false;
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
  override get sight() { return this.pointer; }
  get position() { return (currentCombat()?.tactical?.position ?? 0) / MOVE_LIMIT; }
  get cam() { return getCam(); }
  get ready() { const c = currentCombat(); return !!c && weaponRaised(c); }
  get aiming() { const c = currentCombat(); return !!c && canRaise(c); }
  get reserve() { return currentCombat()?.activeAmmo?.reserve ?? 0; }
  get count() { return currentCombat()?.activeAmmo?.mag ?? 0; }
  get spreadMultiplier() { return this.weapon.id === 'm870_shotgun' ? this.weapon.adsSpread / SPECTRUM_RUN_WEAPONS.m870_shotgun.adsSpread : 1; }
}();
let cycleRemaining = 0;

/**
 * Pure logical camera used for hit-testing & stab sampling in unified mode.
 * Strictly excludes reducedMotion-gated pulse zoom, strike zoom, and visual shake
 * so display preferences can never alter hit detection or spread.
 */
function sightZoom(zoom: number) {
  const c = currentCombat();
  if (!c?.paired) return Math.min(1.16, zoom);
  // Preserve the shoulder and weapon at melee range. At distance, 58° narrows to ~56°.
  const depth = c.frontEnemy?.visualDistance ?? 3;
  const room = Math.min(1, Math.max(0, (depth - 1.6) / 1.1));
  const low = Math.min(1, Math.max(0, (-(c.corridor?.pitch ?? 0) - 8) / 14));
  const close = Math.min(1, Math.max(0, (1.66 - depth) / .62));
  return Math.min(1 + .045 * room, zoom) - (1 - room) * (.26 * low + .14 * close * (1 - low));
}

function getLogicCam(): FpsCamera {
  const weapon = currentWeapon();
  const zoom = computeZoom(weapon, aim.adsProgress);
  const normal = sightZoom(zoom);
  const scope = weapon.id === 'm24_sniper' && !aim.reloading && aim.adsProgress > 0.58;
  const viewZoom = scope ? zoom : normal;
  const vp = getViewport();
  const combat = currentCombat();
  if (combat && vp.baseScale > 0) {
    const drift = isFirearm(combat) ? gun.unclampedSight : getAimScreenPos({ mouseX, mouseY }, aim);
    const scale = vp.baseScale * viewZoom;
    return {
      camX: aim.camX + (drift.x - mouseX) / scale,
      camY: aim.camY + (drift.y - mouseY) / scale,
      zoom: viewZoom,
      shakeX: 0,
      shakeY: 0,
    };
  }
  return { camX: aim.camX, camY: aim.camY, zoom: viewZoom, shakeX: 0, shakeY: 0 };
}

function getCam(): FpsCamera {
  const engine = currentCombat();
  const action = engine?.interaction;
  const motion = strikeMotion(action, reducedMotion.matches);
  if (engine?.paired) {
    const cam = getLogicCam();
    if (action?.kind === 'kick' || action?.kind === 'finish') {
      const actor = computeWorldEnemies(engine, true).find(frame => frame.enemy === action.foe);
      if (actor) {
        const p = partPosition(actor, spriteBank, action.kind === 'kick' ? 'body' : 'head');
        const rise = Math.min(1, action.ms / 168, (action.duration - action.ms) / 202);
        const weight = rise * rise * (3 - 2 * rise);
        cam.camX += (p.x - cam.camX) * weight;
        cam.camY += (p.y - cam.camY) * weight;
      }
      cam.zoom *= motion.zoom;
      cam.shakeX = motion.x;
      cam.shakeY = motion.y;
    } else if (!action && !canRaise(engine)) {
      // A plunging swing lands below the sight line. Follow it on defense only,
      // and clear the offset before any new aim or knife sample is accepted.
      const guard = engine.tactical?.guardHeld || engine.parryCommitted;
      const age = impact && (impact.kind === 'parry' || impact.kind === 'block')
        ? .32 - impact.timer : Infinity;
      const front = engine.frontEnemy;
      const incoming = guard && front?.chargeMs && !front.spec.ranged && !front.tacticalAttack?.isGrab
        ? 1 - (attackWindupMs(front) - front.chargeMs) / 165 : 0;
      const returning = 1 - (age - .055) / .16;
      const t = Math.max(0, Math.min(1, Math.max(incoming, returning)));
      if (t && engine.playerAction.active?.kind !== 'melee' && !engine.playerAction.isReloading) {
        const ease = t * t * (3 - 2 * t);
        const pitch = engine.corridor?.pitch ?? 0;
        cam.camY += Math.max(-100, Math.min(228, 150 + pitch * 11)) * ease;
        if (!reducedMotion.matches && impact?.kind === 'parry' && age > .06) {
          cam.zoom *= 1 + .043 * Math.sin(Math.PI * t);
        }
      }
    }
    return cam;
  }
  const weapon = currentWeapon();
  const zoom = computeZoom(weapon, aim.adsProgress);
  const normal = sightZoom(zoom);
  const scope = weapon.id === 'm24_sniper' && !aim.reloading && aim.adsProgress > 0.58;
  const vp = getViewport();
  const viewZoom = motion.zoom * (scope ? zoom : normal) * (reducedMotion.matches ? 1 : 1 - .074 * Math.sin((currentCombat()?.corridor?.pulse ?? 0) * Math.PI));
  const combat = currentCombat();
  if (combat && vp.baseScale > 0) {
    // The same sight displacement moves the scene under the central reticle.
    // Use the raw sight here: shotgun spread itself depends on camera zoom.
    const drift = isFirearm(combat) ? gun.unclampedSight : getAimScreenPos({ mouseX, mouseY }, aim);
    const scale = vp.baseScale * viewZoom;
    return {
      camX: aim.camX + (drift.x - mouseX) / scale,
      camY: aim.camY + (drift.y - mouseY) / scale,
      zoom: viewZoom, shakeX: 0, shakeY: 0,
    };
  }
  return {
    camX: aim.camX, camY: aim.camY,
    zoom: viewZoom,
    shakeX: 0,
    shakeY: 0,
  };
}

function getHitCam(c: FpsArenaEngine): FpsCamera {
  return c.isUnified ? getLogicCam() : getCam();
}

function buildTimelineData(c: FpsArenaEngine): TimelinePanelData {
  return {
    model: c.actionModel,
    clock: c.clockSnapshot(),
    renderFps: Math.round(renderFpsSmooth),
    reducedMotion: reducedMotion.matches,
    player: c.actionSnapshot(),
    stamina: c.stamina,
    maxStamina: c.maxStamina,
    knife: c.knife,
    enemies: c.livingEnemies.map((e) => ({
      uid: e.uid,
      name: e.spec.name,
      hp: e.hp,
      maxHp: e.spec.maxHp,
      aiState: e.aiState ?? 'approach',
      distance: e.distance,
      chargeMs: e.chargeMs,
      windupMs: attackWindupMs(e),
      parryWindow: c.isEnemyInYellowWindow(e),
      recoveryMs: e.recoveryMs ?? 0,
      downMs: e.downMs,
      proneMs: e.proneMs ?? 0,
    })),
    summary: c.timelineSummary(),
    entries: c.timeline.recent(40),
  };
}

function toggleTimelinePanel(): void {
  timelinePanelOpen.value = !timelinePanelOpen.value;
  const c = currentCombat();
  if (c && timelinePanelOpen.value) {
    c.timeline.enabled = true;
    timelineData.value = buildTimelineData(c);
  }
}

function emitFeedback(c: FpsArenaEngine, events: readonly ArenaEvent[], fx: number, fy: number, swing?: TrialSwing): void {
  c.recordRpgEvents(events);
  presentation?.visorHud?.observe?.(c, events);
  // pairedMotion holds the registered edge on the strike cel itself. An extra
  // legacy 110 ms freeze here would leave the displayed axe behind its hit mask.
  meleeFeedback.contact(events, reducedMotion.matches, c.enemies, swing, c.paired ? 0 : undefined);
  const registered = swing?.impact?.event;
  if (!reducedMotion.matches) impactCamera.contact(events, swing,
    !!presentation?.visorHud?.directionalImpact || !!registered);
  for (const ev of events) {
    if (ev.enemyUid && (ev.kind === 'parry' || ev.kind === 'block')) {
      const label = c.meleeFeatures.directionalImpact && ev.dmg && c.unarmed ? ev.label : ev.kind === 'parry' ? '精防成功' : '格挡成功';
      meleeResult = { until: c.elapsedMs + 650, text: label };
    }
    if (ev.sfx && !barrelLab && ev !== registered) sfx.play(ev.sfx);
    if (ev.focusBoost) {
      aim.focusProgress = 1;
      aim.bloom = 0;
    }
    if ((!c.interaction || (c.paired && ev.kind === 'hurt')) && ev.hitSource !== 'wood' && ev.strikeHeight && ['hurt','block','parry','dodge','crouch_evade','safe'].includes(ev.kind)) {
      impact = {source:ev.hitSource,kind:ev.kind, side:ev.laneSide ?? 'center', height:ev.strikeHeight, timer:.32};
    }
  }
  spawnArenaEventFeedback(c, events, fx, fy, {
    aim,
    vfx,
    juice,
    applyResourceRefunds: true,
    respectJuiceToggles: true,
    onDamageArc: side => { damageArc = { side, timer: .32 }; },
  });
}

// ---------- Prep Phase Computed & Actions ----------

function boardAmmoSummary(board: typeof run.board) {
  const sum = (id: string) =>
    board.placed.filter((i) => i.id === id).reduce((s, i) => s + (i.count ?? 1), 0);
  return {
    pistol: sum('pistol_round'),
    shell: sum('shell_round'),
    heavy: sum('heavy_round'),
  };
}

function selectPreset(id: FpsRunPresetId | null): void {
  if (id) run.applyPreset(id);
  else run.prepareKit(true);
  packKey.value++;
  caseRev.value++;
  uiTick.value++;
}

function switchSeed(seed: number) {
  const preset = run.activePreset;
  metaState.value = loadMetaProfile(profileStorage);
  run.restart(seed, metaState.value.upgrades);
  if (preset) run.applyPreset(preset);
  run.prepareKit(!preset);
  if (inherited.value) inherited.value = restorePrologueKit(run.board, run.lockedIngredients);
  selectedShopOffers.value = [];
  selectedBarterPayments.value = [];
  shopFeedback.value = '';
  extractionSettlement.value = null;
  metaError.value = '';
  packKey.value++;
  caseRev.value++;
  uiTick.value++;
  resultRecordedForRun = false;
  vfx.clear();
}

function startDrill(mode: number, station = 0, keep = false) {
  const previous = yard && mode === YARD ? currentCombat() : undefined;
  const resources = previous && {
    slot:previous.activeSlotIndex, stamina:previous.stamina, knife:previous.knifeReserve,
    gear:new Map(previous.board.placed.map(item => [item.id,item.durability])),
  };
  yard = mode === YARD ? new MeleeYard(station) : undefined;
  if (!presentation) drillView = undefined;
  if (pendingCompleteTimer) window.clearTimeout(pendingCompleteTimer);
  pendingCompleteTimer = 0;
  roomResult.value = '';
  drillMode.value = mode;
  if (partsResult.value) previousPartsResult.value = partsResult.value;
  partsResult.value = '';
  run.restart(42);
  if (presentation && !presentation.loadout) {
    run.applyPreset(presentation.preset);
    run.nextWave = presentation.wave;
    startRunCombat();
    return;
  }
  run.board.placed = [];
  run.board.tray = [];
  run.board.rebuildOccupancy();
  const put = (id: string, x: number, y: number, count = 1) => {
    const added = run.board.addItemToTray(id, count);
    const inst = added[0] ?? run.board.tray.find((t) => t.id === id);
    if (inst) run.board.placeFromTray(inst.uid, x, y, 0);
  };
  if (presentation?.loadout) {
    for (const item of presentation.loadout) put(...item);
    run.board.rebuildOccupancy();
    run.nextWave = presentation.wave;
    startRunCombat();
    return;
  }
  if (trial.value) {
    const loadout =
      mode === CROWD_DRILL && !crowdFullLoadout() ? STARTER_CROWD_LOADOUT : TRIAL_LOADOUT;
    for (const item of loadout) put(...item);
    run.board.rebuildOccupancy();
    run.nextWave =
      mode === CROWD_DRILL ? meleeCrowdWave(crowdCount()) : meleeTrialWave(mode === COMBO_DRILL);
    startRunCombat();
    return;
  }
  if (mode === ACTION_MELEE_DRILL || mode === ACTION_RANGED_DRILL || mode === ACTION_MIXED_DRILL) {
    const loadout =
      mode === ACTION_MELEE_DRILL
        ? ACTION_MELEE_LOADOUT
        : mode === ACTION_RANGED_DRILL
          ? ACTION_RANGED_LOADOUT
          : ACTION_MIXED_LOADOUT;
    for (const item of loadout) put(...item);
    run.board.rebuildOccupancy();
    run.nextWave =
      mode === ACTION_MELEE_DRILL
        ? ACTION_MELEE_SINGLE_WAVE
        : mode === ACTION_RANGED_DRILL
          ? ACTION_RANGED_SINGLE_WAVE
          : ACTION_MIXED_TRIO_WAVE;
    startRunCombat();
    return;
  }
  if (mode === RANGED_DRILL) {
    rangedStationIdx.value = ((station % RANGED_DEMO_STATIONS.length) + RANGED_DEMO_STATIONS.length) % RANGED_DEMO_STATIONS.length;
    for (const item of RANGED_DEMO_LOADOUT) put(...item);
    run.board.rebuildOccupancy();
    run.nextWave = RANGED_DEMO_STATIONS[rangedStationIdx.value].wave;
    startRunCombat();
    return;
  }
  if (mode === VISUAL_DRILL) {
    for (const item of VISUAL_DEMO_LOADOUT) put(...item);
    run.board.rebuildOccupancy();
    run.nextWave = buildVisualDemoWave();
    startRunCombat();
    return;
  }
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
  if (yard || (meleeKit && [0,1,3,4].includes(mode))) {
    run.applyPreset('melee');
  }
  run.board.rebuildOccupancy();
  if (yard) {
    run.knife = keep && resources ? resources.knife : run.maxKnife;
    if (keep && resources) for (const item of run.board.placed) item.durability = resources.gear.get(item.id);
  }
  run.nextWave = mode === LOADING_DRILL ? loadingBayWave() : {
    room: mode === FIREARMS_DRILL ? 'junction' : 'corridor',
    key: 'drill',
    label: mode === 0 ? '1v1 核心博弈' : '攻防练习',
    desc: '',
    enemies: yard ? yard.wave() : mode === 4 ? [4, 4.2, 4.4].map(distance => ({ spec: ENEMY_SPECS.infected, distance }))
      : mode === FIREARMS_DRILL ? [
      {spec: ENEMY_SPECS.infected, distance: 4},
      {spec: ENEMY_SPECS.thrower, distance: 8.5},
      {spec: ENEMY_SPECS.infected, distance: 5.5},
    ] : mode === 3 ? [{spec: ENEMY_SPECS.thrower, distance: 7.5}]
      : mode === PARTS_DRILL ? [{spec: PART_DRILL_THROWER, distance: 5.2}]
      : [{spec: ENEMY_SPECS.infected, distance: mode === 0 ? 5.2 : 4}],
  };
  startRunCombat();
  if (resources && run.activeCombat) {
    run.activeCombat.selectSlot(resources.slot);
    if (keep) run.activeCombat.stamina = resources.stamina;
    drillHud.value = drillSnapshot(run.activeCombat);
  }
}

function showNextLesson() {
  pauseCaseOpen.value = false;
  resetShopSelections();
  packKey.value++;
  uiTick.value++;
  caseRev.value++;
}

function retryLesson() {
  if (!lesson.value) return;
  pointer.release();
  releaseCombatInputs();
  lesson.value.retry();
  showNextLesson();
  if (lesson.value.index === 0) startRunCombat();
}

function advanceLesson() {
  lesson.value?.advance();
  showNextLesson();
}

function finishLesson() {
  if (!lesson.value?.atLift || !atExit.value) return;
  if (props.prologue === 'replay') return exitToTitle();
  savePrologueKit(run.board, run.lockedIngredients);
  lesson.value = undefined;
  atExit.value = false;
  run.restart(props.initialSeed, metaState.value.upgrades);
  inherited.value = restorePrologueKit(run.board, run.lockedIngredients);
  showNextLesson();
}

function startRunCombat(): void {
  if (lesson.value?.atLift) {
    clearGroundLoot(run.board);
    atExit.value = true;
    return;
  }
  if (inherited.value && !consumePrologueKit()) {
    // A different open tab has already used this one-time loadout.
    inherited.value = false;
    switchSeed(run.seed);
    run.milestoneNote = '序章物资已在另一份行动中使用。请重新整备。';
    return;
  }
  impact = undefined;
  damageArc = undefined;
  fallAge.clear();
  meleeFeedback.reset();
  barrelLab?.reset();
  fieldContacts = [];
  duelContact = undefined;
  sfx.stopContact();
  fistHand = -1;
  swingUnarmed = heavySwing = false;
  swingContact = 'miss';
  impactCamera.reset();
  gripFatigue = 0;
  kickTimer = 0;
  knifeSlashTimer = 0;
  meleeResult = undefined;
  pauseCaseOpen.value = false;
  vfx.clear();
  lockedEnemyUids = [];
  gun.clock = gun.fatigue = cycleRemaining = 0;
  Object.assign(aim, createFpsAimState(FPS_WORLD_W, FPS_WORLD_H));
  releaseCombatInputs();
  lastShot = null;
  const magazines = lesson.value || inherited.value ? prologueMagazines(run.board) : presentation?.magazines;
  const mode =
    isActionDrill.value || realtime
      ? 'action-drill'
      : drillMode.value === CROWD_DRILL && trial.value
        ? 'melee-crowd'
        : trial.value
          ? 'melee-trial'
          : props.drill
            ? 'practice'
            : 'run';
  const combat = run.startCombat(
    mode,
    yard?.room ?? practiceRoom.value,
    magazines,
    isActionDrill.value
      ? { actionModel: actionDrillModel(), recordTimeline: true }
      : undefined,
  );
  if (visorMode.value) combat.setRpgCombatMode(true);
  if (presentation?.firstWeapon) {
    const index = combat.slots.findIndex((slot) => slot.key === presentation.firstWeapon);
    if (index >= 0) combat.selectSlot(index);
  }
  weaponSwitchBanner = null;
  if (timelinePanelOpen.value) combat.timeline.enabled = true;
  timelineData.value = isActionDrill.value || timelinePanelOpen.value ? buildTimelineData(combat) : null;
  lesson.value?.selectWeapon(combat);
  inherited.value = false;
  yard?.install(combat);
  travelX = travelY = 0;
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

function settleEndedRunIfNeeded(): void {
  if (run.phase === 'ended' && !resultRecordedForRun) {
    resultRecordedForRun = true;
    const sum = run.buildRunSummary();
    if (!profileStorage && classicModeParam && props.standalone && !run.isExtractionMode) rememberUnplayedPrologue();
    record.value = saveRunResult(sum.grade, sum.outcome === 'victory', profileStorage);
    if (run.isExtractionMode) {
      const settled = settleRunExtractionToMeta(sum, profileStorage);
      metaState.value = settled.profile;
      metaError.value = settled.reason ?? '';
      extractionSettlement.value = settled.ok ? {
        pointsGained: settled.pointsGained,
        stashedCount: settled.stashedItems.length,
      } : null;
    }
    if (!profileStorage) emit('record-updated', record.value);
  }
}

function finishCombatNow(): void {
  pointer.release();
  if (pendingCompleteTimer) {
    window.clearTimeout(pendingCompleteTimer);
    pendingCompleteTimer = 0;
  }
  if (lesson.value && run.activeCombat) rememberPrologueMagazines(run.activeCombat);
  run.completeCombat();
  if (!lesson.value) settleEndedRunIfNeeded();
  mouseDown = false;
  rmbDown = false;
  held.clear();
  breathDown = false;
  uiTick.value++;
  caseRev.value++;
}

function resetShopSelections(): void {
  selectedShopOffers.value = [];
  selectedBarterPayments.value = [];
  shopFeedback.value = '';
}

function goToDraft(): void {
  run.advanceFromReport();
  resetShopSelections();
  uiTick.value++;
}

function pickDraft(draftId: string): void {
  if (run.chooseDraft(draftId)) {
    resetShopSelections();
    caseRev.value++;
    uiTick.value++;
  }
}

function skipDraft(): void {
  run.skipDraftForRest();
  resetShopSelections();
  uiTick.value++;
}

function toggleShopOffer(offerId: string): void {
  const idx = selectedShopOffers.value.indexOf(offerId);
  if (idx >= 0) selectedShopOffers.value.splice(idx, 1);
  else selectedShopOffers.value.push(offerId);
  shopFeedback.value = '';
}

function toggleBarterPayment(uid: string): void {
  const idx = selectedBarterPayments.value.indexOf(uid);
  if (idx >= 0) selectedBarterPayments.value.splice(idx, 1);
  else selectedBarterPayments.value.push(uid);
  shopFeedback.value = '';
}

function confirmBarterTrade(): void {
  const res = run.barterForShopOffers(selectedShopOffers.value, selectedBarterPayments.value);
  if (!res.ok) {
    shopFeedback.value = res.reason ?? '交易未达成';
    return;
  }
  selectedShopOffers.value = [];
  selectedBarterPayments.value = [];
  shopFeedback.value = run.lastShopNote || '黑市以物易物成交';
  caseRev.value++;
  uiTick.value++;
}

function proceedFromShop(): void {
  if (lesson.value) {
    lesson.value.leaveShop();
    showNextLesson();
    return;
  }
  resetShopSelections();
  run.leaveShop();
  uiTick.value++;
}

function confirmExtractNow(): void {
  if (run.extractNow()) {
    settleEndedRunIfNeeded();
    uiTick.value++;
  }
}

function confirmPushDeeper(): void {
  if (run.continueDeeper()) {
    resetShopSelections();
    settleEndedRunIfNeeded();
    uiTick.value++;
  }
}

function buyUpgradeAtEnd(key: MetaUpgradeKey): void {
  const res = buyMetaUpgrade(key, profileStorage);
  metaState.value = res.profile;
  metaError.value = res.reason ?? '';
  uiTick.value++;
}

function pickRoute(routeId: RunRouteChoice['id']): void {
  run.chooseRoute(routeId);
  caseRev.value++;
  uiTick.value++;
}

function restartWholeRun(newSeed = run.seed): void {
  switchSeed(newSeed);
  pauseCaseOpen.value = false;
}

function retryWithStarter(): void {
  restartWholeRun();
  // Use the regular fresh kit and recipes. Leave the player in prep if a future
  // starter layout cannot fit the full set. Never take anything from the stash.
  const result = run.quickCraftStarterGear();
  if (result.ok && ['simple_knife', 'bow', 'arrow'].every(id => run.board.placed.some(i => i.id === id))) {
    startRunCombat();
  }
}

function exitToTitle(): void {
  pointer.release();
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
function interruptReload(){
  const c=currentCombat();
  if (c?.isUnified) {
    c.interruptReload('interrupt');
    cancelReload(aim);
    return;
  }
  if(c && aim.reloading && c.activeWeapon.linkedPart==='ratchet' && aim.reloadTimer<=c.activeWeapon.reloadTime/2)c.halfReload.add(c.activeSlot.key);
  cancelReload(aim);
}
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
  if (c.isUnified) {
    if (!c.requestReload()) return;
    cancelTrigger();
    const snap = c.actionSnapshot();
    aim.reloading = snap.reloading;
    aim.reloadDuration = snap.reloadDurationMs / 1000;
    aim.reloadTimer = snap.reloadRemainingMs / 1000;
    uiTick.value++;
    return;
  }
  if (aim.reloading || c.tactical?.guardHeld || c.grabbedByUid || !c.canReload()) return;
  cancelTrigger();
  aim.reloading = true;
  aim.reloadDuration = w.reloadTime;
  aim.reloadTimer = c.halfReload.delete(c.activeSlot.key)?w.reloadTime/2:w.reloadTime;
  uiTick.value++;
}

function fireLockedMissiles(c: FpsArenaEngine): void {
  if (lockedEnemyUids.length === 0) return;
  const vp = getViewport();
  const cam = getCam();
  const startW = screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, cam);
  // firePrimary already paid the weapon cost for the entire salvo.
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

function stabAim(c: FpsArenaEngine, layouts: ReturnType<typeof computeWorldEnemies>) {
  if (!c.preciseStab) return;
  if (presentation?.duelScene) return presentation.duelScene.pick(c);
  const centre = screenToWorld(mouseX, mouseY, getViewport(), getHitCam(c));
  return sampleStab(c, spriteBank, centre, { layouts, reactions: meleeFeedback.reactions });
}

function handleUnifiedMeleeSettled(
  c: FpsArenaEngine,
  action: ActivePlayerAction,
  events: ArenaEvent[],
  sample?: ReturnType<typeof stabAim>,
  contactFrames?: ReturnType<typeof computeWorldEnemies>,
): void {
  if (!events.length) return;
  const mode: 'light' | 'thrust' = action.swingKind === 'thrust' ? 'thrust' : 'light';
  const punching = action.toolKind === 'fist';
  const frames = contactFrames ?? (c.meleeFeatures.preciseKnifeAim ? computeWorldEnemies(c, !juice.sway) : undefined);
  const swing: TrialSwing | undefined = frames
    ? { tool: punching ? 'fist' : c.meleeSpec.kind, heavy: mode === 'thrust', frames }
    : undefined;
  heavySwing = mode === 'thrust';
  const bounced = deflected(events[0].duelHit);
  meleeResult = bounced ? { until: c.elapsedMs + 500, text: events[0].label } : heavySwing
    ? {
        until: c.elapsedMs + 500,
        text:
          events[0].kind === 'safe'
            ? '重击挥空'
            : action.chargePower === 1
              ? '满蓄重击'
              : '重击命中',
      }
    : undefined;
  swingUnarmed = punching;
  swingContact = bounced ? 'solid' : events.some((e) => e.enemyUid)
    ? 'enemy'
    : events[0].kind === 'safe'
      ? 'miss'
      : 'solid';
  if (punching) fistHand = fistHand === 1 ? -1 : 1;
  knifeSlashTimer = meleeDuration = punching ? 0.2 : Math.max(0.16, action.recoveryTotalMs / 1000);
  if (barrelLab) {
    // The regular crate, hitstop and whiff cues are deliberately absent even
    // at level zero. The same settled action drives all ten isolated layers.
    const strike = barrelLab.settle(c, action, events, sfxEnabled.value);
    meleeResult = undefined;
    if (strike?.audio) sfx.playWood(strike.heavy, strike.charge);
    if (barrelFrame(strike, c.elapsedMs, reducedMotion.matches)?.camera) {
      impactCamera.contact(events, swing, true);
    }
    uiTick.value++;
    return;
  }
  if (fieldHud.value && frames) {
    fieldContacts = extractionContacts(c, action, events,
      event => contactPoint(c, spriteBank, frames, event, FPS_WORLD_W), fistHand);
  }
  // A spatial rig also needs the settled surface when optional ink effects are off.
  const hit = (duelImpact || presentation?.duelScene) ? events.find(ev => ev.duelHit) : undefined;
  const spatialPoint = hit && presentation?.duelScene?.contact(c, hit);
  if (duelImpact) {
    const point = hit && (spatialPoint
      ?? (frames && contactPoint(c, spriteBank, frames, hit, FPS_WORLD_W)));
    duelContact = hit && point ? readDuelImpact(c, action, hit, point, fistHand) : undefined;
    if (duelContact && swing && hit) {
      swing.impact = { event: hit, direction: duelContact.direction };
      sfx.playImpact(duelContact);
    }
  }
  aim.vmKick = Math.max(aim.vmKick, mode === 'thrust' ? 24 : 15);
  emitFeedback(c, events, sample?.hit?.wx ?? FPS_WORLD_W / 2, sample?.hit?.wy ?? FPS_WORLD_H / 2, swing);
  uiTick.value++;
  checkCombatEnd(c);
}

function performKnifeAttack(c: FpsArenaEngine, mode: 'light' | 'thrust', isQuickV = false): void {
  if (c.isUnified) {
    const reqMode = isQuickV ? 'quick_knife' : mode;
    const res = c.requestMeleeAttack(reqMode);
    if (res.started) {
      heavySwing = mode === 'thrust';
      swingUnarmed = c.unarmed;
      const act = c.playerAction.active;
      if (act) {
        knifeSlashTimer = meleeDuration = Math.max(
          0.16,
          (act.windupMs + act.recoveryTotalMs) / 1000,
        );
      }
      uiTick.value++;
    }
    return;
  }
  if (mode === 'light' && (c.meleeCharge || c.tactical?.guardHeld)) return;
  if (mode === 'light' && meleeFeedback.weaponMs > 0) {
    if (!c.meleeExhausted) meleeFeedback.queued ??= mode;
    return;
  }
  const action = c.meleeAction(mode);
  const punching = c.unarmed;
  const charge = c.meleeCharge;
  const frames = c.meleeFeatures.preciseKnifeAim ? computeWorldEnemies(c, !juice.sway) : undefined;
  const swing: TrialSwing | undefined = frames ? {
    tool: punching ? 'fist' : c.meleeSpec.kind, heavy: mode === 'thrust', frames,
  } : undefined;
  const sample = frames ? stabAim(c, frames) : undefined;
  const events = mode === 'thrust' ? c.releaseMeleeCharge(sample) : c.triggerQuickKnife('light', sample);
  if (!events.length) return;
  heavySwing = mode === 'thrust';
  meleeResult = heavySwing ? { until: c.elapsedMs + 500,
    text: events[0].kind === 'safe' ? '重击挥空' : charge?.power === 1 ? '满蓄重击' : '重击命中' } : undefined;
  // The last hit can consume the remaining durability before its animation starts.
  swingUnarmed = punching;
  swingContact = events.some(e => e.enemyUid) ? 'enemy' : events[0].kind === 'safe' ? 'miss' : 'solid';
  if (punching) fistHand = fistHand === 1 ? -1 : 1;
  knifeSlashTimer = meleeDuration = punching ? .2 : action.recoveryMs / 1000;
  aim.vmKick = Math.max(aim.vmKick, mode === 'thrust' ? 24 : 15);
  emitFeedback(c, events, sample?.hit?.wx ?? FPS_WORLD_W / 2, sample?.hit?.wy ?? FPS_WORLD_H / 2, swing);
  uiTick.value++;
  checkCombatEnd(c);
}

function canRaise(c: FpsArenaEngine): boolean {
  if (c.isUnified) {
    return (
      (rmbDown || (!!c.paired && c.rpgFocus.active)) &&
      !c.paused &&
      !c.outcome &&
      !c.playerAction.isReloading &&
      !c.playerAction.isSwitching &&
      c.playerAction.canRaiseWeapon &&
      !c.grabbedByUid &&
      !c.corridor?.dodging &&
      !c.tactical?.dashRemaining &&
      !c.tactical?.guardHeld &&
      !c.parryCommitted &&
      !c.meleeCharge &&
      !c.interaction &&
      c.activeSlot.kind !== 'heal' &&
      c.activeWeapon.paradigm !== 'melee'
    );
  }
  return rmbDown && !c.paused && !c.outcome && !aim.reloading && !c.grabbedByUid &&
    !c.corridor?.dodging && !c.tactical?.dashRemaining && !c.tactical?.guardHeld && !c.meleeCharge &&
    !(c.meleeFeatures.manualHolsterOnly && c.recoveringMelee) &&
    knifeSlashTimer <= 0 && kickTimer <= 0 && c.activeSlot.kind !== 'heal' &&
    c.activeWeapon.paradigm !== 'melee';
}

function showFists(c: FpsArenaEngine): boolean {
  if (c.isUnified && c.playerAction.active?.kind === 'melee') {
    return c.playerAction.active.toolKind === 'fist';
  }
  if (knifeSlashTimer > 0) return swingUnarmed;
  return c.unarmed && (c.activeWeapon.paradigm === 'melee' || !!c.tactical?.guardHeld);
}

function weaponRaised(c: FpsArenaEngine): boolean {
  return canRaise(c) && aim.adsProgress >= WEAPON_RAISED;
}

function cancelTrigger(): void {
  const combat=currentCombat();if(combat)combat.drawTime=0;
  mouseDown = alternateDown = false;
  aim.railCharge = aim.fireCharge = 0;
  aim.beamActive = false;
  aim.beamTickTimer = 0;
  lockedEnemyUids.length = 0;
  lockScanCooldown = 0;
}

function resetWeaponInput(): void {
  cancelTrigger();
  interruptReload();
  aim.adsProgress = aim.focusProgress = 0;
  gun.resetStability();
  cycleRemaining = aim.vmPump = aim.vmBolt = aim.vmKick = 0;
  aim.camX = FPS_WORLD_W / 2;
  aim.camY = FPS_WORLD_H / 2;
  aim.recoilPitch = aim.recoilYaw = 0;
  meleeFeedback.cancel();
  gripFatigue = 0;
  meleeResult = undefined;
  knifeSlashTimer = 0;
}

function selectCombatSlot(index: number): void {
  const c = currentCombat();
  if (!c || c.interaction || c.outcome || !c.slots[index] || (index === c.activeSlotIndex && !c.holstered)) return;
  const targetSlot = c.slots[index];
  const targetSpec =
    c.activeSpecs[targetSlot.key] ??
    (targetSlot.weaponId ? c.activeSpecs[targetSlot.weaponId] : undefined);
  const triggerBanner = () => {
    if (!visorMode.value) return;
    const isMelee = targetSpec?.paradigm === 'melee';
    const isArchery = Boolean(targetSpec?.drawSeconds || targetSpec?.id === 'crossbow');
    const accent =
      targetSlot.kind === 'heal'
        ? '#10b981'
        : targetSlot.kind === 'flash' || isArchery
          ? '#38bdf8'
          : isMelee
            ? '#f97316'
            : '#f59e0b';
    const hint =
      targetSlot.kind === 'heal'
        ? '左键立即恢复生命'
        : isMelee
          ? '左键冰蓝轻击 · 右键长按炽焰重击'
          : targetSpec?.drawSeconds
            ? '右键瞄准 · 按住左键满弓放箭'
            : targetSpec?.id === 'crossbow'
              ? '右键瞄准 · 左键发射自动上弦'
              : '右键瞄准扫描 · 左键射击 · R 换弹';
    announceWeaponSwitch(`已切换：[${index + 1}] ${targetSlot.label}`, hint, accent);
  };
  if (c.isUnified) {
    if (!c.requestSlotSwitch(index, waitingForMouse.value || c.paused)) return;
    resetWeaponInput();
    if (c.slots[index]?.weaponId && c.activeSpecs[c.slots[index].weaponId!]?.paradigm === 'melee') {
      rmbDown = false;
    }
    triggerBanner();
    uiTick.value++;
    return;
  }
  resetWeaponInput();
  c.selectSlot(index);
  // A held gun sight carries across guns, but must never become a melee charge.
  if (c.activeWeapon.paradigm === 'melee') rmbDown = false;
  triggerBanner();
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

function firePrimary(draw?:number): void {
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
  if (c.isUnified ? c.playerAction.isReloading || c.playerAction.isSwitching : aim.reloading) return;
  // A switched-in melee weapon uses its own recovery, just like V.
  if (w.paradigm === 'melee') {
    performKnifeAttack(c, 'light');
    return;
  }
  if (c.isUnified) {
    if (w.drawSeconds && draw === undefined) return;
    if (!weaponRaised(c) || w.paradigm === 'charge_pierce' || w.paradigm === 'beam') return;
    if (c.playerAction.fireCooldownMs > 0) {
      if (!w.auto && c.playerAction.fireCooldownMs <= 120) {
        c.playerAction.queueBuffer('ranged_fire', c.elapsedMs, undefined, 120);
      }
      return;
    }
  } else {
    if (aim.fireCooldown > 0 || (w.drawSeconds && draw === undefined)) return;
    if (!weaponRaised(c) || w.paradigm === 'charge_pierce' || w.paradigm === 'beam') return;
  }

  if (w.resType === 'ammo') {
    const pool = c.activeAmmo;
    if(c.activeItem?.durability===0)return;
    if (!pool || pool.mag <= 0) {
      aim.fireCooldown = 0.2;
      aim.dryFireTimer = 0.28;
      sfx.play('dry_fire');
      if (pool && pool.reserve > 0 && w.id!=='crossbow') startReload();
      return;
    }
  } else if (w.resType === 'mana') {
    const cost = w.manaCost ?? 14;
    if (aim.mana < cost) return;
    aim.mana -= cost;
  } else if (w.resType === 'consumable' && c.flashCount <= 0) {
    return;
  }

  if (!c.isUnified) aim.fireCooldown = 60 / w.rpm;
  const vp = getViewport();
  const cam = getHitCam(c);
  const screenAim = gun.sight;
  const worldAim = screenToWorld(screenAim.x, screenAim.y, vp, cam);
  const noSway = c.isUnified ? true : !juice.sway;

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
      const chain = c.resolveChainLightning(tid, w.damage, 3);
      if (!reducedMotion.matches) {
        let from = screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, cam);
        for (const id of new Set(chain.map(event => event.enemyUid))) {
          if (!id) continue;
          const to = getWorldEnemyCenter(c, id, noSway) ?? endC;
          vfx.spawnLightning(from.x, from.y, to.x, to.y, '#b8adff');
          from = to;
        }
      }
      emitFeedback(c, chain, endC.x, endC.y);
      checkCombatEnd(c);
    }
    uiTick.value++;
    return;
  }

  // The reticle at trigger time governs this shot. Recoil changes the next one.
  const focused = Boolean(c.tactical && aim.adsProgress > 0.55 && aim.focusProgress >= 0.85);
  const shared = isFirearm(c);
  const pellets = shared
    ? gun.sampleShot(screenAim, () => c.shotRandom())
    : spectrumShotPoints(screenAim, w, aim, juice, () => c.shotRandom(), c.isUnified);
  lastShot = { ...screenAim };
  applyRecoilImpulse(aim, w, juice, () => c.shotRandom(), c.isUnified);
  if (shared) {
    gun.shotFired();
    aim.vmKick = Math.min(48, w.recoilPitch * 1.4);
    if (!c.isUnified) cycleRemaining = manualCycleDelay(w.id);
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

  const fireOpts = {
    consumeResource: true,
    damageMult: draw === undefined ? 1 : 0.42 + 0.58 * draw,
    focused: draw === undefined ? focused : draw >= 1,
    hitObject: Boolean(crates.size || axes.size || propsHit.size),
  };
  let events: ArenaEvent[];
  if (c.isUnified) {
    const res = c.commitUnifiedRangedFire(w, pelletInputs, fireOpts);
    if (!res.fired) return;
    events = res.events;
    aim.fireCooldown = c.playerAction.fireCooldownMs / 1000;
  } else {
    const shotsBefore = c.stats.shotsFired;
    events = c.fireWeapon(w, pelletInputs, fireOpts);
    if (c.stats.shotsFired === shotsBefore) return;
  }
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
  aim.fireCooldown = 60 / w.rpm;
  aim.heat = Math.min(100, aim.heat + heatCost);
  if (aim.heat >= 100) aim.overheated = true;

  const vp = getViewport();
  const cam = getCam();
  const sa = gun.sight;
  const wp = screenToWorld(sa.x, sa.y, vp, cam);
  applyRecoilImpulse(aim, w, juice);

  const q = hitTestWorldAll(c, spriteBank, wp.x, wp.y, !!w.pierce, !juice.sway);
  if (!reducedMotion.matches) {
    const from = screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, cam);
    if (w.pierce) vfx.spawnRailBeam(from.x, from.y, wp.x, wp.y, .18);
    else vfx.spawnLightning(from.x, from.y, wp.x, wp.y, '#91deff', 3);
  }
  const damageMult = .75 + charge * .85;
  for (const material of impactMaterials(c, wp, q)) vfx.impact(wp.x, wp.y, material);
  if (q.prop) {
    emitFeedback(c, c.triggerProp(q.prop.prop.id, q.prop.x, q.prop.y - q.prop.size * 0.5), wp.x, wp.y);
  }
  const events = c.fireWeapon(
    w,
    q.hits.map((h) => ({ enemyUid: h.layout.enemy.uid, part: h.part, lx: h.lx, ly: h.ly, wx: wp.x, wy: wp.y })),
    { consumeResource: true, damageMult, hitObject: !!q.prop || q.bay !== undefined },
  );
  if (q.bay !== undefined) events.push(c.strikeBox(q.bay, Math.round(w.damage * damageMult)));
  emitFeedback(c, events, wp.x, wp.y);
  uiTick.value++;
  checkCombatEnd(c);
}

function checkCombatEnd(c: FpsArenaEngine): void {
  if (props.battle) {
    if (props.battle.more && c.corridor?.cleared && !c.outcome) c.outcome = 'victory';
    if (c.outcome && !pendingCompleteTimer) {
      pointer.release();
      releaseCombatInputs();
      pendingCompleteTimer = window.setTimeout(() => emit('settle'), 450);
    }
    return;
  }
  if ((realtime || (!props.drill && run.isExtractionMode)) && c.corridor?.cleared && !c.outcome) {
    c.outcome = 'victory';
  }
  if (presentation && c.outcome) {
    if (!roomResult.value) {
      pointer.release();
      releaseCombatInputs();
      roomResult.value = c.outcome === 'victory' ? '已通过房间' : '倒下';
    }
    return;
  }
  if (practiceRoom.value && (c.outcome === 'evacuated' || c.outcome === 'victory')) {
    pointer.release();
    roomResult.value = c.outcome === 'victory' ? '已通过房间'
      : '已撤退 · 残敌 ' + (c.buildBattleReport().remainingEnemies?.length ?? 0) + ' 人';
    return;
  }
  if (c.outcome && !pendingCompleteTimer) {
    // A drill that restarts automatically keeps the same stage and pointer lock.
    if (!props.drill || drillMode.value === PARTS_DRILL) pointer.release();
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
  mouseX = rect.width / 2;
  mouseY = rect.height / 2;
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
  if (!props.worldHeight) {
    worldSpriteCanvas.width = Math.max(160, Math.floor(rect.width));
    worldSpriteCanvas.height = Math.max(120, Math.floor(rect.height));
  }
}

// A fallen enemy is visual only, even during the delay before the combat report.
const fallAge = new Map<string, number>();
let lastSpatialFrame: FpsArenaEngine | undefined;
function lookSensitivity(w: FpsWeaponSpec) {
  const adsGain = w.optic === 'scope' ? .35 : w.id === 'm870_shotgun' ? .7 : .65;
  return LOOK_SENSITIVITY * (1 - (1 - adsGain) * aim.adsProgress);
}

function tickFrame(now: number): void {
  const frameDt = lastFrameTs > 0 ? Math.min(0.05, (now - lastFrameTs) / 1000) : 0.016;
  if (frameDt > 0.001) renderFpsSmooth = renderFpsSmooth * 0.85 + (1 / frameDt) * 0.15;
  lastFrameTs = now;
  const locked = !!currentCombat()?.interaction;
  // Result screens release the mouse while the last hit and fall finish playing.
  const rawDt = (!pointer.ready() && !currentCombat()?.outcome) || (locked && !currentCombat()?.paired) ? 0 : frameDt;
  if (impact && !pauseCaseOpen.value) impact.timer = Math.max(0, impact.timer - rawDt);
  if (damageArc && !pauseCaseOpen.value && (damageArc.timer -= rawDt) <= 0) damageArc = undefined;
  if (kickTimer > 0 && !pauseCaseOpen.value) kickTimer = Math.max(0, kickTimer - rawDt);
  if (!pauseCaseOpen.value) {
    const freeMs = meleeFeedback.advance(rawDt*1000);
    knifeSlashTimer = Math.max(0,knifeSlashTimer - freeMs/1000);
    const arena = currentCombat();
    if (!arena?.isUnified && meleeFeedback.queued && !meleeFeedback.weaponMs && arena && !arena.recoveringMelee) {
      const next = meleeFeedback.queued;
      meleeFeedback.queued = undefined;
      if (!arena.outcome && !locked && !arena.grabbedByUid && !arena.tactical?.guardHeld)
        performKnifeAttack(arena,next);
    }
  }
  const c = currentCombat();
  if (run.phase === 'combat' && c) {
    const w = c.activeWeapon;
    if(w.linkedPart==='scope'){
      w.adsSpeed=c.preAiming?13:8.6;
      if(weaponRaised(c))c.firstAimSpent=true;
    }
    const priorHeat = Math.round(aim.heat);
    const priorMana = Math.round(aim.mana);
    const noSway = c.isUnified ? true : !juice.sway;

    if (c.isUnified && !pauseCaseOpen.value && !waitingForMouse.value && !c.outcome) {
      const movedMouse = deltaX !== 0 || deltaY !== 0;
      const stepFrameMs = locked ? frameDt * 1000 : rawDt * 1000;
      const heldByBefore = c.grabbedByUid;
      let lookConsumed = false;
      let contactFrames: ReturnType<typeof computeWorldEnemies> | undefined;
      const frameRes = c.advanceFrame(stepFrameMs, {
        onBeforeTick: (_tick, dt) => {
          const curW = c.activeWeapon;
          const curLocked = !!c.interaction;
          const rmbActive = canRaise(c);
          if (!weaponRaised(c)) cancelTrigger();
          if (c.tactical) {
            if (!c.corridor) c.tactical.direction = direction();
            c.tactical.aiming = rmbActive;
          }
          const shifting = Boolean(c.corridor?.dodging || c.tactical?.dashRemaining);
          aim.strafing = !shifting && (c.corridor?.moved ?? Boolean(c.tactical?.moving));
          if (!curLocked) {
            const aimDt = c.rpgFocus.active && !c.paired ? dt / c.rpgFocus.worldScale : dt;
            const aimStep = stepFpsAim(
              aim,
              curW,
              juice,
              {
                mouseX: travelX,
                mouseY: travelY,
                mouseDown,
                rmbActive,
                shiftDown: breathDown && rmbActive,
                trigger: alternateDown ? 'alternate' : mouseDown ? 'primary' : 'released',
              },
              aimDt,
              getViewport(),
              {
                allowAds: true,
                aimActive: rmbActive,
                suspendFocus: shifting,
                allowPan: false,
                canHoldBreath: curW.optic === 'scope' || aim.adsProgress > 0.6,
                crouchProgress: c.tactical?.crouchProgress ?? 0,
                pauseReload: true,
              },
            );
            if (!aimStep.frozenByHitstop && aimStep.dt > 0) {
              if (curW.drawSeconds || curW.id === 'crossbow') uiTick.value++;
              if (
                curW.drawSeconds &&
                mouseDown &&
                weaponRaised(c) &&
                c.playerAction.fireCooldownMs <= 0 &&
                c.activeAmmo?.mag &&
                (c.activeItem?.durability ?? 1) > 0
              ) {
                c.drawTime += dt;
              }
              gun.clock += dt;
              if (c.corridor) {
                if (!lookConsumed) {
                  c.corridor.lookRelative(deltaX, deltaY, lookSensitivity(curW));
                  deltaX = deltaY = 0;
                  lookConsumed = true;
                }
                if (c.corridor.shelter && c.tactical) {
                  const below = c.corridor.shelter.height - 1.56 + 0.47 * c.tactical.crouchProgress;
                  c.corridor.pitch += Math.max(0, Math.min(1, below / 0.14)) * 19;
                }
                if (aim.adsProgress) gun.followRecoil(dt);
                else {
                  aim.camX = FPS_WORLD_W / 2;
                  aim.camY = FPS_WORLD_H / 2;
                }
              } else gun.followRecoil(dt);
              if (isFirearm(c)) gun.stepMotion(dt, aim.strafing || shifting);
              else gun.fatigue = Math.max(0, gun.fatigue - dt / 1.5);
            }
            if (weaponRaised(c) && aimStep.firedRailCharge >= 0.25) fireRailgun(c, aimStep.firedRailCharge);
            if (weaponRaised(c) && aimStep.firedMeteorCharge > 0.15 && aim.mana >= 28 && c.playerAction.fireCooldownMs <= 0) {
              const vp = getViewport();
              const lcam = getHitCam(c);
              const sa = gun.sight;
              const wp = screenToWorld(sa.x, sa.y, vp, lcam);
              const startW = screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, lcam);
              aim.mana -= 28;
              c.playerAction.commitRangedShot({ weaponId: curW.id, fireIntervalMs: 60000 / curW.rpm, cycleDelayMs: 0, simTimeMs: c.elapsedMs });
              applyRecoilImpulse(aim, curW, juice, () => c.shotRandom(), true);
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
            aim.beamActive = false;
            if (curW.id === 'helios_laser' && weaponRaised(c) && mouseDown && !aim.overheated) {
              aim.beamActive = true;
              aim.heat += dt * (alternateDown ? 42 : curW.heatPerShot ?? 25);
              if (aim.heat >= 100) {
                aim.heat = 100;
                aim.overheated = true;
              }
              aim.beamTickTimer -= dt;
              if (aim.beamTickTimer <= 0) {
                aim.beamTickTimer = 0.085;
                const sa = gun.sight;
                const wp = screenToWorld(sa.x, sa.y, getViewport(), getHitCam(c));
                const q = hitTestWorldAll(c, spriteBank, wp.x, wp.y, false, true);
                vfx.spawnSparks(wp.x, wp.y, 4, '#ffbc73');
                emitFeedback(
                  c,
                  c.fireWeapon(
                    curW,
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
            if (curW.id === 'frost_prism' && weaponRaised(c) && mouseDown && aim.mana > 3) {
              aim.beamActive = true;
              aim.mana = Math.max(0, aim.mana - dt * 14);
              aim.beamTickTimer -= dt;
              if (aim.beamTickTimer <= 0) {
                aim.beamTickTimer = 0.09;
                const sa = gun.sight;
                const wp = screenToWorld(sa.x, sa.y, getViewport(), getHitCam(c));
                const q = hitTestWorldAll(c, spriteBank, wp.x, wp.y, false, true);
                vfx.spawnSparks(wp.x, wp.y, 4, '#98eaff');
                emitFeedback(
                  c,
                  c.fireWeapon(
                    curW,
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
            if (curW.id === 'astral_wand' && weaponRaised(c) && lockedEnemyUids.length < 6) {
              lockScanCooldown -= dt;
              if (lockScanCooldown <= 0) {
                const sa = gun.sight;
                const wp = screenToWorld(sa.x, sa.y, getViewport(), getHitCam(c));
                const q = hitTestWorldAll(c, spriteBank, wp.x, wp.y, false, true);
                if (q.hits[0]) {
                  lockedEnemyUids.push(q.hits[0].layout.enemy.uid);
                  lockScanCooldown = 0.16;
                }
              }
            }
            if (mouseDown && curW.auto && c.playerAction.fireCooldownMs <= 0 && !c.playerAction.isReloading && !c.playerAction.isSwitching) {
              firePrimary();
            }
            const impacts = stepProjectiles(vfx.projectiles, dt, (id) => getWorldEnemyCenter(c, id, true));
            for (const ev of impacts) {
              const p = ev.projectile;
              vfx.spawnSparks(ev.x, ev.y, 12, p.type === 'icelance' ? '#98eaff' :
                p.type === 'missile' ? '#c4b5fd' : p.type === 'flashbang' ? '#fffad5' : '#ffbc73');
              if (p.type === 'flashbang') emitFeedback(c, [c.triggerFlashbang()], ev.x, ev.y);
              else if (p.type === 'grenade') emitFeedback(c, c.triggerAoeDamage(p.damage, { labelPrefix: '高爆', color: '#fbbf24' }), ev.x, ev.y);
              else if (p.type === 'fireball') emitFeedback(c, c.triggerAoeDamage(p.damage, { burn: true, labelPrefix: '烈焰', color: '#fb923c' }), ev.x, ev.y);
              else if (p.type === 'icelance') {
                const q = hitTestWorldAll(c, spriteBank, ev.x, ev.y, false, true);
                emitFeedback(c, c.fireWeapon(c.activeSpecs.frost_prism, q.hits.map((h) => ({ enemyUid: h.layout.enemy.uid, part: h.part, lx: h.lx, ly: h.ly, wx: ev.x, wy: ev.y })), { damageMult: 4.5, apOverride: true, shatter: true, chillAdd: 40 }), ev.x, ev.y);
              } else if (p.type === 'missile' && p.targetId) {
                emitFeedback(c, c.resolveAstralSalvo([p.targetId], p.damage), ev.x, ev.y);
              }
              checkCombatEnd(c);
              uiTick.value++;
            }
            if (
          !c.holstered &&
          w.id === 'crossbow' &&
          (c.activeAmmo?.mag ?? 0) === 0 &&
          c.canReload() &&
          !aim.reloading &&
          aim.fireCooldown <= 0.38 &&
          !c.tactical?.guardHeld &&
          !c.interaction &&
          !c.grabbedByUid
        ) {
          startReload();
        }
        if (props.drill && [1, 2, LAST_GUARD_DRILL].includes(drillMode.value) && c.enemies[0]) {
              c.enemies[0].attackIndex = drillMode.value === 2 ? 3 : (c.enemies[0].attackIndex ?? 0) % 2;
            }
            vfx.step(dt, dt);
          }
        },
        sampleMeleeAim: () => {
          const frames = c.meleeFeatures.preciseKnifeAim ? computeWorldEnemies(c, true) : undefined;
          // Hold the frame that was actually sampled, before knockback or a pose change.
          if (c.meleeDuel || fieldHud.value) contactFrames = frames;
          return frames ? stabAim(c, frames) : undefined;
        },
        onMeleeStrikeSettled: (action, evs, sample) => {
          handleUnifiedMeleeSettled(c, action, evs, sample, contactFrames);
          contactFrames = undefined;
        },
        onReloadCompleted: () => {
          aim.reloading = false;
          aim.reloadTimer = 0;
          uiTick.value++;
        },
        onSlotSwapped: () => {
          if (c.activeWeapon.paradigm === 'melee') rmbDown = false;
          uiTick.value++;
        },
        onRangedCycleBeat: (weaponId) => {
          if (weaponId === 'm870_shotgun') aim.vmPump = 1;
          if (weaponId === 'm24_sniper') aim.vmBolt = 1;
        },
        onBufferedRangedFire: () => {
          const before = c.stats.shotsFired;
          firePrimary();
          return c.stats.shotsFired > before;
        },
      });
      const actSnap = c.actionSnapshot();
      aim.reloading = actSnap.reloading;
      aim.reloadDuration = actSnap.reloadDurationMs > 0 ? actSnap.reloadDurationMs / 1000 : aim.reloadDuration;
      aim.reloadTimer = actSnap.reloadRemainingMs / 1000;
      aim.fireCooldown = actSnap.fireCooldownMs / 1000;
      if (!lookConsumed && c.corridor && !c.interaction && (deltaX !== 0 || deltaY !== 0)) {
        c.corridor.lookRelative(deltaX, deltaY, lookSensitivity(c.activeWeapon));
        deltaX = deltaY = 0;
      }
      partFocus?.update(c, spriteBank, getViewport(), getLogicCam(), frameDt, movedMouse);
      if (c.outcome || c.corridor?.cleared) checkCombatEnd(c);
      if (c.interaction) {
        releaseCombatInputs();
        if (!c.paired || impact?.kind !== 'hurt') impact = undefined;
      } else if (heldByBefore !== c.grabbedByUid) {
        releaseCombatInputs();
        interruptReload();
      }
      if (heldByBefore || c.grabbedByUid) uiTick.value++;
      const nonMeleeEvs = frameRes.events.filter((e) => !e.isQuickKnife);
      if (nonMeleeEvs.length > 0) {
        emitFeedback(c, nonMeleeEvs, FPS_WORLD_W / 2, FPS_WORLD_H / 2);
        uiTick.value++;
        checkCombatEnd(c);
      }
      if (priorHeat !== Math.round(aim.heat) || priorMana !== Math.round(aim.mana)) uiTick.value++;
    } else {
      const rmbActive = canRaise(c);
      if (!weaponRaised(c)) cancelTrigger();
      if (c.tactical) {
        if (!c.corridor) c.tactical.direction = direction();
        c.tactical.aiming = rmbActive;
      }
      const shifting = Boolean(c.corridor?.dodging || c.tactical?.dashRemaining);
      aim.strafing = !shifting && (c.corridor?.moved ?? Boolean(c.tactical?.moving));

      const cooldown = aim.fireCooldown;
      const aimStep = locked || waitingForMouse.value || pauseCaseOpen.value || c.outcome ? { dt: 0, frozenByHitstop: true, firedRailCharge: 0, firedMeteorCharge: 0, reloadCompleted: false, overheatedNow: false } : stepFpsAim(
        aim,
        w,
        juice,
        {
          // Preserve flick and focus penalties even when the reticle stays centred.
          mouseX: travelX, mouseY: travelY,
          mouseDown, rmbActive, shiftDown: breathDown && rmbActive,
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
        if(w.drawSeconds||w.id==='crossbow')uiTick.value++;
        if(w.drawSeconds&&mouseDown&&weaponRaised(c)&&aim.fireCooldown<=0&&c.activeAmmo?.mag&&(c.activeItem?.durability??1)>0)c.drawTime+=dt;
        gun.clock += dt;
        if (c.corridor) {
          c.corridor.lookRelative(deltaX, deltaY, lookSensitivity(w));
          deltaX = deltaY = 0;
          if (c.corridor.shelter && c.tactical) {
            // Lift the gaze a little when tucked directly against the front face.
            const below = c.corridor.shelter.height - 1.56 + .47*c.tactical.crouchProgress;
            c.corridor.pitch += Math.max(0,Math.min(1,below/.14))*19;
          }
          if (aim.adsProgress) {
            gun.followRecoil(dt);
          } else {
            aim.camX = FPS_WORLD_W / 2;
            aim.camY = FPS_WORLD_H / 2;
          }
        } else gun.followRecoil(dt);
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
      if (weaponRaised(c) && aimStep.firedMeteorCharge > 0.15 && aim.mana >= 28 && aim.fireCooldown <= 0) {
        const vp = getViewport();
        const cam = getCam();
        const sa = gun.sight;
        const wp = screenToWorld(sa.x, sa.y, vp, cam);
        const startW = screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, cam);
        aim.mana -= 28;
        aim.fireCooldown = 60 / w.rpm;
        applyRecoilImpulse(aim, w, juice);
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

      if (locked && !pauseCaseOpen.value && !waitingForMouse.value) {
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
            const sa = gun.sight;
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
            const sa = gun.sight;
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
              const sa = gun.sight;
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

        if (
          !c.holstered &&
          w.id === 'crossbow' &&
          (c.activeAmmo?.mag ?? 0) === 0 &&
          c.canReload() &&
          !aim.reloading &&
          aim.fireCooldown <= 0.38 &&
          !c.tactical?.guardHeld &&
          !c.interaction &&
          !c.grabbedByUid
        ) {
          startReload();
        }
        if (props.drill && [1, 2, LAST_GUARD_DRILL].includes(drillMode.value) && c.enemies[0]) {
          c.enemies[0].attackIndex = drillMode.value === 2 ? 3 : (c.enemies[0].attackIndex ?? 0) % 2;
        }
        const heldBy = c.grabbedByUid;
        const simEvents = c.step(dt, rawDt);
        if (c.outcome || c.corridor?.cleared) checkCombatEnd(c);
        if (c.interaction) {
          releaseCombatInputs();
          impact = undefined;
        } else if (heldBy !== c.grabbedByUid) {
          releaseCombatInputs();
          interruptReload();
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
    }

    if (timelinePanelOpen.value && now - lastTimelineRefreshMs >= 50) {
      lastTimelineRefreshMs = now;
      timelineData.value = buildTimelineData(c);
    }

    if (!locked && !c.interaction && !pauseCaseOpen.value) {
      for (const e of c.enemies) {
        if (e.hp <= 0) fallAge.set(e.uid, (fallAge.get(e.uid) ?? 0) + rawDt);
      }
    }
    const usePostFx = renderStyle.value !== 'realistic';

    const cv = fpsCanvasEl.value;
    if (c.meleeFeatures.fatigueGripPose) {
      const goal = c.meleeExhausted ? 1 : 0;
      const speed = rawDt / (goal ? .16 : .22);
      gripFatigue = reducedMotion.matches ? goal
        : gripFatigue + Math.max(-speed, Math.min(speed, goal - gripFatigue));
    }
    // The opaque practice menu covers the canvas. Warm up one WebGL frame
    // per new duel, then suspend it until capture. Let the final fall play.
    const spatialIdle = presentation?.duelScene && lastSpatialFrame === c && waitingForMouse.value &&
      (!c.outcome || c.enemies.every(e => e.hp > 0 || (fallAge.get(e.uid) ?? 0) > 1));
    if (cv && !spatialIdle) {
      if (presentation?.duelScene) lastSpatialFrame = c;
      // Rotate the complete frame together. Aiming neutralizes the effect before
      // firing, so it never enters movement, cover traces or inverse projection.
      const rotation = impactCamera.step(frameDt, now,
        reducedMotion.matches || rmbDown || weaponRaised(c) || pauseCaseOpen.value);
      if (c.paired && impact?.kind === 'hurt' && impact.timer > 0 && !reducedMotion.matches &&
          !canRaise(c) && !pauseCaseOpen.value) {
        const t = Math.min(1, (.32 - impact.timer) / .285);
        const side = impact.side === 'right' ? -1 : 1;
        rotation.roll += side * 5.2 * Math.sin(1.45 * Math.PI * t) * (1 - t);
      }
      const {yaw,pitch,roll} = rotation;
      const margin = c.meleeFeatures.directionalImpact ? Math.min(.09, .018 * Math.abs(yaw) + .012 * Math.abs(pitch) + .034 * Math.abs(roll)) : 0;
      const duelFrame = currentImpact(c, duelContact);
      const wings = fieldHud.value;
      const worldImpact = wings || barrelLab || duelFrame || presentation?.visorHud?.directionalImpact ? rotation : undefined;
      cv.style.transform = !worldImpact && impactCamera.trauma > 0
        ? (margin ? 'scale(' + (1 + margin) + ') ' : '') +
          'perspective(100vh) rotateX('+pitch+'deg) rotateY('+yaw+'deg) rotateZ('+roll+'deg)'
        : '';
      if (c.corridor) {
        drillHud.value = drillSnapshot(c);
        const industrial = props.industrial === true && !presentation && renderStyle.value === 'realistic';
        if (drillView?.industrial !== industrial && Object.values(corridorTextures).every(img => img.complete)) {
          drillView = new DrillView(corridorTextures, presentation?.surfaces, props.worldHeight, industrial);
        }
        if (rearCanvas.value) drillView?.drawRear(c.corridor, rearCanvas.value);
      }
      const vp = getViewport();
      const cam = getCam();
      const screenAim = gun.sight;
      const sightCam = presentation?.visorHud?.integratedSight ? getHitCam(c) : cam;
      const worldAim = screenToWorld(screenAim.x, screenAim.y, vp, sightCam);
      lastMuzzle = renderFpsCombatCanvas({
        canvas: cv,
        barrelLab,
        fieldHud: wings,
        fieldImpacts: wings && fieldContacts.length ? fieldImpacts(c) : undefined,
        duelImpact: duelImpact ? { frame: duelFrame } : undefined,
        worldImpact,
        reducedMotion: reducedMotion.matches,
        drillView,
        worldSpriteCanvas,
        worldHeight: props.worldHeight,
        restX: presentation?.restX,
        visorHud: presentation?.visorHud,
        visorHands: presentation?.visorHands,
        focusTarget: partFocus?.target,
        duelScene: presentation?.duelScene,
        defenseResult: meleeResult && meleeResult.until > c.elapsedMs ? meleeResult.text : undefined,
        paperFog: presentation ? 'rgb(' + presentation.surfaces.fog.join(',') + ')' : undefined,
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
        resource: c.corridor && c.activeSlot.kind === 'weapon' && !isFirearm(c) &&
          w.paradigm !== 'melee' ? activeAmmoReadout.value : undefined,
        firearm: isFirearm(c) && !c.tactical?.guardHeld && !c.grabbedByUid &&
          (!c.isUnified ? knifeSlashTimer <= 0 : !c.playerAction.isRecoveringMelee) && kickTimer <= 0 ? gun : undefined,
        viewmodelMode: visorMode.value ? 'visor' : 'legacy_hands',
        weaponIcon: visorMode.value ? resolveWeaponIconImage(w.id, w.name) : null,
        resolveItemIcon: visorMode.value ? resolveWeaponIconImage : undefined,
        switchNotice:
          visorMode.value && weaponSwitchBanner
            ? (() => {
                const rem =
                  1 - (switchClock() - weaponSwitchBanner.startMs) / weaponSwitchBanner.durationMs;
                if (rem <= 0) {
                  weaponSwitchBanner = null;
                  return undefined;
                }
                return {
                  label: weaponSwitchBanner.label,
                  hint: weaponSwitchBanner.hint,
                  accent: weaponSwitchBanner.accent,
                  remainingRatio: rem,
                };
              })()
            : undefined,
        worldAim,
        lastMuzzle,
        lockedEnemyUids,
        impact,
        damageArc,
        fallAge,
        kickTimer,
        knifeSlashTimer,
        reactions: meleeFeedback.reactions,
        wounds: meleeFeedback.wounds,
        fragments: meleeFeedback.fragments,
        meleePose: (() => {
          const snap = c.isUnified ? c.actionSnapshot() : null;
          const phase =
            snap &&
            (snap.phase === 'idle' ||
              snap.phase === 'lower' ||
              snap.phase === 'raise' ||
              snap.phase === 'windup' ||
              snap.phase === 'strike' ||
              snap.phase === 'recovery_locked' ||
              snap.phase === 'recovery_open')
              ? snap.phase
              : undefined;
          return {
            // The registered swing has its own recovery. Don't replay the
            // generic slash from the longer legacy timer after it finishes.
            remaining: duelContact ? 0 : knifeSlashTimer / meleeDuration,
            contact: swingContact,
            fatigue: gripFatigue,
            heavy: heavySwing,
            charging: !!c.meleeCharge,
            actionPhase: phase,
            phaseProgress: snap?.phaseProgress,
          };
        })(),
        fists: showFists(c) ? { hand: fistHand, missed: swingContact === 'miss' } : undefined,
        knifeThrustProgress: c.meleeCharge?.progress ?? 0,
      });
    }

  }
}

function tick(now: number): void {
  tickFrame(now);
  rafId = requestAnimationFrame(tick);
}

// ---------- UI Readouts ----------
const showFieldGuide = run.isExtractionMode && !presentation && !run.activePreset;
const openingSlot = computed(() => {
  void uiTick.value;
  return mouseMode.value === 'idle' ? currentCombat()?.activeSlotIndex : undefined;
});
// The reticle follows the same raise, cooldown and draw state as onMouseDown / onMouseUp.
// Never start a timer of our own or suggest a shot while another action is in progress.
const archeryGuide = computed(() => {
  void uiTick.value;
  const c = currentCombat();
  if ((!showFieldGuide && !trial.value) || run.stageIndex >= 2 || !c || c.outcome || c.interaction ||
      c.activeSlot.kind !== 'weapon' || c.activeItem?.durability === 0 ||
      c.tactical?.guardHeld || c.corridor?.dodging || knifeSlashTimer > 0 || kickTimer > 0) return;
  return archeryReadout(c, aim, weaponRaised(c), canRaise(c), archeryButtonHeld && !mouseDown);
});
const activeAmmoReadout = computed(() => {
  void uiTick.value;
  return ammoReadout(currentCombat(), aim, showFieldGuide);
});

const runPhase = computed(() => {
  void uiTick.value;
  return run.phase;
});
const runStageIndex = computed(() => {
  void uiTick.value;
  return run.stageIndex;
});
// Keep the deeper cycle, prologue, drills and optional F4 view on their own HUD.
const fieldHud = computed(() =>
  run.isExtractionMode && runStageIndex.value < run.extractionInterval &&
  !props.demoStage && !presentation && !lesson.value && !visorMode.value
    ? props.extractionHud
    : undefined,
);
const runSeed = computed(() => {
  void uiTick.value;
  return run.seed;
});
const runHp = computed(() => {
  void uiTick.value;
  return run.hp;
});
const runNextWave = computed(() => {
  void uiTick.value;
  return run.nextWave;
});
const runDrafts = computed(() => {
  void uiTick.value;
  return run.currentDrafts;
});
const showSupplyHints = computed(() => run.isExtractionMode && runStageIndex.value < 2);
const heldCondition = computed(() => {
  void uiTick.value;
  void caseRev.value;
  return weaponCondition(run);
});
const restHint = computed(() => {
  void uiTick.value;
  return restPreview(run);
});
const draftHints = computed(() => showSupplyHints.value
  ? runDrafts.value.map((draft) => draftPreview(run, draft))
  : []);
const runShopOffers = computed(() => {
  void uiTick.value;
  return run.currentShopOffers;
});
const runBarterCandidates = computed(() => {
  void uiTick.value;
  void caseRev.value;
  return run.listBarterCandidates();
});
const shopSelectedRequired = computed(() =>
  runShopOffers.value
    .filter((o) => !o.purchased && selectedShopOffers.value.includes(o.id))
    .reduce((s, o) => s + o.requiredValue, 0),
);
const shopSelectedOffered = computed(() =>
  runBarterCandidates.value
    .filter((c) => !c.protectedReason && selectedBarterPayments.value.includes(c.uid))
    .reduce((s, c) => s + c.value, 0),
);
const tradePreview = computed(() => {
  if (!showSupplyHints.value || !selectedShopOffers.value.length || !selectedBarterPayments.value.length) return;
  void caseRev.value;
  return barterPreview(run, selectedShopOffers.value, selectedBarterPayments.value);
});
const extractionPreview = computed(() => {
  void uiTick.value;
  void caseRev.value;
  const preview = run.previewExtraction();
  // Prep may have changed the stash since the title screen loaded.
  return { ...preview, ...planExtractionSettlement(preview.items, loadMetaProfile(profileStorage).stash.length) };
});
const runRoutes = computed(() => {
  void uiTick.value;
  if (!run.isExtractionMode) return run.currentRoutes;
  return run.currentRoutes.map((route) => {
    const recovery = run.planRecovery(route);
    return { ...route, healHp: recovery.hp - run.hp, repairKnife: recovery.knife - run.knife };
  });
});
const runActiveCombat = computed(() => {
  void uiTick.value;
  return run.activeCombat;
});
const lessonTip = computed(() => {
  if (!lesson.value) return '';
  // Use the live HUD snapshot so a warning also expires without an input event.
  void drillHud.value;
  const c = currentCombat();
  if (!c || c.outcome) return '';
  if (c.grabbedByUid) return '连续按 F 挣脱，不要停。';
  if (c.interaction) return '';
  if (c.getExecutionTarget()) return '敌人失衡，按 F 反踢。';
  if (c.getProneFinishTarget() && c.canFinish) return '目标倒地，按 F ' + c.proneFinish.label + '。';
  if (c.incomingAxes.length) return '飞斧来了，按住 E 蹲下，或开火击落。';
  if (c.stamina < 20) return '体力不足，退一步，等体力恢复。';
  if (c.activeSlot.kind === 'heal') return '按左键使用治疗物品，数字键切回武器。';
  if (c.activeWeapon.paradigm === 'melee') {
    if (c.tactical?.guardHeld) return c.unarmed ? '徒手格挡仍会受伤。闪光时按空格精防，再靠近按 F 反踢。' : '闪光时按空格精防，靠近按 F 反踢，倒地后再按 F 处决。';
    if (c.unarmed) return c.elapsedMs < 3000 && !c.corridor?.moved ? 'WASD 走近目标，Shift + 方向键闪避，Q 回正。' : '左键出拳，空格格挡。看准闪光精防，再按 F 反踢。';
    return '左键轻击，右键蓄力后松开重击。空格格挡，破势后按 F。';
  }
  if (aim.reloading) return '装填中，留出后退的空间。';
  if (!c.activeAmmo?.mag) return c.activeAmmo?.reserve ? (c.activeWeapon.id === 'crossbow' ? '正在自动上弦，可按空格格挡或切武器。' : '按 R 装填，再按住右键瞄准。') : '弹药用尽，数字键切近战，或按 V 切换空手。';
  if (c.activeWeapon.id === 'sls_pistol') return '右键举枪，准星收紧后左键点射。按 E 躲开扑抓。';
  return c.activeWeapon.id === 'crossbow' ? '右键瞄准，左键发射（自动上弦）。空格格挡或 E 躲飞斧。' : '右键瞄准，按住左键拉弓，松手放箭。近身按空格精防。';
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
const injuryReview = computed(() => {
  const last = latestRep.value;
  if (run.isExtractionMode && last && runSummary.value.extractionStatus === 'kia') {
    return lastInjuryReview(last.report.reactionSide.injuries);
  }
});

const hasShieldActive = computed(() => {
  void uiTick.value;
  void caseRev.value;
  return run.board.placed.some((i) => i.id === 'one_shot_shield');
});

const trialNames: Record<string, string> = {
  simple_knife: '匕首', sls_pistol: '手枪', crossbow: '弩', bow: '木弓',
};
const trialBelt = computed(() => {
  void uiTick.value;
  const c = currentCombat();
  if (!c?.meleeTrial) return [];
  return c.slots.map((slot, i) => {
    const spec = SURVIVAL_REPAIR_SPEC[slot.key];
    const item = c.board.placed.find(item => item.uid === slot.caseUid);
    const condition = spec ? item?.durability ?? spec.max : undefined;
    return { label: trialNames[slot.key] ?? slot.label, condition, active: !c.holstered && i === c.activeSlotIndex };
  });
});

function slotArt(key: string, label: string): string {
  return resolveSpectrumItemArt(key, label.replace(/\(9mm\)/gi, ''));
}

function onMouseMove(e: MouseEvent): void {
  if (currentCombat()?.interaction) return;
  if (!pointer.canLook(e) || pauseCaseOpen.value || currentCombat()?.outcome) return;
  deltaX += e.movementX;
  deltaY += e.movementY;
  travelX += e.movementX;
  travelY += e.movementY;
}

function onMouseDown(e: MouseEvent): void {
  if (run.phase !== 'combat' || pauseCaseOpen.value || !pointer.ready()) return;
  const c = currentCombat();
  if (!c || c.paused || c.outcome || c.grabbedByUid || c.interaction) return;
  if (e.button === 2) {
    const pendingIdx =
      c.isUnified && c.playerAction.isSwitching
        ? c.playerAction.active?.pendingSlotIndex
        : undefined;
    const targetSlot = pendingIdx !== undefined ? c.slots[pendingIdx] : c.activeSlot;
    const targetSpec = targetSlot?.weaponId ? c.activeSpecs[targetSlot.weaponId] : c.activeWeapon;
    if (targetSlot?.kind === 'weapon' && targetSpec?.paradigm === 'melee') {
      if (!c.isUnified || !c.playerAction.isSwitching) {
        meleeFeedback.queued = undefined;
        meleeResult = undefined;
        c.beginMeleeCharge();
          barrelLab?.track(c);
      }
      return;
    }
    rmbDown = true;
    return;
  }
  if (e.button !== 0) return;
  if (c.activeSlot.kind === 'heal' || c.activeWeapon.paradigm === 'melee') {
    firePrimary();
    return;
  }
  // A premature click must never turn into a queued burst when the gun rises.
  archeryButtonHeld = (showFieldGuide || trial.value) && (!!c.activeWeapon.drawSeconds || c.activeWeapon.id === 'crossbow');
  if (!weaponRaised(c)) return;
  if (e.shiftKey && c.activeWeapon.id === 'fire_tome') {
    alternateDown = true;
    return;
  }
  if (e.shiftKey && c.activeWeapon.id === 'frost_prism') {
    const cost = c.activeWeapon.manaCost ?? 14;
    if (aim.mana < cost || aim.fireCooldown > 0) return;
    aim.mana -= cost;
    aim.fireCooldown = 60 / c.activeWeapon.rpm;
    applyRecoilImpulse(aim, c.activeWeapon, juice);
    const vp = getViewport();
    const cam = getCam();
    const startW = screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, cam);
    const dot = gun.sight;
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
  if (e.button === 0) archeryButtonHeld = false;
  if (!pointer.ready()) return;
  if (e.button === 0) {
    const c=currentCombat();
    if(c?.activeWeapon.drawSeconds&&mouseDown&&weaponRaised(c))firePrimary(c.drawFraction);
    if(c)c.drawTime=0;
    mouseDown=alternateDown=false;
  }
  if (e.button === 2) {
    const c = currentCombat();
    if (c?.meleeCharge) {
      if (pointer.ready() && run.phase === 'combat' && !pauseCaseOpen.value) performKnifeAttack(c, 'thrust');
      else c.cancelMeleeCharge();
      return;
    }
    rmbDown = false;
    gun.resetStability();
    cancelTrigger();
  }
}

function onKeyDown(e: KeyboardEvent): void {
  if (run.phase !== 'combat') return;
  const c = currentCombat();
  if (!c || (c.outcome && !props.drill)) return;
  if (realtime && waitingForMouse.value) return;
  if (realtime && (['F3', 'F4', 'Tab', 'Escape'].includes(e.code) || (e.code === 'KeyX' && !c.paired?.focus))) {
    if (e.code === 'Escape' && mouseMode.value === 'drag') pointer.suspend();
    if (!waitingForMouse.value && e.code !== 'Escape') e.preventDefault();
    return;
  }
  if (e.repeat) return;
  if ((barrelLab || duelImpact) && !pauseCaseOpen.value && !e.altKey && !e.ctrlKey && !e.metaKey) {
    barrelLab?.track(c);
    if (e.code === 'KeyM') {
      e.preventDefault();
      togglePlaceholderSfx();
      return;
    }
    if (barrelLab?.key(e.code)) {
      e.preventDefault();
      barrelSettings.value = barrelLab.settings();
      return;
    }
  }
  if (e.code === 'F3' && !pauseCaseOpen.value) {
    e.preventDefault();
    toggleTimelinePanel();
    return;
  }
  if (e.code === 'F4' && !classicModeParam && !pauseCaseOpen.value) {
    e.preventDefault();
    toggleVisorMode();
    return;
  }
  if (
    (presentation || c.meleeTrial || isActionDrill.value || drillMode.value === RANGED_DRILL || drillMode.value === VISUAL_DRILL) &&
    e.code === 'KeyT' &&
    !pauseCaseOpen.value
  ) {
    startDrill(drillMode.value, drillMode.value === RANGED_DRILL ? rangedStationIdx.value : 0);
    return;
  }
  if (props.drill && drillMode.value === VISUAL_DRILL && e.code === 'KeyG' && !pauseCaseOpen.value) {
    const nextStyle = renderStyle.value === 'realistic' ? 'comic_ink' : 'realistic';
    setRenderStyle(nextStyle);
    return;
  }
  if (props.drill && drillMode.value === RANGED_DRILL && (e.code === 'KeyZ' || e.code === 'KeyX') && !pauseCaseOpen.value) {
    e.preventDefault();
    const step = e.code === 'KeyZ' ? -1 : 1;
    startDrill(RANGED_DRILL, rangedStationIdx.value + step);
    return;
  }
  if (e.code === 'Tab' || e.code === 'Escape') {
    e.preventDefault();
    if (e.code === 'Escape' && (pauseCaseOpen.value || waitingForMouse.value)) return;
    toggleTacticalPause();
    return;
  }
  if (pauseCaseOpen.value || !pointer.ready() || c.outcome) return;
  if (c.interaction && !c.canStruggle) return;
  if (yard && ['KeyZ','KeyX','KeyR','KeyT'].includes(e.code)) {
    e.preventDefault();
    const step = e.code === 'KeyZ' ? -1 : e.code === 'KeyX' ? 1 : 0;
    startDrill(YARD, (yard.index + step + STATIONS.length) % STATIONS.length, e.code !== 'KeyT');
    return;
  }
  if (
    visorMode.value &&
    e.code === 'KeyX' &&
    !yard &&
    drillMode.value !== RANGED_DRILL &&
    !c.interaction &&
    !c.grabbedByUid
  ) {
    e.preventDefault();
    c.toggleTacticalFocus();
    uiTick.value++;
    return;
  }
  if (c.corridor && !c.interaction && e.code === 'KeyQ') {
    deltaX = 0;
    c.corridor.yaw = 0;
    return;
  }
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
    if (c.corridor.dodging) {
      meleeFeedback.queued = undefined;
      cancelTrigger();
    }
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
    if (c.paired) {
      cancelTrigger();
      performKnifeAttack(c, 'light', true);
    } else if (c.meleeFeatures.manualHolsterOnly) {
      if (c.toggleHolster()) {
        resetWeaponInput();
        rmbDown = false;
        if (visorMode.value) {
          announceWeaponSwitch(
            c.unarmed ? '切换：空手架势' : `切回持械：${c.activeSlot.label}`,
            c.unarmed ? '左键出拳 · 再按 V 切回装备' : '已恢复当前武器操作',
            c.unarmed ? '#e2e8f0' : '#f59e0b',
          );
        }
        uiTick.value++;
      }
    } else {
      interruptReload();
      cancelTrigger();
      performKnifeAttack(c, 'light', true);
    }
  } else if (e.code === 'KeyE') {
    if (c.toggleCrouch()) {
      uiTick.value++;
    }
  } else if (e.key >= '1' && e.key <= '8') {
    if (partFocus && c.rpgFocus.active && e.key <= '4') partFocus.select(Number(e.key) - 1);
    else selectCombatSlot(Number(e.key) - 1);
  } else if (e.code === 'KeyR') {
    if (!barrelLab) sfx.play('reload');
    startReload();
  } else if (e.code === 'Space') {
    e.preventDefault();
    if (!c.isUnified && c.defenseLocked) return;
    cancelTrigger();
    // Interrupt immediately without resetting the weapon's mechanical fire interval.
    if (!c.defenseLocked) {
      interruptReload();
      gun.resetStability();
    }
    const ev = c.isUnified ? c.requestGuard() : c.triggerGuard();
    meleeFeedback.queued = undefined;
    if (c.tactical?.guardHeld) {
      meleeFeedback.cancel();
      meleeResult = undefined;
      knifeSlashTimer = 0;
    }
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
      interruptReload();
      if (ev.isProneFinish) {
        swingUnarmed = false;
        swingContact = 'enemy';
        knifeSlashTimer = meleeDuration = 0.22;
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
  if (!pointer.ready()) return;
  currentCombat()?.corridor?.key(e.code, false);
  held.delete(e.code);
  if (e.code === 'KeyC') breathDown = false;
  if (e.code === 'Space') currentCombat()?.releaseGuard();
  if (e.code === 'KeyX' && partFocus) {
    currentCombat()?.rpgFocus.deactivate();
    partFocus.reset();
  }
}

function releaseCombatInputs(): void {
  deltaX = deltaY = 0;
  archeryButtonHeld = false;
  meleeFeedback.cancel();
  const c = currentCombat();
  if (c?.paired) c.rpgFocus.deactivate();
  partFocus?.reset();
  if (c?.corridor && c.tactical) {
    c.corridor.release();
    c.corridor.moved = false;
    c.tactical.direction = c.tactical.dashRemaining = 0;
  }
  gun.resetStability();
  cancelTrigger();
  aim.adsProgress = aim.focusProgress = 0;
  aim.camX = FPS_WORLD_W / 2;
  aim.camY = FPS_WORLD_H / 2;
  rmbDown = false;
  held.clear();
  breathDown = false;
  c?.cancelMeleeCharge();
  if (c && barrelLab) {
    c.playerAction.clearBuffer(c.elapsedMs, 'release');
    if (c.playerAction.phase === 'windup') c.playerAction.interruptToIdle('release', c.elapsedMs);
    barrelLab.track(c);
    sfx.stopContact();
  }
  if (duelImpact && !c?.outcome) {
    duelContact = undefined;
    sfx.stopContact();
  }
  meleeResult = undefined;
  if(currentCombat()?.fieldEquipment)interruptReload();
  currentCombat()?.releaseGuard();
}

function toggleTacticalPause(): void {
  if (realtime) return;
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
  if (c.paused) {
    pointer.release();
    releaseCombatInputs();
  } else if (!c.outcome) void pointer.capture();
  uiTick.value++;
}

const debugHost = window as unknown as Record<string, unknown>;
const previousText = debugHost.render_game_to_text;
const previousAdvance = debugHost.advanceTime;
const enableTestHook = typeof __RUINALIKE_TEST_HOOK__ === 'undefined' || __RUINALIKE_TEST_HOOK__;

function preloadDefaultArt() {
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
    ...SPECTRUM_MELEE_ART,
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
  if (props.industrial && renderStyle.value === 'realistic') preloadIndustrialGear(spriteBank.images);
}

onMounted(() => {
  if (!presentation) preloadDefaultArt();
  if (barrelLab) {
    const { meleeArm, meleeFingers, pipe } = SPECTRUM_MELEE_ART;
    spriteBank.load({ meleeArm, meleeFingers, pipe });
  }
  if (visorMode.value) run.activeCombat?.setRpgCombatMode(true);
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => updateSizes());
    if (stageEl.value) resizeObserver.observe(stageEl.value);
  }
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  if (enableTestHook) {
    debugHost.__fpsRunDebug = () => {
      const kit = packView.value?.displayBoard() ?? run.board;
      const c = currentCombat();
      const rect = stageEl.value?.getBoundingClientRect();
      const vp = getViewport();
      const cam = getCam();
      const noSway = !juice.sway;
      const frames = c ? computeWorldEnemies(c, noSway) : [];
      const layouts = new Map(frames.map(l => [l.enemy.uid, l]));
      const preview = c?.activeWeapon.paradigm === 'melee' ? c.meleePreview(stabAim(c, frames)) : undefined;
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
          (!barrelLab || !!spriteBank.meleeGrip('pipe')) &&
          (presentation || (!!spriteBank.handsImage && !!spriteBank.handsScifiImage && !!spriteBank.handsArcaneImage)) &&
          Object.values(corridorTextures).every((texture) => texture.complete && texture.naturalWidth > 0),
        hp: c?.hp ?? run.hp,
        knife: c?.knife ?? run.knife,
        activePreset: run.activePreset,
        record: record.value,
        stagesCleared: run.reports.filter(s => s.report.outcome === 'victory').length,
        layout: run.phase === 'prep' ? kit.placed.map(({id,x,y,rotation})=>({id,x,y,rotation})) : undefined,
        dragging: packView.value?.dragging,
        pending: packView.value?.pending ?? [],
        bags: kit.bags,
        storage: kit.tray.map(({id,x,y,rotation})=>({id,x,y,rotation})),
        tray: kit.tray.map(i => ({ id: i.id, count: i.count ?? 1 })),
        ground: groundTray(kit).map(i => ({ id: i.id, count: i.count ?? 1 })),
        carryUsed: carryCellsUsed(kit),
        carryMax: carryCellsMax(kit),
        ammoInCase: boardAmmoSummary(kit),
        mutator: run.nextWave.mutator ?? null,
        renderStyle: renderStyle.value,
        ps1Tier: props.worldHeight ? props.worldHeight + 'p' : ps1Tier.value,
        resolution: [worldSpriteCanvas?.width, worldSpriteCanvas?.height],
        postFxActive: Boolean(fpsCanvasEl.value && renderStyle.value !== 'realistic'),
        industrial: drillView?.industrial ?? false,
        visorMode: visorMode.value,
        visorHud: c && !c.interaction ? presentation?.visorHud?.snapshot?.() : undefined,
        handPose: presentation?.visorHands?.pose,
        focusTarget: partFocus?.target,
        duelScene: presentation?.duelScene?.snapshot(),
        rpgCombatMode: c?.rpgCombatMode ?? false,
        tacticalFocusActive: c?.rpgFocus.active ?? false,
        tacticalFocus: c?.rpgFocus.value ?? 100,
        rpgCallouts: c?.rpgFocus.callouts ?? [],
        placedWeapons: kit.placed.filter((i) => {
          const d = kit.getDef(i);
          return d?.type === 'weapon' || i.id === 'combat_knife';
        }).length,
        links: kit.beltLinks().length,
        unlinkedCount: diagnoseCaseAttachments(kit).filter(d => d.status !== 'active').length,
        mode: run.mode,
        meta: metaState.value,
        extractionSettlement: extractionSettlement.value,
        shopOffers: run.currentShopOffers.map((o) => ({
          id: o.id,
          title: o.title,
          requiredValue: o.requiredValue,
          purchased: o.purchased,
        })),
        barterCandidates: run.listBarterCandidates().map((b) => ({
          uid: b.uid,
          id: b.id,
          value: b.value,
          protectedReason: b.protectedReason ?? null,
        })),
        draftOptions: run.currentDrafts.map((d) => ({ id: d.id, title: d.title })),
        routes: run.currentRoutes.map((r) => ({ id: r.id, title: r.title, sceneKey: r.sceneKey })),
        latestReport: run.latestReport,
        combat: c
          ? {
              outcome: c.outcome,
              interaction: c.interaction
                ? { kind: c.interaction.kind, ms: c.interaction.ms, finishKind: c.interaction.finish?.kind }
                : null,
              cover: c.corridor?.boxes.map(b=>[b.bay,c.corridor!.integrity(b.bay)]),
              impact, damageArc, drill: props.drill, room: c.room,
              mouseMode: mouseMode.value,
              lookSensitivity: lookSensitivity(c.activeWeapon),
              remainingEnemies: c.outcome === 'evacuated' ? c.buildBattleReport().remainingEnemies : undefined,
              movement: c.corridor ? drillSnapshot(c) : null,
              falling: [...fallAge.values()].filter(age => age < FALL_SECONDS).length,
              particles: vfx.particles.length, shells: vfx.shells.length,
              marker: aim.hitmarkerTimer > 0 && aim.hitmarkerType !== 'miss' ? aim.hitmarkerType : null,
              hp: c.hp,
              knife: c.knife,
              stamina: c.stamina,
              ...(c.paired && { hands: c.hands, kickCost: c.kickCost, kickReady: c.kickReady,
                parryCommitted: c.parryCommitted }),
              meleeCharge: c.meleeCharge,
              meleeWarning: c.meleeWarning,
              defenseLocked: c.defenseLocked,
              guardRecoveryMs: c.guardRecoveryMs,
              recoveringMelee: c.recoveringMelee,
              meleePercent:c.meleePercent,
              meleeTrial: c.meleeTrial,
              meleeFeatures: c.meleeFeatures,
              holstered: c.holstered,
              exhausted: c.meleeExhausted, gripFatigue,
              drawTime: c.drawTime,
              meleePart: preview?.part,
              meleeReady: preview?.ready,
              meleeObstacles: preview?.obstacles.map(o => o.key),
              meleeTargets: preview?.targets.map(({foe}) => foe.uid),
              fists: showFists(c),
              fistHand: showFists(c) && knifeSlashTimer > 0 ? fistHand : undefined,
              swingContact: knifeSlashTimer > 0 ? swingContact : undefined,
              kickTimer,
              knifeSlashTimer,
              meleeStopMs:meleeFeedback.weaponMs,
              buffered: c.isUnified ? c.actionSnapshot().buffered : meleeFeedback.queued,
              actionModel: c.actionModel,
              action: c.actionSnapshot(),
              clock: c.clockSnapshot(),
              timelineSummary: c.timelineSummary(),
              timelineEntries: c.timeline.entries.length,
              timelinePanelOpen: timelinePanelOpen.value,
              reacting:[...meleeFeedback.reactions.keys()],
              wounds: [...meleeFeedback.wounds.keys()],
              fragments: meleeFeedback.fragments.map(f => f.tool),
              grabbed: Boolean(c.grabbedByUid),
              struggle: c.struggleCount, struggleProgress: c.struggleProgress,
              struggleGoal: CORRIDOR_GRAB.goal,
              sfxEnabled: sfxEnabled.value,
              barrelLab: barrelLab?.snapshot(c, reducedMotion.matches),
              extractionImpacts: fieldHud.value ? fieldImpacts(c) : undefined,
              extractionHud: fieldHud.value?.snapshot?.(),
              duelImpact: currentImpact(c, duelContact),
              reloading: aim.reloading,
              backstepCooldown: c.tactical?.backstepCooldown ?? 0,
              slots: c.slots.map((s) => s.key),
              ammo: c.activeAmmo ? { ...c.activeAmmo } : null,
              ammoId: c.activeWeapon.caseAmmoId,
              cycleRemaining,
              heat: aim.heat,
              mana: aim.mana,
              fireCooldown: aim.fireCooldown,
              activeWeaponId: c.activeWeapon.id,
              hasLaser: Boolean(c.activeWeapon.hasLaser),
              view: 'first_person',
              reticle: weaponRaised(c) ? gun.sight : null,
              camera: cam,
              trauma:impactCamera.trauma,
              damageSide: damageArc?.side,
              firearm: isFirearm(c) ? { model: gun.model, pose: gun.gunPose, fatigue: gun.fatigue, amplitude: gun.amplitude, spread: gun.spread } : null,
              lastShot,
              draw:c.drawFraction, durability:c.activeItem?.durability,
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
                  distance: p.prop.distance,
                  x: rect ? rect.left + sp.x : sp.x,
                  y: rect ? rect.top + sp.y : sp.y,
                };
              }),
              incomingAxes: c.incomingAxes.length,
              axePoint: () => {
                if (!rect || !c.incomingAxes[0]) return;
                const axe = getAxeWorldState(c, c.incomingAxes[0], noSway);
                const sp = worldToScreen(axe.x, axe.y, vp, cam);
                return { x: rect.left + sp.x, y: rect.top + sp.y };
              },
              ...(realtime && { realtime: true, flightMs: c.incomingAxes.map(axe => axe.durationMs) }),
              ...(c.meleeDuel && { duel: true }),
              enemies: c.livingEnemies.map((e) => ({
                uid: e.uid,
                ...(c.meleeDuel && { whiffOpen: !!e.whiffOpen, slowMs: e.slowMs, actionId: e.attackActionId,
                  guard: duelGuardPhase(e), guardMs: e.duelGuard?.elapsedMs, reply: e.duelGuard?.reply }),
                ...(realtime && { id: e.spec.id, pose: layouts.get(e.uid)?.pose, restMs: e.restMs }),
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
                recoveryMs: e.recoveryMs ?? 0, grabMissMs: e.grabMissMs ?? 0,
                aiState: e.aiState ?? 'approach',
                executable: c.getExecutionTarget()?.uid === e.uid,
                proneFinishable: c.getProneFinishTarget()?.uid === e.uid,
                lane: e.lane,
                lanePosition: e.lanePosition,
                attack: e.chargeMs > 0 ? e.tacticalAttack : undefined,
                chargeMs: e.chargeMs,
                parryWindow: c.isEnemyInYellowWindow(e),
                counterWindowMs: e.counterWindowMs ?? 0,
                decals: e.decals.length,
                recentHitPart: e.recentHitPart,
              })),
              partAt: (x: number, y: number) => {
                if (!rect) return null;
                if (presentation?.duelScene) return presentation.duelScene.partAt(
                  (x - rect.left) / rect.width, (y - rect.top) / rect.height);
                const point = screenToWorld(x - rect.left, y - rect.top, vp, cam);
                return hitTestWorldAll(c, spriteBank, point.x, point.y, false, noSway).hits[0]?.part ?? null;
              },
              partPoint: (uid: string, part: Part) => {
                const l = layouts.get(uid);
                if (!l || !rect) return null;
                if (presentation?.duelScene) {
                  const p = presentation.duelScene.partPoint(part);
                  return { x: rect.left + rect.width * p.x, y: rect.top + rect.height * p.y };
                }
                const local = spriteBank.forEnemy(l.enemy.spec.id).getPartLocalCenter(l.sheet, l.pose, l.parts, part);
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
    debugHost.advanceTime = (ms: number, frameMs = 1000 / 60) => {
      cancelAnimationFrame(rafId);
      const step = Math.max(1, frameMs);
      let rem = Math.max(0, ms);
      while (rem > 1e-6) {
        const chunk = Math.min(step, rem);
        tickFrame(lastFrameTs + chunk);
        rem -= chunk;
      }
    };
  }
  if (props.drill) {
    const drill = new URLSearchParams(location.search).get('drill');
    const modes = new Map([
      ['melee', 1], ['grab', 2], ['loading', LOADING_DRILL], ['firearms', FIREARMS_DRILL],
      ['parts', PARTS_DRILL], ['last-guard', LAST_GUARD_DRILL],
      ['axe', 3], ['squad', 4], ['yard', YARD],
      ['duel', DUEL_DRILL], ['combo', COMBO_DRILL], ['crowd', CROWD_DRILL],
      ['ranged', RANGED_DRILL], ['visual', VISUAL_DRILL],
      ['action-melee', ACTION_MELEE_DRILL],
      ['action-ranged', ACTION_RANGED_DRILL],
      ['action-mixed', ACTION_MIXED_DRILL],
    ]);
    startDrill(location.pathname === '/melee-range' ? YARD : modes.get(drill ?? '') ?? 0);
  }
  if (lesson.value) startRunCombat();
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
  sfx.stopContact();
  if (pendingCompleteTimer) window.clearTimeout(pendingCompleteTimer);
  resizeObserver?.disconnect();
  window.removeEventListener('mouseup', onMouseUp);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  if (enableTestHook) {
    delete debugHost.__fpsRunDebug;
    if (previousText) debugHost.render_game_to_text = previousText;
    else delete debugHost.render_game_to_text;
    if (previousAdvance) debugHost.advanceTime = previousAdvance;
    else delete debugHost.advanceTime;
  }
});
</script>

<template>
  <div
    v-if="!presentation || runPhase !== 'prep'"
    class="fr-shell"
    :class="{ 'is-standalone': props.standalone }"
    :style="{ '--foam-bg': `url(${FOAM_BG})` }"
    data-testid="fps-run-lab"
  >
    <div v-if="activeDemoStage" class="fr-demo-bar" data-testid="demo-economy-bar">
      <button type="button" class="fr-style-chip" data-testid="demo-back-hub" @click="exitToTitle">← 返回 DEMO 检视台</button>
      <span class="fr-demo-sep">D5 经济与抉择检视：</span>
      <button
        type="button"
        class="fr-style-chip"
        :class="{ 'is-active': activeDemoStage === 'shop' }"
        data-testid="demo-eco-shop"
        @click="switchDemoEconomyStage('shop')"
      >
        黑市易物
      </button>
      <button
        type="button"
        class="fr-style-chip"
        :class="{ 'is-active': activeDemoStage === 'route' }"
        data-testid="demo-eco-route"
        @click="switchDemoEconomyStage('route')"
      >
        三路线与风险事件
      </button>
      <button
        type="button"
        class="fr-style-chip"
        :class="{ 'is-active': activeDemoStage === 'extract' }"
        data-testid="demo-eco-extract"
        @click="switchDemoEconomyStage('extract')"
      >
        五房撤离结算
      </button>
      <button type="button" class="fr-style-chip" @click="switchDemoEconomyStage(activeDemoStage)">重置本页</button>
    </div>
    <!-- ==================== PHASE 1: PREP ==================== -->
    <PrologueCheckpoint v-if="lesson && (atExit || runPhase === 'report' || runPhase === 'ended')"
      :lesson="lesson" :run="run" :replay="props.prologue === 'replay'"
      @retry="retryLesson" @advance="advanceLesson" @finish="finishLesson"
      @back="atExit = false" @exit="exitToTitle" />
    <FieldKit v-else-if="runPhase === 'prep'" ref="packView" :key="packKey"
      :profile-storage="profileStorage"
      :lesson="lesson?.index" :inherited="inherited" @retry="retryLesson"
      :run="run" :standalone="standalone" @start="startRunCombat"
      @preset="selectPreset" @seed="switchSeed" @exit="exitToTitle" @change="caseRev++"
      @meta-change="metaState = $event">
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
    </FieldKit>

    <!-- ==================== PHASE 2: COMBAT ==================== -->
    <section
      v-else-if="runPhase === 'combat' && runActiveCombat"
      ref="stageEl"
      class="fr-stage"
      :class="{ 'is-paused': pauseCaseOpen || mouseMode !== 'locked' }"
      data-testid="run-combat"
      @pointerdown="pointer.startDrag"
      @pointercancel="pointer.cancelDrag"
      @mousemove="onMouseMove"
      @mousedown.middle.prevent
      @mousedown="onMouseDown"
      @contextmenu.prevent
    >
      <div v-if="battle?.notices.length && !pauseCaseOpen" class="fr-intel" data-testid="fps-intel">
        <span v-for="note in battle.notices" :key="note">{{ note }}</span>
      </div>
      <canvas ref="fpsCanvasEl" class="fr-fps-canvas" />
      <BarrelPanel v-if="barrelSettings && !waitingForMouse && !pauseCaseOpen"
        :settings="barrelSettings" :pending="barrelLab?.pending" :sound="sfxEnabled" :reduced="reducedMotion.matches" />
      <slot v-if="presentation && !pauseCaseOpen" name="drill-overlay"
        :mode="mouseMode" :capture="pointer.capture" :result="roomResult" :lines="drillHud?.lines"
        :retry="() => { if (realtime) pointer.release(); startDrill(drillMode) }" :combat="runActiveCombat" />
      <CorridorLookHud v-if="drillHud && !pauseCaseOpen && !runActiveCombat.outcome && (!presentation || !waitingForMouse)"
        :custom-sight="!!runActiveCombat.paired || (trial && runActiveCombat.activeWeapon.paradigm === 'melee')"
        :yard="!!drillHud.yard" :mode="mouseMode" :yaw="drillHud.position.yaw" @capture="pointer.capture">
        <template v-if="trial" #briefing>
          <div class="fr-briefing fr-trial-intro" data-testid="trial-briefing">
            <small>近战试验　/　{{ drillMode === DUEL_DRILL ? '01　单挑' : drillMode === COMBO_DRILL ? '02　三敌' : '03　群战开线' }}</small>
            <h2>{{ drillMode === DUEL_DRILL ? '瞄准露出的部位' : drillMode === COMBO_DRILL ? '打散前排，射击投斧手' : '切刀刺中前排，换枪射击后排' }}</h2>
            <p v-if="drillMode === DUEL_DRILL">走近敌人。眼睛亮成金色双刃时，左键轻击，或按住右键蓄力后松开。橙色表示障碍挡刀。</p>
            <p v-else-if="drillMode === CROWD_DRILL">按数字键切刀，左键刺中前排。趁敌人暂缓合围，侧移换枪，右键瞄准后排。也可空格精防接 F 反踢。</p>
            <p v-else>近战命中后，按 A 或 D 侧移，切到手枪或弩。按住右键瞄准，左键射击。空格精防后按 F 反踢，能争取更长时间。</p>
            <b><span v-for="(item, i) in trialBelt" :key="i">{{ i + 1 }} {{ item.label }}</span></b>
            <p v-if="drillMode === CROWD_DRILL">V 切换空手与持械，左键出拳。初期小刀耐久 36。T 重练。</p>
            <p v-else>V 收起武器，左键出拳。按数字键重新装备。T 重练。</p>
          </div>
        </template>
        <template v-else-if="isActionDrill" #briefing>
          <div class="fr-briefing" data-testid="action-drill-briefing">
            <small>
              动作战斗验证 ·
              {{ drillMode === ACTION_MELEE_DRILL ? '单敌近战' : drillMode === ACTION_RANGED_DRILL ? '单敌远程' : '三敌混合遭遇' }}
            </small>
            <h2>{{ runActiveCombat.corridor ? (drillMode === ACTION_MELEE_DRILL ? ACTION_MELEE_SINGLE_WAVE.label : drillMode === ACTION_RANGED_DRILL ? ACTION_RANGED_SINGLE_WAVE.label : ACTION_MIXED_TRIO_WAVE.label) : '' }}</h2>
            <p>{{ drillMode === ACTION_MELEE_DRILL ? ACTION_MELEE_SINGLE_WAVE.desc : drillMode === ACTION_RANGED_DRILL ? ACTION_RANGED_SINGLE_WAVE.desc : ACTION_MIXED_TRIO_WAVE.desc }}</p>
            <b v-if="visorMode">右键瞄准扫描部位弱点 · X 战术专注(0.30×子弹时间) · 1–5 切武器 · 空格精防 · F 黑闪终结 · F4 对比旧手模 · T 重开</b>
            <b v-else>1–5 切武器 · V 切换空手 · 弩自动上弦 · 空格格挡/精防 · F 反踢处决 · 左手血条 / 右手体力 · T 重开</b>
          </div>
        </template>
        <template v-else-if="props.drill && drillMode === RANGED_DRILL" #briefing>
          <div class="fr-briefing" data-testid="ranged-demo-briefing">
            <small>D3 远程射击检视 · {{ RANGED_DEMO_STATIONS[rangedStationIdx].label }}</small>
            <h2>{{ RANGED_DEMO_STATIONS[rangedStationIdx].wave.label }}</h2>
            <p>{{ RANGED_DEMO_STATIONS[rangedStationIdx].tip }}</p>
            <b>数字键 1–5 切木弓 / 简易弩 / 手枪 / 霰弹 / 小刀 · Z/X 切靶 · T 重置 · Tab 返回检视台</b>
          </div>
        </template>
        <template v-else-if="props.drill && drillMode === VISUAL_DRILL" #briefing>
          <div class="fr-briefing" data-testid="visual-demo-briefing">
            <small>D6 画面与 HUD 检视 · {{ CORRIDOR_STYLE_LABELS[renderStyle] }}</small>
            <h2>工业走廊画风、姿态与预警可读性</h2>
            <p>按数字键 1–6 切全武器姿态，按 G 实时切换「工业写实 / 美漫描边」，观察武器遮挡、敌人预警与 HUD 排布。</p>
            <b>G 切画风 · 1–6 切武器 · T 重置 · Tab 暂停或返回检视台</b>
          </div>
        </template>
        <template v-else-if="lesson" #briefing>
          <div class="fr-briefing" data-testid="prologue-briefing">
            <small>{{ props.prologue === 'replay' ? '重温序章 · 不带出物资' : '剧情序章' }}　 /　0{{ lesson.index + 1 }}　—　05</small>
            <h2>{{ lesson.scene.wave.label }}</h2>
            <p>{{ lesson.scene.intro }}</p>
            <b>{{ lesson.scene.tip }}</b>
          </div>
        </template>
        <template v-if="showFieldGuide && showSupplyHints && !lesson" #controls>
          <ExtractionControls :combat="runActiveCombat" :opening-slot="openingSlot" @select="selectCombatSlot" />
        </template>
      </CorridorLookHud>
      <div v-if="lesson && lessonTip && !waitingForMouse && !pauseCaseOpen" class="fr-lesson-tip">
        <strong>序章　0{{ lesson.index + 1 }}</strong>{{ lessonTip }}
      </div>
      <MeleeYardHud v-if="drillHud?.yard && !pauseCaseOpen" :state="drillHud.yard" />
      <button
        v-if="!realtime && !classicModeParam && !pauseCaseOpen"
        type="button"
        class="fr-visor-toggle"
        :class="{ 'is-active': visorMode }"
        data-testid="visor-toggle-btn"
        @mousedown.stop
        @click.stop="toggleVisorMode"
      >
        {{ visorMode ? 'F4 战术目镜：开 (X 专注)' : 'F4 切换战术目镜' }}
      </button>
      <button
        v-if="!realtime && (isActionDrill || props.drill) && !pauseCaseOpen && !timelinePanelOpen"
        type="button"
        class="fr-timeline-toggle"
        data-testid="timeline-toggle-btn"
        @click.stop="toggleTimelinePanel"
      >
        F3 动作时间线
      </button>
      <ActionTimelinePanel
        v-if="timelinePanelOpen && timelineData && !pauseCaseOpen"
        :data="timelineData"
        @close="timelinePanelOpen = false"
      />
      <MovementHud v-if="!presentation && drillHud && !drillHud.yard && !pauseCaseOpen && !partsResult" v-bind="drillHud" combat :class="{ bounded: practiceRoom }" />
      <template v-if="!presentation && !drillHud?.yard && practiceRoom && (roomId || battle) && drillHud?.lines && !pauseCaseOpen && !partsResult">
        <aside class="room-plan" aria-label="房间俯视图">
          <strong>{{ roomId ? roomNames[roomId] : runNextWave.label }}</strong>
          <svg :viewBox="[-practiceRoom.halfWidth - .65, -drillHud.lines.mapTop,
            practiceRoom.halfWidth * 2 + 1.3, drillHud.lines.mapTop - drillHud.lines.mapBottom].join(' ')">
            <rect :x="-practiceRoom.halfWidth" :y="-drillHud.lines.mapTop"
              :width="2 * practiceRoom.halfWidth" :height="drillHud.lines.mapTop - drillHud.lines.mapBottom"
              fill="#102329" />
            <path v-for="x in [-practiceRoom.halfWidth, practiceRoom.halfWidth]" :key="x"
              :d="'M' + x + ' ' + -drillHud.lines.mapTop + 'V' + -drillHud.lines.mapBottom"
              stroke="#82b3b1" stroke-width=".13" />
            <rect :x="-practiceRoom.halfWidth" :y="-practiceRoom.backwardLimit - .1"
              :width="2 * practiceRoom.halfWidth" height=".2" :fill="drillHud.lines.sealed ? '#ff7559' : '#52ffd2'" />
            <rect :x="-practiceRoom.halfWidth" :y="-practiceRoom.forwardWall - .1"
              :width="2 * practiceRoom.halfWidth" height=".2" :fill="drillHud.lines.cleared ? '#52ffd2' : '#f9b266'" />
            <rect v-for="b in drillHud.boxes" :key="b.bay" :x="b.x - b.half" :y="-b.z - b.half"
              :width="2*b.half" :height="2*b.half" fill="#92a9ad" />
            <circle v-for="e in drillHud.enemies" :key="e.bay" :cx="e.x" :cy="-e.z" r=".32" fill="#ff5c5c" />
            <g :transform="'translate(' + drillHud.position.x + ' ' + -drillHud.position.z + ') rotate(' + drillHud.position.yaw + ')'">
              <path d="M0 -.68 L.53 .42 L0 .26 L-.53 .42Z" fill="white" stroke="#07191c" stroke-width=".1" />
            </g>
          </svg>
        </aside>
        <aside class="rear-feed" :class="{ sealed: drillHud.lines.sealed, ready: drillHud.lines.side }">
          <canvas ref="rearCanvas" width="320" height="112" />
          <div v-if="drillHud.lines.cleared" data-testid="departure">
            <span v-if="drillHud.lines.side">正在离开</span><span v-else>已清场 · 前后均可离开</span>
            <b v-if="drillHud.lines.side">{{ secondsLeft(LEAVE_MS - drillHud.lines.leaveMs) }} 秒</b>
          </div>
          <div v-else-if="drillHud.lines.sealed"><span>后墙 {{ drillHud.lines.rear.toFixed(1) }} m</span><b>出口封锁</b></div>
          <div v-else-if="drillHud.lines.side" data-testid="retreat">
            <span>{{ drillHud.lines.retreatPaused ? '撤退暂停' : '正在撤退' }}</span><b>{{ secondsLeft(RETREAT_MS - drillHud.lines.retreatMs) }} 秒</b>
          </div>
          <div v-else><span>撤退线 ↓ {{ drillHud.lines.rear.toFixed(1) }} m</span>
            <b>{{ drillHud.lines.retreatMs ? '进度回落' : '越线撤退' }}</b>
          </div>
          <i :style="{ transform: 'scaleX(' + drillHud.lines.progress + ')' }" />
          <div v-if="drillHud.lines.cleared && !drillHud.lines.side" class="line-distances">
            <span>↑ {{ drillHud.lines.front.toFixed(1) }} m</span><span>↓ {{ drillHud.lines.rear.toFixed(1) }} m</span>
          </div>
          <div v-else-if="drillHud.lines.pursuing" class="pursuit"><strong>狂暴追击</strong></div>
        </aside>
        <div v-if="!roomResult && !drillHud.lines.cleared && drillHud.lines.side === 'rear'"
          class="retreat-fx" :class="{ held: drillHud.lines.retreatPaused }" data-testid="retreat-fx">
          <div class="retreat-clock">
            <strong>{{ drillHud.lines.retreatPaused ? '撤退暂停' : '撤退' }}</strong>
            <span>剩余 {{ secondsLeft(RETREAT_MS - drillHud.lines.retreatMs) }} 秒</span>
            <i><b :style="{ transform: 'scaleX(' + drillHud.lines.progress + ')' }" /></i>
          </div>
        </div>
      </template>
      <template v-if="drillHud?.lines && practiceRoom && (roomId || trial || battle || presentation) && !pauseCaseOpen && !partsResult">
        <div v-if="!roomResult && !presentation?.hideResultHints && (drillHud.lines.guardBrokenMs || drillHud.lines.guardNeedsRelease)"
          class="guard-stagger" :class="{ 'paired-stagger': !!partFocus }" data-testid="guard-stagger">
          <strong v-if="drillHud.lines.guardBrokenMs">踉跄 · {{ secondsLeft(drillHud.lines.guardBrokenMs) }} 秒</strong>
          <span v-if="drillHud.lines.guardNeedsRelease">松开空格再按以防御</span>
        </div>
        <div v-if="!presentation && roomResult" class="exit-result" @mousedown.stop>
          <strong>{{ roomResult }}</strong>
          <button type="button" @click="startDrill(drillMode)">再练一次</button>
        </div>
      </template>
      <div v-if="!visorMode && !pauseCaseOpen && drillHud?.grabWarning" class="fr-duck" data-testid="grab-warning">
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
      <MeleeHud v-if="!visorMode && drillHud && !pauseCaseOpen && !waitingForMouse && !runActiveCombat.outcome && !grabHud"
        :state="drillHud.melee" />
      <div v-if="!visorMode && !pauseCaseOpen && !waitingForMouse && !grabHud && !drillHud?.grabWarning && archeryGuide"
        class="fr-archery" data-testid="archery-guide" :class="{ full: archeryGuide.progress === 1 }">
        <div v-if="archeryGuide.progress !== undefined" role="progressbar" :aria-label="archeryGuide.label"
          :aria-valuenow="Math.floor(archeryGuide.progress * 100)">
          <i :style="{ transform: 'scaleX(' + archeryGuide.progress + ')' }" />
        </div>
        <span>{{ archeryGuide.label }}</span>
      </div>
      <div v-if="trial && !pauseCaseOpen && !waitingForMouse && !runActiveCombat.outcome" class="fr-trial-belt"
        data-testid="trial-belt" aria-label="武器快捷键">
        <div v-if="runActiveCombat.unarmed && runActiveCombat.activeWeapon.paradigm === 'melee'" class="fr-unarmed">
          {{ runActiveCombat.holstered ? '已收起武器' : '武器已损坏' }}　左键出拳 · 徒手防御会扣血
        </div>
        <div class="fr-trial-keys">
          <span v-for="(item, i) in trialBelt" :key="i" :class="{ active: item.active, broken: item.condition === 0 }">
            <kbd>{{ i + 1 }}</kbd>{{ item.label }}
          </span>
          <span :class="{ active: runActiveCombat.holstered }"><kbd>V</kbd>徒手</span>
        </div>
      </div>
      <footer v-else-if="!visorMode && !trial && !pauseCaseOpen && !runActiveCombat.outcome" class="fr-bottom" :class="{ 'fr-between-wings': fieldHud }">
        <span><template v-if="!drillHud">生命 {{ runActiveCombat.hp }}</template>
          <span v-if="runActiveCombat.unarmed" class="fr-unarmed">{{ runActiveCombat.holstered ? '已收起武器（空手）' : runActiveCombat.blade ? '武器已损坏' : '赤手空拳' }} · 徒手防御会扣血</span>
          <template v-else-if="!drillHud && runActiveCombat.activeWeapon.paradigm !== 'melee'">{{ runActiveCombat.meleeName }} {{ runActiveCombat.knife }}</template>
        </span>
        <span v-if="runActiveCombat.unarmed && runActiveCombat.activeWeapon.paradigm === 'melee'">
          {{ runActiveCombat.meleeFeatures.manualHolsterOnly ? '左键出拳 · V 切换持械 · 空格防御' : '左键 / V 出拳 · 空格防御' }}
        </span>
        <span v-else-if="!fieldHud && !isFirearm(runActiveCombat) && (!drillHud || runActiveCombat.activeSlot.kind === 'heal')" class="fr-ammo-num" :class="{ 'is-empty': activeAmmoReadout.empty }">
          {{ runActiveCombat.activeSlot.label }}
          <strong>{{ activeAmmoReadout.main }}</strong><span>{{ activeAmmoReadout.sub }}</span>
        </span>
      </footer>
      <button v-if="!realtime && !pauseCaseOpen && (!runActiveCombat.outcome || drill) && (!presentation || !waitingForMouse)" class="fr-pause"
        @mousedown.stop @click="toggleTacticalPause">Tab 暂停</button>

      <div v-if="pauseCaseOpen" class="fr-modal-backdrop" @mousedown.stop>
        <div class="fr-modal" :class="{ 'fr-field-pause': showFieldGuide || trial, 'fr-trial-pause': trial }">
          <h3>战术暂停 · {{ presentation?.wave.label ?? (drill ? drillModes[drillMode] : runNextWave.label) }}</h3>
          <ExtractionControls v-if="showFieldGuide" :combat="runActiveCombat" />
          <p v-if="showFieldGuide" class="fr-essentials">
            WASD 移动，Shift + WASD 闪避。扑抓时按 E 蹲避，被抓后连按 F 挣脱。精防后按 F 反踢，靠近倒地敌人再按 F 处决。
          </p>
          <p v-if="trial" class="fr-essentials">
            {{ drillMode === CROWD_DRILL ? '1–5 切武器 · V 切换空手 · 左键开火/轻击 · 右键瞄准/蓄力 · 空格精防接 F 反踢 · T 重练' : '左键轻击 · 右键蓄力 · 空格精防后按 F 反踢 · V 切换空手 · 数字键取出 · T 重练' }}
          </p>
          <component :is="showFieldGuide || trial ? 'details' : 'div'" :class="showFieldGuide || trial ? 'fr-field-help' : 'fr-inline-help'">
            <summary v-if="showFieldGuide || trial">查看完整操作说明</summary>
            <p v-if="presentation" class="fr-desc">鼠标转头，Q 回正，G 切换精度，T 重开。数字键换武器。清场后越过前方或后方的线并停留 {{ LEAVE_MS / 1000 }} 秒。</p>
            <p v-else class="fr-desc">移动鼠标转头，准星固定在中央。举枪降低灵敏度，松开右键保持朝向。Q 回正，Esc 释放鼠标。超过 45° 时 WASD 随视角转向，已起步的闪避保持原方向。</p>
            <template v-if="trial">
              <p class="fr-desc">左键轻击，右键蓄力后松开重击。匕首只刺准星所指的部位，钢管与短斧最多扫中 2 人和 3 人。金色双刃表示能命中，橙色表示挡刀。</p>
              <p class="fr-desc">V 切换空手/持械，左键出拳。徒手防御仍会受伤。按数字键取出指定武器，T 重新练习。弩射击后自动上弦，木弓瞄准后按住左键拉弓，松开发射。</p>
              <p class="fr-desc">轻击需要 14、18、24 体力。手腕放低时先等体力恢复。空格可取消蓄力并防御，普通格挡需 20 体力，精防只需 5。</p>
            </template>
            <p v-else-if="runActiveCombat.unarmed" class="fr-desc">{{ runActiveCombat.meleeFeatures.manualHolsterOnly ? '左键出拳' : '左键或 V 交替出拳' }}，每拳消耗 12 体力。空格格挡消耗 20，精防消耗 5。徒手防御仍会受伤，精防后可靠近按 F 反踢。</p>
            <p v-if="runActiveCombat.fieldEquipment" class="fr-desc">弓按住左键蓄力，松开发射。弩射击后自动上弦。V 切换空手，空格格挡精防。数字键按本页顺序换装备。</p>
            <p v-if="!presentation" class="fr-desc">按住右键举枪，准星出现后按左键射击。松开右键取消。R 换弹，C 屏息，数字键切换装备。</p>
            <p v-if="!trial && !runActiveCombat.unarmed" class="fr-desc">{{ runActiveCombat.meleeFeatures.manualHolsterOnly ? '左键轻击，V 切换空手与持械' : '左键或 V 轻击' }}，右键蓄力松开重击。匕首、钢管、短斧分别可打 1、2、3 人，轻击耗 14、18、24，重击耗 24–36、30–45、36–54。金色刻度表示目标，橙色挡线表示障碍，断线表示暂不能出手。收招前段不能防闪，后段可举防或闪避。空格取消蓄力并举防，接招消耗 20，精防只需 5。体力每秒恢复 10。</p>
            <p class="fr-desc">WASD 行走，Shift + WASD 闪避，撞箱后按住方向绕行。E 蹲伏，F 踢开失衡敌人。靠近倒地目标再按 F 用近战武器处决{{ trial ? '，主动收起后需先取出武器' : '，徒手时踩踏' }}。红线标记最前排活敌，击退后可追击。</p>
            <p v-if="practiceRoom" class="fr-desc">普通格挡后踉跄 0.8 秒，松开空格再按才能恢复防御。蹲躲抓抱可让敌人原地硬直 1 秒，不能踢飞。被抓后撤退计时暂停，挣脱后继续。</p>
            <p class="fr-desc">精防后按敌人头顶的 F 踢开前方人群。扑抓只能按 E 蹲避，不能格挡或精防。被抓时快速连按 F 挣脱，停手后进度会回落，生命会持续减少。</p>
            <p v-if="!drill && !battle" class="fr-desc">举枪后按住左键给轨炮蓄力，松开左键发射。Shift + 左键使用冰矛、蓄力陨石或强化激光。星杖举起扫过敌人后按左键齐射。</p>
          </component>
          <span v-if="hasShieldActive">护盾就绪</span>
          <span v-if="runActiveCombat.mutator">{{ runActiveCombat.mutator.name }}</span>
          <div class="fr-top-actions" @mousedown.stop>
            <div v-if="drill" class="fr-style-pills">
              <button v-for="(name,i) in (presentation ? ['重新开始'] : drillModes)" :key="name" type="button" class="fr-style-chip"
                :data-testid="'drill-'+i" :class="{ 'is-active':drillMode===i, 'fr-trial-chip': trial && i >= DUEL_DRILL }"
                @click="startDrill(i)">{{ name }}</button>
              <button v-if="!trial || !props.standalone || props.fromDemoHub" class="fr-style-chip" @click="exitToTitle">{{ props.fromDemoHub ? '← 返回 DEMO 检视台' : '退出' }}</button>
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
              :class="{ 'is-active': !runActiveCombat.holstered && idx === runActiveCombat.activeSlotIndex }"
              @click="selectCombatSlot(idx)"
            >
              <svg v-if="!runActiveCombat.holstered && runActiveCombat.unarmed && (s.key === 'unarmed' || (s.caseUid && s.caseUid === runActiveCombat.blade?.uid))" class="fr-slot-art" viewBox="0 0 40 32" fill="#f9bc84" aria-hidden="true">
                <path d="M9 13V6q3-4 5 0v6H9m6 0V4q3-4 5 0v8zm6 0V5q3-4 5 0v7zm6 0V7q3-4 5 0v7h-5zM8 14h14q1 5-7 5v2q10 0 9-7h2v2h6l-3 9H13l-6-6zM13 26h16v4H13z" />
              </svg>
              <img v-else class="fr-slot-art" :src="(s.caseUid && runActiveCombat.board.getDef(s.weaponId??s.key)?.icon) || slotArt(s.weaponId ?? s.key, s.label)" alt="" />
              <kbd>{{ idx + 1 }}</kbd>
              <span class="fr-slot-label">{{ s.caseUid && s.caseUid === runActiveCombat.blade?.uid && runActiveCombat.unarmed && !runActiveCombat.holstered ? '双拳' : (trialBelt[idx]?.label ?? s.label.slice(0, 4)) }}</span>
              <em v-if="s.count !== undefined">{{ s.count }}</em>
              <em v-else-if="trialBelt[idx]?.condition !== undefined">耐 {{ trialBelt[idx].condition }}</em>
            </button>
          </div>
          <p v-if="!trial" class="fr-desc">暂停期间冻结战斗推进，不可排队攻击。</p>
          <div v-if="!trial || runActiveCombat.activeModLinks.length" class="fr-pill-list">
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
          <button v-if="lesson" type="button" class="fr-btn" data-testid="prologue-retry" @click="retryLesson">重试本段</button>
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
        <p v-if="run.milestoneNote" class="fr-sub" style="color: #fde68a; margin: 0 0 10px" data-testid="run-milestone-note">
          ★ {{ run.milestoneNote }}
        </p>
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
            <h2>{{ lesson ? '序章 · 警卫岗' : '第 ' + (runStageIndex + 1) + ' 战后' }} · 选择战利品</h2>
            <p class="fr-sub">
              生命 {{ runHp }}/{{ run.maxHp }}<template v-if="heldCondition"> · {{ heldCondition }}</template>
              · 选一件加入主背包，或放弃奖励休整
            </p>
          </div>
          <button type="button" class="fr-btn" data-testid="run-draft-skip" @click="skipDraft">
            休整（{{ restHint }}）
          </button>
        </header>
        <div class="fr-draft-grid">
          <div v-for="(dr, idx) in runDrafts" :key="dr.id" class="fr-card fr-draft-card" :class="`is-${dr.rarity}`">
            <img class="fr-draft-art" :src="resolveSpectrumItemArt(dr.itemId, dr.title)" alt="" />
            <div class="fr-draft-meta">
              <span class="fr-tag">{{ dr.tag }}</span>
              <small class="fr-dim">{{ draftHints[idx]?.shapeLabel ?? dr.shapeLabel }}</small>
            </div>
            <h3>{{ dr.title }}</h3>
            <p class="fr-desc">{{ dr.desc }}</p>
            <div v-if="draftHints[idx]" class="fr-draft-stock" :data-testid="'draft-stock-' + idx">
              <div>
                黑市整堆可抵 ◆{{ draftHints[idx].barterValue }}
                <template v-if="draftHints[idx].merged"> · 含合并前库存</template>
                <template v-if="draftHints[idx].protectedStack"> · 已排除受保护物品</template>
              </div>
              <div v-for="item in draftHints[idx].items" :key="item.id" class="fr-stock-row">
                <span>{{ item.name }} <b>+{{ item.count }}</b></span>
                <span>持有 {{ item.before }} → {{ item.before + item.count }}</span>
              </div>
              <p v-if="draftHints[idx].uses.length">
                下次整备用途 · {{ draftHints[idx].uses.join(' / ') }}
              </p>
            </div>
            <button
              type="button"
              class="fr-primary-btn"
              :data-testid="`run-draft-${idx}`"
              @click="pickDraft(dr.id)"
            >
              收入主背包
            </button>
          </div>
        </div>
      </div>
    </section>

      <!-- ==================== PHASE 4.5: HIGH-MARKUP BLACK MARKET BARTER SHOP ==================== -->
    <section v-else-if="runPhase === 'shop'" class="fr-center-panel" data-testid="run-shop">
      <div class="fr-report-wrap">
        <header class="fr-prep-head">
          <div>
            <h2>{{ lesson ? '序章 · 黑市换物' : '第 ' + (runStageIndex + 1) + ' 房后 · 黑市高溢价易物台' }}（以物易物 · 概不找零）</h2>
            <p v-if="lesson" class="fr-sub">先选补给，再勾选用于交换的物品。确认后才扣除，也可以保留物资直接离开。</p>
            <p v-else class="fr-sub">
              生命 {{ runHp }}/{{ run.maxHp }}<template v-if="heldCondition"> · {{ heldCondition }}</template> · 距撤离点还剩
              <b>{{ Math.max(1, run.extractionInterval - ((runStageIndex + 1) % run.extractionInterval)) }}</b>
              房 · 勾选背包高价值物品抵扣急需补给
            </p>
          </div>
          <button type="button" class="fr-primary-btn" data-testid="run-shop-leave" @click="proceedFromShop">
            {{ lesson ? '保留剩余物资 · 前往升降梯 →' : '离开黑市 · 选择下一房间 →' }}
          </button>
        </header>

        <div class="fr-shop-layout">
          <div class="fr-card">
            <h3>1. 勾选背包抵扣筹码（已选 ◆{{ shopSelectedOffered }}）</h3>
            <p class="fr-dim" style="margin: 0 0 8px; font-size: 11.5px">
              金色为纯占格高价值战利品；也可忍痛割让闲置武器或异形遗物换取眼下生机。
            </p>
            <div class="fr-barter-list">
              <button
                v-for="cand in runBarterCandidates"
                :key="cand.uid"
                type="button"
                class="fr-barter-item"
                :class="{
                  'is-selected': selectedBarterPayments.includes(cand.uid),
                  'is-contraband': cand.lootTier === 'contraband',
                  'is-disabled': !!cand.protectedReason,
                }"
                :disabled="!!cand.protectedReason"
                :data-testid="'barter-pay-' + cand.id"
                @click="toggleBarterPayment(cand.uid)"
              >
                <img class="fr-barter-icon" :src="resolveSpectrumItemArt(cand.id, cand.name)" alt="" />
                <div class="fr-barter-info">
                  <strong>
                    {{ cand.name }}
                    <span v-if="cand.count > 1">×{{ cand.count }}</span>
                  </strong>
                  <small>
                    {{ cand.zone === 'gear' ? '装备栏' : '主背包' }} · {{ cand.cells }}格
                    <template v-if="cand.lootTier === 'contraband'"> · 战利品</template>
                    <template v-if="cand.protectedReason"> · {{ cand.protectedReason }}</template>
                  </small>
                </div>
                <b class="fr-val-badge" :class="{ gold: cand.lootTier === 'contraband' }">◆{{ cand.value }}</b>
              </button>
            </div>
          </div>

          <div class="fr-card">
            <h3>2. 勾选急需高溢价补给（需抵扣 ◆{{ shopSelectedRequired }}）</h3>
            <p class="fr-dim" style="margin: 0 0 8px; font-size: 11.5px">
              按本房标价抵扣，差额不找零。可同时勾选多件补给凑单。
            </p>
            <div class="fr-offer-list">
              <button
                v-for="offer in runShopOffers"
                :key="offer.id"
                type="button"
                class="fr-offer-card"
                :class="{
                  'is-selected': selectedShopOffers.includes(offer.id),
                  'is-sold': offer.purchased,
                }"
                :disabled="offer.purchased"
                :data-testid="'shop-offer-' + offer.id"
                @click="toggleShopOffer(offer.id)"
              >
                <div class="fr-offer-top">
                  <span class="fr-tag">{{ offer.tag }} · {{ offer.markupRatio }}×溢价</span>
                  <b class="fr-price-tag">
                    {{ offer.purchased ? '已置换' : `要价 ◆${offer.requiredValue}` }}
                    <small v-if="!offer.purchased">（原值 ◆{{ offer.baseValue }}）</small>
                  </b>
                </div>
                <strong>{{ offer.title }}</strong>
                <p class="fr-desc" style="margin: 2px 0 0">{{ offer.desc }}</p>
              </button>
            </div>
          </div>
        </div>

        <footer class="fr-shop-bar">
          <div class="fr-shop-summary">
            <span>
              已选筹码 <b>◆{{ shopSelectedOffered }}</b> / 要价总额 <b>◆{{ shopSelectedRequired }}</b>
            </span>
            <div v-if="tradePreview?.changes" class="fr-trade-delta" data-testid="shop-net" aria-live="polite">
              <span>交易后</span>
              <span v-for="item in tradePreview.changes" :key="item.id">
                {{ item.name }}
                <b :class="{ loss: item.delta < 0 }">{{ item.delta > 0 ? '+' : '' }}{{ item.delta }}</b>
                （余{{ item.after }}）
              </span>
              <span v-for="(service, idx) in tradePreview.services" :key="idx">{{ service }}</span>
            </div>
            <small v-if="tradePreview?.error" class="fr-warn-text">{{ tradePreview.error }}</small>
            <small v-else-if="shopSelectedRequired > 0 && shopSelectedOffered > shopSelectedRequired" class="fr-warn-text">
              注意：黑市不找零，将吞没溢出差额 ◆{{ shopSelectedOffered - shopSelectedRequired }}（可再勾选一件补给凑单）
            </small>
            <small v-else-if="shopFeedback" class="fr-ok-text">{{ shopFeedback }}</small>
          </div>
          <button
            type="button"
            class="fr-primary-btn"
            data-testid="run-shop-confirm"
            :disabled="shopSelectedRequired <= 0 || shopSelectedOffered < shopSelectedRequired || !!tradePreview?.error"
            @click="confirmBarterTrade"
          >
            确认以物易物置换
          </button>
        </footer>
      </div>
    </section>

    <!-- ==================== PHASE 4.8: ROOM 5 / 10 EXTRACTION POINT ==================== -->
    <section v-else-if="runPhase === 'extract'" class="fr-center-panel" data-testid="run-extract">
      <div class="fr-report-wrap">
        <div class="fr-prep-head">
          <div>
            <h2>第 {{ runStageIndex + 1 }} 房升降梯已肃清 · 撤离点开启！</h2>
            <p class="fr-sub">
              当前生命 {{ runHp }}/{{ run.maxHp }}<template v-if="heldCondition"> · {{ heldCondition }}</template> · 当前撤离倍率
              <b>×{{ run.extractionMultiplier.toFixed(2) }}</b>
            </p>
          </div>
        </div>

        <div class="fr-card">
          <h3 data-testid="extraction-estimate">
            预估带出总值 ◆{{ extractionPreview.total }} · 配给 +◆{{ extractionPreview.pointsGained }} · 入仓 {{ extractionPreview.stashedItems.length }} 件
          </h3>
          <div class="fr-pill-list" style="margin-top: 8px">
            <span
              v-for="(item, idx) in extractionPreview.items"
              :key="idx"
              class="fr-pill"
              :class="{ 'is-gold': item.lootTier === 'contraband' }"
            >
              {{ item.name }}<template v-if="item.count > 1">×{{ item.count }}</template> · ◆{{ item.value }}
            </span>
          </div>
          <p class="fr-dim" style="margin: 10px 0 0; font-size: 12px">
            纯战利品直接变现。银鹰手枪和制式战术小刀各首件按估值的 35% 变现，额外件全额变现。其余物资入仓，仓满时自动变现。
          </p>
        </div>

        <div class="fr-route-grid">
          <div class="fr-card fr-extract-card is-safe">
            <span class="fr-tag">落袋为安 · 零风险入库</span>
            <h3>呼叫撤离升降梯（配给 +◆{{ extractionPreview.pointsGained }}）</h3>
            <p class="fr-desc">
              立即结束本轮封锁区行动，将全部战利品与缴获装备安全带回局外整备仓，升级永久特勤养成。
            </p>
            <button
              type="button"
              class="fr-primary-btn"
              data-testid="run-extract-now"
              @click="confirmExtractNow"
            >
              安全撤离并结算物资
            </button>
          </div>

          <div v-if="runStageIndex < run.totalStages - 1" class="fr-card fr-extract-card is-deep">
            <span class="fr-tag" style="background: rgba(239,68,68,0.2); color: #fca5a5">
              高风险高回报 · 深层封锁区
            </span>
            <h3>放弃撤离 · 深入第 {{ runStageIndex + 2 }}–{{ run.totalStages }} 房（估值 ×1.35）</h3>
            <p class="fr-desc">
              先前往黑市补给，再杀入下一周期 5 个深层房间！深层带出总估值提升至 1.35×，但若中途阵亡，除保险安全箱外的携带物将全部遗失！
            </p>
            <button
              type="button"
              class="fr-btn is-danger"
              data-testid="run-extract-deeper"
              @click="confirmPushDeeper"
            >
              放弃撤离 · 深入下一封锁区 →
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- ==================== PHASE 5: BRANCHING ROUTES ==================== -->
    <section v-else-if="runPhase === 'route'" class="fr-center-panel" data-testid="run-route">
      <div class="fr-report-wrap">
        <h2>
          {{
            run.isExtractionMode
              ? `前往第 ${runStageIndex + 2} 房 · 选择推进路线（距撤离点 ${Math.max(1, run.extractionInterval - ((runStageIndex + 1) % run.extractionInterval))} 房）`
              : runStageIndex === 0
                ? '第二战 · 选择路线'
                : '终战前 · 选择补给'
          }}
        </h2>
        <p class="fr-sub">生命 {{ runHp }}<template v-if="heldCondition"> · {{ heldCondition }}</template>　/　{{ latestRep?.draftTitle }}　/　选定后立即领取，进入下一战整备。</p>
        <div class="fr-route-grid" :class="{ 'is-three': runRoutes.length >= 3 }">
          <div v-for="(rt, idx) in runRoutes" :key="rt.id + '-' + idx" class="fr-card fr-route-card" :class="{ 'has-event': Boolean(rt.riskEvent) }">
            <img class="fr-route-img" :src="SPECTRUM_ROUTE_ART[rt.sceneKey]" alt="" />
            <div class="fr-draft-meta">
              <span class="fr-tag">{{ rt.tag }}</span>
              <small v-if="rt.mutator" class="fr-mutator-mini">{{ CORRIDOR_MUTATORS[rt.mutator].name }}</small>
            </div>
            <div v-if="rt.riskEvent" class="fr-risk-badge" :data-testid="`run-route-event-${idx}`">
              <strong>{{ rt.riskEvent.badge }}</strong>
              <span>{{ rt.riskEvent.desc }}</span>
            </div>
            <h3>{{ rt.title }}</h3>
            <p class="fr-desc">{{ rt.desc }}</p>
            <p class="fr-tradeoff">取舍代价：{{ rt.tradeoffNote }}</p>
            <ul class="fr-enemy-list">
              <li v-for="(rw, ri) in rt.rewards" :key="ri">
                <span>奖励</span><b>{{ rw.label }}</b>
              </li>
              <li v-if="rt.repairKnife"><span>修制式刀</span><b>+{{ rt.repairKnife }} 耐久</b></li>
              <li v-if="rt.repairMelee"><span>整修冷兵器</span><b>+{{ rt.repairMelee }} 耐久</b></li>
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
            <h2>
              {{
                runSummary.extractionStatus === 'deep_extracted'
                  ? '深层封锁区满载撤离成功！'
                  : runSummary.extractionStatus === 'extracted'
                    ? '升降梯安全撤离成功！'
                    : runSummary.outcome === 'victory'
                      ? '封锁线突破成功！'
                      : '行动阵亡 · 物资遗失'
              }}
            </h2>
            <p class="fr-desc">
              种子 #{{ runSummary.seed }}
              <template v-if="run.isExtractionMode"> · {{ getLockdownDef(runSummary.lockdownLevel).label }} · {{ getAgentContractDef(runSummary.contractId).name }}</template>
              · 已肃清 {{ runSummary.stagesCleared }} 房 · 最终 HP {{ runSummary.finalHp }}<template v-if="heldCondition"> · {{ heldCondition }}</template>
            </p>
          </div>
          <div class="fr-grade-badge" :class="`grade-${runSummary.grade}`">{{ runSummary.grade }}</div>
        </div>

        <aside v-if="injuryReview && latestRep" class="fr-injury" data-testid="run-injury-review">
          <h3>第 {{ latestRep.stageIndex + 1 }} 房 · 最后一次受伤</h3>
          <div>
            <span>{{ injuryReview.timeSec }} 秒</span>
            <strong>{{ injuryReview.source }} · {{ injuryReview.note }}</strong>
            <b>−{{ injuryReview.dmg }} HP</b>
          </div>
          <p v-if="injuryReview.tip"><b>下次试试</b>{{ injuryReview.tip }}</p>
        </aside>

        <div v-if="run.isExtractionMode" class="fr-card">
          <h3>
            {{
              runSummary.outcome === 'victory'
                ? `撤离物资结算（倍率 ×${runSummary.extractionMultiplier.toFixed(2)} · 总估值 ◆${runSummary.extractedValue}）`
                : `阵亡损毁报告（遗失物资估值 ◆${runSummary.lostValue}）`
            }}
          </h3>
          <p v-if="metaError" class="fr-sub" role="alert">{{ metaError }}</p>
          <p v-if="extractionSettlement && metaState.unlocked" class="fr-sub" style="color: #fde68a">
            本局入账配给点 <b>+◆{{ extractionSettlement.pointsGained }}</b> · 新存入局外仓库装备
            <b>{{ extractionSettlement.stashedCount }}</b> 件 · 当前局外配给余额
            <b>◆{{ metaState.supplyPoints }}</b>（仓库 {{ metaState.stash.length }} 件）
          </p>
          <div v-if="runSummary.outcome === 'victory' && runSummary.extractedItems.length" class="fr-pill-list" style="margin-top: 8px">
            <span
              v-for="(it, idx) in runSummary.extractedItems"
              :key="idx"
              class="fr-pill"
              :class="{ 'is-gold': it.lootTier === 'contraband' }"
            >
              {{ it.name }}<template v-if="it.count > 1">×{{ it.count }}</template> · ◆{{ it.value }}
            </span>
          </div>
          <div v-else-if="runSummary.rescuedItems.length" class="fr-pill-list" style="margin-top: 8px">
            <span v-for="(it, idx) in runSummary.rescuedItems" :key="idx" class="fr-pill is-gold">
              保险箱抢救：{{ it.name }} · ◆{{ it.value }}
            </span>
          </div>
          <p v-else-if="runSummary.outcome !== 'victory'" class="fr-dim" style="margin: 6px 0 0; font-size: 12px">
            本次携带的战利品与装备未能带出。
            <template v-if="!metaState.unlocked">首次成功撤离后解锁局外仓库与养成。</template>
            <template v-else-if="!metaState.upgrades.safePocketTier">可在下方用局外配给点升级保险箱。</template>
          </p>

          <p v-if="runSummary.outcome === 'victory' && extractionSettlement && metaState.unlocked" class="fr-next-kit">
            下一局在首房整备时打开「局外仓」带上战利品，出发时才扣除库存。
          </p>
          <div v-if="metaState.unlocked" class="fr-meta-inline">
            <div v-for="up in META_UPGRADE_DEFS" :key="up.key" class="fr-meta-chip-card">
              <div>
                <strong>{{ up.title }} Lv.{{ metaState.upgrades[up.key] }}/{{ up.costs.length }}</strong>
                <small>{{ up.tiers[metaState.upgrades[up.key]] }}</small>
              </div>
              <button
                type="button"
                class="fr-btn"
                :disabled="
                  metaState.upgrades[up.key] >= up.costs.length ||
                  metaState.supplyPoints < up.costs[metaState.upgrades[up.key]]
                "
                :data-testid="'end-upgrade-' + up.key"
                @click="buyUpgradeAtEnd(up.key)"
              >
                {{
                  metaState.upgrades[up.key] >= up.costs.length
                    ? '已满级'
                    : `升级 ◆${up.costs[metaState.upgrades[up.key]]}`
                }}
              </button>
            </div>
          </div>
        </div>

        <div class="fr-card">
          <h3>行动战斗统计</h3>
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
        <div class="fr-end-actions" :class="{ 'is-extraction': run.isExtractionMode }">
          <button v-if="showFieldGuide && runSummary.extractionStatus === 'kia'" type="button"
            class="fr-btn" data-testid="run-retry-starter" @click="retryWithStarter">
            同种子弓刀再战
          </button>
          <button type="button" class="fr-primary-btn" data-testid="run-restart" @click="restartWholeRun(runSummary.seed)">
            {{ run.isExtractionMode ? '同种子重新整备' : '同种子换流派重开' }}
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
.bounded :deep(.radar) { display: none; }
.room-plan, .rear-feed {
  position: absolute; background: #061318dc; color: #d7eeec; border: 1px solid #9fe1dd65;
  pointer-events: none; font-size: clamp(11px, 1vw, 14px); font-variant-numeric: tabular-nums;
}
.room-plan {
  top: calc(clamp(16px, 3vw, 40px) + 39px); left: clamp(16px, 3vw, 40px);
  width: min(10vw, 140px); height: min(36vh, 264px, 29vw); display: flex; flex-direction: column;
  text-align: center; padding: 6px; box-sizing: border-box; gap: 4px;
}
.room-plan svg { width: 100%; min-height: 0; flex: 1; }
.rear-feed {
  top: clamp(40px, 6vh, 64px); right: clamp(16px, 3vw, 40px); width: clamp(182px, 18vw, 290px);
  --signal: #6fffe0; border-color: color-mix(in srgb, var(--signal) 60%, transparent);
}
.rear-feed.sealed { --signal: #ff997a; }
.rear-feed.ready { box-shadow: 0 0 14px #56f9d555; border-color: var(--signal); }
.rear-feed canvas { display: block; width: 100%; }
.rear-feed div { display: flex; justify-content: space-between; padding: 5px 10px; }
.rear-feed b { color: var(--signal); }
.rear-feed .line-distances { color: #86fadd; padding-top: 0; }
.rear-feed .pursuit { border-top: 1px solid #fba442; background: #7d211c; color: #fff; justify-content: center; letter-spacing: .18em; }
.rear-feed i { display: block; height: 4px; transform-origin: left; background: var(--signal); }
.retreat-fx {
  --tint: 71 255 215;
  position: absolute; inset: 0; pointer-events: none; color: rgb(var(--tint));
  box-shadow: inset 0 0 3vw rgb(var(--tint) / .32);
}
.retreat-fx.held { --tint: 255 175 94; }
.retreat-fx::before {
  content: ''; position: absolute; inset: 0;
  background: radial-gradient(ellipse at center, transparent 40%, rgb(var(--tint) / .09) 65%, rgb(var(--tint) / .43));
}
@media (prefers-reduced-motion: no-preference) {
  .retreat-fx:not(.held)::before { animation: retreat-breathe 1.1s ease-in-out infinite alternate; }
  @keyframes retreat-breathe { to { opacity: .52; } }
}
.retreat-clock {
  position: absolute; left: 50%; top: 56%; transform: translateX(-50%);
  display: grid; justify-items: center; gap: 4px; padding: .45em 2.8em;
  background: linear-gradient(90deg, transparent, #031414d9 28% 72%, transparent);
  font-size: clamp(13px, 2.2vh, 20px); font-variant-numeric: tabular-nums;
  text-shadow: 0 2px 5px #000;
}
.retreat-clock strong { font-size: 2em; line-height: 1.1; letter-spacing: .18em; padding-left: .18em; }
.retreat-clock span { color: white; font-weight: 600; }
.retreat-clock i { width: 9em; height: 4px; background: #ffffff38; }
.retreat-clock b { display: block; height: 100%; background: currentColor; transform-origin: left; }
.guard-stagger {
  position: absolute; left: 50%; bottom: 15%; transform: translateX(-50%);
  display: flex; gap: 12px; color: #ffbc86; background: #270f08ee;
  border-left: 3px solid #ff754a; padding: 6px 12px; pointer-events: none;
  font-size: clamp(12px, 1.3vw, 18px); font-variant-numeric: tabular-nums;
}
.guard-stagger.paired-stagger { bottom: 6%; white-space: nowrap; }
.exit-result {
  position: absolute; inset: 0; z-index: 6; background: #051317d9; display: grid; place-content: center;
  text-align: center; gap: 20px; font-size: 24px; color: #aaffec; cursor: default;
}
.exit-result button { padding: 10px; background: #aaffec; color: #072529; cursor: pointer; border: none; }
.fr-intel {
  position: absolute; top: 3%; left: 50%; transform: translateX(-50%); z-index: 5;
  display: grid; gap: 4px; text-align: center; padding: 7px 14px;
  background: #071719da; border-bottom: 2px solid #72ebcb; color: #c6ffeb;
  font-size: clamp(12px, 1.2vw, 18px); pointer-events: none;
}
.fr-shell {
  width: 100%;
  height: 100%;
  background: radial-gradient(circle at top, #121826 0%, #05070b 70%);
  color: #e2e8f0;
  font-family: 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  overflow: hidden;
}
.fr-briefing {
  width: min(480px, 72vw); text-align: left; margin-bottom: 20px; line-height: 1.65;
}
.fr-briefing small { color: #7ee6d3; letter-spacing: .14em; font-weight: 700; }
.fr-briefing h2 { font-size: clamp(20px, 3vw, 30px); margin: 6px 0; }
.fr-briefing p { font-size: 14px; color: #c3d4d7; margin: 6px 0 15px; }
.fr-briefing b { display: block; padding: 9px 12px; color: #ffdb98; border-left: 3px solid #de9a3e; background: #f5bc5312; font-size: 14px; }
.fr-trial-intro p:last-child { margin: 12px 0 0; }
.fr-trial-intro b { display: grid; grid-template-columns: repeat(3, 1fr); line-height: 1.9; word-spacing: .35em; }
.fr-trial-belt {
  position: absolute; bottom: 2.8%; left: 2.8%; pointer-events: none;
  color: #cedbdc; font-size: clamp(11px, 1vw, 15px); text-shadow: 0 1px 3px #000;
}
.fr-trial-belt .fr-unarmed { display: inline-block; padding: 4px 8px; background: #041015da; }
.fr-trial-keys { display: flex; align-items: center; background: #031014ce; border-bottom: 1px solid #8bafaf68; }
.fr-trial-keys span { display: flex; align-items: center; padding: .54em .65em; gap: .38em; }
.fr-trial-keys kbd { color: #91b2b8; font: bold 1em monospace; }
.fr-trial-keys span:nth-child(4), .fr-trial-keys span:last-child { border-left: 1px solid #8bafaf69; }
.fr-trial-keys .active { background: #96611755; box-shadow: inset 0 -2px #ffd374; }
.fr-trial-keys .active, .fr-trial-keys .active kbd { color: #ffe4a7; }
.fr-trial-keys .broken { color: #ff8f7a; text-decoration: line-through; }
@media (max-width: 840px) {
  .fr-trial-keys span { padding: .45em .4em; gap: .25em; }
}
.fr-lesson-tip {
  position: absolute; top: calc(6% + 72px); left: 50%; transform: translateX(-50%); z-index: 4;
  background: #04151be6; padding: 6px 12px; text-align: center; color: #eff8fd;
  font-size: clamp(12px, 1.05vw, 16px); width: max-content; max-width: 62%;
  pointer-events: none; border-bottom: 1px solid #e5b66d80;
}
.fr-lesson-tip strong { color: #ffc776; margin-right: 12px; }
.fr-visor-toggle {
  position: absolute;
  top: 10px;
  right: 132px;
  z-index: 28;
  background: rgba(7, 11, 18, 0.82);
  border: 1px solid rgba(148, 163, 184, 0.42);
  color: #cbd5e1;
  border-radius: 5px;
  padding: 4px 9px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  cursor: pointer;
}
.fr-visor-toggle.is-active {
  background: rgba(8, 34, 52, 0.88);
  border-color: #38bdf8;
  color: #7dd3fc;
}
.fr-visor-toggle:hover {
  border-color: #fbbf24;
  color: #fde68a;
}
.fr-timeline-toggle {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 28;
  background: rgba(7, 11, 18, 0.78);
  border: 1px solid rgba(56, 189, 248, 0.45);
  color: #bae6fd;
  border-radius: 5px;
  padding: 4px 8px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  cursor: pointer;
}
.fr-timeline-toggle:hover {
  border-color: #fbbf24;
  color: #fde68a;
}
.fr-prep-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}
.fr-prep-head h2 { margin: 0; font-size: 16px; color: #fbbf24; }
.fr-sub { margin: 2px 0 0; font-size: 12px; color: #94a3b8; }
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
.fr-stage-line {
  display: grid; grid-template-columns: 1.2fr 2fr .55fr 1fr;
  gap: 10px; padding: 10px 0; font-size: 12px; color: #cbd5e1;
  border-top: 1px solid #334155;
}
.fr-stage-line strong { color: #fcd34d; text-align: right; }
.fr-primary-btn:disabled { opacity: .55; cursor: not-allowed; }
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
.fr-archery {
  position: absolute;
  left: 50%;
  top: calc(50% + clamp(54px, 10vh, 82px));
  transform: translateX(-50%);
  color: #b9fff0;
  pointer-events: none;
  text-align: center;
  font-size: 13px;
  font-weight: 600;
  text-shadow: 0 1px 2px #000;
}
.fr-archery > div {
  width: 110px;
  height: 4px;
  background: #0b1a22d9;
  box-shadow: 0 0 0 1px #0b1a22, 0 0 0 2px #ddfff955;
  margin: 0 auto 5px;
}
.fr-archery i { display: block; height: 100%; background: currentColor; }
.fr-archery span { background: #06161fd6; padding: 2px 7px; border-radius: 3px; }
.fr-archery.full { color: #ffcf74; }
.fr-archery.full i { box-shadow: 0 0 7px #ffba4d; }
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
.fr-between-wings {
  left: 30%;
  right: 30%;
  display: grid;
  gap: 3px;
  font-size: clamp(11px, 1.1vw, 14px);
  justify-content: center;
  text-align: center;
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
.fr-inline-help { display: contents; }
.fr-field-pause h3, .fr-field-pause .shortcuts, .fr-essentials { margin: 0; }
.fr-essentials, .fr-field-help .fr-desc { font-size: 13px; line-height: 1.6; color: #cbd5e1; }
.fr-field-help summary { color: #fcd34d; cursor: pointer; font-size: 13px; }
.fr-field-help[open] summary { margin-bottom: 8px; }
.fr-trial-pause { width: min(646px, 94%); background: #07151bf5; border-color: #72959780; border-radius: 4px; }
.fr-trial-pause > * { flex-shrink: 0; }
.fr-trial-pause .fr-trial-chip { order: -1; font-weight: 700; }
.fr-trial-pause .fr-style-chip { padding: 4px 8px; font-size: 12px; }
.fr-trial-pause .fr-belt { display: grid; grid-template-columns: repeat(6, 1fr); }
.fr-trial-pause .fr-slot { width: 100%; }
@media (max-height: 680px) {
  .fr-field-pause { gap: 6px; padding: 12px; max-height: 96%; }
}
.fr-center-panel { width: 100%; height: 100%; display: grid; place-items: center; padding: 16px; box-sizing: border-box; overflow: auto; }
.fr-report-wrap { width: min(920px, 100%); display: flex; flex-direction: column; gap: 12px; }
.fr-report-wrap h2 { margin: 0; color: #fbbf24; font-size: 20px; }
.fr-report-grid, .fr-route-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.fr-demo-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 14px; background: rgba(15, 23, 42, 0.94); border-bottom: 1px solid rgba(251, 191, 36, 0.35); z-index: 40; }
.fr-demo-sep { font-size: 12px; color: #fbbf24; font-weight: 600; margin-left: 4px; }
.fr-route-grid.is-three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.fr-route-card.has-event { border-color: rgba(251, 191, 36, 0.55); box-shadow: inset 0 0 0 1px rgba(251, 191, 36, 0.18); }
.fr-risk-badge { display: flex; flex-direction: column; gap: 2px; padding: 6px 8px; border-radius: 6px; background: rgba(245, 158, 11, 0.14); border: 1px solid rgba(251, 191, 36, 0.45); color: #fde68a; font-size: 11px; line-height: 1.35; }
.fr-risk-badge strong { color: #fbbf24; font-size: 11px; }
.fr-draft-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.fr-draft-card { display: flex; flex-direction: column; gap: 7px; }
.fr-draft-stock {
  margin-top: auto; padding: 8px 0; border-top: 1px solid #334155;
  font-size: 12px; line-height: 1.65; color: #cbd5e1; font-variant-numeric: tabular-nums;
}
.fr-stock-row { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 0 6px; }
.fr-draft-stock p { margin: 5px 0 0; color: #f9cd84; }
.fr-stock-row b, .fr-trade-delta b { color: #75e4ca; }
.fr-trade-delta { display: flex; flex-wrap: wrap; gap: 2px 10px; margin: 4px 0; font-size: 12px; }
.fr-trade-delta b.loss { color: #fca5a5; }
.fr-shop-bar .fr-primary-btn { flex-shrink: 0; }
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
.fr-end-actions.is-extraction {
  position: sticky;
  bottom: 0;
  padding: 10px 0;
  background: #090f1af7;
  border-top: 1px solid #334155;
}
.fr-injury {
  border-left: 3px solid #fb9979;
  padding: 12px 16px;
  background: linear-gradient(100deg, #352428, #151b28);
  font-size: 14px;
  color: #e2e8f0;
}
.fr-injury h3 { color: #ffc4ab; font-size: 13px; margin: 0 0 8px; }
.fr-injury > div { display: flex; flex-wrap: wrap; align-items: baseline; gap: 5px 16px; }
.fr-injury > div span { font-size: 13px; color: #cbd5e1; }
.fr-injury > div b { color: #ff9d87; font: bold 16px monospace; }
.fr-injury p, .fr-next-kit { margin: 8px 0 0; font-size: 13px; line-height: 1.55; }
.fr-injury p b, .fr-next-kit { color: #86efda; margin-right: 10px; }
.fr-shop-layout { display: grid; grid-template-columns: 1fr 1.1fr; gap: 12px; }
.fr-barter-list, .fr-offer-list { display: flex; flex-direction: column; gap: 6px; max-height: 360px; overflow: auto; padding-right: 4px; }
.fr-barter-item {
  display: flex; align-items: center; gap: 10px; width: 100%; text-align: left;
  padding: 7px 10px; border-radius: 7px; background: rgba(15,23,42,0.82);
  border: 1px solid rgba(148,163,184,0.26); color: #e2e8f0; cursor: pointer;
}
.fr-barter-item.is-contraband { border-color: rgba(245,158,11,0.55); background: rgba(69,26,3,0.32); }
.fr-barter-item.is-selected { border-color: #fbbf24; box-shadow: 0 0 0 1px #fbbf24; background: rgba(251,191,36,0.16); }
.fr-barter-item.is-disabled { opacity: 0.48; cursor: not-allowed; }
.fr-barter-icon { width: 34px; height: 34px; object-fit: contain; flex-shrink: 0; }
.fr-barter-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.fr-barter-info strong { font-size: 12.5px; color: #f8fafc; }
.fr-barter-info small { font-size: 10.5px; color: #94a3b8; }
.fr-val-badge { font-size: 12px; padding: 2px 7px; border-radius: 4px; background: rgba(15,23,42,0.9); color: #cbd5e1; }
.fr-val-badge.gold, .fr-pill.is-gold { color: #fde68a; border: 1px solid rgba(245,158,11,0.6); background: rgba(120,53,15,0.45); }
.fr-offer-card {
  display: flex; flex-direction: column; gap: 4px; width: 100%; text-align: left;
  padding: 9px 11px; border-radius: 7px; background: rgba(15,23,42,0.85);
  border: 1px solid rgba(56,189,248,0.28); color: #e2e8f0; cursor: pointer;
}
.fr-offer-card.is-selected { border-color: #38bdf8; box-shadow: 0 0 0 1px #38bdf8; background: rgba(56,189,248,0.15); }
.fr-offer-card.is-sold { opacity: 0.45; cursor: not-allowed; }
.fr-offer-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.fr-price-tag { font-size: 12.5px; color: #fca5a5; }
.fr-price-tag small { color: #94a3b8; font-weight: 400; font-size: 10.5px; }
.fr-shop-bar {
  display: flex; justify-content: space-between; align-items: center; gap: 12px;
  padding: 10px 14px; border-radius: 8px; background: rgba(15,23,42,0.92); border: 1px solid rgba(251,191,36,0.38);
}
.fr-shop-summary { display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
.fr-warn-text { color: #fbbf24; font-size: 11.5px; }
.fr-ok-text { color: #4ade80; font-size: 11.5px; }
.fr-extract-card { display: flex; flex-direction: column; gap: 8px; justify-content: space-between; }
.fr-extract-card.is-safe { border-color: rgba(74,222,128,0.5); }
.fr-extract-card.is-deep { border-color: rgba(248,113,113,0.5); }
.fr-btn.is-danger { border-color: rgba(248,113,113,0.65); color: #fecaca; background: rgba(127,29,29,0.45); }
.fr-meta-inline { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-top: 10px; }
.fr-meta-chip-card {
  display: flex; justify-content: space-between; align-items: center; gap: 8px;
  padding: 8px 10px; border-radius: 6px; background: rgba(2,6,23,0.6); border: 1px solid rgba(148,163,184,0.22);
}
.fr-meta-chip-card strong { display: block; font-size: 12px; color: #f8fafc; }
.fr-meta-chip-card small { font-size: 10.5px; color: #94a3b8; }
@media (max-width: 920px) {
  .fr-report-grid, .fr-route-grid, .fr-draft-grid, .fr-shop-layout, .fr-meta-inline { grid-template-columns: 1fr; }
}
</style>
