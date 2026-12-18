import { VIEWPORT } from '../engine/config.ts';
import type { DepthEnemyAnchor } from '../../../schema/combat.ts';

/**
 * Fixed first-person camera shared by the 3D corridor and the billboard
 * placement math. Kept pure so the headless unit tests can validate exact
 * screen-space alignment with the combat engine.
 */
export const CORRIDOR_CAMERA = {
  height: 1.62,
  fovDeg: 62,
  near: 0.1,
  far: 65,
  corridorHalfWidth: 2.6,
  ceilingHeight: 3.5,
  zMin: 3.0,
  zMax: 44,
} as const;

export interface BillboardScreenRect {
  centerX: number;
  centerY: number;
  footY: number;
  widthPx: number;
  heightPx: number;
}

export interface BillboardPlacement {
  /** Camera-local X (meters) */
  localX: number;
  /** Camera-local Y of the billboard center (meters) */
  localY: number;
  /** Distance in front of the camera (meters) */
  depth: number;
  /** Pixels per meter at this depth */
  focalPx: number;
  /** World/camera-local size (meters) */
  width: number;
  height: number;
  /** Camera-local Y of the floor point under the sprite */
  floorLocalY: number;
}

export function corridorFocalPx(): number {
  const halfFov = (CORRIDOR_CAMERA.fovDeg * Math.PI) / 360;
  return VIEWPORT.height * 0.5 / Math.tan(halfFov);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Convert an engine screen-space enemy rect into camera-local billboard
 * placement. When projected back with the corridor camera, the billboard
 * covers exactly the same screen rect used by hit detection and 2D overlays.
 */
export function computeBillboardPlacement(
  rect: BillboardScreenRect,
  engineDepth: number,
  anchor: DepthEnemyAnchor = 'FLOOR',
): BillboardPlacement {
  const fpx = corridorFocalPx();
  const halfW = VIEWPORT.width * 0.5;
  const halfH = VIEWPORT.height * 0.5;
  const clampedDepth = clamp(engineDepth, 0, 100);
  const t = Math.pow(1 - clampedDepth / 100, 1.28);
  // Mirrors the engine's ground line (footY = horizon + 255 * t) so floor
  // enemies always stand on the same floor line as the 3D corridor.
  let depth = clamp((fpx * CORRIDOR_CAMERA.height) / Math.max(0.001, 255 * t), 2.4, CORRIDOR_CAMERA.zMax);

  if (anchor === 'CEILING') {
    const maxByHeight = (3.15 * fpx) / Math.max(1, halfH - rect.centerY);
    depth = Math.min(depth, Math.max(2.4, maxByHeight));
  } else if (anchor === 'LEFT_WALL' || anchor === 'RIGHT_WALL') {
    const maxByWidth = (CORRIDOR_CAMERA.corridorHalfWidth - 0.15) * fpx / Math.max(1, Math.abs(rect.centerX - halfW));
    depth = Math.min(depth, Math.max(2.4, maxByWidth));
  } else {
    // Keep far floor enemies inside practical light range; the sprite is still
    // screen-locked because its world size is derived from the same depth.
    depth = Math.min(depth, CORRIDOR_CAMERA.zMax);
  }

  const localX = ((rect.centerX - halfW) * depth) / fpx;
  const localY = ((halfH - rect.centerY) * depth) / fpx;
  const floorLocalY = ((halfH - rect.footY) * depth) / fpx;

  return {
    localX,
    localY,
    depth,
    focalPx: fpx,
    width: (rect.widthPx * depth) / fpx,
    height: (rect.heightPx * depth) / fpx,
    floorLocalY,
  };
}

/** Project a camera-local point back to logical 960x580 screen coordinates. */
export function projectCameraLocalToScreen(
  localX: number,
  localY: number,
  depth: number,
): { x: number; y: number } {
  const fpx = corridorFocalPx();
  return {
    x: VIEWPORT.width * 0.5 + (localX / depth) * fpx,
    y: VIEWPORT.height * 0.5 - (localY / depth) * fpx,
  };
}
