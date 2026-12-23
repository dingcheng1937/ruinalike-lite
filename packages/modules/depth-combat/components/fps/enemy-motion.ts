import type { ArenaEnemy } from '../../engine/fps-arena-types.ts';

const clamp = (value: number) => Math.min(1, Math.max(0, value));
export const FALL_SECONDS = .58;

// Angles use the collider's foot pivot (one unit = .08 radians). Return one
// transform for both the pixel mask and artwork, even during a committed swing.
export function enemyMotion(e: ArenaEnemy, fallAge?: number) {
  const hit = clamp(e.recentHitMs / 260);
  const impulse = Math.sin(Math.PI * hit ** 2) * (e.hitPower ?? 1);
  const direction = e.hitDirection ?? 1;
  const leg = e.recentHitPart === 'legs';
  const head = e.recentHitPart === 'head';
  const hand = e.recentHitPart === 'hand';
  const charge = e.chargeMs > 0;
  const attack = e.tacticalAttack;
  const duration = attack?.windupMs ?? e.spec.windupMs;
  const kind = attack?.windupKind;
  const grab = kind === 'grab';
  const heavy = kind === 'heavy';
  const impact = (e.contactMs ?? 0) / 180;
  const recovery = clamp((e.recoveryMs ?? 0) / 520);
  const prone = (e.proneMs ?? 0) > 0 || (e.downMs > 0 && e.staggerKind === 'knockdown');
  const knee = e.downMs > 0 && e.staggerKind === 'knee';
  let pose = 0;
  let angle = e.swayAngle;
  let height = 1;
  let width = 1;
  let drift = 0;
  let stride = 0;

  if (fallAge !== undefined) {
    const fall = clamp(fallAge / .32);
    const grounded = prone || fall >= .87;
    pose = grounded ? 4 : knee || fall > .54 ? 3 : 2;
    angle = grounded ? 0 : direction * (fall ** 2 * 5 + .32);
    drift = direction * .15 * fall;
    height = grounded ? 1 : 1 - .26 * fall ** 2;
    width = grounded ? 1.18 : 1;
  } else if (prone) {
    pose = 4;
    angle = 0;
  } else if (knee || e.getupMs) {
    pose = 3;
    height = .91;
  } else if (e.downMs > 0 || e.parriedMs) {
    pose = 2;
    height -= .12 * Math.sin(Math.PI * (e.parriedMs ?? 0) / 320);
  } else if (charge) {
    // Heavy chops lean back, cuts wind to the side, grabs coil low.
    const prep = clamp(e.chargeMs / (duration - 140));
    const release = clamp(1 - (duration - e.chargeMs) / 140) ** 2;
    const tension = Math.sin(prep * Math.PI / 2) * (1 - release);
    // Switch to the low weapon frame on the downswing, before contact is resolved.
    const descending = !e.spec.ranged && duration - e.chargeMs <= 65;
    pose = grab || descending ? 0 : 1;
    angle += (heavy ? .85 : grab ? .48 : -1.18) * tension + 1.42 * release;
    height += (heavy ? .055 : grab ? -.18 : -.045) * tension - .08 * release;
    width += .09 * release;
  } else if (e.aiState === 'grabbing') {
    width = 1.12;
  } else if (impact || recovery) {
    angle += 1.4 * impact + .55 * recovery;
    height -= .14 * Math.max(impact, recovery);
  } else if (e.winceMs && (head || hand)) {
    pose = 2;
  } else if (e.aiState === 'approach' && !e.waiting && e.restMs <= 0) {
    // Transfer weight to the planted foot, then drag the trailing foot through.
    const phase = e.walkPhase ?? 0;
    const weight = e.walkWeight ?? 0;
    const step = Math.sin(phase + .36 * Math.sin(phase));
    stride = weight * (step > 0 ? step : step * .32);
    angle += weight * (.46 * Math.sin(phase - .5) - .12);
    height -= weight * (.034 * Math.abs(step) + .012 * Math.cos(phase));
    drift -= weight * .035 * Math.sin(phase - .5);
  }

  if (fallAge === undefined && !prone && !e.downMs) {
    const force = impulse * (charge ? .58 : 1);
    angle += direction * force * (hand ? 1.45 : head ? 1.1 : leg ? .32 : .56);
    height -= force * (leg ? .12 : head ? .068 : .042);
    width -= force * (leg ? -.025 : .032);
  }
  return { pose, swayAngle: angle, width, height, drift, stride };
}
