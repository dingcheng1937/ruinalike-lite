import type { Crate } from './corridor-movement.ts';

/** World metres. The original end positions now mark the rear and forward crossing lines. */
export interface CorridorRoomConfig {
  halfWidth: number;
  backwardLimit: number;
  forwardWall: number;
  ceilingH: number;
  /** In a fixed layout bay is a stable cover ID, independent of position. */
  covers: readonly Crate[];
  canEvacuate: boolean;
  crossPassageZ?: number;
}

export const RETREAT_MS = 5000;
export const LEAVE_MS = 3000;
export const PURSUIT_MS = 2000;
export const PURSUIT_LINGER_MS = 2000;

export const CORRIDOR_ROOMS = {
  narrow_corridor: {
    halfWidth: 1.8, backwardLimit: -3, forwardWall: 15, ceilingH: 2.8, canEvacuate: true,
    covers: [
      { bay: 0, x: -1.22, z: 3.2, half: 0.49, height: 1.08 },
      { bay: 1, x: 1.18, z: 7, half: 0.52, height: 1.25 },
    ],
  },
  wide_hall: {
    halfWidth: 5.4, backwardLimit: -6, forwardWall: 18, ceilingH: 5.4, canEvacuate: true,
    covers: [
      { bay: 0, x: -2.6, z: 3.8, half: 0.72, height: 1.18 },
      { bay: 1, x: 2.8, z: 4.3, half: 0.68, height: 1.35 },
      { bay: 2, x: -1.9, z: 9, half: 0.55, height: 1.05 },
    ],
  },
  junction: {
    halfWidth: 3.8, crossPassageZ: 5, backwardLimit: -4, forwardWall: 14, ceilingH: 4.1, canEvacuate: true,
    covers: [
      { bay: 0, x: 1.85, z: 3.3, half: 0.6, height: 1.2 },
      { bay: 1, x: -2.4, z: 7, half: 0.65, height: 1.3 },
      { bay: 2, x: -2, z: -1.8, half: 0.55, height: 1.15 },
    ],
  },
  sealed_room: {
    halfWidth: 2.65, backwardLimit: -1.8, forwardWall: 10, ceilingH: 3, canEvacuate: false,
    covers: [{ bay: 0, x: -1.7, z: 3.6, half: 0.62, height: 1.32 }],
  },
} satisfies Record<string, CorridorRoomConfig>;

export type CorridorRoomId = keyof typeof CORRIDOR_ROOMS;
