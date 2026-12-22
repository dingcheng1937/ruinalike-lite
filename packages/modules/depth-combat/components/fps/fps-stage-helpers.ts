import { enemyViewDepth } from '../../engine/fps-arena-engine';
import type { ArenaEnemy, ArenaEnvProp, ArenaEvent, ArenaIncomingAxe, FpsArenaEngine } from '../../engine/fps-arena-engine';
import {
  screenToWorld,
  worldToScreen,
  type FpsAimState,
  type FpsCamera,
  type FpsViewport,
} from '../../engine/fps-ballistics';
import type { FpsJuiceConfig, FpsWeaponSpec } from '../../engine/fps-weapons';
import { labels, type Part } from '../../engine/track';
import { TACTICAL_LANE_WIDTH, projectTacticalEnemy, projectTacticalGround } from '../../../../combat-space/tactical-projection';
import { drawTacticalAttack, drawTacticalCorridor, tacticalAttackLabel, type TacticalCorridorTextures } from '../../../../combat-view/tactical-corridor';
import { SPECTRUM_HAND_QUAD } from '../hud/combat-art/spectrum';
import {
  computeSpriteFogFactor,
  resolveCorridorAtmosphere,
  resolvePostFxConfig,
  type CorridorStylePresetId,
  type Ps1ResolutionTier,
} from '../hud/corridor-postfx';
import type { SpriteAssetBank, SpriteSheetKey } from '../hud/fps-sprite-collider';
import type { FpsVfxPool } from '../hud/fps-vfx';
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
} from '../hud/fps-viewmodel';
import { projectEnemy, resolveEnemyVisual, type HudEnemy } from '../hud/hudProjection';

export const FPS_WORLD_W = 1280;
export const FPS_WORLD_H = 720;

export interface WorldEnemyLayout {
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

export interface WorldPropLayout {
  prop: ArenaEnvProp;
  x: number;
  y: number;
  size: number;
}

export interface WorldHitEntry {
  layout: WorldEnemyLayout;
  part: Part;
  lx: number;
  ly: number;
}

export interface WorldHitTestResult {
  axe?: ArenaIncomingAxe;
  prop?: WorldPropLayout;
  hits: WorldHitEntry[];
}

export interface FpsEventFeedbackOptions {
  aim: FpsAimState;
  vfx: FpsVfxPool;
  juice: FpsJuiceConfig;
  respectJuiceToggles?: boolean;
  applyResourceRefunds?: boolean;
  worldW?: number;
  worldH?: number;
  onDamageArc?: (side: 'left' | 'center' | 'right') => void;
  onDamageDealt?: (dmg: number) => void;
}

export interface FpsRenderCanvasContext {
  canvas: HTMLCanvasElement;
  worldSpriteCanvas: HTMLCanvasElement | null;
  propScratchCanvas: HTMLCanvasElement | null;
  corridorTextures?: TacticalCorridorTextures;
  engine: FpsArenaEngine;
  spriteBank: SpriteAssetBank;
  vfx: FpsVfxPool;
  aim: FpsAimState;
  juice: FpsJuiceConfig;
  weapon: FpsWeaponSpec;
  viewport: FpsViewport;
  cam: FpsCamera;
  baseScale: number;
  width: number;
  height: number;
  now: number;
  usePostFx: boolean;
  renderStyle: CorridorStylePresetId;
  ps1Tier: Ps1ResolutionTier;
  screenAim: { x: number; y: number };
  worldAim: { x: number; y: number };
  lastMuzzle: { x: number; y: number };
  lockedEnemyUids: readonly string[];
  impact?: { kind: string; side: string; timer: number; height: string };
  damageArc?: { side: 'left' | 'center' | 'right'; timer: number };
  kickTimer?: number;
  knifeSlashTimer?: number;
  knifeThrustProgress?: number;
  worldW?: number;
  worldH?: number;
}

export function enemyToHudShape(e: ArenaEnemy, engine: FpsArenaEngine): HudEnemy {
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
    yellow: engine.isEnemyInYellowWindow(e),
    windup: e.spec.windupMs,
    executable: engine.getExecutionTarget()?.uid === e.uid,
    parts: parts.map((part) => ({ part, x: 0.5, y: 0.45 })),
  };
}

