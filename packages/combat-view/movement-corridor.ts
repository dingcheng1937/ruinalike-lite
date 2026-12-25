import {
  BAY,
  HALF, RADIUS,
  targetAt,
  type CorridorMovement,
  type Crate,
} from '../combat-core/corridor-movement';
import { CORRIDOR_CAMERA_SPEC } from '../combat-space/tactical-projection';
import { SIZE, type movementSurfaces } from './movement-surfaces';

type TextureSet = ReturnType<typeof movementSurfaces>;
type Point = [number, number, number];
type Vertex = { x: number; y: number; z: number; u: number; v: number };
const { eyeY, ceilingH, fovDeg } = CORRIDOR_CAMERA_SPEC;
const NEAR = 0.04;

// Clip in camera space before projecting. This also handles a box right under the viewer.
function clip(vertices: Vertex[]) {
  const result: Vertex[] = [];
  let a = vertices[vertices.length - 1];
  for (const b of vertices) {
    if (a.z < NEAR !== b.z < NEAR) {
      const f = (NEAR - a.z) / (b.z - a.z);
      result.push({
        x: a.x + (b.x - a.x) * f,
        y: a.y + (b.y - a.y) * f,
        z: NEAR,
        u: a.u + (b.u - a.u) * f,
        v: a.v + (b.v - a.v) * f,
      });
    }
    if (b.z >= NEAR) result.push(b);
    a = b;
  }
  return result;
}

/** Canvas 2D, with perspective-correct texture coordinates across each visible scanline. */
export class MovementCorridor {
  private frame: ImageData;
  private buffer: Uint32Array;
  private context: CanvasRenderingContext2D;
  private surfaces: TextureSet;

  private theme?: import('./movement-surfaces').SurfaceTheme;
  constructor(context: CanvasRenderingContext2D, surfaces: TextureSet, theme?: import('./movement-surfaces').SurfaceTheme) {
    this.theme = theme;
    this.context = context;
    this.surfaces = surfaces;
    this.frame = context.createImageData(context.canvas.width, context.canvas.height);
    this.buffer = new Uint32Array(this.frame.data.buffer);
  }

