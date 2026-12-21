import type { DepthEncounterDef, GridCaseCatalog } from '../../../packages/schema/index.ts';
import {
  weapons,
  type Loadout,
  type BeltWeapon,
} from '../../../packages/modules/depth-combat/engine/belt.ts';
import { ActionFight } from '../../../packages/modules/depth-combat/engine/action.ts';
import { Kit } from './kit.ts';

import type { Foe } from '../../../packages/modules/depth-combat/engine/track.ts';

class SurvivalFight extends ActionFight {
  override prepareShot(g: BeltWeapon) {
    if (!super.prepareShot(g)) return false;
    if (g.ammo) {
      const stack = this.board.placed.filter((i) => i.id === rounds[g.ammo!]).at(-1);
      if (stack) {
        stack.count = (stack.count ?? 1) - 1;
        if (!stack.count) {
          this.board.placed = this.board.placed.filter((i) => i !== stack);
          this.board.rebuildOccupancy();
        }
      }
    }
    return true;
  }
  override advanceEnemy(e: Foe) {
    const charging = e.charge > 0;
    super.advanceEnemy(e);

    if (charging || !e.charge) return;
    // Reserve the impact time before showing a windup. Never stall a visible attack.
    const impact = this.time + this.windup(e) - e.charge;
    if (
      this.living.some(
        (other) =>
          other !== e &&
          other.charge &&
          Math.abs(
            impact -
              (this.time + this.windup(other) - other.charge - (other.index > e.index ? 10 : 0)),
          ) < this.tuning.spacing,
      )
    ) {
      e.charge = 0;
      this.pursuit.delete(e.uid);
    }
  }
}

