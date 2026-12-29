import type { ArenaEnemy } from '../../engine/fps-arena-types.ts';

type Ink = CanvasRenderingContext2D;

/** A tapered stroke terminates at the blade registered on the current cel. */
export function drawBladeTrail(c: Ink, foe: ArenaEnemy, height: number, contact: boolean) {
  const knife = foe.spec.meleeWeapon === 'combat_knife';
  const heavy = (foe.tacticalAttack ?? foe.contactSwing)?.windupKind === 'heavy';
  const scale = Math.min(940, height) / 500;
  c.save();
  c.scale(scale, scale);
  c.rotate(knife ? -.91 : heavy ? -.23 : -.64);
  const length = contact ? 160 : 82;
  const arc = knife ? 6 : 29;
  const width = knife ? 4 : heavy ? 13 : 9;
  const fade = c.createLinearGradient(0, -length, 0, 0);
  fade.addColorStop(0, '#ffab2700');
  fade.addColorStop(.64, knife ? '#c1f5ffe0' : '#ffc256d0');
  fade.addColorStop(1, '#fff7e2');
  c.fillStyle = fade;
  for (const offset of [0, -14, 19]) {
    c.beginPath();
    c.moveTo(offset, -length);
    c.quadraticCurveTo(offset - arc, -length * .58, offset * .5, 4);
    c.quadraticCurveTo(offset - arc - (offset ? 3 : width) * 2, -length * .56, offset, -length);
    c.fill();
  }
  c.restore();
}

/** The bright edge fits inside the same projectile pick radius used by hitTestWorldAll. */
export function drawFlyingEdge(c: Ink, radius: number, perfect: boolean) {
  const r = radius + 6;
  c.save();
  c.fillStyle = '#0d171be8';
  c.beginPath();
  c.arc(0, 0, r, 0, 2 * Math.PI);
  c.fill();
  c.lineWidth = Math.max(2.5, r * .1);
  c.strokeStyle = perfect ? '#ffdc53' : '#ff863c';
  c.stroke();
  c.lineWidth *= .65;
  c.strokeStyle = '#fffae5';
  for (const start of [0, Math.PI]) {
    c.beginPath();
    c.arc(0, 0, r * .85, start, start + 1.9);
    c.stroke();
  }
  c.restore();
}
