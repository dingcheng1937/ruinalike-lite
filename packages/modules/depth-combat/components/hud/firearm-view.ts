import type { FirearmMotion } from '../../engine/firearm-motion.ts';
import { drawSniperScopeOverlay } from './fps-viewmodel';
type Ctx = CanvasRenderingContext2D;
export function disc(c: Ctx, x: number, y: number, r: number, fill: string, line?: string, width = 1) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = fill;
  c.fill();
  if (line) {
    c.strokeStyle = line;
    c.lineWidth = width;
    c.stroke();
  }
}
export function rect(c: Ctx, x: number, y: number, w: number, h: number, fill: string | CanvasGradient) {
  c.fillStyle = fill;
  c.fillRect(x, y, w, h);
}
export function path(c: Ctx, points: number[]) {
  c.beginPath();
  c.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
}
export function poly(c: Ctx, points: number[], color: string) {
  path(c, points);
  c.closePath();
  c.fillStyle = color;
  c.fill();
}
export function line(c: Ctx, points: number[], color: string, width = 1) {
  path(c, points);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}
export function gradient(c: Ctx, y: number, end: number, ...colors: string[]) {
  const g = c.createLinearGradient(0, y, 0, end);
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  return g;
}
export function glow(c: Ctx, x: number, y: number, w: number, h: number, color: string) {
  c.save();
  c.translate(x, y);
  c.scale(w, h);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, color);
  g.addColorStop(1, 'transparent');
  rect(c, -1, -1, 2, 2, g);
  c.restore();
}

// Cache the architecture, including overscan for V2's free camera.
function drawGun(c: Ctx, range: FirearmMotion) {
  const a = range.aim;
  const { x, y, angle } = range.gunPose;
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  if (range.feedback && a.flashTimer > 0) glow(c, 0, -24, 55, 76, '#ffbf54cc');
  const half = range.model === 'g19' ? 21 : 26;
  const back = 1 + half * 1.65;
  // Continue the small V2 sight down into a metal receiver and grip.
  poly(c, [-half, 32, half, 32, back, 105, back + 12, 220, -back - 12, 220, -back, 105], '#0b1018');
  for (const side of [-1, 1]) {
    line(c, [side * half, 36, side * (back - 3), 105, side * (back + 4), 181], '#435466', 3);
    for (let i = 0; i < 8; i++) {
      line(c, [side * (half - 1 + i), 58 + i * 5, side * (half + 3 + i), 57 + i * 5], '#536378', 2);
    }
  }
  // Extend past both bottom corners in gun-local space, including during reload.
  const reach = Math.max(740, (range.viewport.height - y + 120) / Math.cos(angle) + 120);
  const taper = (reach - 144) / 596;
  poly(c, [-back, 144, back, 144, back + 132 * taper, reach, -back - 85 * taper, reach], '#141d27');
  // Dark mechanical sights keep the projected crosshair as the only aiming mark.
  poly(c, [-half + 6, -13, half - 6, -13, half, 50, -half, 50], '#101721');
  rect(c, -half + 7, -12, 2 * half - 14, 60, gradient(c, -12, 48, '#8996a1', '#364351', '#202933'));
  rect(c, -3, -19, 6, 13, '#121a22');
  rect(c, -2, -18, 4, 2, '#b4b9ba');
  if (range.model === 'g19') {
    for (const side of [-1, 1]) {
      rect(c, side * 13 - 8, 9, 16, 30, '#10161e');
      rect(c, side * 13 - 7, 10, 14, 2, '#788792');
    }
  } else {
    const radius = range.model === 'm870' ? 16 : 23;
    disc(c, 0, 4, radius, '#173241aa', '#0a1018', 6);
    disc(c, 0, 4, radius - 3, 'transparent', '#617587', 1);
    rect(c, -half, 25, half * 2, 8, '#11171f');
  }
  const start = range.model === 'g19' ? 45 : 32;
  const edge = range.model === 'g19' ? 18 : 22;
  rect(c, -edge, start, 2 * edge, 124, gradient(c, start, start + 120, '#556579', '#1a2431', '#0c121a'));
  rect(c, -edge + 1, start + 1, 2 * edge - 2, 2, '#93a2aa');
  rect(c, -edge + 3, start + 5, 2 * edge - 6, 22, '#141d26');
  rect(c, -edge + 5, start + 7, 2 * edge - 10, 17, '#24313e');
  disc(c, 0, start + 15, 5, '#0b111a', '#495a6d');
  line(c, [-2, start + 17, 2, start + 13], '#8292a0', 1.4);
  for (let i = 0; i < 7; i++) rect(c, -edge + 4, start + 34 + i * 5, 2 * edge - 8, 2, '#111922');
  c.restore();
}

