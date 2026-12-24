import { applyClues } from './clues.ts';
import type { HeadlessModuleHooks } from '../../core/engine/module-hooks.ts';
import { AttacheCaseBoard } from '../../shared/case/engine/case-board.ts';
import { GRID_CASE_MODULE_ID } from '../../shared/case/id.ts';
import { configuredWave, startArena } from '../depth-combat/engine/corridor-adapter.ts';
import type {
  ArenaWaveDef,
  CorridorSurvivor,
  FpsArenaEngine,
} from '../depth-combat/engine/fps-arena-engine.ts';

export const FPS_ID = 'corridor-fps';
type Outcome = NonNullable<FpsArenaEngine['outcome']>;
export interface CorridorBattle {
  arena: FpsArenaEngine;
  wave: ArenaWaveDef;
  more: boolean;
  notices: string[];
}
type Survivor = CorridorSurvivor & { limbBreakHits?: number };
interface EncounterState {
  wave: number;
  cleared?: boolean;
  remaining?: Survivor[];
}
export interface CorridorState {
  knife: number;
  magazines: Record<string, number>;
  encounters: Record<string, EncounterState>;
}
function initial(): CorridorState {
  return { knife: 100, magazines: {}, encounters: {} };
}

function restoreEnemies(arena: FpsArenaEngine, remaining: Survivor[]) {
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

// Walkthrough steps explicitly choose a branch. No simulated result is accepted from the browser.
type WalkthroughResponse = { headless: true; stepOptions?: { combatOutcome?: Outcome } };
function scriptedOutcome(arena: FpsArenaEngine, response: WalkthroughResponse) {
  const result = response.stepOptions?.combatOutcome ?? 'victory';
  if (result === 'evacuated' && !arena.corridor?.room?.canEvacuate) throw Error('封闭房间不能撤退');
  if (result === 'defeated') arena.hp = 0;
  arena.outcome = result;
}

export const corridorFpsHooks: HeadlessModuleHooks = {
  id: FPS_ID,
  version: '1.0.0',
  dependencies: [GRID_CASE_MODULE_ID],
  initModuleState: initial,
  inkTags: {
    async fpsCombat(value, ctx) {
      const key = value.trim();
      const bundle = ctx.getBundle?.();
      const grid = bundle?.gridCase;
      const catalog = bundle?.corridorFps;
      const encounter = catalog?.encounters[key];
      if (!catalog || !grid || !encounter || !Object.hasOwn(catalog.encounters, key))
        throw Error('未配置走廊遭遇或手提箱 ' + key);
      const prev = (ctx.getModuleState?.(FPS_ID) as CorridorState | undefined) ?? initial();
      const state = { ...prev, encounters: { ...prev.encounters } };
      const saved = Object.hasOwn(state.encounters, key) ? state.encounters[key] : undefined;
      if (saved?.cleared) {
        ctx.jumpToKnot(encounter.victoryKnot);
        return;
      }
      let hp = ctx.getFlagNumber('status.hp');
      if (hp <= 0) {
        ctx.jumpToKnot(encounter.defeatedKnot);
        return;
      }
      const board = AttacheCaseBoard.deserialize(ctx.getModuleState?.(GRID_CASE_MODULE_ID), grid);
      const knifeEquipped = board.placed.some(
        (item) => catalog.weapons[item.id]?.resType === 'durability',
      );
      for (let i = saved?.wave ?? 0; i < encounter.waves.length; i++) {
        const wave = configuredWave(catalog, key + '_' + i, encounter.waves[i]);
        const more = i + 1 < encounter.waves.length;
        const arena = startArena({
          grid,
          board,
          wave,
          catalog,
          room: catalog.rooms[encounter.room],
          seed: 42 + i,
          hp,
          maxHp: 100,
          knife: knifeEquipped ? state.knife : 0,
          magazines: state.magazines,
        });
        if (saved?.wave === i && saved.remaining) restoreEnemies(arena, saved.remaining);
        const notices = applyClues(arena, encounter.clueRules ?? [], ctx);
        const request: CorridorBattle = { arena, wave, more, notices };
        const response = await ctx.openInteraction?.<WalkthroughResponse | true>(FPS_ID, request);
        if (!response) return; // Session replaced while the modal was open.
        if (response !== true) scriptedOutcome(arena, response);
        const outcome = arena.outcome;
        if (!outcome) throw Error('走廊战斗尚未结算');
        hp = Math.max(0, Math.round(arena.hp));
        if (knifeEquipped) state.knife = arena.knife;
        state.magazines = Object.fromEntries(
          Object.entries(arena.ammoPools).map(([id, pool]) => [id, pool.mag]),
        );
        if (outcome === 'victory' && more) continue;
        if (outcome === 'victory') {
          state.encounters[key] = { wave: i, cleared: true };
          for (const s of encounter.supplies ?? []) board.addItemToTray(s.item, s.count);
        } else if (outcome === 'evacuated') {
          state.encounters[key] = {
            wave: i,
            remaining: arena.buildBattleReport().remainingEnemies?.map((e) => ({
              ...e,
              limbBreakHits: arena.enemies.find((enemy) => enemy.uid === e.uid)?.spec.limbBreakHits,
            })),
          };
        }
        ctx.setFlag('status.hp', hp);
        ctx.setModuleState?.(GRID_CASE_MODULE_ID, board.serialize());
        ctx.setModuleState?.(FPS_ID, state);
        ctx.jumpToKnot(encounter[`${outcome}Knot`]);
        return;
      }
    },
  },
};
