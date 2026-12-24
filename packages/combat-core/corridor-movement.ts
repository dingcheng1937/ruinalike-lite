import { CORRIDOR_CAMERA_SPEC } from '../combat-space/tactical-projection.ts';
import type { CorridorRoomConfig } from './corridor-rooms.ts';

export const BAY = 6;
export const HALF = CORRIDOR_CAMERA_SPEC.halfWidth;
export const RADIUS = 0.22;
export const WALK_SPEED = 2.25;
export const SLIDE_SPEED = WALK_SPEED / 2;
export const DODGE = { distance: 1.05, duration: 0.2, cooldown: 0.51 } as const;
const EPS = 1e-9;

const directions = {
  KeyW: [0, 1],
  KeyS: [0, -1],
  KeyA: [-1, 0],
  KeyD: [1, 0],
} as const;
type Direction = keyof typeof directions;
const clockwise: readonly Direction[] = ['KeyW', 'KeyD', 'KeyS', 'KeyA'];

/** Positive turns map physical keys to corridor axes. Negate for HUD cues. */
export function rotateDirection(key: Direction, turns: number): Direction {
  return clockwise[(clockwise.indexOf(key) + turns + 4) % 4];
}

const clamp = (x: number, limit: number) => Math.max(-limit, Math.min(limit, x));
const NORMAL_YAW = 42;
const WIDE_YAW = 90;
// Keep the extremes reachable at the last addressable pixel on either side.
const WIDE_EDGE = .485;

export function raisedCorridorYaw(x: number, origin: { x: number; yaw: number }) {
  // Leave the middle free for precise aiming. Only additional outward motion
  // since raising the weapon turns the camera, never time spent near an edge.
  const side = x < .5 ? -1 : 1;
  const start = Math.max(.34, side * (origin.x - .5));
  const travel = Math.max(0, side * (x - .5) - start);
  const turn = Math.min(1, travel / Math.max(.01, WIDE_EDGE - start));
  return origin.yaw + (side * WIDE_YAW - origin.yaw) * turn ** 2;
}

