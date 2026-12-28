import type { FpsJuiceConfig, FpsWeaponSpec } from './fps-weapons.ts';

export interface FpsViewport {
  width: number;
  height: number;
  worldW: number;
  worldH: number;
  baseScale: number;
}

export interface FpsCamera {
  camX: number;
  camY: number;
  zoom: number;
  shakeX: number;
  shakeY: number;
}

export interface FpsInputFrame {
  mouseX: number;
  mouseY: number;
  mouseDown: boolean;
  rmbActive: boolean;
  shiftDown: boolean;
  /** Spectrum separates the aim button from the trigger and alternate fire. */
  trigger?: 'primary' | 'alternate' | 'released';
}

export interface FpsAimState {
  adsProgress: number;
  /** 0..1 RE4R crosshair focus tightness while holding ADS. */
  focusProgress: number;
  crouchProgress?: number;
  strafing?: boolean;
  focusSuspended: boolean;
  lastMouseX?: number;
  lastMouseY?: number;
  focusJustLockedTimer?: number;
  dryFireTimer?: number;
  breathStamina: number;
  holdingBreath: boolean;
  swayTime: number;
  swayX: number;
  swayY: number;
  camX: number;
  camY: number;
  recoilPitch: number;
  recoilYaw: number;
  bloom: number;
  shakePower: number;
  shakeX: number;
  shakeY: number;
  hitstopTimer: number;
  vmKick: number;
  vmSlide: number;
  vmPump: number;
  vmBolt: number;
  flashTimer: number;
  flashColor: string;
  hitmarkerTimer: number;
  hitmarkerType: 'hit' | 'crit' | 'armor' | 'miss';
  minigunSpin: number;
  minigunAngle: number;
  railCharge: number;
  fireCharge: number;
  heat: number;
  overheated: boolean;
  mana: number;
  beamActive: boolean;
  beamTickTimer: number;
  reloading: boolean;
  reloadTimer: number;
  reloadDuration: number;
  fireCooldown: number;
  slowMo: boolean;
}

export function createFpsAimState(worldW = 1280, worldH = 720): FpsAimState {
  return {
    adsProgress: 0,
    focusProgress: 0,
    crouchProgress: 0,
    focusSuspended: false,
    focusJustLockedTimer: 0,
    dryFireTimer: 0,
    breathStamina: 1.0,
    holdingBreath: false,
    swayTime: 0,
    swayX: 0,
    swayY: 0,
    camX: worldW / 2,
    camY: worldH / 2,
    recoilPitch: 0,
    recoilYaw: 0,
    bloom: 0,
    shakePower: 0,
    shakeX: 0,
    shakeY: 0,
    hitstopTimer: 0,
    vmKick: 0,
    vmSlide: 0,
    vmPump: 0,
    vmBolt: 0,
    flashTimer: 0,
    flashColor: '#fde047',
    hitmarkerTimer: 0,
    hitmarkerType: 'hit',
    minigunSpin: 0,
    minigunAngle: 0,
    railCharge: 0,
    fireCharge: 0,
    heat: 0,
    overheated: false,
    mana: 100,
    beamActive: false,
    beamTickTimer: 0,
    reloading: false,
    reloadTimer: 0,
    reloadDuration: 1.0,
    fireCooldown: 0,
    slowMo: false,
  };
}

export function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

export function computeZoom(weapon: Pick<FpsWeaponSpec, 'adsZoom'>, adsProgress: number): number {
  return 1 + (weapon.adsZoom - 1) * easeOutCubic(adsProgress);
}

export function getAimScreenPos(
  input: Pick<FpsInputFrame, 'mouseX' | 'mouseY'>,
  state: Pick<FpsAimState, 'swayX' | 'swayY'> & Partial<Pick<FpsAimState, 'recoilPitch' | 'recoilYaw'>>,
): { x: number; y: number } {
  return {
    x: input.mouseX + state.swayX + (state.recoilYaw ?? 0) * 0.9,
    y: input.mouseY + state.swayY + (state.recoilPitch ?? 0) * 0.9,
  };
}

/** At this point the reticle appears and the trigger becomes live together. */
export const WEAPON_RAISED = 0.85;

export function worldToScreen(
  wx: number,
  wy: number,
  viewport: FpsViewport,
  cam: FpsCamera,
): { x: number; y: number } {
  const scale = viewport.baseScale * cam.zoom;
  return {
    x: viewport.width / 2 + (wx - cam.camX) * scale + cam.shakeX,
    y: viewport.height / 2 + (wy - cam.camY) * scale + cam.shakeY,
  };
}

