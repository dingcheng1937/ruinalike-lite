import { CanvasTexture, LinearFilter } from 'three';
import type { Field } from './courses.ts';

// Paint in metres so the floor grid stays at 1 m in every room.
type Paint = CanvasRenderingContext2D;
const orange = '#ff6727';
const white = '#f6f6e9';
const dark = '#293339';

function texture(w: number, h: number, paint: (ctx: Paint) => void, density = 96) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(density, 2048 / Math.max(w, h));
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(canvas.width / w, canvas.height / h);
  paint(ctx);
  const map = new CanvasTexture(canvas);
  map.anisotropy = 8;
  map.magFilter = LinearFilter;
  return map;
}

function circle(c: Paint, x: number, y: number, radius: number) {
  c.beginPath();
  c.arc(x, y, radius, 0, 2 * Math.PI);
}

function lettering(c: Paint, words: string, x: number, y: number, size: number, color: string) {
  c.fillStyle = color;
  c.font = '900 ' + size * 100 + 'px Arial, sans-serif';
  c.save();
  c.translate(x, y);
  c.scale(.01, .01);
  c.fillText(words, 0, 0);
  c.restore();
}

function contact(c: Paint, x: number, y: number, w: number, h: number) {
  for (let i = 1; i <= 12; i++) {
    const pad = .005 * i * i;
    c.fillStyle = 'rgba(25,35,39,' + (.07 - .005 * i) + ')';
    c.fillRect(x - w / 2 - pad, y - h / 2 - pad, w + pad * 2, h + pad * 2);
  }
}

export function ground(field: Field, zone: number) {
  const { width: w, depth: d } = field;
  return texture(w, d, c => {
    c.fillStyle = '#a4a8a7';
    c.fillRect(0, 0, w, d);
    c.translate(w / 2, d / 2);
    for (let x = -w / 2; x < w / 2; x++) {
      for (let z = -d / 2; z < d / 2; z++) {
        c.fillStyle = (x * x + z * z) % 3 ? '#fff1' : '#00000004';
        c.fillRect(x, z, 1, 1);
        c.strokeStyle = '#34424c50';
        c.lineWidth = .009;
        c.strokeRect(x, z, 1, 1);
        c.fillStyle = '#273743aa';
        c.fillRect(x - .06, z - .009, .12, .018);
        c.fillRect(x - .009, z - .06, .018, .12);
      }
    }
    c.strokeStyle = white;
    c.lineWidth = .055;
    c.strokeRect(-w / 2 + .55, -d / 2 + .55, w - 1.1, d - 1.1);
    for (let i = 0; i < 4; i++) {
      const a = (i % 2 ? d : w) / 2, b = (i % 2 ? w : d) / 2;
      const g = c.createLinearGradient(0, -b, 0, -b + .9);
      g.addColorStop(0, '#15252ecc');
      g.addColorStop(.16, '#34495544');
      g.addColorStop(1, '#42566400');
      c.fillStyle = g;
      c.fillRect(-a, -b, a * 2, .9);
      c.rotate(Math.PI / 2);
    }
    if (zone === 1 || zone === 4) {
      const r = zone === 4 ? 2 : 4;
      c.lineWidth = .07;
      c.strokeStyle = zone === 4 ? orange : white;
      circle(c, 0, 0, r);
      c.stroke();
      c.strokeStyle = '#364149';
      c.lineWidth = .022;
      circle(c, 0, 0, r + .1);
      c.stroke();
      c.save();
      c.textAlign = 'center';
      for (let i = 0; i < 72; i++) {
        c.fillStyle = i % 9 ? dark : orange;
        c.fillRect(-.02, r + .1, .04, i % 9 ? .12 : .32);
        if (i % 9 === 0 && zone === 1) lettering(c, (540 - i * 5) % 360 + '°', 0, r + 1, .52, dark);
        c.rotate(-Math.PI / 36);
      }
      c.restore();
    }
    if (zone === 1 || zone === 2) {
      c.fillStyle = orange;
      for (let z = -d / 2 + 1; z < d / 2 - .8; z++) {
        c.fillStyle = orange;
        c.fillRect(-.04, z, .08, .55);
        if (zone === 2 && z % 2 === 0) lettering(c, -field.startZ - z + ' m', .28, z, .32, dark);
      }
      c.fillStyle = orange;
      c.fillRect(-.55, -.04, 1.1, .08);
    }
    for (const box of field.crates) contact(c, box.x, -box.z, box.w, box.d);
    for (const t of field.targets) {
      contact(c, t.x, -t.z, .36, .36);
      c.strokeStyle = white;
      c.lineWidth = .03;
      circle(c, t.x, -t.z, t.radius + .08);
      c.stroke();
    }
  });
}

export function cladding(length: number, height: number, zone: number, label: string) {
  return texture(length, height, c => {
    const g = c.createLinearGradient(0, 0, 0, height);
    g.addColorStop(0, '#788289');
    g.addColorStop(.16, '#e2e2dc');
    g.addColorStop(.78, '#d4d4cf');
    g.addColorStop(1, '#aeb4b2');
    c.fillStyle = g;
    c.fillRect(0, 0, length, height);
    const center = length / 2;
    const panel = length > 6 ? 3.35 : 2.1;
    const anchor = length > 6 ? center - panel - .65 : center - panel / 2;
    c.fillStyle = '#424d54';
    c.fillRect(0, height - 1.08, length, 1.08);
    c.fillStyle = orange;
    c.fillRect(0, height - 1.18, length, .072);
    c.fillRect(anchor, 0, panel, height);
    c.textAlign = 'center';
    lettering(c, '0' + zone, anchor + panel / 2, height * .62, panel * .72, white);
    if (length > 6) {
      c.textAlign = 'left';
      lettering(c, label, center + .05, height * .56, .52, dark);
      for (let i = 0; i < 3; i++) {
        c.fillStyle = dark;
        c.save();
        c.translate(center + .16 + i * .22, height * .56 + .18);
        c.transform(1, 0, -.45, 1, 0, 0);
        c.fillRect(0, 0, .13, .25);
        c.restore();
      }
      lettering(c, 'M O T I O N    /    L A B', center + .87, height * .56 + .39, .16, dark);
    }
    const count = Math.ceil(length / 2);
    const unit = length / count;
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < 3; j++) {
        const y = j * height / 3;
        c.strokeStyle = '#19273255';
        c.lineWidth = .012;
        c.strokeRect(i * unit, y, unit, height / 3);
        c.fillStyle = '#202d375f';
        for (const x of [.13, unit - .13]) {
          for (const dy of [.14, height / 3 - .14]) {
            circle(c, i * unit + x, y + dy, .023);
            c.fill();
          }
        }
      }
    }
    c.fillStyle = '#202831';
    c.fillRect(0, height - .16, length, .16);
  }, 142);
}

export function crateFace() {
  return texture(2, 2, c => {
    c.fillStyle = '#69747b';
    c.fillRect(0, 0, 2, 2);
    c.lineWidth = .036;
    c.strokeStyle = '#3a4954';
    c.strokeRect(.05, .05, 1.9, 1.9);
    c.fillStyle = orange;
    c.fillRect(0, .28, 2, .16);
    lettering(c, '+', .87, 1.12, .45, white);
    lettering(c, 'BOX   /   03', .14, 1.82, .1, white);
  }, 200);
}
