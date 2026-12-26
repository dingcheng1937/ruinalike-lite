<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import {
  LEAVE_MS,
  RETREAT_MS,
  type CorridorRoomConfig,
  type CorridorRoomId,
} from '../../../../combat-core/corridor-rooms';
import { LOOK_SENSITIVITY, movementSnapshot } from '../../../../combat-core/corridor-movement';
import { MOVE_LIMIT } from '../../../../combat-core/tactical';
import { roomSurface } from '../../../../combat-space/tactical-projection';
import type { TacticalCorridorTextures } from '../../../../combat-view/tactical-corridor';
import { FirearmMotion, firearmModel, manualCycleDelay } from '../../engine/firearm-motion';
import {
  CORRIDOR_GRAB,
  GRAB,
  type ArenaBattleReport,
  type ArenaEvent,
  type FpsArenaEngine,
} from '../../engine/fps-arena-engine';
import {
  WEAPON_RAISED,
  applyRecoilImpulse,
  cancelReload,
  computeZoom,
  createFpsAimState,
  getAimScreenPos,
  screenToWorld,
  spectrumShotPoints,
  stepFpsAim,
  stepProjectiles,
  worldToScreen,
  type FpsCamera,
  type FpsViewport,
} from '../../engine/fps-ballistics';
import {
  FPS_JUICE_PRESETS,
  SPECTRUM_RUN_WEAPONS,
  type FpsJuiceConfig,
  type FpsWeaponSpec,
} from '../../engine/fps-weapons';
import type { Part } from '../../engine/track';
import { resolveSpectrumItemArt } from '../hud/combat-art/spectrum';
import {
  CORRIDOR_STYLE_LABELS,
  saveCorridorStyle,
  type CorridorStylePresetId,
  type Ps1ResolutionTier,
} from '../hud/corridor-postfx';
import { SpriteAssetBank, legY } from '../hud/fps-sprite-collider';
import { FpsVfxPool, type ImpactMaterial } from '../hud/fps-vfx';
import CorridorLookHud from './CorridorLookHud.vue';
import MeleeHud from './MeleeHud.vue';
import MeleeYardHud from './MeleeYardHud.vue';
import MovementHud from './MovementHud.vue';
import { strikeMotion } from './close-combat';
import { preloadDefaultCombatArt } from './combat-art-loader';
import type { DrillPresentation } from './drill-presentation';
import { DrillView } from './drill-view';
import { FALL_SECONDS } from './enemy-motion';
import { PlaceholderSfx } from './fps-placeholder-sfx';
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
import { ImpactCamera, MeleeFeedback } from './melee-feedback';
import { useRelativeMouse } from './use-relative-mouse';

export interface CombatTelemetryEvent {
  timeSec: number;
  kind: string;
  label: string;
  dmg?: number;
  part?: string;
}

export interface CombatTelemetrySnapshot {
  fps: number;
  elapsedSec: number;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  weaponId: string;
  weaponName: string;
  adsProgress: number;
  focusProgress: number;
  spread: number;
  reloading: boolean;
  guardHeld: boolean;
  defenseLocked: boolean;
  guardBrokenMs: number;
  playerPos: { x: number; z: number; yaw: number; pitch: number; crouching: boolean };
  nearestEnemy: {
    uid: string;
    name: string;
    distance: number;
    hp: number;
    maxHp: number;
    stance: number;
    maxStance: number;
    aiState: string;
    chargeMs: number;
    parryWindow: boolean;
    counterWindowMs: number;
  } | null;
  recentEvents: CombatTelemetryEvent[];
}

const STYLE_OPTIONS: readonly CorridorStylePresetId[] = ['realistic', 'comic_ink'];
const ROOM_NAMES: Record<CorridorRoomId, string> = {
  narrow_corridor: '窄走廊',
  wide_hall: '宽大厅',
  junction: '交叉口',
  sealed_room: '封闭房间',
};

const props = withDefaults(
  defineProps<{
    arena: FpsArenaEngine;
    externalPause?: boolean;
    waveLabel: string;
    notices?: string[];
    roomConfig?: CorridorRoomConfig;
    roomId?: CorridorRoomId;
    showRoomPlan?: boolean;
    presentation?: DrillPresentation;
    worldHeight?: number;
    renderStyle?: CorridorStylePresetId;
    ps1Tier?: Ps1ResolutionTier;
    outcomePolicy?: 'emit' | 'stay' | 'drill-auto';
    outcomeDelayMs?: number;
    completeOnCleared?: boolean;
    drill?: boolean;
    drillMode?: number;
    drillModes?: readonly string[];
    enemyAttackClamp?: 'slash-heavy' | 'grab-only';
    partsResult?: string;
    previousPartsResult?: string;
    roomResult?: string;
    hasShieldActive?: boolean;
    showExitButton?: boolean;
    exitButtonLabel?: string;
    telemetryEnabled?: boolean;
  }>(),
  {
    notices: () => [],
    externalPause: false,
    roomConfig: undefined,
    roomId: undefined,
    showRoomPlan: false,
    presentation: undefined,
    worldHeight: undefined,
    renderStyle: 'realistic',
    ps1Tier: '360p',
    outcomePolicy: 'stay',
    outcomeDelayMs: 450,
    completeOnCleared: false,
    drill: false,
    drillMode: 0,
    drillModes: () => [],
    enemyAttackClamp: undefined,
    partsResult: '',
    previousPartsResult: '',
    roomResult: '',
    hasShieldActive: false,
    showExitButton: false,
    exitButtonLabel: '退出',
    telemetryEnabled: false,
  },
);

const emit = defineEmits<{
  (e: 'outcome', payload: { outcome: 'victory' | 'defeated' | 'evacuated'; report: ArenaBattleReport }): void;
  (e: 'board-mutated'): void;
  (e: 'style-change', payload: { preset: CorridorStylePresetId; ps1Tier: Ps1ResolutionTier }): void;
  (e: 'exit'): void;
  (e: 'select-drill', index: number): void;
  (e: 'yard-action', action: 'prev' | 'next' | 'reset-targets' | 'reset-all'): void;
  (e: 'restart-requested'): void;
  (e: 'telemetry', snapshot: CombatTelemetrySnapshot): void;
  (e: 'pause-change', paused: boolean): void;
  (e: 'mouse-mode-change', mode: string): void;
}>();

const aim = createFpsAimState(FPS_WORLD_W, FPS_WORLD_H);
const vfx = new FpsVfxPool();
const presentation = props.presentation;
const spriteBank = presentation?.sprites ?? new SpriteAssetBank();
const corridorTextures: TacticalCorridorTextures = presentation?.textures ?? {};
const sfx = new PlaceholderSfx();
const sfxEnabled = ref(false);
const juice: FpsJuiceConfig = { ...FPS_JUICE_PRESETS.tactical, flash: false, vfx: false, hitstop: false };

const stageEl = ref<HTMLElement | null>(null);
const fpsCanvasEl = ref<HTMLCanvasElement | null>(null);
const rearCanvas = ref<HTMLCanvasElement>();
const pauseCaseOpen = ref(false);
const uiTick = ref(0);
const pointer = useRelativeMouse(stageEl, releaseCombatInputs);
const { waiting: waitingForMouse, mode: mouseMode } = pointer;

const stageSize = ref({ width: 960, height: 640 });
const baseScale = ref(1);
const renderStyle = ref<CorridorStylePresetId>(props.renderStyle);
const ps1Tier = ref<Ps1ResolutionTier>(props.ps1Tier);

const meleeFeedback = new MeleeFeedback();
const impactCamera = new ImpactCamera();
const fallAge = new Map<string, number>();
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let drillView: DrillView | undefined;
let worldSpriteCanvas: HTMLCanvasElement | null = null;
let propScratchCanvas: HTMLCanvasElement | null = null;
let resizeObserver: ResizeObserver | null = null;
let rafId = 0;
let lastFrameTs = 0;
let deltaX = 0;
let deltaY = 0;
let travelX = 0;
let travelY = 0;
let mouseDown = false;
let alternateDown = false;
let rmbDown = false;
let breathDown = false;
let lastShot: { x: number; y: number } | null = null;
const held = new Set<string>();
let mouseX = 480;
let mouseY = 300;
let lastMuzzle = { x: 760, y: 460 };
let lockedEnemyUids: string[] = [];
let lockScanCooldown = 0;
let pendingCompleteTimer = 0;
let outcomeNotifiedForArena = false;
let impact: { source?: string; kind: string; side: string; height: string; timer: number } | undefined;
let damageArc: { side: 'left' | 'center' | 'right'; timer: number } | undefined;
let kickTimer = 0;
let knifeSlashTimer = 0;
let meleeDuration = 0.2;
let heavySwing = false;
let fistHand: -1 | 1 = -1;
let swingUnarmed = false;
let swingContact: 'miss' | 'enemy' | 'solid' = 'miss';
let meleeResult: { until: number; text: string } | undefined;
let cycleRemaining = 0;
let recentEvents: CombatTelemetryEvent[] = [];
let fpsFrames = 0;
let fpsWindowStart = 0;
let measuredFps = 60;
let lastTelemetryEmit = 0;

