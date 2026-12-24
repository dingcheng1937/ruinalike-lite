import type { CorridorFpsCatalog, CorridorEncounter } from '../../../schema/corridor-fps.ts';
import type { CorridorRoomConfig } from '../../../combat-core/corridor-rooms.ts';
import type { AttacheCaseBoard } from '../../../shared/case/engine/case-board.ts';
import { FpsArenaEngine, type ArenaWaveDef } from './fps-arena-engine.ts';

export function makeSeededRng(seed: number): () => number {
  let s = (Math.floor(seed) || 1) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function configuredWave(
  catalog: CorridorFpsCatalog,
  key: string,
  wave: CorridorEncounter['waves'][number],
): ArenaWaveDef {
  return {
    key,
    label: wave.label,
    desc: wave.desc ?? '',
    props: wave.props,
    mutator: wave.mutator,
    enemies: wave.enemies.map(({ enemy, distance }) => ({
      spec: { ...catalog.enemies[enemy] },
      distance,
    })),
  };
}

export interface ArenaStart {
  grid: import('../../../schema/grid-case.ts').GridCaseCatalog;
  board: AttacheCaseBoard;
  wave: ArenaWaveDef;
  catalog?: CorridorFpsCatalog;
  room?: CorridorRoomConfig;
  seed: number;
  corridorSeed?: number;
  practice?: boolean;
  hp: number;
  maxHp: number;
  knife: number;
  magazines?: Record<string, number>;
}

export function startArena(input: ArenaStart) {
  const combat = new FpsArenaEngine(input.grid, {
    existingBoard: input.board,
    customWave: input.wave,
    ammoMode: 'grid',
    weaponPack: 'grid_loadout',
    usePlacedWeaponsOnly: true,
    tacticalMovement: true,
    initialHp: input.hp,
    maxHp: input.maxHp,
    initialKnife: input.knife,
    rng: makeSeededRng(input.seed),
    catalog: input.catalog,
  });
  if (input.practice) combat.room = 'corridor';
  if (input.magazines) {
    for (const [key, rounds] of Object.entries(input.magazines)) {
      const pool = combat.ammoPools[key];
      if (pool) pool.mag = Math.max(0, Math.min(rounds, pool.magMax));
    }
    combat.syncFromBoard();
  }
  combat.enableCorridor(input.corridorSeed ?? input.seed, input.room);
  return combat;
}