export function screenToWorld(
  sx: number,
  sy: number,
  viewport: FpsViewport,
  cam: FpsCamera,
): { x: number; y: number } {
  const scale = viewport.baseScale * cam.zoom;
  return {
    x: cam.camX + (sx - cam.shakeX - viewport.width / 2) / scale,
    y: cam.camY + (sy - cam.shakeY - viewport.height / 2) / scale,
  };
}

/**
 * Pure logical spread radius (px), strictly independent of visual juice / reduced-motion options.
 * Used by the unified action model so display settings can never alter hit distribution.
 */
export function computeLogicalSpread(
  weapon: Pick<FpsWeaponSpec, 'hipSpread' | 'adsSpread' | 'hasLaser'>,
  state: Pick<FpsAimState, 'adsProgress' | 'focusProgress' | 'bloom'> &
    Partial<Pick<FpsAimState, 'focusSuspended' | 'strafing' | 'crouchProgress'>>,
): number {
  const focus = weapon.hasLaser ? Math.max(0.85, state.focusProgress) : state.focusProgress;
  const adsBlend = state.focusSuspended ? 0 : state.adsProgress * (0.38 + 0.62 * easeOutCubic(focus));
  const crouchMult = 1 - 0.25 * (state.crouchProgress ?? 0);
  const baseSpread = (weapon.hipSpread * (1 - adsBlend) + weapon.adsSpread * adsBlend) * crouchMult;
  return Math.max(0.2, baseSpread + (state.strafing ? 1.5 : 0) + state.bloom);
}

/**
 * Computes effective screen-space spread radius (px).
 * Incorporates RE4R dynamic focus: ADS starts wider and tightens to `adsSpread`
 * over `weapon.focusDuration` (laser sight accelerates focus dramatically).
 */
export function computeEffectiveSpread(
  weapon: Pick<FpsWeaponSpec, 'hipSpread' | 'adsSpread' | 'hasLaser'>,
  state: Pick<FpsAimState, 'adsProgress' | 'focusProgress' | 'bloom'> & Partial<Pick<FpsAimState, 'focusSuspended' | 'strafing' | 'crouchProgress'>>,
  juice: Pick<FpsJuiceConfig, 'shakeScale'>,
  logicOnly = false,
): number {
  if (logicOnly) return computeLogicalSpread(weapon, state);
  const focus = weapon.hasLaser ? Math.max(0.85, state.focusProgress) : state.focusProgress;
  const adsBlend = state.focusSuspended ? 0 : state.adsProgress * (0.38 + 0.62 * easeOutCubic(focus));
  const crouchMult = 1 - 0.25 * (state.crouchProgress ?? 0);
  const baseSpread = (weapon.hipSpread * (1 - adsBlend) + weapon.adsSpread * adsBlend) * crouchMult;
  const bloomWeight = juice.shakeScale > 0 ? 1 : 0.25;
  return Math.max(0.2, baseSpread + (state.strafing ? 1.5 : 0) + state.bloom * bloomWeight);
}

export function updateShake(state: FpsAimState, rawDt: number): void {
  if (state.shakePower > 0.1) {
    state.shakeX = (Math.random() - 0.5) * 2 * state.shakePower;
    state.shakeY = (Math.random() - 0.5) * 2 * state.shakePower;
    state.shakePower *= Math.pow(0.0008, rawDt);
  } else {
    state.shakeX = 0;
    state.shakeY = 0;
    state.shakePower = 0;
  }
}

export interface StepAimResult {
  dt: number;
  frozenByHitstop: boolean;
  firedRailCharge: number;
  firedMeteorCharge: number;
  reloadCompleted: boolean;
  overheatedNow: boolean;
}

export function cancelReload(state: FpsAimState): void {
  state.reloading = false;
  state.reloadTimer = 0;
}

