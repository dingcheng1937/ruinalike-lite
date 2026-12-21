<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import art from '@combat-art';
import type { GridCaseCatalog } from '../../packages/schema/grid-case';
import type { CaseInstance } from '../../packages/shared/case/engine/case-board';
import CaseCanvas from '../../packages/shared/case/components/CaseCanvas.vue';
import { Corridor3D } from '../../packages/modules/depth-combat/components/hud/corridor3d';
import fallbackBackdropUrl from '../../packages/modules/depth-combat/components/hud/combat-art/corridor_realistic.jpg?url';
import { FOAM_BG, resolveItemArt } from '../../packages/modules/depth-combat/components/hud/combat-art/items';
import {
  computeWeaponMuzzle,
  enemyPartBoxes,
  projectEnemy,
  resolveEnemyVisual,
  resolveWeaponVisual,
  type HudEnemy,
} from '../../packages/modules/depth-combat/components/hud/hudProjection';
import {
  FPS_JUICE_PRESETS,
  type FpsJuiceConfig,
  type FpsJuicePresetKey,
  type FpsWeaponSpec,
} from '../../packages/modules/depth-combat/engine/fps-weapons';
import {
  applyRecoilImpulse,
  computeZoom,
  createFpsAimState,
  getAimScreenPos,
  queryHitboxes,
  samplePelletPoints,
  stepFpsAim,
  stepProjectiles,
  type FpsViewport,
  type HitboxTarget,
} from '../../packages/modules/depth-combat/engine/fps-ballistics';
import { FpsVfxPool } from '../../packages/modules/depth-combat/components/hud/fps-vfx';
import {
  drawDynamicReticle,
  drawGrenadeArcPreview,
  drawLockOnReticles,
  drawSniperScopeOverlay,
  drawSpectrumViewmodel,
} from '../../packages/modules/depth-combat/components/hud/fps-viewmodel';
import { labels, type Part } from '../../packages/modules/depth-combat/engine/track';
import {
  ARENA_WAVES,
  Re4ArenaEngine,
  type ArenaEnemy,
  type ArenaEvent,
  type ArenaWaveKey,
  type ArenaWeaponPack,
} from './re4-arena-engine';

const props = defineProps<{ catalog: GridCaseCatalog }>();

const engine = new Re4ArenaEngine(props.catalog, 'mixed', 'rpd_case');
const aim = createFpsAimState(1280, 720);
const vfx = new FpsVfxPool();
const juice = reactive<FpsJuiceConfig>({ ...FPS_JUICE_PRESETS.tactical });

const stageEl = ref<HTMLElement | null>(null);
const corridorHostEl = ref<HTMLElement | null>(null);
const fpsCanvasEl = ref<HTMLCanvasElement | null>(null);
const useFallback = ref(false);
const panelOpen = ref(true);
const caseOpen = ref(false);
const caseRev = ref(0);
const activePreset = ref<FpsJuicePresetKey>('tactical');
const waveKey = ref<ArenaWaveKey>('mixed');
const weaponPack = ref<ArenaWeaponPack>('rpd_case');
const uiTick = ref(0);
const stageSize = ref({ width: 960, height: 640 });
const animTimeMs = ref(0);
const pick = ref<{ mode: 'board' | 'tray' | 'craft'; uid: string; itemId: string; rotation: number } | null>(null);
const caseHint = ref('拖拽或点选左侧托盘配件，将星标(☆)贴近手枪/霰弹枪，立即改变 2D FPS 散布与弹容！');

let corridor3d: Corridor3D | null = null;
let resizeObserver: ResizeObserver | null = null;
let rafId = 0;
let lastFrameTs = 0;
let mouseDown = false;
let rmbDown = false;
let adsToggleTarget = false;
let shiftDown = false;
let mouseX = 480;
let mouseY = 300;
let lockedEnemyUids: string[] = [];
let lockScanCooldown = 0;
let damageLog: Array<{ time: number; dmg: number }> = [];
const pendingTimers = new Set<number>();

const spriteUrls: Record<'default' | 'brute', string> = {
  default: art.default,
  brute: art.brute,
};
const handsUrl = (art as Record<string, string>).hands ?? '';

const PART_PRIORITY: Record<Part, number> = {
  weak: 5,
  hand: 4,
  head: 3,
  legs: 2,
  body: 1,
  shell: 0,
};

function later(fn: () => void, ms: number): void {
  const id = window.setTimeout(() => {
    pendingTimers.delete(id);
    fn();
  }, ms);
  pendingTimers.add(id);
}

function getViewport(): FpsViewport {
  return {
    width: stageSize.value.width,
    height: stageSize.value.height,
    worldW: stageSize.value.width,
    worldH: stageSize.value.height,
    baseScale: 1,
  };
}

function currentWeapon(): FpsWeaponSpec {
  return engine.activeWeapon;
}

function enemyToHudShape(e: ArenaEnemy): HudEnemy {
  const parts: Part[] = e.revealed ? e.spec.parts : ['shell'];
  return {
    uid: e.uid,
    name: e.revealed ? e.spec.name : '未知',
    hp: e.hp,
    maxHp: e.spec.maxHp,
    distance: e.distance,
    down: e.downMs,
    ranged: e.spec.ranged,
    pursuing: false,
    defended: !!e.defended,
    charge: e.chargeMs,
    perfectMs: e.spec.ranged ? 350 : 185,
    yellow: engine.isEnemyInYellowWindow(e),
    windup: e.spec.windupMs,
    executable: engine.getExecutionTarget()?.uid === e.uid,
    parts: parts.map((part) => ({ part, x: 0.5, y: 0.45 })),
  };
}

function computeEnemyProjections() {
  const living = engine.livingEnemies;
  const aspect = stageSize.value.height > 0 ? stageSize.value.width / stageSize.value.height : 1.5;
  const list = living.map((e, idx) => {
    const hud = enemyToHudShape(e);
    const proj = projectEnemy(hud, idx, living.length, aspect, !juice.sway);
    const vis = resolveEnemyVisual(hud, e.recentHitMs > 0);
    const boxes = enemyPartBoxes(vis.sheet, vis.pose, hud.parts);
    return { enemy: e, hud, proj, vis, boxes };
  });
  return list;
}

/**
 * Converts enemy sprite-local part boxes to current viewport screen pixels
 * accounting for live ADS zoom centered on the stage.
 */
function buildScreenHitboxes(projections: ReturnType<typeof computeEnemyProjections>): Array<HitboxTarget<string, Part>> {
  const zoom = computeZoom(currentWeapon(), aim.adsProgress);
  const w = stageSize.value.width;
  const h = stageSize.value.height;
  const cx = w / 2;
  const cy = h / 2;
  const panX = (mouseX - cx) * 0.08 * aim.adsProgress;
  const panY = (mouseY - cy) * 0.06 * aim.adsProgress;

  return projections.map(({ enemy, proj, boxes }) => {
    const spriteH = proj.height * h;
    const spriteW = proj.width * w;
    const baseLeft = (proj.x - proj.width / 2) * w;
    const baseTop = proj.y * h;
    return {
      id: enemy.uid,
      depth: enemy.distance,
      boxes: boxes.map((r) => {
        const lx = baseLeft + ((r.x - r.w / 2) / 160) * spriteW;
        const ly = baseTop + ((r.y - r.h / 2) / 300) * spriteH;
        const lw = (r.w / 160) * spriteW;
        const lh = (r.h / 300) * spriteH;
        const sx = cx + (lx - cx - panX) * zoom + aim.shakeX;
        const sy = cy + (ly - cy - panY) * zoom + aim.shakeY;
        return {
          part: r.part,
          x: sx,
          y: sy,
          w: lw * zoom,
          h: lh * zoom,
          priority: PART_PRIORITY[r.part],
        };
      }),
    };
  });
}

function getEnemyCenterScreen(uid: string): { x: number; y: number } | null {
  const projs = computeEnemyProjections();
  const hit = buildScreenHitboxes(projs).find((t) => t.id === uid);
  if (!hit || hit.boxes.length === 0) return null;
  const body = hit.boxes.find((b) => b.part === 'body') ?? hit.boxes[0];
  return { x: body.x + body.w / 2, y: body.y + body.h / 2 };
}

function getMuzzleScreen(): { x: number; y: number } {
  const w = currentWeapon();
  const wv = resolveWeaponVisual({
    uid: w.id,
    name: w.name,
    ammo: w.resType === 'durability' ? null : 10,
    draw: 0,
    cooldown: 1000,
    remaining: 0,
    status: '就绪',
    cores: [],
  });
  return computeWeaponMuzzle(wv, stageSize.value.width, stageSize.value.height, aim.vmKick * 0.25, aim.vmKick * 0.2);
}

function hexColorToNumber(hex: string): number {
  const clean = hex.replace('#', '');
  const n = Number.parseInt(clean, 16);
  return Number.isFinite(n) ? n : 0xffb454;
}

