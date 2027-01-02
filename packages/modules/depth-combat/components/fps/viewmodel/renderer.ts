import { clamp01 } from './springs.ts';
import type { Anchor2D } from './types.ts';

type Ink = CanvasRenderingContext2D;

/**
 * Three-layer sandwich draw helper: HandBack -> Weapon (+ moving parts) -> HandFront.
 * Anchors all layers to the same pivot transform so gloves stay locked to any weapon grip.
 */
export function drawSandwichRig(
  c: Ink,
  origin: Anchor2D,
  angle: number,
  scale: number,
  layers: {
    backHand?: (ctx: Ink) => void;
    weapon: (ctx: Ink) => void;
    frontHand?: (ctx: Ink) => void;
  },
  flipX = false,
): void {
  c.save();
  c.translate(origin.x, origin.y);
  c.rotate(angle);
  c.scale(flipX ? -scale : scale, scale);
  layers.backHand?.(c);
  layers.weapon(c);
  layers.frontHand?.(c);
  c.restore();
}

/**
 * Screen-blended muzzle light pulse shared across corridor, target, and knuckles.
 */
export function drawMuzzleLight(c: Ink, x: number, y: number, radius: number, strength: number): void {
  if (strength <= 0) return;
  c.save();
  c.globalCompositeOperation = 'screen';
  c.globalAlpha = clamp01(strength);
  const glow = c.createRadialGradient(x, y, 0, x, y, radius);
  glow.addColorStop(0, '#fff4b8');
  glow.addColorStop(0.19, '#ffa03a94');
  glow.addColorStop(0.57, '#f677303d');
  glow.addColorStop(1, '#ff733000');
  c.fillStyle = glow;
  c.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
  c.restore();
}

/**
 * Ground sleeve cuffs into the lower HUD backing without hard bottom edges.
 */
export function drawSleeveBottomFade(
  c: Ink,
  width: number,
  height: number,
  unit: number,
  edgeY: number,
  backingColor = '#071418',
): void {
  const shadow = c.createLinearGradient(0, edgeY - unit * 84, 0, edgeY + unit * 17);
  shadow.addColorStop(0, backingColor + '00');
  shadow.addColorStop(0.42, backingColor + '26');
  shadow.addColorStop(1, backingColor);
  c.fillStyle = shadow;
  c.fillRect(0, edgeY - unit * 84, width, height - edgeY + unit * 84);
}
