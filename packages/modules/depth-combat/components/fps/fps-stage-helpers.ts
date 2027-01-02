import { PURSUIT_MS } from '../../../../combat-core/corridor-rooms';
import { legY } from '../hud/fps-sprite-collider';
import type { FirearmMotion } from '../../engine/firearm-motion';
import type { MeleeAim } from '../../engine/melee';
import { drawTrainingTarget, drawWoodBarrel } from './yard-art';
import { barrelSurface, type BarrelLab } from './barrel-lab';
import { drawFixedBarrel, type BarrelView } from './barrel-art';
import { drawLabForeground } from './barrel-weapon';
import type { Foreground } from './contact-view';
import type { DuelFrame } from './duel-impact';
import { drawDuelContact, drawDuelForeground } from './duel-ink';
import {
  drawMeleeGrip,
  drawMeleeTool,
  drawFists,
  drawLeftSupportHand,
  drawInteraction,
  drawStrike,
} from './close-combat';
import type { MeleeFeedback } from './melee-feedback';
import { contactStroke, drawContactInk, drawStrikeMark } from './contact-ink';
import { drawArcheryViewmodel } from './archery-view';
import {
  drawVisorInteractionVfx,
  drawVisorMeleeVfx,
  drawVisorMovementSignifiers,
  drawVisorWeaponDischarge,
} from './slash-finisher-vfx';
import {
  drawTacticalVisorHud,
  type VisorHoveredTarget,
  type VisorHudRenderer,
  type VisorHudRenderInput,
  type VisorSwitchNotice,
} from './visor-combat-hud';
import { axePoint } from '../../engine/drill-corridor';
import {
  drawLeftWristHealth,
  drawRightWristStamina,
  drawMeleeSight,
  drawResource,
  drawCondition,
} from './combat-instruments';
import { drawFirearm } from '../hud/firearm-view';
import { CUT_HANDOFF_MS, enemyMotion, FALL_SECONDS, liftedWeaponPoint } from './enemy-motion';
import { CEL, encounterMotion, pairedMotion } from './encounter-motion';
import { drawBladeTrail, drawFlyingEdge } from './encounter-ink';
import { bracerPoint, partPosition, spritePoint, sweepPoint, visibleContact } from './contact-points';
import { rotateAnchor, sceneFor, type DrillView } from './drill-view';
import type { ArenaEnemy, ArenaEnvProp, ArenaEvent, ArenaIncomingAxe, FpsArenaEngine } from '../../engine/fps-arena-engine';
import { attackWindupMs } from '../../engine/fps-arena-engine';
import { EXECUTION_CONTACT_MS } from '../../engine/melee';
import {
  computeEffectiveSpread,
  screenToWorld,
  worldToScreen,
  type FpsAimState,
  type FpsCamera,
  type FpsViewport,
} from '../../engine/fps-ballistics';
import type { FpsJuiceConfig, FpsWeaponSpec } from '../../engine/fps-weapons';
import { labels, type Part } from '../../engine/track';
import { CORRIDOR_CAMERA_SPEC, TACTICAL_LANE_WIDTH, projectTacticalEnemy, projectTacticalGround } from '../../../../combat-space/tactical-projection';
import { drawTacticalCorridor, tacticalAttackLabel, type TacticalCorridorTextures } from '../../../../combat-view/tactical-corridor';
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
  swayAngle: number;
  stride?: number;
  crouchDrop?: number;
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
  bay?: number;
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

/** A practice foreground consumes the actual action frame. It never owns timing or hit tests. */
export type HandFrame = Pick<FpsRenderCanvasContext,
  'engine' | 'aim' | 'screenAim' | 'width' | 'height' | 'now' | 'impact' | 'kickTimer' |
  'meleePose' | 'fists' | 'reducedMotion' | 'visorHud'
>;

export interface VisorHands {
  readonly pose: string;
  draw(c: CanvasRenderingContext2D, frame: HandFrame, contact?: { x: number; y: number },
    blade?: VisorHudRenderInput['melee']): { x: number; y: number } | undefined;
}

/** A practice scene supplies surfaces and precise picks, never damage or reach. */
export interface DuelScene {
  draw(c: CanvasRenderingContext2D, frame: FpsRenderCanvasContext, impact?: { x: number; y: number }): VisorHoveredTarget | undefined;
  pick(engine: FpsArenaEngine, viewport?: FpsViewport, camera?: FpsCamera): MeleeAim;
  /** Optional single-frame surface query in the same coordinates as collectHitscan. */
  sight?(engine: FpsArenaEngine, viewport: FpsViewport, camera: FpsCamera): {
    trace(wx: number, wy: number, pierce: boolean): import('./ranged-hits').ShotTrace;
    visible(uid: string, part: Part): { x: number; y: number; eye?: import('../../engine/enemy-revival.ts').EyeSide } | undefined;
  };
  muzzle?(): { x: number; y: number };
  partAt(x: number, y: number): Part | null;
  partPoint(part: Part): { x: number; y: number };
  contact(engine: FpsArenaEngine, event: ArenaEvent): import('./duel-impact').ImpactPoint;
  snapshot(): unknown;
  dispose(): void;
}

export interface FpsRenderCanvasContext {
  duelScene?: DuelScene;
  visorHud?: VisorHudRenderer;
  worldImpact?: { yaw: number; pitch: number; roll: number };
  visorHands?: VisorHands;
  focusTarget?: VisorHudRenderInput['focusTarget'];
  defenseResult?: string;
  worldHeight?: number;
  restX?: number;
  paperFog?: string;
  drillView?: DrillView;
  barrelLab?: BarrelLab;
  duelImpact?: { frame?: DuelFrame };
  fieldHud?: VisorHudRenderer;
  fieldImpacts?: DuelFrame[];
  reducedMotion?: boolean;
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
  showReticle?: boolean;
  resource?: {main:string;sub:string;empty:boolean};
  worldAim: { x: number; y: number };
  lastMuzzle: { x: number; y: number };
  lockedEnemyUids: readonly string[];
  impact?: { source?: string; kind: string; side: string; timer: number; height: string };
  fallAge?: ReadonlyMap<string, number>;
  damageArc?: { side: 'left' | 'center' | 'right'; timer: number };
  kickTimer?: number;
  knifeSlashTimer?: number;
  reactions?: MeleeFeedback['reactions'];
  wounds?: MeleeFeedback['wounds'];
  fragments?: MeleeFeedback['fragments'];
  meleePose?: {
    remaining: number;
    fatigue?: number;
    heavy: boolean;
    charging: boolean;
    contact: 'miss' | 'enemy' | 'solid';
    actionPhase?: 'idle' | 'lower' | 'raise' | 'windup' | 'strike' | 'recovery_locked' | 'recovery_open';
    phaseProgress?: number;
  };
  fists?: { hand: -1 | 1; missed: boolean };
  firearm?: FirearmMotion;
  knifeThrustProgress?: number;
  viewmodelMode?: 'visor' | 'legacy_hands';
  weaponIcon?: HTMLImageElement | null;
  resolveItemIcon?: (itemId: string, name: string) => HTMLImageElement | null;
  switchNotice?: VisorSwitchNotice;
  worldW?: number;
  worldH?: number;
}

/** A short directional edge cue leaves the target and reticle clear. */
function drawContactCue(
  c: CanvasRenderingContext2D, width: number, height: number,
  impact: NonNullable<FpsRenderCanvasContext['impact']>,
) {
  const life = Math.min(1, impact.timer / .32);
  const parry = impact.kind === 'parry';
  const blocked = impact.kind === 'block';
  const hurt = impact.kind === 'hurt';
  const color = hurt ? '#ff5644' : parry ? '#7af6ff' : blocked ? '#ffca64' : '#c1e1e3';
  const side = impact.side === 'left' ? -1 : impact.side === 'right' ? 1 : 0;
  c.save();
  c.translate(width * (.5 + side * .37), height * (impact.height === 'high' ? .17 : .35));
  c.rotate(.94 * side);
  c.globalAlpha = Math.sqrt(life);
  c.strokeStyle = color;
  c.shadowColor = color;
  c.shadowBlur = parry ? 14 : 7;
  c.lineCap = 'round';
  const r = Math.min(width, height) * (.24 + (1-life) * .05);
  c.lineWidth = hurt ? 5 : blocked ? 4 : 2;
  if (!hurt && !blocked && !parry) c.setLineDash([r * .12, r * .06]);
  for (let i=0; i<(parry ? 2 : 1); i++) {
    c.beginPath();
    c.arc(0, r, r + i*7, -Math.PI*.66, -Math.PI*.34);
    c.stroke();
  }
  c.restore();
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
    perfectMs: engine.enemyPerfectWindowMs(e),
    yellow: engine.isEnemyInYellowWindow(e),
    windup: attackWindupMs(e),
    executable: engine.getExecutionTarget()?.uid === e.uid,
    parts: parts.map((part) => ({ part, x: 0.5, y: 0.45 })),
  };
}