function drawAmmo(c: Ctx, range: FirearmMotion, scoped: boolean) {
  const { width, height } = range.viewport;
  const { x, y, angle } = range.gunPose;
  const a = range.aim;
  const radius = Math.min(width, height) * 0.36;
  const anchorX = scoped ? range.sight.x : x - Math.sin(angle) * 100;
  const anchorY = scoped ? range.sight.y + radius + 26 : y + Math.cos(angle) * 100;
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  const px = clamp(anchorX, 58, width - 58);
  let py = clamp(anchorY, 30, height - 38);
  if (scoped && py < range.sight.y + radius + 16)
    py = Math.max(30, Math.min(height - 36, range.sight.y + radius - 78));
  if (px < 500 || width < 590) py = Math.min(py, height - (width < 590 ? 130 : 83));
  if (range.ready && Math.abs(py - range.sight.y) < 46 && Math.abs(px - range.sight.x) < 78)
    py = range.sight.y - 72;
  c.save();
  c.translate(px, Math.max(a.reloading ? 76 : 25, py));
  if (!scoped) {
    c.rotate(angle);
    c.fillStyle = '#192733';
    c.fillRect(-43,-24,86,48);
    c.fillStyle = '#88959a';
    c.fillRect(-32,-23,64,2);
    c.scale(.86,.86);
  }
  c.fillStyle = '#09121bf2';
  c.strokeStyle = '#687b89';
  c.lineWidth = 1.5;
  c.beginPath();
  c.roundRect(-49, -19, 98, 38, 7);
  c.fill();
  c.stroke();
  c.textBaseline = 'middle';
  c.textAlign = 'right';
  c.font = 'bold 25px Consolas, monospace';
  c.fillStyle = range.count <= range.weapon.magSize * 0.25 ? '#ff9268' : '#f5fafc';
  c.fillText(String(range.count).padStart(2, '0'), -6, 1);
  c.textAlign = 'left';
  c.font = 'bold 16px Consolas, monospace';
  c.fillStyle = range.reserve ? '#b7cbd7' : '#ff9268';
  c.fillText('/ ' + String(range.reserve).padStart(2, '0'), 0, 1);
  if (a.reloading) {
    const progress = 1 - a.reloadTimer / a.reloadDuration;
    disc(c, 0, -48, 20, '#0c151efa', '#425566', 4);
    c.beginPath();
    c.arc(0, -48, 20, -Math.PI / 2, Math.PI * (2 * progress - 0.5));
    c.strokeStyle = '#ffc067';
    c.lineWidth = 4;
    c.stroke();
    c.textAlign = 'center';
    c.fillStyle = '#fff';
    c.font = 'bold 13px Consolas';
    c.fillText(a.reloadTimer.toFixed(1), 0, -47);
  }
  c.restore();
}

export function drawFirearm(c: Ctx, range: FirearmMotion, drawGrip?: (scoped: boolean) => void) {
  const { aim, weapon, sight } = range;
  const scoped = !aim.reloading && weapon.optic === 'scope' && aim.adsProgress > 0.58;
  if (scoped) drawSniperScopeOverlay(c, aim, sight, range.viewport, range.clock * 1000, false, range.shoulderAim ? 'C' : 'Shift');
  else drawGun(c, range);
  // The receiver display sits above the player's gloved fingers.
  drawGrip?.(scoped);
  drawAmmo(c, range, scoped);
  if (!range.ready) return;
  c.save();
  c.translate(sight.x, sight.y);
  if (weapon.pellets > 1) {
    for (const side of [0, Math.PI]) {
      c.beginPath();
      c.ellipse(0, 0, range.spread, range.spreadY, 0, side - 0.77, side + 0.77);
      c.strokeStyle = '#0a101b';
      c.lineWidth = 4;
      c.stroke();
      c.strokeStyle = 'white';
      c.lineWidth = 1.8;
      c.stroke();
    }
  } else if (!scoped) {
    const gap = 8 + aim.bloom * 0.45;
    for (let i = 0; i < 4; i++) {
      line(c, [gap, 0, gap + 7, 0], '#0a101b', 3.3);
      line(c, [gap, 0, gap + 7, 0], '#ffffff', 1.6);
      c.rotate(Math.PI / 2);
    }
  }
  if (range.feedback && aim.hitmarkerTimer > 0 && aim.hitmarkerType !== 'miss') {
    const critical = aim.hitmarkerType === 'crit';
    for (let i = 0; i < 4; i++) {
      line(c, [5, 5, critical ? 13 : 10, critical ? 13 : 10], critical ? '#ff5635' : 'white', 2);
      c.rotate(Math.PI / 2);
    }
  }
  c.restore();
}
