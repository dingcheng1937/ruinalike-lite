export const CORRIDOR_CAMERA_SPEC = {
  fovDeg: 58,
  eyeY: 1.56,
  halfWidth: 2.3,
  ceilingH: 3.25,
  humanH: 1.82,
} as const;

export const TACTICAL_LANE_WIDTH = 1.45;
export const TACTICAL_CORRIDOR_EDGE = 1.58;

/** X uses lane units (-1, 0, +1); Z is distance from the fixed player in metres. */
export function projectTacticalGround(
  lane: number,
  distance: number,
  width: number,
  height: number,
) {
  const focal = height / (2 * Math.tan((CORRIDOR_CAMERA_SPEC.fovDeg * Math.PI) / 360));
  const horizon = height * 0.43;
  const scale = Math.min(
    (height * 0.47) / CORRIDOR_CAMERA_SPEC.eyeY,
    focal / Math.max(1.2, distance),
  );
  return {
    x: width / 2 + lane * TACTICAL_LANE_WIDTH * scale,
    y: horizon + CORRIDOR_CAMERA_SPEC.eyeY * scale,
    scale,
    horizon,
  };
}

export function projectTacticalEnemy(
  lane: number,
  distance: number,
  width: number,
  height: number,
) {
  const ground = projectTacticalGround(lane, distance, width, height);
  const spriteHeight = ground.scale * CORRIDOR_CAMERA_SPEC.humanH;
  return { ...ground, width: spriteHeight * (160 / 300), height: spriteHeight };
}
