export const CORRIDOR_CAMERA_SPEC = {
  fovDeg: 58,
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
  reach = 1.6,
) {
  // Transition from ground perspective to chest framing only at melee range.
  // Lateral positions remain in metres so camera motion cannot evade a strike.
  const near = 1.75;
  const blend = 0.75;
  const depth = distance >= near + blend
    ? distance
    : near + blend * Math.exp((distance - near - blend) / blend);
  const ground = projectTacticalGround(x, depth, width, height, crouch);
  const t = Math.max(0, Math.min(1, (3.15 - distance) / (3.15 - Math.min(2, reach))));
  const close = t*t*(3-2*t);
  const full = ground.scale * CORRIDOR_CAMERA_SPEC.humanH;
  const spriteHeight = full + close * height * 2.02;
  // Blend the chest once, then scale around it. Blending a scaled foot position
  // twice would lift the torso above the crosshair halfway through the approach.
  const chest = ground.y - full * .54;
  const target = height * (.49 - .16 * crouch);
  const y = chest + (target - chest) * close + spriteHeight * .54;
  return { ...ground, y, close, width: spriteHeight * (160 / 300), height: spriteHeight };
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

/** Advance the striking pose without changing reach, lock point or damage timing. */
export function strikeDepth(distance: number, progress: number, recovery = 0) {
  const strike = Math.max(0, Math.min(1, (progress - .72) / .28));
  return Math.max(1.2, distance - .24 * Math.max(strike ** 2, recovery));
}
