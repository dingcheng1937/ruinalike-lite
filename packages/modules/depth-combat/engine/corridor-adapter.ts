import type { CorridorFpsCatalog, CorridorEncounter } from '../../../schema/corridor-fps.ts';
import type { CorridorRoomConfig } from '../../../combat-core/corridor-rooms.ts';
import type { AttacheCaseBoard } from '../../../shared/case/engine/case-board.ts';
import {
  ENEMY_SPECS,
  FpsArenaEngine,
  type ArenaEnemySpec,
  type ArenaWaveDef,
} from './fps-arena-engine.ts';

export const BENCHMARK_SEEDS = [17, 8, 42, 9, 91, 106] as const;

export function loadingBayWave(
  front = 8,
  rear = 10,
  spec: ArenaEnemySpec = ENEMY_SPECS.infected,
): ArenaWaveDef {
  return {
    key: 'run_s1',
    room: 'loading',
    label: '装卸大厅 · 双线逼近',
    desc: '两名感染者从两翼稳步逼近。瞄准头部或腿部破势省弹，盲目泼射躯干会迅速耗尽备弹。',
    props: [{ kind: 'barrel', distance: 7.9, lane: 1 }],
    enemies: [
      { spec, distance: front },
      { spec, distance: rear },
    ],
  };
}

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
  fieldEquipment?:boolean;
  grid: import('../../../schema/grid-case.ts').GridCaseCatalog;
  board: AttacheCaseBoard;
  wave: ArenaWaveDef;
  catalog?: CorridorFpsCatalog;
  room?: CorridorRoomConfig;
  seed: number;
  corridorSeed?: number;
  practice?: boolean;
  restrainedTorsoPush?: boolean;
  hp: number;
  maxHp: number;
  knife: number;
  magazines?: Record<string, number>;
}

export function startArena(input: ArenaStart) {
  const combat = new FpsArenaEngine(input.grid, {
    existingBoard: input.board,fieldEquipment:input.fieldEquipment,
    customWave: input.wave,
    ammoMode: 'grid',
    weaponPack: 'grid_loadout',
    usePlacedWeaponsOnly: true,
    tacticalMovement: true,
    restrainedTorsoPush: input.restrainedTorsoPush,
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

export type Survivor = import('./fps-arena-engine.ts').CorridorSurvivor & {limbBreakHits?:number};
export function restoreEnemies(arena: FpsArenaEngine, remaining: Survivor[]) {
  const byUid = new Map(remaining.map((e) => [e.uid, e]));
  for (const e of arena.enemies) {
    const saved = byUid.get(e.uid);
    if (!saved || saved.specId !== e.spec.id) {
      e.hp = 0;
      continue;
    }
    e.hp = Math.min(e.spec.maxHp, saved.hp);
    e.shieldHp = Math.min(e.spec.maxShield ?? 0, saved.shieldHp);
    if (saved.limbBreakHits) {
      e.spec = { ...e.spec, limbBreakHits: saved.limbBreakHits };
      e.limbHits = { ...saved.limbHits };
    }
    if (e.spec.limbBreakHits && saved.limbHits.hand >= e.spec.limbBreakHits) {
      e.spec = {
        ...e.spec,
        ranged: false,
        range: 1.6,
        parts: e.spec.parts.filter((part) => part !== 'hand'),
      };
    }
  }
}

export function survivingEnemies(arena:FpsArenaEngine) {
  return arena.buildBattleReport().remainingEnemies?.map(e => ({
    ...e, limbBreakHits:arena.enemies.find(enemy => enemy.uid===e.uid)?.spec.limbBreakHits,
  }));
}