export function computeWorldEnemies(
  engine: FpsArenaEngine,
  noSway = false,
  worldW = FPS_WORLD_W,
  worldH = FPS_WORLD_H,
): WorldEnemyLayout[] {
  const living = [...engine.livingEnemies].sort((a, b) => b.visualDistance - a.visualDistance);
  return living.map((e, idx) => {
    const hud = enemyToHudShape(e, engine);
    const recoil = engine.tactical
      ? Boolean(e.parriedMs || (e.winceMs ?? 0) > 0 || (e.recentHitMs > 90 && !e.chargeMs && (e.stunMs || e.restMs > 0 || e.recentHitPart === 'head')))
      : e.recentHitMs > 0;
    const vis = resolveEnemyVisual(hud, recoil);
    if (engine.tactical) {
      let pose = vis.pose;
      if ((e.proneMs ?? 0) > 0) pose = 4;
      else if ((e.downMs > 0 && e.staggerKind === 'knee') || (e.getupMs ?? 0) > 0) pose = 3;
      else if ((e.downMs > 0 && e.staggerKind === 'face') || (e.winceMs ?? 0) > 0 || e.parriedMs) pose = 2;
      else if (e.chargeMs > 0 || e.spec.ranged) pose = 1;
      else pose = 0;

      const p = projectTacticalEnemy((e.lanePosition ?? 0) - engine.tactical.position, enemyViewDepth(e), worldW, worldH, engine.tactical.crouchProgress);
      // One transform for hit testing, decals and drawing. Keep the feet anchored.
      const flinch = Math.sin(Math.PI * Math.min(1, e.recentHitMs / 260));
      const lungeStretch = e.aiState === 'lunge' ? 1.06 : 1;
      const leg = pose === 4 ? 0 : e.downMs > 0 ? .12 : e.legStagger * .095;
      const recoilDepth = e.parriedMs ? .13 * Math.sin(Math.PI*e.parriedMs/320)
        : flinch * (e.recentHitPart === 'head' ? .055 : e.recentHitPart === 'body' ? .024 : 0);
      const proneLift = pose === 4 ? Math.round(p.height * 0.22) : 0;
      return { enemy: e, hud, sheet: vis.sheet, pose,
        parts: e.revealed ? e.spec.parts : ['shell'], x: p.x, y: p.y - proneLift,
        width: p.width * (1-recoilDepth) * lungeStretch, height: p.height * (1-leg-recoilDepth) * lungeStretch };
    }
    const proj = projectEnemy(hud, idx, living.length, worldW / worldH, noSway);
    return {
      enemy: e,
      hud,
      sheet: vis.sheet,
      pose: vis.pose,
      parts: e.revealed ? e.spec.parts : ['shell'],
      x: proj.x * worldW,
      y: proj.footY * worldH,
      width: proj.width * worldW,
      height: proj.height * worldH,
    };
  });
}

export function getWorldEnemyCenter(
  engine: FpsArenaEngine,
  uid: string,
  noSway = false,
  worldW = FPS_WORLD_W,
  worldH = FPS_WORLD_H,
): { x: number; y: number } | null {
  const layout = computeWorldEnemies(engine, noSway, worldW, worldH).find(
    (item) => item.enemy.uid === uid,
  );
  return layout ? { x: layout.x, y: layout.y - layout.height * 0.52 } : null;
}

export function computeWorldProps(
  engine: FpsArenaEngine,
  worldW = FPS_WORLD_W,
  worldH = FPS_WORLD_H,
): WorldPropLayout[] {
  return engine.props
    .filter((p) => !p.triggered)
    .map((p) => {
      if (engine.tactical) {
        const ground = projectTacticalGround(p.lane * TACTICAL_LANE_WIDTH - engine.tactical.position, p.distance, worldW, worldH, engine.tactical.crouchProgress);
        return { prop: p, x: ground.x, y: ground.y, size: Math.max(35, ground.scale * 0.8) };
      }
      const z = Math.max(2.2, p.distance);
      const scale = Math.max(0.45, Math.min(1.15, 4.6 / z));
      const size = Math.round(92 * scale);
      const x = worldW * 0.5 + p.lane * (230 * (6.2 / z));
      const y = worldH * (0.61 + (1 - Math.min(1, z / 10)) * 0.22);
      return { prop: p, x, y, size };
    });
}

export function getAxeWorldState(
  engine: FpsArenaEngine,
  axe: ArenaIncomingAxe,
  noSway = false,
  worldW = FPS_WORLD_W,
  worldH = FPS_WORLD_H,
): { x: number; y: number; r: number } {
  if (engine.tactical && axe.tacticalAttack) {
    const from = projectTacticalGround((axe.sourceLane ?? 0) - engine.tactical.position, axe.startDist, worldW, worldH, engine.tactical.crouchProgress);
    const to = projectTacticalGround(axe.tacticalAttack.center - engine.tactical.position, 1.5, worldW, worldH, engine.tactical.crouchProgress);
    const t = Math.min(1, axe.progress);
    return { x: from.x + (to.x - from.x) * t, y: (from.y - from.scale * 1.4) * (1 - t) + (to.y - to.scale * 1.42) * t - Math.sin(t * Math.PI) * 70, r: 14 + t * 28 };
  }
  const thrower = computeWorldEnemies(engine, noSway, worldW, worldH).find(
    (l) => l.enemy.uid === axe.enemyUid,
  );
  const startX = thrower ? thrower.x : worldW * 0.5;
  const startY = thrower ? thrower.y - thrower.height * 0.72 : worldH * 0.35;
  const t = Math.min(1, axe.progress);
  return {
    x: startX + (worldW * 0.5 + axe.xOffset - startX) * t,
    y: startY + (worldH * 0.52 - startY) * t + Math.sin(t * Math.PI) * -70,
    r: 14 + t * 28,
  };
}

