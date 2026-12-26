import type { Field } from './courses.ts';
import type { Point } from './motion.ts';

export function drawMap(canvas: HTMLCanvasElement, field: Field, p: Point, yaw: number, path: Point[]) {
  const c = canvas.getContext('2d')!;
  const size = canvas.width;
  c.clearRect(0, 0, size, size);
  c.save();
  c.translate(size / 2, size / 2);
  const scale = (size - 48) / Math.max(field.width, field.depth);
  const w = field.width * scale, d = field.depth * scale;
  c.fillStyle = '#283338';
  c.fillRect(-w / 2, -d / 2, w, d);
  c.strokeStyle = '#91a1aa';
  c.lineWidth = 2;
  c.strokeRect(-w / 2, -d / 2, w, d);
  c.save();
  c.beginPath();
  c.rect(-w / 2, -d / 2, w, d);
  c.clip();
  c.fillStyle = '#ffffff14';
  for (let n = -16; n <= 16; n += 2) {
    c.fillRect(n * scale, -d / 2, 1, d);
    c.fillRect(-w / 2, n * scale, w, 1);
  }
  const x = p.x * scale, y = -p.z * scale;
  c.fillStyle = '#ff8a4929';
  c.beginPath();
  c.moveTo(x, y);
  c.arc(x, y, 98, yaw - Math.PI / 2 - .68, yaw - Math.PI / 2 + .68);
  c.fill();
  c.fillStyle = '#93a1a5';
  for (const b of field.crates) {
    c.fillRect((b.x - b.w / 2) * scale, (-b.z - b.d / 2) * scale, b.w * scale, b.d * scale);
  }
  for (const t of field.targets) {
    c.beginPath();
    c.arc(t.x * scale, -t.z * scale, Math.max(6, t.radius * scale), 0, 2 * Math.PI);
    c.fillStyle = '#edf4f8';
    c.fill();
    if (field.targets.length === 1) {
      c.beginPath();
      c.arc(0, 0, 2 * scale, 0, 2 * Math.PI);
      c.strokeStyle = '#e2e7e883';
      c.stroke();
    }
  }
  c.strokeStyle = '#ff8547';
  c.lineWidth = 4;
  c.beginPath();
  for (const q of path) c.lineTo(q.x * scale, -q.z * scale);
  c.lineTo(x, y);
  c.stroke();
  c.restore();
  c.translate(x, y);
  c.rotate(yaw);
  c.beginPath();
  c.moveTo(0, -15);
  c.lineTo(10, 10);
  c.lineTo(0, 6);
  c.lineTo(-10, 10);
  c.closePath();
  c.strokeStyle = '#fffbec';
  c.fillStyle = '#ff5c18';
  c.stroke();
  c.fill();
  c.restore();
}