function spawnEventFeedback(events: ArenaEvent[], screenX: number, screenY: number): void {
  for (const ev of events) {
    if (ev.dmg && ev.kind !== 'hurt' && ev.kind !== 'block') {
      damageLog.push({ time: performance.now(), dmg: ev.dmg });
    }
    const anchor = (ev.enemyUid ? getEnemyCenterScreen(ev.enemyUid) : null) ?? { x: screenX, y: screenY };
    if (ev.kind === 'miss') {
      aim.hitmarkerTimer = 0.12;
      aim.hitmarkerType = 'miss';
      if (juice.vfx) {
        vfx.spawnSparks(screenX, screenY, 5, '#94a3b8', 'screen');
        vfx.spawnText(screenX, screenY - 12, ev.label, ev.color, false, 0.55);
      }
      continue;
    }
    if (ev.kind === 'hurt') {
      if (juice.shakeScale > 0) aim.shakePower = Math.max(aim.shakePower, 18 * juice.shakeScale);
      if (juice.vfx) vfx.spawnText(stageSize.value.width * 0.5, stageSize.value.height * 0.3, ev.label, ev.color, true);
      continue;
    }
    if (ev.kind === 'parry') {
      if (juice.hitstop) aim.hitstopTimer = 0.05;
      if (juice.vfx) {
        vfx.spawnShockwave(anchor.x, anchor.y, 120, '#7dd3fc', 0.3);
        vfx.spawnSparks(anchor.x, anchor.y, 20, '#bae6fd', 'screen');
        vfx.spawnText(anchor.x, anchor.y - 24, ev.label, ev.color, true);
      }
      continue;
    }
    if (ev.kind === 'flash') {
      if (juice.vfx) {
        vfx.spawnShockwave(stageSize.value.width / 2, stageSize.value.height / 2, stageSize.value.width * 0.65, '#f8fafc', 0.45);
        vfx.spawnText(stageSize.value.width / 2, stageSize.value.height * 0.35, ev.label, ev.color, true, 1.1);
      }
      continue;
    }
    if (ev.kind === 'execute' || ev.kind === 'shatter' || ev.kind === 'hit' || ev.kind === 'aoe' || ev.kind === 'burn') {
      aim.hitmarkerTimer = 0.16;
      aim.hitmarkerType = ev.isArmor ? 'armor' : ev.isCrit ? 'crit' : 'hit';
      if (ev.isCrit && juice.hitstop) aim.hitstopTimer = 0.03;
      if (juice.vfx) {
        vfx.spawnSparks(anchor.x, anchor.y, ev.isCrit ? 14 : 6, ev.isArmor ? '#7dd3fc' : ev.color, 'screen');
        vfx.spawnText(anchor.x + (Math.random() - 0.5) * 18, anchor.y - 20, ev.label, ev.color, !!ev.big);
      }
    }
  }
}

function startReload(): void {
  const w = currentWeapon();
  if (w.resType === 'heat') {
    if (aim.heat > 5) {
      aim.heat = 0;
      aim.overheated = false;
      if (juice.vfx) vfx.spawnSmoke(stageSize.value.width * 0.6, stageSize.value.height * 0.72, 12, 'steam');
    }
    return;
  }
  if (w.resType === 'mana') {
    aim.mana = 100;
    return;
  }
  if (aim.reloading || !engine.canReload()) return;
  aim.reloading = true;
  aim.reloadDuration = w.reloadTime;
  aim.reloadTimer = w.reloadTime;
  uiTick.value++;
}

function firePrimary(): void {
  if (engine.paused || engine.outcome || caseOpen.value) return;
  const slot = engine.activeSlot;
  if (slot.kind === 'heal') {
    const ev = engine.useHeal();
    if (ev) spawnEventFeedback([ev], stageSize.value.width / 2, stageSize.value.height / 2);
    uiTick.value++;
    return;
  }

  const w = currentWeapon();
  if (aim.reloading || aim.fireCooldown > 0) return;
  if (w.paradigm === 'charge_pierce' || w.paradigm === 'beam') return;

  if (w.resType === 'ammo') {
    const pool = engine.activeAmmo;
    if (!pool || pool.mag <= 0) {
      aim.fireCooldown = 0.18;
      startReload();
      return;
    }
  } else if (w.resType === 'mana') {
    if (aim.mana < (w.manaCost ?? 14)) return;
    aim.mana -= w.manaCost ?? 14;
  } else if (w.resType === 'consumable' && engine.flashCount <= 0) {
    return;
  }

  aim.fireCooldown = 60 / w.rpm;
  const screenAim = getAimScreenPos({ mouseX, mouseY }, aim);
  const muzzle = getMuzzleScreen();
  applyRecoilImpulse(aim, w, juice);

  if (w.optic === 'ghost_ring') {
    aim.vmPump = 1;
    later(() => {
      if (juice.vfx) vfx.spawnShell('12g', muzzle.x + 18, muzzle.y + 18);
    }, 200);
  } else if (w.optic === 'scope') {
    aim.vmBolt = 1;
    later(() => {
      if (juice.vfx && w.shell) vfx.spawnShell(w.shell, muzzle.x + 18, muzzle.y + 18);
    }, 260);
  } else if (w.shell && juice.vfx) {
    vfx.spawnShell(w.shell, muzzle.x + 14, muzzle.y + 16);
  }

  if (juice.flash && juice.vfx && w.paradigm !== 'melee') {
    vfx.spawnSmoke(muzzle.x, muzzle.y, w.optic === 'ghost_ring' ? 8 : 3, 'smoke');
  }

  const projections = computeEnemyProjections();
  const hitboxes = buildScreenHitboxes(projections);

  if (w.paradigm === 'melee') {
    const hits = queryHitboxes(screenAim.x, screenAim.y, hitboxes, false);
    const evs = engine.fireWeapon(
      w,
      hits.map((h) => ({ enemyUid: h.targetId, part: h.part })),
    );
    spawnEventFeedback(evs, screenAim.x, screenAim.y);
  } else if (w.id === 'flare' || w.id === 'm79_launcher' || w.id === 'fire_tome') {
    if (w.resType === 'ammo' && w.ammoPool) {
      const pool = engine.ammoPools[w.ammoPool];
      if (pool) pool.mag = Math.max(0, pool.mag - 1);
      engine.stats.shotsFired++;
    } else if (w.resType === 'consumable') {
      engine.flashCount = Math.max(0, engine.flashCount - 1);
      engine.stats.shotsFired++;
      engine.selectSlot(0);
    }
    const flightTime = w.id === 'fire_tome' ? 0.34 : 0.48;
    const g = w.id === 'fire_tome' ? 0 : 760;
    vfx.projectiles.push({
      type: w.id === 'flare' ? 'flashbang' : w.id === 'fire_tome' ? 'fireball' : 'grenade',
      x: muzzle.x,
      y: muzzle.y,
      vx: (screenAim.x - muzzle.x) / flightTime,
      vy: (screenAim.y - muzzle.y - 0.5 * g * flightTime * flightTime) / flightTime,
      g,
      life: flightTime,
      maxLife: flightTime,
      damage: w.damage,
      radius: 10,
      aoeRadius: w.aoeRadius ?? 160,
    });
  } else if (w.id === 'storm_staff') {
    const hits = queryHitboxes(screenAim.x, screenAim.y, hitboxes, false);
    const targetId = hits[0]?.targetId ?? engine.livingEnemies[0]?.uid;
    if (targetId) {
      const c = getEnemyCenterScreen(targetId) ?? screenAim;
      if (juice.vfx) vfx.spawnLightning(muzzle.x, muzzle.y, c.x, c.y, '#38bdf8', 3);
      const evs = engine.resolveChainLightning(targetId, w.damage, 3);
      spawnEventFeedback(evs, c.x, c.y);
    }
  } else if (w.id === 'astral_wand') {
    if (lockedEnemyUids.length > 0) fireLockedMissiles();
    else {
      const targetId = engine.livingEnemies[0]?.uid ?? null;
      const dest = targetId ? getEnemyCenterScreen(targetId) ?? screenAim : screenAim;
      vfx.projectiles.push({
        type: 'missile',
        p0x: muzzle.x,
        p0y: muzzle.y,
        cx: (muzzle.x + dest.x) / 2 - 120,
        cy: Math.min(muzzle.y, dest.y) - 100,
        tx: dest.x,
        ty: dest.y,
        targetId,
        x: muzzle.x,
        y: muzzle.y,
        vx: 0,
        vy: 0,
        g: 0,
        t: 0,
        speed: 2.3,
        trail: [],
        damage: w.damage,
        radius: 5,
        aoeRadius: 0,
        life: 1,
        maxLife: 1,
      });
    }
  } else {
    // Hitscan single bullet or 8-pellet shotgun
    const pellets = samplePelletPoints(screenAim, w, aim, juice);
    const hitList: Array<{ enemyUid: string; part: Part }> = [];
    for (const p of pellets) {
      const res = queryHitboxes(p.sx, p.sy, hitboxes, !!w.pierce);
      for (const h of res) {
        hitList.push({ enemyUid: h.targetId, part: h.part });
      }
    }
    const evs = engine.fireWeapon(w, hitList);
    spawnEventFeedback(evs, screenAim.x, screenAim.y);
  }
  uiTick.value++;
}

function fireLockedMissiles(): void {
  const list = [...lockedEnemyUids];
  lockedEnemyUids = [];
  const muzzle = getMuzzleScreen();
  list.forEach((uid, i) => {
    later(() => {
      if (aim.mana >= 8) aim.mana -= 8;
      const dest = getEnemyCenterScreen(uid) ?? { x: stageSize.value.width / 2, y: stageSize.value.height / 2 };
      vfx.projectiles.push({
        type: 'missile',
        p0x: muzzle.x,
        p0y: muzzle.y,
        cx: (muzzle.x + dest.x) / 2 + (i % 2 === 0 ? -130 : 130),
        cy: Math.min(muzzle.y, dest.y) - 110,
        tx: dest.x,
        ty: dest.y,
        targetId: uid,
        x: muzzle.x,
        y: muzzle.y,
        vx: 0,
        vy: 0,
        g: 0,
        t: 0,
        speed: 2.2,
        trail: [],
        damage: 42,
        radius: 5,
        aoeRadius: 0,
        life: 1,
        maxLife: 1,
      });
    }, i * 65);
  });
}

