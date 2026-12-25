import type { MeleeProfile } from '../../../schema/corridor-fps.ts';
import type { ArenaEnemy } from './fps-arena-types.ts';
import type { DrillCorridor } from './drill-corridor.ts';

export const KNIFE: MeleeProfile = {
  kind: 'knife',
  guardCost: 10,
  parryCost: 2,
  parryWindowMs: 260,
  light: {
    reach: 2.75,
    wallReach: 2.4,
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
    reach: 2.95,
    wallReach: 2.7,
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
    coneHalfAngleDeg: 32,
    damage: 39,
    stance: 18,
    push: 0.4,
    hitCost: 3,
    recoveryMs: 560,
    pierceFalloff: [0.45],
  },
  heavy: {
    ...KNIFE.heavy,
    reach: 3,
    wallReach: 2.8,
    coneHalfAngleDeg: 21,
    damage: 86,
    stance: 44,
    push: 0.8,
    hitCost: 6,
    recoveryMs: 850,
    pierceFalloff: [0.45],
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
    coneHalfAngleDeg: 55,
    damage: 23,
    stance: 26,
    push: 0.95,
    recoveryMs: 480,
    pierceFalloff: [0.8, 0.55],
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

export const MELEE = {
  fist: 12, light: 18, heavy: 30, full: 45, block: 20, parry: 5,
  minMs: 220, fullMs: 800,
} as const;

// The part of recovery before a guard or dodge may begin, in arena milliseconds.
export const DEFENSE_LOCK = {
  knife: { light: 100, thrust: 150 },
  axe: { light: 200, thrust: 300 },
  pipe: { light: 170, thrust: 250 },
} as const;

// The preview and the released strike use the same affordable point on the curve.
export function meleeCharge(heldMs: number, stamina: number, recovering = false) {
  const { minMs, fullMs, heavy, full } = MELEE;
  const time = Math.min(1, Math.max(0, (heldMs - minMs) / (fullMs - minMs)));
  const budget = Math.max(0, (Math.floor(stamina) - heavy) / (full - heavy));
  const power = Math.min(time, budget);
  return {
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

// Snapshot candidates before damage or knockback changes the order. Opponents have
// width, but only the shorter physical arc can hit a crate.
export function sweepMelee(
  action: Strike,
  enemies: ArenaEnemy[],
  position: number,
  room?: DrillCorridor,
) {
  const angle = (action.coneHalfAngleDeg * Math.PI) / 180;
  const yaw = ((room?.yaw ?? 0) * Math.PI) / 180;
  const dx = Math.sin(yaw),
    dz = Math.cos(yaw);
  const seen = new Set<string>();
  const targets = [];
  for (const foe of enemies) {
    const x = (foe.lanePosition ?? 0) - (room?.x ?? position);
    const z = foe.distance;
    const depth = x * dx + z * dz;
    const offset = Math.abs(x * dz - z * dx);
    const distance = Math.hypot(x, z);
    if (
      depth <= 0 ||
      distance > action.reach + 0.16 ||
      offset * Math.cos(angle) - depth * Math.sin(angle) > 0.27 ||
      seen.has(foe.uid) ||
      (room && !room.reachable(foe))
    )
      continue;
    seen.add(foe.uid);
    targets.push({ foe, distance, offset });
  }
  targets.sort((a, b) => a.distance - b.distance || a.offset - b.offset);
  // Sweep from the center out. Never apply both box and enemy damage for one swing.
  if (!targets.length && room) {
    for (let i = 0; i < action.sweepSteps; i++) {
      const t = Math.ceil(i / 2) / Math.max(1, Math.floor(action.sweepSteps / 2));
      const a = yaw + (i % 2 ? -1 : 1) * t * angle;
      const box = room.trace(
        room.x,
        room.z,
        room.x + Math.sin(a) * action.wallReach,
        room.z + Math.cos(a) * action.wallReach,
      );
      if (box) return { targets: [], box };
    }
  }
  return { targets: targets.slice(0, 1 + action.pierceFalloff.length), box: undefined };
}
