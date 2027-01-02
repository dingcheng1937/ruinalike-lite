import { HALF, type Crate } from '../../../combat-core/corridor-movement.ts';
import type { MeleeProfile } from '../../../schema/corridor-fps.ts';
import type { ArenaEnemy, PelletHitInput } from './fps-arena-types.ts';
import type { DrillCorridor } from './drill-corridor.ts';

export const KNIFE: MeleeProfile = {
  kind: 'knife',
  guardCost: 10,
  parryCost: 2,
  parryWindowMs: 260,
  light: {
    reach: 1.49,
    wallReach: 1.49,
    coneHalfAngleDeg: 6,
    sweepSteps: 13,
    damage: 18,
    stance: 12,
    push: 0.72,
    hitCost: 2,
    missCost: 0,
    hitstopMs: 50,
    recoveryMs: 300,
    pierceFalloff: [],
  },
  heavy: {
    reach: 1.69,
    wallReach: 1.69,
    coneHalfAngleDeg: 6,
    sweepSteps: 5,
    damage: 38,
    stance: 26,
    push: 0.5,
    hitCost: 4,
    missCost: 0,
    hitstopMs: 100,
    recoveryMs: 420,
    pierceFalloff: [],
  },
};
export const AXE: MeleeProfile = {
  ...KNIFE,
  kind: 'axe',
  guardCost: 8,
  light: {
    ...KNIFE.light,
    reach: 2.85,
    wallReach: 2.55,
    coneHalfAngleDeg: 51,
    damage: 39,
    stance: 18,
    push: 0.4,
    hitCost: 3,
    recoveryMs: 560,
    pierceFalloff: [0.45, 0.3],
  },
  heavy: {
    ...KNIFE.heavy,
    reach: 3,
    wallReach: 2.8,
    coneHalfAngleDeg: 42,
    damage: 86,
    stance: 44,
    push: 0.8,
    hitCost: 6,
    recoveryMs: 850,
    pierceFalloff: [0.45, 0.3],
  },
};
export const PIPE: MeleeProfile = {
  ...KNIFE,
  kind: 'pipe',
  guardCost: 6,
  light: {
    ...KNIFE.light,
    reach: 3.15,
    wallReach: 2.95,
    coneHalfAngleDeg: 34,
    damage: 23,
    stance: 26,
    push: 0.95,
    recoveryMs: 480,
    pierceFalloff: [0.8],
  },
  heavy: {
    ...KNIFE.heavy,
    reach: 3.25,
    wallReach: 3,
    coneHalfAngleDeg: 27,
    damage: 46,
    stance: 56,
    push: 1.3,
    recoveryMs: 700,
    pierceFalloff: [0.5],
  },
};

// Player-only comparison in the melee drills. Enemy telegraphs and the original
// entries still read the unmodified catalogue, including custom weapon specs.
export const TRIAL_MELEE: Record<MeleeProfile['kind'], MeleeProfile> = {
  knife: {
    ...KNIFE,
    light: { ...KNIFE.light, push: .14, recoveryMs: 400, hitstopMs: 62 },
    heavy: { ...KNIFE.heavy, push: .56, recoveryMs: 550, hitstopMs: 94 },
  },
  pipe: {
    ...PIPE,
    light: { ...PIPE.light, push: .6, stance: 20, recoveryMs: 600, hitstopMs: 78 },
    heavy: { ...PIPE.heavy, push: 1.1, stance: 38, recoveryMs: 850, hitstopMs: 112 },
  },
  axe: {
    ...AXE,
    light: { ...AXE.light, push: .95, stance: 30, recoveryMs: 740, hitstopMs: 90 },
    heavy: { ...AXE.heavy, push: 1.55, stance: 56, recoveryMs: 1050, hitstopMs: 138 },
  },
};

export const FIST = {
  ...KNIFE.light,
  coneHalfAngleDeg: 45,
  reach: 2,
  wallReach: 1.85,
  damage: 6,
  recoveryMs: 500,
  hitCost: 0,
  pierceFalloff: [],
};

export type Strike = MeleeProfile['light'];

export const EXECUTION_CONTACT_MS = { kick: 220, finish: 410 } as const;

export type ProneFinish = {
  kind: MeleeProfile['kind'] | 'stomp';
  label: string;
  cost: number;
};

export const MELEE = {
  fist: 12, block: 20, parry: 5,
  minMs: 220, fullMs: 800,
} as const;

export const ATTACK_COST = {
  knife: { light: 14, heavy: 24, full: 36 },
  pipe: { light: 18, heavy: 30, full: 45 },
  axe: { light: 24, heavy: 36, full: 54 },
} as const;

// The part of recovery before a guard or dodge may begin, in arena milliseconds.
export const DEFENSE_LOCK = {
  knife: { light: 100, thrust: 150 },
  axe: { light: 200, thrust: 300 },
  pipe: { light: 170, thrust: 250 },
} as const;

// The preview and the released strike use the same affordable point on the curve.
export function meleeCharge(
  heldMs: number,
  stamina: number,
  recovering = false,
  kind: MeleeProfile['kind'] = 'knife',
  unarmedCost?: { heavy: number; full: number },
) {
  const { minMs, fullMs } = MELEE;
  const { heavy, full } = unarmedCost ?? ATTACK_COST[kind];
  const time = Math.min(1, Math.max(0, (heldMs - minMs) / (fullMs - minMs)));
  const budget = Math.max(0, (Math.floor(stamina) - heavy) / (full - heavy));
  const power = Math.min(time, budget);
  return {
    minimum: heavy,
    ready: !recovering && heldMs >= minMs && stamina >= heavy,
    recovering,
    progress: Math.min(heldMs, minMs + power * (fullMs - minMs)) / fullMs,
    limited: stamina < heavy || budget < time,
    cost: heavy + Math.round(power * (full - heavy)),
    power,
  };
}

