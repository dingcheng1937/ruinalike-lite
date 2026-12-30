import { CORRIDOR_CAMERA_SPEC } from '../../../../combat-space/tactical-projection';
import { MovementCorridor } from '../../../../combat-view/movement-corridor';
import { movementSurfaces, type SurfaceTheme } from '../../../../combat-view/movement-surfaces';
import type { TacticalCorridorTextures } from '../../../../combat-view/tactical-corridor';
import type { DrillCorridor } from '../../engine/drill-corridor';
import type { FpsCamera, FpsViewport } from '../../engine/fps-ballistics';

const focal = 360 / Math.tan((CORRIDOR_CAMERA_SPEC.fovDeg * Math.PI) / 360);

// Undo the camera rotation at the struck depth once. Flecks then stay in
// the room if the player turns away or the victim recoils into a new cel.
export function captureContact(p: DrillCorridor, x: number, y: number, depth: number, crouch: number) {
  const yaw = p.yaw * Math.PI / 180, pitch = p.pitch * Math.PI / 180;
  const dx = (x - 640) / focal, dy = (y - 360) / focal;
  const forward = Math.cos(pitch) + dy * Math.sin(pitch);
  const scale = depth / Math.max(.1, forward * Math.cos(yaw) - dx * Math.sin(yaw));
  return {
    x: p.x + (dx * Math.cos(yaw) + forward * Math.sin(yaw)) * scale,
    y: CORRIDOR_CAMERA_SPEC.eyeY - .47 * crouch - (dy * Math.cos(pitch) - Math.sin(pitch)) * scale,
    z: p.z + depth,
  };
}

export function projectContact(p: DrillCorridor, point: { x: number; y: number; z: number }, crouch: number) {
  if (point.z - p.z < .12) return;
  const scale = focal / (point.z - p.z);
  const dy = CORRIDOR_CAMERA_SPEC.eyeY - .47 * crouch - point.y;
  return rotateAnchor(p, 640 + (point.x - p.x) * scale, 720 * .43 + dy * scale);
}

// Rotate the existing sprite anchor about the same optical centre as the corridor.
// Preserve the near-melee chest framing and sprite masks used by the part drills.
export function rotateAnchor(p: Pick<DrillCorridor, 'yaw' | 'pitch'>, x: number, y: number) {
  const yaw = (p.yaw * Math.PI) / 180;
  const pitch = (p.pitch * Math.PI) / 180;
  const dx = (x - 640) / focal,
    dy = (y - 720 * 0.43) / focal;
  const forward = dx * Math.sin(yaw) + Math.cos(yaw);
  const z = forward * Math.cos(pitch) - dy * Math.sin(pitch);
  const scale = 1 / Math.max(0.12, z);
  return {
    x: 640 + (dx * Math.cos(yaw) - Math.sin(yaw)) * focal * scale,
    y: 360 + (forward * Math.sin(pitch) + dy * Math.cos(pitch)) * focal * scale,
    scale,
  };
}

// Keep the last rendered cover polygons in the same world-pixel space as the hit masks.
const scenes = new WeakMap<DrillCorridor, DrillView>();
export function sceneFor(p?: DrillCorridor) {
  return p && scenes.get(p);
}

export class DrillView {
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private scene: MovementCorridor;
  private readonly theme?: SurfaceTheme;
  private rear?: MovementCorridor;
  private readonly surfaces: ReturnType<typeof movementSurfaces>;
  private cache = '';
  private cover: { bay: number; depth: number; path: Path2D; outside: Path2D }[] = [];

  constructor(textures: TacticalCorridorTextures, theme?: SurfaceTheme, height = 540, readonly industrial = false) {
    this.canvas.width = Math.round(height * 16 / 9);
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d', { alpha: false })!;
    this.theme = theme;
    this.surfaces = movementSurfaces(textures, theme, industrial);
    this.scene = new MovementCorridor(this.ctx, this.surfaces, theme);
  }

  resize(height: number) {
    if (height === this.canvas.height) return;
    this.canvas.width = Math.round(height * 16 / 9);
    this.canvas.height = height;
    this.scene = new MovementCorridor(this.ctx, this.surfaces, this.theme);
    this.cache = '';
  }

