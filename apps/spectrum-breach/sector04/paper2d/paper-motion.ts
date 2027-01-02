import type { ArenaEnemy } from '../../../../packages/modules/depth-combat/engine/fps-arena-types.ts';
import { attackWindupMs } from '../../../../packages/modules/depth-combat/engine/fps-arena-engine.ts';

export const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
export const smooth = (t: number) => {
  const u = clamp(t);
  return u * u * (3 - 2 * u);
};

// Animation samples are derived from the combat clock. The mixer never
// advances on render, pointer input, focus probes, pause or hit stop.
type Pose = { clip: number; t: number; blend?: { clip: number; t: number; weight: number } };
const pose = (clip: number, t: number): Pose => ({ clip, t: clamp(t) });
const blend = (base: Pose, other: Pose, weight: number): Pose =>
  ({ ...base, blend: { ...other, weight: clamp(weight) } });
const sweepHit = 7.6 / 41; // Source frames 8–9 straddle the locked attack line.
const crouch = 28 / 43;

export function sweepView(e: ArenaEnemy, now: number) {
  if (e.tacticalAttack?.height === 'low' && e.chargeMs) return smooth(e.chargeMs / 600);
  const contact = e.revival?.contact;
  if (contact && e.contactSwing?.height === 'low') return 1 - smooth((now - contact.at - 90) / 520);
  return 0;
}

export function paperMotion(e: ArenaEnemy, now: number): Pose {
  const s = e.revival!, age = now - s.since, rule = s.rule;
  if (s.phase === 'fallen') return pose(11, (age - 110) / (rule.fallMs - 300));
  if (s.phase === 'split') return pose(12, age / rule.splitMs);
  if (s.phase === 'defeated') return pose(13, .77 - .77 * smooth(age / 720));
  const hollow = s.phase === 'risen', opening = !e.attackIndex;
  const idle = hollow ? pose(15, now / 2500 % 1) : pose(1, now / 3000 % 1);
  if (e.proneMs || e.getupMs) {
    const weight = e.proneMs ? 1 : smooth((e.getupMs ?? 0) / 750);
    return blend(idle, hollow ? pose(13, 0) : pose(11, 1), weight);
  }
  if (e.chargeMs) {
    const t = clamp(e.chargeMs / attackWindupMs(e));
    if (e.tacticalAttack?.height === 'low') {
      // Last 260 ms coincide with the knife's perfect guard window.
      const loose = 1 - 260 / attackWindupMs(e);
      if (t >= loose) return pose(14, sweepHit * (t - loose) / (1 - loose));
      const planted = pose(13, crouch + (1 - crouch) * smooth(t / loose));
      return e.attackIndex === 1 ? planted : blend(idle, planted, smooth(t / .39));
    }
    if (e.tacticalAttack?.isGrab) return pose(4, .56 * smooth(t));
    return t < .69 ? pose(4, t / .69) : pose(5, (t - .69) / .31 * 6.4 / 42);
  }
  if (e.aiState === 'grabbing') return pose(4, .56);
  if (s.contact && e.contactSwing && now - s.contact.at < 550) {
    const elapsed = now - s.contact.at;
    const low = e.contactSwing?.height === 'low';
    const stop = low ? sweepHit : 6.4 / 42;
    if (e.contactSwing?.isGrab) return blend(pose(4, .56), idle, smooth(elapsed / 300));
    const t = s.contact.guarded ? stop * (1 - smooth((elapsed - 45) / 300))
      : stop + (1 - stop) * smooth(elapsed / 530);
    const recovery = e.downMs ? (hollow ? pose(13, .69) : pose(6, .36)) : idle;
    return blend(pose(low ? 14 : 5, t), recovery, smooth((elapsed - 290) / 260));
  }
  if (e.downMs) return blend(idle, hollow ? pose(13, .69) : pose(6, .36), smooth(e.downMs / 260));
  if (hollow && opening) return pose(13, crouch * smooth(age / rule.riseMs));
  if (e.recentHitMs && !hollow) return blend(idle, pose(6, 1 - e.recentHitMs / 285), .75);
  const gait = (e.walkPhase ?? 0) / (2 * Math.PI);
  if (!hollow && e.walkWeight) return blend(idle, pose(2, gait), e.walkWeight);
  return idle;
}