export function stepFpsAim(
  state: FpsAimState,
  weapon: FpsWeaponSpec,
  juice: FpsJuiceConfig,
  input: FpsInputFrame,
  rawDt: number,
  viewport: FpsViewport,
  opts?: { allowAds?: boolean; allowPan?: boolean; panScale?: number; canHoldBreath?: boolean; aimActive?: boolean; suspendFocus?: boolean; crouchProgress?: number; pauseReload?: boolean },
): StepAimResult {
  const res: StepAimResult = {
    dt: 0,
    frozenByHitstop: false,
    firedRailCharge: 0,
    firedMeteorCharge: 0,
    reloadCompleted: false,
    overheatedNow: false,
  };

  if (state.hitstopTimer > 0) {
    state.hitstopTimer = Math.max(0, state.hitstopTimer - rawDt);
    updateShake(state, rawDt);
    res.frozenByHitstop = true;
    return res;
  }

  const dt = rawDt * (state.slowMo ? 0.3 : 1.0);
  res.dt = dt;

  // Natural mana regen & heat cooldown
  state.crouchProgress = opts?.crouchProgress ?? state.crouchProgress ?? 0;
  const channeling = weapon.paradigm === 'beam' && weapon.resType === 'mana' && input.mouseDown;
  if (!channeling) state.mana = Math.min(100, state.mana + dt * 24);
  if (!(weapon.paradigm === 'beam' && weapon.resType === 'heat' && input.mouseDown && !state.overheated)) {
    state.heat = Math.max(0, state.heat - dt * 32);
    if (state.heat <= 15) state.overheated = false;
  }

  // ADS interpolation
  const allowAds = opts?.allowAds ?? (weapon.tab === 0 || weapon.optic === 'ladder' || weapon.optic === 'laser' || weapon.optic === 'flashbang');
  const wantAds = !state.reloading && (opts?.aimActive ?? input.rmbActive) && allowAds;
  state.focusSuspended = opts?.suspendFocus ?? false;
  const targetAds = wantAds ? 1 : 0;
  state.adsProgress += (targetAds - state.adsProgress) * Math.min(1, rawDt * weapon.adsSpeed);
  if (Math.abs(targetAds - state.adsProgress) < 0.004) state.adsProgress = targetAds;

  // RE4R dynamic focus tightness (resets gradually on release, flick, or firing bloom)
  const prevFocus = state.focusProgress;
  if (state.lastMouseX !== undefined && state.lastMouseY !== undefined && dt > 0) {
    const flickDist = Math.hypot(input.mouseX - state.lastMouseX, input.mouseY - state.lastMouseY);
    if (flickDist > 8) {
      state.bloom = Math.min(weapon.maxBloom, state.bloom + Math.min(14, (flickDist - 8) * 0.22));
    }
    if (flickDist > 16) {
      state.focusProgress = Math.max(0, state.focusProgress - Math.min(0.42, (flickDist - 16) * 0.009));
    }
  }
  state.lastMouseX = input.mouseX;
  state.lastMouseY = input.mouseY;

  if (state.focusSuspended) {
    state.focusProgress = 0;
  } else if (wantAds && state.adsProgress > 0.35) {
    const focusRate = 1 / Math.max(0.08, weapon.focusDuration);
    state.focusProgress = Math.min(1, state.focusProgress + rawDt * focusRate);
  } else {
    state.focusProgress = Math.max(0, state.focusProgress - rawDt * 2.8);
  }
  if (prevFocus < 0.99 && state.focusProgress >= 0.99) {
    state.focusJustLockedTimer = 0.24;
  }
  if ((state.focusJustLockedTimer ?? 0) > 0) {
    state.focusJustLockedTimer = Math.max(0, (state.focusJustLockedTimer ?? 0) - rawDt);
  }
  if ((state.dryFireTimer ?? 0) > 0) {
    state.dryFireTimer = Math.max(0, (state.dryFireTimer ?? 0) - rawDt);
  }

  // Breath hold (Shift while ADS on scoped weapons or any ADS weapon when sway enabled)
  const canBreath =
    (opts?.canHoldBreath ?? weapon.optic === 'scope') &&
    state.adsProgress > 0.65 &&
    input.shiftDown &&
    state.breathStamina > 0.05;
  state.holdingBreath = canBreath;
  if (canBreath) {
    state.breathStamina = Math.max(0, state.breathStamina - rawDt * 0.28);
  } else {
    state.breathStamina = Math.min(1, state.breathStamina + rawDt * 0.22);
  }

  // Aim breathing sway
  state.swayTime += dt;
  if (juice.sway && !state.holdingBreath) {
    const crouchSwayMult = 1 - 0.45 * (state.crouchProgress ?? 0);
    // Transfer lost precision into continuous, visible drift instead of a hidden roll.
    const instability = input.trigger !== undefined && weapon.pellets === 1
      ? (1 - state.focusProgress) * 0.85 + Math.min(1, state.bloom / 20) + (state.strafing ? 0.5 : 0)
      : 0;
    const amp = weapon.swayAmp * (1 + instability) * crouchSwayMult * (weapon.optic === 'scope' ? 0.3 + state.adsProgress : 0.32 + state.adsProgress * 0.65);
    state.swayX = Math.sin(state.swayTime * 1.4) * amp;
    state.swayY = Math.cos(state.swayTime * 2.0) * amp * 0.7;
  } else {
    state.swayX *= Math.pow(0.01, rawDt);
    state.swayY *= Math.pow(0.01, rawDt);
  }

  // Special charge / spin-up weapons
  if (weapon.id === 'm134') {
    const spinning = input.mouseDown || input.rmbActive;
    state.minigunSpin = Math.max(0, Math.min(1, state.minigunSpin + (spinning ? dt * 1.65 : -dt * 1.1)));
    state.minigunAngle += state.minigunSpin * dt * 28;
  } else {
    state.minigunSpin = 0;
  }

  if (state.focusSuspended) {
    state.railCharge = 0;
    state.fireCharge = 0;
  } else if (weapon.paradigm === 'charge_pierce') {
    const charging = (input.trigger === undefined ? input.mouseDown || input.rmbActive : input.trigger === 'primary') && state.fireCooldown <= 0 && !state.reloading && !state.overheated;
    if (charging) {
      state.railCharge = Math.min(1, state.railCharge + dt * 1.35);
    } else if (state.railCharge > 0) {
      if (state.railCharge >= 0.25) res.firedRailCharge = state.railCharge;
      state.railCharge = 0;
    }
  } else {
    state.railCharge = 0;
  }

  if (!state.focusSuspended && weapon.id === 'fire_tome') {
    if ((input.trigger === undefined ? input.rmbActive : input.trigger === 'alternate') && state.mana >= 28 && state.fireCooldown <= 0) {
      state.fireCharge = Math.min(1, state.fireCharge + dt * 1.1);
    } else if (state.fireCharge > 0.15) {
      res.firedMeteorCharge = state.fireCharge;
      state.fireCharge = 0;
    } else {
      state.fireCharge = 0;
    }
  } else {
    state.fireCharge = 0;
  }

  // Smooth camera follow + recoil offset
  if (opts?.allowPan !== false) {
    const panScale = opts?.panScale ?? 1;
    const nx = viewport.width > 0 ? (input.mouseX - viewport.width / 2) / (viewport.width / 2) : 0;
    const ny = viewport.height > 0 ? (input.mouseY - viewport.height / 2) / (viewport.height / 2) : 0;
    const panX = viewport.worldW * (0.06 + 0.28 * easeOutCubic(state.adsProgress)) * panScale;
    const panY = viewport.worldH * (0.05 + 0.26 * easeOutCubic(state.adsProgress)) * panScale;
    state.camX += (viewport.worldW / 2 + nx * panX + state.recoilYaw - state.camX) * Math.min(1, rawDt * 18);
    state.camY += (viewport.worldH / 2 + ny * panY + state.recoilPitch - state.camY) * Math.min(1, rawDt * 18);
  }

  // Recoil & bloom recovery
  const recMult = weapon.recoilRecoveryMult ?? 1;
  state.recoilPitch *= Math.pow(0.0015, dt * recMult);
  state.recoilYaw *= Math.pow(0.0015, dt * recMult);
  state.bloom = Math.max(0, state.bloom - dt * 48 * recMult);

  // Viewmodel animation recovery
  state.vmKick *= Math.pow(0.0005, dt);
  state.vmSlide *= Math.pow(0.0001, dt);
  state.vmPump = Math.max(0, state.vmPump - dt * 2.5);
  state.vmBolt = Math.max(0, state.vmBolt - dt * 1.45);
  if (state.flashTimer > 0) state.flashTimer = Math.max(0, state.flashTimer - rawDt);
  if (state.hitmarkerTimer > 0) state.hitmarkerTimer = Math.max(0, state.hitmarkerTimer - rawDt);
  if (state.fireCooldown > 0) state.fireCooldown = Math.max(0, state.fireCooldown - dt);

  // Reload timer
  if (state.reloading && !opts?.pauseReload) {
    state.reloadTimer -= dt;
    if (state.reloadTimer <= 0) {
      state.reloading = false;
      state.reloadTimer = 0;
      res.reloadCompleted = true;
    }
  }

  updateShake(state, rawDt);
  return res;
}

