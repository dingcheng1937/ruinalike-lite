import {
  CORRIDOR_ROOMS,
  type CorridorRoomId,
} from '../../../packages/combat-core/corridor-rooms.ts';
import { AttacheCaseBoard } from '../../../packages/shared/case/engine/case-board.ts';
import {
  makeSeededRng,
  startArena,
} from '../../../packages/modules/depth-combat/engine/corridor-adapter.ts';
import {
  ENEMY_SPECS,
  type ArenaWaveDef,
} from '../../../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import {
  applyFpsRunPresetToBoard,
  createFpsRunCatalog,
} from '../../../packages/modules/depth-combat/engine/fps-run-catalog.ts';
import type { CorridorBattle } from '../../../packages/modules/corridor-fps/hooks.ts';

type Enemy = keyof typeof ENEMY_SPECS;
interface Wave {
  label: string;
  room: CorridorRoomId;
  enemies: Enemy[];
  alternate?: Enemy;
}

export const waves: Wave[] = [
  { label: '外围通道', room: 'narrow_corridor', enemies: ['infected', 'infected'] },
  {
    label: '货运大厅',
    room: 'wide_hall',
    enemies: ['latcher', 'infected', 'infected'],
    alternate: 'latcher',
  },
  {
    label: '联络岔口',
    room: 'junction',
    enemies: ['infected', 'thrower', 'infected'],
    alternate: 'latcher',
  },
  {
    label: '地下仓库',
    room: 'wide_hall',
    enemies: ['latcher', 'infected', 'thrower', 'infected'],
    alternate: 'thrower',
  },
  {
    label: '最后防线',
    room: 'sealed_room',
    enemies: ['brute', 'infected', 'latcher'],
    alternate: 'infected',
  },
];

export const cards = {
  power: {
    title: '碎甲弹头',
    art: 'heavy_round',
    tag: '火力',
    desc: '所有敌人受到的伤害增加 30%。',
  },
  plate: {
    title: '防弹插板',
    art: 'one_shot_shield',
    tag: '防护',
    desc: '敌人直接攻击的伤害降低 30%。',
  },
  trauma: {
    title: '战地急救',
    art: 'mixed_herb',
    tag: '急救',
    desc: '立即恢复 45 点生命，修复 40 点刀耐久。',
  },
  cache: {
    title: '军需空投',
    art: 'shell_round',
    tag: '补给',
    desc: '立即获得 12 发手枪弹与 5 发霰弹。',
  },
  vitality: {
    title: '强化草药',
    art: 'green_herb',
    tag: '生存',
    desc: '生命上限提高 25，并立即恢复 25 点生命。',
  },
  salvage: {
    title: '弹壳回收',
    art: 'precision_parts',
    tag: '补给',
    desc: '本次及以后每次整备额外补充 5 发手枪弹和 2 发霰弹。',
  },
  frost: {
    title: '低温陷阱',
    art: 'frost_mag',
    tag: '控制',
    desc: '敌人行进速度降低 25%，攻击前摇延长 25%。',
  },
  rush: {
    title: '背水一战',
    art: 'stagger_muzzle',
    tag: '冒险',
    desc: '立即失去 20 点生命，所有敌人受到的伤害增加 55%。',
  },
} as const;
export type Card = keyof typeof cards;

export class SurvivalRun {
  readonly seed: number;
  readonly grid = createFpsRunCatalog();
  readonly board = new AttacheCaseBoard(this.grid);
  readonly picked: Card[] = [];
  phase: 'title' | 'combat' | 'draft' | 'won' | 'lost' = 'title';
  battle?: CorridorBattle;
  choices: Card[] = [];
  cleared = 0;
  kills = 0;
  headshots = 0;
  hp = 100;
  maxHp = 100;
  knife = 100;
  private magazines: Record<string, number> = {};

  constructor(seed: number) {
    this.seed = seed;
    applyFpsRunPresetToBoard(this.board, 'precision_exec');
  }

  count(card: Card) {
    return this.picked.filter((id) => id === card).length;
  }

  get refill() {
    return { pistol: 7 + 5 * this.count('salvage'), shells: 2 + 2 * this.count('salvage') };
  }

  get needsReload() {
    return this.magazines.sls_pistol === 0;
  }

  ammo(id: 'pistol_round' | 'shell_round') {
    return this.board.placed.reduce(
      (sum, item) => sum + (item.id === id ? (item.count ?? 1) : 0),
      0,
    );
  }

  private supply(rounds: number, shells: number) {
    // Grid ammunition includes the loaded magazine. Cap reserves to leave room for both calibres.
    for (const [id, amount, limit] of [
      ['pistol_round', rounds, 40],
      ['shell_round', shells, 16],
    ] as const) {
      const n = Math.min(amount, limit - this.ammo(id));
      for (let i = 0; i < n; i++) this.board.autoPlaceInBoard(id);
    }
  }

