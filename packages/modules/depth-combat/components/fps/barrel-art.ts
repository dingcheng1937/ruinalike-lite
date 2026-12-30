import { drawWoodBarrel } from './yard-art';
import type { BarrelFrame } from './barrel-lab';

type Ink = CanvasRenderingContext2D;
export type BarrelView = { x: number; y: number; size: number };
const tau = Math.PI * 2;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const hash = (n: number) => {
  const x = Math.sin(n * 423.71 + 45.1) * 912.48;
  return x - Math.floor(x);
};

function oval(c: Ink, x: number, y: number, w: number, h: number, paint: string | CanvasGradient) {
  c.fillStyle = paint;
  c.beginPath();
  c.ellipse(x, y, w, h, 0, 0, tau);
  c.fill();
}

// Enrich the yard sprite once, at close-up resolution. Local 0,0 is the
// centre of the foot. All splits use strips cut from this very same surface.
function grain(c: Ink, wall: Path2D) {
  c.save();
  c.clip(wall);
  for (let i = -4; i < 4; i++) {
    c.beginPath();
    c.moveTo(i * 8, -46);
    c.quadraticCurveTo(i * 11, 0, i * 8, 44);
    c.lineTo(i * 8 + .5, 44);
    c.quadraticCurveTo(i * 11 + .9, 0, i * 8 + .5, -46);
    c.fillStyle = '#ffca8280';
    c.fill();
    for (let j = 1; j <= 60; j++) {
      const id = (i + 4) * 85 + j;
      const x = (i + hash(id)) * 9.5;
      const y = hash(id * 2) * 86 - 46;
      const end = y + 6 + 41 * hash(id * 3);
      c.beginPath();
      c.moveTo(x * (1 - .00008 * y ** 2), y);
      c.quadraticCurveTo(x + .8 * Math.cos(id), (end + y) / 2, x * (1 - .00008 * end ** 2), end);
      c.lineWidth = .05 + .3 * hash(id * 61);
      c.strokeStyle = hash(id * 6) > .52 ? '#ffcb7b42' : '#2412137a';
      c.stroke();
    }
  }
  for (const [x, y] of [[-23, 11], [13, -30], [24, -5], [-13, 35]]) {
    for (let i = 3; i; i--) oval(c, x, y, i * .56, i * 1.7, '#3d190944');
  }
  const light = c.createLinearGradient(-36, 0, 36, 0);
  ['#e2c19764', '#ffc4753d', '#e8953d2c', '#24110a2c', '#06131b7c', '#4e8a9661']
    .forEach((color, i) => light.addColorStop(i / 5, color));
  c.fillStyle = light;
  c.fillRect(-40, -50, 80, 100);
  c.restore();
}

let oak: HTMLCanvasElement | undefined;
function staveTexture() {
  if (oak) return oak;
  oak = document.createElement('canvas');
  oak.width = 768;
  oak.height = 896;
  const c = oak.getContext('2d')!;
  c.scale(8, 8);
  c.translate(48, 105);
  drawWoodBarrel(c, 0, 0, 100, 0, 0, grain);
  for (const h of [-91, -69, -27, -11]) {
    for (const [y, color, thick] of [[-4.4, '#e8cda48a', .45], [2.8, '#120a0bb8', .85]] as const) {
      c.strokeStyle = color;
      c.lineWidth = thick;
      c.beginPath();
      c.moveTo(-34.7, h + y);
      c.quadraticCurveTo(0, h + y + 9.4, 34.7, h + y);
      c.stroke();
    }
    for (let i = -2; i <= 2; i++) {
      const y = h + 3 - i * i * .55;
      oval(c, i * 13, y, 1.03, 1.25, '#192122');
      oval(c, i * 13 - .12, y - .27, .79, .86, '#ad9264');
      oval(c, i * 13 - .35, y - .53, .48, .46, '#ffe8aa');
    }
  }
  // Plank joints across the foreshortened lid, chipped target paint and steel.
  c.save();
  c.beginPath();
  c.ellipse(0, -96, 27, 5, 0, 0, tau);
  c.clip();
  c.fillStyle = '#b27638';
  c.fillRect(-30, -103, 60, 14);
  for (let i = -3; i <= 3; i++) {
    c.fillStyle = '#331908ce';
    c.fillRect(i * 7.5, -102, .55, 14);
    c.fillStyle = '#f3c1778a';
    c.fillRect(i * 7.5 + .55, -102, .48, 14);
  }
  c.restore();
  c.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 2300; i++) {
    c.fillStyle = i % 4 ? '#15111c3d' : '#ffdf905e';
    c.fillRect(hash(i) * 78 - 39, -hash(i + 98) * 106, .1 + hash(i + 186) * .37, hash(i * 3) * 1.4);
  }
  c.globalCompositeOperation = 'source-over';
  return oak;
}

