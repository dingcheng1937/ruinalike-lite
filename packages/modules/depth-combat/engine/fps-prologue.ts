import { ROGUELITE_ENEMY_SPECS as foes, type ArenaWaveDef, type FpsArenaEngine } from './fps-arena-engine.ts';
import type { FpsRunController } from './fps-run.ts';
import { groundTray, organizeLoot, pickupFromGround, transferKit } from './field-kit.ts';
import type { AttacheCaseBoard } from '../../../shared/case/engine/case-board.ts';

// A rehearsal never draws from the player's encounter RNG. The actual run
// starts at stage zero with the chosen seed and the layout taken to the lift.
export const PROLOGUE_SEED = 17;
type Scene = {
  wave: ArenaWaveDef;
  weapon?: string;
  supplies?: [string, number][];
  intro: string;
  tip: string;
  after: string;
};

const scenes: Scene[] = [
  {
    wave: {
      key: 'loading_dock', label: '失守的装卸区', room: 'corridor', corridorRoom: 'narrow_corridor',
      desc: '往维修间走。先活过这条走廊。',
      enemies: [{ spec: { ...foes.infected, maxHp: 40 }, distance: 6 }], props: [],
    },
    intro: '卷帘门在身后落下。你的装备全在门外，前面只剩一条通往维修间的窄道。',
    tip: '鼠标转头，WASD 移动，Shift 加方向键闪避。靠近后用左键或 V 出拳，空格格挡。',
    after: '维修间的柜门开着。里面有两个基础包和一堆零件，够做一把刀和一张弓。',
  },
  {
    wave: {
      key: 'workshop', label: '维修间', room: 'corridor', corridorRoom: 'narrow_corridor',
      desc: '制作小刀、木弓和木箭。远处射腿，靠近切刀。',
      enemies: [{ spec: { ...foes.infected, maxHp: 58 }, distance: 8 }], props: [],
    },
    weapon: 'bow',
    intro: '门外又有脚步声。先用木弓争取距离，等它逼近再拔刀。',
    tip: '按住右键瞄准，再按住左键拉弓，松开放箭。射腿减速，近身按 V 用刀。',
    after: '货架后压着一把弩和三支短弩矢。收起用不到的武器，给弩腾出连续六格。',
  },
  {
    wave: {
      key: 'freight', label: '货运通道', room: 'loading', corridorRoom: 'wide_hall',
      desc: '装上简易弩和短弩矢。射击后按 R 上弦。',
      enemies: [{ spec: { ...foes.thrower, maxHp: 52 }, distance: 7.5 }],
      props: [{ kind: 'electric_box', distance: 6.4, lane: 1 }],
    },
    weapon: 'crossbow', supplies: [['crossbow', 1], ['bolt', 3]],
    intro: '投斧手守着货道。绕过掩体，射击电箱能短暂麻痹附近的敌人。',
    tip: '右键瞄准，左键发射，R 再次上弦。飞斧来时按 E 蹲下，也可将它击落。',
    after: '警卫岗里有一把空枪、四发子弹和一个瞄具。枪和弹药都要装进装备栏。',
  },
  {
    wave: {
      key: 'guard_post', label: '升降梯前室', room: 'corridor', corridorRoom: 'junction',
      desc: '给手枪装弹。扑抓不能格挡，按 E 蹲避。',
      enemies: [{ spec: { ...foes.latcher, maxHp: 48 }, distance: 8 }],
      props: [{ kind: 'barrel', distance: 6.6, lane: -1 }],
    },
    weapon: 'sls_pistol', supplies: [['sls_pistol', 1], ['pistol_round', 4], ['laser_sight', 1]],
    intro: '升降梯还没到，扑击者正从油桶后靠近。击中油桶能波及近处目标，小心别伤到自己。',
    tip: '按 R 装弹，右键举枪，等准星收紧再点射。扑抓按 E 蹲避，被抓连按 F。',
    after: '梯门打开了。先挑一件战利品，或者停下来处理伤口。接着可以去黑市换物。',
  },
];

const lift: ArenaWaveDef = {
  key: 'lift', label: '升降梯', desc: '决定第一房使用的装备。主背包里的物品也会一起带走。',
  enemies: [], props: [],
};
type Checkpoint = {
  hp: number;
  layout: ReturnType<AttacheCaseBoard['snapshotLayout']>;
  locked: string[];
};

/** Only sequences fixed encounters. The regular run owns combat, loot and trade. */
export class FpsPrologue {
  private readonly run: FpsRunController;
  private checkpoint: Checkpoint;
  index = 0;
  get scene() { return scenes[this.index]; }
  get atLift() { return this.index === scenes.length; }

  constructor(run: FpsRunController) {
    this.run = run;
    run.board.restoreLayout({ bags: [], placed: [], tray: [] });
    run.nextWave = this.scene.wave;
    this.checkpoint = this.capture();
  }