  get next() {
    const wave = waves[this.cleared];
    if (!wave) return;
    const rng = makeSeededRng(this.seed + this.cleared * 113);
    const enemies = [...wave.enemies];
    if (wave.alternate && rng() < 0.5) enemies[enemies.length - 1] = wave.alternate;
    return { ...wave, enemies };
  }

  start() {
    const next = this.next;
    if (!next || this.phase !== 'title') return;
    const room = { ...CORRIDOR_ROOMS[next.room], canEvacuate: false };
    const seed = this.seed + this.cleared;
    const rng = makeSeededRng(seed);
    const frost = this.count('frost');
    const wave: ArenaWaveDef = {
      key: 'survival-' + this.cleared,
      label: next.label,
      desc: '消灭全部敌人',
      enemies: next.enemies.map((id, i) => {
        const spec = ENEMY_SPECS[id];
        return {
          distance: Math.min(room.forwardWall - 1, 7 + i * 1.65 + rng() * 1.5),
          spec: {
            ...spec,
            // No exploration clue is available here. The elite still has torso armour.
            hidden: false,
            // A fresh pistol magazine should handle both opening enemies with careful shots.
            maxHp: Math.round(spec.maxHp * (spec.elite ? 0.72 : 0.6)),
            speed: spec.speed * 0.75 ** frost,
            windupMs: Math.round(spec.windupMs * 1.25 ** frost),
            damage: Math.round(spec.damage * 0.7 ** this.count('plate')),
          },
        };
      }),
    };
    const arena = startArena({
      grid: this.grid,
      board: this.board,
      wave,
      room,
      seed,
      hp: this.hp,
      maxHp: this.maxHp,
      knife: this.knife,
      magazines: this.magazines,
    });
    for (const enemy of arena.enemies) {
      enemy.damageTakenMult = 1 + 0.3 * this.count('power') + 0.55 * this.count('rush');
    }
    // All waves, including the last, settle on clearance without a walk to the exit.
    this.battle = {
      arena,
      wave,
      more: true,
      notices: [
        '第 ' + (this.cleared + 1) + ' / ' + waves.length + ' 波　' + wave.label,
        ...(next.enemies.includes('brute') ? ['精英躯干有重甲，瞄准头部'] : []),
      ],
    };
    this.phase = 'combat';
  }

  settle() {
    const arena = this.battle?.arena;
    if (this.phase !== 'combat' || !arena?.outcome) return;
    this.hp = Math.max(0, Math.round(arena.hp));
    this.knife = arena.knife;
    this.headshots += arena.stats.headshots;
    this.kills += arena.enemies.filter((e) => e.hp <= 0).length;
    this.magazines = Object.fromEntries(
      Object.entries(arena.ammoPools).map(([id, pool]) => [id, pool.mag]),
    );
    this.battle = undefined;
    if (!this.hp || arena.outcome !== 'victory') {
      this.phase = 'lost';
      return;
    }
    this.cleared++;
    if (this.cleared === waves.length) {
      this.phase = 'won';
      return;
    }
    this.phase = 'draft';
    const rng = makeSeededRng(this.seed + 997 * this.cleared);
    const pool = (Object.keys(cards) as Card[]).filter((id) => {
      if (id === 'rush') return this.hp > 20;
      if (id === 'trauma') return this.hp < this.maxHp || this.knife < 100;
      if (id === 'salvage') return this.cleared < waves.length - 1 && !this.count(id);
      if (id === 'cache')
        return (
          this.ammo('pistol_round') + this.refill.pistol < 40 ||
          this.ammo('shell_round') + this.refill.shells < 16
        );
      return true;
    });
    const first =
      this.hp < 45
        ? 'trauma'
        : this.ammo('pistol_round') < 8 && this.ammo('shell_round') < 4
          ? 'cache'
          : null;
    this.choices = [];
    while (this.choices.length < 3) {
      const index =
        !this.choices.length && first ? pool.indexOf(first) : Math.floor(rng() * pool.length);
      this.choices.push(...pool.splice(index, 1));
    }
  }

  choose(id: Card) {
    if (this.phase !== 'draft' || !this.choices.includes(id)) return;
    this.picked.push(id);
    if (id === 'trauma') {
      this.hp = Math.min(this.maxHp, this.hp + 45);
      this.knife = Math.min(100, this.knife + 40);
    }
    if (id === 'vitality') {
      this.maxHp += 25;
      this.hp += 25;
    }
    if (id === 'rush') this.hp -= 20;
    this.supply(
      this.refill.pistol + (id === 'cache' ? 12 : 0),
      this.refill.shells + (id === 'cache' ? 5 : 0),
    );
    this.choices = [];
    this.phase = 'title';
    this.start();
  }
}