function splintered(c: Ink, t: number) {
  const body = staveTexture();
  // A jagged break crosses each joint. The upper tips spring away faster
  // than the pieces caught under the lower hoop. Keep their paint attached.
  const joints = [-39, -28, -17, -10, -2, 9, 18, 28, 39];
  for (let i = 0; i < joints.length - 1; i++) {
    const l = joints[i], r = joints[i + 1], x = (l + r) / 2;
    const side = Math.sign(x);
    const crack = -43 - hash(i + 5) * 24;
    for (const top of [true, false]) {
      const id = i + (top ? 8 : 0);
      const y = top ? (crack - 93) / 2 : crack / 2;
      const dx = side * (50 + 63 * hash(31 + id)) - 18;
      const vy = top ? -100 - hash(62 + id) * 80 : -24 - hash(42 + id) * 68;
      const height = Math.min(0, y + vy * t + 158 * t * t);
      c.save();
      c.translate(x + dx * t * (1.5 - .5 * t), height);
      c.rotate(side * (.8 + 3.9 * hash(id + 8)) * t * (id % 3 ? 1 : -1));
      c.scale(.74 + .26 * Math.cos(t * (3 + id)), 1);
      c.translate(-x, -y);
      c.beginPath();
      c.moveTo(l, crack);
      c.lineTo(x - 1, crack + 5);
      c.lineTo(x + .7, crack - 8);
      c.lineTo(r, crack + 3);
      c.lineTo(r, top ? -94 : 1);
      c.lineTo(l, top ? -94 : 1);
      c.closePath();
      c.clip();
      c.drawImage(body, -48, -105, 96, 112);
      c.globalCompositeOperation = 'source-atop';
      c.strokeStyle = '#e89949';
      c.lineWidth = .85;
      c.stroke();
      c.restore();
    }
  }
  c.save();
  c.translate(-65 * t, -96 - 128 * t + 142 * t ** 2);
  c.rotate(-3.8 * t);
  c.scale(1, 1 + 1.9 * Math.sin(t * 7) ** 2);
  c.beginPath();
  c.ellipse(0, 0, 33, 8, 0, 0, tau);
  c.clip();
  c.drawImage(body, -48, -9, 96, 112);
  c.restore();
  for (const sign of [-1, 1]) {
    c.save();
    c.translate(sign * t * 86, -50 + sign * 25 - t * 80 + t * t * 95);
    c.rotate(sign * t * 2.4);
    c.beginPath();
    c.ellipse(0, 0, 35, 6 + t * 15, 0, .3, 5.4);
    c.strokeStyle = '#172327';
    c.lineWidth = 5;
    c.stroke();
    c.strokeStyle = '#c4b592';
    c.lineWidth = 1;
    c.stroke();
    c.restore();
  }
}

export function drawFixedBarrel(c: Ink, base: BarrelView, frame?: BarrelFrame, reduced = false) {
  const { x, y, size } = base;
  c.save();
  c.translate(x, y);
  c.scale(size / 100, size / 100);
  const t = frame?.split ? frame.splitProgress : 0;
  const burst = !reduced && t > .09;
  const restore = burst ? clamp((t - .75) / .25) : 1;
  c.globalAlpha = .33 + .67 * restore;
  oval(c, 0, 0, 51, 10, '#000d1761');
  oval(c, 0, 0, 39, 7, '#030d17a8');
  oval(c, 0, 0, 32, 5, '#060809a8');
  c.globalAlpha = 1;
  if (burst) {
    c.save();
    c.globalAlpha = 1 - restore;
    splintered(c, (t - .09) / .91);
    c.restore();
  }
  c.globalAlpha = restore;
  if (frame?.recoil) {
    const q = frame.age / 280;
    const recoil = Math.sin(q * 2.6 * Math.PI) * (1 - q) ** 2;
    const shear = (frame.heavy ? .105 : .19) * recoil;
    c.transform(1, 0, shear, 1 - (frame.heavy ? .155 : .055) * recoil, 0, 0);
  }
  c.drawImage(staveTexture(), -48, -105, 96, 112);
  if (frame?.flash) {
    c.save();
    c.globalAlpha *= (reduced ? .24 : .88) * (1 - frame.age / 55);
    c.filter = 'brightness(0) invert(1)';
    c.drawImage(staveTexture(), -48, -105, 96, 112);
    c.restore();
  }
  if (frame?.split && !burst) {
    c.strokeStyle = '#2e1611';
    c.lineWidth = 1.5;
    c.stroke(new Path2D('M-12 -99L-6 -80L-10 -66L2 -45L-4 -16L-2 0M0 -48L19 -54L33 -71M-2 -38L-19 -32L-28 -23'));
  }
  c.restore();
}