function tacticalLayout(
  e: ArenaEnemy, engine: FpsArenaEngine, worldW: number, worldH: number, age?: number,
): WorldEnemyLayout {
  const player = engine.tactical!;
  const hud = enemyToHudShape(e, engine);
  const { sheet } = resolveEnemyVisual(hud, false);
  const motion = engine.paired ? pairedMotion(e, engine.elapsedMs, age)
    : engine.realtime ? encounterMotion(e, engine.elapsedMs, age, engine.meleeDuel) : enemyMotion(e, age, !!engine.corridor);
  if (motion.actionPose !== undefined) motion.pose = motion.actionPose;
  const p = projectTacticalEnemy(
    (e.lanePosition ?? 0) - player.position, e.visualDistance, worldW, worldH, player.crouchProgress, engine.corridor ? .85 : 1.2,
  );
  if (e.training) {
    p.width *= e.training.size;
    p.height *= e.training.size;
  }
  let crouchDrop = 0;
  if (engine.corridor) {
    // Project both ends of the upright sprite with the same camera as the crate faces.
    const foot = rotateAnchor(engine.corridor, p.x, p.y);
    const top = rotateAnchor(engine.corridor, p.x, p.y - p.height);
    const middle = rotateAnchor(engine.corridor, p.x, p.y - p.height / 2);
    p.x = middle.x;
    p.y = foot.y;
    p.height = Math.max(0, foot.y - top.y);
    p.width *= middle.scale;
    const box = engine.corridor.boxes.find(b => b.bay === e.coverBay);
    if (box && motion.pose !== 4) {
      const standing = CORRIDOR_CAMERA_SPEC.humanH;
      crouchDrop = (e.duck ?? 0) * Math.min(.5, Math.max(0, 1 - (box.height - .16) / standing));
    }
    const a = engine.interaction;
    if (age === undefined && e.stunMs > 0 && !e.downMs && !e.proneMs && !e.getupMs) {
      motion.pose = 2;
      motion.swayAngle += .45 * Math.sin(e.stunMs * .008);
    }
    // Only a confirmed grapple pulls the face up to the lens. Release along the same path.
    if (a?.foe === e && (a.kind === 'grab' || a.kind === 'escape')) {
      const t = Math.min(1, a.ms / a.duration);
      const smooth = t * t * (3 - 2 * t);
      const pull = a.kind === 'grab' ? smooth : 1 - smooth;
      const closeH = worldH * 3.15;
      p.x += (worldW * .5 - closeH * .055 - p.x) * pull;
      p.y += (worldH * .36 + closeH * .735 - p.y) * pull;
      p.height += (closeH - p.height) * pull;
      p.width += (closeH * 160 / 300 - p.width) * pull;
      motion.swayAngle *= 1 - pull;
    }
    if (a?.foe === e && a.kind === 'finish') motion.pose = 4;
    if (a?.foe === e && a.kind === 'kick' && a.ms >= EXECUTION_CONTACT_MS.kick && a.ms < 365) {
      const after = a.ms - EXECUTION_CONTACT_MS.kick;
      if (engine.paired) {
        const airborne = Math.max(0, (after - 40) / 105);
        motion.pose = airborne > 0 ? CEL.hit : a.entryStagger === 'knee' ? CEL.knee : CEL.breath;
        motion.swayAngle = airborne * 4.6;
        motion.width = (360 / 450) / (160 / 300);
        motion.height = 520 / 450 * (.91 - .09 * airborne);
      } else {
        motion.pose = CEL.hit;
        motion.swayAngle = after / 30;
      }
    }
  }
  return {
    enemy: e, hud, sheet, pose: motion.pose, swayAngle: motion.swayAngle, stride: motion.stride,
    parts: e.revealed ? e.spec.parts : ['shell'],
    x: p.x + p.width * motion.drift,
    y: motion.pose === 4 ? Math.min(p.y, worldH * .95) : p.y,
    width: p.width * motion.width, height: p.height * motion.height, crouchDrop,
  };
}

