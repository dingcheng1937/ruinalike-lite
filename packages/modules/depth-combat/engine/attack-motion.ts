// Both renderers and the melee resolver sample the same attack clock.
export const CONTACT_PHASE = 0.42;
export const MELEE_CONTACT_PHASE = 0.15 / 0.65;

export function meleeSwingPose(elapsed: number, duration: number) {
  const t = Math.min(1, Math.max(0, elapsed / Math.max(duration, 0.001)));
  const smooth = (v: number) => v * v * (3 - 2 * v);
  if (t < MELEE_CONTACT_PHASE) return smooth(t / MELEE_CONTACT_PHASE) * 0.6;
  if (t < MELEE_CONTACT_PHASE + 0.16) return 1;
  return 1 - smooth((t - MELEE_CONTACT_PHASE - 0.16) / (1 - MELEE_CONTACT_PHASE - 0.16));
}

export function meleeContactReached(elapsed: number, duration: number) {
  return elapsed / Math.max(duration, 0.001) >= MELEE_CONTACT_PHASE;
}

export function phase(remaining: number, duration: number) {
  return Math.min(1, Math.max(0, 1 - remaining / Math.max(duration, 0.001)));
}

export function attackLean(state: string, time: number, windup: number, active: number, recovery: number) {
  const smooth = (t: number) => t * t * (3 - 2 * t);
  switch (state) {
    case 'WINDUP': return -0.08 * smooth(phase(time, windup));
    case 'PARRY_WINDOW': return -0.08;
    case 'ATTACK_ACTIVE': {
      const t = phase(time, active);
      return t <= CONTACT_PHASE
        ? -0.08 + 0.21 * smooth(t / CONTACT_PHASE)
        : 0.13 - 0.04 * smooth((t - CONTACT_PHASE) / (1 - CONTACT_PHASE));
    }
    case 'ATTACK_RECOVERY': return 0.09 * (1 - smooth(phase(time, recovery)));
    default: return 0;
  }
}