function fireRailgun(charge: number): void {
  const w = currentWeapon();
  if (charge < 0.25) return;
  aim.fireCooldown = 0.65;
  const sa = getAimScreenPos({ mouseX, mouseY }, aim);
  const muzzle = getMuzzleScreen();
  if (juice.shakeScale > 0) aim.shakePower = Math.max(aim.shakePower, 20 * juice.shakeScale);
  if (juice.hitstop) aim.hitstopTimer = 0.04;
  if (juice.vfx) vfx.spawnRailBeam(muzzle.x, muzzle.y, sa.x, sa.y);

  const hitboxes = buildScreenHitboxes(computeEnemyProjections());
  const hits = queryHitboxes(sa.x, sa.y, hitboxes, true);
  const evs = engine.fireWeapon(
    w,
    hits.map((h) => ({ enemyUid: h.targetId, part: h.part })),
    { damageMult: 0.55 + charge * 0.7, apOverride: true, consumeResource: true },
  );
  spawnEventFeedback(evs, sa.x, sa.y);
  uiTick.value++;
}

function toggleCase(open?: boolean): void {
  caseOpen.value = open ?? !caseOpen.value;
  engine.paused = caseOpen.value;
  if (caseOpen.value) {
    mouseDown = false;
    rmbDown = false;
    adsToggleTarget = false;
    pick.value = null;
    caseRev.value++;
  } else {
    engine.syncFromBoard();
    caseRev.value++;
  }
  uiTick.value++;
}

function autoEquipBestMods(): void {
  const board = engine.board;
  // Move core weapons + laser/speed_loader/shotgun_choke onto board if in tray
  const placements: Array<{ id: string; x: number; y: number; rot: number }> = [
    { id: 'sls_pistol', x: 0, y: 0, rot: 0 },
    { id: 'laser_sight', x: 2, y: 0, rot: 2 },
    { id: 'speed_loader', x: 2, y: 1, rot: 2 },
    { id: 'precision_core', x: 0, y: 2, rot: 3 },
    { id: 'm870_shotgun', x: 3, y: 0, rot: 0 },
    { id: 'shotgun_choke', x: 6, y: 0, rot: 2 },
    { id: 'ward', x: 3, y: 2, rot: 0 },
  ];
  for (const p of placements) {
    const existing = board.placed.find((i) => i.id === p.id);
    if (existing) board.moveToTray(existing.uid);
  }
  for (const p of placements) {
    const t = board.tray.find((i) => i.id === p.id);
    if (t) board.placeFromTray(t.uid, p.x, p.y, p.rot);
  }
  engine.syncFromBoard();
  caseRev.value++;
  caseHint.value = '已一键装配：银鹰手枪（激光瞄具 + 快装器 + 精准机芯）+ M870（收束器 + 护盾机芯）';
  uiTick.value++;
}

function onPickBoard(inst: CaseInstance): void {
  pick.value = { mode: 'board', uid: inst.uid, itemId: inst.id, rotation: inst.rotation };
}

function onPickTray(inst: CaseInstance): void {
  pick.value = { mode: 'tray', uid: inst.uid, itemId: inst.id, rotation: inst.rotation };
}

function onPlaceAt(x: number, y: number): void {
  const p = pick.value;
  if (!p) return;
  const res =
    p.mode === 'board'
      ? engine.board.moveOnBoard(p.uid, x, y, p.rotation)
      : engine.board.placeFromTray(p.uid, x, y, p.rotation);
  if (res.ok) {
    pick.value = null;
    engine.syncFromBoard();
    caseRev.value++;
    caseHint.value = '摆放已生效，关闭手提箱后立即应用至 2D FPS 武器！';
    uiTick.value++;
  } else {
    caseHint.value = '格位不足或重叠，请旋转 (R) 或换位置。';
  }
}

function rotatePick(): void {
  if (pick.value) pick.value.rotation = (pick.value.rotation + 1) % 4;
}

function resetWave(key: ArenaWaveKey = waveKey.value): void {
  waveKey.value = key;
  engine.resetWave(key);
  vfx.clear();
  lockedEnemyUids = [];
  damageLog = [];
  aim.reloading = false;
  aim.heat = 0;
  aim.overheated = false;
  aim.mana = 100;
  uiTick.value++;
}

function switchPack(pack: ArenaWeaponPack): void {
  weaponPack.value = pack;
  engine.setWeaponPack(pack);
  aim.reloading = false;
  lockedEnemyUids = [];
  uiTick.value++;
}

function applyPreset(key: FpsJuicePresetKey): void {
  activePreset.value = key;
  const p = FPS_JUICE_PRESETS[key];
  juice.shakeScale = p.shakeScale;
  juice.hitstop = p.hitstop;
  juice.vfx = p.vfx;
  juice.flash = p.flash;
  juice.sway = p.sway;
}

