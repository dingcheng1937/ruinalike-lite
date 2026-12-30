export const TACTICAL_LANES = [-1, 0, 1] as const;
export type TacticalLane = (typeof TACTICAL_LANES)[number];
export type AttackHeight = 'high' | 'mid' | 'low';

export interface TacticalAttack {
  center: number;
  halfWidth: number;
  name: string;
  height: AttackHeight;
  playerPositionAtLock: number;
  crouchAtLock: number;
  isGrab?: boolean;
  pursuit?: boolean;
  /** A committed answer to an attacker striking a raised guard. */
  retaliation?: boolean;
  windupKind?: 'fast' | 'heavy' | 'grab' | 'axe';
  windupMs?: number;
  lungeDist?: number;
}

export type TacticalAvoidance = 'hit' | 'dodge' | 'crouch' | 'safe';

export const BODY_HALF_WIDTH = 0.18;
export const MOVE_LIMIT = 1.2;
export const CROUCH_CLEARANCE = 0.65;

export function closestLane(position: number): TacticalLane {
  return position < -0.5 ? -1 : position > 0.5 ? 1 : 0;
}

export function approachPosition(position: number, target: number, maxDelta: number): number {
  const delta = target - position;
  return Math.abs(delta) <= maxDelta ? target : position + Math.sign(delta) * maxDelta;
}

export function attackCoversPosition(attack: TacticalAttack, position: number): boolean {
  return Math.abs(position - attack.center) <= attack.halfWidth + BODY_HALF_WIDTH;
}

export class TacticalPlayer {
  position = 0;
  direction = 0;
  aiming = false;
  crouching = false;
  crouchProgress = 0;
  guardHeld = false;
  dashRemaining = 0;
  cooldown = 0;
  backstepCooldown = 0;
  private start = 0;
  private end = 0;

  get moving(): boolean {
    return this.dashRemaining > 0 || (this.direction !== 0 && this.direction * this.position < MOVE_LIMIT);
  }

  shift(direction: -1 | 1): boolean {
    if (this.cooldown > 0 || this.guardHeld) return false;
    this.start = this.position;
    this.end = Math.max(-MOVE_LIMIT, Math.min(MOVE_LIMIT, this.position + direction * .85));
    this.dashRemaining = .2;
    this.cooldown = .51;
    return true;
  }

  triggerBackstep(): boolean {
    if (this.backstepCooldown > 0 || this.guardHeld) return false;
    this.backstepCooldown = 1.35;
    return true;
  }

  toggleCrouch(): void {
    this.crouching = !this.crouching;
  }

  step(dt: number): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.backstepCooldown = Math.max(0, this.backstepCooldown - dt);
    const walking = Math.max(0, dt - this.dashRemaining);
    if (this.dashRemaining > 0) {
      this.dashRemaining = Math.max(0, this.dashRemaining - dt);
      this.position = this.end + (this.start - this.end) * (this.dashRemaining / .2) ** 2;
    }
    const crouchMult = 1 - this.crouchProgress * 0.4;
    const speed = (this.aiming ? 1.152 : 1.9) * (this.guardHeld ? .45 : 1) * crouchMult;
    this.position = Math.max(-MOVE_LIMIT, Math.min(MOVE_LIMIT, this.position + this.direction * speed * walking));
    this.crouchProgress = approachPosition(this.crouchProgress, this.crouching ? 1 : 0, dt * 7);
  }

  suggestedDodgeDirection(attack?: TacticalAttack): -1 | 1 {
    if (attack) {
      const leftPos = Math.max(-MOVE_LIMIT, this.position - 0.85);
      const rightPos = Math.min(MOVE_LIMIT, this.position + 0.85);
      return Math.abs(leftPos - attack.center) > Math.abs(rightPos - attack.center) ? -1 : 1;
    }
    return this.position > 0 ? -1 : 1;
  }

  lockAttack(halfWidth: number, height: AttackHeight, name = ''): TacticalAttack {
    return {
      center: this.position, halfWidth, height, name,
      playerPositionAtLock: this.position,
      crouchAtLock: this.crouchProgress,
    };
  }

  avoid(attack: TacticalAttack, contactConfirmed = false): TacticalAvoidance {
    const initiallyCovered = attackCoversPosition(attack, attack.playerPositionAtLock);
    const initiallyExposed =
      initiallyCovered && !(attack.height === 'high' && attack.crouchAtLock >= CROUCH_CLEARANCE);
    if (!contactConfirmed && !attackCoversPosition(attack, this.position)) return initiallyExposed ? 'dodge' : 'safe';
    if (attack.height === 'high' && this.crouchProgress >= CROUCH_CLEARANCE) {
      return initiallyExposed ? 'crouch' : 'safe';
    }
    return 'hit';
  }

  damageMultiplier(_attack: TacticalAttack): number {
    return 1;
  }

  reset(): void {
    this.direction = this.dashRemaining = this.cooldown = this.backstepCooldown = 0;
    this.aiming = false;
    this.position = 0;
    this.crouching = false;
    this.crouchProgress = 0;
    this.guardHeld = false;
  }
}

export function createEnemyAttack(
  player: TacticalPlayer,
  kind: 'ranged' | 'elite' | 'melee',
  attackIndex: number,
): TacticalAttack {
  if (kind === 'ranged') {
    return {
      ...player.lockAttack(0.24, 'high', '飞斧'),
      windupKind: 'axe',
      windupMs: 1650,
    };
  }
  switch ((attackIndex + (kind === 'elite' ? 1 : 0)) % 4) {
    case 0:
      return {
        ...player.lockAttack(0.42, 'mid', '快劈'),
        windupKind: 'fast',
        windupMs: 560,
        lungeDist: 0.45,
      };
    case 1:
      return {
        ...player.lockAttack(0.62, 'mid', '蓄力重劈'),
        windupKind: 'heavy',
        windupMs: 820,
        lungeDist: 0.65,
      };
    case 2:
      return {
        ...player.lockAttack(0.44, 'mid', '斜斩'),
        windupKind: 'fast',
        windupMs: 620,
        lungeDist: 0.48,
      };
    default:
      return {
        ...player.lockAttack(0.55, 'high', '猛扑抓投'),
        isGrab: true,
        windupKind: 'grab',
        windupMs: 680,
        lungeDist: 0.55,
      };
  }
}
