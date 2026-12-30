import type { FpsRenderCanvasContext } from './fps-stage-helpers';

type Ink = CanvasRenderingContext2D;
type Point = { x: number; y: number };
const tau = Math.PI * 2;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const ease = (n: number) => clamp(n) ** 2 * (3 - 2 * clamp(n));
export const hash = (n: number) => {
  const x = Math.sin(n * 423.71 + 45.1) * 912.48;
  return x - Math.floor(x);
};

export function oval(c: Ink, x: number, y: number, w: number, h: number, paint: string | CanvasGradient) {
  c.fillStyle = paint;
  c.beginPath();
  c.ellipse(x, y, w, h, 0, 0, tau);
  c.fill();
}

export type Foreground = FpsRenderCanvasContext & {
  visorHands?: { draw: (c: Ink, frame: FpsRenderCanvasContext) => unknown };
};
type Sample = { hand: number; recovery: number; heavy: boolean };
type Grip = { x: number; y: number; left: boolean; kick: number; tremor: number };

export const pipePivot = (heavy: boolean) => heavy ? { x: -115, y: 291 } : { x: -55, y: 321 };

export function drawTrail(c: Ink, pose: Point, f: Sample) {
  const long = f.heavy ? 152 : 112;
  const age = f.hand * f.recovery;
  const alpha = c.globalAlpha * clamp(1 - age / long);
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

export function impactBurst(c: Ink, frame: { age: number; heavy: boolean }, reduced: boolean, steel = false) {
  const { age, heavy } = frame;
  const t = age / (heavy ? 218 : 160);
  const r = (heavy ? 139 : 91) * (1 - (1 - t) ** 3);
  if (!reduced) {
    c.save();
    c.scale(1, .78);
    for (let i = 0; i < 18; i++) {
      const a = i * tau / 18;
      c.globalAlpha = (1 - t) ** 1.5 * (.8 + hash(i) * .2);
      c.strokeStyle = i % 2 ? steel ? '#81ddff' : '#ffdf9c' : '#fffde4';
      c.lineWidth = (1 + hash(i + 18) * 9) * (1 - t);
      c.beginPath();
      c.arc(0, 0, (r + 6) * (.88 + hash(i + 45) * .18), a, a + .08 + .24 * hash(i));
      c.stroke();
    }
    c.restore();
  }
  c.save();
  c.globalAlpha = (reduced ? .32 : 1) * clamp(1 - age / (heavy ? 107 : 76));
  const radius = heavy ? 105 : 70;
  const light = c.createRadialGradient(0, 0, 3, 0, 0, radius);
  light.addColorStop(0, '#ffffe7');
  light.addColorStop(.32, steel ? '#42c7ffc4' : '#ffb63ec4');
  light.addColorStop(1, steel ? '#006aff00' : '#ef541100');
  oval(c, 0, 0, radius, radius, light);
  c.scale(radius / 100, radius / 100);
  c.fillStyle = '#ffffe7';
  c.fill(new Path2D('M-108 48L-16 2L-40 -49L1 -16L25 -78L14 -10L94 -42L16 5L37 64L0 15L-21 40L-13 9Z'));
  c.restore();
}

// Optional painted hands choose a cel from the recovery clock. Give that
// renderer a read-only time sample, never rewind the live action machine.
export function paintContactHands(c: Ink, ctx: Foreground, at: Point, align: boolean, f?: Sample, grip?: Grip) {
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
  // Suppress the optional skin's generic stroke while drawing a registered contact.
  const paint = () => visorHands.draw(c, { ...ctx, engine: view, reducedMotion: true,
    meleePose: ctx.meleePose && { ...ctx.meleePose, fatigue: 0 } });
  const weight = align && action && (grip || action.toolKind === 'pipe')
    ? sample ? 1 - ease(sample.hand / .52) : ease((engine.playerAction.phaseElapsedMs / action.windupMs - .4) / .6)
    : 0;
  if (!weight) return paint();
  const twoHands = action?.toolKind === 'pipe' && action.swingKind === 'thrust';
  // The support hand never follows a one-handed swing across the screen.
  const left = grip?.left;
  const split = width / 2 + (left ? 188 : -188) * unit;
  if (!twoHands) {
    c.save();
    c.beginPath();
    c.rect(left ? split : 0, 0, left ? width - split : split, height);
    c.clip();
    paint();
    c.restore();
  }
  // The two contact cels have different grip-to-cap distances. Move into
  // alignment during wind-up and ease out of it on the same recovery clock.
  const pivot = grip ?? pipePivot(twoHands);
  const x = width / 2 + unit * pivot.x;
  const y = height - unit * (720 - pivot.y);
  const zoom = 1 + Math.max(-.13, Math.min(grip ? .55 : .19, (y - at.y) / (height - y))) * weight;
  c.save();
  const kick = grip?.kick ?? 0;
  const dx = (at.x - x) * weight + unit * ((left ? -1 : 1) * kick + (grip?.tremor ?? 0));
  c.translate(x + dx, y + (at.y - y) * weight - unit * .62 * kick);
  if (kick) c.rotate(kick * (left ? .002 : -.002));
  c.scale(zoom, zoom);
  c.translate(-x, -y);
  if (!twoHands) {
    c.beginPath();
    c.rect(left ? split - width * 2 : split, -height, width * 2, height * 3);
    c.clip();
  }
  paint();
  c.restore();
}
