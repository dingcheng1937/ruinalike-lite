export const CORRIDOR_CAMERA_SPEC = {
  fovDeg: 58,
  impact: { strength: 1, maxRollDeg: 4.5, decayPerSecond: 1.5, light: .2, heavy: .5 },
  eyeY: 1.56,
  halfWidth: 2.3,
  ceilingH: 3.25,
  humanH: 1.82,
} as const;

export const TACTICAL_LANE_WIDTH = 1.45;
export const TACTICAL_CORRIDOR_EDGE = 2.3;

// Distances are in metres. Enemy staging and the renderer share the same room.
export const TACTICAL_ROOMS = {
  corridor: { edge: TACTICAL_CORRIDOR_EDGE, ceiling: 3.25, flank: 1.05, waitDepth: 3.2 },
  loading: { edge: 6.4, ceiling: 5.6, flank: 2.45, waitDepth: 7.4 },
  junction: { edge: 4.6, ceiling: 4.3, flank: 1.95, waitDepth: 5.4 },
} as const;
export type TacticalRoom = keyof typeof TACTICAL_ROOMS;

/** X uses metres relative to the camera; Z is distance from the fixed player in metres. */
export function projectTacticalGround(
  x: number,
  distance: number,
  width: number,
  height: number,
  crouch = 0,
  near = 1.2,
) {
  const focal = height / (2 * Math.tan((CORRIDOR_CAMERA_SPEC.fovDeg * Math.PI) / 360));
  const horizon = height * 0.43;
  const scale = focal / Math.max(near, distance);
  return {
    x: width / 2 + x * scale,
    y: horizon + (CORRIDOR_CAMERA_SPEC.eyeY - crouch * .47) * scale,
    scale,
    horizon,
  };
}

export function projectTacticalEnemy(
  x: number,
  distance: number,
  width: number,
  height: number,
  crouch = 0,
  near = 1.2,
) {
  const ground = projectTacticalGround(x, distance, width, height, crouch, near);
  const spriteHeight = ground.scale * CORRIDOR_CAMERA_SPEC.humanH;
  return { ...ground, width: spriteHeight * (160 / 300), height: spriteHeight };
}

/** A downward ray hits the floor only before it reaches a side or rear wall. */
export function roomSurface(
  x: number, y: number, width: number, height: number,
  room: TacticalRoom, position: number, crouch: number,
): 'floor' | 'wall' {
  const back = room === 'loading' ? 16 : room === 'junction' ? 13 : 24;
  const far = projectTacticalGround(0, back, width, height, crouch);
  if (y <= far.y) return 'wall';
  const scale = (y - far.horizon) / (CORRIDOR_CAMERA_SPEC.eyeY - crouch * .47);
  return Math.abs(position + (x - width / 2) / scale) < TACTICAL_ROOMS[room].edge ? 'floor' : 'wall';
}