function activeRoom(): CorridorRoomConfig | undefined {
  return props.roomConfig ?? props.presentation?.room ?? props.arena.corridor?.room;
}

function secondsLeft(ms: number): string {
  return (Math.ceil(Math.max(0, ms - 1e-6) / 100) / 10).toFixed(1);
}

function drillSnapshot(c: FpsArenaEngine) {
  const player = c.corridor!;
  return {
    position: movementSnapshot(player),
    yard: player.yard?.snapshot(c),
    melee: {
      stamina: c.stamina,
      max: c.maxStamina,
      charge: c.meleeCharge,
      warning: c.meleeWarning,
      guard: !!c.tactical?.guardHeld,
      result: meleeResult && c.elapsedMs < meleeResult.until ? meleeResult.text : '',
    },
    lines: player.room
      ? {
          roomId: props.roomId,
          cleared: player.cleared,
          sealed: player.rearSealed,
          side: player.exitSide,
          rear: player.z - player.room.backwardLimit,
          front: player.room.forwardWall - player.z,
          mapTop: Math.max(player.room.forwardWall, player.z) + 1.5,
          mapBottom: Math.min(player.room.backwardLimit, player.z) - 1.5,
          alertMs: player.alertMs,
          pursuing: player.pursuing,
          retreatPaused: !!c.grabbedByUid,
          guardBrokenMs: c.guardBrokenMs,
          guardNeedsRelease: c.guardNeedsRelease,
          retreatMs: player.exitProgressMs,
          leaveMs: player.leaveMs,
          progress: player.cleared ? player.leaveMs / LEAVE_MS : player.exitProgressMs / RETREAT_MS,
        }
      : undefined,
    front: c.frontEnemy?.uid,
    frontFlash: c.frontEnemy ? player.frontFlash : 0,
    grabWarning:
      !c.interaction &&
      !c.grabbedByUid &&
      c.livingEnemies.some((e) => e.chargeMs > 0 && e.tacticalAttack?.isGrab),
    boxes: player.boxes,
    notice: c.interaction
      ? ''
      : c.getExecutionTarget()
        ? 'F  踢开'
        : c.getProneFinishTarget()
          ? c.canFinish
            ? `F  ${c.proneFinish.label}`
            : `${c.proneFinish.label}需 ${c.proneFinish.cost} 耐久`
          : player.rearBlocked
            ? '已抵后墙'
            : player.frontBlocked
              ? '前排拦截 · 击退或击杀'
              : player.shelter
                ? c.tactical?.aiming
                  ? '探身中 · 松开右键缩回'
                  : c.activeWeapon.paradigm === 'melee'
                    ? '蹲藏'
                    : '蹲藏 · 右键探身'
                : '',
    enemies: c.livingEnemies
      .filter((e) => player.room || (e.distance >= -4 && e.distance <= 12))
      .map((e) => ({ bay: e.uid, x: e.lanePosition ?? 0, z: player.z + e.distance })),
  };
}

const drillHud = shallowRef<ReturnType<typeof drillSnapshot>>();

function currentCombat(): FpsArenaEngine {
  return props.arena;
}

function direction(): number {
  return Number(held.has('KeyD') || held.has('ArrowRight')) - Number(held.has('KeyA') || held.has('ArrowLeft'));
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
  return currentCombat().activeWeapon;
}

function isFirearm(c: FpsArenaEngine): boolean {
  return Boolean(c.tactical && c.activeSlot.kind === 'weapon' && firearmModel(c.activeWeapon.id));
}

const gun = new (class extends FirearmMotion {
  feedback = true;
  shoulderAim = true;
  aim = aim;
  get weapon() {
    return currentWeapon();
  }
  get viewport() {
    return getViewport();
  }
  get pointer() {
    return { x: mouseX, y: mouseY };
  }
  override get sight() {
    return this.pointer;
  }
  get position() {
    return (currentCombat().tactical?.position ?? 0) / MOVE_LIMIT;
  }
  get cam() {
    return getCam();
  }
  get ready() {
    return weaponRaised(currentCombat());
  }
  get aiming() {
    return canRaise(currentCombat());
  }
  get reserve() {
    return currentCombat().activeAmmo?.reserve ?? 0;
  }
  get count() {
    return currentCombat().activeAmmo?.mag ?? 0;
  }
  get spreadMultiplier() {
    return this.weapon.id === 'm870_shotgun'
      ? this.weapon.adsSpread / SPECTRUM_RUN_WEAPONS.m870_shotgun.adsSpread
      : 1;
  }
})();

