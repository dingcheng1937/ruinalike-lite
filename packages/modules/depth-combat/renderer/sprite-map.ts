import type { CombatEnemy, EnemyCombatState } from '../engine/combat-engine.ts';

export type BillboardSpriteKey = string;

/** 0: approach, 1: windup, 2: head stagger, 3: knee stagger, 4: knocked down */
export const SPRITE_POSE_COUNT = 5;

export function resolveEnemySpriteKey(archetypeId: string, bank: Record<string, string>): BillboardSpriteKey {
  return Object.hasOwn(bank, archetypeId) ? archetypeId : 'default';
}

export function resolveEnemyPose(state: EnemyCombatState): number {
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

/**
 * Pose sheets are bottom-aligned within their 320x600 cell. Kneeling and
 * knocked-down poses keep the full height plane so the limbs keep natural
 * proportions instead of being squashed into the engine's shrunken hit rect.
 */
export function usesFullHeightPose(
  enemy: Pick<CombatEnemy, 'state' | 'anchor' | 'crippledLegs'>,
): boolean {
  if (enemy.anchor !== 'FLOOR') return false;
  return (
    enemy.state === 'STAGGER_KNEE' ||
    enemy.state === 'KNOCKED_DOWN' ||
    enemy.state === 'GET_UP' ||
    Boolean(enemy.crippledLegs)
  );
}

/** Pin the painted head to the hit zone while keeping feet on the ground. */
export function alignFrame(rect: {centerX: number; footY: number; w: number; h: number},
  head: {x: number; y: number; w: number; h: number}, anchor: number[]) {
  const widthPx = rect.w * 1.18;
  const heightPx = rect.h * (1 - head.y - head.h / 2) / ((296 - anchor[1]) / 300);
  return {
    centerX: rect.centerX + rect.w * (head.x + head.w / 2 - 0.5) - (anchor[0] / 160 - 0.5) * widthPx,
    centerY: rect.footY - (296 / 300 - 0.5) * heightPx,
    footY: rect.footY, widthPx, heightPx,
  };
}
