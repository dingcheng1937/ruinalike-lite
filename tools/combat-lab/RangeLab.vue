<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import art from '@combat-art';
import corridorImgUrl from '../../packages/modules/depth-combat/components/hud/combat-art/corridor_realistic.jpg?url';
import { resolveItemArt } from '../../packages/modules/depth-combat/components/hud/combat-art/items';
import { SpriteAssetBank } from '../../packages/modules/depth-combat/components/hud/fps-sprite-collider';
import {
  FPS_JUICE_PRESETS,
  V2_SPECTRUM_WEAPONS,
  type FpsJuiceConfig,
  type FpsJuicePresetKey,
  type FpsWeaponSpec,
} from '../../packages/modules/depth-combat/engine/fps-weapons';
import {
  applyRecoilImpulse,
  computeZoom,
  createFpsAimState,
  getAimScreenPos,
  resolveChainLightningTargets,
  screenToWorld,
  stepFpsAim,
  stepProjectiles,
  worldToScreen,
  type FpsCamera,
  type FpsViewport,
} from '../../packages/modules/depth-combat/engine/fps-ballistics';
import { FpsVfxPool } from '../../packages/modules/depth-combat/components/hud/fps-vfx';
import {
  drawDynamicReticle,
  drawGrenadeArcPreview,
  drawHandsViewmodel,
  drawLockOnReticles,
  drawSniperScopeOverlay,
  drawSpectrumViewmodel,
} from '../../packages/modules/depth-combat/components/hud/fps-viewmodel';
import {
  RANGE_WORLD_H,
  RANGE_WORLD_W,
  createRangeTargets,
  drawIndoorRangeWorld,
  drawRangeTargetsWorld,
  getRangeTargetCenter,
  isRangeTargetAlive,
  queryRangeTargetsAtWorld,
  stepRangeTargets,
  type RangeTarget,
} from './range-targets';

const TAB_LABELS = ['现代枪械', '重火科幻', '元素魔法'] as const;

const canvasEl = ref<HTMLCanvasElement | null>(null);
const containerEl = ref<HTMLElement | null>(null);
const panelOpen = ref(true);
const activePreset = ref<FpsJuicePresetKey>('tactical');
const activeTab = ref<0 | 1 | 2>(0);
const weaponIdx = ref(0);
const score = ref(0);
const combo = ref(0);
const liveDps = ref(0);
const lastShotText = ref('--');
const slowMoOn = ref(false);
const adsBadgeText = ref('腰射 HIP');
const adsBadgeTone = ref<'hip' | 'ads' | 'steady'>('hip');
const resourceState = reactive({ label: 'AMMO', value: '15', max: '/ 15', pct: 100, tone: 'ammo' as 'ammo' | 'heat' | 'overheat' | 'mana' });

const juice = reactive<FpsJuiceConfig>({ ...FPS_JUICE_PRESETS.tactical });
const ammo = V2_SPECTRUM_WEAPONS.map((w) => w.magSize);
const aim = createFpsAimState(RANGE_WORLD_W, RANGE_WORLD_H);
const vfx = new FpsVfxPool();
const spriteBank = new SpriteAssetBank();
const slotThumb = (w: FpsWeaponSpec): string | null => {
  if (w.id === 'g19') return resolveItemArt('银鹰手枪');
  if (w.id === 'm870') return resolveItemArt('M870 霰弹枪');
  return null;
};
let targets: RangeTarget[] = createRangeTargets();
let lockedTargets: RangeTarget[] = [];
let lockScanCooldown = 0;
let damageLog: Array<{ time: number; dmg: number }> = [];
let comboTimer = 0;
let mouseDown = false;
let rmbDown = false;
let adsToggleTarget = false;
let shiftDown = false;
let mouseX = 640;
let mouseY = 340;
let canvasW = 960;
let canvasH = 600;
let baseScale = 1;
let rafId = 0;
let lastFrameTs = 0;
const pendingTimers = new Set<number>();

const currentWeapon = computed<FpsWeaponSpec>(() => V2_SPECTRUM_WEAPONS[weaponIdx.value]);
const tabWeapons = computed(() => V2_SPECTRUM_WEAPONS.filter((w) => w.tab === activeTab.value));
const shakePct = computed({
  get: () => Math.round(juice.shakeScale * 100),
  set: (v: number) => {
    juice.shakeScale = v / 100;
  },
});

function getViewport(): FpsViewport {
  return {
    width: canvasW,
    height: canvasH,
    worldW: RANGE_WORLD_W,
    worldH: RANGE_WORLD_H,
    baseScale,
  };
}

function getCam(): FpsCamera {
  return {
    camX: aim.camX,
    camY: aim.camY,
    zoom: computeZoom(currentWeapon.value, aim.adsProgress),
    shakeX: aim.shakeX,
    shakeY: aim.shakeY,
  };
}

function later(fn: () => void, ms: number): void {
  const id = window.setTimeout(() => {
    pendingTimers.delete(id);
    fn();
  }, ms);
  pendingTimers.add(id);
}

function recordDamage(dmg: number): void {
  damageLog.push({ time: performance.now(), dmg });
}

function syncResourceHud(): void {
  const w = currentWeapon.value;
  if (w.resType === 'ammo') {
    const cur = ammo[weaponIdx.value];
    resourceState.label = cur <= 0 ? 'EMPTY' : 'AMMO';
    resourceState.value = String(cur);
    resourceState.max = `/ ${w.magSize}`;
    resourceState.pct = Math.max(0, Math.min(100, (cur / w.magSize) * 100));
    resourceState.tone = cur <= 0 ? 'overheat' : 'ammo';
  } else if (w.resType === 'heat') {
    resourceState.label = aim.overheated ? 'OVERHEAT!' : 'HEAT';
    resourceState.value = `${Math.round(aim.heat)}%`;
    resourceState.max = '/ 100%';
    resourceState.pct = Math.max(0, Math.min(100, aim.heat));
    resourceState.tone = aim.overheated ? 'overheat' : 'heat';
  } else {
    resourceState.label = 'MANA';
    resourceState.value = String(Math.round(aim.mana));
    resourceState.max = '/ 100';
    resourceState.pct = Math.max(0, Math.min(100, aim.mana));
    resourceState.tone = 'mana';
  }
}

function selectWeapon(idx: number): void {
  if (idx < 0 || idx >= V2_SPECTRUM_WEAPONS.length) return;
  weaponIdx.value = idx;
  activeTab.value = V2_SPECTRUM_WEAPONS[idx].tab;
  aim.reloading = false;
  aim.reloadTimer = 0;
  aim.railCharge = 0;
  aim.fireCharge = 0;
  aim.bloom = 0;
  aim.vmPump = 0;
  aim.vmBolt = 0;
  lockedTargets = [];
  syncResourceHud();
}

