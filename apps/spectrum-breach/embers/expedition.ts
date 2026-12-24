import { CORRIDOR_ROOMS } from '../../../packages/combat-core/corridor-rooms.ts';
import { AttacheCaseBoard } from '../../../packages/shared/case/engine/case-board.ts';
import {
  startArena,
  restoreEnemies,
  survivingEnemies,
  type Survivor,
} from '../../../packages/modules/depth-combat/engine/corridor-adapter.ts';
import {
  ENEMY_SPECS,
  type ArenaWaveDef,
} from '../../../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import { createFpsRunCatalog } from '../../../packages/modules/depth-combat/engine/fps-run-catalog.ts';
import { equipKit } from '../../../packages/modules/depth-combat/engine/field-kit.ts';
import type { CorridorBattle } from '../../../packages/modules/corridor-fps/hooks.ts';

export class Expedition {
  seed: number;
  catalog = createFpsRunCatalog();
  board = new AttacheCaseBoard(this.catalog);
  lockedIngredients = new Set<string>();
  battle?: CorridorBattle;
  hp = 100;
  knife = 100;
  stageIndex = 0;
  totalStages = 1;
  magazines: Record<string, number> = {};
  remaining?: Survivor[];
  constructor(seed: number) {
    this.seed = seed;
    equipKit(this.board, true);
  }
  get nextWave(): ArenaWaveDef {
    return {
      key: 'control',
      label: '开放房对照',
      desc: '越后线撤退或清场后离开',
      enemies: [{ spec: { ...ENEMY_SPECS.infected }, distance: 8 }],
    };
  }
  start() {
    if (this.battle || this.hp <= 0) return;
    const wave = this.nextWave;
    const arena = startArena({
      wave,
      board: this.board,
      grid: this.catalog,
      room: CORRIDOR_ROOMS.wide_hall,
      seed: this.seed + this.stageIndex,
      hp: this.hp,
      maxHp: 100,
      knife: this.board.placed.some((i) => i.id === 'combat_knife') ? this.knife : 0,
      magazines: this.magazines,
    });
    if (this.remaining) restoreEnemies(arena, this.remaining);
    this.board.history.clear();
    this.battle = { arena, wave, more: false, notices: [wave.label] };
  }
  settle() {
    const arena = this.battle?.arena;
    if (!arena?.outcome) return;
    this.hp = Math.max(0, Math.round(arena.hp));
    if (this.board.placed.some((i) => i.id === 'combat_knife')) this.knife = arena.knife;
    this.magazines = Object.fromEntries(
      Object.entries(arena.ammoPools).map(([id, p]) => [id, p.mag]),
    );
    this.remaining = arena.outcome === 'evacuated' ? survivingEnemies(arena) : undefined;
    this.battle = undefined;
  }
}
