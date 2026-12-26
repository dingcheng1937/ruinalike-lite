import { EXECUTION_CONTACT_MS } from '../../engine/melee.ts';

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