export function chargedStrike(base: Strike, lightPush: number, power: number): Strike {
  const fullPush = Math.max(lightPush, base.push) * 1.5;
  return {
    ...base,
    damage: Math.round(base.damage * (1 + power * 0.5)),
    push: base.push + (fullPush - base.push) * power,
  };
}

export interface MeleeContact {
  key: string;
  angle: number;
  distance: number;
  box?: Crate;
  point?: { x: number; z: number };
}

// The front and retreat lines are open crossings. Only the sealed rear wall
// and the actual side walls can stop a swing.
function contacts(room: DrillCorridor, action: Strike, yaw: number, halfAngle: number) {
  const found = new Map<string, MeleeContact>();
  const span = action.wallReach;
  const width = room.room?.halfWidth ?? HALF;
  // Sample the leading edge as well as the centre. Keep small boxes visible
  // even between the coarse rays of the original heavy strike.
  const steps = halfAngle === 0 ? 0 : Math.max(Math.ceil(action.sweepSteps / 2), Math.ceil(halfAngle * span / .08));
  for (let i = -steps; i <= steps; i++) {
    const angle = steps ? halfAngle * i / steps : 0;
    const dx = Math.sin(yaw + angle), dz = Math.cos(yaw + angle);
    const side = dx > 0 ? width : -width;
    const sideDist = dx ? (side - room.x) / dx : Infinity;
    const backDist = dz < 0 && room.rearSealed ? (room.backwardLimit - room.z) / dz : Infinity;
    const hit = room.firstCover(room.x, room.z, room.x + dx * span, room.z + dz * span);
    const wall = Math.min(sideDist, backDist);
    const box = hit && hit.fraction * span <= wall ? hit.box : undefined;
    const distance = box && hit ? hit.fraction * span : wall;
    if (distance > span || distance < 0) continue;
    const key = box ? 'box:' + box.bay : backDist < sideDist ? 'rear' : dx > 0 ? 'right' : 'left';
    const old = found.get(key);
    if (box && room.yard?.fixedBarrel) {
      // Out of the rays that actually reached this target, register the one
      // closest to the sight. A side glance lands at the edge, never in air.
      if (!old || Math.abs(angle) < Math.abs(old.angle)) {
        found.set(key, { key, angle, distance, box, point: { x: room.x + dx * distance, z: room.z + dz * distance } });
      }
    } else if (!old || distance < old.distance) found.set(key, { key, angle, distance, box });
  }
  return [...found.values()].sort((a,b) => a.distance - b.distance);
}

// The view supplies the first opaque pixel along the sight line. An empty
// sample is a real miss, whereas no sample keeps the original geometric sweep.
export interface MeleeAim {
  hit?: Required<Omit<PelletHitInput, 'eye'>>;
  bay?: number;
}

// Snapshot both sets before applying knockback or destroying any cover.
export function sweepMelee(
  action: Strike,
  enemies: ArenaEnemy[],
  position: number,
  room?: DrillCorridor,
  aim?: MeleeAim,
) {
  const angle = action.coneHalfAngleDeg * Math.PI / 180;
  const yaw = (room?.yaw ?? 0) * Math.PI / 180;
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  const seen = new Set<string>();
  const targets = [];
  let justShort = false;
  for (const foe of enemies) {
    const x = (foe.lanePosition ?? 0) - (room?.x ?? position);
    const z = foe.distance;
    const depth = x * dx + z * dz;
    const offset = Math.abs(x * dz - z * dx);
    const distance = Math.hypot(x, z);
    const size = foe.training?.size ?? 1;
    // For a precise stab the visible hand/head can lie outside the narrow
    // cone around the *centre* of the body. Reach and solid cover still apply.
    const aligned = aim ? aim.hit?.enemyUid === foe.uid
      : offset * Math.cos(angle) - depth * Math.sin(angle) <= .27 * size;
    if (!aligned || depth <= 0 || seen.has(foe.uid)) continue;
    const limit = action.reach + .16 * size;
    // A near miss must pass the same angle, pixel and cover checks as a hit.
    // Never extend the actual reach or add a target to the settled swing.
    if (distance > limit + 1e-8) {
      if (distance <= limit * 1.1 && (!room || room.reachable(foe))) justShort = true;
      continue;
    }
    if (room && !room.reachable(foe)) continue;
    seen.add(foe.uid);
    targets.push({ foe, distance, offset, angle: Math.atan2(x * dz - z * dx, depth) });
  }
  targets.sort((a,b) => a.distance - b.distance || a.offset - b.offset);
  // The knife has one tip. Query only its centre ray, and never charge for
  // striking the crate beside an exposed limb or beneath an empty sight.
  let obstacles = room && !(aim && targets.length) ? contacts(room, action, yaw, aim ? 0 : angle) : [];
  if (aim) obstacles = obstacles.filter(contact => contact.box?.bay === aim.bay);
  return {
    targets: targets.slice(0, 1 + action.pierceFalloff.length),
    obstacles,
    justShort: justShort && !targets.length && !obstacles.length,
    box: obstacles.find(hit => hit.box)?.box,
  };
}