function selectTab(tab: 0 | 1 | 2): void {
  const firstIdx = V2_SPECTRUM_WEAPONS.findIndex((w) => w.tab === tab);
  if (firstIdx >= 0) selectWeapon(firstIdx);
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

function resetTargets(): void {
  targets = createRangeTargets();
  lockedTargets = [];
  vfx.clear();
  score.value = 0;
  combo.value = 0;
  damageLog = [];
  lastShotText.value = '--';
}

function toggleSlowMo(): void {
  aim.slowMo = !aim.slowMo;
  slowMoOn.value = aim.slowMo;
}

function startReload(): void {
  const w = currentWeapon.value;
  if (w.resType === 'heat') {
    if (aim.heat > 5) {
      aim.heat = 0;
      aim.overheated = false;
      if (juice.vfx) vfx.spawnSmoke(canvasW * 0.56, canvasH * 0.72, 12, 'steam');
    }
    return;
  }
  if (w.resType === 'mana') {
    aim.mana = 100;
    return;
  }
  if (aim.reloading || ammo[weaponIdx.value] >= w.magSize) return;
  aim.reloading = true;
  aim.reloadDuration = w.reloadTime;
  aim.reloadTimer = w.reloadTime;
}

function triggerHitFx(
  wx: number,
  wy: number,
  text: string,
  color: string,
  marker: 'hit' | 'crit' | 'armor' | 'miss',
  depth: number,
): void {
  aim.hitmarkerTimer = 0.16;
  aim.hitmarkerType = marker;
  if (juice.vfx) {
    vfx.spawnText(wx, wy - 12, text, color, marker === 'crit');
  }
  lastShotText.value = `${depth}m · ${text}`;
}

function applyDamage(
  t: RangeTarget,
  wx: number,
  wy: number,
  dmg: number,
  opts: {
    ap?: boolean;
    isHead?: boolean;
    burn?: boolean;
    chillAdd?: number;
    shatter?: boolean;
    isLaser?: boolean;
    labelPrefix?: string;
    color?: string;
  } = {},
): void {
  t.hitFlash = 1;
  if (t.type === 'armor' && !opts.isHead && !opts.ap && !opts.shatter) {
    const reduced = Math.max(2, Math.round(dmg * 0.2));
    recordDamage(reduced);
    score.value += 5;
    triggerHitFx(wx, wy, `跳弹 ${reduced}`, '#94a3b8', 'armor', t.depth);
    if (juice.vfx) vfx.spawnSparks(wx, wy, 9, '#7dd3fc', 'world');
    return;
  }

  let finalDmg = Math.round(dmg);
  let isCrit = !!opts.isHead;
  let text = opts.labelPrefix ? `${opts.labelPrefix} ${finalDmg}` : `${finalDmg}`;
  let col = opts.color ?? '#f8fafc';

  if (opts.shatter && t.frozenTimer > 0) {
    finalDmg = Math.round(dmg * 2.8);
    t.frozenTimer = 0;
    t.chill = 0;
    isCrit = true;
    text = `碎冰 ${finalDmg}!`;
    col = '#38bdf8';
    if (juice.vfx) vfx.spawnSparks(wx, wy, 24, '#7dd3fc', 'world');
    if (juice.hitstop) aim.hitstopTimer = 0.035;
  } else if (opts.isHead) {
    finalDmg = Math.round(dmg * 2.5);
    text = `爆头 ${finalDmg}!`;
    col = '#f43f5e';
    if (juice.hitstop) aim.hitstopTimer = 0.025;
  }

  recordDamage(finalDmg);
  score.value += Math.round(finalDmg * 1.5);
  combo.value += 1;
  comboTimer = 3.0;

  if (opts.burn) {
    t.burnTimer = 3.5;
    t.burnTick = 0.35;
  }
  if (opts.chillAdd && opts.chillAdd > 0) {
    t.chill = Math.min(100, t.chill + opts.chillAdd);
    if (t.chill >= 100 && t.frozenTimer <= 0) {
      t.frozenTimer = 4.2;
      triggerHitFx(wx, wy - 16, '已冻结!', '#7dd3fc', 'crit', t.depth);
    }
  }

  if (t.swayVel !== undefined) t.swayVel += isCrit ? 5.0 : 2.6;
  if (t.type === 'gong') {
    t.swingVel = (t.swingVel ?? 0) + 8.5;
    // Pure visual substitute for 50m sound-speed delay: delayed golden shockwave ring.
    if (juice.vfx) vfx.scheduleDelayedRing(0.12, t.x, t.y, 68, '#fbbf24');
  }
  if (t.type === 'popper' && !t.down) {
    t.down = true;
    const poppers = targets.filter((item) => item.type === 'popper');
    if (poppers.every((p) => p.down)) {
      later(() => {
        for (const p of poppers) {
          p.down = false;
          p.tilt = 0;
        }
      }, 1500);
    }
  }
  if (t.type === 'drone') {
    t.hp = (t.hp ?? 100) - finalDmg;
    if (t.hp <= 0) {
      t.respawn = 3.2;
      if (juice.vfx) {
        vfx.spawnSparks(t.x, t.y, 20, '#f59e0b', 'world');
        vfx.spawnShockwave(t.x, t.y, 72, '#fbbf24', 0.28);
      }
    }
  }

  if (t.type === 'paper' || t.type === 'moving' || t.type === 'armor' || t.type === 'bullseye') {
    const s = t.scale ?? 1;
    const dx = (wx - t.x) / s;
    const dy = (wy - t.y) / s;
    if (opts.isLaser || opts.burn) {
      t.scorches.push({ dx, dy });
      if (t.scorches.length > 35) t.scorches.shift();
    } else {
      t.holes.push({ dx, dy });
      if (t.holes.length > 45) t.holes.shift();
    }
  }

  triggerHitFx(wx, wy, text, col, isCrit ? 'crit' : 'hit', t.depth);
  if (juice.vfx) vfx.spawnSparks(wx, wy, isCrit ? 12 : 5, col, 'world');
}

function recordSpriteDecal(
  t: RangeTarget,
  lx: number | undefined,
  ly: number | undefined,
  kind: 'hole' | 'scorch' | 'blood',
): void {
  if (lx === undefined || ly === undefined) return;
  t.spriteDecals.push({ lx, ly, kind });
  if (t.spriteDecals.length > 38) t.spriteDecals.shift();
}

function triggerAoe(wx: number, wy: number, radius: number, baseDmg: number, burn: boolean, color: string): void {
  if (juice.shakeScale > 0) aim.shakePower = Math.max(aim.shakePower, 15 * juice.shakeScale);
  if (juice.vfx) {
    vfx.spawnShockwave(wx, wy, radius, color, 0.34);
    vfx.spawnSparks(wx, wy, 26, color, 'world');
  }
  for (const t of targets) {
    if (!isRangeTargetAlive(t)) continue;
    const c = getRangeTargetCenter(t);
    const d = Math.hypot(c.x - wx, c.y - wy);
    if (d <= radius) {
      const falloff = 1 - (d / radius) * 0.45;
      applyDamage(t, c.x, c.y, baseDmg * falloff, {
        ap: true,
        burn,
        labelPrefix: burn ? '燃烧' : '爆炸',
        color: burn ? '#fb923c' : '#fde047',
      });
    }
  }
}

function castChainLightning(wx: number, wy: number, overcharged: boolean): void {
  const startW = screenToWorld(canvasW * 0.56, canvasH * 0.72, getViewport(), getCam());
  const direct = queryRangeTargetsAtWorld(targets, wx, wy, false, spriteBank);
  let first: RangeTarget | null = direct[0]?.target ?? null;
  if (!first) {
    let bestD = overcharged ? 170 : 88;
    for (const t of targets) {
      if (!isRangeTargetAlive(t)) continue;
      const c = getRangeTargetCenter(t);
      const d = Math.hypot(c.x - wx, c.y - wy);
      if (d < bestD) {
        bestD = d;
        first = t;
      }
    }
  }
  const endPt = first ? getRangeTargetCenter(first) : { x: wx, y: wy };
  if (juice.vfx) {
    vfx.spawnLightning(startW.x, startW.y, endPt.x, endPt.y, overcharged ? '#c084fc' : '#38bdf8', overcharged ? 4.5 : 2.8);
  }
  if (!first) return;

  const baseDmg = overcharged ? 75 : 46;
  applyDamage(first, endPt.x, endPt.y, baseDmg, { ap: overcharged, labelPrefix: '电弧', color: '#38bdf8' });

  const candidates = targets
    .filter((t) => isRangeTargetAlive(t) && t.id !== first!.id)
    .map((t) => ({ id: t.id, ...getRangeTargetCenter(t) }));
  const chain = resolveChainLightningTargets(
    { id: first.id, ...endPt },
    candidates,
    overcharged ? 4 : 3,
    320,
  );
  let curr = endPt;
  chain.forEach((node, i) => {
    const t = targets.find((item) => item.id === node.id);
    if (!t) return;
    if (juice.vfx) vfx.spawnLightning(curr.x, curr.y, node.x, node.y, '#a855f7', 2.2);
    applyDamage(t, node.x, node.y, baseDmg * Math.pow(0.82, i + 1), {
      ap: overcharged,
      labelPrefix: '连锁',
      color: '#c084fc',
    });
    curr = { x: node.x, y: node.y };
  });
}

function launchFireball(tx: number, ty: number, charge: number): void {
  const startW = screenToWorld(canvasW * 0.55, canvasH * 0.8, getViewport(), getCam());
  const flightTime = 0.36 + charge * 0.14;
  vfx.projectiles.push({
    type: 'fireball',
    x: startW.x,
    y: startW.y,
    vx: (tx - startW.x) / flightTime,
    vy: (ty - startW.y) / flightTime,
    g: 0,
    charge,
    radius: 12 + charge * 22,
    aoeRadius: 65 + charge * 115,
    damage: 55 + charge * 110,
    life: flightTime,
    maxLife: flightTime,
  });
}

function spawnMissile(tx: number, ty: number, targetId: string | null, idx: number): void {
  const startW = screenToWorld(canvasW * 0.52 + (idx % 2 === 0 ? -40 : 40), canvasH * 0.78, getViewport(), getCam());
  const spreadDir = (idx % 2 === 0 ? -1 : 1) * (140 + (idx % 3) * 75);
  vfx.projectiles.push({
    type: 'missile',
    p0x: startW.x,
    p0y: startW.y,
    cx: (startW.x + tx) / 2 + spreadDir,
    cy: Math.min(startW.y, ty) - 120 - Math.random() * 90,
    tx,
    ty,
    targetId,
    x: startW.x,
    y: startW.y,
    vx: 0,
    vy: 0,
    g: 0,
    t: 0,
    speed: 2.1 + Math.random() * 0.4,
    trail: [],
    damage: 42,
    radius: 5,
    aoeRadius: 0,
    life: 1,
    maxLife: 1,
  });
}

function fireLockedMissiles(): void {
  const list = [...lockedTargets];
  lockedTargets = [];
  list.forEach((t, i) => {
    later(() => {
      if (aim.mana >= 8) aim.mana -= 8;
      const c = getRangeTargetCenter(t);
      spawnMissile(c.x, c.y, t.id, i);
    }, i * 65);
  });
}

function fireRailgun(charge: number): void {
  const w = V2_SPECTRUM_WEAPONS[6];
  if (ammo[6] <= 0 || charge < 0.25) return;
  ammo[6]--;
  aim.fireCooldown = 0.65;
  const screenAim = getAimScreenPos({ mouseX, mouseY }, aim);
  const wp = screenToWorld(screenAim.x, screenAim.y, getViewport(), getCam());
  const startW = screenToWorld(canvasW * 0.54, canvasH * 0.78, getViewport(), getCam());

  if (juice.shakeScale > 0) aim.shakePower = Math.max(aim.shakePower, 22 * juice.shakeScale);
  aim.recoilPitch -= 42 * juice.shakeScale;
  aim.vmKick = 45;
  if (juice.hitstop) aim.hitstopTimer = 0.04;
  if (juice.vfx) vfx.spawnRailBeam(startW.x, startW.y, wp.x, wp.y);

  const hits = queryRangeTargetsAtWorld(targets, wp.x, wp.y, true, spriteBank);
  const dmg = w.damage * (0.5 + charge * 0.7);
  if (hits.length > 0) {
    for (const h of hits) {
      recordSpriteDecal(h.target, h.lx, h.ly, 'scorch');
      applyDamage(h.target, wp.x, wp.y, dmg, { ap: true, isHead: h.isHead, labelPrefix: '贯穿', color: '#22d3ee' });
    }
  } else if (juice.vfx) {
    vfx.spawnSparks(wp.x, wp.y, 18, '#22d3ee', 'world');
  }
  syncResourceHud();
}

function fireIceLance(): void {
  if (aim.mana < 15) return;
  aim.mana -= 15;
  const screenAim = getAimScreenPos({ mouseX, mouseY }, aim);
  const wp = screenToWorld(screenAim.x, screenAim.y, getViewport(), getCam());
  const startW = screenToWorld(canvasW * 0.54, canvasH * 0.78, getViewport(), getCam());
  const flightTime = 0.2;
  vfx.projectiles.push({
    type: 'icelance',
    x: startW.x,
    y: startW.y,
    vx: (wp.x - startW.x) / flightTime,
    vy: (wp.y - startW.y) / flightTime,
    g: 0,
    life: flightTime,
    maxLife: flightTime,
    damage: 55,
    radius: 6,
    aoeRadius: 0,
  });
}

function spawnShellAtViewmodel(type: NonNullable<FpsWeaponSpec['shell']>): void {
  const screenAim = getAimScreenPos({ mouseX, mouseY }, aim);
  const bx = canvasW * 0.62 * (1 - aim.adsProgress) + (screenAim.x + 60) * aim.adsProgress;
  const by = canvasH * 0.74 * (1 - aim.adsProgress) + (screenAim.y + 50) * aim.adsProgress;
  vfx.spawnShell(type, bx, by);
}

function firePrimary(): void {
  const w = currentWeapon.value;
  if (aim.reloading || aim.fireCooldown > 0) return;
  if (w.id === 'm134' && aim.minigunSpin < 0.72) return;
  if (w.paradigm === 'charge_pierce' || w.paradigm === 'beam') return;

  if (w.resType === 'ammo') {
    if (ammo[weaponIdx.value] <= 0) {
      aim.fireCooldown = 0.2;
      startReload();
      return;
    }
    ammo[weaponIdx.value]--;
  } else if (w.resType === 'mana') {
    const cost = w.manaCost ?? 14;
    if (aim.mana < cost) return;
    aim.mana -= cost;
  }

  aim.fireCooldown = 60 / w.rpm;
  const screenAim = getAimScreenPos({ mouseX, mouseY }, aim);
  const vp = getViewport();
  const cam = getCam();
  const worldAim = screenToWorld(screenAim.x, screenAim.y, vp, cam);

  applyRecoilImpulse(aim, w, juice);

  if (w.paradigm === 'hitscan' && w.id !== 'storm_staff') {
    if (w.optic === 'ghost_ring') {
      aim.vmPump = 1.0;
      later(() => {
        if (juice.vfx) spawnShellAtViewmodel('12g');
      }, 200);
    } else if (w.optic === 'scope') {
      aim.vmBolt = 1.0;
      later(() => {
        if (juice.vfx && w.shell) spawnShellAtViewmodel(w.shell);
      }, 260);
    } else if (w.shell && juice.vfx) {
      spawnShellAtViewmodel(w.shell);
    }

    if (juice.flash && juice.vfx) {
      vfx.spawnSmoke(canvasW * 0.58 * (1 - aim.adsProgress) + screenAim.x * aim.adsProgress, canvasH * 0.7 * (1 - aim.adsProgress) + (screenAim.y + 18) * aim.adsProgress, w.optic === 'ghost_ring' ? 8 : 3, 'smoke');
    }

    const baseSpread = w.hipSpread * (1 - aim.adsProgress) + w.adsSpread * aim.adsProgress;
    const totalSpread = baseSpread + aim.bloom;
    for (let p = 0; p < w.pellets; p++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.sqrt(Math.random()) * totalSpread;
      const wp = screenToWorld(screenAim.x + Math.cos(ang) * rad, screenAim.y + Math.sin(ang) * rad, vp, cam);
      const hits = queryRangeTargetsAtWorld(targets, wp.x, wp.y, !!w.pierce, spriteBank);
      if (hits.length > 0) {
        for (const h of hits) {
          recordSpriteDecal(h.target, h.lx, h.ly, h.target.type === 'armor' && !w.ap && !h.isHead ? 'hole' : 'blood');
          applyDamage(h.target, wp.x, wp.y, w.damage, { ap: w.ap, isHead: h.isHead });
        }
      } else if (juice.vfx) {
        vfx.spawnSparks(wp.x, wp.y, 3, '#94a3b8', 'world');
      }
    }
  } else if (w.id === 'm79') {
    const startW = screenToWorld(canvasW * 0.56, canvasH * 0.85, vp, cam);
    const flightTime = 0.52;
    const g = 780;
    vfx.projectiles.push({
      type: 'grenade',
      x: startW.x,
      y: startW.y,
      vx: (worldAim.x - startW.x) / flightTime,
      vy: (worldAim.y - startW.y - 0.5 * g * flightTime * flightTime) / flightTime,
      g,
      life: flightTime,
      maxLife: flightTime,
      damage: w.damage,
      radius: 9,
      aoeRadius: w.aoeRadius ?? 155,
    });
  } else if (w.id === 'fire_tome') {
    launchFireball(worldAim.x, worldAim.y, 0);
  } else if (w.id === 'storm_staff') {
    castChainLightning(worldAim.x, worldAim.y, false);
  } else if (w.id === 'astral_wand') {
    if (lockedTargets.length > 0) fireLockedMissiles();
    else spawnMissile(worldAim.x, worldAim.y, null, 0);
  }

  syncResourceHud();
}

function resizeCanvas(): void {
  const host = containerEl.value;
  const c = canvasEl.value;
  if (!host || !c) return;
  const rect = host.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvasW = Math.max(320, rect.width);
  canvasH = Math.max(200, rect.height);
  c.width = Math.floor(canvasW * dpr);
  c.height = Math.floor(canvasH * dpr);
  const ctx = c.getContext('2d');
  if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  baseScale = Math.max(canvasW / RANGE_WORLD_W, canvasH / RANGE_WORLD_H);
}

function frame(now: number): void {
  const rawDt = lastFrameTs > 0 ? Math.min(0.05, (now - lastFrameTs) / 1000) : 0.016;
  lastFrameTs = now;
  const w = currentWeapon.value;
  const rmbActive = !aim.reloading && (juice.adsMode === 'hold' ? rmbDown : adsToggleTarget);

  const step = stepFpsAim(
    aim,
    w,
    juice,
    { mouseX, mouseY, mouseDown, rmbActive, shiftDown },
    rawDt,
    getViewport(),
  );

  if (step.reloadCompleted) {
    ammo[weaponIdx.value] = w.magSize;
  }
  if (step.firedRailCharge >= 0.25) {
    fireRailgun(step.firedRailCharge);
  }
  if (step.firedMeteorCharge > 0.15) {
    const sa = getAimScreenPos({ mouseX, mouseY }, aim);
    const wp = screenToWorld(sa.x, sa.y, getViewport(), getCam());
    aim.mana = Math.max(0, aim.mana - 28);
    launchFireball(wp.x, wp.y, step.firedMeteorCharge);
  }

  if (!step.frozenByHitstop) {
    const dt = step.dt;
    aim.beamActive = false;

    // Helios pulse laser beam
    if (w.id === 'helios' && mouseDown && !aim.overheated) {
      aim.beamActive = true;
      const overdrive = rmbActive;
      aim.heat += dt * (overdrive ? 44 : 26);
      if (aim.heat >= 100) {
        aim.heat = 100;
        aim.overheated = true;
        if (juice.vfx) vfx.spawnSmoke(canvasW * 0.56, canvasH * 0.72, 10, 'steam');
      }
      aim.beamTickTimer -= dt;
      if (aim.beamTickTimer <= 0) {
        aim.beamTickTimer = 0.065;
        const sa = getAimScreenPos({ mouseX, mouseY }, aim);
        const wp = screenToWorld(sa.x, sa.y, getViewport(), getCam());
        const hits = queryRangeTargetsAtWorld(targets, wp.x, wp.y, false, spriteBank);
        if (hits.length > 0) {
          recordSpriteDecal(hits[0].target, hits[0].lx, hits[0].ly, 'scorch');
          applyDamage(hits[0].target, wp.x, wp.y, overdrive ? 18 : 11, {
            ap: overdrive,
            isHead: hits[0].isHead,
            isLaser: true,
            color: overdrive ? '#f43f5e' : '#fb923c',
          });
        } else if (juice.vfx) {
          vfx.spawnSparks(wp.x, wp.y, 3, '#fb923c', 'world');
        }
      }
    }

    // Frost prism continuous ray
    if (w.id === 'frost_prism' && mouseDown && aim.mana > 3) {
      aim.beamActive = true;
      aim.mana = Math.max(0, aim.mana - dt * 14);
      aim.beamTickTimer -= dt;
      if (aim.beamTickTimer <= 0) {
        aim.beamTickTimer = 0.085;
        const sa = getAimScreenPos({ mouseX, mouseY }, aim);
        const wp = screenToWorld(sa.x, sa.y, getViewport(), getCam());
        if (juice.vfx) vfx.spawnSparks(wp.x, wp.y, 4, '#bae6fd', 'world');
        const hits = queryRangeTargetsAtWorld(targets, wp.x, wp.y, false, spriteBank);
        if (hits.length > 0) {
          recordSpriteDecal(hits[0].target, hits[0].lx, hits[0].ly, 'hole');
          applyDamage(hits[0].target, wp.x, wp.y, 9, { chillAdd: 24, color: '#7dd3fc' });
        }
      }
    }

    // Astral wand multi-lock scanning
    if (w.id === 'astral_wand') {
      if (rmbActive && lockedTargets.length < 6) {
        lockScanCooldown -= rawDt;
        if (lockScanCooldown <= 0) {
          const sa = getAimScreenPos({ mouseX, mouseY }, aim);
          const wp = screenToWorld(sa.x, sa.y, getViewport(), getCam());
          for (const t of targets) {
            if (!isRangeTargetAlive(t)) continue;
            const c = getRangeTargetCenter(t);
            if (Math.hypot(c.x - wp.x, c.y - wp.y) < 75) {
              lockedTargets.push(t);
              lockScanCooldown = 0.14;
              break;
            }
          }
        }
      } else if (!rmbActive && lockedTargets.length > 0) {
        fireLockedMissiles();
      }
    } else {
      lockedTargets = [];
    }

    if (mouseDown && w.auto && aim.fireCooldown <= 0 && !aim.reloading) {
      firePrimary();
    }

    // Projectiles
    const impacts = stepProjectiles(vfx.projectiles, dt, (id) => {
      const t = targets.find((item) => item.id === id && isRangeTargetAlive(item));
      return t ? getRangeTargetCenter(t) : null;
    });
    for (const ev of impacts) {
      const p = ev.projectile;
      if (p.type === 'grenade') {
        triggerAoe(ev.x, ev.y, p.aoeRadius || 155, p.damage, false, '#fbbf24');
      } else if (p.type === 'fireball') {
        triggerAoe(ev.x, ev.y, p.aoeRadius || 65, p.damage, true, '#f97316');
      } else if (p.type === 'icelance') {
        const hits = queryRangeTargetsAtWorld(targets, ev.x, ev.y, false, spriteBank);
        if (hits.length > 0) {
          recordSpriteDecal(hits[0].target, hits[0].lx, hits[0].ly, 'hole');
          applyDamage(hits[0].target, ev.x, ev.y, p.damage, { ap: true, shatter: true, chillAdd: 35, color: '#38bdf8' });
        } else if (juice.vfx) {
          vfx.spawnSparks(ev.x, ev.y, 10, '#7dd3fc', 'world');
        }
      } else if (p.type === 'missile') {
        const t = p.targetId ? targets.find((item) => item.id === p.targetId && isRangeTargetAlive(item)) : null;
        if (t) {
          applyDamage(t, ev.x, ev.y, p.damage, { ap: true, labelPrefix: '星界', color: '#e879f9' });
        } else {
          const hits = queryRangeTargetsAtWorld(targets, ev.x, ev.y, false, spriteBank);
          if (hits.length > 0) {
            applyDamage(hits[0].target, ev.x, ev.y, p.damage, { ap: true, labelPrefix: '星界', color: '#e879f9' });
          }
        }
        if (juice.vfx) vfx.spawnSparks(ev.x, ev.y, 10, '#e879f9', 'world');
      }
    }

    stepRangeTargets(targets, dt, rawDt, (t, dmg) => {
      const c = getRangeTargetCenter(t);
      recordDamage(dmg);
      score.value += 15;
      if (juice.vfx) {
        vfx.spawnText(c.x + (Math.random() - 0.5) * 16, c.y - 18, `灼烧 ${dmg}`, '#fb923c', false, 0.6);
        vfx.spawnSparks(c.x, c.y, 3, '#f97316', 'world');
      }
    });

    vfx.step(dt, rawDt);
  }

  if (comboTimer > 0) {
    comboTimer -= rawDt;
    if (comboTimer <= 0) combo.value = 0;
  }

  // Update live DPS & HUD badges
  damageLog = damageLog.filter((d) => now - d.time <= 2000);
  liveDps.value = Math.round(damageLog.reduce((s, d) => s + d.dmg, 0) / 2);
  if (aim.holdingBreath) {
    adsBadgeText.value = '屏息 STEADY';
    adsBadgeTone.value = 'steady';
  } else if (aim.adsProgress > 0.35 || rmbActive) {
    adsBadgeText.value = '副手 / ADS';
    adsBadgeTone.value = 'ads';
  } else {
    adsBadgeText.value = '腰射 HIP';
    adsBadgeTone.value = 'hip';
  }
  syncResourceHud();
  render(now);
  rafId = requestAnimationFrame(frame);
}

function render(now: number): void {
  const c = canvasEl.value;
  if (!c) return;
  const ctx = c.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, canvasW, canvasH);
  const w = currentWeapon.value;
  const vp = getViewport();
  const cam = getCam();
  const scale = baseScale * cam.zoom;
  const screenAim = getAimScreenPos({ mouseX, mouseY }, aim);

  // World space pass
  ctx.save();
  ctx.translate(canvasW / 2 + cam.shakeX, canvasH / 2 + cam.shakeY);
  ctx.scale(scale, scale);
  ctx.translate(-cam.camX, -cam.camY);

  drawIndoorRangeWorld(
    ctx,
    {
      active: (aim.flashTimer > 0 || aim.beamActive) && juice.flash,
      color: aim.beamActive
        ? w.id === 'frost_prism'
          ? 'rgba(56,189,248,0.22)'
          : 'rgba(249,115,22,0.22)'
        : 'rgba(251,146,60,0.24)',
    },
    spriteBank.corridorImage,
  );
  drawRangeTargetsWorld(ctx, targets, now, spriteBank);

  const beamDraw = aim.beamActive
    ? {
        x1: screenToWorld(canvasW * 0.55, canvasH * 0.78, vp, cam).x,
        y1: screenToWorld(canvasW * 0.55, canvasH * 0.78, vp, cam).y,
        x2: screenToWorld(screenAim.x, screenAim.y, vp, cam).x,
        y2: screenToWorld(screenAim.x, screenAim.y, vp, cam).y,
        frost: w.id === 'frost_prism',
        focused: aim.adsProgress > 0.5,
      }
    : undefined;
  vfx.drawBeamsAndProjectiles(ctx, beamDraw);
  vfx.drawParticles(ctx, 'world');
  vfx.drawTexts(ctx);
  ctx.restore();

  // Screen space pass
  vfx.drawShells(ctx);
  vfx.drawParticles(ctx, 'screen');
  const inScope = w.optic === 'scope' && aim.adsProgress > 0.58;
  const handsImg = spriteBank.handsImage;
  if (inScope) {
    drawSniperScopeOverlay(ctx, aim, screenAim, { width: canvasW, height: canvasH }, now);
  } else if (handsImg && (w.id === 'g19' || w.id === 'm870')) {
    drawHandsViewmodel(
      ctx,
      handsImg,
      w.id === 'm870' ? 'spread' : 'shot',
      w,
      aim,
      screenAim,
      { width: canvasW, height: canvasH },
      juice,
      false,
    );
  } else {
    drawSpectrumViewmodel(ctx, w, aim, screenAim, { width: canvasW, height: canvasH }, juice, now);
  }

  if (w.id === 'astral_wand' && lockedTargets.length > 0) {
    const pts = lockedTargets.map((t) => {
      const center = getRangeTargetCenter(t);
      return worldToScreen(center.x, center.y, vp, cam);
    });
    drawLockOnReticles(ctx, pts);
  }

  if (w.optic === 'ladder' && aim.adsProgress > 0.35) {
    drawGrenadeArcPreview(ctx, screenAim, { width: canvasW, height: canvasH });
  }

  if (aim.slowMo) {
    const g = ctx.createRadialGradient(canvasW / 2, canvasH / 2, canvasH * 0.25, canvasW / 2, canvasH / 2, canvasW * 0.7);
    g.addColorStop(0, 'rgba(6, 182, 212, 0)');
    g.addColorStop(1, 'rgba(6, 182, 212, 0.2)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvasW, canvasH);
  }

  drawDynamicReticle(ctx, w, aim, screenAim, juice, {
    inScope,
    isEmpty: w.resType === 'ammo' && ammo[weaponIdx.value] <= 0,
  });
}

function onMouseMove(e: MouseEvent): void {
  const rect = canvasEl.value?.getBoundingClientRect();
  if (!rect) return;
  mouseX = e.clientX - rect.left;
  mouseY = e.clientY - rect.top;
}

function onMouseDown(e: MouseEvent): void {
  const w = currentWeapon.value;
  if (e.button === 0) {
    mouseDown = true;
    firePrimary();
  } else if (e.button === 2) {
    if (w.id === 'storm_staff') {
      if (aim.mana >= 28) {
        aim.mana -= 28;
        const wp = screenToWorld(mouseX, mouseY, getViewport(), getCam());
        castChainLightning(wp.x, wp.y, true);
      }
      return;
    }
    if (w.id === 'frost_prism') {
      fireIceLance();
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
  if (e.key >= '1' && e.key <= '4') {
    const slot = tabWeapons.value[Number(e.key) - 1];
    if (slot) {
      const idx = V2_SPECTRUM_WEAPONS.findIndex((w) => w.id === slot.id);
      if (idx >= 0) selectWeapon(idx);
    }
  } else if (e.key === 'q' || e.key === 'Q') {
    selectTab(((activeTab.value + 2) % 3) as 0 | 1 | 2);
  } else if (e.key === 'e' || e.key === 'E') {
    selectTab(((activeTab.value + 1) % 3) as 0 | 1 | 2);
  } else if (e.key === 'r' || e.key === 'R') {
    startReload();
  } else if (e.key === 't' || e.key === 'T') {
    resetTargets();
  } else if (e.key === 'f' || e.key === 'F') {
    if (juice.adsMode === 'hold') rmbDown = true;
    else adsToggleTarget = !adsToggleTarget;
  } else if (e.key === 'Shift') {
    shiftDown = true;
  } else if (e.code === 'Space') {
    e.preventDefault();
    toggleSlowMo();
  }
}

function onKeyUp(e: KeyboardEvent): void {
  if (e.key === 'Shift') shiftDown = false;
  if ((e.key === 'f' || e.key === 'F') && juice.adsMode === 'hold') rmbDown = false;
}

function togglePanel(): void {
  panelOpen.value = !panelOpen.value;
  window.setTimeout(resizeCanvas, 40);
}

const debugHost = window as unknown as Record<string, unknown>;
onMounted(() => {
  spriteBank.load({
    default: art.default,
    brute: art.brute,
    hands: (art as Record<string, string>).hands,
    corridor: corridorImgUrl,
  });
  resizeCanvas();
  syncResourceHud();
  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  debugHost.__rangeLabState = () => ({
    tab: activeTab.value,
    weaponId: currentWeapon.value.id,
    ammo: ammo[weaponIdx.value],
    magSize: currentWeapon.value.magSize,
    score: score.value,
    combo: combo.value,
    slowMo: aim.slowMo,
    preset: activePreset.value,
    reloading: aim.reloading,
    assetsReady: spriteBank.spritesReady && !!spriteBank.corridorImage,
    targetScreen: (id: string) => {
      const t = targets.find((item) => item.id === id);
      if (!t) return null;
      const c = getRangeTargetCenter(t);
      const sp = worldToScreen(c.x, c.y, getViewport(), getCam());
      const rect = canvasEl.value?.getBoundingClientRect();
      return rect ? { x: rect.left + sp.x, y: rect.top + sp.y } : sp;
    },
  });
  lastFrameTs = performance.now();
  rafId = requestAnimationFrame(frame);
});

onUnmounted(() => {
  cancelAnimationFrame(rafId);
  for (const id of pendingTimers) window.clearTimeout(id);
  pendingTimers.clear();
  window.removeEventListener('resize', resizeCanvas);
  window.removeEventListener('mouseup', onMouseUp);
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  delete debugHost.__rangeLabState;
});
</script>

<template>
  <div class="rl-shell" data-testid="range-lab">
    <main class="rl-stage-wrap">
      <div ref="containerEl" class="rl-canvas-box">
        <canvas
          ref="canvasEl"
          class="rl-canvas"
          @mousemove="onMouseMove"
          @mousedown="onMouseDown"
          @contextmenu.prevent
        />

        <!-- Top HUD -->
        <header class="rl-top-bar">
          <div class="rl-pill">
            <span class="rl-dot" />
            <strong>全谱系靶场</strong>
            <span class="rl-sep">|</span>
            <span class="rl-wname" data-testid="range-weapon-name">{{ currentWeapon.name }}</span>
            <span class="rl-badge">{{ currentWeapon.badge }}</span>
            <span class="rl-badge" :class="`tone-${adsBadgeTone}`">{{ adsBadgeText }}</span>
          </div>

          <div class="rl-top-right">
            <div class="rl-stats-pill">
              <span>DPS <b class="c-green">{{ liveDps }}</b></span>
              <span>总分 <b class="c-amber" data-testid="range-score">{{ score }}</b></span>
              <span>连击 <b class="c-cyan">{{ combo }}</b></span>
            </div>
            <button type="button" class="rl-btn" :class="{ 'is-cyan': slowMoOn }" @click="toggleSlowMo">
              子弹时间 (Space)
            </button>
            <button type="button" class="rl-btn" @click="resetTargets">重置靶标 (T)</button>
            <button type="button" class="rl-btn is-amber" @click="togglePanel">
              {{ panelOpen ? '收起图鉴' : '图鉴面板' }}
            </button>
          </div>
        </header>

        <!-- Bottom bar -->
        <footer class="rl-bottom-bar">
          <div class="rl-bottom-row">
            <div class="rl-weapon-strip">
              <button
                v-for="(w, idx) in tabWeapons"
                :key="w.id"
                type="button"
                class="rl-slot"
                :class="{ 'is-active': w.id === currentWeapon.id }"
                @click="selectWeapon(V2_SPECTRUM_WEAPONS.findIndex((x) => x.id === w.id))"
              >
                <div class="rl-slot-row">
                  <img v-if="slotThumb(w)" class="rl-slot-thumb" :src="slotThumb(w)!" :alt="w.short" />
                  <div>
                    <b>{{ idx + 1 }}. {{ w.short }}</b>
                    <small>{{ w.info.tag }}</small>
                  </div>
                </div>
              </button>
            </div>

            <div class="rl-res-box" :class="`tone-${resourceState.tone}`">
              <div class="rl-res-num">
                <span>{{ resourceState.label }}</span>
                <strong data-testid="range-ammo">{{ resourceState.value }}</strong>
                <small>{{ resourceState.max }}</small>
              </div>
              <div class="rl-res-bar">
                <i :style="{ width: resourceState.pct + '%' }" />
              </div>
            </div>
          </div>

          <div class="rl-hints">
            <span class="rl-hint-pill">
              左键: 开火/施法 · 右键/F: 瞄准/副手 · Shift: 屏息 · R: 换弹/散热 · 1-4: 切枪 · Q/E: 切分类 · 纯视觉演出
            </span>
            <span class="rl-hint-pill rl-last-shot">最近着弹: {{ lastShotText }}</span>
          </div>
        </footer>
      </div>
    </main>

    <!-- Collapsible Juice Lab & Archetype Guide -->
    <aside v-if="panelOpen" class="rl-panel">
      <div class="rl-panel-head">
        <div>
          <h1>手感实验室 &amp; 机制图鉴</h1>
          <p>12 种远程范式 · 纯视觉参数对比</p>
        </div>
        <span class="rl-tag">12 LABS</span>
      </div>

      <div class="rl-panel-body">
        <section>
          <div class="rl-tabs">
            <button
              v-for="(label, idx) in TAB_LABELS"
              :key="label"
              type="button"
              :data-testid="`range-tab-${idx}`"
              :class="{ 'is-active': activeTab === idx }"
              @click="selectTab(idx as 0 | 1 | 2)"
            >
              {{ label }}
            </button>
          </div>
          <div class="rl-card-grid">
            <button
              v-for="(w, idx) in tabWeapons"
              :key="w.id"
              type="button"
              class="rl-wcard"
              :class="{ 'is-active': w.id === currentWeapon.id }"
              @click="selectWeapon(V2_SPECTRUM_WEAPONS.findIndex((x) => x.id === w.id))"
            >
              <b>{{ idx + 1 }}. {{ w.short }}</b>
              <small>{{ w.badge }}</small>
            </button>
          </div>
        </section>

        <section class="rl-guide">
          <div class="rl-guide-head">
            <span>机制图鉴</span>
            <code>{{ currentWeapon.info.tag }}</code>
          </div>
          <p><em>底层范式：</em>{{ currentWeapon.info.paradigm }}</p>
          <p><em>弹道机制：</em>{{ currentWeapon.info.ballistics }}</p>
          <p><em>右键机制：</em><b class="c-amber">{{ currentWeapon.info.alt }}</b></p>
          <p><em>视觉反馈：</em><b class="c-green">{{ currentWeapon.info.feel }}</b></p>
        </section>

        <section class="rl-group">
          <label class="rl-group-label">手感预设对比</label>
          <div class="rl-preset-row">
            <button
              v-for="item in [
                { key: 'raw', label: '纯白盒' },
                { key: 'tactical', label: '标准手感' },
                { key: 'arcade', label: '狂暴满配' },
              ]"
              :key="item.key"
              type="button"
              :data-testid="`range-preset-${item.key}`"
              :class="{ 'is-active': activePreset === item.key }"
              @click="applyPreset(item.key as FpsJuicePresetKey)"
            >
              {{ item.label }}
            </button>
          </div>
        </section>

        <section class="rl-group">
          <div class="rl-row-switch">
            <span>右键模式</span>
            <div class="rl-seg">
              <button :class="{ 'is-active': juice.adsMode === 'hold' }" @click="juice.adsMode = 'hold'; adsToggleTarget = false">按住</button>
              <button :class="{ 'is-active': juice.adsMode === 'toggle' }" @click="juice.adsMode = 'toggle'; rmbDown = false">切换</button>
            </div>
          </div>

          <div class="rl-slider">
            <div>
              <span>后坐力与屏幕震动</span>
              <b class="c-amber">{{ shakePct }}%</b>
            </div>
            <input v-model.number="shakePct" type="range" min="0" max="200" />
          </div>

          <div class="rl-toggle-grid">
            <label><input v-model="juice.hitstop" type="checkbox" /> 命中顿帧</label>
            <label><input v-model="juice.vfx" type="checkbox" /> 粒子/抛壳</label>
            <label><input v-model="juice.flash" type="checkbox" /> 枪口光照</label>
            <label><input v-model="juice.sway" type="checkbox" /> 呼吸晃动</label>
          </div>
        </section>

        <section class="rl-legend">
          <div><b>10m 近距</b>：纸靶(弹孔/焦痕/冰霜) + 3联倒地钢靶</div>
          <div><b class="c-cyan">25m 中距</b>：滑轨移动靶 + 重甲靶 + 悬停无人机群</div>
          <div><b class="c-amber">50m 远距</b>：延迟波纹钢锣靶 + 精密 10 环靶</div>
        </section>
      </div>
    </aside>
  </div>
</template>

<style scoped>
.rl-shell {
  display: flex;
  width: 100%;
  height: 100%;
  background: #07090e;
  color: #e2e8f0;
  overflow: hidden;
}
.rl-stage-wrap {
  flex: 1;
  min-width: 0;
  position: relative;
  background: #05070b;
}
.rl-canvas-box {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
}
.rl-canvas {
  width: 100%;
  height: 100%;
  display: block;
  cursor: none;
}
.rl-top-bar {
  position: absolute;
  top: 10px;
  left: 12px;
  right: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  pointer-events: none;
}
.rl-pill,
.rl-top-right,
.rl-stats-pill {
  display: flex;
  align-items: center;
  gap: 8px;
  pointer-events: auto;
}
.rl-pill,
.rl-stats-pill {
  background: rgba(2, 6, 23, 0.82);
  border: 1px solid rgba(51, 65, 85, 0.85);
  border-radius: 10px;
  padding: 6px 11px;
  font-size: 11.5px;
  backdrop-filter: blur(8px);
}
.rl-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #f59e0b;
  box-shadow: 0 0 8px #f59e0b;
}
.rl-sep { color: #475569; }
.rl-wname { color: #fbbf24; font-weight: 700; }
.rl-badge {
  font-family: ui-monospace, Consolas, monospace;
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 4px;
  background: #1e293b;
  color: #cbd5e1;
}
.rl-badge.tone-ads { background: rgba(245, 158, 11, 0.2); color: #fcd34d; }
.rl-badge.tone-steady { background: rgba(56, 189, 248, 0.2); color: #7dd3fc; }
.rl-stats-pill { font-family: ui-monospace, Consolas, monospace; font-size: 11px; color: #94a3b8; }
.rl-btn {
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid #334155;
  background: rgba(15, 23, 42, 0.86);
  font-size: 11px;
  color: #e2e8f0;
}
.rl-btn:hover { background: #1e293b; }
.rl-btn.is-cyan { border-color: #22d3ee; color: #67e8f9; }
.rl-btn.is-amber { border-color: rgba(245, 158, 11, 0.5); background: rgba(245, 158, 11, 0.14); color: #fcd34d; }

.rl-bottom-bar {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  pointer-events: none;
}
.rl-bottom-row {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
}
.rl-weapon-strip {
  pointer-events: auto;
  display: flex;
  gap: 6px;
  padding: 5px;
  border-radius: 10px;
  background: rgba(2, 6, 23, 0.86);
  border: 1px solid rgba(51, 65, 85, 0.85);
}
.rl-slot {
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-align: left;
  padding: 6px 9px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: rgba(15, 23, 42, 0.72);
  color: #94a3b8;
  font-size: 11px;
}
.rl-slot small { font-family: ui-monospace, Consolas, monospace; font-size: 9px; color: #64748b; display: block; }
.rl-slot-row { display: flex; align-items: center; gap: 6px; }
.rl-slot-thumb { width: 28px; height: 22px; object-fit: contain; border-radius: 3px; background: rgba(30, 41, 59, 0.7); padding: 1px; }
.rl-slot.is-active {
  border-color: #f59e0b;
  background: rgba(245, 158, 11, 0.16);
  color: #fcd34d;
}
.rl-res-box {
  min-width: 155px;
  padding: 8px 12px;
  border-radius: 10px;
  background: rgba(2, 6, 23, 0.86);
  border: 1px solid rgba(51, 65, 85, 0.85);
}
.rl-res-box.tone-overheat { border-color: #f43f5e; }
.rl-res-num {
  display: flex;
  align-items: baseline;
  justify-content: flex-end;
  gap: 5px;
  font-family: ui-monospace, Consolas, monospace;
}
.rl-res-num span { font-size: 10px; color: #94a3b8; }
.rl-res-num strong { font-size: 20px; line-height: 1; color: #fbbf24; }
.rl-res-box.tone-overheat strong { color: #fb7185; }
.rl-res-box.tone-mana strong { color: #e879f9; }
.rl-res-num small { font-size: 11px; color: #64748b; }
.rl-res-bar {
  height: 7px;
  margin-top: 6px;
  border-radius: 999px;
  background: #0f172a;
  overflow: hidden;
}
.rl-res-bar i { display: block; height: 100%; background: #fbbf24; }
.rl-res-box.tone-heat i { background: #fb923c; }
.rl-res-box.tone-overheat i { background: #f43f5e; }
.rl-res-box.tone-mana i { background: #e879f9; }

.rl-hints {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 10px;
  color: #94a3b8;
}
.rl-hint-pill {
  padding: 3px 8px;
  border-radius: 6px;
  background: rgba(2, 6, 23, 0.72);
  border: 1px solid rgba(51, 65, 85, 0.7);
}
.rl-last-shot { font-family: ui-monospace, Consolas, monospace; color: #cbd5e1; }

.rl-panel {
  width: 312px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: #0b0f17;
  border-left: 1px solid rgba(51, 65, 85, 0.8);
}
.rl-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  background: #101622;
  border-bottom: 1px solid rgba(51, 65, 85, 0.8);
}
.rl-panel-head h1 { margin: 0; font-size: 12px; color: #fbbf24; letter-spacing: 0.04em; }
.rl-panel-head p { margin: 2px 0 0; font-size: 10px; color: #94a3b8; }
.rl-tag {
  font-family: ui-monospace, Consolas, monospace;
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 4px;
  background: #1e293b;
  color: #67e8f9;
}
.rl-panel-body {
  flex: 1;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-size: 11.5px;
}
.rl-tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  padding: 4px;
  border-radius: 9px;
  background: #0f172a;
  border: 1px solid #1e293b;
}
.rl-tabs button {
  padding: 6px 4px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: #94a3b8;
  font-size: 11px;
  font-weight: 600;
}
.rl-tabs button.is-active { background: #f59e0b; color: #0b0f17; }
.rl-card-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
  margin-top: 8px;
}
.rl-wcard {
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-align: left;
  padding: 8px;
  border-radius: 8px;
  border: 1px solid #1e293b;
  background: #0f172a;
  color: #cbd5e1;
}
.rl-wcard small { font-size: 9.5px; color: #64748b; }
.rl-wcard.is-active { border-color: #f59e0b; background: rgba(245, 158, 11, 0.14); color: #fcd34d; }

.rl-guide {
  padding: 10px;
  border-radius: 9px;
  background: #0f172a;
  border: 1px solid #1e293b;
  display: flex;
  flex-direction: column;
  gap: 5px;
  line-height: 1.45;
}
.rl-guide-head { display: flex; justify-content: space-between; align-items: center; color: #22d3ee; font-weight: 700; font-size: 10.5px; }
.rl-guide-head code { background: rgba(34, 211, 238, 0.15); padding: 1px 5px; border-radius: 4px; font-size: 9.5px; }
.rl-guide p { margin: 0; color: #cbd5e1; }
.rl-guide em { color: #64748b; font-style: normal; }

.rl-group { display: flex; flex-direction: column; gap: 8px; }
.rl-group-label { font-size: 10px; color: #94a3b8; font-weight: 700; letter-spacing: 0.05em; }
.rl-preset-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.rl-preset-row button {
  padding: 6px 4px;
  border-radius: 7px;
  border: 1px solid #334155;
  background: #0f172a;
  color: #cbd5e1;
  font-size: 11px;
}
.rl-preset-row button.is-active { border-color: #f59e0b; background: rgba(245, 158, 11, 0.16); color: #fcd34d; }

.rl-row-switch {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 8px;
  border-radius: 8px;
  background: #0f172a;
  border: 1px solid #1e293b;
}
.rl-seg { display: flex; gap: 4px; }
.rl-seg button {
  padding: 3px 8px;
  border-radius: 5px;
  border: 0;
  background: #1e293b;
  color: #94a3b8;
  font-size: 10.5px;
}
.rl-seg button.is-active { background: #f59e0b; color: #0b0f17; font-weight: 700; }

.rl-slider > div { display: flex; justify-content: space-between; margin-bottom: 4px; }
.rl-slider input { width: 100%; accent-color: #f59e0b; }

.rl-toggle-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; }
.rl-toggle-grid label {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 7px;
  background: #0f172a;
  border: 1px solid #1e293b;
  cursor: pointer;
}
.rl-toggle-grid input { accent-color: #f59e0b; }

.rl-legend {
  padding: 9px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid #1e293b;
  font-size: 10px;
  color: #94a3b8;
  line-height: 1.6;
}
.c-amber { color: #fbbf24; }
.c-green { color: #34d399; }
.c-cyan { color: #38bdf8; }

@media (max-width: 1020px) {
  .rl-last-shot { display: none; }
  .rl-panel { width: 268px; }
}
</style>