function updateSizes(): void {
  if (!stageEl.value) return;
  const rect = stageEl.value.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  stageSize.value = { width: rect.width, height: rect.height };
  corridor3d?.resize(rect.width, rect.height);
  const c = fpsCanvasEl.value;
  if (c) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.floor(rect.width * dpr);
    c.height = Math.floor(rect.height * dpr);
    const ctx = c.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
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

  const w = currentWeapon();
  const rmbActive = !caseOpen.value && !aim.reloading && (juice.adsMode === 'hold' ? rmbDown : adsToggleTarget);

  const aimStep = stepFpsAim(
    aim,
    w,
    juice,
    { mouseX, mouseY, mouseDown: mouseDown && !caseOpen.value, rmbActive, shiftDown },
    rawDt,
    getViewport(),
    { allowPan: false, canHoldBreath: w.optic === 'scope' || aim.adsProgress > 0.6 },
  );

  if (aimStep.reloadCompleted) {
    engine.completeReload();
    uiTick.value++;
  }
  if (aimStep.firedRailCharge >= 0.25) fireRailgun(aimStep.firedRailCharge);
  if (aimStep.firedMeteorCharge > 0.15) {
    const sa = getAimScreenPos({ mouseX, mouseY }, aim);
    const muzzle = getMuzzleScreen();
    aim.mana = Math.max(0, aim.mana - 28);
    vfx.projectiles.push({
      type: 'fireball',
      x: muzzle.x,
      y: muzzle.y,
      vx: (sa.x - muzzle.x) / 0.42,
      vy: (sa.y - muzzle.y) / 0.42,
      g: 0,
      life: 0.42,
      maxLife: 0.42,
      damage: 145,
      radius: 26,
      aoeRadius: 210,
    });
  }

  if (!caseOpen.value && !aimStep.frozenByHitstop) {
    const dt = aimStep.dt;
    aim.beamActive = false;

    if (w.id === 'helios' && mouseDown && !aim.overheated) {
      aim.beamActive = true;
      const overdrive = rmbActive;
      aim.heat += dt * (overdrive ? 42 : 25);
      if (aim.heat >= 100) {
        aim.heat = 100;
        aim.overheated = true;
        if (juice.vfx) vfx.spawnSmoke(stageSize.value.width * 0.6, stageSize.value.height * 0.72, 10, 'steam');
      }
      aim.beamTickTimer -= dt;
      if (aim.beamTickTimer <= 0) {
        aim.beamTickTimer = 0.08;
        const sa = getAimScreenPos({ mouseX, mouseY }, aim);
        const hits = queryHitboxes(sa.x, sa.y, buildScreenHitboxes(computeEnemyProjections()), false);
        const evs = engine.fireWeapon(
          w,
          hits.map((h) => ({ enemyUid: h.targetId, part: h.part })),
          { consumeResource: false, damageMult: overdrive ? 1.6 : 1, apOverride: overdrive },
        );
        spawnEventFeedback(evs, sa.x, sa.y);
        uiTick.value++;
      }
    }

    if (w.id === 'frost_prism' && mouseDown && aim.mana > 3) {
      aim.beamActive = true;
      aim.mana = Math.max(0, aim.mana - dt * 14);
      aim.beamTickTimer -= dt;
      if (aim.beamTickTimer <= 0) {
        aim.beamTickTimer = 0.09;
        const sa = getAimScreenPos({ mouseX, mouseY }, aim);
        const hits = queryHitboxes(sa.x, sa.y, buildScreenHitboxes(computeEnemyProjections()), false);
        const evs = engine.fireWeapon(
          w,
          hits.map((h) => ({ enemyUid: h.targetId, part: h.part })),
          { consumeResource: false, chillAdd: 26 },
        );
        spawnEventFeedback(evs, sa.x, sa.y);
        uiTick.value++;
      }
    }

    if (w.id === 'astral_wand') {
      if (rmbActive && lockedEnemyUids.length < 6) {
        lockScanCooldown -= rawDt;
        if (lockScanCooldown <= 0) {
          const sa = getAimScreenPos({ mouseX, mouseY }, aim);
          const hit = queryHitboxes(sa.x, sa.y, buildScreenHitboxes(computeEnemyProjections()), false)[0];
          if (hit) {
            lockedEnemyUids.push(hit.targetId);
            lockScanCooldown = 0.16;
          }
        }
      } else if (!rmbActive && lockedEnemyUids.length > 0) {
        fireLockedMissiles();
      }
    } else {
      lockedEnemyUids = [];
    }

    if (mouseDown && w.auto && aim.fireCooldown <= 0 && !aim.reloading) {
      firePrimary();
    }

    const impacts = stepProjectiles(vfx.projectiles, dt, (id) => getEnemyCenterScreen(id));
    for (const ev of impacts) {
      const p = ev.projectile;
      if (p.type === 'flashbang') {
        const res = engine.triggerFlashbang();
        spawnEventFeedback([res], ev.x, ev.y);
      } else if (p.type === 'grenade') {
        const res = engine.triggerAoeDamage(p.damage, { labelPrefix: '爆炸', color: '#fbbf24' });
        if (juice.vfx) vfx.spawnShockwave(ev.x, ev.y, p.aoeRadius || 160, '#fbbf24');
        spawnEventFeedback(res, ev.x, ev.y);
      } else if (p.type === 'fireball') {
        const res = engine.triggerAoeDamage(p.damage, { burn: true, labelPrefix: '烈焰', color: '#fb923c' });
        if (juice.vfx) vfx.spawnShockwave(ev.x, ev.y, p.aoeRadius || 140, '#f97316');
        spawnEventFeedback(res, ev.x, ev.y);
      } else if (p.type === 'icelance') {
        const hits = queryHitboxes(ev.x, ev.y, buildScreenHitboxes(computeEnemyProjections()), false);
        const res = engine.fireWeapon(
          w,
          hits.map((h) => ({ enemyUid: h.targetId, part: h.part })),
          { consumeResource: false, damageMult: 4.5, apOverride: true, shatter: true, chillAdd: 40 },
        );
        spawnEventFeedback(res, ev.x, ev.y);
      } else if (p.type === 'missile' && p.targetId) {
        const res = engine.fireWeapon(
          w,
          [{ enemyUid: p.targetId, part: 'body' }],
          { consumeResource: false, apOverride: true },
        );
        spawnEventFeedback(res, ev.x, ev.y);
      }
      uiTick.value++;
    }

    const simEvents = engine.step(dt);
    if (simEvents.length > 0) {
      spawnEventFeedback(simEvents, stageSize.value.width / 2, stageSize.value.height / 2);
      uiTick.value++;
    }

    vfx.step(dt, rawDt);
  }

  // Render 3D corridor synced with live ADS zoom & recoil
  const living = engine.livingEnemies;
  const closestDist = living[0]?.distance ?? 9;
  const zoom = computeZoom(w, aim.adsProgress);
  if (corridor3d && !caseOpen.value) {
    corridor3d.render({
      timeMs: now,
      closestDistance: closestDist,
      withdrawing: engine.withdrawing,
      retreatRatio: engine.retreatMs / engine.exitMs,
      lightX: stageSize.value.width > 0 ? mouseX / stageSize.value.width : 0.5,
      lightY: stageSize.value.height > 0 ? mouseY / stageSize.value.height : 0.45,
      muzzleFlash: juice.flash ? Math.min(1, aim.flashTimer * 18) : 0,
      recoilKick: Math.min(1, aim.vmKick / 40),
      hitShake: Math.min(1, aim.shakePower / 18),
      parryFlash: 0,
      dangerIntensity: engine.hp <= 35 ? 0.85 : living.some((e) => engine.isEnemyInYellowWindow(e)) ? 0.7 : 0,
      reducedMotion: !juice.sway,
      adsZoom: zoom,
      aimPanX: stageSize.value.width > 0 ? ((mouseX - stageSize.value.width / 2) / (stageSize.value.width / 2)) * aim.adsProgress : 0,
      aimPanY: stageSize.value.height > 0 ? ((mouseY - stageSize.value.height / 2) / (stageSize.value.height / 2)) * aim.adsProgress : 0,
      recoilPitch: -aim.recoilPitch * 0.0014,
      recoilYaw: aim.recoilYaw * 0.0014,
      flashColorHex: hexColorToNumber(w.flashColor),
    });
  }

  renderOverlayCanvas(now);
  damageLog = damageLog.filter((d) => now - d.time <= 2000);
  rafId = requestAnimationFrame(tick);
}

function renderOverlayCanvas(now: number): void {
  const c = fpsCanvasEl.value;
  if (!c) return;
  const ctx = c.getContext('2d');
  if (!ctx) return;

  const width = stageSize.value.width;
  const height = stageSize.value.height;
  ctx.clearRect(0, 0, width, height);

  const w = currentWeapon();
  const screenAim = getAimScreenPos({ mouseX, mouseY }, aim);
  const muzzle = getMuzzleScreen();
  const inScope = w.optic === 'scope' && aim.adsProgress > 0.58;

  const beamDraw = aim.beamActive
    ? {
        x1: muzzle.x,
        y1: muzzle.y,
        x2: screenAim.x,
        y2: screenAim.y,
        frost: w.id === 'frost_prism',
        focused: aim.adsProgress > 0.5,
      }
    : undefined;
  vfx.drawBeamsAndProjectiles(ctx, beamDraw);
  vfx.drawParticles(ctx, 'world');
  vfx.drawShells(ctx);
  vfx.drawParticles(ctx, 'screen');
  vfx.drawTexts(ctx);

  // Use procedural canvas viewmodel for scope/experimental weapons, photoreal hands.png for RE4R weapons
  if (inScope) {
    drawSniperScopeOverlay(ctx, aim, screenAim, { width, height }, now);
  } else if (!w.re4HandKind) {
    drawSpectrumViewmodel(ctx, w, aim, screenAim, { width, height }, juice, now);
  } else if (aim.flashTimer > 0 && juice.flash) {
    const fr = w.re4HandKind === 'spread' ? 88 : 56;
    const fg = ctx.createRadialGradient(muzzle.x, muzzle.y, 4, muzzle.x, muzzle.y, fr);
    fg.addColorStop(0, '#ffffff');
    fg.addColorStop(0.35, w.flashColor);
    fg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.arc(muzzle.x, muzzle.y, fr, 0, Math.PI * 2);
    ctx.fill();
  }

  if ((w.id === 'flare' || w.id === 'm79_launcher') && aim.adsProgress > 0.25) {
    drawGrenadeArcPreview(
      ctx,
      screenAim,
      { width, height },
      w.id === 'flare' ? 'rgba(125, 211, 252, 0.72)' : 'rgba(251, 191, 36, 0.7)',
      w.id === 'flare' ? 42 : 30,
    );
  }

  if (w.id === 'astral_wand' && lockedEnemyUids.length > 0) {
    const pts = lockedEnemyUids
      .map((id) => getEnemyCenterScreen(id))
      .filter((p): p is { x: number; y: number } => !!p);
    drawLockOnReticles(ctx, pts);
  }

  // Hover inspection hint (non-locking!)
  const hovered = queryHitboxes(screenAim.x, screenAim.y, buildScreenHitboxes(computeEnemyProjections()), false)[0];
  let hoverLabel = '';
  let isOutOfRange = false;
  if (hovered) {
    const foe = engine.livingEnemies.find((e) => e.uid === hovered.targetId);
    if (foe) {
      isOutOfRange = foe.distance > w.range;
      hoverLabel = `${foe.uid} ${labels[hovered.part]} · ${foe.distance.toFixed(1)}m${isOutOfRange ? ' 超距' : ''}`;
    }
  }

  const ammoPool = engine.activeAmmo;
  drawDynamicReticle(ctx, w, aim, screenAim, juice, {
    inScope,
    re4Style: true,
    muzzleOrigin: muzzle,
    isEmpty: w.resType === 'ammo' && !!ammoPool && ammoPool.mag <= 0,
    isOutOfRange,
    hoverLabel,
  });
}

// Computed view bindings
const projectedEnemies = computed(() => {
  void uiTick.value;
  return computeEnemyProjections();
});

const worldTransformStyle = computed(() => {
  const w = currentWeapon();
  const zoom = computeZoom(w, aim.adsProgress);
  const cx = stageSize.value.width / 2;
  const cy = stageSize.value.height / 2;
  const panX = (mouseX - cx) * 0.08 * aim.adsProgress;
  const panY = (mouseY - cy) * 0.06 * aim.adsProgress;
  return {
    transform: `translate3d(${(aim.shakeX - panX * zoom).toFixed(1)}px, ${(aim.shakeY - panY * zoom).toFixed(1)}px, 0) scale(${zoom.toFixed(3)})`,
  };
});

const gripStyle = computed(() => {
  void uiTick.value;
  const w = currentWeapon();
  if (!handsUrl || !w.re4HandKind) return null;
  const wv = resolveWeaponVisual({
    uid: w.id,
    name: w.name,
    ammo: w.resType === 'durability' ? null : 10,
    draw: 0,
    cooldown: 1000,
    remaining: 0,
    status: '就绪',
    cores: [],
  });
  const lower = aim.vmKick * 0.4 + (aim.reloading ? 24 : 0) + Math.sin(aim.vmPump * Math.PI) * 18;
  const rot = aim.vmKick * (w.re4HandKind === 'spread' ? 0.32 : 0.2);
  return {
    backgroundImage: `url(${handsUrl})`,
    left: `${wv.x * 100}%`,
    bottom: `${wv.bottomPx}px`,
    width: `${wv.width * 100}%`,
    transform:
      engine.guardRemainingMs > 0
        ? undefined
        : `translate(-50%, ${lower.toFixed(1)}%) rotate(${rot.toFixed(1)}deg)`,
  };
});

