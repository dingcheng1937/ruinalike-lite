import type { FpsRenderCanvasContext } from './fps-stage-helpers';
import type { BarrelFrame, BarrelLab } from './barrel-lab';
import { drawBarrelContact, type BarrelView } from './barrel-art';
import { drawGripLayers, drawFists } from './close-combat';
import { MELEE } from '../../engine/melee';
import { worldToScreen } from '../../engine/fps-ballistics';

type Ink = CanvasRenderingContext2D;
type Foreground = FpsRenderCanvasContext & {
  visorHands?: { draw: (c: Ink, frame: FpsRenderCanvasContext) => unknown };
};
type Pose = { x: number; y: number; angle: number; size: number };
const clamp = (t: number) => Math.max(0, Math.min(1, t));
const ease = (t: number) => clamp(t) ** 2 * (3 - 2 * clamp(t));
function mix(a: Pose, b: Pose, t: number): Pose {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t,
    angle: a.angle + (b.angle - a.angle) * t, size: a.size + (b.size - a.size) * t };
}

// The cap is the end effector. Both grip and sleeve are derived from it, so
// neither can drift while the barrel takes the blow. All units are 720p.
function pipePose(ctx: Foreground, strike: BarrelFrame | undefined, cap: Pose) {
  const a = ctx.engine, action = a.playerAction.active;
  const rest = { x: 364, y: 210, angle: .19, size: 1.12 };
  if (a.tactical?.guardHeld) return { x: -165, y: 339, angle: -1.37, size: 1.22 };
  const load = { x: 516, y: 68, angle: .55, size: 1.21 };
  if (a.meleeCharge) return mix(rest, load, ease(a.meleeCharge.progress));
  if (action?.kind !== 'melee') return rest;
  const heavy = action.swingKind === 'thrust';
  if (a.playerAction.phase === 'windup') {
    const t = a.playerAction.phaseElapsedMs / action.windupMs;
    const lift = (MELEE.minMs + (action.chargePower ?? 1) * (MELEE.fullMs - MELEE.minMs)) / MELEE.fullMs;
    const start = heavy ? mix(rest, load, ease(lift)) : rest;
    const back = heavy ? load : { x: 510, y: 161, angle: .48, size: 1.15 };
    return t < .32 ? mix(start, back, ease(t / .32)) : mix(back, cap, ((t - .32) / .68) ** 1.65);
  }
  if (!strike) return rest;
  const t = strike.hand;
  if (!strike.hit) {
    const follow = { x: -365, y: heavy ? 554 : 475, angle: -1.57, size: .98 };
    const low = { x: 26, y: 613, angle: -1.17, size: .85 };
    if (t < .24) return mix(cap, follow, 1 - (1 - t / .24) ** 2);
    return t < .58 ? mix(follow, low, ease((t - .24) / .34)) : mix(low, rest, ease((t - .58) / .42));
  }
  const bite = { ...cap, x: cap.x - (heavy ? 14 : 27), y: cap.y + (heavy ? 31 : 13), angle: cap.angle - .09 };
  const recoil = { ...cap, x: cap.x + (heavy ? 124 : 152), y: cap.y - (heavy ? 131 : 68), angle: -.38, size: 1.11 };
  if (t < .1) return mix(cap, bite, 1 - (1 - t * 10) ** 2);
  if (t < .45) return mix(bite, recoil, ease((t - .1) / .35));
  return mix(recoil, rest, ease((t - .45) / .55));
}

function drawPipe(c: Ink, ctx: Foreground, pose: Pose, f?: BarrelFrame) {
  const layers = ctx.spriteBank.meleeGrip('pipe');
  if (!layers) return;
  const { x, y, angle, size } = pose;
  const sleeve = Math.max(-.84, Math.min(.35, (x - 493) / 745));
  const a = ctx.engine;
  const second = a.tactical?.guardHeld ? 1
    : a.meleeCharge ? ease(a.meleeCharge.progress * 2.7)
    : a.playerAction.active?.swingKind === 'thrust' ? 1 - ease(((f?.hand ?? 0) - .54) / .34) : 0;
  // Brace a heavy strike further up the shaft. Preserve the left shoulder
  // when the grip travels right, then let go before returning to rest.
  const leftX = -328 + second * (328 + x - Math.sin(angle) * 191 * size);
  const leftY = 559 + second * (y + Math.cos(angle) * 191 * size - 559);
  c.save();
  c.translate(leftX, leftY);
  const tilt = Math.max(.18, Math.min(.47, (leftX + 500) / 740));
  c.rotate(tilt);
  c.scale(-1, 1);
  drawGripLayers(c, layers, tilt, undefined, false, false, 'empty');
  c.restore();
  c.save();
  c.translate(x, y);
  c.scale(size, size);
  c.translate(-Math.sin(angle) * 296, Math.cos(angle) * 296);
  c.rotate(sleeve);
  c.translate(14, 0);
  drawGripLayers(c, layers, sleeve, undefined, false, false, angle - sleeve);
  c.restore();
  if (second > .83) {
    c.save();
    c.translate(leftX, leftY);
    c.rotate(tilt);
    c.scale(-1, 1);
    c.drawImage(layers.fingers, -160, -348, 320, 880);
    c.restore();
  }
}