export function applyRecoilImpulse(
  state: FpsAimState,
  weapon: FpsWeaponSpec,
  juice: FpsJuiceConfig,
  rng: () => number = Math.random,
  logicOnly = false,
): void {
  const crouchRecoilMult = 1 - 0.2 * (state.crouchProgress ?? 0);
  const rScale = (logicOnly ? 1 : juice.shakeScale) * (1 - state.adsProgress * 0.25) * crouchRecoilMult;
  state.recoilPitch -= weapon.recoilPitch * rScale;
  state.recoilYaw += (rng() - 0.5) * 2 * weapon.recoilYaw * rScale;
  state.bloom = Math.min(weapon.maxBloom, state.bloom + weapon.bloomPerShot * (1 - state.adsProgress * 0.35));
  // Rapid fire briefly disrupts RE4R crosshair focus tightness.
  state.focusProgress = Math.max(0, state.focusProgress - (weapon.hasLaser ? 0.12 : 0.45));
  if (juice.shakeScale > 0) {
    state.shakePower = Math.max(state.shakePower, weapon.shake * juice.shakeScale);
  }
  state.vmKick = Math.min(48, weapon.kickBack);
  state.vmSlide = 1.0;
  if (juice.flash) {
    state.flashTimer = 0.055;
    state.flashColor = weapon.flashColor;
  }
}