  private capture(): Checkpoint {
    const { hp, board, lockedIngredients } = this.run;
    board.history.clear();
    return { hp, layout: board.snapshotLayout(), locked: [...lockedIngredients] };
  }

  selectWeapon(combat: FpsArenaEngine) {
    const slot = combat.slots.findIndex(s => s.kind === 'weapon' && s.weaponId === this.scene.weapon);
    if (slot >= 0) combat.selectSlot(slot);
  }

  retry() {
    const run = this.run;
    run.activeCombat = null;
    run.phase = 'prep';
    run.outcome = run.extractionStatus = null;
    run.reports.length = this.index;
    run.hp = this.checkpoint.hp;
    run.board.restoreLayout(this.checkpoint.layout);
    run.board.history.clear();
    run.lockedIngredients.clear();
    for (const uid of this.checkpoint.locked) run.lockedIngredients.add(uid);
  }

  advance() {
    const run = this.run;
    if (run.phase !== 'report') return;
    if (this.index === scenes.length - 1) {
      run.advanceFromReport();
      return;
    }
    this.index++;
    run.phase = 'prep';
    run.nextWave = this.scene.wave;
    if (this.index === 1) run.prepareKit(true);
    for (const [item, count] of this.scene.supplies ?? []) run.board.addItemToTray(item, count);
    const pistol = run.board.tray.find(i => i.id === 'sls_pistol');
    if (pistol) pistol.loaded = 0;
    organizeLoot(run.board);
    // A checkpoint must remain playable even after a costly victory.
    run.hp = Math.max(run.hp, Math.ceil(run.maxHp / 2));
    this.checkpoint = this.capture();
  }

  leaveShop() {
    if (this.run.phase !== 'shop') return;
    this.run.currentShopOffers = [];
    this.run.phase = 'prep';
    this.run.nextWave = lift;
    this.index = scenes.length;
    this.checkpoint = this.capture();
  }
}

// The arena owns magazine limits and ammo counts. Carry its allocation, never
// add loaded rounds to the physical stacks a second time.
export function prologueMagazines(board: AttacheCaseBoard) {
  return Object.fromEntries(board.placed.flatMap(i =>
    i.loaded === undefined ? [] : [[i.id, i.loaded] as const]));
}

export function rememberPrologueMagazines(combat: FpsArenaEngine) {
  for (const item of combat.board.placed) {
    if (item.id !== 'crossbow' && item.id !== 'sls_pistol') continue;
    const pool = combat.ammoPools[item.id];
    if (pool) item.loaded = pool.mag;
  }
}

const essentials = [
  [],
  ['simple_knife', 'bow', 'arrow'],
  ['crossbow', 'bolt'],
  ['sls_pistol', 'pistol_round'],
];
const recipes: Record<string, [string, string]> = {
  simple_knife: ['craft_simple_knife', '用铁片和布条做一把能格挡的小刀。'],
  bow: ['craft_bow', '用木板和绳子做一张木弓。'],
  arrow: ['craft_arrow', '把木条束削成四支箭，放在装备栏才能射击。'],
};

export function prologueTask(board: AttacheCaseBoard, index: number) {
  const required = essentials[index] ?? [];
  for (const id of required) {
    if (board.placed.some(i => i.id === id)) continue;
    const stored = board.tray.find(i => i.id === id);
    const name = board.itemsById[id].name;
    if (!stored) {
      const recipe = recipes[id];
      return recipe
        ? { recipe: recipe[0], text: recipe[1], label: '制作' + name }
        : { text: '必需物资已用完。重试本段可恢复出发前的背包。' };
    }
    if (transferKit(board.fork(), stored.uid)) {
      // Prefer to keep a usable melee fallback while making room for the next weapon.
      const spare = board.placed.find(i => !required.includes(i.id) && i.id !== 'simple_knife')
        ?? board.placed.find(i => !required.includes(i.id));
      if (spare) return {
        item: spare, label: '收起' + board.getDef(spare)!.name,
        text: '装备栏只有 12 格。先把旧装备收回主背包，物品会保留。',
      };
      return { text: '拖动整理出连续空格，按 R 旋转物品。也可以重试本段。' };
    }
    return {
      item: stored, label: '装备' + name,
      text: '双击'+ name + '放进装备栏。拖动时按 R 旋转，Esc 取消。',
    };
  }
  for (const spilled of groundTray(board)) {
    if (!pickupFromGround(board.fork(), spilled.uid)) {
      const name = board.itemsById[spilled.id].name;
      return {
        item: spilled,
        label: '装回' + name,
        text: '主背包已腾出空间，把地面暂存的' + name + '装回主背包带走。',
      };
    }
  }
}