export function hitTestWorldAll(
  engine: FpsArenaEngine,
  spriteBank: SpriteAssetBank,
  wx: number,
  wy: number,
  penetrate = false,
  noSway = false,
  includeProps = true,
  worldW = FPS_WORLD_W,
  worldH = FPS_WORLD_H,
): WorldHitTestResult {
  for (const axe of engine.incomingAxes) {
    const st = getAxeWorldState(engine, axe, noSway, worldW, worldH);
    if (Math.hypot(wx - st.x, wy - st.y) <= st.r + 8) {
      return { axe, hits: [] };
    }
  }
  let propHit: WorldPropLayout | undefined;
  if (includeProps && engine.props.length > 0) {
    for (const pl of computeWorldProps(engine, worldW, worldH)) {
      if (Math.abs(wx - pl.x) <= pl.size * 0.44 && wy >= pl.y - pl.size && wy <= pl.y + 6) {
        if (!engine.tactical) return { prop: pl, hits: [] };
        if (!propHit || pl.prop.distance < propHit.prop.distance) propHit = pl;
      }
    }
  }
  const layouts = [...computeWorldEnemies(engine, noSway, worldW, worldH)].sort(
    (a, b) => a.enemy.visualDistance - b.enemy.visualDistance,
  );
  const hits: WorldHitEntry[] = [];
  for (const l of layouts) {
    if (propHit && propHit.prop.distance < l.enemy.visualDistance) break;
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
  if (hits.length === 0 && propHit) return { prop: propHit, hits: [] };
  return { hits };
}

export function spawnArenaEventFeedback(
  engine: FpsArenaEngine,
  events: readonly ArenaEvent[],
  fallbackWx: number,
  fallbackWy: number,
  opts: FpsEventFeedbackOptions,
): void {
  const { aim, vfx, juice } = opts;
  const worldW = opts.worldW ?? FPS_WORLD_W;
  const worldH = opts.worldH ?? FPS_WORLD_H;
  const showVfx = !opts.respectJuiceToggles || juice.vfx;
  const allowHitstop = !opts.respectJuiceToggles || juice.hitstop;
  const noSway = !juice.sway;

  for (const ev of events) {
    if (ev.dmg && ev.kind !== 'hurt' && ev.kind !== 'block') {
      opts.onDamageDealt?.(ev.dmg);
    }
    if (opts.applyResourceRefunds) {
      if (ev.resourceRefund) {
        if (ev.resourceRefund.kind === 'mana') {
          aim.mana = Math.min(100, aim.mana + ev.resourceRefund.amount);
        }
        if (ev.resourceRefund.kind === 'heat') {
          aim.heat = Math.max(0, aim.heat - ev.resourceRefund.amount);
        }
      }
      if (ev.secondaryRefund) {
        if (ev.secondaryRefund.mana) {
          aim.mana = Math.min(100, aim.mana + ev.secondaryRefund.mana);
        }
        if (ev.secondaryRefund.heat) {
          aim.heat = Math.max(0, aim.heat - ev.secondaryRefund.heat);
        }
      }
    }

    const center = ev.enemyUid ? getWorldEnemyCenter(engine, ev.enemyUid, noSway, worldW, worldH) : null;
    const wx = ev.wx ?? center?.x ?? fallbackWx;
    const wy = ev.wy ?? center?.y ?? fallbackWy;

    if (ev.kind === 'miss') {
      aim.hitmarkerTimer = 0.12;
      aim.hitmarkerType = 'miss';
      if (showVfx) {
        vfx.spawnSparks(wx, wy, 5, '#94a3b8', 'world');
        vfx.spawnText(wx, wy - 14, ev.label, ev.color, false, 0.55);
      }
    } else if (engine.tactical && ev.kind === 'block' && ev.dmg) {
      if (allowHitstop) aim.hitstopTimer = .026;
      aim.vmKick = Math.max(aim.vmKick, 13);
      opts.onDamageArc?.(ev.laneSide ?? 'center');
      if (showVfx) {
        vfx.spawnSparks(worldW*.53, worldH*.61, 9, '#ffd794', 'world');
        vfx.spawnText(worldW*.5, worldH*.35, ev.label, '#ffe6aa', true);
      }
    } else if (ev.kind === 'hurt') {
      if (engine.tactical) {
        if (allowHitstop) aim.hitstopTimer = .042;
        aim.vmKick = Math.max(aim.vmKick, 25);
      }
      if (!opts.respectJuiceToggles || juice.shakeScale > 0) {
        aim.shakePower = Math.max(aim.shakePower, 18 * juice.shakeScale);
      }
      opts.onDamageArc?.(ev.laneSide ?? 'center');
      if (showVfx) {
        vfx.spawnText(worldW * 0.5, worldH * 0.28, ev.label, ev.color, true);
      }
    } else if (ev.kind === 'dodge' || ev.kind === 'crouch_evade' || ev.kind === 'safe') {
      if (showVfx) vfx.spawnText(worldW * 0.5, worldH * 0.67, ev.label, ev.color, ev.big ?? false, 0.75);
    } else if (ev.kind === 'parry' || ev.kind === 'axe_intercept') {
      if (allowHitstop) aim.hitstopTimer = engine.tactical ? .065 : .045;
      if (showVfx) {
        vfx.spawnShockwave(wx, wy, 90, ev.kind === 'axe_intercept' ? '#fbbf24' : '#7dd3fc', 0.3);
        vfx.spawnSparks(wx, wy, 18, ev.color, 'world');
        vfx.spawnText(wx, wy - 20, ev.label, ev.color, true);
      }
    } else if (ev.kind === 'prop') {
      if (allowHitstop) aim.hitstopTimer = 0.045;
      if (!opts.respectJuiceToggles || juice.shakeScale > 0) {
        aim.shakePower = Math.max(aim.shakePower, 16 * juice.shakeScale);
      }
      if (showVfx) {
        vfx.spawnShockwave(wx, wy, 200, ev.color, 0.42);
        vfx.spawnSparks(wx, wy, 26, ev.color, 'world');
        vfx.spawnText(wx, wy - 28, ev.label, ev.color, true, 1.0);
      }
    } else if (ev.kind === 'enrage') {
      if (showVfx) {
        vfx.spawnShockwave(wx, wy, 150, '#ef4444', 0.4);
        vfx.spawnText(wx, wy - 36, ev.label, '#ef4444', true, 1.15);
      }
    } else if (ev.kind === 'flash') {
      if (showVfx) {
        vfx.spawnShockwave(worldW / 2, worldH / 2, 520, '#f8fafc', 0.45);
        vfx.spawnText(worldW / 2, worldH * 0.34, ev.label, ev.color, true, 1.1);
      }
    } else if (ev.kind === 'regen' || ev.kind === 'shield_absorb') {
      if (showVfx) {
        vfx.spawnText(wx, wy - 24, ev.label, ev.color, false, 0.7);
      }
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
      // Layer feedback: only crits, staggers, heavy combos, or shotgun blasts trigger hitstop
      const strongHit = Boolean(ev.isCrit || ev.kind === 'shatter' || ev.kind === 'overload' || ev.sfx === 'stagger');
      if (engine.tactical && ev.kind === 'hit' && engine.activeWeapon.pellets > 1 && allowHitstop) {
        aim.hitstopTimer = .048;
      } else if (strongHit && allowHitstop) {
        aim.hitstopTimer = ev.kind === 'shatter' || ev.kind === 'overload' || ev.sfx === 'stagger' ? 0.052 : 0.036;
      }
      if (showVfx) {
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
}

export function drawFoggedPropImage(
  ctx: CanvasRenderingContext2D,
  scratchCanvas: HTMLCanvasElement | null,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  size: number,
  fogAlpha: number,
  fogColor: string,
): void {
  ctx.drawImage(img, dx, dy, size, size);
  if (fogAlpha <= 0.02 || !scratchCanvas) return;
  const dim = Math.max(16, Math.round(size));
  if (scratchCanvas.width !== dim || scratchCanvas.height !== dim) {
    scratchCanvas.width = dim;
    scratchCanvas.height = dim;
  }
  const pctx = scratchCanvas.getContext('2d');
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
  ctx.drawImage(scratchCanvas, dx, dy, size, size);
  ctx.restore();
}

/**
 * Shared two-pass single-Canvas 2.5D combat renderer:
 * - Pass A renders world props, fog-matched enemies, flying axes, VFX, and viewmodel
 *   into the offscreen sprite buffer that enters the Corridor3D Post-FX Shader.
 * - Pass B renders crisp non-pixelated tactical HUD bars, hover outlines, laser sight,
 *   sniper scope, and dynamic crosshair directly onto the overlay canvas.
 */
export function renderFpsCombatCanvas(ctx: FpsRenderCanvasContext): { x: number; y: number } {
  const overlayCtx = ctx.canvas.getContext('2d');
  if (!overlayCtx) return ctx.lastMuzzle;

  const {
    engine,
    spriteBank,
    vfx,
    aim,
    juice,
    weapon: w,
    viewport: vp,
    cam,
    width,
    height,
    now,
    usePostFx,
    renderStyle,
    ps1Tier,
    screenAim,
    worldAim,
  } = ctx;
  const worldW = ctx.worldW ?? FPS_WORLD_W;
  const worldH = ctx.worldH ?? FPS_WORLD_H;
  const noSway = !juice.sway;

  overlayCtx.clearRect(0, 0, width, height);

  let spriteCtx: CanvasRenderingContext2D = overlayCtx;
  if ((engine.tactical || usePostFx) && ctx.worldSpriteCanvas) {
    const target = engine.tactical ? { width: 1280, height: 720 } : { width: Math.max(160, Math.floor(width)), height: Math.max(120, Math.floor(height)) };
    const targetW = target.width;
    const targetH = target.height;
    if (ctx.worldSpriteCanvas.width !== targetW || ctx.worldSpriteCanvas.height !== targetH) {
      ctx.worldSpriteCanvas.width = targetW;
      ctx.worldSpriteCanvas.height = targetH;
    }
    const wctx = ctx.worldSpriteCanvas.getContext('2d');
    if (wctx) {
      wctx.setTransform(1, 0, 0, 1, 0, 0);
      wctx.clearRect(0, 0, targetW, targetH);
      if (engine.tactical) wctx.setTransform(targetW / width, 0, 0, targetH / height, 0, 0);
      wctx.imageSmoothingEnabled = renderStyle !== 'ps1_retro';
      spriteCtx = wctx;
    }
  }

  const scale = ctx.baseScale * cam.zoom;
  const hoverCheck = hitTestWorldAll(
    engine,
    spriteBank,
    worldAim.x,
    worldAim.y,
    false,
    noSway,
    true,
    worldW,
    worldH,
  );
  const hoveredHit = hoverCheck.hits[0];

  const atmSpec = resolveCorridorAtmosphere(
    engine.mutator?.atmosphere ?? 'standard',
    usePostFx ? renderStyle : 'realistic',
    ps1Tier,
  );
  const fxCfg = resolvePostFxConfig(usePostFx ? renderStyle : 'realistic', ps1Tier);
  const props = computeWorldProps(engine, worldW, worldH);
  const layouts = computeWorldEnemies(engine, noSway, worldW, worldH);
  const propImgs = spriteBank.propImages;
  const axeImg = propImgs.flyingAxe;

  // ============== PASS A: WORLD SPRITES + VIEWMODEL (enters Post-FX Shader) ==============
  spriteCtx.save();
  spriteCtx.translate(width / 2 + cam.shakeX, height / 2 + cam.shakeY);
  spriteCtx.scale(scale, scale);
  spriteCtx.translate(-cam.camX, -cam.camY);

  if (engine.tactical) {
    drawTacticalCorridor(spriteCtx, worldW, worldH, engine.mutator?.atmosphere ?? 'standard', renderStyle, ctx.corridorTextures, engine.tactical);
    for (const l of layouts) {
      const e = l.enemy;
      if (e.chargeMs > 0 && e.tacticalAttack) drawTacticalAttack(spriteCtx, e.tacticalAttack, e.distance, worldW, worldH, engine.isEnemyInYellowWindow(e), engine.tactical);
    }
    for (const axe of engine.incomingAxes) {
      if (axe.tacticalAttack) drawTacticalAttack(spriteCtx, axe.tacticalAttack, axe.startDist, worldW, worldH, engine.isAxeInYellowWindow(axe), engine.tactical);
    }
  }

  const drawProp = (pl: WorldPropLayout) => {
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
        ctx.propScratchCanvas,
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
  };

  const drawEnemy = (l: WorldEnemyLayout) => {
    const e = l.enemy;
    if (engine.tactical) {
      spriteCtx.fillStyle = 'rgba(0,0,0,.52)';
      spriteCtx.beginPath();
      spriteCtx.ellipse(l.x, l.y + 2, l.width * 0.42, Math.max(3, l.height * 0.022), 0, 0, Math.PI * 2);
      spriteCtx.fill();
    }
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
        down: !engine.tactical && e.downMs > 0,
        unknown: !e.revealed,
        legStagger: engine.tactical ? 0 : e.legStagger,
        fogAmount: enemyFog,
        fogColor: atmSpec.fogColorCss,
        shieldActive: e.shieldHp > 0 && engine.blindMs <= 0,
        regenerating:
          !!e.spec.regenPerSec &&
          e.burnTimer <= 0 &&
          e.frozenTimer <= 0 &&
          e.hp < e.spec.maxHp,
        enraged: e.enraged,
        stunned: e.stunMs > 0,
        counterWindow: Boolean(engine.tactical && (e.counterWindowMs ?? 0) > 0),
      },
      e.decals,
      {
        nowMs: now,
        localFlash: Boolean(engine.tactical && e.recentHitMs > 0),
        parts: l.parts,
        hoverPart: hoveredHit?.layout.enemy.uid === e.uid ? hoveredHit.part : null,
      },
    );
  };

  if (engine.tactical) {
    const layers = [
      ...props.map((p) => ({ depth: p.prop.distance, draw: () => drawProp(p) })),
      ...layouts.map((l) => ({ depth: l.enemy.visualDistance, draw: () => drawEnemy(l) })),
    ];
    for (const layer of layers.sort((a, b) => b.depth - a.depth)) layer.draw();
  } else {
    props.forEach(drawProp);
    layouts.forEach(drawEnemy);
  }

  for (const axe of engine.incomingAxes) {
    const st = getAxeWorldState(engine, axe, noSway, worldW, worldH);
    spriteCtx.save();
    spriteCtx.translate(st.x, st.y);
    spriteCtx.rotate(now * 0.022);
    if (axeImg) {
      const sz = st.r * 2.1;
      spriteCtx.drawImage(axeImg, -sz / 2, -sz / 2, sz, sz);
    } else {
      spriteCtx.fillStyle = '#92400e';
      spriteCtx.fillRect(-3, -st.r * 0.8, 6, st.r * 1.6);
      spriteCtx.fillStyle = '#e2e8f0';
      spriteCtx.beginPath();
      spriteCtx.moveTo(0, -st.r * 0.65);
      spriteCtx.lineTo(st.r * 0.72, -st.r * 0.25);
      spriteCtx.lineTo(st.r * 0.55, st.r * 0.25);
      spriteCtx.lineTo(0, 0);
      spriteCtx.closePath();
      spriteCtx.fill();
    }
    spriteCtx.restore();
  }

  const beamDraw = aim.beamActive
    ? {
        x1: screenToWorld(ctx.lastMuzzle.x, ctx.lastMuzzle.y, vp, cam).x,
        y1: screenToWorld(ctx.lastMuzzle.x, ctx.lastMuzzle.y, vp, cam).y,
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

  let nextMuzzle = ctx.lastMuzzle;
  const inScope = w.optic === 'scope' && aim.adsProgress > 0.58;
  const handsImg = spriteBank.handsImage;
  const specQuad = SPECTRUM_HAND_QUAD[w.id];
  const specSheetImg = specQuad
    ? specQuad.sheet === 'arcane'
      ? spriteBank.handsArcaneImage
      : spriteBank.handsScifiImage
    : null;
  const impact = ctx.impact;
  const reaction = impact ? Math.sin(Math.PI*impact.timer/.32) : 0;
  const push = impact?.kind === 'hurt' ? 46 : impact?.kind === 'block' ? 22 : impact?.kind === 'parry' ? -25 : 0;
  const dx = reaction * push * (impact?.side === 'left' ? 1 : impact?.side === 'right' ? -1 : 0);
  const dy = (engine.tactical?.crouchProgress ?? 0)*height*.035 + reaction*push;
  if (engine.tactical) {
    spriteCtx.save();
    spriteCtx.translate(dx, dy);
  }
  if (inScope) {
    nextMuzzle = { x: width * 0.55, y: height * 0.8 };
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
    nextMuzzle = { x: m.muzzleX, y: m.muzzleY };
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
      engine.guardRemainingMs > 0,
      ctx.knifeThrustProgress ?? 0,
    );
    nextMuzzle = { x: m.muzzleX, y: m.muzzleY };
  } else {
    drawSpectrumViewmodel(spriteCtx, w, aim, screenAim, { width, height }, juice, now);
    nextMuzzle = { x: width * 0.62, y: height * 0.72 };
  }
  if (engine.tactical) {
    spriteCtx.restore();
    nextMuzzle = { x: nextMuzzle.x + dx, y: nextMuzzle.y + dy };
    if (spriteCtx !== overlayCtx && ctx.worldSpriteCanvas) {
      overlayCtx.save();
      overlayCtx.imageSmoothingEnabled = renderStyle !== 'ps1_retro';
      overlayCtx.drawImage(ctx.worldSpriteCanvas, 0, 0, width, height);
      overlayCtx.restore();
    }
  }

  if (engine.tactical) {
    // Keep the lower corridor clean (no debug position bar in RE4R immersion mode).
    // Draw RE4R kick sweep & quick-knife slash arc right over the foreground.
    const slashT = ctx.knifeSlashTimer ?? 0;
    if (slashT > 0) {
      const p = 1 - slashT / 0.22;
      overlayCtx.save();
      overlayCtx.globalAlpha = Math.max(0, 1 - p * 1.15);
      overlayCtx.strokeStyle = '#e2e8f0';
      overlayCtx.shadowColor = '#7dd3fc';
      overlayCtx.shadowBlur = 14;
      overlayCtx.lineWidth = Math.max(2, 11 * (1 - p));
      overlayCtx.beginPath();
      overlayCtx.moveTo(width * (0.2 + p * 0.14), height * (0.72 - p * 0.1));
      overlayCtx.quadraticCurveTo(width * 0.52, height * 0.42, width * (0.86 - p * 0.06), height * (0.26 + p * 0.12));
      overlayCtx.stroke();
      overlayCtx.restore();
    }
    const kickT = ctx.kickTimer ?? 0;
    if (kickT > 0) {
      const p = 1 - kickT / 0.28;
      overlayCtx.save();
      overlayCtx.globalAlpha = Math.max(0, 0.9 * (1 - p));
      const g = overlayCtx.createRadialGradient(width * 0.5, height * 0.52, 18, width * 0.5, height * 0.52, width * 0.52);
      g.addColorStop(0, 'rgba(250, 204, 21, 0.28)');
      g.addColorStop(0.5, 'rgba(251, 146, 60, 0.16)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      overlayCtx.fillStyle = g;
      overlayCtx.fillRect(0, 0, width, height);
      overlayCtx.strokeStyle = '#fef08a';
      overlayCtx.lineWidth = Math.max(2, 14 * (1 - p));
      overlayCtx.beginPath();
      overlayCtx.arc(width * 0.5, height * 0.56, width * (0.14 + p * 0.26), Math.PI * 0.15, Math.PI * 0.85);
      overlayCtx.stroke();
      overlayCtx.restore();
    }
  }

  // ============== PASS B: CRISP TACTICAL HUD OVERLAY ==============
  overlayCtx.save();
  overlayCtx.translate(width / 2 + cam.shakeX, height / 2 + cam.shakeY);
  overlayCtx.scale(scale, scale);
  overlayCtx.translate(-cam.camX, -cam.camY);

  for (const pl of props) {
    const isHover = hoverCheck.prop?.prop.id === pl.prop.id;
    if (engine.tactical && !isHover) continue;
    overlayCtx.save();
    if (isHover) {
      overlayCtx.strokeStyle = pl.prop.kind === 'barrel' ? '#fb923c' : '#38bdf8';
      overlayCtx.lineWidth = 2;
      overlayCtx.strokeRect(pl.x - pl.size * 0.44, pl.y - pl.size, pl.size * 0.88, pl.size);
    }
    if (!engine.tactical) {
      overlayCtx.font = 'bold 9.5px "JetBrains Mono", Consolas, monospace';
      overlayCtx.textAlign = 'center';
      overlayCtx.fillStyle = pl.prop.kind === 'barrel' ? '#fdba74' : '#7dd3fc';
      overlayCtx.fillText(pl.prop.kind === 'barrel' ? '爆燃油桶' : '高压电箱', pl.x, pl.y - pl.size - 6);
    }
    overlayCtx.restore();
  }

  for (const l of layouts) {
    const e = l.enemy;
    if (engine.tactical) {
      const yellow = engine.isEnemyInYellowWindow(e);
      if (e.chargeMs > 0 && !e.spec.ranged) {
        const effWindup = Math.max(1, e.spec.windupMs * (e.enraged ? 0.72 : 1));
        const prog = Math.min(1, e.chargeMs / effWindup);
        const starX = Math.max(60, Math.min(worldW - 60, l.x - l.width * 0.28));
        const starY = Math.max(88, Math.min(worldH - 160, l.y - l.height * 0.68));
        const r = yellow ? 26 + Math.sin(now * 0.04) * 5 : 8 + prog * 10;
        overlayCtx.save();
        overlayCtx.translate(starX, starY);
        if (yellow) {
          // RE4R platinum cross-star parry glint
          const g = overlayCtx.createRadialGradient(0, 0, 1, 0, 0, r * 1.45);
          g.addColorStop(0, '#ffffff');
          g.addColorStop(0.35, 'rgba(254, 240, 138, 0.88)');
          g.addColorStop(1, 'rgba(254, 240, 138, 0)');
          overlayCtx.fillStyle = g;
          overlayCtx.beginPath();
          overlayCtx.arc(0, 0, r * 1.45, 0, Math.PI * 2);
          overlayCtx.fill();
          overlayCtx.strokeStyle = '#ffffff';
          overlayCtx.lineWidth = 2.6;
          overlayCtx.beginPath();
          overlayCtx.moveTo(-r * 1.2, 0);
          overlayCtx.lineTo(r * 1.2, 0);
          overlayCtx.moveTo(0, -r * 1.2);
          overlayCtx.lineTo(0, r * 1.2);
          overlayCtx.stroke();
        } else {
          overlayCtx.fillStyle = e.tacticalAttack?.isGrab
            ? `rgba(249, 115, 22, ${(0.3 + 0.45 * prog).toFixed(2)})`
            : `rgba(253, 224, 71, ${(0.2 + 0.45 * prog).toFixed(2)})`;
          overlayCtx.beginPath();
          overlayCtx.arc(0, 0, r, 0, Math.PI * 2);
          overlayCtx.fill();
        }
        overlayCtx.restore();

        if (yellow || e.tacticalAttack?.isGrab) {
          const prompt = yellow ? '[SPACE] 弹反' : '[E] 蹲伏';
          overlayCtx.save();
          overlayCtx.font = 'bold 13px "JetBrains Mono", Consolas, monospace';
          const tw = overlayCtx.measureText(prompt).width + 20;
          const px = worldW * 0.5 - tw / 2;
          const py = worldH - 138;
          overlayCtx.fillStyle = 'rgba(4, 7, 12, 0.86)';
          overlayCtx.strokeStyle = yellow ? '#fef08a' : '#fb923c';
          overlayCtx.lineWidth = 1.8;
          overlayCtx.beginPath();
          overlayCtx.roundRect(px, py, tw, 26, 6);
          overlayCtx.fill();
          overlayCtx.stroke();
          overlayCtx.fillStyle = yellow ? '#fef08a' : '#fdba74';
          overlayCtx.textAlign = 'center';
          overlayCtx.fillText(prompt, worldW * 0.5, py + 17.5);
          overlayCtx.restore();
        }
      }

      if (l.hud.executable) {
        // RE4R iconic chest-mounted melee kick badge with countdown bar
        const bx = Math.max(80, Math.min(worldW - 80, l.x));
        const by = Math.max(120, Math.min(worldH - 140, l.y - l.height * 0.54));
        const rem = Math.max(0, Math.min(1, e.downMs / 2800));
        overlayCtx.save();
        overlayCtx.font = 'bold 13px "JetBrains Mono", Consolas, monospace';
        const label = '[F] 踹飞';
        const tw = overlayCtx.measureText(label).width + 24;
        overlayCtx.fillStyle = 'rgba(10, 12, 18, 0.88)';
        overlayCtx.strokeStyle = '#facc15';
        overlayCtx.lineWidth = 2;
        overlayCtx.beginPath();
        overlayCtx.roundRect(bx - tw / 2, by - 14, tw, 28, 7);
        overlayCtx.fill();
        overlayCtx.stroke();
        overlayCtx.fillStyle = '#fde047';
        overlayCtx.textAlign = 'center';
        overlayCtx.fillText(label, bx, by + 4.5);
        overlayCtx.fillStyle = '#facc15';
        overlayCtx.fillRect(bx - tw / 2 + 4, by + 10, (tw - 8) * rem, 2.5);
        overlayCtx.restore();
      } else if (engine.getProneFinishTarget()?.uid === e.uid) {
        // Grounded prone enemy knife-stab finisher prompt (-18 durability)
        const bx = Math.max(88, Math.min(worldW - 88, l.x));
        const by = Math.max(180, Math.min(worldH - 120, l.y - l.height * 0.24));
        const rem = Math.max(0, Math.min(1, (e.proneMs ?? 0) / 3200));
        overlayCtx.save();
        overlayCtx.font = 'bold 12px "JetBrains Mono", Consolas, monospace';
        const label = '[F] 刀刺处决';
        const tw = overlayCtx.measureText(label).width + 24;
        overlayCtx.fillStyle = 'rgba(18, 8, 8, 0.9)';
        overlayCtx.strokeStyle = engine.knife >= 18 ? '#fb923c' : '#64748b';
        overlayCtx.lineWidth = 2;
        overlayCtx.beginPath();
        overlayCtx.roundRect(bx - tw / 2, by - 13, tw, 26, 6);
        overlayCtx.fill();
        overlayCtx.stroke();
        overlayCtx.fillStyle = engine.knife >= 18 ? '#fdba74' : '#94a3b8';
        overlayCtx.textAlign = 'center';
        overlayCtx.fillText(label, bx, by + 4);
        overlayCtx.fillStyle = '#fb923c';
        overlayCtx.fillRect(bx - tw / 2 + 4, by + 9.5, (tw - 8) * rem, 2.5);
        overlayCtx.restore();
      }
      continue;
    }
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
      inYellow: engine.isEnemyInYellowWindow(e),
      downMs: e.downMs,
      frozen: e.frozenTimer > 0,
      burning: e.burnTimer > 0,
      enraged: e.enraged,
      stunned: e.stunMs > 0,
      counterWindow: false,
      executable: l.hud.executable,
    });
  }

  for (const axe of engine.incomingAxes) {
    const st = getAxeWorldState(engine, axe, noSway, worldW, worldH);
    const inYellow = engine.isAxeInYellowWindow(axe);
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
    overlayCtx.fillText(inYellow ? '[SPACE] 弹斧!' : axe.tacticalAttack ? tacticalAttackLabel(axe.tacticalAttack) + ' / 截击' : '射击拦截', st.x, st.y + st.r + 15);
    overlayCtx.restore();
  }

  vfx.drawTexts(overlayCtx);
  overlayCtx.restore();

  if (impact && impact.timer > 0) {
    overlayCtx.save();
    const t = 1-impact.timer/.32;
    const side = impact.side === 'left' ? -1 : impact.side === 'right' ? 1 : 0;
    const hurt = impact.kind === 'hurt';
    const evade = impact.kind === 'dodge' || impact.kind === 'crouch_evade' || impact.kind === 'safe';
    const color = hurt ? '#ff4239' : evade ? '#b5e7eb' : impact.kind === 'parry' ? '#77eaff' : '#ffc572';
    const x = width * (.5 + side * (evade ? .39 : .32));
    const y = height * (impact.height === 'high' ? .16 : impact.height === 'low' ? .78 : .52);
    overlayCtx.globalAlpha = (1-t)**2;
    const g = overlayCtx.createRadialGradient(x,y,0,x,y,width*.47);
    g.addColorStop(0,color+(hurt?'62':'36'));g.addColorStop(1,color+'00');
    overlayCtx.fillStyle=g;overlayCtx.fillRect(0,0,width,height);
    overlayCtx.translate(x,y);
    overlayCtx.rotate(impact.height==='mid' ? (side||1)*.85 : 0);

    overlayCtx.shadowColor=color;overlayCtx.shadowBlur=12;
    const trail = overlayCtx.createLinearGradient(-width*.32,0,width*.32,0);
    trail.addColorStop(0, color+'00');
    trail.addColorStop(.5, color);
    trail.addColorStop(1, color+'00');
    overlayCtx.strokeStyle=trail;
    overlayCtx.lineWidth=1+5*(1-t);
    overlayCtx.beginPath();
    overlayCtx.moveTo(-width*.32,-32+t*95);
    overlayCtx.quadraticCurveTo(0,55+t*95,width*.32,-32+t*95);
    overlayCtx.stroke();overlayCtx.restore();
  }
  if (ctx.damageArc && ctx.damageArc.timer > 0) {
    drawDamageEdgeArc(overlayCtx, { width, height }, ctx.damageArc.side, ctx.damageArc.timer * 1.8);
  }
  if (inScope) {
    drawSniperScopeOverlay(overlayCtx, aim, screenAim, { width, height }, now);
  }
  const drawLaser = !inScope && w.hasLaser && engine.guardRemainingMs <= 0 && (!engine.tactical || aim.adsProgress > 0.2);
  if (drawLaser) {
    drawLaserSightBeam(
      overlayCtx,
      nextMuzzle,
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
  if (ctx.lockedEnemyUids.length > 0) {
    const pts = ctx.lockedEnemyUids
      .map((id) => getWorldEnemyCenter(engine, id, noSway, worldW, worldH))
      .filter((p): p is { x: number; y: number } => !!p)
      .map((wp) => worldToScreen(wp.x, wp.y, vp, cam));
    drawLockOnReticles(overlayCtx, pts);
  }

  let hoverLabel = '';
  let isOutOfRange = false;
  if (hoverCheck.axe) {
    hoverLabel = engine.tactical ? '' : '飞斧 · 射击击落!';
  } else if (hoverCheck.prop) {
    hoverLabel = engine.tactical
      ? ''
      : hoverCheck.prop.prop.kind === 'barrel'
        ? '油桶 · 射击引爆挂火'
        : '电箱 · 射击麻痹过载';
  } else if (hoveredHit) {
    const foe = hoveredHit.layout.enemy;
    isOutOfRange = foe.distance > w.range;
    hoverLabel = engine.tactical
      ? ''
      : `${foe.uid} ${labels[hoveredHit.part]} · ${foe.distance.toFixed(1)}m${isOutOfRange ? ' 超距' : ''}`;
  }

  if (engine.tactical && engine.grabbedByUid) {
    overlayCtx.save();
    const gr = overlayCtx.createRadialGradient(width / 2, height / 2, height * 0.2, width / 2, height / 2, width * 0.6);
    gr.addColorStop(0, 'rgba(127, 29, 29, 0)');
    gr.addColorStop(1, 'rgba(220, 38, 38, 0.52)');
    overlayCtx.fillStyle = gr;
    overlayCtx.fillRect(0, 0, width, height);
    const prompt = '[SPACE / V] 拔刀挣脱';
    overlayCtx.font = 'bold 16px "JetBrains Mono", Consolas, monospace';
    const tw = overlayCtx.measureText(prompt).width + 30;
    overlayCtx.fillStyle = 'rgba(15, 6, 6, 0.92)';
    overlayCtx.strokeStyle = '#ef4444';
    overlayCtx.lineWidth = 2.4;
    overlayCtx.beginPath();
    overlayCtx.roundRect(width / 2 - tw / 2, height * 0.68 - 18, tw, 36, 8);
    overlayCtx.fill();
    overlayCtx.stroke();
    overlayCtx.fillStyle = '#fef08a';
    overlayCtx.textAlign = 'center';
    overlayCtx.fillText(prompt, width / 2, height * 0.68 + 6);
    overlayCtx.restore();
  }

  const anyParryPrompt =
    Boolean(engine.tactical) &&
    (engine.livingEnemies.some((e) => engine.isEnemyInYellowWindow(e)) ||
      engine.incomingAxes.some((axe) => engine.isAxeInYellowWindow(axe)));
  const pool = engine.activeAmmo;
  drawDynamicReticle(overlayCtx, w, aim, screenAim, juice, {
    inScope,
    re4Style: true,
    hideLaser: true,
    muzzleOrigin: nextMuzzle,
    isEmpty: w.resType === 'ammo' && !!pool && pool.mag <= 0,
    isOutOfRange,
    hoverLabel,
    knifeRatio: engine.maxKnife > 0 ? engine.knife / engine.maxKnife : 0,
    showKnifeArc: Boolean(
      engine.tactical && (engine.guardRemainingMs > 0 || (ctx.knifeThrustProgress ?? 0) > 0 || engine.grabbedByUid),
    ),
    parryPrompt: anyParryPrompt,
  });

  return nextMuzzle;
}
