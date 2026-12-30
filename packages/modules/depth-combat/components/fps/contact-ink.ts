import { EXECUTION_CONTACT_MS } from '../../engine/melee.ts';
import type { StrikeMark } from './melee-feedback.ts';

type Contact = 'strike' | 'kick' | 'finish' | 'parry' | 'block';

// Use the existing animation and hitstop clocks. A raised boot, a deflected
// axe and a held parry pose are not evidence of a hit on the opponent.
export function contactStroke(
  held: { ms: number; strikeMs?: number } | undefined,
  interaction: { kind: string; ms: number } | undefined,
  hitFlash: number,
) {
  if (interaction) {
    const { kind, ms } = interaction;
    if (kind !== 'kick' && kind !== 'finish') return;
    const elapsed = ms - EXECUTION_CONTACT_MS[kind];
    if (elapsed >= 0 && elapsed < 120 && hitFlash > 0)
      return { kind, life: 1 - elapsed / 120 } as const;
  } else if (held?.strikeMs && held.ms > 0) {
    return { kind: 'strike', life: held.ms / held.strikeMs } as const;
  }
}

/** Tapered dry-brush marks, drawn on the same layer as the contact. */
export function drawContactInk(
  c: CanvasRenderingContext2D, kind: Contact, life: number, x: number, y: number, radius: number,
) {
  if (life <= 0) return;
  const steel = kind === 'block' || kind === 'parry';
  const deflect = kind === 'parry';
  const color = deflect ? '#98ffff' : steel ? '#ffcc79' : '#ffc08a';
  const scale = radius * (1.25 - .44 * life);
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  c.globalAlpha *= life;
  c.rotate(kind === 'strike' ? -.32 : .13);
  // Two broken fans leave the face and follow-up cue above the blow unobstructed.
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side, 1);
    for (let i = 0; i < (kind === 'block' ? 3 : 5); i++) {
      const long = i === 1 || i === 3;
      const start = (steel ? .06 : .22) + .17 * (1 - life);
      const end = long ? (i === 1 ? 1 : .74) : .55;
      const slope = [-.63, -.33, -.12, .22, .58][i] + (side < 0 ? .13 : 0);
      c.beginPath();
      c.moveTo(start, start * slope);
      c.lineTo(start + .14, (start + .14) * slope - (long ? .045 : .022));
      c.lineTo(end, end * slope);
      c.closePath();
      c.strokeStyle = '#120f10cb';
      c.lineWidth = .022;
      c.stroke();
      c.fillStyle = long ? color : '#fff1cd';
      c.fill();
    }
    c.restore();
  }
  c.restore();
}

// Use the same droplet trajectories at each frame, independent of frame rate.
const trails = Array.from({ length: 32 }, (_, i) => {
  const sample = (n: number) => {
    const v = Math.sin((i + 1) * 34.72 + n * 81.34) * 1729;
    return v - Math.floor(v);
  };
  return { spread: sample(0) - .5, reach: sample(1), size: sample(2), delay: sample(3), side: sample(4) };
});

// Short ballistic flecks in the victim's own depth layer. Fixed directions and
// speeds keep repeated renders deterministic without using the combat RNG.
export function drawStrikeMark(c: CanvasRenderingContext2D, mark: StrikeMark,
  x: number, y: number, size: number, reduced: boolean, airborne = false) {
  const wood = mark.tool === 'wood';
  const solid = wood || mark.tool === 'wall';
  const t = Math.min(1, mark.age / (solid ? 190 : 280));
  const blade = mark.tool === 'knife';
  const angle = solid ? -.75 : blade ? .62 : mark.tool === 'axe' ? -.42 : .15;
  const swatch = solid ? (wood ? '#f4af59' : '#d1d7d9') : '#a50f1f';
  const edge = solid ? (wood ? '#754327' : '#655e59') : '#430712';
  const glint = solid ? '#ffedc0' : '#f43a32';
  c.save();
  c.translate(x, y);
  c.scale(size, size);
  c.globalAlpha *= Math.min(1, (1 - t) * 1.65);
  c.save();
  c.rotate(angle);
  // The victim can recoil away from the fixed origin of the spray.
  if (airborne) c.globalAlpha *= Math.max(0, 1 - mark.age / 50);
  // Leave a short cut or dent visible even with motion reduced.
  const extent = solid ? 11 : blade ? 9 : 17;
  c.beginPath();
  c.moveTo(-extent, 2);
  c.lineTo(-4, -4);
  c.lineTo(extent, -2);
  c.lineTo(3, 4);
  c.closePath();
  c.strokeStyle = edge;
  c.lineWidth = solid ? 2 : 1;
  c.stroke();
  c.fillStyle = swatch;
  c.fill();
  c.restore();
  if (!reduced) {
    const reach = (solid ? 64 : blade ? 110 : 122) * (mark.heavy ? 1.17 : 1);
    const count = solid ? 10 : mark.heavy ? 32 : 24;
    for (let i = 0; i < count; i++) {
      const d = trails[i];
      const u = t - d.delay ** 2 * .22;
      if (u < 0) continue;
      const tilt = angle + d.spread * (i % 3 ? 1.38 : 3.4);
      const side = d.side < (solid ? .48 : .24) ? 1 : -1;
      const length = reach * (.27 + d.reach * .92) * (side === 1 ? .74 : 1);
      const height = (solid ? 62 : 88) * u ** 2;
      const r = 6 + (2.1 * u - u ** 2 + .09) * length;
      const dx = Math.cos(tilt) * side, dy = Math.sin(tilt) * side;
      const thick = (solid ? 1.8 : .55 + d.size ** 2 * 1.96) * (1 - .35 * t);
      const tail = solid ? 3 + 8 * d.reach : Math.min(r - 3, (1 - u) ** 5 * length * .4 + thick);
      c.save();
      c.translate(dx * r, dy * r + height);
      c.rotate(tilt + (solid ? t * (i % 2 ? 6 : -7) : side * t * .8));
      c.beginPath();
      if (solid) {
        c.moveTo(-tail, -thick);
        c.lineTo(tail * .6, -thick * .6);
        c.lineTo(tail, thick);
        c.lineTo(-tail * .4, thick * .5);
      } else {
        c.moveTo(-side * tail, 0);
        c.quadraticCurveTo(0, -thick * 1.45, side * thick, -thick);
        c.quadraticCurveTo(side * thick * 2.4, 0, side * thick, thick);
        c.quadraticCurveTo(0, thick * 1.45, -side * tail, 0);
      }
      c.closePath();
      c.lineWidth = solid ? .95 : .55;
      c.strokeStyle = edge;
      c.stroke();
      c.fillStyle = i % 5 === 1 ? glint : i % 3 === 0 ? edge : swatch;
      c.fill();
      c.restore();
    }
  }
  c.restore();
}
