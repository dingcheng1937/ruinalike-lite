// Both renderers and the melee resolver sample the same attack clock.
export const CONTACT_PHASE = 0.42;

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
