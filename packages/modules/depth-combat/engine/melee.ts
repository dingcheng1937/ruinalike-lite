import type { MeleeProfile } from '../../../schema/corridor-fps.ts';
import type { ArenaEnemy } from './fps-arena-types.ts';
import type { DrillCorridor } from './drill-corridor.ts';

export const KNIFE: MeleeProfile = {
  kind: 'knife', guardCost: 10, parryCost: 2, parryWindowMs: 260,
  light: {
    reach: 2.75, wallReach: 2.4, coneHalfAngleDeg: 45, sweepSteps: 13,
    damage: 18, stance: 12, push: .72, hitCost: 2, missCost: 0,
    hitstopMs: 50, recoveryMs: 200, pierceFalloff: [.6, .35],
  },
  heavy: {
    reach: 2.95, wallReach: 2.7, coneHalfAngleDeg: 14, sweepSteps: 5,
    damage: 38, stance: 26, push: .5, hitCost: 4, missCost: 0,
    hitstopMs: 100, recoveryMs: 260, pierceFalloff: [],
  },
};
export const FIST = { ...KNIFE.light, reach: 2, wallReach: 1.85, damage: 6,
  recoveryMs: 500, hitCost: 0, pierceFalloff: [] };

export type Strike = MeleeProfile['light'];

// Snapshot candidates before damage or knockback changes the order. Opponents have
// width, but only the shorter physical arc can hit a crate.
export function sweepMelee(
  action: Strike, enemies: ArenaEnemy[], position: number, room?: DrillCorridor,
) {
  const angle = action.coneHalfAngleDeg * Math.PI / 180;
  const yaw = (room?.yaw ?? 0) * Math.PI / 180;
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  const seen = new Set<string>();
  const targets = [];
  for (const foe of enemies) {
    const x = (foe.lanePosition ?? 0) - (room?.x ?? position);
    const z = foe.distance;
    const depth = x * dx + z * dz;
    const offset = Math.abs(x * dz - z * dx);
    const distance = Math.hypot(x, z);
    if (depth <= 0 || distance > action.reach + .16 ||
        offset * Math.cos(angle) - depth * Math.sin(angle) > .27 ||
        seen.has(foe.uid) || (room && !room.reachable(foe))) continue;
    seen.add(foe.uid);
    targets.push({foe, distance, offset});
  }
  targets.sort((a,b) => a.distance - b.distance || a.offset - b.offset);
  // Sweep from the center out. Never apply both box and enemy damage for one swing.
  if (!targets.length && room) {
    for (let i = 0; i < action.sweepSteps; i++) {
      const t = Math.ceil(i / 2) / Math.max(1, Math.floor(action.sweepSteps / 2));
      const a = yaw + (i % 2 ? -1 : 1) * t * angle;
      const box = room.trace(room.x, room.z, room.x + Math.sin(a)*action.wallReach,
        room.z + Math.cos(a)*action.wallReach);
      if (box) return {targets: [], box};
    }
  }
  return { targets: targets.slice(0, 1 + action.pierceFalloff.length), box: undefined };
}