export function computeWorldEnemies(
  engine: FpsArenaEngine,
  noSway = false,
  worldW = FPS_WORLD_W,
  worldH = FPS_WORLD_H,
): WorldEnemyLayout[] {
  const living = engine.livingEnemies.filter(e => !engine.corridor || e.distance > 0)
    .sort((a, b) => b.visualDistance - a.visualDistance);
  return living.map((e, idx) => {
    if (engine.tactical) return tacticalLayout(e, engine, worldW, worldH);
    const hud = enemyToHudShape(e, engine);
    const vis = resolveEnemyVisual(hud, e.recentHitMs > 0);
    const proj = projectEnemy(hud, idx, living.length, worldW / worldH, noSway);
    return {
      enemy: e,
      hud,
      sheet: vis.sheet,
      pose: vis.pose,
      swayAngle: e.swayAngle,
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
    .filter((p) => !p.triggered && (!engine.corridor || p.distance > 0))
    .map((p) => {
      if (engine.tactical) {
        const ground = projectTacticalGround(p.lane * TACTICAL_LANE_WIDTH - engine.tactical.position, p.distance, worldW, worldH, engine.tactical.crouchProgress);
        if (engine.corridor) {
          const anchor = rotateAnchor(engine.corridor, ground.x, ground.y);
          return { prop: p, x: anchor.x, y: anchor.y, size: ground.scale * .8 * anchor.scale };
        }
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
  if (engine.tactical && engine.corridor && axe.flight) {
    const p = engine.corridor;
    // Clip the whole flight segment at the near plane. Clamping depth alone
    // lets the lateral component slide back across the screen on the final frames.
    const flight = axe.flight;
    const nearT = Math.max(0, (flight.z - p.z - .58) / (flight.z - flight.tz));
    const point = axePoint(flight, Math.min(axe.progress, nearT));
    const depth = point.z-p.z;
    const ground = projectTacticalGround(point.x-p.x,depth,worldW,worldH,engine.tactical.crouchProgress,.58);
    const pos = rotateAnchor(p,ground.x,ground.y-point.y*ground.scale);
    const closing = Math.max(0, .58 - (axePoint(flight, axe.progress).z - p.z));
    return {x:pos.x,y:pos.y,r:Math.max(12,Math.min(84,ground.scale*.13)) * (1 + closing)};
  }
  if (engine.tactical && axe.tacticalAttack) {
    const from = projectTacticalGround((axe.sourceLane ?? 0) - engine.tactical.position, axe.startDist, worldW, worldH, engine.tactical.crouchProgress);
    const to = projectTacticalGround(axe.tacticalAttack.center - engine.tactical.position, 1.5, worldW, worldH, engine.tactical.crouchProgress);
    const t = Math.min(1, axe.progress);
    const x = from.x + (to.x - from.x) * t;
    const y = (from.y - from.scale * 1.4) * (1 - t) + (to.y - to.scale * 1.42) * t - Math.sin(t * Math.PI) * 70;
    const pt = engine.corridor ? rotateAnchor(engine.corridor,x,y) : {x,y};
    return { x:pt.x, y:pt.y, r: 14 + t * 28 };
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

type StabFrame = { layouts: readonly WorldEnemyLayout[]; reactions?: MeleeFeedback['reactions'] };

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
  stabbing?: StabFrame,
): WorldHitTestResult {
  // A thrust samples the visible sprite, never a flying projectile.
  if (!stabbing) for (const axe of engine.incomingAxes) {
    if (axe.flight && engine.corridor && sceneFor(engine.corridor)?.covers(wx,wy,axePoint(axe.flight,axe.progress).z-engine.corridor.z)) continue;
    const st = getAxeWorldState(engine, axe, noSway, worldW, worldH);
    if (Math.hypot(wx - st.x, wy - st.y) <= st.r + 8) {
      return { axe, hits: [] };
    }
  }
  let propHit: WorldPropLayout | undefined;
  const scene = sceneFor(engine.corridor);
  if (includeProps && engine.props.length > 0) {
    for (const pl of computeWorldProps(engine, worldW, worldH)) {
      if (scene?.covers(wx, wy, pl.prop.distance)) continue;
      if (Math.abs(wx - pl.x) <= pl.size * 0.44 && wy >= pl.y - pl.size && wy <= pl.y + 6) {
        if (!engine.tactical) return { prop: pl, hits: [] };
        if (!propHit || pl.prop.distance < propHit.prop.distance) propHit = pl;
      }
    }
  }
  const layouts = [...(stabbing?.layouts ?? computeWorldEnemies(engine, noSway, worldW, worldH))].sort(
    (a, b) => a.enemy.visualDistance - b.enemy.visualDistance,
  );
  const hits: WorldHitEntry[] = [];
  for (const l of layouts) {
    if (scene?.covers(wx, wy, l.enemy.visualDistance)) continue;
    if (propHit && propHit.prop.distance < l.enemy.visualDistance) break;
    const held = stabbing?.reactions?.get(l.enemy.uid);
    const frame = held?.frame ?? l;
    const pose = held?.pose ?? frame;
    const res = spriteBank.forEnemy(l.enemy.spec.id).hitTestSprite(wx, wy, l.sheet, pose.pose, l.parts, {
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: frame.height,
      swayAngle: pose.swayAngle, stride: pose.stride, crouchDrop: frame.crouchDrop,
    });
    if (res) {
      hits.push({ layout: l, part: res.part, lx: res.lx, ly: res.ly });
      if (!penetrate) break;
    }
  }
  if (hits.length === 0 && propHit) return { prop: propHit, hits: [] };
  if (!hits.length && scene) return { bay:scene.boxAt(wx,wy), hits };
  return { hits };
}

export function sampleStab(
  engine: FpsArenaEngine, bank: SpriteAssetBank, point: { x: number; y: number },
  frame: StabFrame,
): MeleeAim {
  const { x: wx, y: wy } = point;
  const { hits, bay } = hitTestWorldAll(engine, bank, wx, wy, false, false, false, FPS_WORLD_W, FPS_WORLD_H, frame);
  const first = hits[0];
  if (!first) return { bay };
  const { layout, part, lx, ly } = first;
  return { hit: { enemyUid: layout.enemy.uid, part, lx, ly, wx, wy } };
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
    if (engine.meleeFeatures.directionalImpact && ev.dmg && ev.kind === 'parry') {
      opts.onDamageArc?.(ev.laneSide ?? 'center');
    } else if (ev.dmg && ev.kind !== 'hurt' && ev.kind !== 'block') {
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

    if (engine.tactical && (ev.kind === 'shield_absorb' || ev.kind === 'axe_intercept' || ev.kind === 'prop')) {
      aim.hitmarkerType = ev.kind === 'shield_absorb' ? 'armor' : 'hit';
      aim.hitmarkerTimer = .14;
    }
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
        // Keep the chest clear for the follow-up kick prompt.
        const parryY = engine.tactical && ev.kind === 'parry' ? worldH * 0.3 : wy - 20;
        vfx.spawnText(wx, parryY, ev.label, ev.color, true);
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
      if (!engine.tactical || (ev.kind !== 'burn' && ev.kind !== 'execute' && ev.kind !== 'aoe')) {
        aim.hitmarkerTimer = 0.16;
        aim.hitmarkerType = ev.isArmor ? 'armor' : ev.isCrit ? 'crit' : 'hit';
      }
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
          const material = ev.enemyUid && engine.enemies.find(e => e.uid === ev.enemyUid)?.spec.impactMaterial;
          if (!material) vfx.spawnBloodMist(wx, wy, true);
          // A ranged pellet already emitted its surface effect at the true hit.
          else if (ev.kind === 'execute' || ev.isQuickKnife) vfx.impact(wx, wy, material);
        } else {
          vfx.spawnSparks(wx, wy, ev.isCrit ? 12 : 6, ev.color, 'world');
        }
        const textX = ev.isQuickKnife
          ? wx + (wx > worldW / 2 ? -1 : 1) * worldW * 0.11
          : wx + (Math.random() - 0.5) * 14;
        vfx.spawnText(textX, wy - 16, ev.label, ev.color, !!ev.big);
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
function drawSpectrumReticle(
  ctx: CanvasRenderingContext2D,
  center: { x: number; y: number },
  weapon: FpsWeaponSpec,
  aim: FpsAimState,
  juice: FpsJuiceConfig,
): void {
  const spread = computeEffectiveSpread(weapon, aim, juice);
  const settling = Math.max(0, 1 - aim.focusProgress / 0.85);
  const gap = weapon.pellets > 1 ? spread : 4 + settling * 10 + Math.min(6, aim.bloom * 0.25);
  ctx.save();
  ctx.translate(center.x, center.y);
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    ctx.moveTo(gap, 0);
    ctx.lineTo(gap + 7, 0);
    ctx.rotate(Math.PI / 2);
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.8)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 2, 0, Math.PI * 2);
  ctx.strokeStyle = '#111';
  ctx.stroke();
  ctx.fillStyle = weapon.hasLaser ? '#ff4545' : '#fff';
  ctx.fill();
  ctx.restore();
}

function drawKickPrompt(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#19160ff2';
  ctx.strokeStyle = '#ffda7a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-20, -20, 40, 40, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffda7a';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('F', 0, 9);
  ctx.beginPath();
  ctx.moveTo(-7, 25);
  ctx.lineTo(7, 25);
  ctx.lineTo(0, 33);
  ctx.fill();
  ctx.restore();
}

function drawAlert(ctx: CanvasRenderingContext2D, x: number, y: number, fraction: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  ctx.fillStyle = '#231309ef';
  ctx.beginPath();
  ctx.roundRect(-43, -19, 86, 38, 4);
  ctx.fill();
  ctx.fillStyle = '#ffcf7c';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('想逃？', 3, 4);
  ctx.fillStyle = '#704633';
  ctx.fillRect(-39, 10, 78, 5);
  ctx.fillStyle = fraction > .75 ? '#ff6041' : '#ffac42';
  ctx.fillRect(-39, 10, 78 * fraction, 5);
  ctx.beginPath();
  ctx.moveTo(-6, 20);
  ctx.lineTo(6, 20);
  ctx.lineTo(0, 26);
  ctx.fill();
  ctx.restore();
}

export function renderFpsCombatCanvas(ctx: Foreground): { x: number; y: number } {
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

  const industrial = !!ctx.drillView?.industrial && !!engine.corridor && !usePostFx;
  overlayCtx.clearRect(0, 0, width, height);

  let spriteCtx: CanvasRenderingContext2D = overlayCtx;
  if ((engine.tactical || usePostFx) && ctx.worldSpriteCanvas) {
    const worldHeight = ctx.worldHeight ?? 720;
    const target = engine.tactical ? { width: Math.round(worldHeight * 16 / 9), height: worldHeight } : { width: Math.max(160, Math.floor(width)), height: Math.max(120, Math.floor(height)) };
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
  const isVisor = ctx.viewmodelMode === 'visor';
  const barrel = ctx.barrelLab?.frame(engine, !!ctx.reducedMotion);
  const strike = isVisor ? ctx.duelImpact?.frame : undefined;
  const contact = strike && visibleContact(engine, strike.point, ctx.drillView);
  const at = contact ? worldToScreen(contact.x, contact.y, vp, cam) : undefined;
  const labPreview = ctx.barrelLab ? engine.meleePreview(undefined, true) : undefined;
  let barrelView: BarrelView | undefined;
  const hoverCheck: WorldHitTestResult =
    ctx.duelScene || (engine.tactical && !isVisor)
      ? { hits: [] }
      : hitTestWorldAll(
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
  // Preview the same visible pixel and radial reach that a short stab will
  // sample again at contact. Never store a predicted hit on the action.
  const blade = engine.paired && engine.preciseStab && !engine.parryCommitted &&
    (engine.playerAction.phase === 'windup' || (!ctx.showReticle && engine.playerAction.phase === 'idle'))
    ? engine.meleePreview(ctx.duelScene?.pick(engine, vp, cam) ??
      sampleStab(engine, spriteBank, worldAim, { layouts, reactions: ctx.reactions }), true)
    : undefined;
  // Share the sight preview for the last part of a painted pipe swing.
  // This only guides the foreground. No hit data is saved until settlement.
  const windup = isVisor && ctx.duelImpact && ctx.visorHands &&
    engine.playerAction.phase === 'windup' && engine.playerAction.active?.toolKind === 'pipe'
    ? engine.meleePreview(undefined, true) : undefined;
  const target = windup?.targets[0]?.foe;
  const approach = target && layouts.find(l => l.enemy === target);
  const guide = approach && (bracerPoint(approach, spriteBank) ?? sweepPoint(approach, spriteBank));
  const propImgs = spriteBank.propImages;
  const axeImg = propImgs.flyingAxe;

  // ============== PASS A: WORLD SPRITES + VIEWMODEL (enters Post-FX Shader) ==============
  const spatialTarget = ctx.duelScene?.draw(spriteCtx, ctx, at);
  spriteCtx.save();
  spriteCtx.translate(width / 2 + cam.shakeX, height / 2 + cam.shakeY);
  spriteCtx.scale(scale, scale);
  spriteCtx.translate(-cam.camX, -cam.camY);

  if (!ctx.duelScene && engine.corridor && ctx.drillView) {
    const crouch = engine.tactical?.crouchProgress ?? 0;
    ctx.drillView.draw(spriteCtx, engine.corridor, crouch, vp, cam);
    const front = engine.frontEnemy;
    if (engine.corridor.yard && !ctx.barrelLab) ctx.drillView.drawScale(spriteCtx,engine.corridor,crouch);
    else if (!engine.paired && front && front.distance > 0) ctx.drillView.drawFront(spriteCtx, engine.corridor, crouch, front.distance);
  } else if (!ctx.duelScene && engine.tactical) {
    drawTacticalCorridor(spriteCtx, worldW, worldH, engine.mutator?.atmosphere ?? 'standard', renderStyle, ctx.corridorTextures, engine.tactical, engine.room);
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
    const held = ctx.reactions?.get(e.uid);
    if (held?.frame) l = { ...l, ...held.frame };
    const struck = strike?.uid === e.uid ? strike : ctx.fieldImpacts?.find(hit => hit.uid === e.uid);
    const wound = !struck && ctx.wounds?.get(e.uid);
    const pose = held ? (held.pose ??= {pose:l.pose,swayAngle:l.swayAngle,stride:l.stride}) : l;
    if (e.training) return drawTrainingTarget(spriteCtx,{...l,swayAngle:pose.swayAngle});
    const action = engine.interaction;
    const stroke = (industrial || engine.realtime) && !wound && !struck && !ctx.reducedMotion && (!action || action.foe === e)
      ? contactStroke(held, action ?? undefined, e.hitFlash) : undefined;
    const enemyFog = ctx.paperFog
      ? computeSpriteFogFactor(e.visualDistance, atmSpec.baseFogDensity, .36)
      : computeSpriteFogFactor(e.visualDistance, atmSpec.fogDensity, fxCfg.spriteFogMax);
    spriteBank.forEnemy(e.spec.id).drawSpriteTarget(
      spriteCtx,
      l.sheet,
      pose.pose,
      {
        x: l.x,
        y: l.y,
        width: l.width,
        height: l.height,
        swayAngle: pose.swayAngle, stride: pose.stride, crouchDrop: l.crouchDrop,
        hitFlash: struck ? struck.flash : engine.tactical
          ? Math.min(e.hitFlash, Math.max(0, 1 - (ctx.fallAge?.get(e.uid) ?? 0) * 8))
          : e.hitFlash,
        chill: engine.tactical ? 0 : e.chill,
        frozen: !engine.tactical && e.frozenTimer > 0,
        burning: !engine.tactical && e.burnTimer > 0,
        down: !engine.tactical && e.downMs > 0,
        unknown: !e.revealed,
        legStagger: engine.tactical ? 0 : e.legStagger,
        fogAmount: ctx.visorHud?.integratedSight
          ? enemyFog * Math.min(1, Math.max(0, (e.visualDistance - 2.5) / 2)) : enemyFog,
        fogColor: ctx.paperFog ?? atmSpec.fogColorCss,
        shieldActive: !engine.tactical && e.shieldHp > 0 && engine.blindMs <= 0,
        regenerating:
          !engine.tactical && !!e.spec.regenPerSec &&
          e.burnTimer <= 0 &&
          e.frozenTimer <= 0 &&
          e.hp < e.spec.maxHp,
        enraged: !engine.tactical && e.enraged,
        stunned: !engine.tactical && e.stunMs > 0,
      },
      engine.tactical ? [] : e.decals,
      {
        footInset: engine.realtime ? 0 : ctx.paperFog ? 0.033 : undefined,
        industrial,
        // Keep tactical status feedback on the moving sprite, clear of the sight line.
        statusTint: !engine.corridor || e.hp <= 0 || engine.realtime ? undefined :
          engine.meleeFeatures.directionalImpact && e.chargeMs > 0 && e.smashBay === undefined ? '#ff8938' :
          engine.meleeFeatures.directionalImpact && (e.downMs || e.stunMs) ? '#75c4c2' :
          e.frozenTimer > 0 ? '#8fe8ff' :
          e.shieldHp > 0 && engine.blindMs <= 0 ? '#26afff' :
          e.burnTimer > 0 ? '#ff822e' :
          e.enraged ? '#ef3630' :
          e.spec.regenPerSec && e.hp < e.spec.maxHp ? '#57e3a3' :
          e.chill > 15 ? '#70cfff' :
          e.spec.ranged ? (e.chargeMs > 0 ? '#fde047' : '#f59e0b') : undefined,
        localFlash: Boolean(engine.tactical && !struck),
        flashPoint: engine.tactical && !stroke && !wound ? e.decals.at(-1) : undefined,
        nowMs: now,
        parts: l.parts,
        hoverPart: !engine.realtime && hoveredHit?.layout.enemy.uid === e.uid ? hoveredHit.part : null,
      },
    );
    if (wound) {
      const point = held?.frame && wound.origin ? wound.origin
        : partPosition({ ...l, ...pose }, spriteBank, e.recentHitPart ?? 'body');
      if (!ctx.drillView?.covers(point.x, point.y, e.visualDistance)) {
        const size = Math.min(1.35, l.height / 465);
        drawStrikeMark(spriteCtx, wound, point.x, point.y, size, !!ctx.reducedMotion);
        if (ctx.visorHud?.directionalImpact && !ctx.reducedMotion && wound.age < 45) {
          drawContactInk(spriteCtx, 'strike', 1 - wound.age / 45, point.x, point.y, (wound.heavy ? 90 : 57) * size);
        }
      }
    } else if (stroke) {
      const atHead = stroke.kind === 'finish' || (stroke.kind === 'strike' && held?.headStrike);
      const point = partPosition({ ...l, ...pose }, spriteBank, atHead ? 'head' : 'body');
      if (!ctx.drillView?.covers(point.x, point.y, e.visualDistance)) {
        const radius = Math.min(stroke.kind === 'strike' ? 115 : 180, l.height * .27);
        drawContactInk(spriteCtx, stroke.kind, stroke.life, point.x, point.y, radius);
      }
    }
    if (!engine.tactical || engine.interaction || e.hp <= 0) return;
    // Draw the cue with the attacker so nearer bodies and cover occlude both.
    const flash = engine.meleeGlint(e);
    const cel = spriteBank.forEnemy(e.spec.id).cels.get(pose.pose);
    const sweeping = cel && !ctx.reducedMotion && !e.spec.ranged && !held &&
      (pose.pose === CEL.swing || pose.pose === CEL.strike);
    const edge = (flash > 0 || sweeping) && (cel ? cel.edge : liftedWeaponPoint(l.sheet, pose.pose));
    if (edge) {
      const rise = l.height * (1 - legY(edge.lx / 160, edge.ly / 300, pose.stride, false, l.crouchDrop));
      const angle = pose.swayAngle * .08;
      const dx = (edge.lx / 160 - .5) * l.width;
      const x = l.x + dx * Math.cos(angle) + rise * Math.sin(angle);
      const y = l.y - rise * Math.cos(angle) + dx * Math.sin(angle);
      if (!ctx.drillView?.covers(x, y, e.visualDistance)) {
        spriteCtx.save();
        spriteCtx.translate(x, y);
        if (sweeping) drawBladeTrail(spriteCtx, e, l.height, pose.pose === CEL.strike);
        spriteCtx.globalAlpha = flash;
        spriteCtx.fillStyle = '#fffbe6';
        spriteCtx.shadowColor = '#ffcd59';
        spriteCtx.shadowBlur = 10;
        const r = Math.min(23, Math.max(9, l.height * .045)) * (.65 + .35 * flash);
        spriteCtx.beginPath();
        for (let i = 0; i < 8; i++) {
          const length = i % 2 ? r * .18 : r;
          spriteCtx.lineTo(Math.cos(i * Math.PI / 4) * length, Math.sin(i * Math.PI / 4) * length);
        }
        spriteCtx.fill();
        spriteCtx.restore();
      }
    }
    if (cel) return; // Authored contact cels still hold the weapon.
    const attack = e.chargeMs ? e.tacticalAttack : e.contactSwing;
    if (!engine.corridor || !axeImg || !attack || attack.isGrab || e.spec.ranged || e.smashBay !== undefined) return;
    // Hand off from the baked-in weapon to the moving one on the same frame.
    const elapsed = e.chargeMs ? e.chargeMs - (attack.windupMs ?? e.spec.windupMs)
      : 180 - (e.contactMs ?? 0);
    if (elapsed < -CUT_HANDOFF_MS || elapsed >= 110) return;
    const t = Math.min(1, 1 + elapsed / CUT_HANDOFF_MS);
    const k = t * (.5 + .5 * t);
    const follow = Math.max(0, elapsed / 110);
    const heavy = attack.windupKind === 'heavy';
    const target = projectTacticalGround(attack.center - engine.corridor.x, 1.2, worldW, worldH);
    const end = rotateAnchor(engine.corridor, target.x, worldH * .53);
    const span = Math.min(l.height, worldH * 1.3) * (.24 + .29 * k);
    spriteCtx.save();
    spriteCtx.translate(
      l.x + (end.x - l.x) * k + (heavy ? -.07 : -.24) * (1 - k) * l.height
        + follow * (e.parriedMs ? -.42 : heavy ? .1 : .35) * worldW,
      (l.y - l.height * (heavy ? .85 : .76)) * (1 - k) + end.y * k + follow * (e.parriedMs ? -.56 : .48) * worldH,
    );
    spriteCtx.rotate((heavy ? -.3 : -1.28) + k * 1.25 + follow * (e.parriedMs ? -2 : .9));
    spriteCtx.globalAlpha = Math.min(1, (1 - follow) * 1.65);
    const kind = engine.enemyMelee(e)?.kind ?? 'axe';
    if (kind === 'axe') spriteCtx.drawImage(axeImg,-span/2,-span/2,span,span);
    else {
      spriteCtx.scale(span/400,span/400);
      spriteCtx.translate(0,100);
      drawMeleeTool(spriteCtx,kind);
    }
    spriteCtx.restore();
  };

  if (engine.tactical && !ctx.duelScene) {
    // Corpses never enter computeWorldEnemies or obscure a live target.
    for (const e of engine.enemies) {
      const age = ctx.fallAge?.get(e.uid);
      if (engine.interaction?.foe === e || e.hp > 0 || age === undefined || age >= FALL_SECONDS) continue;
      spriteCtx.save();
      spriteCtx.globalAlpha = Math.min(1, (FALL_SECONDS - age) / .23);
      ctx.drillView?.clip(spriteCtx, e.visualDistance);
      drawEnemy(tacticalLayout(e, engine, worldW, worldH, age));
      spriteCtx.restore();
    }
    const actor = engine.interaction?.foe;
    if (actor && actor.hp <= 0) layouts.push(tacticalLayout(actor, engine, worldW, worldH));
    const layers = [
      ...props.map((p) => ({ depth: p.prop.distance, draw: () => drawProp(p) })),
      ...layouts.map((l) => ({ depth: l.enemy.visualDistance, draw: () => drawEnemy(l) })),
    ];
    const room = engine.corridor;
    if (room?.yard) for (const {box,lift,roll} of room.yard.barrels.values()) {
      // A fixed barrel can be approached from the side. Apply yaw before
      // rejecting objects behind the eye, including when world Z is equal.
      const yaw = ctx.barrelLab ? room.yaw * Math.PI / 180 : 0;
      const dx = box.x - room.x, dz = box.z - room.z;
      const depth = dz * Math.cos(yaw) + dx * Math.sin(yaw);
      if (depth <= 0) continue;
      const offset = dx * Math.cos(yaw) - dz * Math.sin(yaw);
      const ground = projectTacticalGround(offset, depth, worldW, worldH, engine.tactical.crouchProgress, .3);
      const camera = ctx.barrelLab ? { yaw: 0, pitch: room.pitch } : room;
      const foot = rotateAnchor(camera, ground.x, ground.y);
      const top = rotateAnchor(camera, ground.x, ground.y - ground.scale);
      if (ctx.barrelLab) {
        const base = { x: foot.x, y: foot.y, size: foot.y - top.y };
        barrelView = base;
        layers.push({ depth, draw: () => drawFixedBarrel(spriteCtx, base, barrel, ctx.reducedMotion) });
      } else layers.push({ depth, draw:()=>drawWoodBarrel(spriteCtx,foot.x,foot.y,foot.y-top.y,lift,roll) });
    }
    for (const layer of layers.sort((a, b) => b.depth - a.depth)) {
      spriteCtx.save();
      ctx.drillView?.clip(spriteCtx, layer.depth);
      layer.draw();
      spriteCtx.restore();
    }
  } else if (!ctx.duelScene) {
    props.forEach(drawProp);
    layouts.forEach(drawEnemy);
  }

  for (const axe of engine.incomingAxes) {
    const st = getAxeWorldState(engine, axe, noSway, worldW, worldH);
    spriteCtx.save();
    if (axe.flight && engine.corridor) ctx.drillView?.clip(spriteCtx,axePoint(axe.flight,axe.progress).z-engine.corridor.z);
    spriteCtx.translate(st.x, st.y);
    spriteCtx.rotate(axe.flight ? axe.progress*21 : now * 0.022);
    if (engine.realtime) {
      drawFlyingEdge(spriteCtx, st.r, engine.isAxeInYellowWindow(axe));
    } else if (axe.flight) {
      spriteCtx.lineWidth = Math.max(1,st.r*.085);
      spriteCtx.strokeStyle = '#f9c99d85';
      spriteCtx.beginPath();
      spriteCtx.arc(0,0,st.r*.88,-3.85,-1.66);
      spriteCtx.stroke();
    }
    if (axeImg) {
      const sz = st.r * 2.1 + (engine.realtime ? 10 : 0);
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

  if (!engine.tactical) vfx.drawShells(spriteCtx);
  vfx.drawParticles(spriteCtx, 'screen');
  if (ctx.fragments?.length) {
    for (const mark of ctx.fragments) {
      // The side of a sweep can glance off a wall while the centre stays clear.
      const x = width / 2 + Math.sin(mark.angle) * Math.min(width * .46, height * .78);
      drawStrikeMark(spriteCtx, mark, x, height / 2, height / 720, !!ctx.reducedMotion);
    }
  }

  let nextMuzzle = ctx.lastMuzzle;
  let grip = { x: width * 0.66, y: height * 0.80 };
  let wrist: ReturnType<typeof drawMeleeGrip> | undefined;
  let leftWrist: { x: number; y: number; tilt: number } | undefined;
  const inScope = !aim.reloading && !engine.tactical?.guardHeld && w.optic === 'scope' && aim.adsProgress > 0.58;
  const handsImg = spriteBank.handsImage;
  const specQuad = SPECTRUM_HAND_QUAD[w.id];
  const specSheetImg = specQuad
    ? specQuad.sheet === 'arcane'
      ? spriteBank.handsArcaneImage
      : spriteBank.handsScifiImage
    : null;
  const impact = ctx.impact;
  const hpRatio = engine.hp / Math.max(1, engine.maxHp);
  const staminaRatio = engine.stamina / Math.max(1, engine.maxStamina);
  const hurtPulse = impact?.kind === 'hurt' && impact.timer > 0 ? Math.min(1, impact.timer / 0.32) : 0;
  const staminaDrainPulse =
    ctx.meleePose && (ctx.meleePose.charging || ctx.meleePose.remaining > 0.45 || ctx.meleePose.actionPhase === 'windup')
      ? 0.8
      : staminaRatio < 0.25
        ? 0.45
        : 0;
  const dy = ctx.barrelLab || strike?.live || guide ? 0 : (engine.tactical?.crouchProgress ?? 0) * height * 0.035;
  if (engine.tactical) {
    spriteCtx.save();
    spriteCtx.translate(0, dy);
  }
  if (ctx.duelScene) {
    // The spatial viewmodel is already composited; keep the normal HUD and impact pass.
    nextMuzzle = ctx.duelScene.muzzle?.() ?? screenAim;
  } else if (isVisor && ctx.barrelLab) {
    const ray = labPreview?.obstacles.find(o => o.point && o.box);
    const approach = labPreview && ray?.point && ray.box && engine.playerAction.phase === 'windup'
      ? barrelSurface(engine, { ...ray.point, bay: ray.box.bay, power: labPreview.action.damage }) : undefined;
    drawLabForeground(spriteCtx, ctx, ctx.barrelLab, barrelView, barrel, approach);
  } else if (guide) {
    drawDuelForeground(spriteCtx, ctx, undefined, worldToScreen(guide.x, guide.y, vp, cam));
  } else if (strike?.live) {
    drawDuelForeground(spriteCtx, ctx, strike, at);
  } else if (isVisor) {
    let contact;
    if (engine.paired && (impact?.kind === 'parry' || impact?.kind === 'block')) {
      const attacker = layouts.find(l => l.enemy.contactMs && l.enemy.contactSwing && !l.enemy.spec.ranged);
      const edge = attacker && spriteBank.forEnemy(attacker.enemy.spec.id).cels.get(attacker.pose)?.edge;
      if (attacker && edge) {
        const p = spritePoint(attacker, edge);
        contact = worldToScreen(p.x, p.y, vp, cam);
        contact.y -= dy;
      }
    }
    const handMuzzle = ctx.visorHands?.draw(spriteCtx, ctx, contact, blade);
    nextMuzzle = drawVisorWeaponDischarge(
      spriteCtx,
      width,
      height,
      w,
      aim,
      screenAim,
      engine.drawFraction,
      !!engine.activeAmmo?.mag,
      !!ctx.reducedMotion,
      !!ctx.visorHud,
      handMuzzle,
    );
    if (!engine.grabbedByUid && !engine.interaction) {
      const showMeleeVfx = Boolean(
        ctx.fists ||
          (ctx.meleePose &&
            (ctx.meleePose.charging ||
              ctx.meleePose.remaining > 0 ||
              ctx.meleePose.actionPhase === 'windup' ||
              engine.tactical?.guardHeld ||
              w.paradigm === 'melee')) ||
          (impact && (impact.kind === 'parry' || impact.kind === 'block') && impact.timer > 0),
      );
      if (showMeleeVfx && !engine.paired) {
        drawVisorMeleeVfx(spriteCtx, {
          hideLabels: !!ctx.visorHud,
          width,
          height,
          screenAim,
          kind: ctx.fists || engine.unarmed ? 'unarmed' : engine.meleeSpec.kind,
          // A custom foreground owns the shield and slash. Render only one charge cue.
          guarding: !ctx.visorHands && !!engine.tactical?.guardHeld,
          charge: ctx.visorHud?.integratedSight ? 0 : ctx.knifeThrustProgress ?? 0,
          remaining: ctx.visorHands ? 0 : ctx.meleePose?.remaining ?? 0,
          heavy: !!ctx.meleePose?.heavy,
          actionPhase: ctx.meleePose?.actionPhase,
          phaseProgress: ctx.visorHud?.integratedSight ? 0 : ctx.meleePose?.phaseProgress,
          impact: ctx.visorHands ? undefined : impact,
          reducedMotion: !!ctx.reducedMotion,
          now,
        });
      }
    }
  } else if (engine.grabbedByUid || engine.interaction) {
    // Both hands are pinned. Do not fall back to a different weapon sheet.
    nextMuzzle = { x: width / 2, y: height };
  } else if (ctx.fists) {
    const fistRes = drawFists(spriteCtx, width, height, {
      ...ctx.fists, guarding: !!engine.tactical?.guardHeld,
      fatigue: ctx.meleePose?.fatigue,
      remaining: ctx.meleePose?.remaining ?? 0, reduced: !!ctx.reducedMotion, impact,
    }, industrial, spriteBank);
    wrist = { x: fistRes.right.x, y: fistRes.right.y + dy, tilt: fistRes.right.tilt };
    leftWrist = { x: fistRes.left.x, y: fistRes.left.y + dy, tilt: fistRes.left.tilt };
    nextMuzzle = { x: width / 2, y: height };
  } else if (ctx.meleePose && (ctx.meleePose.charging || ctx.meleePose.remaining > 0 ||
      ctx.meleePose.actionPhase === 'windup' ||
      engine.tactical?.guardHeld || w.paradigm === 'melee')) {
    // Always draw the LEFT hand in foreground for hit-flinch animation & diegetic HP wrist
    const lw = drawLeftSupportHand(
      spriteCtx,
      width,
      height,
      {
        guarding: !!engine.tactical?.guardHeld,
        hpRatio,
        now,
        reduced: !!ctx.reducedMotion,
        meleeActive: ctx.meleePose.remaining > 0,
        meleeWindup: ctx.meleePose.actionPhase === 'windup' || ctx.meleePose.charging,
        impact,
      },
      industrial,
      spriteBank,
    );
    leftWrist = { x: lw.x, y: lw.y + dy, tilt: lw.tilt };
    wrist = drawMeleeGrip(spriteCtx, width, height, engine.meleeSpec.kind, {
      guarding: !!engine.tactical?.guardHeld, charge: ctx.knifeThrustProgress ?? 0,
      restX: ctx.restX,
      trial: engine.meleeFeatures.fatigueGripPose ? { fatigue: ctx.meleePose.fatigue ?? 0, crouchY: dy * 720 / height } : undefined,
      deferCondition: !!ctx.worldHeight && spriteCtx !== overlayCtx,
      halfAngle: engine.meleeSpec[ctx.meleePose.heavy ? 'heavy' : 'light'].coneHalfAngleDeg,
      remaining: ctx.meleePose.remaining, heavy: ctx.meleePose.heavy,
      contact: ctx.meleePose.contact,
      actionPhase: ctx.meleePose.actionPhase,
      phaseProgress: ctx.meleePose.phaseProgress,
      now,
      staminaRatio,
      returnProgress: engine.meleeReturnProgress, reduced: !!ctx.reducedMotion, impact,
    }, ctx.fieldHud ? undefined : engine.meleePercent, spriteBank.meleeGrip(engine.meleeSpec.kind), industrial);
    wrist.y += dy;
    nextMuzzle = { x: width / 2, y: height };
  } else if (w.drawSeconds || w.id === 'crossbow') {
    const archeryImg = spriteBank.archeryImages;
    const handLayers = spriteBank.meleeGrip('knife');
    const archRes = drawArcheryViewmodel(spriteCtx, {
      weapon: w,
      aim,
      screenAim,
      width,
      height,
      drawFraction: engine.drawFraction,
      loaded: !!engine.activeAmmo?.mag,
      fireCooldown: aim.fireCooldown,
      reducedMotion: !!ctx.reducedMotion,
      now,
      hpRatio,
      staminaRatio,
      hurtTimer: impact?.kind === 'hurt' ? impact.timer : 0,
      hurtSide: impact?.side ?? 'center',
      bowImage: archeryImg.bow,
      crossbowImage: archeryImg.crossbow,
      handLayers: handLayers ? { arm: handLayers.arm, fingers: handLayers.fingers } : null,
      industrial,
    });
    nextMuzzle = archRes.muzzle;
    grip = archRes.grip;
    leftWrist = { x: archRes.leftWrist.x, y: archRes.leftWrist.y + dy, tilt: archRes.leftWrist.tilt };
    wrist = { x: archRes.rightWrist.x, y: archRes.rightWrist.y + dy, tilt: archRes.rightWrist.tilt };
  } else if (ctx.firearm) {
    if (engine.corridor && !inScope) {
      const lw = drawLeftSupportHand(
        spriteCtx,
        width,
        height,
        {
          guarding: false,
          hpRatio,
          now,
          reduced: !!ctx.reducedMotion,
          aiming: aim.adsProgress > 0.35,
          impact,
        },
        industrial,
        spriteBank,
      );
      leftWrist = { x: lw.x, y: lw.y + dy, tilt: lw.tilt };
    }
    const { x, y } = ctx.firearm.gunPose;
    nextMuzzle = { x, y: y - dy };
  } else if (inScope) {
    nextMuzzle = { x: width * 0.55, y: height * 0.8 };
  } else if (specQuad && specSheetImg) {
    if (engine.corridor) {
      const lw = drawLeftSupportHand(
        spriteCtx,
        width,
        height,
        { guarding: false, hpRatio, now, reduced: !!ctx.reducedMotion, aiming: aim.adsProgress > 0.35, impact },
        industrial,
        spriteBank,
      );
      leftWrist = { x: lw.x, y: lw.y + dy, tilt: lw.tilt };
    }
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
    grip = m.grip;
    nextMuzzle = { x: m.muzzleX, y: m.muzzleY };
  } else if (handsImg && w.re4HandKind) {
    if (engine.corridor) {
      const lw = drawLeftSupportHand(
        spriteCtx,
        width,
        height,
        { guarding: false, hpRatio, now, reduced: !!ctx.reducedMotion, aiming: aim.adsProgress > 0.35, impact },
        industrial,
        spriteBank,
      );
      leftWrist = { x: lw.x, y: lw.y + dy, tilt: lw.tilt };
    }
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
    grip = m.grip;
    nextMuzzle = { x: m.muzzleX, y: m.muzzleY };
  } else {
    drawSpectrumViewmodel(spriteCtx, w, aim, screenAim, { width, height }, juice, now);
    nextMuzzle = { x: width * 0.62, y: height * 0.72 };
  }
  if (engine.tactical) {
    spriteCtx.restore();
    nextMuzzle = { x: nextMuzzle.x, y: nextMuzzle.y + dy };
    if (strike && at) drawDuelContact(spriteCtx, strike, at, width, height);
    if (ctx.fieldImpacts) {
      for (const hit of ctx.fieldImpacts) {
        const p = visibleContact(engine, hit.point, ctx.drillView);
        if (p) drawDuelContact(spriteCtx, hit, worldToScreen(p.x, p.y, vp, cam), width, height);
      }
    }
    if (spriteCtx !== overlayCtx && ctx.worldSpriteCanvas) {
      overlayCtx.save();
      overlayCtx.imageSmoothingEnabled = renderStyle !== 'ps1_retro';
      // Apply recoil when composing the world, before the crisp screen-space pass.
      // Leave the sight, health and slot keys fixed, including at ultrawide aspect ratios.
      const kick = ctx.worldImpact;
      if (kick && (kick.yaw || kick.pitch || kick.roll) && width && height) {
        const angle = kick.roll * Math.PI / 180;
        const x = kick.yaw * height * .005, y = kick.pitch * height * .006;
        const bleed = Math.abs(Math.sin(angle)) * Math.max(width / height, height / width)
          + 2 * Math.hypot(x, y) / Math.min(width, height);
        overlayCtx.translate(width / 2 + x, height / 2 + y);
        overlayCtx.rotate(angle);
        overlayCtx.scale(1 + bleed, 1 + bleed);
        overlayCtx.translate(-width / 2, -height / 2);
      }
      overlayCtx.drawImage(ctx.worldSpriteCanvas, 0, 0, width, height);
      const pivot = wrist?.conditionPivot;
      if (pivot && wrist) {
        overlayCtx.scale(width / ctx.worldSpriteCanvas.width, height / ctx.worldSpriteCanvas.height);
        overlayCtx.transform(pivot.a, pivot.b, pivot.c, pivot.d, pivot.e, pivot.f);
        drawCondition(overlayCtx, engine.meleePercent, Math.atan2(pivot.b, pivot.a));
      }
      overlayCtx.restore();
    }

    vfx.drawShells(overlayCtx);
    if (engine.interaction) {
      if (ctx.duelScene?.sight && ['kick', 'finish'].includes(engine.interaction.kind)) return nextMuzzle;
      const actor = layouts.find(l=>l.enemy===engine.interaction?.foe);
      const anchor = actor && (engine.paired && engine.interaction.kind === 'kick'
        ? partPosition(actor, spriteBank, 'body') : engine.interaction.kind === 'finish'
        ? partPosition(actor, spriteBank, 'head')
        : { x: actor.x, y: actor.y - actor.height * .63 });
      const screenAnchor = anchor && worldToScreen(anchor.x, anchor.y, vp, cam);
      if (isVisor && (!ctx.visorHands || ctx.duelScene?.sight)) {
        drawVisorInteractionVfx(overlayCtx, engine, width, height, screenAnchor, !!ctx.reducedMotion);
      } else {
        drawInteraction(overlayCtx, engine, width, height,
          screenAnchor, ctx.reducedMotion, industrial || !!engine.paired || !!ctx.visorHands, spriteBank);
        if (engine.paired && impact?.kind === 'hurt' && impact.timer > 0) {
          drawContactCue(overlayCtx, width, height, impact);
        }
      }
      return nextMuzzle;
    }
    const sleeve = industrial && !wrist ? spriteBank.meleeGrip('knife') ?? true : true;
    const leftFallback = { x: width * 0.17, y: height * 0.91, tilt: 0.1 };
    if (isVisor) {
      if (inScope) {
        drawSniperScopeOverlay(overlayCtx, aim, screenAim, { width, height }, now);
      } else if (w.hasLaser && !engine.tactical?.guardHeld) {
        drawLaserSightBeam(
          overlayCtx,
          nextMuzzle,
          screenAim,
          Boolean(hoveredHit),
          hoveredHit?.part === 'head' || hoveredHit?.part === 'weak',
        );
      }
    } else if (ctx.firearm) {
      overlayCtx.save();
      if (!ctx.showReticle && engine.corridor && impact?.timer && ['hurt','block','parry'].includes(impact.kind)) {
        const force = Math.sin(impact.timer/.32*Math.PI)*impact.timer/.32;
        overlayCtx.translate((impact.side==='left'?1:-1)*width*.05*force,height*(impact.source==='heavy'?.17:.1)*force);
        overlayCtx.rotate((impact.side==='left'?1:-1)*.04*force);
      }
      const pose = ctx.firearm.gunPose;
      drawFirearm(overlayCtx, ctx.firearm, scoped => {
        if (!engine.corridor) return;
        const scale = Math.max(.78, Math.min(height / 720, 1.35));
        if (!ctx.fieldHud) drawLeftWristHealth(
          overlayCtx,
          engine,
          scoped ? { x: width / 2 - 158 * scale, y: height * 0.92, tilt: 0.08 } : (leftWrist ?? leftFallback),
          width,
          height,
          hurtPulse,
          now,
        );
        drawRightWristStamina(overlayCtx, engine, {
          x: scoped ? width / 2 + 158 * scale : pose.x + 145 * scale - 80 * Math.sin(pose.angle),
          y: scoped ? height * .92 : pose.y + 158,
          tilt: pose.angle - .09,
        }, width, height, sleeve, staminaDrainPulse, !ctx.fieldHud);
      });
      overlayCtx.restore();
    } else if (engine.corridor) {
      const fallback = {
        x: w.id === 'crossbow' ? nextMuzzle.x + height * .14 : ctx.resource ? grip.x + 145 : width * .78,
        y: height * .92,
        tilt: -.09,
      };
      if (!ctx.fieldHud) drawLeftWristHealth(
        overlayCtx,
        engine,
        leftWrist ?? leftFallback,
        width,
        height,
        hurtPulse,
        now,
      );
      drawRightWristStamina(
        overlayCtx,
        engine,
        wrist ?? fallback,
        width,
        height,
        !wrist && sleeve,
        staminaDrainPulse,
        !ctx.fieldHud,
      );
      if (ctx.resource && (w.drawSeconds || w.id === 'crossbow' || !wrist))
        drawResource(overlayCtx, ctx.resource, grip.x, grip.y + dy, width, height);
    }

    // The short clash strokes sit behind the kick prompt, even at arm's length.
    if (industrial && impact?.source && impact.timer > 0) {
      drawStrike(overlayCtx, width, height, impact.kind, impact.source, impact.side,
        impact.timer / .32, axeImg, true, spriteBank, ctx.reducedMotion);
    }
    // Keep cues attached to the attacker's silhouette.
    if (ctx.damageArc) {
      drawDamageEdgeArc(overlayCtx, { width, height }, ctx.damageArc.side,
        ctx.damageArc.timer * (ctx.reducedMotion ? .75 : 1.8));
    }
    overlayCtx.save();
    overlayCtx.translate(width / 2 + cam.shakeX, height / 2 + cam.shakeY);
    overlayCtx.scale(scale, scale);
    overlayCtx.translate(-cam.camX, -cam.camY);
    const corridor = engine.corridor;
    const alert = corridor?.room && !corridor.pursuing && !engine.outcome ? corridor.alertMs / PURSUIT_MS : 0;
    const badges: { x: number; y: number; size: number }[] = [];
    // Nearer actors take priority when several heads overlap.
    for (let i = layouts.length - 1; i >= 0; i--) {
      const l = layouts[i];
      const e = l.enemy;
      if (e.weakpointMarked && l.parts.includes('weak')) {
        const weak = spriteBank.forEnemy(l.enemy.spec.id).getPartLocalCenter(l.sheet,l.pose,l.parts,'weak');
        const rise = l.height * (1-legY(weak.lx/160,weak.ly/300,l.stride,false,l.crouchDrop));
        const dx = (weak.lx/160-.5)*l.width;
        const angle = l.swayAngle*.08;
        const x = l.x + dx*Math.cos(angle)+rise*Math.sin(angle);
        const y = l.y - rise*Math.cos(angle)+dx*Math.sin(angle);
        if (!ctx.drillView?.covers(x,y,e.visualDistance)) {
          overlayCtx.save();
          overlayCtx.strokeStyle = '#ffcf65';
          overlayCtx.lineWidth = 2;
          overlayCtx.beginPath();
          overlayCtx.arc(x,y,Math.max(5,l.height*.045),0,Math.PI*2);
          overlayCtx.stroke();
          overlayCtx.restore();
        }
      }
      // A single defensive step is expected in the duel. Reserve the pursuit
      // badge for sustained retreat and keep a missed cut visible.
      const warn = (engine.meleeDuel ? alert >= .35 && !e.whiffOpen : alert > 0)
        && !e.downMs && !e.stunMs && !e.proneMs && !e.getupMs && !e.grabMissMs;
      if (warn || (corridor && l.hud.executable && !engine.outcome)) {
        const { x, y: headY } = partPosition(l, spriteBank, 'head');
        const size = warn ? Math.max(.8, Math.min(1, l.height / 160)) : 1;
        const y = Math.max(cam.camY - height / (2 * scale) + 36, headY - l.height * .09 - 27 * size);
        if (warn && !l.hud.executable) {
          const hidden = ctx.drillView?.covers(x, headY, e.visualDistance) ||
            Math.abs(x - cam.camX) > width / (2 * scale) || Math.abs(headY - cam.camY) > height / (2 * scale);
          if (!hidden && !badges.some(b => Math.abs(b.x - x) < 44 * (size + b.size) && Math.abs(b.y - y) < 45)) {
            drawAlert(overlayCtx, x, y, alert, size);
            badges.push({ x, y, size });
          }
        } else if (!engine.realtime) {
          drawKickPrompt(overlayCtx, x, y);
        }
      }
    }
    overlayCtx.restore();
    if (impact && impact.timer > 0) {
      if (!industrial && !engine.realtime && engine.corridor && impact.source) drawStrike(overlayCtx, width, height,
        impact.kind, impact.source, impact.side, impact.timer / .32, axeImg);
      if (!engine.paired || impact.kind === 'hurt') drawContactCue(overlayCtx, width, height, impact);
    }
    let melee: VisorHudRenderInput['melee'] = blade;
    if (engine.corridor && w.paradigm === 'melee' && engine.activeSlot.kind === 'weapon') {
      const sample = engine.preciseStab
        ? ctx.duelScene?.pick(engine) ?? sampleStab(engine, spriteBank, worldAim, { layouts, reactions: ctx.reactions }) : undefined;
      if (isVisor && (ctx.visorHud?.integratedSight || engine.meleeDuel)) melee = labPreview ?? windup ?? engine.meleePreview(sample, true);
      if (!isVisor || !ctx.visorHud?.integratedSight) drawMeleeSight(overlayCtx, engine, width, height, sample, melee);
    } else if (isVisor && !engine.paired && (ctx.showReticle || (ctx.firearm && ctx.firearm.ready)) && !inScope) {
      const pool = engine.activeAmmo;
      drawDynamicReticle(overlayCtx, w, aim, screenAim, juice, {
        inScope: false,
        re4Style: true,
        hideLaser: true,
        muzzleOrigin: nextMuzzle,
        isEmpty: w.resType === 'ammo' && !!pool && pool.mag <= 0,
        isOutOfRange: Boolean(hoveredHit && hoveredHit.layout.enemy.distance > w.range),
        hoverLabel: '',
        knifeRatio: engine.meleePercent / 100,
        showKnifeArc: false,
      });
      if (ctx.lockedEnemyUids.length) {
        const points = [...new Set(ctx.lockedEnemyUids)]
          .map(id => getWorldEnemyCenter(engine, id, noSway, worldW, worldH))
          .filter((p): p is { x: number; y: number } => !!p)
          .map(p => worldToScreen(p.x, p.y, vp, cam));
        drawLockOnReticles(overlayCtx, points);
      }
    } else if (!ctx.firearm && ctx.showReticle) {
      drawSpectrumReticle(overlayCtx, screenAim, w, aim, juice);
      if (ctx.lockedEnemyUids.length) {
        const points = [...new Set(ctx.lockedEnemyUids)]
          .map(id => getWorldEnemyCenter(engine, id, noSway, worldW, worldH))
          .filter((p): p is { x: number; y: number } => !!p)
          .map(p => worldToScreen(p.x, p.y, vp, cam));
        drawLockOnReticles(overlayCtx, points);
      }
    }
    if (isVisor) {
      let visorHoveredTarget: VisorHoveredTarget | undefined = spatialTarget;
      if (hoveredHit) {
        const pWorld = partPosition(hoveredHit.layout, spriteBank, hoveredHit.part);
        const hWorld = partPosition(hoveredHit.layout, spriteBank, 'head');
        visorHoveredTarget = {
          enemy: hoveredHit.layout.enemy,
          part: hoveredHit.part,
          partScreenPos: worldToScreen(pWorld.x, pWorld.y, vp, cam),
          headScreenPos: worldToScreen(hWorld.x, hWorld.y, vp, cam),
          executable: Boolean(
            hoveredHit.layout.hud.executable ||
              hoveredHit.layout.enemy.downMs > 0 ||
              hoveredHit.layout.enemy.proneMs ||
              hoveredHit.layout.enemy.stunMs > 0,
          ),
        };
      } else if (engine.rpgFocus.active && !engine.paired && layouts.length > 0) {
        // In Tactical Focus (0.30x scan mode), snap scanner to closest visible enemy part near reticle
        let bestDist = 84;
        for (const l of layouts) {
          if (l.enemy.hp <= 0) continue;
          const hWorld = partPosition(l, spriteBank, 'head');
          if (ctx.drillView?.covers(hWorld.x, hWorld.y, l.enemy.visualDistance)) continue;
          const candidateParts: Part[] = l.parts.length ? l.parts : ['head', 'body', 'legs'];
          for (const p of candidateParts) {
            const pw = partPosition(l, spriteBank, p);
            const ps = worldToScreen(pw.x, pw.y, vp, cam);
            const d = Math.hypot(ps.x - screenAim.x, ps.y - screenAim.y);
            if (d < bestDist) {
              bestDist = d;
              visorHoveredTarget = {
                enemy: l.enemy,
                part: p,
                partScreenPos: ps,
                headScreenPos: worldToScreen(hWorld.x, hWorld.y, vp, cam),
                executable: Boolean(
                  l.hud.executable ||
                    l.enemy.downMs > 0 ||
                    l.enemy.proneMs ||
                    l.enemy.stunMs > 0,
                ),
              };
            }
          }
        }
      }
      const visorHoveredAxe = hoverCheck.axe
        ? (() => {
            const st = getAxeWorldState(engine, hoverCheck.axe, noSway, worldW, worldH);
            return {
              axe: hoverCheck.axe,
              screenPos: worldToScreen(st.x, st.y, vp, cam),
              inYellow: engine.isAxeInYellowWindow(hoverCheck.axe),
            };
          })()
        : undefined;
      const visorHoveredProp = hoverCheck.prop
        ? {
            kind: hoverCheck.prop.prop.kind,
            screenPos: worldToScreen(
              hoverCheck.prop.x,
              hoverCheck.prop.y - hoverCheck.prop.size * 0.65,
              vp,
              cam,
            ),
          }
        : undefined;
      const grabWarning = Boolean(
        !engine.interaction &&
          !engine.grabbedByUid &&
          engine.livingEnemies.some((e) => e.chargeMs > 0 && e.tacticalAttack?.isGrab),
      );
      const crouchProgress = engine.tactical?.crouchProgress ?? 0;
      const dodging = Boolean(engine.corridor?.dodging || engine.tactical?.dashRemaining);
      const dodgeDir = engine.corridor?.lastDodge ?? null;
      drawVisorMovementSignifiers(overlayCtx, {
        width,
        height,
        crouchProgress,
        dodging,
        dodgeDir,
        grabWarning,
        hideLabels: !!ctx.visorHud,
        reducedMotion: !!ctx.reducedMotion,
        now,
      });
      (ctx.visorHud ?? drawTacticalVisorHud)(overlayCtx, {
        melee,
        weaponRaised: ctx.showReticle,
        defenseResult: ctx.defenseResult,
        engine,
        weapon: w,
        weaponIcon: ctx.weaponIcon,
        resolveItemIcon: ctx.resolveItemIcon,
        aim,
        screenAim,
        width,
        height,
        now,
        hurtPulse,
        inScope,
        reducedMotion: !!ctx.reducedMotion,
        guarding: !!engine.tactical?.guardHeld,
        meleeCharging: !!ctx.meleePose?.charging,
        meleeActive: (ctx.meleePose?.remaining ?? 0) > 0.05,
        meleeHeavy: !!ctx.meleePose?.heavy,
        crouching: crouchProgress > 0.3,
        dodging,
        grabWarning,
        switchNotice: ctx.switchNotice,
        hoveredTarget: visorHoveredTarget,
        focusTarget: ctx.focusTarget,
        hoveredAxe: visorHoveredAxe,
        hoveredProp: visorHoveredProp,
      });
    } else if (ctx.fieldHud && !engine.outcome && !engine.grabbedByUid) {
      ctx.fieldHud(overlayCtx, {
        engine, weapon: w, aim, screenAim, width, height, now, hurtPulse, inScope,
        reducedMotion: ctx.reducedMotion,
      });
    }
    return nextMuzzle;
  }

  // ============== PASS B: CRISP TACTICAL HUD OVERLAY ==============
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
      windupMs: attackWindupMs(e),
      perfectMs: engine.enemyPerfectWindowMs(e),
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
  const drawLaser = !inScope && w.hasLaser && engine.guardRemainingMs <= 0;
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
    hoverLabel = '飞斧 · 射击击落!';
  } else if (hoverCheck.prop) {
    hoverLabel = hoverCheck.prop.prop.kind === 'barrel'
        ? '油桶 · 射击引爆挂火'
        : '电箱 · 射击麻痹过载';
  } else if (hoveredHit) {
    const foe = hoveredHit.layout.enemy;
    isOutOfRange = foe.distance > w.range;
    hoverLabel = `${foe.uid} ${labels[hoveredHit.part]} · ${foe.distance.toFixed(1)}m${isOutOfRange ? ' 超距' : ''}`;
  }

  const pool = engine.activeAmmo;
  drawDynamicReticle(overlayCtx, w, aim, screenAim, juice, {
    inScope,
    re4Style: true,
    hideLaser: true,
    muzzleOrigin: nextMuzzle,
    isEmpty: w.resType === 'ammo' && !!pool && pool.mag <= 0,
    isOutOfRange,
    hoverLabel,
    knifeRatio: engine.meleePercent / 100,
    showKnifeArc: Boolean(
      engine.guardRemainingMs > 0 || (ctx.knifeThrustProgress ?? 0) > 0 || engine.grabbedByUid,
    ),
  });

  return nextMuzzle;
}
