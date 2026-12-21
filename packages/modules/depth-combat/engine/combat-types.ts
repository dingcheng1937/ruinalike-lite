import type { DepthWeaponId } from '../../../schema/combat.ts';

export interface WeaponAmmoState {
  mag: number;
  reserve: number;
}

export interface PersistedEnemySnapshot {
  uid: string;
  archetypeId: string;
  slot: number;
  depth: number;
  hp: number;
  maxHp: number;
  crippledLegs?: boolean;
  disarmed?: boolean;
}

export interface CombatMedicalItem {
  id: string;
  name: string;
  healAmount: number;
  count: number;
}

export interface DepthCombatStats {
  shotsFired: number;
  shotsHit: number;
  weakpointHits: number;
  staggers: number;
  parries: number;
  blocks: number;
  meleeExecutions: number;
  axesShotDown: number;
  kills: number;
  damageTaken: number;
  healsUsed: number;
  railTargetsHit: number;
  coversDestroyed: number;
  bossCancels: number;
  latchersCleared: number;
  pistolShots: number;
  shotgunShots: number;
  knifeSpent: number;
  evacuated: boolean;
}

export interface DepthCombatResult {
  outcome: 'victory' | 'evacuated' | 'defeated';
  nextHp: number;
  nextKnifeDurability: number;
  nextAmmo: Record<DepthWeaponId, WeaponAmmoState>;
  remainingEnemies: PersistedEnemySnapshot[];
  inventoryDelta: Record<string, number>;
  stats: DepthCombatStats;
}