/** World metres. One box strictly inside each bay leaves both ends clear for crossing. */
export function crateAt(seed: number, bay: number) {
  let state = (seed ^ Math.imul(bay + 1, 0x9e3779b9)) >>> 0;
  function random() {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  const half = bay === 0 ? 0.51 : 0.48 + random() * 0.29;
  return {
    bay,
    half,
    x: (random() * 2 - 1) * (bay === 0 ? 0.09 : HALF - half - 0.08),
    z: bay * BAY + (bay === 0 ? 4 : 2.4) + random() * 1.1,
    height: bay === 0 ? 1.15 : 0.87 + random() * 0.56,
  };
}
export type Crate = ReturnType<typeof crateAt>;

/** Non-solid targets stand in the clear strip beyond each crate, before the next one. */
export function targetAt(box: Crate) {
  const side = box.x < 0 ? -1 : 1;
  return {
    bay: box.bay,
    x: box.bay === 0 ? side * 1.28 : clamp(box.x * 1.25, HALF - 0.6),
    z: box.z + box.half + 0.85,
  };
}

export function nearbyBoxes(seed: number, z: number) {
  const bay = Math.floor(z / BAY);
  // Include the extra rear bay when a target stands beyond its bay boundary.
  return Array.from({ length: 9 }, (_, i) => crateAt(seed, bay + 6 - i));
}

export function movementSnapshot(player: CorridorMovement) {
  const { x, z, yaw, pitch, controlTurn, cooldown, pulse, lastDodge, blocked, sliding } = player;
  return { x, z, yaw, pitch, controlTurn, cooldown, pulse, lastDodge, blocked, sliding, dodge: player.dodging } as const;
}

export class CorridorMovement {
  readonly seed: number;
  readonly room?: CorridorRoomConfig;
  readonly limit: number;
  cleared = false;
  rearBlocked = false;
  x = 0;
  z = 0;
  yaw = 0;
  turnControlsWithView = false;
  pitch = -7;
  private relativePitch = -7;
  cooldown = 0;
  blocked = false;
  sliding: Direction | null = null;
  lastDodge: Direction | null = null;
  private held = new Set<string>();
  private dash: Direction | null = null;
  private remaining = 0;

  constructor(seed: number, room?: CorridorRoomConfig) {
    this.seed = seed;
    this.room = room;
    this.limit = (room?.halfWidth ?? HALF) - RADIUS;
  }

  get rearSealed() {
    return !!this.room && !this.room.canEvacuate && !this.cleared;
  }

  get backwardLimit() {
    return this.room && this.rearSealed ? this.room.backwardLimit : -Infinity;
  }

  get exitSide() {
    if (!this.room) return null;
    if (!this.rearSealed && this.z < this.room.backwardLimit) return 'rear';
    if (this.cleared && this.z > this.room.forwardWall) return 'front';
    return null;
  }

  get controlTurn() {
    if (!this.turnControlsWithView) return 0;
    return this.yaw > 45 ? 1 : this.yaw < -45 ? -1 : 0;
  }

  get direction(): Direction | undefined {
    let last: Direction | undefined;
    for (const code of this.held) if (Object.hasOwn(directions, code)) last = code as Direction;
    // Resolve held keys on each step. A dash already captured its corridor direction at launch.
    return last && this.controlTurn ? rotateDirection(last, this.controlTurn) : last;
  }

  get dodging() {
    return this.dash;
  }

  get dashRemaining() {
    return this.dash ? this.remaining : 0;
  }

  get pulse() {
    return this.lastDodge ? Math.max(0, 1 - (DODGE.cooldown - this.cooldown) / 0.26) : 0;
  }

  boxAt(bay: number) {
    if (this.room) {
      const cover = this.room.covers.find(b => b.bay === bay);
      if (!cover) throw new RangeError('Unknown fixed cover ' + bay);
      return cover;
    }
    return crateAt(this.seed, bay);
  }

  lookAtPointer(x: number, y: number, wideLook = false) {
    const axis = (n: number) => (Math.sign(n) * Math.max(0, Math.abs(n) - 0.05)) / 0.95;
    const horizontal = (x - .5) / (wideLook ? WIDE_EDGE : .5);
    this.look(axis(horizontal), axis(y * 2 - 1), wideLook);
  }

  lookRelative(dx: number, dy: number, degreesPerPixel: number) {
    this.yaw = clamp(this.yaw + dx * degreesPerPixel, WIDE_YAW);
    // The view may lift the camera behind cover. Never integrate that lift into mouse input.
    this.relativePitch = Math.max(-42, Math.min(28, this.relativePitch - dy * degreesPerPixel));
    this.pitch = this.relativePitch;
  }

  private get combo() {
    return !!this.direction && (this.held.has('ShiftLeft') || this.held.has('ShiftRight'));
  }

  key(code: string, down: boolean) {
    if (!Object.hasOwn(directions, code) && code !== 'ShiftLeft' && code !== 'ShiftRight') return false;
    const before = this.combo;
    if (down) this.held.add(code);
    else this.held.delete(code);
    if (!before && this.combo && this.cooldown <= 0) {
      this.dash = this.direction!;
      this.lastDodge = this.dash;
      this.remaining = DODGE.duration;
      this.cooldown = DODGE.cooldown;
    }
    return true;
  }

  release() {
    this.rearBlocked = false;
    this.held.clear();
    this.dash = null;
    this.remaining = 0;
    this.blocked = false;
    this.sliding = null;
    this.lastDodge = null;
  }

  look(horizontal: number, vertical: number, wideLook = false) {
    const h = clamp(horizontal, 1);
    // The cubic term adds the extra range gradually without doubling central sensitivity.
    this.yaw = NORMAL_YAW * h + (wideLook ? (WIDE_YAW - NORMAL_YAW) * h ** 3 : 0);
    this.pitch = -7 - clamp(vertical, 1) * 35;
  }

  protected forwardLimit = Infinity;
  protected allowSlide = true;
  solid(_box: Crate) { return true; }

  step(seconds: number) {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    this.rearBlocked = false;
    this.cooldown = this.cooldown - seconds < EPS ? 0 : this.cooldown - seconds;
    this.blocked = false;
    this.sliding = null;
    if (this.dash) {
      const dt = Math.min(seconds, this.remaining);
      const hit = this.sweep(this.dash, dt, DODGE.distance / DODGE.duration);
      this.remaining -= hit.elapsed;
      if (this.remaining < EPS || this.blocked) this.dash = null;
      seconds -= hit.elapsed;
    }
    const walk = this.direction;
    if (!walk || this.dash) return;

    // A frame can include approach, contact, half-speed slide and normal walking.
    while (seconds > EPS) {
      const { elapsed, box } = this.sweep(walk, seconds, WALK_SPEED);
      if (!box || !this.allowSlide) break;
      seconds -= elapsed;
      const cross = directions[walk][0] ? 'z' : 'x';
      const extent = box.half + RADIUS;
      const low = box[cross] - extent,
        high = box[cross] + extent;
      let positive = this[cross] >= box[cross];
      if (cross === 'x') {
        if (low < -this.limit) positive = true;
        if (high > this.limit) positive = false;
      } else if (this.room) {
        if (low < this.backwardLimit) positive = true;
        if (high > this.forwardLimit) positive = false;
      }
      const corner = positive ? high : low;
      if (cross === 'z' && (corner > this.forwardLimit || corner < this.backwardLimit)) break;
      if (cross === 'x' && Math.abs(corner) > this.limit) break;
      const time = Math.abs(corner - this[cross]) / SLIDE_SPEED;
      const slide = cross === 'x' ? (positive ? 'KeyD' : 'KeyA') : positive ? 'KeyW' : 'KeyS';
      // Fixed boxes can share a bay, so the tangent may hit another obstacle.
      if (this.room) {
        this.sweep(slide, Math.min(time, seconds), SLIDE_SPEED);
        if (this.blocked) break;
      }
      if (seconds + EPS < time) {
        if (!this.room) this[cross] += (positive ? 1 : -1) * seconds * SLIDE_SPEED;
        this.sliding = slide;
        this.blocked = false;
        break;
      }
      this[cross] = corner;
      this.blocked = false;
      seconds -= time;
    }
  }

  // Sweep one axis against expanded boxes. At contact the other axis stays free.
  private sweep(dir: Direction, seconds: number, speed: number) {
    const [dx, dz] = directions[dir];
    const axis = dx ? 'x' : 'z';
    const cross = dx ? 'z' : 'x';
    const sign = dx || dz;
    const start = this[axis];
    const goal = start + sign * seconds * speed;
    let end = dx ? clamp(goal, this.limit) : Math.max(this.backwardLimit, Math.min(goal, this.forwardLimit));
    let contact: Crate | undefined;
    const first = Math.floor(this.z / BAY);
    const last = dx ? first : Math.floor(end / BAY);
    const count = this.room?.covers.length ?? Math.abs(last - first) + 1;
    for (let i = 0; i < count; i++) {
      const box = this.room ? this.room.covers[i] : this.boxAt(first + i * sign);
      const extent = box.half + RADIUS;
      if (this.solid(box) && Math.abs(this[cross] - box[cross]) < extent - EPS) {
        const face = box[axis] - sign * extent;
        if ((face - start) * sign >= -EPS && (end - face) * sign >= -EPS) {
          end = face;
          contact = box;
          if (!this.room) break;
        }
      }
    }
    this[axis] = end;
    if (dz < 0 && end === this.backwardLimit) this.rearBlocked = true;
    this.blocked = !!contact || end !== goal || (dz < 0 && this.rearBlocked);
    return { elapsed: this.blocked ? Math.abs(end - start) / speed : seconds, box: contact };
  }
}