const ecgTone = computed(() => (engine.hp <= 35 ? 'danger' : engine.hp <= 60 ? 'caution' : 'fine'));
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

const activeAmmoReadout = computed(() => {
  void uiTick.value;
  const w = currentWeapon();
  if (w.resType === 'ammo') {
    const pool = engine.activeAmmo;
    return { main: pool ? String(pool.mag).padStart(2, '0') : '00', sub: pool ? `/ ${pool.reserve}` : '', empty: !!pool && pool.mag <= 0 };
  }
  if (w.resType === 'heat') return { main: `${Math.round(aim.heat)}%`, sub: aim.overheated ? '过热' : 'HEAT', empty: aim.overheated };
  if (w.resType === 'mana') return { main: String(Math.round(aim.mana)), sub: 'MANA', empty: aim.mana < 10 };
  if (w.resType === 'consumable') return { main: String(engine.flashCount), sub: '枚', empty: engine.flashCount <= 0 };
  return { main: String(engine.knife), sub: '耐久', empty: engine.knife < 2 };
});

const activeModBadges = computed(() => {
  void uiTick.value;
  return engine.activeMods[currentWeapon().id]?.activeLabels ?? [];
});

const accuracyPct = computed(() => {
  void uiTick.value;
  return engine.stats.shotsFired > 0
    ? Math.round((engine.stats.shotsHit / engine.stats.shotsFired) * 100)
    : 0;
});

const liveDps = computed(() => {
  void animTimeMs.value;
  return Math.round(damageLog.reduce((s, d) => s + d.dmg, 0) / 2);
});

const slotArt = (name: string) => resolveItemArt(name.replace(/\(9mm\)/gi, ''));
const slotGlyph = (weaponId?: string): string | null => {
  switch (weaponId) {
    case 'x09': return '═';
    case 'helios': return '◈';
    case 'fire_tome': return '炎';
    case 'storm_staff': return '电';
    case 'astral_wand': return '星';
    case 'frost_prism': return '冰';
    case 'vector_smg': return 'SMG';
    case 'm24_sniper': return 'SR';
    case 'm79_launcher': return 'GL';
    default: return null;
  }
};
const slotShortLabel = (label: string): string => {
  if (/Helios/i.test(label)) return '激光';
  if (/X-09/i.test(label)) return '轨炮';
  if (/Vector/i.test(label)) return '冲锋';
  if (/M24/i.test(label)) return '狙击';
  if (/M79/i.test(label)) return '榴弹';
  if (/M870/i.test(label)) return '霰弹';
  return label.slice(0, 4);
};
const execTarget = computed(() => {
  void uiTick.value;
  return engine.getExecutionTarget();
});
const urgentEnemy = computed(() => {
  void uiTick.value;
  return engine.livingEnemies.find((e) => e.chargeMs > 0 && !e.defended) ?? null;
});

function onMouseMove(e: MouseEvent): void {
  const rect = stageEl.value?.getBoundingClientRect();
  if (!rect) return;
  mouseX = e.clientX - rect.left;
  mouseY = e.clientY - rect.top;
}

function onMouseDown(e: MouseEvent): void {
  if (caseOpen.value) return;
  if (e.button === 0) {
    mouseDown = true;
    firePrimary();
  } else if (e.button === 2) {
    const w = currentWeapon();
    if (w.id === 'storm_staff') {
      if (aim.mana >= 28) {
        aim.mana -= 28;
        const hits = queryHitboxes(mouseX, mouseY, buildScreenHitboxes(computeEnemyProjections()), false);
        const tid = hits[0]?.targetId ?? engine.livingEnemies[0]?.uid;
        if (tid) spawnEventFeedback(engine.resolveChainLightning(tid, 75, 4), mouseX, mouseY);
      }
      return;
    }
    if (w.id === 'frost_prism') {
      const muzzle = getMuzzleScreen();
      vfx.projectiles.push({
        type: 'icelance',
        x: muzzle.x,
        y: muzzle.y,
        vx: (mouseX - muzzle.x) / 0.2,
        vy: (mouseY - muzzle.y) / 0.2,
        g: 0,
        life: 0.2,
        maxLife: 0.2,
        damage: 55,
        radius: 6,
        aoeRadius: 0,
      });
      return;
    }
    if (juice.adsMode === 'hold') rmbDown = true;
    else adsToggleTarget = !adsToggleTarget;
  }
}

function onMouseUp(e: MouseEvent): void {
  if (e.button === 0) mouseDown = false;
  if (e.button === 2 && juice.adsMode === 'hold') rmbDown = false;
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.code === 'Tab' || e.code === 'Escape') {
    e.preventDefault();
    if (e.code === 'Escape' && pick.value) {
      pick.value = null;
      return;
    }
    toggleCase();
    return;
  }
  if (caseOpen.value) {
    if (e.code === 'KeyR') rotatePick();
    return;
  }
  if (e.key >= '1' && e.key <= '6') {
    engine.selectSlot(Number(e.key) - 1);
    aim.reloading = false;
    uiTick.value++;
  } else if (e.code === 'KeyR') {
    startReload();
  } else if (e.code === 'Space') {
    e.preventDefault();
    const ev = engine.triggerGuard();
    if (ev) spawnEventFeedback([ev], stageSize.value.width / 2, stageSize.value.height / 2);
    uiTick.value++;
  } else if (e.code === 'KeyF') {
    const ev = engine.triggerExecute();
    if (ev) spawnEventFeedback([ev], stageSize.value.width / 2, stageSize.value.height / 2);
    uiTick.value++;
  } else if (e.code === 'KeyS') {
    engine.withdrawing = true;
  } else if (e.code === 'KeyE') {
    if (juice.adsMode === 'hold') rmbDown = true;
    else adsToggleTarget = !adsToggleTarget;
  } else if (e.key === 'Shift') {
    shiftDown = true;
  }
}

function onKeyUp(e: KeyboardEvent): void {
  if (e.code === 'KeyS') engine.withdrawing = false;
  if (e.key === 'Shift') shiftDown = false;
  if (e.code === 'KeyE' && juice.adsMode === 'hold') rmbDown = false;
}

function togglePanel(): void {
  panelOpen.value = !panelOpen.value;
  window.setTimeout(updateSizes, 40);
}

const debugHost = window as unknown as Record<string, unknown>;
onMounted(() => {
  initCorridor();
  updateSizes();
  if (typeof ResizeObserver !== 'undefined' && stageEl.value) {
    resizeObserver = new ResizeObserver(() => updateSizes());
    resizeObserver.observe(stageEl.value);
  }
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  debugHost.__re4ArenaDebug = () => {
    const rect = stageEl.value?.getBoundingClientRect();
    const hitboxes = buildScreenHitboxes(computeEnemyProjections());
    return {
      waveKey: waveKey.value,
      weaponPack: weaponPack.value,
      activeWeaponId: currentWeapon().id,
      hp: engine.hp,
      knife: engine.knife,
      paused: engine.paused,
      caseOpen: caseOpen.value,
      outcome: engine.outcome,
      ammo: engine.activeAmmo ? { ...engine.activeAmmo } : null,
      stats: { ...engine.stats },
      enemies: engine.livingEnemies.map((e) => ({
        uid: e.uid,
        hp: e.hp,
        stance: e.stance,
        distance: e.distance,
        downMs: e.downMs,
        frozenTimer: e.frozenTimer,
      })),
      partPoint: (uid: string, part: Part) => {
        const t = hitboxes.find((h) => h.id === uid);
        const box = t?.boxes.find((b) => b.part === part) ?? t?.boxes[0];
        if (!box || !rect) return null;
        return { x: rect.left + box.x + box.w / 2, y: rect.top + box.y + box.h / 2 };
      },
    };
  };
  lastFrameTs = performance.now();
  rafId = requestAnimationFrame(tick);
});

onUnmounted(() => {
  cancelAnimationFrame(rafId);
  for (const id of pendingTimers) window.clearTimeout(id);
  pendingTimers.clear();
  resizeObserver?.disconnect();
  corridor3d?.dispose();
  corridor3d = null;
  window.removeEventListener('mouseup', onMouseUp);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  delete debugHost.__re4ArenaDebug;
});
</script>

