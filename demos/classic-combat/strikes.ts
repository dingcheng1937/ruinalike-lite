import type { Box, Point, Target } from '../classic-fps/motion.ts';

export type Pos = Point & { y: number };
export type Aim = Point & { yaw: number; pitch: number };
export type Arena = { boxes: readonly Box[]; targets: readonly Target[] };
export type Hit = { index: number; point: Pos; distance: number; head: boolean };

const HEIGHT = 1.82;
const EYE = 1.56;
const HEAD = 1.5;
const CEILING = 5;
const EPS = 1e-9;

export function direction(yaw: number, pitch: number): Pos {
  const horizontal = Math.cos(pitch);
  return { x: Math.sin(yaw) * horizontal, y: Math.sin(pitch), z: Math.cos(yaw) * horizontal };
}

function along(origin: Pos, dir: Pos, distance: number): Pos {
  return {
    x: origin.x + distance * dir.x,
    y: origin.y + distance * dir.y,
    z: origin.z + distance * dir.z,
  };
}

// Intersect the ray with each slab. A ray leaving or following the face
// where a projectile exploded must still reach targets on that side.
function boxEntry(origin: Pos, dir: Pos, box: Box, height: number): number {
  let enter = 0, exit = Infinity;
  function slab(pos: number, speed: number, min: number, max: number) {
    if (Math.abs(speed) < EPS) return pos > min + EPS && pos < max - EPS;
    const a = (min - pos) / speed, b = (max - pos) / speed;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    return exit > EPS && enter <= exit;
  }
  return slab(origin.x, dir.x, box.x - box.w / 2, box.x + box.w / 2) &&
    slab(origin.z, dir.z, box.z - box.d / 2, box.z + box.d / 2) &&
    slab(origin.y, dir.y, 0, height) ? enter : Infinity;
}

function environment(arena: Arena, origin: Pos, dir: Pos) {
  let distance = dir.y < -EPS ? -origin.y / dir.y :
    dir.y > EPS ? (CEILING - origin.y) / dir.y : Infinity;
  for (let i = 0; i < arena.boxes.length; i++) {
    distance = Math.min(distance, boxEntry(origin, dir, arena.boxes[i], i < 4 ? CEILING : 2));
  }
  return distance;
}

// A finite upright cylinder is the overlap of a horizontal disc and a height interval.
function cylinderEntry(origin: Pos, dir: Pos, target: Target, padding = 0, bottom = 0, top = HEIGHT): number {
  const x = origin.x - target.x, z = origin.z - target.z;
  const radius = target.radius + padding;
  const a = dir.x ** 2 + dir.z ** 2;
  const b = x * dir.x + z * dir.z;
  const c = x * x + z * z - radius * radius;
  let enter = 0, exit = Infinity;
  if (a > EPS * EPS) {
    const disc = b * b - a * c;
    if (disc < -EPS * a) return Infinity;
    const root = Math.sqrt(Math.max(0, disc));
    enter = Math.max(0, (-b - root) / a);
    exit = (-b + root) / a;
  } else if (c > 0) return Infinity;

  if (Math.abs(dir.y) > EPS) {
    const t0 = (bottom - padding - origin.y) / dir.y;
    const t1 = (top + padding - origin.y) / dir.y;
    enter = Math.max(enter, Math.min(t0, t1));
    exit = Math.min(exit, Math.max(t0, t1));
  } else if (origin.y < bottom - padding || origin.y > top + padding) return Infinity;
  return enter <= exit + EPS ? enter : Infinity;
}

/** Unit direction, distances in metres. A solid surface wins ties. */
export function cast(arena: Arena, origin: Pos, dir: Pos, range: number, precise = false): Hit | null {
  let distance = environment(arena, origin, dir);
  let index = -1;
  let head = false;
  for (let i = 0; i < arena.targets.length; i++) {
    const target = arena.targets[i];
    const body = cylinderEntry(origin, dir, target, 0, 0, precise ? HEAD : HEIGHT);
    // Precision shots should not hit empty space beside the narrower head.
    const skull = precise ? cylinderEntry(origin, dir, { ...target, radius: .14 }, 0, HEAD, HEIGHT) : Infinity;
    const t = Math.min(body, skull);
    if (t < distance - EPS) {
      distance = t;
      index = i;
      head = precise ? skull < body : origin.y + t * dir.y >= HEAD;
    }
  }
  if (!Number.isFinite(distance) || distance > range + EPS || distance < 0) return null;
  const point = along(origin, dir, distance);
  return { index, point, distance, head };
}

export function melee(arena: Arena, aim: Aim, reach: number, padding: number): Hit | null {
  const origin = { x: aim.x, y: EYE, z: aim.z };
  const dir = direction(aim.yaw, aim.pitch);
  let best = cast(arena, origin, dir, reach);
  if ((best && best.index >= 0) || padding <= 0) return best;

  // Sweep a short, thick probe. Padding selects candidates only. Verify
  // the actual surface point with an unpadded ray for reach and occlusion.
  for (let i = 0; i < arena.targets.length; i++) {
    const target = arena.targets[i];
    if ((target.x - aim.x) * Math.sin(aim.yaw) + (target.z - aim.z) * Math.cos(aim.yaw) <= 0) continue;
    const t = cylinderEntry(origin, dir, target, padding);
    if (t > reach) continue;
    const probe = along(origin, dir, t);
    const dx = probe.x - target.x, dz = probe.z - target.z;
    const scale = Math.min(1, target.radius / Math.hypot(dx, dz));
    const x = target.x + dx * scale - origin.x;
    const y = Math.min(HEIGHT, Math.max(0, probe.y)) - origin.y;
    const z = target.z + dz * scale - origin.z;
    const len = Math.hypot(x, y, z);
    if (len < EPS) continue;
    const hit = cast(arena, origin, { x: x / len, y: y / len, z: z / len }, reach);
    if (hit?.index === i && (!best || hit.distance < best.distance)) best = hit;
  }
  return best;
}

/** Linear falloff to each target centre. Only solid scenery shields a target. */
export function blast(arena: Arena, point: Pos, radius: number): number[] {
  return arena.targets.map(target => {
    const x = target.x - point.x, y = HEIGHT / 2 - point.y, z = target.z - point.z;
    const distance = Math.hypot(x, y, z);
    if (distance >= radius) return 0;
    if (distance < EPS) return 1;
    const dir = { x: x / distance, y: y / distance, z: z / distance };
    return environment(arena, point, dir) < distance - EPS ? 0 : 1 - distance / radius;
  });
}