  draw(
    ctx: CanvasRenderingContext2D,
    p: DrillCorridor,
    crouch: number,
    vp: FpsViewport,
    cam: FpsCamera,
  ) {
    scenes.set(p, this);
    const scale = vp.baseScale * cam.zoom;
    const w = vp.width / scale,
      h = vp.height / scale;
    const left = cam.camX - w / 2,
      top = cam.camY - h / 2;
    const sx = this.canvas.width / w,
      sy = this.canvas.height / h;
    const key = [p.room?.halfWidth, p.room?.forwardWall, p.cleared, p.seed, p.revision, p.x, p.z, p.yaw, p.pitch, crouch, w, h, left, top].join('/');
    if (key !== this.cache) {
      this.cache = key;
      this.cover = [];
      this.scene.draw(p, p.yard ? p.bays.filter(b=>!p.yard?.barrels.has(b.bay)) : p.bays, 0, {
        x: (640 - left) * sx,
        y: (360 - top) * sy,
        focal: focal * sx,
        focalY: focal * sy,
        eye: CORRIDOR_CAMERA_SPEC.eyeY - 0.47 * crouch,
        onFace: (box, points) => {
          const path = new Path2D();
          for (const point of points) path.lineTo(left + point.x / sx, top + point.y / sy);
          path.closePath();
          const outside = new Path2D(path);
          outside.rect(left - 1, top - 1, w + 2, h + 2);
          this.cover.push({ bay: box.bay, depth: box.z - box.half - p.z, path, outside });
        },
      });
    }
    ctx.drawImage(this.canvas, left, top, w, h);
    for (const f of this.cover) {
      const hp = p.integrity(f.bay);
      if (hp >= 100) continue;
      ctx.save();
      ctx.clip(f.path);
      const b = p.boxAt(f.bay);
      const z = Math.max(0.2, b.z - b.half - p.z);
      const pt = rotateAnchor(
        p,
        640 + ((b.x - p.x) * focal) / z,
        720 * 0.43 + ((1.56 - 0.47 * crouch - b.height * 0.77) * focal) / z,
      );
      ctx.translate(pt.x, pt.y);
      ctx.scale((focal * pt.scale) / z, (focal * pt.scale) / z);
      ctx.lineWidth = 0.006;
      ctx.strokeStyle = '#241713';
      ctx.fillStyle = '#342421';
      ctx.beginPath();
      ctx.arc(0, 0, 0.045, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < (hp < 50 ? 8 : 4); i++) {
        ctx.rotate(2.38);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0.09, 0.07);
        ctx.lineTo(0.18, 0.045);
        ctx.lineTo(0.18 + (100 - hp) * 0.004, 0.14);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (p.debris) {
      const { box: b, age } = p.debris;
      const z = Math.max(0.28, b.z - b.half - p.z);
      const origin = rotateAnchor(
        p,
        640 + ((b.x - p.x) * focal) / z,
        720 * 0.43 + ((1.56 - 0.47 * crouch - b.height * 0.6) * focal) / z,
      );
      ctx.save();
      ctx.translate(origin.x, origin.y);
      ctx.scale((focal * origin.scale) / z, (focal * origin.scale) / z);
      ctx.globalAlpha = Math.max(0, 1 - age / 0.38);
      for (let i = 0; i < (p.solid(b) ? 12 : 36); i++) {
        ctx.save();
        ctx.translate(Math.sin(i * 9) * age * 1.9, age * (age * 6 - 1 + Math.cos(i * 3.4) * 1.8));
        ctx.rotate(i + age * 15);
        ctx.fillStyle = i % 2 ? '#d9b588' : '#866043';
        ctx.fillRect(-0.01, -0.013, 0.025, i % 3 ? 0.05 : 0.12);
        ctx.restore();
      }
      ctx.restore();
    }
  }

  private rearCanvas?: HTMLCanvasElement;
  private rearKey = '';
  drawRear(p: DrillCorridor, canvas: HTMLCanvasElement) {
    if (this.rearCanvas !== canvas || !this.rear) {
      this.rearCanvas = canvas;
      this.rear = new MovementCorridor(canvas.getContext('2d', { alpha: false })!, this.surfaces);
      this.rearKey = '';
    }
    const key = [p.cleared, p.revision, p.x, p.z].join('/');
    if (key === this.rearKey) return;
    this.rearKey = key;
    this.rear.draw(p, p.bays.filter(b=>!p.yard?.barrels.has(b.bay)).reverse(), 0, undefined, true);
  }

  drawScale(ctx: CanvasRenderingContext2D, p:DrillCorridor, crouch:number) {
    const eye = CORRIDOR_CAMERA_SPEC.eyeY-.47*crouch;
    for (let z=12;z>=-2;z--) {
      const d=z-p.z;
      if (d<.5) continue;
      const point=(x:number)=>rotateAnchor(p,640+(x-p.x)*focal/d,720*.43+eye*focal/d);
      const left=point(-1), right=point(1);
      ctx.save();
      this.clip(ctx,d);
      ctx.strokeStyle='#ebca80aa';
      ctx.lineWidth= Math.max(1,6/d);
      ctx.beginPath();ctx.moveTo(left.x,left.y);ctx.lineTo(right.x,right.y);ctx.stroke();
      ctx.fillStyle='#ffe2a3';
      ctx.font='bold '+Math.max(10,130/d*left.scale)+'px monospace';
      ctx.textAlign='right';
      ctx.fillText(z+' m',left.x-6,left.y);
      ctx.restore();
    }
  }

  drawFront(ctx: CanvasRenderingContext2D, p: DrillCorridor, crouch: number, distance: number) {
    // Use the same floor projection and foreground crate masks as the enemy feet.
    const edge = (side: number) => rotateAnchor(
      p, 640 + (side * (p.room?.halfWidth ?? CORRIDOR_CAMERA_SPEC.halfWidth) - p.x) * focal / distance,
      720 * .43 + (CORRIDOR_CAMERA_SPEC.eyeY - .47 * crouch) * focal / distance,
    );
    const left = edge(-1), right = edge(1);
    ctx.save();
    this.clip(ctx, distance);
    ctx.beginPath();
    ctx.moveTo(left.x, left.y);
    ctx.lineTo(right.x, right.y);
    ctx.lineWidth = Math.max(1.8, Math.min(5, 12 / distance)) + 2 * p.frontFlash;
    ctx.shadowColor = '#ff1010';
    ctx.shadowBlur = 6 + 10 * p.frontFlash;
    ctx.strokeStyle = p.frontFlash > .5 ? '#ffb5a2' : '#ff3934';
    ctx.stroke();
    ctx.restore();
  }

  boxAt(x: number, y: number) {
    for (let i = this.cover.length - 1; i >= 0; i--) {
      const face = this.cover[i];
      if (this.ctx.isPointInPath(face.path, x, y)) return face.bay;
    }
    return undefined;
  }

  covers(x: number, y: number, distance: number) {
    return this.cover.some(
      (face) => face.depth < distance && this.ctx.isPointInPath(face.path, x, y),
    );
  }

  clip(ctx: CanvasRenderingContext2D, distance: number) {
    for (const face of this.cover) if (face.depth < distance) ctx.clip(face.outside, 'evenodd');
  }
}
