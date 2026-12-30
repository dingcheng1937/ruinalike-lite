import type { CorridorFpsCatalog, CorridorEncounter } from '../../../schema/corridor-fps.ts';
import type { CorridorRoomConfig } from '../../../combat-core/corridor-rooms.ts';
import type { AttacheCaseBoard } from '../../../shared/case/engine/case-board.ts';
import { FpsArenaEngine, type ArenaWaveDef, type FpsArenaOptions } from './fps-arena-engine.ts';
import { FULL_MELEE_TRIAL_FLAGS, NO_MELEE_FLAGS, type MeleeFeatureFlags } from './drill-corridor.ts';
import { MeleeYard } from './melee-yard.ts';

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
  weaponBases?: FpsArenaOptions['weaponBases'];
  room?: CorridorRoomConfig;
  seed: number;
  corridorSeed?: number;
  practice?: boolean;
  meleeTrial?: boolean;
  meleeFeatures?: Readonly<MeleeFeatureFlags>;
  restrainedTorsoPush?: boolean;
  actionModel?: import('./fps-arena-types.ts').ArenaActionModel;
  recordTimeline?: boolean;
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
    actionModel: input.actionModel,
    recordTimeline: input.recordTimeline,
    initialHp: input.hp,
    maxHp: input.maxHp,
    initialKnife: input.knife,
    rng: makeSeededRng(input.seed),
    catalog: input.catalog,
    weaponBases: input.weaponBases,
  });
  if (input.practice) combat.room = 'corridor';
  if (input.magazines) {
    for (const [key, rounds] of Object.entries(input.magazines)) {
      const pool = combat.ammoPools[key];
      if (pool) pool.mag = Math.max(0, Math.min(rounds, pool.magMax));
    }
    combat.syncFromBoard();
  }
  const features =
    input.meleeFeatures ??
    (input.practice && input.meleeTrial ? FULL_MELEE_TRIAL_FLAGS : NO_MELEE_FLAGS);
  const yard = input.practice && input.wave.realtime?.fixedBarrel ? new MeleeYard('barrel', input.room) : undefined;
  combat.enableCorridor(
    input.corridorSeed ?? input.seed,
    yard?.room ?? input.room,
    features,
    !!input.practice && !!(input.meleeTrial || input.meleeFeatures),
  );
  yard?.install(combat);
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
