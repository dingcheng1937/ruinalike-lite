import type {
  DepthCombatResult,
  PersistedEnemySnapshot,
} from './combat-types.ts';
import type { DepthCombatEngine } from './combat-engine.ts';

type ResultSource = Pick<
  DepthCombatEngine,
  'matchStatus' | 'enemies' | 'covers' | 'player' | 'inventoryDelta' | 'stats'
>;

/** Serialize the engine state into the headless-safe result consumed by hooks. */
export function exportCombatResult(engine: ResultSource): DepthCombatResult {
  const outcome =
    engine.matchStatus === 'VICTORY'
      ? 'victory'
      : engine.matchStatus === 'EVACUATED'
        ? 'evacuated'
        : 'defeated';

  const remainingEnemies: PersistedEnemySnapshot[] = engine.enemies
    .filter((enemy) => enemy.state !== 'DEAD' && enemy.hp > 0)
    .map((enemy) => ({
      uid: enemy.uid,
      archetypeId: enemy.archetypeId,
      slot: enemy.slot,
      depth: enemy.depth,
      hp: enemy.hp,
      maxHp: enemy.maxHp,
      anchor: enemy.anchor,
      crippledLegs: enemy.crippledLegs,
      disarmed: enemy.disarmed,
    }));

  return {
    outcome,
    covers: engine.covers.map((cover) => ({ ...cover })),
    nextHp: engine.player.hp,
    nextKnifeDurability: engine.player.knifeDurability,
    nextAmmo: {
      pistol: { ...engine.player.weapons.pistol },
      shotgun: { ...engine.player.weapons.shotgun },
    },
    remainingEnemies,
    inventoryDelta: { ...engine.inventoryDelta },
    stats: { ...engine.stats },
  };
}