/** Single shots follow the dot. Only multi-pellet loads use a cone in Spectrum. */
export function spectrumShotPoints(
  center: { x: number; y: number },
  weapon: FpsWeaponSpec,
  state: FpsAimState,
  juice: FpsJuiceConfig,
  rng: () => number = Math.random,
  logicOnly = false,
): Array<{ sx: number; sy: number }> {
  return weapon.pellets > 1
    ? samplePelletPoints(center, weapon, state, juice, rng, logicOnly)
    : [{ sx: center.x, sy: center.y }];
}

export function samplePelletPoints(
  aimScreen: { x: number; y: number },
  weapon: Pick<FpsWeaponSpec, 'pellets' | 'hipSpread' | 'adsSpread' | 'hasLaser'>,
  state: Pick<FpsAimState, 'adsProgress' | 'focusProgress' | 'bloom'>,
  juice: Pick<FpsJuiceConfig, 'shakeScale'>,
  rng: () => number = Math.random,
  logicOnly = false,
): Array<{ sx: number; sy: number }> {
  const spread = computeEffectiveSpread(weapon, state, juice, logicOnly);
  const count = Math.max(1, weapon.pellets);
  const out: Array<{ sx: number; sy: number }> = [];
  for (let i = 0; i < count; i++) {
    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * spread;
    out.push({
      sx: aimScreen.x + Math.cos(ang) * rad,
      sy: aimScreen.y + Math.sin(ang) * rad,
    });
  }
  return out;
}

export interface HitboxRect<TPart extends string = string> {
  part: TPart;
  x: number;
  y: number;
  w: number;
  h: number;
  priority: number;
}

export interface HitboxTarget<TId extends string = string, TPart extends string = string> {
  id: TId;
  depth: number;
  boxes: readonly HitboxRect<TPart>[];
}

export interface HitboxQueryResult<TId extends string = string, TPart extends string = string> {
  targetId: TId;
  part: TPart;
  depth: number;
}

/**
 * Front-to-back multi-part hit detection.
 * Within a single target, the highest priority part wins (weak > hand > head > legs > body).
 */
export function queryHitboxes<TId extends string, TPart extends string>(
  px: number,
  py: number,
  targets: readonly HitboxTarget<TId, TPart>[],
  penetrate = false,
): Array<HitboxQueryResult<TId, TPart>> {
  const ordered = [...targets].sort((a, b) => a.depth - b.depth);
  const hits: Array<HitboxQueryResult<TId, TPart>> = [];

  for (const t of ordered) {
    let best: HitboxRect<TPart> | null = null;
    for (const box of t.boxes) {
      if (px >= box.x && px <= box.x + box.w && py >= box.y && py <= box.y + box.h) {
        if (!best || box.priority > best.priority) best = box;
      }
    }
    if (best) {
      hits.push({ targetId: t.id, part: best.part, depth: t.depth });
      if (!penetrate) break;
    }
  }
  return hits;
}

