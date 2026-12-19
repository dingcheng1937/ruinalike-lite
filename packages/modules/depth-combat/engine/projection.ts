import type { DepthEnemyAnchor } from '../../../schema/combat.ts';
import type { EnemyScreenRect } from './config.ts';

export const VIEWPORT = {
  width: 960,
  height: 580,
  horizonY: 225,
  floorBottomY: 545,
} as const;

const rad = Math.PI / 180;

export function depthT(depth: number): number {
  return Math.pow(1 - Math.max(0, Math.min(100, depth)) / 100, 1.28);
}

export function perspectivePixels(depth: number): number {
  return (290 / Math.tan(31 * rad)) / (2.05 + Math.max(0, depth) * 0.1);
}

/** Ground line used by non-tactical rooms and the 3D corridor floor. */
export function groundAnchorY(depth: number): number {
  return 290 + 255 * depthT(depth);
}

/** Ground line used by tactical lanes with explicit world/camera X. */
export function tacticalGroundAnchorY(depth: number): number {
  return 290 + 1.62 * perspectivePixels(depth);
}

export function projectWorldX(worldX: number, cameraX: number, depth: number): number {
  return VIEWPORT.width * 0.5 + (worldX - cameraX) * perspectivePixels(depth);
}

export function focalPx(fovDeg: number): number {
  return VIEWPORT.height * 0.5 / Math.tan((fovDeg * rad) / 2);
}

export interface ShoulderCamera {
  yaw: number;
  pitch: number;
  zoom: number;
}

/** Reproject an upright billboard through the shared over-shoulder camera. */
export function shoulderProjectRect(rect: EnemyScreenRect, camera: ShoulderCamera): EnemyScreenRect {
  const focal = focalPx(62);
  const cx = VIEWPORT.width / 2;
  const cy = VIEWPORT.height / 2;
  const x = (rect.centerX - cx) / focal;
  const y = (rect.y + rect.h / 2 - cy) / focal;
  const z = Math.cos(camera.yaw) + x * Math.sin(camera.yaw);
  const scale = camera.zoom / Math.max(0.1, z * Math.cos(camera.pitch) + y * Math.sin(camera.pitch));
  const centerX = cx + focal * scale * (x * Math.cos(camera.yaw) - Math.sin(camera.yaw));
  const centerY = cy + focal * scale * (y * Math.cos(camera.pitch) - z * Math.sin(camera.pitch));
  const w = rect.w * scale;
  const h = rect.h * scale;
  return {
    ...rect,
    centerX,
    x: centerX - w / 2,
    y: centerY - h / 2,
    w,
    h,
    footY: centerY + h / 2,
    scale: rect.scale * scale,
  };
}

export interface CameraLocalRect {
  centerX: number;
  centerY: number;
  footY: number;
  widthPx: number;
  heightPx: number;
}

export interface CameraLocalPlacement {
  localX: number;
  localY: number;
  depth: number;
  focalPx: number;
  width: number;
  height: number;
  floorLocalY: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Convert a shared screen rect into camera-local billboard placement. */
export function screenRectToCameraLocal(
  rect: CameraLocalRect,
  engineDepth: number,
  anchor: DepthEnemyAnchor,
  camera: {
    height: number;
    fovDeg: number;
    zMax: number;
    corridorHalfWidth: number;
  },
): CameraLocalPlacement {
  const fpx = focalPx(camera.fovDeg);
  const halfW = VIEWPORT.width * 0.5;
  const halfH = VIEWPORT.height * 0.5;
  const clampedDepth = clamp(engineDepth, 0, 100);
  let depth = clamp((fpx * camera.height) / Math.max(0.001, 255 * depthT(clampedDepth)), 2.4, camera.zMax);

  if (anchor === 'CEILING') {
    const maxByHeight = (3.15 * fpx) / Math.max(1, halfH - rect.centerY);
    depth = Math.min(depth, Math.max(2.4, maxByHeight));
  } else if (anchor === 'LEFT_WALL' || anchor === 'RIGHT_WALL') {
    const maxByWidth = (camera.corridorHalfWidth - 0.15) * fpx / Math.max(1, Math.abs(rect.centerX - halfW));
    depth = Math.min(depth, Math.max(2.4, maxByWidth));
  }

  return {
    localX: ((rect.centerX - halfW) * depth) / fpx,
    localY: ((halfH - rect.centerY) * depth) / fpx,
    depth,
    focalPx: fpx,
    width: (rect.widthPx * depth) / fpx,
    height: (rect.heightPx * depth) / fpx,
    floorLocalY: ((halfH - rect.footY) * depth) / fpx,
  };
}
