import { drawContactInk, drawStrikeMark } from './contact-ink';
import { drawTrail, hash, impactBurst, paintContactHands, pipePivot, type Foreground } from './contact-view';
import type { DuelFrame } from './duel-impact';

type Ink = CanvasRenderingContext2D;
type Point = { x: number; y: number };
const limit = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

// Contact pivots in the painted 720p foreground, relative to the horizontal
// centre. A haft strike meets the shaft, not the tip of the axe.
function grip(heavy: boolean, f?: DuelFrame) {
  if (!f) return { ...pipePivot(heavy), left: false, kick: 0, tremor: 0 };
  const pivot = f.tool === 'pipe' ? pipePivot(f.heavy)
    : f.tool === 'fist' ? { x: f.fistHand * 46, y: 365 }
    : f.tool === 'knife' ? { x: 18, y: 307 }
    : f.zone === 'haft' ? { x: 41, y: 387 } : { x: -103, y: 423 };
  const t = Math.min(1, f.hand / .33);
  const kick = f.reduced || !f.guarded ? 0 : Math.sin(t * Math.PI) * 66 * (1 - .56 * t);
  const tremor = f.reduced || !f.stopMs ? 0 : Math.sin(f.age * .24) * f.weight * 2.8;
  return { ...pivot, left: f.tool === 'fist' && f.fistHand < 0, kick, tremor };
}

export function drawDuelForeground(c: Ink, ctx: Foreground, f: DuelFrame | undefined, at?: Point) {
  const { width, height } = ctx;
  const unit = Math.min(height / 720, width / 1050);
  if (!unit) return;
  const anchor = grip(ctx.engine.playerAction.active?.swingKind === 'thrust', f);
  // Reach a lateral contact all the way to the sides. Let go at the
  // viewport edge when the player turns away during hitstop.
  const end = at ? {
    x: limit(at.x, 48 * unit, width - 48 * unit),
    y: limit(at.y, height - 610 * unit, height - 75 * unit),
  } : { x: width / 2, y: height / 2 };
  if (f?.trail && at && at.x >= 0 && at.x <= width && at.y >= 0 && at.y <= height) {
    c.save();
    c.translate(end.x, end.y);
    c.scale(unit, unit);
    if (f.tool === 'knife') { c.rotate(1.12); c.scale(.45, .32); }
    if (f.tool === 'axe') {
      c.rotate(-.44);
      if (f.zone === 'haft') c.scale(.4, .44);
    }
    if (at.x > width * .7 && f.tool === 'pipe') c.rotate(-.55);
    c.globalAlpha *= f.trail * (f.guarded ? .53 : f.kind === 'braced' ? .48 : 1);
    drawTrail(c, { x: 0, y: 0 }, f);
    c.restore();
  }
  paintContactHands(c, ctx, end, !!at, f, anchor);
}

// The deflect fans back towards the attacker. A break throws the two halves
// apart. All particles are evaluated on world time, including during the stop.
function sparks(c: Ink, f: DuelFrame) {
  const broken = f.kind === 'break';
  const t = f.age / 1000;
  for (let i = 0; i < (broken ? 27 : 16); i++) {
    const life = 1 - f.age / (140 + 115 * hash(i + 8));
    if (life <= 0) continue;
    const angle = (i % 3 || broken && i % 2 ? -.41 : Math.PI) + (hash(i + 75) - .5) * 2.45;
    const speed = (300 + 680 * hash(i + 57)) * f.weight;
    const r = 9 + t * speed;
    c.save();
    c.translate(Math.cos(angle) * r, Math.sin(angle) * r + 1240 * t * t);
    c.rotate(angle + t * 1.6);
    c.scale(life * (8 + 21 * hash(i + 4)), 1 + 2.1 * hash(i + 23));
    c.globalAlpha = Math.min(1, life * 2);
    c.fillStyle = i % 3 ? broken ? '#ffbe50' : '#76deff' : '#fffde1';
    c.beginPath();
    c.moveTo(-1, 0);
    c.lineTo(.3, -1);
    c.lineTo(.68, 0);
    c.lineTo(.2, .85);
    c.fill();
    c.restore();
  }
}

function damage(c: Ink, f: DuelFrame, at: Point, width: number, height: number, unit: number) {
  const t = f.age / 455;
  const side = f.point.labelSide;
  const drift = f.reduced ? 0 : 1 - (1 - t) ** 3;
  const scale = f.reduced ? 1 : 1 + .23 * Math.sin(Math.PI * Math.min(1, t * 4.8));
  const size = f.strong ? 48 : f.tool === 'fist' || f.kind === 'braced' ? 30 : 37;
  const x = limit(at.x + side * unit * (102 + 52 * drift), unit * 78, width - unit * 78);
  const y = limit(at.y - unit * (48 + 76 * drift), unit * 119, height - unit * 175);
  c.save();
  c.translate(x, y);
  c.scale(scale * unit, scale * unit);
  c.globalAlpha = Math.min(1, (1 - t) * 3.6);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.lineWidth = 6;
  c.strokeStyle = '#1a1011';
  c.fillStyle = f.kind === 'counter' ? '#84fff2' : f.strong ? '#ffcd63' : '#fff0d3';
  c.font = 'italic 900 ' + size + 'px Arial, sans-serif';
  const label = '−' + f.damage;
  c.strokeText(label, 0, 0);
  c.fillText(label, 0, 0);
  c.restore();
}

// Paint over the contacting edge but underneath the sight, tells and HUD.
export function drawDuelContact(c: Ink, f: DuelFrame, at: Point, width: number, height: number) {
  if (at.x < 0 || at.y < 0 || at.x > width || at.y > height) return;
  const unit = Math.min(height / 720, width / 1050);
  c.save();
  c.translate(at.x, at.y);
  c.scale(unit, unit);
  if (f.wave) {
    c.save();
    const strength = .77 * f.weight;
    c.scale(strength, strength);
    c.rotate(f.tool === 'axe' ? -.48 : f.tool === 'knife' ? .96 : -.1);
    impactBurst(c, { age: f.age, heavy: f.strong }, f.reduced, f.guarded && !f.strong);
    c.restore();
  }
  if (f.spray) {
    c.save();
    c.rotate(f.tool === 'pipe' ? f.heavy ? -.8 : -.41 : f.tool === 'axe' ? -.52 : .18);
    drawStrikeMark(c, { tool: f.tool, age: f.age, heavy: f.strong }, 0, 0, f.weight, false, true);
    c.restore();
  }
  if (f.sparks) sparks(c, f);
  if (f.metal && f.age < 112) {
    drawContactInk(c, f.kind === 'break' ? 'block' : 'parry', 1 - f.age / 112, 0, 0, f.reduced ? 37 : 80);
  }
  c.restore();
  if (f.number) damage(c, f, at, width, height, unit);
}