<template>
  <div
    class="ra-shell"
    :class="{ 'is-low-hp': engine.hp <= 35, 'is-blind': engine.blindMs > 0 }"
    :style="{ '--foam-bg': `url(${FOAM_BG})` }"
    data-testid="re4-arena"
  >
    <!-- Main 3D Corridor + RE4R 2D FPS Stage -->
    <main class="ra-main">
      <div
        ref="stageEl"
        class="ra-stage"
        :class="{ 'is-paused': caseOpen || !!engine.outcome }"
        @mousemove="onMouseMove"
        @mousedown="onMouseDown"
        @contextmenu.prevent
      >
        <!-- Top Overlay Banner -->
        <header class="ra-top">
          <div class="ra-chip">
            <span class="ra-dot" />
            <strong>RE4R 2D FPS</strong>
            <span class="ra-dim">{{ currentWeapon().name }}</span>
          </div>

          <div v-if="urgentEnemy" class="ra-alert" :class="{ 'is-yellow': engine.isEnemyInYellowWindow(urgentEnemy) }">
            <b>{{ urgentEnemy.uid }} {{ urgentEnemy.spec.ranged ? '飞斧蓄力' : '近身前摇' }}</b>
            <span>[SPACE] {{ engine.isEnemyInYellowWindow(urgentEnemy) ? '完美弹反' : '短刀格挡' }}</span>
          </div>
          <div v-else-if="execTarget" class="ra-alert is-exec">
            <b>{{ execTarget.uid }} 已跪倒</b>
            <span>[F] 体术处决</span>
          </div>

          <div class="ra-top-actions">
            <button type="button" class="ra-btn" data-testid="arena-case-btn" @mousedown.stop @click="toggleCase()">
              <kbd>TAB</kbd> 手提箱
            </button>
            <button type="button" class="ra-btn" @mousedown.stop @click="togglePanel">
              {{ panelOpen ? '收起实验室' : '实验室' }}
            </button>
          </div>
        </header>

        <!-- World Layer: Corridor3D + Ganado/Chainsaw 5-pose Sprites + Foreground hands.png -->
        <div class="ra-world" :style="worldTransformStyle">
          <div ref="corridorHostEl" class="ra-corridor-3d" />
          <img v-if="useFallback && fallbackBackdropUrl" class="ra-corridor-fallback" :src="fallbackBackdropUrl" alt="" />
          <div class="ra-vignette" />

          <!-- Living Enemies -->
          <div
            v-for="item in projectedEnemies"
            :key="item.enemy.uid"
            class="ra-enemy"
            :class="{
              'is-hit': item.enemy.hitFlash > 0.2,
              'is-down': item.enemy.downMs > 0,
              'is-frozen': item.enemy.frozenTimer > 0,
              'is-chilled': item.enemy.chill > 20,
              'is-burning': item.enemy.burnTimer > 0,
            }"
            :style="{
              left: (item.proj.x * 100).toFixed(2) + '%',
              top: (item.proj.y * 100).toFixed(2) + '%',
              height: (item.proj.height * 100).toFixed(2) + '%',
              zIndex: item.proj.zIndex,
              backgroundImage: `url(${spriteUrls[item.vis.sheet]})`,
              backgroundPosition: `${item.vis.pose * 25}% bottom`,
            }"
          >
            <div class="ra-enemy-badge">
              <span>{{ item.enemy.uid }} {{ item.enemy.revealed ? item.enemy.spec.name : '未知' }}</span>
              <small>{{ item.enemy.distance.toFixed(1) }}m</small>
              <div class="ra-enemy-hp">
                <i :style="{ width: Math.max(0, (item.enemy.hp / item.enemy.spec.maxHp) * 100) + '%' }" />
              </div>
              <div v-if="item.enemy.chargeMs > 0" class="ra-windup">
                <i
                  :class="{ 'is-yellow': engine.isEnemyInYellowWindow(item.enemy) }"
                  :style="{ width: Math.min(100, (item.enemy.chargeMs / item.enemy.spec.windupMs) * 100) + '%' }"
                />
              </div>
              <em v-if="item.enemy.downMs > 0" class="ra-down-tag">跪倒 [F] 处决</em>
              <em v-else-if="item.enemy.frozenTimer > 0" class="ra-ice-tag">冻结</em>
            </div>
          </div>

          <!-- Photorealistic RE4R foreground hands.png for standard firearms/knife -->
          <div v-if="gripStyle && currentWeapon().optic !== 'scope'" class="ra-hands-layer">
            <div
              class="ra-grip"
              :class="[`kind-${currentWeapon().re4HandKind}`, { 'is-guard': engine.guardRemainingMs > 0 }]"
              :style="gripStyle"
            />
          </div>
        </div>

        <!-- Flashbang whiteout veil -->
        <div v-if="engine.blindMs > 0" class="ra-flash-veil" />

        <!-- Top 2D FPS Canvas Overlay (reticle, laser, shells, smoke, sparks, beams, projectiles, scope) -->
        <canvas ref="fpsCanvasEl" class="ra-fps-canvas" />

        <!-- Outcome Banner -->
        <div v-if="engine.outcome" class="ra-outcome" @mousedown.stop>
          <div class="ra-outcome-card">
            <h2>
              {{ engine.outcome === 'victory' ? '威胁已清除' : engine.outcome === 'evacuated' ? '已脱离走廊' : '重伤倒地' }}
            </h2>
            <p>
              命中率 {{ accuracyPct }}% · 爆头 {{ engine.stats.headshots }} · 脱靶 {{ engine.stats.misses }} · 弹反 {{ engine.stats.parries }} · 处决 {{ engine.stats.executions }}
            </p>
            <button type="button" class="ra-btn is-amber" @click="resetWave()">再来一局</button>
          </div>
        </div>

        <!-- Bottom RE2R/RE4R Survival HUD -->
        <footer class="ra-bottom" @mousedown.stop>
          <div class="ra-ecg" :class="`tone-${ecgTone}`">
            <svg viewBox="0 0 120 28" preserveAspectRatio="none">
              <polyline :points="ecgPolyline" />
            </svg>
            <div class="ra-vitals">
              <span>HP <b>{{ engine.hp }}</b></span>
              <span>STA <b>{{ Math.round(engine.stamina) }}</b></span>
            </div>
          </div>

          <div class="ra-belt">
            <button type="button" class="ra-chip-act" @click="engine.triggerGuard()">
              <img :src="slotArt('制式战术小刀')" alt="刀" />
              <span>格挡 {{ engine.knife }}</span>
            </button>

            <button
              v-for="(slot, idx) in engine.slots"
              :key="slot.key"
              type="button"
              class="ra-slot"
              :class="{ 'is-picked': idx === engine.activeSlotIndex }"
              @click="engine.selectSlot(idx); aim.reloading = false; uiTick++"
            >
              <kbd>{{ idx + 1 }}</kbd>
              <span v-if="slotGlyph(slot.weaponId)" class="ra-slot-glyph" :data-kind="slot.weaponId">{{ slotGlyph(slot.weaponId) }}</span>
              <img v-else :src="slotArt(slot.label)" :alt="slot.label" />
              <small>{{ slotShortLabel(slot.label) }}</small>
              <em v-if="slot.count !== undefined">{{ slot.count }}</em>
            </button>
          </div>

          <div class="ra-weapon-box" :class="{ 'is-empty': activeAmmoReadout.empty }">
            <div class="ra-mod-tags">
              <span v-for="m in activeModBadges" :key="m">{{ m }}</span>
            </div>
            <div class="ra-ammo-row">
              <strong data-testid="arena-ammo">{{ activeAmmoReadout.main }}</strong>
              <small>{{ activeAmmoReadout.sub }}</small>
            </div>
            <span class="ra-subhint">
              {{ aim.reloading ? '换弹中…' : currentWeapon().resType === 'ammo' ? '[R] 换弹 · 右键 ADS' : currentWeapon().badge }}
            </span>
          </div>
        </footer>
      </div>
    </main>

    <!-- RE4R Attache Case Pause Modal (reuses CaseCanvas.vue) -->
    <div v-if="caseOpen" class="ra-case-modal" role="dialog" aria-label="RE4R 手提箱整备">
      <div class="ra-case-card">
        <header>
          <div>
            <h2>RE4R 战术手提箱 · 实时改装同步</h2>
            <p>{{ caseHint }}</p>
          </div>
          <div class="ra-case-actions">
            <button type="button" class="ra-btn is-amber" @click="autoEquipBestMods">一键推荐满配</button>
            <button type="button" class="ra-btn" :disabled="!pick" @click="rotatePick">旋转 (R)</button>
            <button type="button" class="ra-btn" data-testid="arena-case-close" @click="toggleCase(false)">返回战斗 (TAB)</button>
          </div>
        </header>

        <div class="ra-case-body">
          <div class="ra-case-board">
            <CaseCanvas
              :board="engine.board"
              :revision="caseRev"
              :picking="pick"
              :selected-uid="pick?.uid ?? null"
              @pick-board-item="onPickBoard"
              @place-at="onPlaceAt"
              @rotate-request="rotatePick"
              @cancel-pick="pick = null"
            />
          </div>

          <aside class="ra-tray">
            <h3>备品托盘（点选后放入箱中）</h3>
            <div class="ra-tray-list">
              <button
                v-for="item in engine.board.tray"
                :key="item.uid"
                type="button"
                class="ra-tray-item"
                :class="{ 'is-picked': pick?.uid === item.uid }"
                @click="onPickTray(item)"
              >
                <img :src="slotArt(engine.board.getDef(item)?.name ?? item.id)" alt="" />
                <div>
                  <b>{{ engine.board.getDef(item)?.name ?? item.id }}</b>
                  <small>{{ engine.board.getDef(item)?.description }}</small>
                </div>
              </button>
            </div>

            <div class="ra-mod-summary">
              <div><b>银鹰手枪</b>：散布 ×{{ engine.activeMods.sls_pistol?.spreadMult.toFixed(2) }} · 弹容 {{ engine.activeSpecs.sls_pistol?.magSize }} · {{ engine.activeMods.sls_pistol?.hasLaser ? '红点激光已激活' : '无激光' }}</div>
              <div><b>M870 霰弹</b>：散布 ×{{ engine.activeMods.m870_shotgun?.spreadMult.toFixed(2) }} · 伤害 {{ engine.activeSpecs.m870_shotgun?.damage }}</div>
            </div>
          </aside>
        </div>
      </div>
    </div>

    <!-- Collapsible Right Juice Lab & Arena Controls -->
    <aside v-if="panelOpen" class="ra-panel">
      <div class="ra-panel-head">
        <div>
          <h1>RE4R 演练场控制</h1>
          <p>实时 2D FPS · 纯视觉手感</p>
        </div>
        <span class="ra-tag">ARENA</span>
      </div>

      <div class="ra-panel-body">
        <section class="ra-group">
          <label>波次预设</label>
          <div class="ra-grid-2">
            <button
              v-for="w in ARENA_WAVES"
              :key="w.key"
              type="button"
              :class="{ 'is-active': waveKey === w.key }"
              @click="resetWave(w.key)"
            >
              <b>{{ w.label }}</b>
              <small>{{ w.desc }}</small>
            </button>
          </div>
        </section>

        <section class="ra-group">
          <label>武器库模式</label>
          <div class="ra-stack">
            <button
              v-for="pack in [
                { key: 'rpd_case', label: 'RE4R 手提箱标准' },
                { key: 're4_expanded', label: 'RE4R 进阶枪械 (含狙/冲/榴)' },
                { key: 'v2_experimental', label: 'v2 实验重火与元素魔法' },
              ]"
              :key="pack.key"
              type="button"
              :data-testid="`arena-pack-${pack.key}`"
              :class="{ 'is-active': weaponPack === pack.key }"
              @click="switchPack(pack.key as ArenaWeaponPack)"
            >
              {{ pack.label }}
            </button>
          </div>
        </section>

        <section class="ra-group">
          <label>Juice 预设对比</label>
          <div class="ra-grid-3">
            <button :class="{ 'is-active': activePreset === 'raw' }" @click="applyPreset('raw')">纯白盒</button>
            <button :class="{ 'is-active': activePreset === 'tactical' }" @click="applyPreset('tactical')">标准 RE4R</button>
            <button :class="{ 'is-active': activePreset === 'arcade' }" @click="applyPreset('arcade')">狂暴满配</button>
          </div>
          <div class="ra-toggles">
            <label><input v-model="juice.hitstop" type="checkbox" /> 顿帧</label>
            <label><input v-model="juice.vfx" type="checkbox" /> 抛壳/火花</label>
            <label><input v-model="juice.flash" type="checkbox" /> 枪口光照</label>
            <label><input v-model="juice.sway" type="checkbox" /> 呼吸晃动</label>
          </div>
        </section>

        <section class="ra-stats-box">
          <div><span>命中率</span><b class="c-green">{{ accuracyPct }}%</b></div>
          <div><span>脱靶</span><b class="c-red" data-testid="arena-misses">{{ engine.stats.misses }}</b></div>
          <div><span>爆头</span><b class="c-amber">{{ engine.stats.headshots }}</b></div>
          <div><span>弹反</span><b class="c-cyan">{{ engine.stats.parries }}</b></div>
          <div><span>处决</span><b class="c-amber">{{ engine.stats.executions }}</b></div>
          <div><span>DPS</span><b class="c-green">{{ liveDps }}</b></div>
        </section>

        <section class="ra-stack">
          <button type="button" class="ra-btn is-amber" @click="autoEquipBestMods">一键满配手提箱配件</button>
          <button type="button" class="ra-btn" @click="engine.refillAllAmmo(); uiTick++">补满所有弹药</button>
          <button type="button" class="ra-btn" @click="resetWave()">重置当前波次</button>
        </section>

        <section class="ra-log">
          <div v-for="(line, i) in engine.log.slice(0, 6)" :key="i">{{ line }}</div>
        </section>
      </div>
    </aside>
  </div>
