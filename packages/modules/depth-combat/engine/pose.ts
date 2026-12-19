import type { EnemyCombatState } from './combat-types.ts';

export type CombatPose = 0 | 1 | 2 | 3 | 4;

/** 0: approach, 1: windup, 2: head stagger, 3: knee stagger, 4: knocked down. */
export function resolveCombatPose(state: EnemyCombatState): CombatPose {
  switch (state) {
    case 'WINDUP':
    case 'PARRY_WINDOW':
    case 'ATTACK_ACTIVE':
      return 1;
    case 'STAGGER_HEAD':
    case 'STAGGER_PARRIED':
      return 2;
    case 'STAGGER_KNEE':
    case 'GET_UP':
      return 3;
    case 'KNOCKED_DOWN':
      return 4;
    default:
      return 0;
  }
}