  draw(
    p: CorridorMovement,
    boxes: Crate[],
    pulse: number,
    lens?: {
      x: number;
      y: number;
      focal: number;
      focalY: number;
      eye: number;
      onFace: (box: Crate, points: Vertex[]) => void;
    },
    rearView = false,
  ) {
    const { width, height } = this.frame;
    const focal =
      lens?.focal ??
      Math.min(height, width / 1.2) / (2 * Math.tan(((fovDeg + pulse * 4) * Math.PI) / 360));
    const room = p.room;
    const yaw = rearView ? Math.PI : (p.yaw * Math.PI) / 180;
    const pitch = ((rearView ? -7 : p.pitch) * Math.PI) / 180;
    const sy = Math.sin(yaw),
      cy = Math.cos(yaw),
      sp = Math.sin(pitch),
      cp = Math.cos(pitch);
    const view = ([x, y, z]: Point, u: number, v: number) => {
      x -= p.x;
      y -= lens?.eye ?? eyeY;
      // The rear monitor looks back from over the player's shoulder.
      z -= rearView ? p.z + 2.1 : p.z;
      const forward = x * sy + z * cy;
      return { x: x * cy - z * sy, y: forward * sp - y * cp, z: forward * cp + y * sp, u, v };
    };

    const [fr, fg, fb] = this.theme?.fog ?? [25, 32, 38];
    this.buffer.fill(0xff000000 | (fb << 16) | (fg << 8) | fr);
    let currentCrate: Crate | undefined;
    const face = (
      a: Point,
      b: Point,
      c: Point,
      d: Point,
      texture: Uint32Array[],
      light = 1,
      box?: Crate,
      opacity = 1,
    ) => {
      const texels = SIZE / (focal * Math.hypot(a[0] - b[0], a[2] - b[2]));
      const polygon = clip([view(a, 0, 0), view(b, SIZE, 0), view(c, SIZE, SIZE), view(d, 0, SIZE)]);
      if (polygon.length < 3) return;
      let top = height,
        bottom = 0;
      for (const v of polygon) {
        v.z = 1 / v.z;
        v.x = (lens?.x ?? width / 2) + v.x * focal * v.z;
        v.y = (lens?.y ?? height / 2) + v.y * (lens?.focalY ?? focal) * v.z;
        v.u *= v.z;
        v.v *= v.z;
        top = Math.min(top, v.y);
        bottom = Math.max(bottom, v.y);
      }
      if (
        currentCrate &&
        top < height &&
        bottom > 0 &&
        polygon.some((v) => v.x > 0) &&
        polygon.some((v) => v.x < width)
      ) {
        lens?.onFace(currentCrate, polygon);
      }
      for (let row = Math.max(0, Math.ceil(top - 0.5)); row < Math.min(height, bottom - 0.5); row++) {
        const y = row + 0.5;
        let l = Infinity,
          r = -Infinity,
          ul = 0,
          ur = 0,
          vl = 0,
          vr = 0,
          zl = 0,
          zr = 0;
        let prev = polygon[polygon.length - 1];
        for (const next of polygon) {
          if (prev.y > y !== next.y > y) {
            const f = (y - prev.y) / (next.y - prev.y);
            const x = prev.x + (next.x - prev.x) * f;
            const u = prev.u + (next.u - prev.u) * f;
            const v = prev.v + (next.v - prev.v) * f;
            const z = prev.z + (next.z - prev.z) * f;
            if (x < l) {
              l = x;
              ul = u;
              vl = v;
              zl = z;
            }
            if (x > r) {
              r = x;
              ur = u;
              vr = v;
              zr = z;
            }
          }
          prev = next;
        }
        const first = Math.max(0, Math.ceil(l - 0.5));
        const end = Math.min(width, Math.ceil(r - 0.5));
        if (first >= end) continue;
        const du = (ur - ul) / (r - l),
          dv = (vr - vl) / (r - l),
          dz = (zr - zl) / (r - l);
        const offset = first + 0.5 - l;
        let u = ul + offset * du,
          v = vl + offset * dv,
          z = zl + offset * dz;
        for (let col = first; col < end; col++, u += du, v += dv, z += dz) {
          const depth = 1 / z;
          const tx = Math.min(SIZE - 1, (u * depth) | 0),
            ty = Math.min(SIZE - 1, (v * depth) | 0);
          const footprint = depth * texels;
          const level =
            footprint < 1.6 ? 0 : footprint < 3.2 ? 1 : footprint < 6.4 ? 2 : footprint < 12.8 ? 3 : 4;
          const rgb = texture[level][(ty >> level) * (SIZE >> level) + (tx >> level)];
          const fade = Math.min(1, Math.max(0, (depth - 3) / 26));
          let intensity = light * (1 - fade);
          if (box) {
            // The floor's local UV coordinates also locate the contact shadow.
            const dx = Math.abs((tx / SIZE - 0.5) * 2 * HALF - box.x);
            const dzBox = Math.abs((1 - ty / SIZE) * BAY - (box.z - box.bay * BAY));
            const gap = Math.max(0, Math.max(dx, dzBox) - box.half);
            intensity *= Math.min(1, 0.18 + gap * 2.4);
          }
          let red = (rgb & 255) * intensity + fr * fade;
          let green = ((rgb >>> 8) & 255) * intensity + fg * fade;
          let blue = ((rgb >>> 16) & 255) * intensity + fb * fade;
          const index = row * width + col;
          if (texture === this.surfaces.enemy || texture === this.surfaces.shadow) {
            const alpha = ((rgb >>> 24) / 255) * opacity;
            if (!alpha) continue;
            const under = this.buffer[index];
            red = red * alpha + (under & 255) * (1 - alpha);
            green = green * alpha + ((under >>> 8) & 255) * (1 - alpha);
            blue = blue * alpha + ((under >>> 16) & 255) * (1 - alpha);
          }
          this.buffer[index] = 0xff000000 | (blue << 16) | (green << 8) | red;
        }
      }
    };

    const t = this.surfaces;
    const x = room?.halfWidth ?? HALF;
    const h = room?.ceilingH ?? ceilingH;
    const rear = p.backwardLimit - RADIUS;
    const section = (z: number, end: number, box?: Crate) => {
      face([-x, 0, end], [x, 0, end], [x, 0, z], [-x, 0, z], t.floor, 1, box);
      face([-x, h, end], [x, h, end], [x, h, z], [-x, h, z], t.ceiling);
      face([-x, h, z], [-x, h, end], [-x, 0, end], [-x, 0, z], t.left);
      face([x, h, z], [x, h, end], [x, 0, end], [x, 0, z], t.right);
    };
    if (room) {
      // Anchor repeated bays to the world, independent of the two crossing lines.
      const bay = Math.floor(p.z / BAY);
      for (let i = bay - 6; i <= bay + 6; i++) {
        const start = Math.max(i * BAY, rear);
        const end = (i + 1) * BAY;
        if (end > start) section(start, end);
      }
      if (this.theme && !p.cleared) {
        const far = room.forwardWall + 3;
        face([-x,h,far], [x,h,far], [x,0,far], [-x,0,far], t.gate('wall'));
      }
      if (p.rearSealed) {
        face([x, h, rear], [-x, h, rear], [-x, 0, rear], [x, 0, rear], t.gate('wall'), .78);
        face([1, 2.55, rear], [-1, 2.55, rear], [-1, 0, rear], [1, 0, rear], t.gate('sealed'));
      }
      const mark = (z: number, open: boolean) => {
        const strip = t.gate(open ? 'line' : 'lockedLine');
        const a = z - .14, b = z + .14;
        face([-x, 0, b], [x, 0, b], [x, 0, a], [-x, 0, a], strip);
        for (const edge of [-x, x]) {
          face([edge, h, a], [edge, h, b], [edge, 0, b], [edge, 0, a], strip);
        }
      };
      if (!p.rearSealed) mark(room.backwardLimit, true);
      mark(room.forwardWall, p.cleared);
      for (const box of boxes) {
        if (!p.solid(box)) continue;
        const size = box.half * 1.95;
        const l = box.x - size, r = box.x + size, a = box.z - size, b = box.z + size;
        face([l, 0, b], [r, 0, b], [r, 0, a], [l, 0, a], t.shadow);
      }
      if (room.crossPassageZ !== undefined) {
        for (const side of [-1, 1]) {
          const a = room.crossPassageZ + side * 1.45;
          const b = room.crossPassageZ - side * 1.45;
          const edge = x * side;
          face([edge, 3, a], [edge, 3, b], [edge, 0, b], [edge, 0, a], t.gate('cross'));
        }
      }
    } else {
      for (const box of boxes) {
        const z = box.bay * BAY;
        section(z, z + BAY, p.solid(box) ? box : undefined);
      }
    }
    for (const box of boxes) {
      if (rearView && box.z >= p.z) continue;
      if (!p.solid(box)) continue;
      // A target lies strictly between this box and the next one. Paint far to near
      // so the actual crate faces occlude it even when the player is looking sideways.
      const { x, z, height: h, half } = box;
      const { x: ex, z: ez } = targetAt(box);
      const opacity = Math.min(1, (ez - p.z - 0.22) / 0.55);
      if (opacity > 0 && t.shadow && t.enemy) {
        const body = CORRIDOR_CAMERA_SPEC.humanH;
        const w = body * 0.31;
        face(
          [ex - w, 0, ez + 0.32],
          [ex + w, 0, ez + 0.32],
          [ex + w, 0, ez - 0.32],
          [ex - w, 0, ez - 0.32],
          t.shadow,
          1,
          undefined,
          opacity,
        );
        face(
          [ex - w, body, ez],
          [ex + w, body, ez],
          [ex + w, 0, ez],
          [ex - w, 0, ez],
          t.enemy,
          1,
          undefined,
          opacity,
        );
      }
      currentCrate = box;
      const l = x - half,
        r = x + half,
        a = z - half,
        b = z + half;
      if (p.z < a) face([l, h, a], [r, h, a], [r, 0, a], [l, 0, a], t.front);
      if (p.z > b) face([r, h, b], [l, h, b], [l, 0, b], [r, 0, b], t.front);
      if (p.x < l) face([l, h, b], [l, h, a], [l, 0, a], [l, 0, b], t.front, 0.67);
      if (p.x > r) face([r, h, a], [r, h, b], [r, 0, b], [r, 0, a], t.front, 0.67);
      if ((lens?.eye ?? eyeY) > h) face([l, h, b], [r, h, b], [r, h, a], [l, h, a], t.lid);
    }
    this.context.putImageData(this.frame, 0, 0);
  }
}