function impactBurst(c: Ink, frame: BarrelFrame, reduced: boolean) {
  const { age, heavy } = frame;
  const t = age / (heavy ? 218 : 160);
  const r = (heavy ? 139 : 91) * (1 - (1 - t) ** 3);
  if (!reduced) {
    c.save();
    c.scale(1, .78);
    for (let i = 0; i < 18; i++) {
      const a = i * tau / 18;
      c.globalAlpha = (1 - t) ** 1.5 * (.8 + hash(i) * .2);
      c.strokeStyle = i % 2 ? '#ffdf9c' : '#fffde4';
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
  light.addColorStop(.32, '#ffb63ec4');
  light.addColorStop(1, '#ef541100');
  oval(c, 0, 0, radius, radius, light);
  c.scale(radius / 100, radius / 100);
  c.fillStyle = '#ffffe7';
  c.fill(new Path2D('M-108 48L-16 2L-40 -49L1 -16L25 -78L14 -10L94 -42L16 5L37 64L0 15L-21 40L-13 9Z'));
  c.restore();
}

function splinters(c: Ink, f: BarrelFrame) {
  const t = f.age / 1000;
  const force = f.heavy ? 1.25 : 1;
  for (let i = 1; i <= (f.heavy ? 32 : 19); i++) {
    const p = t / ((f.heavy ? .44 : .34) * (.54 + .46 * hash(38 + i)));
    if (p >= 1) continue;
    const angle = (f.heavy ? 2.1 : 3) + (hash(i) - .5) * 2.08 + (i % 5 === 0 ? Math.PI : 0);
    const speed = (207 + 660 * hash(i + 18)) * force;
    const dx = speed * Math.cos(angle), dy = speed * Math.sin(angle) - 354;
    const size = (1.8 + hash(i + 86) * 5.6) * force;
    c.save();
    c.translate(dx * t, dy * t + 958 * t * t);
    c.rotate(angle + (i % 2 ? -1 : 1) * p * (1 + hash(i * 47) * 7));
    c.scale(size, size * (.22 + .46 * hash(i * 12)));
    c.globalAlpha = clamp((1 - p) * 3.2);
    c.fillStyle = '#381c13';
    c.fill(new Path2D('M-1.6 0L.7 -1L1.3 .2L0 1Z'));
    c.fillStyle = i % 3 ? '#dc843b' : '#ffc25c';
    c.fill(new Path2D('M-1.6 0L.7 -1L1.2 -.1L0 .53Z'));
    c.fillStyle = '#fff1b4';
    c.fill(new Path2D('M-1.6 0L.7 -1L1 -.5Z'));
    c.restore();
  }
}

// In screen coordinates, after the hand but still in the world pass.
export function drawBarrelContact(c: Ink, at: BarrelView, frame: BarrelFrame, reduced: boolean) {
  if (!frame.hit || !(frame.wave || frame.power || frame.chips)) return;
  c.save();
  c.translate(at.x, at.y);
  c.scale(at.size, at.size);
  if (frame.wave) impactBurst(c, frame, reduced);
  if (frame.chips) splinters(c, frame);
  if (frame.power) {
    const p = frame.age / 470;
    const scale = reduced ? 1 : 1 + .24 * Math.sin(Math.PI * clamp(p * 5));
    c.translate(-62 - (reduced ? 0 : p * 50), -65 - (reduced ? 0 : Math.sqrt(p) * 81));
    c.scale(scale, scale);
    c.globalAlpha = clamp((1 - p) * 4);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.lineWidth = 6;
    c.strokeStyle = '#1f140e';
    c.fillStyle = frame.heavy ? '#ffca62' : '#fff0c9';
    c.font = 'italic 900 ' + (frame.heavy ? 49 : 38) + 'px Arial, sans-serif';
    const power = String(frame.hit.power);
    c.strokeText(power, 0, 0);
    c.fillText(power, 0, 0);
    c.font = 'bold 15px "Microsoft YaHei", sans-serif';
    const y = frame.heavy ? 32 : 27;
    c.lineWidth = 4;
    c.strokeText('威力', 0, y);
    c.fillText('威力', 0, y);
  }
  c.restore();
}
