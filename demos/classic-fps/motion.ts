export type Point = { x: number; z: number };
export type Body = Point & { vx: number; vz: number };
export type Box = Point & { w: number; d: number };
export type Target = Point & { radius: number };
export type Course = { boxes: readonly Box[]; targets: readonly Target[] };

export const RADIUS = 0.22;
export const WALK_SPEED = 2.25;
const ACCEL = WALK_SPEED / 0.10;
const BRAKE = WALK_SPEED / 0.08;
const EPS = 1e-10;

// Sweep the centre against each obstacle expanded by the player's radius.
// The four straight faces of a box end in quarter circles, not square corners.
function firstContact(p: Point, course: Course, dx: number, dz: number) {
  const hit = { t: 1, nx: 0, nz: 0 };
  const lengthSq = dx * dx + dz * dz;

  function circle(x: number, z: number, radius: number) {
    const rx = p.x - x, rz = p.z - z;
    const toward = -(rx * dx + rz * dz);
    if (toward <= EPS) return;
    const gap = rx * rx + rz * rz - radius * radius;
    const disc = toward * toward - lengthSq * gap;
    if (disc <= 0) return;
    const t = Math.max(0, gap / (toward + Math.sqrt(disc)));
    if (t > hit.t) return;
    const cx = rx + dx * t, cz = rz + dz * t;
    const len = Math.hypot(cx, cz);
    if (len < EPS) return;
    hit.t = t;
    hit.nx = cx / len;
    hit.nz = cz / len;
  }

  for (const { x, z, w, d } of course.boxes) {
    const hw = w / 2, hd = d / 2;
    if (Math.abs(p.x - x) > hw + RADIUS + Math.abs(dx) ||
        Math.abs(p.z - z) > hd + RADIUS + Math.abs(dz)) continue;
    if (Math.abs(dx) > EPS) {
      const nx = -Math.sign(dx);
      const t = (x + nx * (hw + RADIUS) - p.x) / dx;
      if (t >= -EPS && t <= hit.t && Math.abs(p.z + t * dz - z) <= hd) {
        hit.t = Math.max(0, t);
        hit.nx = nx;
        hit.nz = 0;
      }
    }
    if (Math.abs(dz) > EPS) {
      const nz = -Math.sign(dz);
      const t = (z + nz * (hd + RADIUS) - p.z) / dz;
      if (t >= -EPS && t <= hit.t && Math.abs(p.x + t * dx - x) <= hw) {
        hit.t = Math.max(0, t);
        hit.nx = 0;
        hit.nz = nz;
      }
    }
    circle(x - hw, z - hd, RADIUS);
    circle(x + hw, z - hd, RADIUS);
    circle(x - hw, z + hd, RADIUS);
    circle(x + hw, z + hd, RADIUS);
  }
  for (const target of course.targets) circle(target.x, target.z, target.radius + RADIUS);
  return hit;
}

function slide(body: Body, course: Course, dx: number, dz: number) {
  // A second contact can stop a slide in a corner. Discard any unresolved
  // travel if wedged between multiple surfaces.
  for (let i = 0; i < 4 && Math.abs(dx) + Math.abs(dz) > EPS; i++) {
    const { t, nx, nz } = firstContact(body, course, dx, dz);
    body.x += t * dx;
    body.z += t * dz;
    if (!nx && !nz) break;
    const inward = Math.min(0, body.vx * nx + body.vz * nz);
    body.vx -= inward * nx;
    body.vz -= inward * nz;
    const normal = dx * nx + dz * nz;
    dx = (dx - normal * nx) * (1 - t);
    dz = (dz - normal * nz) * (1 - t);
  }
}

/** Metres and seconds. At yaw zero forward is +z. Positive yaw turns right. */
export function stepMotion(
  body: Body, course: Course, yaw: number, right: number, forward: number, dt: number,
): void {
  if (!Number.isFinite(dt) || dt <= 0) return;
  const speed = WALK_SPEED / Math.max(1, Math.hypot(right, forward));
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const vx = (right * cos + forward * sin) * speed;
  const vz = (forward * cos - right * sin) * speed;
  const rate = right || forward ? ACCEL : BRAKE;

  // Integrate the linear ramp and the constant-speed remainder separately.
  // This also handles releasing the keys partway through acceleration.
  while (dt > EPS) {
    const h = Math.min(dt, 1 / 120);
    const ax = vx - body.vx, az = vz - body.vz;
    const ramp = Math.hypot(ax, az) / rate;
    const fraction = ramp > h ? h / ramp : 1;
    body.vx = fraction === 1 ? vx : body.vx + ax * fraction;
    body.vz = fraction === 1 ? vz : body.vz + az * fraction;
    const lag = 0.5 * Math.min(h, ramp) * fraction;
    slide(body, course, body.vx * h - ax * lag, body.vz * h - az * lag);
    dt -= h;
  }
}