function drawTrail(c: Ink, pose: Pose, f: BarrelFrame) {
  const long = f.heavy ? 152 : 112;
  const age = f.hand * f.recovery;
  const alpha = clamp(1 - age / long);
  if (!alpha) return;
  c.save();
  c.translate(pose.x, pose.y);
  c.rotate(f.heavy ? -.64 : -.28);
  c.scale(f.heavy ? 1.18 : 1, 1);
  const g = c.createLinearGradient(0, 0, 450, 0);
  g.addColorStop(0, f.heavy ? '#fff9cf' : '#e3ffff');
  g.addColorStop(.3, f.heavy ? '#ffb941bb' : '#8aefffd9');
  g.addColorStop(1, '#adefff00');
  c.fillStyle = g;
  c.globalAlpha = alpha * .79;
  c.fill(new Path2D('M-4 -12Q131 -78 441 -33Q200 -55 11 17Z M27 24Q191 -27 371 -32Q181 -10 48 34Z'));
  c.globalAlpha = alpha;
  c.fill(new Path2D('M-8 -20Q142 -98 462 -43Q123 -90 -8 -14Z M95 33Q250 -6 340 -3L97 36Z'));
  c.restore();
}

// Optional painted hands choose a cel from the recovery clock. Give that
// renderer a read-only time sample, never rewind the live action machine.
function paintHands(c: Ink, ctx: Foreground, at: BarrelView, align: boolean, f?: BarrelFrame) {
  const { engine, width, height, visorHands } = ctx;
  const action = engine.playerAction.active;
  if (!visorHands) return;
  const sample = f && action?.settled ? f : undefined;
  const unit = Math.min(height / 720, width / 1050);
  let view = engine;
  if (sample && action) {
    const time = sample.hand * sample.recovery;
    const open = time >= action.defenseLockMs;
    const playerAction = Object.create(engine.playerAction, {
      phase: { value: open ? 'recovery_open' : 'recovery_locked' },
      phaseElapsedMs: { value: time - (open ? action.defenseLockMs : 0) },
      phaseDurationMs: { value: open ? sample.recovery - action.defenseLockMs : action.defenseLockMs },
    });
    view = Object.create(engine, { playerAction: { value: playerAction } });
  }
  // The lab owns the only streak, impact cue and idle motion.
  const paint = () => visorHands.draw(c, { ...ctx, engine: view, reducedMotion: true,
    meleePose: ctx.meleePose && { ...ctx.meleePose, fatigue: 0 } });
  const weight = align && action?.toolKind === 'pipe'
    ? sample ? 1 - ease(sample.hand / .52) : ease((engine.playerAction.phaseElapsedMs / action.windupMs - .4) / .6)
    : 0;
  if (!weight) return paint();
  const twoHands = action?.swingKind === 'thrust';
  // The support hand never follows a one-handed swing across the screen.
  const split = width / 2 - 188 * unit;
  if (!twoHands) {
    c.save();
    c.beginPath();
    c.rect(0, 0, split, height);
    c.clip();
    paint();
    c.restore();
  }
  // The two contact cels have different grip-to-cap distances. Move into
  // alignment during wind-up and ease out of it on the same recovery clock.
  const x = width / 2 - unit * (twoHands ? 115 : 55);
  const y = height - unit * (twoHands ? 429 : 399);
  const zoom = 1 + Math.max(-.13, Math.min(.19, (y - at.y) / (height - y))) * weight;
  c.save();
  c.translate(x + (at.x - x) * weight, y + (at.y - y) * weight);
  c.scale(zoom, zoom);
  c.translate(-x, -y);
  if (!twoHands) {
    c.beginPath();
    c.rect(split, -height, width * 2, height * 3);
    c.clip();
  }
  paint();
  c.restore();
}

export function drawLabForeground(c: Ink, ctx: Foreground, lab: BarrelLab, base?: BarrelView,
  frame?: BarrelFrame, approach?: BarrelFrame['hit']) {
  const { engine: a, width, height, cam } = ctx;
  const unit = Math.min(width / 1050, height / 720);
  if (!unit) return;
  lab.track(a);
  const active = a.playerAction.active;
  const swing = active?.actionId === frame?.id ? frame : undefined;
  const heavy = active?.swingKind === 'thrust';
  const project = (hit?: BarrelFrame['hit']) => {
    const pos = hit && base
      ? worldToScreen(base.x + hit.u * base.size * .36, base.y - hit.v * base.size, ctx.viewport, cam)
      : { x: width / 2, y: height / 2 };
    return { ...pos, size: unit };
  };
  const target = approach ?? swing?.hit;
  const at = project(target);
  const cap = {
    x: (at.x - width / 2) / unit,
    y: (at.y - height / 2) / unit + 360,
    angle: heavy ? -.6 : -.92, size: heavy ? 1 : .94,
  };
  const pose = pipePose(ctx, swing, cap);
  const fist = active?.toolKind === 'fist' || (!active?.toolKind && a.unarmed);
  c.save();
  c.translate(width / 2, height / 2);
  c.scale(unit, unit);
  c.translate(0, -360);
  if (swing?.trail && !fist) drawTrail(c, pose, swing);
  if (!ctx.visorHands && !fist) drawPipe(c, ctx, pose, swing);
  c.restore();
  if (ctx.visorHands) paintHands(c, ctx, at, !!target, swing);
  else if (fist) {
    // The lab loads only the pipe. Reuse its glove without drawing the shaft.
    const grip = ctx.spriteBank.meleeGrip('pipe');
    drawFists(c, width, height, {
      hand: ctx.fists?.hand ?? 1, missed: !swing?.hit, remaining: swing ? 1 - swing.hand : 0,
      guarding: !!a.tactical?.guardHeld, reduced: !!ctx.reducedMotion,
    }, true, { meleeGrip: () => grip });
  }
  if (frame && base) drawBarrelContact(c, project(frame.hit), frame, !!ctx.reducedMotion);
}
