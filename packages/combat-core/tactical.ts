export const TACTICAL_LANES = [-1, 0, 1] as const;
export type TacticalLane = (typeof TACTICAL_LANES)[number];
export type AttackHeight = 'high' | 'mid' | 'low';

export interface TacticalAttack {
  lanes: readonly TacticalLane[];
  height: AttackHeight;
  playerPositionAtLock: number;
  crouchAtLock: number;
}

export type TacticalAvoidance = 'hit' | 'dodge' | 'crouch' | 'safe';

const BODY_HALF_WIDTH = 0.2;
const LANE_HALF_WIDTH = 0.5;
const CROUCH_CLEARANCE = 0.65;

export function closestLane(position: number): TacticalLane {
  return position < -0.5 ? -1 : position > 0.5 ? 1 : 0;
}

export function approachPosition(position: number, target: number, maxDelta: number): number {
  const delta = target - position;
  return Math.abs(delta) <= maxDelta ? target : position + Math.sign(delta) * maxDelta;
}

export function attackCoversPosition(attack: TacticalAttack, position: number): boolean {
  return attack.lanes.some(
    (lane) => Math.abs(position - lane) <= LANE_HALF_WIDTH + BODY_HALF_WIDTH,
  );
}

export class TacticalPlayer {
  lane: TacticalLane = 0;
  position = 0;
  crouching = false;
  crouchProgress = 0;
  guardHeld = false;

  get moving(): boolean {
    return this.position !== this.lane;
  }

  shift(direction: -1 | 1): boolean {
    const next = closestLane(this.lane + direction);
    if (next === this.lane) return false;
    this.lane = next;
    return true;
  }

  toggleCrouch(): void {
    this.crouching = !this.crouching;
  }

  step(dt: number): void {
    this.position = approachPosition(this.position, this.lane, dt * 4.8);
    this.crouchProgress = approachPosition(this.crouchProgress, this.crouching ? 1 : 0, dt * 5.5);
  }

  lockAttack(lanes: readonly TacticalLane[], height: AttackHeight): TacticalAttack {
    return {
      lanes: [...lanes],
      height,
      playerPositionAtLock: this.position,
      crouchAtLock: this.crouchProgress,
    };
  }

  avoid(attack: TacticalAttack): TacticalAvoidance {
    const initiallyCovered = attackCoversPosition(attack, attack.playerPositionAtLock);
    const initiallyExposed =
      initiallyCovered && !(attack.height === 'high' && attack.crouchAtLock >= CROUCH_CLEARANCE);
    if (!attackCoversPosition(attack, this.position)) return initiallyExposed ? 'dodge' : 'safe';
    if (attack.height === 'high' && this.crouchProgress >= CROUCH_CLEARANCE) {
      return initiallyExposed ? 'crouch' : 'safe';
    }
    return 'hit';
  }

  damageMultiplier(attack: TacticalAttack): number {
    return attack.height === 'low' && this.crouchProgress >= 0.5 ? 1.3 : 1;
  }

  reset(): void {
    this.lane = 0;
    this.position = 0;
    this.crouching = false;
    this.crouchProgress = 0;
    this.guardHeld = false;
  }
}

export function createEnemyAttack(
  player: TacticalPlayer,
  lane: TacticalLane,
  kind: 'ranged' | 'elite' | 'melee',
  attackIndex: number,
): TacticalAttack {
  if (kind === 'ranged') return player.lockAttack([closestLane(player.position)], 'high');
  if (kind === 'elite') {
    if (attackIndex % 2 === 0) return player.lockAttack(TACTICAL_LANES, 'high');
    return player.lockAttack(lane <= 0 ? [-1, 0] : [0, 1], 'low');
  }
  const height: AttackHeight =
    attackIndex % 3 === 0 ? 'mid' : attackIndex % 3 === 1 ? 'high' : 'low';
  return player.lockAttack([lane], height);
}