</template>

<style scoped>
.ra-shell {
  display: flex;
  width: 100%;
  height: 100%;
  background: #06080b;
  color: #e5e7eb;
  overflow: hidden;
}
.ra-main {
  flex: 1;
  min-width: 0;
  position: relative;
}
.ra-stage {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #050709;
  cursor: none;
}
.ra-stage.is-paused { cursor: default; }

.ra-world {
  position: absolute;
  inset: 0;
  transform-origin: center center;
  will-change: transform;
}
.ra-corridor-3d,
.ra-corridor-fallback {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.ra-vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: radial-gradient(circle at center, transparent 42%, rgba(2, 4, 7, 0.72) 100%);
}
.ra-shell.is-low-hp .ra-vignette {
  box-shadow: inset 0 0 90px rgba(220, 38, 38, 0.45);
}

.ra-enemy {
  position: absolute;
  aspect-ratio: 160 / 300;
  transform: translateX(-50%);
  background-repeat: no-repeat;
  background-size: 500% 100%;
  pointer-events: none;
  transition: filter 0.08s ease;
}
.ra-enemy.is-hit { filter: brightness(1.85) contrast(1.1); }
.ra-enemy.is-chilled { filter: saturate(0.6) hue-rotate(155deg) brightness(1.15); }
.ra-enemy.is-frozen { filter: saturate(1.4) hue-rotate(175deg) brightness(1.35) drop-shadow(0 0 12px #38bdf8); }
.ra-enemy.is-burning { filter: drop-shadow(0 0 14px #f97316); }

.ra-enemy-badge {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 4px);
  transform: translateX(-50%);
  min-width: 104px;
  padding: 3px 6px;
  border-radius: 5px;
  background: rgba(5, 8, 13, 0.78);
  border: 1px solid rgba(148, 163, 184, 0.25);
  font-size: 10px;
  white-space: nowrap;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ra-enemy-badge small { color: #94a3b8; font-family: ui-monospace, Consolas, monospace; }
.ra-enemy-hp,
.ra-windup { height: 4px; background: rgba(15, 23, 42, 0.9); overflow: hidden; border-radius: 2px; }
.ra-enemy-hp i { display: block; height: 100%; background: #ef4444; }
.ra-windup i { display: block; height: 100%; background: #f59e0b; }
.ra-windup i.is-yellow { background: #fef08a; box-shadow: 0 0 8px #fef08a; }
.ra-down-tag { color: #facc15; font-style: normal; font-weight: 700; }
.ra-ice-tag { color: #7dd3fc; font-style: normal; font-weight: 700; }

.ra-hands-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 90;
}
.ra-grip {
  position: absolute;
  aspect-ratio: 1 / 1;
  background-repeat: no-repeat;
  background-size: 200% 200%;
  transform-origin: 50% 85%;
  filter: drop-shadow(0 12px 24px rgba(0, 0, 0, 0.65));
}
.ra-grip.kind-shot { background-position: 0% 0%; }
.ra-grip.kind-spread { background-position: 100% 0%; }
.ra-grip.kind-knife { background-position: 0% 100%; }
.ra-grip.is-guard { background-position: 100% 100%; transform: translate(-50%, 6%) scale(1.06); }

.ra-flash-veil {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: rgba(248, 250, 252, 0.16);
  z-index: 120;
}
.ra-fps-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 140;
}

.ra-top {
  position: absolute;
  top: 10px;
  left: 12px;
  right: 12px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  z-index: 160;
  pointer-events: none;
}
.ra-chip,
.ra-top-actions { display: flex; align-items: center; gap: 8px; pointer-events: auto; }
.ra-chip {
  padding: 5px 10px;
  border-radius: 8px;
  background: rgba(4, 7, 11, 0.8);
  border: 1px solid rgba(148, 163, 184, 0.25);
  font-size: 11px;
}
.ra-dot { width: 7px; height: 7px; border-radius: 50%; background: #f59e0b; }
.ra-dim { color: #fcd34d; }
.ra-alert {
  padding: 5px 12px;
  border-radius: 8px;
  background: rgba(127, 29, 29, 0.85);
  border: 1px solid rgba(248, 113, 113, 0.6);
  font-size: 11px;
  display: flex;
  gap: 8px;
}
.ra-alert.is-yellow { background: rgba(161, 98, 7, 0.92); border-color: #fef08a; color: #fef9c3; }
.ra-alert.is-exec { background: rgba(20, 83, 45, 0.9); border-color: #facc15; color: #fef08a; }

.ra-btn {
  padding: 5px 10px;
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: rgba(12, 18, 28, 0.88);
  font-size: 11px;
  color: #e5e7eb;
}
.ra-btn.is-amber { border-color: rgba(245, 158, 11, 0.55); background: rgba(245, 158, 11, 0.16); color: #fcd34d; }
.ra-btn kbd {
  padding: 1px 4px;
  border-radius: 3px;
  background: #1e293b;
  font-size: 9.5px;
}

.ra-bottom {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 10px;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
  z-index: 160;
  cursor: default;
}
.ra-ecg {
  min-width: 150px;
  padding: 6px 10px;
  border-radius: 9px;
  background: rgba(4, 7, 11, 0.84);
  border: 1px solid rgba(52, 211, 153, 0.35);
}
.ra-ecg.tone-caution { border-color: rgba(251, 191, 36, 0.45); }
.ra-ecg.tone-danger { border-color: rgba(248, 113, 113, 0.6); }
.ra-ecg svg { width: 120px; height: 26px; display: block; }
.ra-ecg polyline { fill: none; stroke: #34d399; stroke-width: 2; }
.ra-ecg.tone-caution polyline { stroke: #fbbf24; }
.ra-ecg.tone-danger polyline { stroke: #f87171; }
.ra-vitals { display: flex; gap: 10px; font-family: ui-monospace, Consolas, monospace; font-size: 11px; color: #94a3b8; }
.ra-vitals b { color: #f8fafc; }

.ra-belt {
  display: flex;
  align-items: flex-end;
  gap: 6px;
  padding: 5px;
  border-radius: 10px;
  background: rgba(4, 7, 11, 0.84);
  border: 1px solid rgba(148, 163, 184, 0.24);
}
.ra-chip-act,
.ra-slot {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 4px 6px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: rgba(15, 23, 42, 0.72);
  color: #cbd5e1;
  font-size: 9.5px;
  min-width: 54px;
}
.ra-chip-act img,
.ra-slot img {
  width: 34px;
  height: 34px;
  object-fit: contain;
  border-radius: 4px;
  background: radial-gradient(circle, rgba(51, 65, 85, 0.72), rgba(15, 23, 42, 0.92));
  padding: 2px;
}
.ra-slot-glyph {
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border-radius: 4px;
  font-family: ui-monospace, Consolas, monospace;
  font-size: 13px;
  font-weight: 700;
  color: #fde68a;
  background: radial-gradient(circle, rgba(56, 189, 248, 0.25), rgba(15, 23, 42, 0.94));
  border: 1px solid rgba(148, 163, 184, 0.28);
}
.ra-slot-glyph[data-kind='fire_tome'] { color: #fb923c; background: radial-gradient(circle, rgba(249, 115, 22, 0.3), rgba(15, 23, 42, 0.94)); }
.ra-slot-glyph[data-kind='storm_staff'] { color: #38bdf8; }
.ra-slot-glyph[data-kind='astral_wand'] { color: #e879f9; background: radial-gradient(circle, rgba(192, 132, 252, 0.28), rgba(15, 23, 42, 0.94)); }
.ra-slot-glyph[data-kind='frost_prism'] { color: #7dd3fc; background: radial-gradient(circle, rgba(125, 211, 252, 0.28), rgba(15, 23, 42, 0.94)); }
.ra-slot-glyph[data-kind='x09'] { color: #22d3ee; }
.ra-slot-glyph[data-kind='helios'] { color: #fbbf24; }
.ra-slot.is-picked { border-color: #f59e0b; background: rgba(245, 158, 11, 0.16); color: #fcd34d; }
.ra-slot kbd {
  position: absolute;
  top: 2px;
  left: 3px;
  font-size: 8.5px;
  padding: 0 3px;
  border-radius: 2px;
  background: rgba(0, 0, 0, 0.7);
}
.ra-slot em {
  position: absolute;
  top: 2px;
  right: 3px;
  font-style: normal;
  font-size: 9px;
  color: #38bdf8;
  font-weight: 700;
}

.ra-weapon-box {
  min-width: 148px;
  padding: 7px 12px;
  border-radius: 9px;
  background: rgba(4, 7, 11, 0.84);
  border: 1px solid rgba(148, 163, 184, 0.28);
  text-align: right;
}
.ra-weapon-box.is-empty { border-color: #f43f5e; }
.ra-mod-tags { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 3px; margin-bottom: 2px; }
.ra-mod-tags span { font-size: 9px; padding: 1px 4px; border-radius: 3px; background: rgba(245, 158, 11, 0.18); color: #fcd34d; }
.ra-ammo-row { display: flex; align-items: baseline; justify-content: flex-end; gap: 6px; font-family: ui-monospace, Consolas, monospace; }
.ra-ammo-row strong { font-size: 24px; line-height: 1; color: #f8fafc; }
.ra-weapon-box.is-empty .ra-ammo-row strong { color: #fb7185; }
.ra-ammo-row small { font-size: 12px; color: #94a3b8; }
.ra-subhint { font-size: 9.5px; color: #94a3b8; }

.ra-outcome {
  position: absolute;
  inset: 0;
  z-index: 180;
  display: grid;
  place-items: center;
  background: rgba(3, 6, 10, 0.65);
  cursor: default;
}
.ra-outcome-card {
  padding: 24px 32px;
  border-radius: 12px;
  background: #0f172a;
  border: 1px solid #475569;
  text-align: center;
}
.ra-outcome-card h2 { margin: 0 0 8px; color: #fbbf24; }
.ra-outcome-card p { margin: 0 0 16px; color: #cbd5e1; font-size: 13px; }

.ra-case-modal {
  position: fixed;
  inset: 0;
  z-index: 300;
  display: grid;
  place-items: center;
  background: rgba(3, 6, 10, 0.86);
  padding: 16px;
}
.ra-case-card {
  width: min(940px, 100%);
  max-height: 92vh;
  overflow: auto;
  border-radius: 12px;
  background: #0c121b;
  border: 1px solid rgba(148, 163, 184, 0.35);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.ra-case-card header { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; flex-wrap: wrap; }
.ra-case-card h2 { margin: 0; font-size: 15px; color: #fcd34d; }
.ra-case-card header p { margin: 4px 0 0; font-size: 11.5px; color: #94a3b8; }
.ra-case-actions { display: flex; gap: 6px; }
.ra-case-body { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(240px, 0.9fr); gap: 14px; }
.ra-case-board { background: #141a22; padding: 10px; border-radius: 8px; border: 1px solid #263140; }
.ra-tray h3 { margin: 0 0 8px; font-size: 12px; color: #cbd5e1; }
.ra-tray-list { display: flex; flex-direction: column; gap: 6px; max-height: 290px; overflow-y: auto; }
.ra-tray-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px;
  border-radius: 7px;
  border: 1px solid #1e293b;
  background: #101722;
  text-align: left;
}
.ra-tray-item.is-picked { border-color: #f59e0b; background: rgba(245, 158, 11, 0.14); }
.ra-tray-item img {
  width: 36px;
  height: 36px;
  object-fit: contain;
  border-radius: 4px;
  background: radial-gradient(circle, rgba(51, 65, 85, 0.72), rgba(15, 23, 42, 0.92));
  padding: 2px;
  flex-shrink: 0;
}
.ra-tray-item b { display: block; font-size: 11px; color: #f8fafc; }
.ra-tray-item small { display: block; font-size: 9.5px; color: #94a3b8; }
.ra-mod-summary {
  margin-top: 10px;
  padding: 8px;
  border-radius: 7px;
  background: #0f172a;
  border: 1px solid #1e293b;
  font-size: 10.5px;
  color: #cbd5e1;
  line-height: 1.5;
}

.ra-panel {
  width: 280px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: #0b0f17;
  border-left: 1px solid rgba(51, 65, 85, 0.8);
}
.ra-panel-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 11px 13px;
  background: #101622;
  border-bottom: 1px solid rgba(51, 65, 85, 0.8);
}
.ra-panel-head h1 { margin: 0; font-size: 12px; color: #fbbf24; }
.ra-panel-head p { margin: 2px 0 0; font-size: 10px; color: #94a3b8; }
.ra-tag { font-family: ui-monospace, Consolas, monospace; font-size: 9.5px; padding: 2px 6px; border-radius: 4px; background: #1e293b; color: #fcd34d; }
.ra-panel-body {
  flex: 1;
  overflow-y: auto;
  padding: 11px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-size: 11px;
}
.ra-group { display: flex; flex-direction: column; gap: 6px; }
.ra-group > label { font-size: 10px; color: #94a3b8; font-weight: 700; }
.ra-grid-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; }
.ra-grid-2 button {
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-align: left;
  padding: 7px;
  border-radius: 7px;
  border: 1px solid #1e293b;
  background: #0f172a;
}
.ra-grid-2 small { font-size: 9px; color: #64748b; }
.ra-grid-2 button.is-active,
.ra-stack button.is-active,
.ra-grid-3 button.is-active {
  border-color: #f59e0b;
  background: rgba(245, 158, 11, 0.16);
  color: #fcd34d;
}
.ra-stack { display: flex; flex-direction: column; gap: 5px; }
.ra-stack button,
.ra-grid-3 button {
  padding: 6px 8px;
  border-radius: 7px;
  border: 1px solid #1e293b;
  background: #0f172a;
  color: #cbd5e1;
  text-align: left;
}
.ra-grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; }
.ra-grid-3 button { text-align: center; }
.ra-toggles { display: grid; grid-template-columns: repeat(2, 1fr); gap: 5px; }
.ra-toggles label {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 7px;
  border-radius: 6px;
  background: #0f172a;
  border: 1px solid #1e293b;
  cursor: pointer;
}
.ra-toggles input { accent-color: #f59e0b; }
.ra-stats-box {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 5px;
  font-family: ui-monospace, Consolas, monospace;
}
.ra-stats-box > div {
  padding: 6px;
  border-radius: 6px;
  background: #0f172a;
  border: 1px solid #1e293b;
  text-align: center;
}
.ra-stats-box span { display: block; font-size: 9px; color: #64748b; }
.ra-stats-box b { font-size: 13px; }
.ra-log {
  padding: 8px;
  border-radius: 7px;
  background: #070b12;
  border: 1px solid #1e293b;
  font-family: ui-monospace, Consolas, monospace;
  font-size: 9.5px;
  color: #94a3b8;
  line-height: 1.5;
}
.c-amber { color: #fbbf24; }
.c-green { color: #34d399; }
.c-cyan { color: #38bdf8; }
.c-red { color: #f87171; }

@media (max-width: 980px) {
  .ra-panel { width: 224px; }
  .ra-case-body { grid-template-columns: 1fr; }
}
</style>
