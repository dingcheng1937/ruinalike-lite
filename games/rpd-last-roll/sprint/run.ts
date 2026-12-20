import type { DepthEncounterDef, GridCaseCatalog } from '../../../packages/schema/index.ts';
import { weapons, type Loadout } from '../../../packages/modules/depth-combat/engine/belt.ts';
import { ActionFight } from '../../../packages/modules/depth-combat/engine/action.ts';
import { Kit } from './kit.ts';

export const rewards = ['机芯 × 1', '手枪弹 × 6', '草药 × 1'];
export const seeds = [17, 42, 73, 91, 106];
type Report = {
  name: string;
  hurt: number;
  pistol: number;
  shotgun: number;
  knife: number;
  meds: number;
  blocks: number;
  made: string[];
  reason: string;
  hp: number;
  interrupts: number;
  loot: string;
};
export class Run extends Kit {
  seed: number;
  stages: DepthEncounterDef[];
  reports: Report[] = [];
  phase: 'fight' | 'loot' | 'prep' | 'end' = 'fight';
  load: Loadout = {
    hp: 100,
    maxHp: 100,
    ammo: { pistol: 16, shotgun: 3 },
    knife: 30,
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
    this.stages = waves.map((wave, i) => ({
      ...wave,
      name: i + 1 + ' / 3　' + wave.name + '　·　种子 ' + seed,
      wave: wave.wave.map((u) => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return { ...u, distance: u.distance! + ((state >>> 28) - 7) / 10 };
      }),
    }));
    if (practice) {
      this.stages = this.stages.slice(-1);
      this.stages[0].name = '练习　混合战　·　种子 ' + seed;
      this.phase = 'prep';
      this.board.autoPlaceInBoard('core');
    } else this.start();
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
  start() {
    if ((this.reports.length && this.phase !== 'prep') || this.preview || !this.guns.length) return;
    this.phase = 'fight';
    const b = (this.fight = new ActionFight(this.stage, this.board, this.load));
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
      meds: this.meds + spent.filter((i) => i.id === 'green_herb').length,
      blocks: spent.filter((i) => i.id === 'shield').length,
      interrupts: b.interrupts,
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
  take(index: number) {
    if (this.phase !== 'loot' || !rewards[index]) return;
    this.loot = rewards[index];
    if (index === 1) this.load.ammo.pistol += 6;
    else this.board.autoPlaceInBoard(index === 0 ? 'core' : 'green_herb');
    this.phase = 'prep';
  }
  heal() {
    if (this.phase !== 'prep' || this.preview || this.load.hp >= this.load.maxHp) return;
    const item = this.available('green_herb')[0];
    if (!item) return;
    this.load.hp = Math.min(this.load.maxHp, this.load.hp + this.board.getDef(item)!.healAmount!);
    this.spend([item.uid]);
    this.meds++;
  }
}