function getCam(): FpsCamera {
  const combat = currentCombat();
  const motion = strikeMotion(combat.interaction, reducedMotion.matches);
  const weapon = currentWeapon();
  const zoom = computeZoom(weapon, aim.adsProgress);
  const normal = Math.min(1.16, zoom);
  const scope = weapon.id === 'm24_sniper' && !aim.reloading && aim.adsProgress > 0.58;
  const vp = getViewport();
  const viewZoom =
    motion.zoom *
    (scope ? zoom : normal) *
    (reducedMotion.matches ? 1 : 1 - 0.074 * Math.sin((combat.corridor?.pulse ?? 0) * Math.PI));
  if (vp.baseScale > 0) {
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

function togglePlaceholderSfx(): void {
  sfxEnabled.value = sfx.toggle();
}

function setRenderStyle(preset: CorridorStylePresetId): void {
  renderStyle.value = preset;
  saveCorridorStyle(preset, ps1Tier.value);
  emit('style-change', { preset, ps1Tier: ps1Tier.value });
}

function recordTelemetryEvents(c: FpsArenaEngine, events: readonly ArenaEvent[]): void {
  if (!props.telemetryEnabled || !events.length) return;
  const t = Number((c.elapsedMs / 1000).toFixed(2));
  for (const ev of events) {
    recentEvents.push({
      timeSec: t,
      kind: ev.kind,
      label: ev.label,
      dmg: ev.dmg,
      part: ev.part,
    });
  }
  if (recentEvents.length > 6) recentEvents = recentEvents.slice(-6);
}

function emitFeedback(c: FpsArenaEngine, events: readonly ArenaEvent[], fx: number, fy: number): void {
  recordTelemetryEvents(c, events);
  meleeFeedback.contact(events, reducedMotion.matches);
  if (!reducedMotion.matches) impactCamera.contact(events);
  for (const ev of events) {
    if (ev.enemyUid && (ev.kind === 'parry' || ev.kind === 'block')) {
      meleeResult = { until: c.elapsedMs + 650, text: ev.kind === 'parry' ? '精防成功' : '格挡成功' };
    }
    if (ev.sfx) sfx.play(ev.sfx);
    if (ev.focusBoost) {
      aim.focusProgress = 1;
      aim.bloom = 0;
    }
    if (
      !c.interaction &&
      ev.hitSource !== 'wood' &&
      ev.strikeHeight &&
      ['hurt', 'block', 'parry', 'dodge', 'crouch_evade', 'safe'].includes(ev.kind)
    ) {
      impact = {
        source: ev.hitSource,
        kind: ev.kind,
        side: ev.laneSide ?? 'center',
        height: ev.strikeHeight,
        timer: 0.32,
      };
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

function interruptReload(): void {
  const c = currentCombat();
  if (
    aim.reloading &&
    c.activeWeapon.linkedPart === 'ratchet' &&
    aim.reloadTimer <= c.activeWeapon.reloadTime / 2
  ) {
    c.halfReload.add(c.activeSlot.key);
  }
  cancelReload(aim);
}

function startReload(): void {
  const c = currentCombat();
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
  aim.reloadTimer = c.halfReload.delete(c.activeSlot.key) ? w.reloadTime / 2 : w.reloadTime;
  uiTick.value++;
}

function fireLockedMissiles(c: FpsArenaEngine): void {
  if (lockedEnemyUids.length === 0) return;
  const vp = getViewport();
  const cam = getCam();
  const startW = screenToWorld(lastMuzzle.x, lastMuzzle.y, vp, cam);
  // firePrimary has paid the wand's cost once for the whole salvo.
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
  if (mode === 'light' && (c.meleeCharge || c.tactical?.guardHeld)) return;
  if (mode === 'light' && meleeFeedback.weaponMs > 0) {
    meleeFeedback.queued ??= mode;
    return;
  }
  const action = c.meleeAction(mode);
  const punching = c.unarmed;
  const charge = c.meleeCharge;
  const events = mode === 'thrust' ? c.releaseMeleeCharge() : c.triggerQuickKnife();
  if (!events.length) return;
  heavySwing = mode === 'thrust';
  meleeResult = heavySwing
    ? {
        until: c.elapsedMs + 500,
        text: events[0].kind === 'safe' ? '重击挥空' : charge?.power === 1 ? '满蓄重击' : '重击命中',
      }
    : undefined;
  // Durability has already been spent. Finish the attack with the original hands.
  swingUnarmed = punching;
  swingContact = events.some(e => e.enemyUid) ? 'enemy' : events[0].kind === 'safe' ? 'miss' : 'solid';
  if (punching) fistHand = fistHand === 1 ? -1 : 1;
  knifeSlashTimer = meleeDuration = punching ? 0.2 : action.recoveryMs / 1000;
  aim.vmKick = Math.max(aim.vmKick, mode === 'thrust' ? 24 : 15);
  emitFeedback(c, events, FPS_WORLD_W / 2, FPS_WORLD_H / 2);
  uiTick.value++;
  checkCombatEnd(c);
}

function canRaise(c: FpsArenaEngine): boolean {
  return (
    rmbDown &&
    !c.paused &&
    !c.outcome &&
    !aim.reloading &&
    !c.grabbedByUid &&
    !c.corridor?.dodging &&
    !c.tactical?.dashRemaining &&
    !c.tactical?.guardHeld &&
    !c.meleeCharge &&
    knifeSlashTimer <= 0 &&
    kickTimer <= 0 &&
    c.activeSlot.kind !== 'heal' &&
    c.activeWeapon.paradigm !== 'melee'
  );
}

function showFists(c: FpsArenaEngine): boolean {
  if (knifeSlashTimer > 0) return swingUnarmed;
  return c.unarmed && (c.activeWeapon.paradigm === 'melee' || !!c.tactical?.guardHeld);
}

function weaponRaised(c: FpsArenaEngine): boolean {
  return canRaise(c) && aim.adsProgress >= WEAPON_RAISED;
}

function cancelTrigger(): void {
  currentCombat().drawTime = 0;
  mouseDown = alternateDown = false;
  aim.railCharge = aim.fireCharge = 0;
  aim.beamActive = false;
  aim.beamTickTimer = 0;
  lockedEnemyUids.length = 0;
  lockScanCooldown = 0;
}

function selectCombatSlot(index: number): void {
  const c = currentCombat();
  if (c.interaction || c.outcome || !c.slots[index] || index === c.activeSlotIndex) return;
  cancelTrigger();
  interruptReload();
  aim.adsProgress = aim.focusProgress = 0;
  gun.resetStability();
  cycleRemaining = aim.vmPump = aim.vmBolt = aim.vmKick = 0;
  aim.camX = FPS_WORLD_W / 2;
  aim.camY = FPS_WORLD_H / 2;
  aim.recoilPitch = aim.recoilYaw = 0;
  meleeFeedback.cancel();
  meleeResult = undefined;
  knifeSlashTimer = 0;
  c.selectSlot(index);
  if (c.activeWeapon.paradigm === 'melee') rmbDown = false;
  uiTick.value++;
}

function impactMaterials(
  c: FpsArenaEngine,
  wp: { x: number; y: number },
  q: ReturnType<typeof hitTestWorldAll>,
): ImpactMaterial[] {
  if (q.bay !== undefined) return ['wood'];
  if (q.axe || q.prop) return ['metal'];
  if (!q.hits.length) {
    return [
      roomSurface(
        wp.x,
        wp.y,
        FPS_WORLD_W,
        FPS_WORLD_H,
        c.room,
        c.tactical?.position ?? 0,
        c.tactical?.crouchProgress ?? 0,
      ),
    ];
  }
  return q.hits.map((h) => {
    const foe = h.layout.enemy;
    if (
      (foe.shieldHp > 0 && c.blindMs <= 0) ||
      h.part === 'shell' ||
      (!c.activeWeapon.ap && foe.spec.elite && h.part === 'body')
    ) {
      return 'metal';
    }
    return h.part === 'head' ? 'head' : 'body';
  });
}

function firePrimary(draw?: number): void {
  const c = currentCombat();
  if (c.interaction || c.paused || c.outcome || c.grabbedByUid || pauseCaseOpen.value) return;
  const slot = c.activeSlot;
  if (slot.kind === 'heal') {
    const ev = c.useHeal();
    if (ev) emitFeedback(c, [ev], FPS_WORLD_W / 2, FPS_WORLD_H / 2);
    emit('board-mutated');
    uiTick.value++;
    return;
  }

  const w = c.activeWeapon;
  if (aim.reloading) return;
  if (w.paradigm === 'melee') {
    performKnifeAttack(c, 'light');
    return;
  }
  if (aim.fireCooldown > 0 || (w.drawSeconds && draw === undefined)) return;
  if (!weaponRaised(c) || w.paradigm === 'charge_pierce' || w.paradigm === 'beam') return;

  if (w.resType === 'ammo') {
    const pool = c.activeAmmo;
    if (c.activeItem?.durability === 0) return;
    if (!pool || pool.mag <= 0) {
      aim.fireCooldown = 0.2;
      aim.dryFireTimer = 0.28;
      sfx.play('dry_fire');
      if (pool && pool.reserve > 0 && w.id !== 'crossbow') startReload();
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
  const screenAim = gun.sight;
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
    emit('board-mutated');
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
    emit('board-mutated');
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

  const focused = Boolean(c.tactical && aim.adsProgress > 0.55 && aim.focusProgress >= 0.85);
  const shared = isFirearm(c);
  const pellets = shared
    ? gun.sampleShot(screenAim, () => c.shotRandom())
    : spectrumShotPoints(screenAim, w, aim, juice);
  lastShot = { ...screenAim };
  applyRecoilImpulse(aim, w, juice);
  if (shared) {
    gun.shotFired();
    aim.vmKick = Math.min(48, w.recoilPitch * 1.4);
    cycleRemaining = manualCycleDelay(w.id);
  }

  const pelletInputs: Array<{
    enemyUid: string;
    part: Part;
    lx?: number;
    ly?: number;
    wx?: number;
    wy?: number;
  }> = [];
  const axes = new Map<string, { x: number; y: number }>();
  const crates = new Map<number, number>();
  const propsHit = new Map<string, WorldPropLayout>();
  const contacts: { x: number; y: number; material: ImpactMaterial }[] = [];

  for (const pt of pellets) {
    const wp = screenToWorld(pt.sx, pt.sy, vp, cam);
    const q = hitTestWorldAll(c, spriteBank, wp.x, wp.y, !!w.pierce, noSway);
    for (const material of impactMaterials(c, wp, q)) contacts.push({ ...wp, material });
    if (q.bay !== undefined) crates.set(q.bay, (crates.get(q.bay) ?? 0) + w.damage);
    if (q.axe) axes.set(q.axe.id, wp);
    if (q.prop) propsHit.set(q.prop.prop.id, q.prop);
    for (const h of q.hits) {
      pelletInputs.push({
        enemyUid: h.layout.enemy.uid,
        part: h.part,
        lx: h.lx,
        ly: h.ly,
        wx: wp.x,
        wy: wp.y,
      });
    }
  }

  const shotsBefore = c.stats.shotsFired;
  const events = c.fireWeapon(w, pelletInputs, {
    consumeResource: true,
    damageMult: draw === undefined ? 1 : 0.42 + 0.58 * draw,
    focused: draw === undefined ? focused : draw >= 1,
    hitObject: Boolean(crates.size || axes.size || propsHit.size),
  });
  if (c.stats.shotsFired === shotsBefore) return;
  for (const [bay, damage] of crates) events.push(c.strikeBox(bay, damage));
  if (shared) {
    aim.flashTimer = 0.055;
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
  emit('board-mutated');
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
  for (const material of impactMaterials(c, wp, q)) vfx.impact(wp.x, wp.y, material);
  if (q.prop) {
    emitFeedback(
      c,
      c.triggerProp(q.prop.prop.id, q.prop.x, q.prop.y - q.prop.size * 0.5),
      wp.x,
      wp.y,
    );
  }
  const events = c.fireWeapon(
    w,
    q.hits.map((h) => ({
      enemyUid: h.layout.enemy.uid,
      part: h.part,
      lx: h.lx,
      ly: h.ly,
      wx: wp.x,
      wy: wp.y,
    })),
    { consumeResource: true, damageMult: 0.75 + charge * 0.85, hitObject: !!q.prop || q.bay !== undefined },
  );
  if (q.bay !== undefined) events.push(c.strikeBox(q.bay, Math.round(w.damage * (.75 + charge * .85))));
  emitFeedback(c, events, wp.x, wp.y);
  uiTick.value++;
  checkCombatEnd(c);
}

function checkCombatEnd(c: FpsArenaEngine): void {
  if (props.completeOnCleared && c.corridor?.cleared && !c.outcome) {
    c.outcome = 'victory';
  }
  if (!c.outcome || outcomeNotifiedForArena) return;

  if (props.outcomePolicy === 'stay') {
    outcomeNotifiedForArena = true;
    pointer.release();
    releaseCombatInputs();
    emit('outcome', { outcome: c.outcome, report: c.buildBattleReport() });
    return;
  }

  if (props.outcomePolicy === 'drill-auto') {
    outcomeNotifiedForArena = true;
    const report = c.buildBattleReport();
    const outcome = c.outcome;
    pendingCompleteTimer = window.setTimeout(() => {
      pendingCompleteTimer = 0;
      emit('outcome', { outcome, report });
    }, props.outcomeDelayMs);
    return;
  }

  // 'emit'
  outcomeNotifiedForArena = true;
  pointer.release();
  releaseCombatInputs();
  const report = c.buildBattleReport();
  const outcome = c.outcome;
  pendingCompleteTimer = window.setTimeout(() => {
    pendingCompleteTimer = 0;
    emit('outcome', { outcome, report });
  }, props.outcomeDelayMs);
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

function lookSensitivity(w: FpsWeaponSpec): number {
  const adsGain = w.optic === 'scope' ? 0.35 : w.id === 'm870_shotgun' ? 0.7 : 0.65;
  return LOOK_SENSITIVITY * (1 - (1 - adsGain) * aim.adsProgress);
}

function emitTelemetryIfDue(c: FpsArenaEngine, now: number): void {
  if (!props.telemetryEnabled) return;
  fpsFrames++;
  if (!fpsWindowStart) fpsWindowStart = now;
  if (now - fpsWindowStart >= 500) {
    measuredFps = Math.round((fpsFrames * 1000) / Math.max(1, now - fpsWindowStart));
    fpsFrames = 0;
    fpsWindowStart = now;
  }
  if (now - lastTelemetryEmit < 66) return;
  lastTelemetryEmit = now;

  const nearest = c.livingEnemies.reduce<(typeof c.enemies)[number] | undefined>(
    (best, enemy) => !best || enemy.distance < best.distance ? enemy : best, undefined);
  emit('telemetry', {
    fps: measuredFps,
    elapsedSec: Number((c.elapsedMs / 1000).toFixed(2)),
    hp: Math.ceil(c.hp),
    maxHp: c.maxHp,
    stamina: Math.round(c.stamina),
    maxStamina: c.maxStamina,
    weaponId: c.activeWeapon.id,
    weaponName: c.activeWeapon.name,
    adsProgress: Number(aim.adsProgress.toFixed(2)),
    focusProgress: Number(aim.focusProgress.toFixed(2)),
    spread: Number((isFirearm(c) ? gun.spread : aim.bloom).toFixed(1)),
    reloading: aim.reloading,
    guardHeld: Boolean(c.tactical?.guardHeld),
    defenseLocked: c.defenseLocked,
    guardBrokenMs: Math.round(c.guardBrokenMs),
    playerPos: {
      x: Number((c.corridor?.x ?? c.tactical?.position ?? 0).toFixed(2)),
      z: Number((c.corridor?.z ?? 0).toFixed(2)),
      yaw: Number((c.corridor?.yaw ?? 0).toFixed(1)),
      pitch: Number((c.corridor?.pitch ?? 0).toFixed(1)),
      crouching: Boolean(c.tactical?.crouching),
    },
    nearestEnemy: nearest
      ? {
          uid: nearest.uid,
          name: nearest.spec.name,
          distance: Number(nearest.distance.toFixed(2)),
          hp: Math.ceil(nearest.hp),
          maxHp: nearest.spec.maxHp,
          stance: Math.round(nearest.stance),
          maxStance: nearest.spec.maxStance,
          aiState: nearest.aiState ?? 'approach',
          chargeMs: Math.round(nearest.chargeMs),
          parryWindow: c.isEnemyInYellowWindow(nearest),
          counterWindowMs: Math.round(nearest.counterWindowMs ?? 0),
        }
      : null,
    recentEvents: [...recentEvents],
  });
}

function tickFrame(now: number): void {
  const frameDt = lastFrameTs > 0 ? Math.min(0.05, (now - lastFrameTs) / 1000) : 0.016;
  lastFrameTs = now;
  const c = currentCombat();
  const locked = !!c.interaction;
  const rawDt = (!pointer.ready() && !c.outcome) || locked ? 0 : frameDt;

  if (impact && !pauseCaseOpen.value) impact.timer = Math.max(0, impact.timer - rawDt);
  if (damageArc && !pauseCaseOpen.value && (damageArc.timer -= rawDt) <= 0) damageArc = undefined;
  if (kickTimer > 0 && !pauseCaseOpen.value) kickTimer = Math.max(0, kickTimer - rawDt);
  if (!pauseCaseOpen.value) {
    const freeMs = meleeFeedback.advance(rawDt * 1000);
    knifeSlashTimer = Math.max(0, knifeSlashTimer - freeMs / 1000);
    if (meleeFeedback.queued && !meleeFeedback.weaponMs && !c.recoveringMelee) {
      const next = meleeFeedback.queued;
      meleeFeedback.queued = undefined;
      if (!c.outcome && !locked && !c.grabbedByUid && !c.tactical?.guardHeld) {
        performKnifeAttack(c, next);
      }
    }
  }

  const w = c.activeWeapon;
  if (w.linkedPart === 'scope') {
    w.adsSpeed = c.preAiming ? 13 : 8.6;
    if (weaponRaised(c)) c.firstAimSpent = true;
  }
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
  const aimStep =
    locked || waitingForMouse.value || pauseCaseOpen.value || c.outcome
      ? {
          dt: 0,
          frozenByHitstop: true,
          firedRailCharge: 0,
          firedMeteorCharge: 0,
          reloadCompleted: false,
          overheatedNow: false,
        }
      : stepFpsAim(
          aim,
          w,
          juice,
          {
            mouseX: travelX,
            mouseY: travelY,
            mouseDown,
            rmbActive,
            shiftDown: breathDown && rmbActive,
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
    if (w.drawSeconds || w.id === 'crossbow') uiTick.value++;
    if (
      w.drawSeconds &&
      mouseDown &&
      weaponRaised(c) &&
      aim.fireCooldown <= 0 &&
      c.activeAmmo?.mag &&
      (c.activeItem?.durability ?? 1) > 0
    ) {
      c.drawTime += dt;
    }
    gun.clock += dt;
    if (c.corridor) {
      c.corridor.lookRelative(deltaX, deltaY, lookSensitivity(w));
      deltaX = deltaY = 0;
      if (c.corridor.shelter && c.tactical) {
        const below = c.corridor.shelter.height - 1.56 + 0.47 * c.tactical.crouchProgress;
        c.corridor.pitch += Math.max(0, Math.min(1, below / 0.14)) * 19;
      }
      if (aim.adsProgress) {
        gun.followRecoil(dt);
      } else {
        aim.camX = FPS_WORLD_W / 2;
        aim.camY = FPS_WORLD_H / 2;
      }
    } else {
      gun.followRecoil(dt);
    }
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
    if (events.length) emitFeedback(c, events, FPS_WORLD_W / 2, FPS_WORLD_H / 2);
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
            q.hits.map((h) => ({
              enemyUid: h.layout.enemy.uid,
              part: h.part,
              lx: h.lx,
              ly: h.ly,
              wx: wp.x,
              wy: wp.y,
            })),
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
            q.hits.map((h) => ({
              enemyUid: h.layout.enemy.uid,
              part: h.part,
              lx: h.lx,
              ly: h.ly,
              wx: wp.x,
              wy: wp.y,
            })),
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
      if (isFirearm(c) && cooldown > 0 && aim.fireCooldown > 0) {
        aim.fireCooldown = Math.max(0, aim.fireCooldown - (dt - cooldown));
      }
    }

    const impacts = stepProjectiles(vfx.projectiles, dt, (id) =>
      getWorldEnemyCenter(c, id, noSway),
    );
    for (const ev of impacts) {
      const p = ev.projectile;
      vfx.spawnSparks(
        ev.x,
        ev.y,
        12,
        p.type === 'icelance'
          ? '#98eaff'
          : p.type === 'missile'
            ? '#c4b5fd'
            : p.type === 'flashbang'
              ? '#fffad5'
              : '#ffbc73',
      );
      if (p.type === 'flashbang') {
        emitFeedback(c, [c.triggerFlashbang()], ev.x, ev.y);
      } else if (p.type === 'grenade') {
        emitFeedback(c, c.triggerAoeDamage(p.damage, { labelPrefix: '高爆', color: '#fbbf24' }), ev.x, ev.y);
      } else if (p.type === 'fireball') {
        emitFeedback(
          c,
          c.triggerAoeDamage(p.damage, { burn: true, labelPrefix: '烈焰', color: '#fb923c' }),
          ev.x,
          ev.y,
        );
      } else if (p.type === 'icelance') {
        const q = hitTestWorldAll(c, spriteBank, ev.x, ev.y, false, noSway);
        emitFeedback(
          c,
          c.fireWeapon(
            c.activeSpecs.frost_prism,
            q.hits.map((h) => ({
              enemyUid: h.layout.enemy.uid,
              part: h.part,
              lx: h.lx,
              ly: h.ly,
              wx: ev.x,
              wy: ev.y,
            })),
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

    if (props.enemyAttackClamp && c.enemies[0]) {
      c.enemies[0].attackIndex =
        props.enemyAttackClamp === 'grab-only' ? 3 : (c.enemies[0].attackIndex ?? 0) % 2;
    }

    const heldBy = c.grabbedByUid;
    const simEvents = c.step(dt, rawDt);
    if (activeRoom() && (c.outcome || c.corridor?.cleared)) checkCombatEnd(c);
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

  if (!locked && !c.interaction && !pauseCaseOpen.value) {
    for (const e of c.enemies) {
      if (e.hp <= 0) fallAge.set(e.uid, (fallAge.get(e.uid) ?? 0) + rawDt);
    }
  }

  const usePostFx = renderStyle.value !== 'realistic';
  const cv = fpsCanvasEl.value;
  if (cv) {
    const rotation = impactCamera.step(
      frameDt,
      now,
      reducedMotion.matches || rmbDown || weaponRaised(c) || pauseCaseOpen.value,
    );
    const { yaw, pitch, roll } = rotation;
    cv.style.transform =
      impactCamera.trauma > 0
        ? 'perspective(100vh) rotateX(' + pitch + 'deg) rotateY(' + yaw + 'deg) rotateZ(' + roll + 'deg)'
        : '';
    if (c.corridor) {
      drillHud.value = drillSnapshot(c);
      if (!drillView && Object.values(corridorTextures).every((img) => img.complete)) {
        drillView = new DrillView(corridorTextures, presentation?.surfaces, props.worldHeight);
      }
      if (rearCanvas.value) drillView?.drawRear(c.corridor, rearCanvas.value);
    }
    const vp = getViewport();
    const cam = getCam();
    const screenAim = gun.sight;
    const worldAim = screenToWorld(screenAim.x, screenAim.y, vp, cam);
    lastMuzzle = renderFpsCombatCanvas({
      canvas: cv,
      reducedMotion: reducedMotion.matches,
      drillView,
      worldSpriteCanvas,
      worldHeight: props.worldHeight,
      restX: presentation?.restX,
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
      resource:
        c.corridor && c.activeSlot.kind === 'weapon' && !isFirearm(c) && w.paradigm !== 'melee'
          ? activeAmmoReadout.value
          : undefined,
      firearm:
        isFirearm(c) && !c.tactical?.guardHeld && !c.grabbedByUid && knifeSlashTimer <= 0 && kickTimer <= 0
          ? gun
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
      meleePose: {
        remaining: knifeSlashTimer / meleeDuration,
        contact: swingContact,
        heavy: heavySwing,
        charging: !!c.meleeCharge,
      },
      fists: showFists(c) ? { hand: fistHand, missed: swingContact === 'miss' } : undefined,
      knifeThrustProgress: c.meleeCharge?.progress ?? 0,
    });
  }

  emitTelemetryIfDue(c, now);
}

function tick(now: number): void {
  tickFrame(now);
  rafId = requestAnimationFrame(tick);
}

const activeAmmoReadout = computed(() => {
  void uiTick.value;
  const c = currentCombat();
  const w = c.activeWeapon;
  if (c.activeSlot.kind === 'heal') {
    return { main: String(c.activeSlot.count ?? 0), sub: '份', empty: !c.activeSlot.count };
  }
  if (w.resType === 'ammo') {
    const pool = c.activeAmmo;
    return {
      main: c.activeItem?.durability === 0 ? '已损坏' : pool ? String(pool.mag).padStart(2, '0') : '00',
      sub:
        c.activeItem?.durability === 0
          ? '换武器或撤退修理'
          : w.drawSeconds
            ? '耐 ' +
              (c.activeItem?.durability ?? 0) +
              ' · 可射 ' +
              Math.min(c.activeItem?.durability ?? 0, (pool?.mag ?? 0) + (pool?.reserve ?? 0)) +
              ' · 蓄力 ' +
              Math.round(c.drawFraction * 100) +
              '%'
            : w.id === 'crossbow'
              ? (w.ap ? '破甲 · ' : '') + (aim.reloading
                  ? '上弦 ' + Math.round((1 - aim.reloadTimer / aim.reloadDuration) * 100) + '%'
                  : pool?.mag
                    ? '已上弦'
                    : 'R 上弦') +
                ' · 耐 ' +
                c.activeItem?.durability
              : pool
                ? `/ ${pool.reserve}`
                : '',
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
  return { main: c.meleePercent + '%', sub: '耐久', empty: c.knife < 2 };
});

const grabHud = computed(() => {
  void uiTick.value;
  const c = currentCombat();
  const escaped = c.interaction?.kind === 'escape';
  if (c.outcome || (!c.canStruggle && !escaped)) return null;
  const { goal, damage } = CORRIDOR_GRAB;
  return { count: escaped ? goal : c.struggleProgress, goal, hp: c.hp, escaped, damage };
});

const partDrill = computed(() => {
  void uiTick.value;
  const foe = currentCombat().enemies[0];
  if (!foe?.limbHits || !foe.spec.limbBreakHits) return null;
  return { ...foe.limbHits, limit: foe.spec.limbBreakHits };
});

const practiceRoom = computed(() => activeRoom());

function slotArt(key: string, label: string): string {
  return resolveSpectrumItemArt(key, label.replace(/\(9mm\)/gi, ''));
}

function onMouseMove(e: MouseEvent): void {
  const c = currentCombat();
  if (c.interaction) return;
  if (!pointer.canLook(e) || pauseCaseOpen.value || c.outcome) return;
  deltaX += e.movementX;
  deltaY += e.movementY;
  travelX += e.movementX;
  travelY += e.movementY;
}

function onMouseDown(e: MouseEvent): void {
  if (pauseCaseOpen.value || !pointer.ready()) return;
  const c = currentCombat();
  if (c.paused || c.outcome || c.grabbedByUid || c.interaction) return;
  if (e.button === 2) {
    if (c.activeSlot.kind === 'weapon' && c.activeWeapon.paradigm === 'melee') {
      meleeFeedback.queued = undefined;
      meleeResult = undefined;
      c.beginMeleeCharge();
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
  if (!pointer.ready()) return;
  const c = currentCombat();
  if (e.button === 0) {
    if (c.activeWeapon.drawSeconds && mouseDown && weaponRaised(c)) firePrimary(c.drawFraction);
    c.drawTime = 0;
    mouseDown = alternateDown = false;
  }
  if (e.button === 2) {
    if (c.meleeCharge) {
      if (pointer.ready() && !pauseCaseOpen.value) performKnifeAttack(c, 'thrust');
      else c.cancelMeleeCharge();
      return;
    }
    rmbDown = false;
    gun.resetStability();
    cancelTrigger();
  }
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function onKeyDown(e: KeyboardEvent): void {
  if (props.externalPause || isEditableElement(e.target)) return;
  const c = currentCombat();
  if (c.outcome && !props.drill) return;
  if (e.repeat) return;
  if (presentation && e.code === 'KeyT' && !pauseCaseOpen.value) {
    emit('restart-requested');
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
  if (c.corridor?.yard && ['KeyZ', 'KeyX', 'KeyR', 'KeyT'].includes(e.code)) {
    e.preventDefault();
    const map: Record<string, 'prev' | 'next' | 'reset-targets' | 'reset-all'> = {
      KeyZ: 'prev',
      KeyX: 'next',
      KeyR: 'reset-targets',
      KeyT: 'reset-all',
    };
    emit('yard-action', map[e.code]);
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
      if (!c.interaction) kickTimer = 0.22;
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
    interruptReload();
    cancelTrigger();
    performKnifeAttack(c, 'light');
  } else if (e.code === 'KeyE') {
    if (c.toggleCrouch()) uiTick.value++;
  } else if (e.key >= '1' && e.key <= '8') {
    selectCombatSlot(Number(e.key) - 1);
  } else if (e.code === 'KeyR') {
    sfx.play('reload');
    startReload();
  } else if (e.code === 'Space') {
    e.preventDefault();
    if (c.defenseLocked) return;
    cancelTrigger();
    interruptReload();
    gun.resetStability();
    const ev = c.triggerGuard();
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
      }
      else kickTimer = 0.28;
      emitFeedback(c, [ev], FPS_WORLD_W / 2, FPS_WORLD_H / 2);
    }
    uiTick.value++;
    checkCombatEnd(c);
  }
}

function onKeyUp(e: KeyboardEvent): void {
  if (!pointer.ready()) return;
  const c = currentCombat();
  c.corridor?.key(e.code, false);
  held.delete(e.code);
  if (e.code === 'KeyC') breathDown = false;
  if (e.code === 'Space') c.releaseGuard();
}

function releaseCombatInputs(): void {
  deltaX = deltaY = 0;
  meleeFeedback.cancel();
  const c = currentCombat();
  if (c.corridor && c.tactical) {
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
  c.cancelMeleeCharge();
  meleeResult = undefined;
  if (c.fieldEquipment) interruptReload();
  c.releaseGuard();
}

function setPauseMenu(open: boolean): void {
  pauseCaseOpen.value = open;
  currentCombat().paused = open || props.externalPause;
  emit('pause-change', open);
  if (open || props.externalPause) {
    pointer.release();
    releaseCombatInputs();
  }
  uiTick.value++;
}

function toggleTacticalPause(): void {
  if (props.externalPause) return;
  const c = currentCombat();
  if (c.outcome && !props.drill) return;
  if (c.outcome && pendingCompleteTimer) {
    window.clearTimeout(pendingCompleteTimer);
    pendingCompleteTimer = 0;
  }
  if (c.outcome && pauseCaseOpen.value && !props.partsResult) {
    emit('restart-requested');
    return;
  }
  setPauseMenu(!pauseCaseOpen.value);
  if (!c.paused && !c.outcome) void pointer.capture();
}

function resetCombatVisuals(): void {
  if (pendingCompleteTimer) {
    window.clearTimeout(pendingCompleteTimer);
    pendingCompleteTimer = 0;
  }
  outcomeNotifiedForArena = false;
  impact = undefined;
  damageArc = undefined;
  fallAge.clear();
  meleeFeedback.reset();
  fistHand = -1;
  swingUnarmed = heavySwing = false;
  swingContact = 'miss';
  impactCamera.trauma = 0;
  kickTimer = 0;
  knifeSlashTimer = 0;
  meleeResult = undefined;
  recentEvents = [];
  if (pauseCaseOpen.value) {
    pauseCaseOpen.value = false;
    emit('pause-change', false);
  }
  vfx.clear();
  lockedEnemyUids = [];
  gun.clock = gun.fatigue = cycleRemaining = 0;
  Object.assign(aim, createFpsAimState(FPS_WORLD_W, FPS_WORLD_H));
  releaseCombatInputs();
  lastShot = null;
  travelX = travelY = 0;
  if (!presentation) drillView = undefined;
  const c = currentCombat();
  if (props.externalPause) c.paused = true;
  if (c.corridor) drillHud.value = drillSnapshot(c);
  uiTick.value++;
  window.setTimeout(() => updateSizes(), 20);
}

function getCombatDebugState() {
  const c = currentCombat();
  const rect = stageEl.value?.getBoundingClientRect();
  const vp = getViewport();
  const cam = getCam();
  const noSway = !juice.sway;
  const layouts = new Map(computeWorldEnemies(c, noSway).map((l) => [l.enemy.uid, l]));
  const screenBounds = (uid: string) => {
    const l = layouts.get(uid);
    if (!l) return;
    const foot = worldToScreen(l.x, l.y, vp, cam);
    const scale = vp.baseScale * cam.zoom;
    return { ...foot, height: l.height * scale, width: l.width * scale };
  };
  return {
    assetsReady:
      (!c.corridor || !!drillView) &&
      spriteBank.spritesReady &&
      (Boolean(presentation) ||
        (!!spriteBank.handsImage && !!spriteBank.handsScifiImage && !!spriteBank.handsArcaneImage)) &&
      Object.values(corridorTextures).every((texture) => texture.complete && texture.naturalWidth > 0),
    renderStyle: renderStyle.value,
    ps1Tier: props.worldHeight ? props.worldHeight + 'p' : ps1Tier.value,
    resolution: [worldSpriteCanvas?.width, worldSpriteCanvas?.height],
    postFxActive: Boolean(fpsCanvasEl.value && renderStyle.value !== 'realistic'),
    combat: {
      elapsedMs: c.elapsedMs,
      outcome: c.outcome,
      interaction: c.interaction
        ? { kind: c.interaction.kind, ms: c.interaction.ms, finishKind: c.interaction.finish?.kind }
        : null,
      cover: c.corridor?.boxes.map((b) => [b.bay, c.corridor!.integrity(b.bay)]),
      impact,
      drill: props.drill,
      room: c.room,
      mouseMode: mouseMode.value,
      lookSensitivity: lookSensitivity(c.activeWeapon),
      remainingEnemies: c.outcome === 'evacuated' ? c.buildBattleReport().remainingEnemies : undefined,
      movement: c.corridor ? drillSnapshot(c) : null,
      falling: [...fallAge.values()].filter((age) => age < FALL_SECONDS).length,
      particles: vfx.particles.length,
      shells: vfx.shells.length,
      marker: aim.hitmarkerTimer > 0 && aim.hitmarkerType !== 'miss' ? aim.hitmarkerType : null,
      hp: c.hp,
      knife: c.knife,
      stamina: c.stamina,
      meleeCharge: c.meleeCharge,
      meleeWarning: c.meleeWarning,
      defenseLocked: c.defenseLocked,
      guardRecoveryMs: c.guardRecoveryMs,
      recoveringMelee: c.recoveringMelee,
      meleePercent: c.meleePercent,
      meleeObstacles:
        c.activeWeapon.paradigm === 'melee' ? c.meleePreview().obstacles.map((o) => o.key) : undefined,
      meleeTargets:
        c.activeWeapon.paradigm === 'melee'
          ? c.meleePreview().targets.map(({ foe }) => foe.uid)
          : undefined,
      fists: showFists(c),
      fistHand: showFists(c) && knifeSlashTimer > 0 ? fistHand : undefined,
      swingContact: knifeSlashTimer > 0 ? swingContact : undefined,
      kickTimer,
      knifeSlashTimer,
      meleeStopMs: meleeFeedback.weaponMs,
      buffered: meleeFeedback.queued,
      reacting: [...meleeFeedback.reactions.keys()],
      grabbed: Boolean(c.grabbedByUid),
      struggle: c.struggleCount,
      struggleProgress: c.struggleProgress,
      struggleGoal: CORRIDOR_GRAB.goal,
      sfxEnabled: sfxEnabled.value,
      reloading: aim.reloading,
      backstepCooldown: c.tactical?.backstepCooldown ?? 0,
      slots: c.slots.map((s) => s.key),
      activeModLinks: [...c.activeModLinks],
      ammo: c.activeAmmo ? { ...c.activeAmmo } : null,
      ammoId: c.activeWeapon.caseAmmoId,
      cycleRemaining,
      heat: aim.heat,
      mana: aim.mana,
      activeWeaponId: c.activeWeapon.id,
      hasLaser: Boolean(c.activeWeapon.hasLaser),
      view: 'first_person',
      reticle: weaponRaised(c) ? gun.sight : null,
      camera: cam,
      trauma: impactCamera.trauma,
      firearm: isFirearm(c)
        ? {
            model: gun.model,
            pose: gun.gunPose,
            fatigue: gun.fatigue,
            amplitude: gun.amplitude,
            spread: gun.spread,
          }
        : null,
      lastShot,
      draw: c.drawFraction,
      durability: c.activeItem?.durability,
      railCharge: aim.railCharge,
      beamActive: aim.beamActive,
      projectiles: vfx.projectiles.length,
      adsProgress: aim.adsProgress,
      focusProgress: aim.focusProgress,
      focusSuspended: aim.focusSuspended,
      tactical: c.tactical
        ? {
            dash: c.tactical.dashRemaining,
            direction: c.tactical.direction,
            position: c.tactical.position,
            moving: c.corridor?.moved ?? c.tactical.moving,
            crouching: c.tactical.crouching,
            crouchProgress: c.tactical.crouchProgress,
            guardHeld: c.tactical.guardHeld,
          }
        : null,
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
      enemies: c.livingEnemies.map((e) => ({
        uid: e.uid,
        specId: e.spec.id,
        name: e.spec.name,
        limbHits: e.limbHits,
        ranged: e.spec.ranged,
        hp: e.hp,
        stance: e.stance,
        distance: e.distance,
        visualDistance: e.visualDistance,
        duck: e.duck,
        coverBay: e.coverBay,
        bounds: screenBounds(e.uid),
        downMs: e.downMs,
        stunMs: e.stunMs,
        proneMs: e.proneMs ?? 0,
        winceMs: e.winceMs ?? 0,
        getupMs: e.getupMs ?? 0,
        recoveryMs: e.recoveryMs ?? 0,
        grabMissMs: e.grabMissMs ?? 0,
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
      })),
      partAt: (x: number, y: number) => {
        if (!rect) return null;
        const point = screenToWorld(x - rect.left, y - rect.top, vp, cam);
        return hitTestWorldAll(c, spriteBank, point.x, point.y, false, noSway).hits[0]?.part ?? null;
      },
      partPoint: (uid: string, part: Part) => {
        const l = layouts.get(uid);
        if (!l || !rect) return null;
        const local = spriteBank
          .forEnemy(l.enemy.spec.id)
          .getPartLocalCenter(l.sheet, l.pose, l.parts, part);
        const rx = (local.lx / 160 - 0.5) * l.width;
        const ry = (legY(local.lx / 160, local.ly / 300, l.stride, false, l.crouchDrop) - 1) * l.height;
        const rad = l.swayAngle * 0.08;
        const wx = l.x + rx * Math.cos(rad) - ry * Math.sin(rad);
        const wy = l.y + rx * Math.sin(rad) + ry * Math.cos(rad);
        const sp = worldToScreen(wx, wy, vp, cam);
        return { x: rect.left + sp.x, y: rect.top + sp.y };
      },
    },
  };
}

function advanceTime(ms: number): void {
  cancelAnimationFrame(rafId);
  const steps = Math.max(1, Math.round(ms / (1000 / 60)));
  for (let i = 0; i < steps; i++) tickFrame(lastFrameTs + 1000 / 60);
}

watch(
  () => props.worldHeight,
  (height) => {
    if (height) drillView?.resize(height);
  },
);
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
watch(mouseMode, (mode) => emit('mouse-mode-change', mode), { immediate: true });
// Opening another panel takes over the pause. Closing it leaves the pointer free
// until the player explicitly enters combat or applies the configuration.
watch(() => props.externalPause, () => setPauseMenu(false));
watch(
  () => props.arena,
  () => {
    resetCombatVisuals();
  },
);

watch(stageEl, (next, previous) => {
  if (previous) resizeObserver?.unobserve(previous);
  if (next) {
    resizeObserver?.observe(next);
    updateSizes();
  }
});

onMounted(() => {
  if (!presentation) preloadDefaultCombatArt(spriteBank, corridorTextures);
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => updateSizes());
    if (stageEl.value) resizeObserver.observe(stageEl.value);
  }
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  resetCombatVisuals();
  lastFrameTs = performance.now();
  rafId = requestAnimationFrame(tick);
});

onUnmounted(() => {
  cancelAnimationFrame(rafId);
  if (pendingCompleteTimer) window.clearTimeout(pendingCompleteTimer);
  resizeObserver?.disconnect();
  window.removeEventListener('mouseup', onMouseUp);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  pointer.release();
});

defineExpose({
  refreshResources() {
    cancelReload(aim);
    aim.mana = 100;
    aim.heat = 0;
    aim.overheated = false;
    uiTick.value++;
  },
  getCombatDebugState,
  advanceTime,
  togglePause: toggleTacticalPause,
  capturePointer: () => pointer.capture(),
  releasePointer: () => pointer.release(),
  resetCombatVisuals,
});
</script>

<template>
  <section
    ref="stageEl"
    :inert="externalPause"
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
    <div v-if="notices.length && !pauseCaseOpen" class="fr-intel" data-testid="fps-intel">
      <span v-for="note in notices" :key="note">{{ note }}</span>
    </div>

    <canvas ref="fpsCanvasEl" class="fr-fps-canvas" />

    <slot
      v-if="presentation && !pauseCaseOpen"
      name="drill-overlay"
      :mode="mouseMode"
      :capture="pointer.capture"
      :result="roomResult"
      :lines="drillHud?.lines"
      :retry="() => emit('restart-requested')"
      :combat="arena"
    />

    <slot
      name="stage-overlay"
      :mode="mouseMode"
      :paused="pauseCaseOpen"
      :capture="pointer.capture"
      :combat="arena"
    />

    <CorridorLookHud
      v-if="drillHud && !externalPause && !pauseCaseOpen && !arena.outcome && (!presentation || !waitingForMouse)"
      :yard="!!drillHud.yard"
      :mode="mouseMode"
      :yaw="drillHud.position.yaw"
      @capture="pointer.capture"
    />
    <MeleeYardHud v-if="drillHud?.yard && !pauseCaseOpen" :state="drillHud.yard" />
    <MovementHud
      v-if="!presentation && drillHud && !drillHud.yard && !pauseCaseOpen && !partsResult"
      v-bind="drillHud"
      combat
      :class="{ bounded: practiceRoom }"
    />

    <template
      v-if="
        !presentation &&
        !drillHud?.yard &&
        practiceRoom &&
        showRoomPlan &&
        drillHud?.lines &&
        !pauseCaseOpen &&
        !partsResult
      "
    >
      <aside class="room-plan" aria-label="房间俯视图">
        <strong>{{ roomId ? ROOM_NAMES[roomId] : waveLabel }}</strong>
        <svg
          :viewBox="
            [
              -practiceRoom.halfWidth - 0.65,
              -drillHud.lines.mapTop,
              practiceRoom.halfWidth * 2 + 1.3,
              drillHud.lines.mapTop - drillHud.lines.mapBottom,
            ].join(' ')
          "
        >
          <rect
            :x="-practiceRoom.halfWidth"
            :y="-drillHud.lines.mapTop"
            :width="2 * practiceRoom.halfWidth"
            :height="drillHud.lines.mapTop - drillHud.lines.mapBottom"
            fill="#102329"
          />
          <path
            v-for="x in [-practiceRoom.halfWidth, practiceRoom.halfWidth]"
            :key="x"
            :d="'M' + x + ' ' + -drillHud.lines.mapTop + 'V' + -drillHud.lines.mapBottom"
            stroke="#82b3b1"
            stroke-width=".13"
          />
          <rect
            :x="-practiceRoom.halfWidth"
            :y="-practiceRoom.backwardLimit - 0.1"
            :width="2 * practiceRoom.halfWidth"
            height=".2"
            :fill="drillHud.lines.sealed ? '#ff7559' : '#52ffd2'"
          />
          <rect
            :x="-practiceRoom.halfWidth"
            :y="-practiceRoom.forwardWall - 0.1"
            :width="2 * practiceRoom.halfWidth"
            height=".2"
            :fill="drillHud.lines.cleared ? '#52ffd2' : '#f9b266'"
          />
          <rect
            v-for="b in drillHud.boxes"
            :key="b.bay"
            :x="b.x - b.half"
            :y="-b.z - b.half"
            :width="2 * b.half"
            :height="2 * b.half"
            fill="#92a9ad"
          />
          <circle
            v-for="e in drillHud.enemies"
            :key="e.bay"
            :cx="e.x"
            :cy="-e.z"
            r=".32"
            fill="#ff5c5c"
          />
          <g
            :transform="
              'translate(' +
              drillHud.position.x +
              ' ' +
              -drillHud.position.z +
              ') rotate(' +
              drillHud.position.yaw +
              ')'
            "
          >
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
        <div v-else-if="drillHud.lines.sealed">
          <span>后墙 {{ drillHud.lines.rear.toFixed(1) }} m</span><b>出口封锁</b>
        </div>
        <div v-else-if="drillHud.lines.side" data-testid="retreat">
          <span>{{ drillHud.lines.retreatPaused ? '撤退暂停' : '正在撤退' }}</span>
          <b>{{ secondsLeft(RETREAT_MS - drillHud.lines.retreatMs) }} 秒</b>
        </div>
        <div v-else>
          <span>撤退线 ↓ {{ drillHud.lines.rear.toFixed(1) }} m</span>
          <b>{{ drillHud.lines.retreatMs ? '进度回落' : '越线撤退' }}</b>
        </div>
        <i :style="{ transform: 'scaleX(' + drillHud.lines.progress + ')' }" />
        <div v-if="drillHud.lines.cleared && !drillHud.lines.side" class="line-distances">
          <span>↑ {{ drillHud.lines.front.toFixed(1) }} m</span>
          <span>↓ {{ drillHud.lines.rear.toFixed(1) }} m</span>
        </div>
        <div v-else-if="drillHud.lines.pursuing" class="pursuit"><strong>狂暴追击</strong></div>
      </aside>

      <div
        v-if="!roomResult && !drillHud.lines.cleared && drillHud.lines.side === 'rear'"
        class="retreat-fx"
        :class="{ held: drillHud.lines.retreatPaused }"
        data-testid="retreat-fx"
      >
        <div class="retreat-clock">
          <strong>{{ drillHud.lines.retreatPaused ? '撤退暂停' : '撤退' }}</strong>
          <span>剩余 {{ secondsLeft(RETREAT_MS - drillHud.lines.retreatMs) }} 秒</span>
          <i><b :style="{ transform: 'scaleX(' + drillHud.lines.progress + ')' }" /></i>
        </div>
      </div>
    </template>

    <template v-if="drillHud?.lines && practiceRoom && !pauseCaseOpen && !partsResult">
      <div
        v-if="!roomResult && (drillHud.lines.guardBrokenMs || drillHud.lines.guardNeedsRelease)"
        class="guard-stagger"
        data-testid="guard-stagger"
      >
        <strong v-if="drillHud.lines.guardBrokenMs">
          踉跄 · {{ secondsLeft(drillHud.lines.guardBrokenMs) }} 秒
        </strong>
        <span v-if="drillHud.lines.guardNeedsRelease">松开空格再按以防御</span>
      </div>
      <div v-if="!presentation && roomResult" class="exit-result" @mousedown.stop>
        <strong>{{ roomResult }}</strong>
        <button type="button" @click="emit('restart-requested')">再练一次</button>
      </div>
    </template>

    <div v-if="!pauseCaseOpen && drillHud?.grabWarning" class="fr-duck" data-testid="grab-warning">
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.4"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M3 4h18M12 8v12m-6-6 6 6 6-6" />
      </svg>
      扑抓 · E 蹲下
    </div>

    <div
      v-if="!pauseCaseOpen && drillHud?.frontFlash"
      class="fr-front-flash"
      :style="{ opacity: drillHud.frontFlash }"
    />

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
      <button class="fr-btn" data-testid="parts-retry" @mousedown.stop @click="emit('restart-requested')">
        再练一次
      </button>
    </aside>

    <aside v-if="!pauseCaseOpen && grabHud" class="fr-grab" data-testid="grab-prompt">
      <div class="fr-grab-label">
        <strong v-if="grabHud.escaped">已挣脱</strong>
        <strong v-else>连按 <kbd>F</kbd> 挣脱</strong>
        <span>{{ Math.floor(grabHud.count) }}%</span>
      </div>
      <div
        class="fr-grab-bar"
        role="progressbar"
        aria-label="挣脱进度"
        :aria-valuenow="Math.floor(grabHud.count)"
        :aria-valuemax="grabHud.goal"
        aria-valuemin="0"
      >
        <i :style="{ transform: 'scaleX(' + grabHud.count / grabHud.goal + ')' }" />
      </div>
      <div class="fr-grab-health">
        生命 {{ grabHud.hp }}<span v-if="!grabHud.escaped">　每 {{ GRAB.tickMs / 1000 }} 秒 −{{ grabHud.damage }}</span>
      </div>
    </aside>

    <MeleeHud
      v-if="drillHud && !pauseCaseOpen && !waitingForMouse && !arena.outcome && !grabHud"
      :state="drillHud.melee"
    />

    <footer v-if="!pauseCaseOpen && !arena.outcome" class="fr-bottom">
      <span>
        <template v-if="!drillHud">生命 {{ arena.hp }}</template>
        <span v-if="arena.unarmed" class="fr-unarmed">
          {{ arena.blade ? '武器已损坏' : '赤手空拳' }} · 徒手防御会扣血
        </span>
        <template v-else-if="!drillHud && arena.activeWeapon.paradigm !== 'melee'">
          {{ arena.meleeName }} {{ arena.knife }}
        </template>
      </span>
      <span v-if="arena.unarmed && arena.activeWeapon.paradigm === 'melee'">左键 / V 出拳 · 空格防御</span>
      <span
        v-else-if="!isFirearm(arena) && (!drillHud || arena.activeSlot.kind === 'heal')"
        class="fr-ammo-num"
        :class="{ 'is-empty': activeAmmoReadout.empty }"
      >
        {{ arena.activeSlot.label }}
        <strong>{{ activeAmmoReadout.main }}</strong><span>{{ activeAmmoReadout.sub }}</span>
      </span>
    </footer>

    <button
      v-if="!externalPause && !pauseCaseOpen && (!arena.outcome || drill) && (!presentation || !waitingForMouse)"
      class="fr-pause"
      @mousedown.stop
      @click="toggleTacticalPause"
    >
      Tab 暂停
    </button>

    <div v-if="pauseCaseOpen" class="fr-modal-backdrop" @mousedown.stop>
      <div class="fr-modal">
        <h3>战术暂停 · {{ presentation?.wave.label ?? waveLabel }}</h3>
        <p v-if="presentation" class="fr-desc">
          鼠标转头，Q 回正，G 切换精度，T 重开。数字键换武器。清场后越过前方或后方的线并停留 {{ LEAVE_MS / 1000 }} 秒。
        </p>
        <p v-else class="fr-desc">
          移动鼠标转头，准星固定在中央。举枪降低灵敏度，松开右键保持朝向。Q 回正，Esc 释放鼠标。超过 45° 时 WASD 随视角转向，已起步的闪避保持原方向。
        </p>
        <p v-if="arena.activeSlot.key === 'unarmed'" class="fr-desc">
          左键或 V 交替出拳，每拳消耗 12 体力。空格格挡消耗 20，精防消耗 5。徒手防御仍会受伤，精防后可近身按 F 反踢。
        </p>
        <p v-else-if="arena.fieldEquipment" class="fr-desc">
          弓按住左键蓄力，松开发射。弩按 R 上弦。匕首精防后左键反刺。数字键按本页顺序换装备。
        </p>
        <p v-if="!presentation && arena.activeSlot.key !== 'unarmed'" class="fr-desc">
          按住右键举枪，准星出现后按左键射击。松开右键取消。R 换弹，C 屏息，数字键切换装备。
        </p>
        <p v-if="arena.activeSlot.key !== 'unarmed'" class="fr-desc">
          左键或 V 轻击，右键蓄力松开重击。匕首、钢管、短斧分别可打 1、2、3 人，轻击耗 14、18、24，重击耗 24–36、30–45、36–54。空格取消蓄力并举防，接招消耗 20，精防只需 5。
        </p>
        <p class="fr-desc">
          WASD 行走，Shift + WASD 闪避，E 蹲伏，F 踢开失衡敌人。敌人倒地后靠近再按 F 用近战武器处决，徒手时踩踏。扑抓只能按 E 蹲避，被抓时连按 F 挣脱，停手后进度会回落。
        </p>
        <span v-if="hasShieldActive">护盾就绪</span>
        <span v-if="arena.mutator">{{ arena.mutator.name }}</span>

        <div class="fr-top-actions" @mousedown.stop>
          <div v-if="drill && drillModes.length" class="fr-style-pills">
            <button
              v-for="(name, i) in presentation ? ['重新开始'] : drillModes"
              :key="name"
              type="button"
              class="fr-style-chip"
              :data-testid="'drill-' + i"
              :class="{ 'is-active': drillMode === i }"
              @click="emit('select-drill', i)"
            >
              {{ name }}
            </button>
          </div>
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
            v-for="(s, idx) in arena.slots"
            :key="s.key"
            type="button"
            class="fr-slot"
            :class="{ 'is-active': idx === arena.activeSlotIndex }"
            @click="selectCombatSlot(idx)"
          >
            <svg
              v-if="arena.unarmed && (s.key === 'unarmed' || (s.caseUid && s.caseUid === arena.blade?.uid))"
              class="fr-slot-art"
              viewBox="0 0 40 32"
              fill="#f9bc84"
              aria-hidden="true"
            >
              <path
                d="M9 13V6q3-4 5 0v6H9m6 0V4q3-4 5 0v8zm6 0V5q3-4 5 0v7zm6 0V7q3-4 5 0v7h-5zM8 14h14q1 5-7 5v2q10 0 9-7h2v2h6l-3 9H13l-6-6zM13 26h16v4H13z"
              />
            </svg>
            <img
              v-else
              class="fr-slot-art"
              :src="(s.caseUid && arena.board.getDef(s.weaponId ?? s.key)?.icon) || slotArt(s.weaponId ?? s.key, s.label)"
              alt=""
            />
            <kbd>{{ idx + 1 }}</kbd>
            <span class="fr-slot-label">
              {{ s.caseUid && s.caseUid === arena.blade?.uid && arena.unarmed ? '双拳' : s.label.slice(0, 4) }}
            </span>
            <em v-if="s.count !== undefined">{{ s.count }}</em>
          </button>
        </div>

        <div class="fr-pill-list">
          <span v-for="(lk, i) in arena.activeModLinks" :key="i" class="fr-pill">{{ lk }}</span>
          <span v-if="arena.activeModLinks.length === 0" class="fr-sub">当前无星标连线</span>
        </div>

        <slot name="pause-extra" :resume="toggleTacticalPause" />

        <button type="button" class="fr-primary-btn" @click="toggleTacticalPause">
          继续交战 (TAB)
        </button>
        <button
          v-if="showExitButton"
          type="button"
          class="fr-btn"
          data-testid="spectrum-pause-exit"
          @click="emit('exit')"
        >
          {{ exitButtonLabel }}
        </button>
      </div>
    </div>
  </section>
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
.exit-result {
  position: absolute; inset: 0; z-index: 6; background: #051317d9; display: grid; place-content: center;
  text-align: center; gap: 20px; font-size: 24px; color: #aaffec; cursor: default;
}
.exit-result button { padding: 10px 18px; background: #aaffec; color: #072529; cursor: pointer; border: none; font-weight: 700; }
.fr-intel {
  position: absolute; top: 3%; left: 50%; transform: translateX(-50%); z-index: 5;
  display: grid; gap: 4px; text-align: center; padding: 7px 14px;
  background: #071719da; border-bottom: 2px solid #72ebcb; color: #c6ffeb;
  font-size: clamp(12px, 1.2vw, 18px); pointer-events: none;
}
.fr-sub { margin: 2px 0 0; font-size: 12px; color: #94a3b8; }
.fr-desc { margin: 0 0 5px; font-size: 11px; color: #94a3b8; line-height: 1.45; }
.fr-style-pills { display: inline-flex; align-items: center; gap: 4px; flex-wrap: nowrap; }
.fr-style-chip {
  background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(148, 163, 184, 0.28);
  color: #cbd5e1; border-radius: 4px; padding: 2px 7px; font-size: 10.5px; cursor: pointer; white-space: nowrap;
}
.fr-style-chip.is-active { border-color: #fbbf24; color: #fde68a; background: rgba(251, 191, 36, 0.16); }
.fr-pill-list { display: flex; flex-wrap: wrap; gap: 5px; }
.fr-pill {
  background: rgba(251, 191, 36, 0.14); border: 1px solid rgba(251, 191, 36, 0.35);
  border-radius: 4px; padding: 2px 6px; font-size: 11px; color: #fde68a;
}
.fr-primary-btn {
  background: linear-gradient(135deg, #d97706, #b45309);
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
.fr-modal { width: min(600px, 90%); max-height: 90%; overflow: auto; box-sizing: border-box; background: #0f172a; border: 1px solid rgba(251,191,36,0.5); border-radius: 10px; padding: 16px; display: flex; flex-direction: column; gap: 10px; color: #e2e8f0; }
.fr-modal h3 { margin: 0; font-size: 15px; color: #fbbf24; }
</style>