const rounds = { pistol: 'pistol_round', shotgun: 'shell_round' } as const;
type Route = {
  title: string;
  detail: string;
  cost?: number;
  items: string[];
  wave?: DepthEncounterDef;
  repair?: number;
};
export const seeds = [17, 8, 42, 9, 91, 106];
type Report = {
  name: string;
  hurt: number;
  pistol: number;
  shotgun: number;
  knife: number;
  meds: number;
  blocks: number;
  triggers: number;
  actions: number;
  parries: number;
  executions: number;
  injuries: string[];
  made: string[];
  reason: string;
  hp: number;
  interrupts: number;
  loot: string;
};
export class Run extends Kit {
  seed: number;
  routes: Route[][];
  selected?: Route;
  emergency = '';
  private ensureReserve() {
    if (this.canStart || this.guns.some((g) => g.ammo && this.count(rounds[g.ammo]))) return;
    if (this.count('combat_knife')) {
      this.load.knife = 8;
      this.emergency = '无可用武器，临时修刀至 8 耐久。';
    } else if (this.count('sls_pistol')) {
      this.issue(rounds.pistol, 4);
      this.emergency = '弹尽，应急补给手枪弹 × 4。';
    } else {
      this.issue(rounds.shotgun, 1);
      this.emergency = '弹尽，应急补给霰弹 × 1。';
    }
  }
  get choices() {
    return this.routes[this.reports.length - 1] ?? [];
  }
  get ammo() {
    const total = (id: string) => this.available(id).reduce((sum, i) => sum + (i.count ?? 1), 0);
    return { pistol: total(rounds.pistol), shotgun: total(rounds.shotgun) };
  }
  private issue(id: string, n = 1) {
    const cap = this.board.getDef(id)?.stackLimit ?? 1;
    for (let i = 0; i < n; i++) {
      const result = this.board.autoPlaceInBoard(id);
      if (!result.ok) {
        const item = this.board.tray.find((x) => x.uid === result.uid)!;
        item.count = Math.min(n - i, cap);
        i += item.count - 1;
      }
    }
  }
  stages: DepthEncounterDef[];
  reports: Report[] = [];
  phase: 'fight' | 'loot' | 'prep' | 'end' = 'prep';
  load: Loadout = {
    hp: 100,
    maxHp: 100,
    ammo: { pistol: 16, shotgun: 3 },
    knife: 40,
    bonus: 0,
    guard: { itemId: 'shield', threshold: 25 },
  };
  meds = 0;
  loot = '';
  fight!: ActionFight;
  constructor(
    catalog: GridCaseCatalog,
    waves: DepthEncounterDef[],
    seed: number,
    practice = false,
  ) {
    super(catalog);
    this.seed = seed;
    let state = seed;
    // Preserve the original mixed practice seed sequence independently of the route pool.
    const lookup = (id: string) => {
      const wave = waves.find((w) => w.id === id);
      if (!wave) throw new Error('缺少遭遇 ' + id);
      return wave;
    };
    const pool = ['rush', 'charge', practice ? 'practice' : 'cross', 'clinic'].map(lookup);
    const variants = pool.map((wave, i) => ({
      ...wave,
      name: i + 1 + ' / 3　' + wave.name + '　·　种子 ' + seed,
      wave: wave.wave.map((u) => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return { ...u, distance: u.distance! + ((state >>> 28) - 7) / 10 };
      }),
    }));
    const random = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
    const [first, shop, final, clinic] = variants;
    clinic.name = '2 / 3　' + pool[3].name + '　·　种子 ' + seed;
    this.stages = [first, shop, final];
    const order = (reverse: boolean, options: Route[]) => (reverse ? options.reverse() : options);
    const extra = random() < 0.5;
    const reverseRoutes = random() >= 0.5;
    const eventRoll = random();
    const safeRoll = random();
    const reverseEvents = random() >= 0.5;
    const heavy = random() > 0.5;
    const medical = heavy ? lookup('bruiser') : clinic;
    this.routes = [
      order(reverseRoutes, [
        {
          title: '机修间',
          detail: '投掷手 · 打手中断飞斧 ｜ 胜后获得机芯' + (extra ? '与 2 发手枪弹' : ''),
          wave: shop,
          items: ['core', ...(extra ? ['pistol_round', 'pistol_round'] : [])],
        },
        {
          title: '医务室',
          detail:
            (heavy ? '强壮感染者 · 重击 32，难以击飞' : '双近敌 · 小心夹击') +
            ' ｜ 胜后获得红草药' +
            (extra ? '' : '与绿草药'),
          wave: heavy
            ? { ...medical, name: '2 / 3　' + medical.name + '　·　种子 ' + seed }
            : clinic,
          items: extra ? ['red_herb'] : ['red_herb', 'green_herb'],
        },
      ]),
      order(reverseEvents, [
        eventRoll < 0.5
          ? {
              title: '撬开军械柜',
              detail: '刀耐久 −6 ｜ 霰弹 × 3',
              cost: 6,
              items: Array(3).fill('shell_round'),
            }
          : {
              title: '拆开弹药箱',
              detail: '刀耐久 −4 ｜ 手枪弹 × 8',
              cost: 4,
              items: Array(8).fill('pistol_round'),
            },
        safeRoll < 0.5
          ? {
              title: '安全屋 · 药箱',
              detail: '无需消耗 ｜ 红、绿草药各一株',
              items: ['red_herb', 'green_herb'],
            }
          : {
              title: '安全屋 · 工具台',
              detail: '无需消耗 ｜ 磨刀 +8，获得机芯',
              repair: 8,
              items: ['core'],
            },
      ]),
    ];
    if (practice) {
      this.load.knife = 30;
      this.stages = [final];
      this.stages[0].name = '练习　混合战　·　种子 ' + seed;
      this.phase = 'prep';
      this.board.autoPlaceInBoard('core');
    } else {
      this.issue(rounds.pistol, 16);
      this.issue(rounds.shotgun, 3);
      this.board.moveOnBoard(this.available(rounds.pistol)[0].uid, 1, 2, 0);
      this.board.moveOnBoard(this.available(rounds.pistol)[1].uid, 2, 2, 0);
    }
  }
  get stage() {
    return this.stages[this.reports.length];
  }
  available(id: string) {
    return this.board.placed.filter((i) => i.id === id && this.board.inBelt(i));
  }
  get guns() {
    return weapons(this.board);
  }
  get canStart() {
    const ammo = this.stages.length > 1 ? this.ammo : this.load.ammo;
    return this.guns.some((g) => (g.ammo ? ammo[g.ammo] > 0 : this.load.knife > 0));
  }
  start() {
    if (this.phase !== 'prep' || this.preview || !this.canStart) return;
    if (this.stages.length > 1) {
      this.load.ammo = this.ammo;
      this.board.tray = [];
    }
    this.phase = 'fight';
    const Fight = this.stages.length === 1 ? ActionFight : SurvivalFight;
    const b = (this.fight = new Fight(this.stage, this.board, this.load));
    b.readyWeapon();
  }
  finish(b: ActionFight) {
    if (b !== this.fight || !b.outcome || this.phase !== 'fight') return;
    const spent = this.board.placed.filter((i) => b.consumed.includes(i.uid));
    const last = b.strikes[0];
    const reason =
      b.outcome === 'defeated'
        ? last.enemy +
          ' ' +
          last.source +
          ' 致命' +
          (!b.used ? ' · 未握持武器' : !b.ammo.pistol && !b.ammo.shotgun ? ' · 弹药耗尽' : '')
        : '';
    this.reports.push({
      name: this.stage.name,
      hurt: b.damageTaken,
      hp: b.hp,
      pistol: this.load.ammo.pistol - b.ammo.pistol,
      shotgun: this.load.ammo.shotgun - b.ammo.shotgun,
      knife: b.stats.knifeSpent,
      meds: this.meds + spent.filter((i) => this.board.getDef(i)?.healAmount).length,
      blocks: spent.filter((i) => i.id === 'shield').length,
      interrupts: b.interrupts,
      actions: b.guns.reduce((n, g) => n + g.shots, 0) + b.stats.executions + b.stats.blocks,
      parries: b.stats.parries,
      executions: b.stats.executions,
      triggers:
        Object.values(b.activations).reduce((n, x) => n + x, 0) +
        b.strikes.filter((x) => x.effects.includes('护盾')).length,
      injuries: b.strikes
        .filter((x) => x.kind === 'hurt' && x.hp)
        .map((x) => x.source + ' −' + x.hp),
      made: this.made,
      reason,
      loot: this.loot,
    });
    this.spend(b.consumed);
    this.load = { ...this.load, combat: b.memory(), hp: b.hp, ammo: { ...b.ammo }, knife: b.knife };
    this.meds = 0;
    this.made = [];
    this.phase = reason || this.reports.length === this.stages.length ? 'end' : 'loot';
  }
  canTake(route: Route) {
    return (
      !route.cost || (this.available('combat_knife').length > 0 && this.load.knife >= route.cost)
    );
  }
  take(index: number) {
    const route = this.choices[index];
    if (this.phase !== 'loot' || !route || !this.canTake(route)) return;
    if (this.count('combat_knife'))
      this.load.knife = Math.min(100, this.load.knife - (route.cost ?? 0) + (route.repair ?? 0));
    if (route.wave) {
      this.stages[1] = route.wave;
      this.selected = route;
    } else {
      const items = [...(this.selected?.items ?? []), ...route.items];
      for (const id of new Set(items)) this.issue(id, items.filter((item) => item === id).length);
    }
    this.emergency = '';
    this.ensureReserve();
    this.loot = route.title;
    this.phase = 'prep';
  }
  heal(id = 'green_herb') {
    if (this.phase !== 'prep' || this.preview || this.load.hp >= this.load.maxHp) return;
    const item = this.available(id)[0];
    const amount = item && this.board.getDef(item)?.healAmount;
    if (!amount) return;
    this.load.hp = Math.min(this.load.maxHp, this.load.hp + amount);
    this.spend([item.uid]);
    this.meds++;
  }
}