export type ProjectileKind = 'grenade' | 'flashbang' | 'fireball' | 'missile' | 'icelance';

export interface ProjectileEntity {
  type: ProjectileKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  life: number;
  maxLife: number;
  damage: number;
  radius: number;
  aoeRadius: number;
  charge?: number;
  targetId?: string | null;
  p0x?: number;
  p0y?: number;
  cx?: number;
  cy?: number;
  tx?: number;
  ty?: number;
  t?: number;
  speed?: number;
  trail?: Array<{ x: number; y: number }>;
}

export interface ProjectileImpactEvent {
  projectile: ProjectileEntity;
  x: number;
  y: number;
}

export function stepProjectiles(
  list: ProjectileEntity[],
  dt: number,
  resolveTargetCenter?: (id: string) => { x: number; y: number } | null,
): ProjectileImpactEvent[] {
  const impacts: ProjectileImpactEvent[] = [];

  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    if (p.type === 'missile') {
      const nextT = (p.t ?? 0) + dt * (p.speed ?? 2.2);
      p.t = nextT;
      if (p.targetId && resolveTargetCenter) {
        const c = resolveTargetCenter(p.targetId);
        if (c) {
          p.tx = c.x;
          p.ty = c.y;
        }
      }
      const p0x = p.p0x ?? p.x;
      const p0y = p.p0y ?? p.y;
      const cx = p.cx ?? (p0x + (p.tx ?? p.x)) / 2;
      const cy = p.cy ?? Math.min(p0y, p.ty ?? p.y) - 120;
      const tx = p.tx ?? p.x;
      const ty = p.ty ?? p.y;
      const clampedT = Math.min(1, nextT);
      const u = 1 - clampedT;
      p.x = u * u * p0x + 2 * u * clampedT * cx + clampedT * clampedT * tx;
      p.y = u * u * p0y + 2 * u * clampedT * cy + clampedT * clampedT * ty;
      if (!p.trail) p.trail = [];
      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > 14) p.trail.shift();

      if (nextT >= 1) {
        impacts.push({ projectile: p, x: tx, y: ty });
        list.splice(i, 1);
      }
      continue;
    }

    p.vy += p.g * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    if (p.life <= 0) {
      impacts.push({ projectile: p, x: p.x, y: p.y });
      list.splice(i, 1);
    }
  }

  return impacts;
}

export interface ChainCandidate {
  id: string;
  x: number;
  y: number;
}

export function resolveChainLightningTargets(
  origin: ChainCandidate,
  candidates: readonly ChainCandidate[],
  maxChains = 3,
  maxDist = 340,
): ChainCandidate[] {
  const visited = new Set<string>([origin.id]);
  const chain: ChainCandidate[] = [];
  let curr = origin;

  for (let i = 0; i < maxChains; i++) {
    let next: ChainCandidate | null = null;
    let bestD = maxDist;
    for (const c of candidates) {
      if (visited.has(c.id)) continue;
      const d = Math.hypot(c.x - curr.x, c.y - curr.y);
      if (d < bestD) {
        bestD = d;
        next = c;
      }
    }
    if (!next) break;
    visited.add(next.id);
    chain.push(next);
    curr = next;
  }

  return chain;
}

export interface TargetStatusState {
  burnTimer: number;
  burnTick: number;
  chill: number;
  frozenTimer: number;
}

export function createTargetStatus(): TargetStatusState {
  return {
    burnTimer: 0,
    burnTick: 0,
    chill: 0,
    frozenTimer: 0,
  };
}

export function stepTargetStatus(
  status: TargetStatusState,
  dt: number,
): { burnDamage: number; slowMult: number } {
  let burnDamage = 0;
  if (status.burnTimer > 0) {
    status.burnTimer = Math.max(0, status.burnTimer - dt);
    status.burnTick -= dt;
    if (status.burnTick <= 0) {
      status.burnTick = 0.45;
      burnDamage = 12;
    }
  }

  if (status.frozenTimer > 0) {
    status.frozenTimer = Math.max(0, status.frozenTimer - dt);
    if (status.frozenTimer <= 0) status.chill = 0;
  } else if (status.chill > 0) {
    status.chill = Math.max(0, status.chill - dt * 16);
  }

  const slowMult = status.frozenTimer > 0 ? 0 : 1 - (status.chill / 100) * 0.78;
  return { burnDamage, slowMult };
}
