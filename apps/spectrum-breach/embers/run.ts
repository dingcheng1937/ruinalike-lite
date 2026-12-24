import { parseShape, rotateShape } from '../../../packages/shared/case/engine/shape.ts';
type Stock = Record<string, number>;
type Recipe = [string, Stock, number, number?];
type Gear = { k: string; x: number; y: number; w: number; h: number; n: number; r: number };
export interface EmbersRun {
  seed: number;
  variant: string;
  luck: string;
  build: number;
  step: number;
  hp: number;
  dur: Stock;
  bag: Stock;
  gear: Gear[];
  main: string;
  kills: number;
  shots: number;
  hits: number;
  parries: number;
  crafts: number;
  repairs: number;
  retreats: number;
  clock: number;
  mag: number;
  loaded: string | null;
  boltType: string;
  up: string;
  mod: string;
  aid: boolean;
  sub: boolean;
  saved: unknown[] | null;
  swapped: boolean;
  picked: string;
  drop: string;
  evaded: boolean;
  usedGrip: boolean;
  usedSight: boolean;
}
export const weapons = ['knife', 'bow', 'cross', 'gun'];
export const names: Record<string, string> = {
  knife: '简易匕首',
  bow: '简易弓',
  cross: '简易弩',
  gun: '基础手枪',
  wood: '木板',
  iron: '铁片',
  rope: '绳子',
  cloth: '布条',
  twig: '木条束',
  lock: '弩机',
  green: '绿草',
  red: '红草',
  med: '混合草药',
  arrow: '木箭',
  bolt: '短弩矢',
  ap: '破甲弩矢',
  ammo: '手枪弹',
  kit: '弹药组件包',
  plate: '加固片',
  part: '精密零件',
  mod: '配件',
};
export const notes: Record<string, string> = {
  knife: '1×2 · 每击 20，精防后主手反刺 40',
  bow: '1×3 · 速射 15，满弓 30，射腿控距',
  cross: '2×3 · 单发 50，预装一矢，命中可断投掷',
  gun: '2×2 · 单发 40，弹匣 6，收束后打手',
  green: '恢复 35，可与红草合成',
  red: '搭配绿草使用',
  med: '恢复 75 点生命',
  arrow: '弓用，单格 8 支',
  bolt: '弩用，单格 6 支',
  ap: '对盾伤害 ×2.5，单格 4 支',
  ammo: '手枪备用弹，单格 10 发',
};
export const upgrades: Record<string, string[][]> = {
  knife: [
    ['加固匕首', '耐久上限 6 → 10'],
    ['战术匕首', '普通格挡只耗 1 点'],
  ],
  bow: [
    ['强化弓', '耐久上限 4 → 8'],
    ['快拉弓', '满蓄 0.80 → 0.60 秒'],
  ],
  cross: [
    ['重型弩', '削减架势 25 → 35'],
    ['快装弩', '装填 1.80 → 1.35 秒'],
  ],
  gun: [
    ['稳定枪托', '点射间隔 0.32 → 0.26 秒'],
    ['快拔机构', '举枪 0.20 → 0.10 秒'],
  ],
};
export const mods: Record<string, string[][]> = {
  knife: [
    ['耐用刀柄', '每波首次普通格挡少耗 1，最低 1'],
    ['护手', '反刺窗口延长至 0.95 秒'],
  ],
  bow: [
    ['箭托', '搭箭缩短至 0.10 秒'],
    ['轻弓带', '拉弓时移动减速降至 10%'],
  ],
  cross: [
    ['棘轮扣', '装填过半被打断保留一半进度'],
    ['轻型瞄具', '每波首次举弩只需 0.10 秒'],
  ],
  gun: [
    ['激光瞄具', '瞄准收束加快 55%'],
    ['快装弹夹', '换弹缩短至 1.15 秒'],
  ],
};
export const recipes: Recipe[] = [
  ['knife', { iron: 1, cloth: 1 }, 1],
  ['bow', { wood: 1, rope: 1 }, 1],
  ['arrow', { twig: 1 }, 4],
  ['cross', { lock: 1, wood: 1 }, 1, 1],
  ['bolt', { twig: 1 }, 3, 1],
  ['ap', { twig: 1, iron: 1 }, 2, 1],
  ['med', { green: 1, red: 1 }, 1, 1],
  ['ammo', { kit: 1 }, 3, 2],
];
export const supplies: [string, Stock, string][] = [
  ['枪弹', { kit: 1 }, '组件包 ×1，可制 3 发'],
  ['箭矢', { twig: 1 }, '木箭 4 / 弩矢 3'],
  ['维修', { iron: 1, rope: 1 }, '铁片、绳子各 1'],
  ['医疗', { green: 1 }, '绿草 ×1，恢复 35'],
];
export const stages = ['空手求生', '投掷威胁', '封锁线 A', '交叉火力 B', '最后防线 C'];
export const foes = {
  walker: ['感染者', 60, 1.1, 20, 0.95, '近战 · 满弓打腿可延迟攻击'],
  thrower: ['投掷手', 50, 1.9, 25, 0.6, '射手打断投掷，飞斧可挡'],
  pup: ['幼体', 35, 0.88, 12, 1.5, '快速接近，手枪一发'],
  brute: ['重甲电锯', 150, 1.85, 32, 0.78, '半血狂暴，重型弩两矢破势'],
  regen: ['再生体', 90, 1.25, 19, 0.86, '每半秒回 9，精准命中头部抑制 2 秒'],
  shield: ['能量盾卫', 85, 1.45, 24, 0.8, '护盾 110，破甲矢或精防后打本体'],
};
export const builds: [string, string, number, number, string][] = [
  ['反击刀', 'knife', 0, 1, '精防反刺 · 枪械应急'],
  ['快拉弓', 'bow', 1, 0, '蓄力控腿 · 切刀脱困'],
  ['快装弩', 'cross', 1, 0, '预装首击 · 中断续装'],
  ['快拔手枪', 'gun', 1, 0, '精准转火 · 点射补刀'],
];
export const limits: Stock = { arrow: 8, bolt: 6, ap: 4, ammo: 10, med: 1, green: 1 };
const base: Stock = { knife: 6, bow: 4, cross: 6 };
export const maxDur = (s: EmbersRun, k: string) =>
  (base[k] || 0) + (s.up === k + '0' && k !== 'cross' ? 4 : 0);
export const upName = (s: EmbersRun, k: string) =>
  s.up?.slice(0, -1) === k ? upgrades[k][Number(s.up.at(-1))][0] : names[k];
export const modName = (s: EmbersRun) =>
  s.mod ? mods[s.mod.slice(0, -1)][Number(s.mod.at(-1))][0] : '配件';
export const packText = (o: Stock) =>
  Object.entries(o)
    .map(([k, n]) => names[k] + ' ×' + n)
    .join(' · ');
export function add(s: EmbersRun, obj: Stock) {
  for (const [k, n] of Object.entries(obj)) s.bag[k] = (s.bag[k] || 0) + n;
}
export function pay(s: EmbersRun, obj: Stock) {
  for (const [k, n] of Object.entries(obj)) {
    s.bag[k] -= n;
    if (!s.bag[k]) delete s.bag[k];
  }
}
// Inventory is the total stock. Each equipped stack reserves a bounded portion.
export const slot = (s: EmbersRun, k: string) => s.gear.find((i) => i.k === k);
export function spend(s: EmbersRun, k: string, n = 1) {
  const i = slot(s, k);
  if (i) {
    i.n -= n;
    if (i.n <= 0) remove(s, k);
  }
  pay(s, { [k]: n });
}
export function remove(s: EmbersRun, k: string) {
  s.gear = s.gear.filter((i) => i.k !== k);
}
export function shape(k: string, r = 0) {
  const pattern =
    (
      { knife: '▣▣', bow: '▣▣▣', cross: '▣▣▣\n▣▣▣', gun: '▣▣\n▣▣', mod: '▣☆' } as Record<
        string,
        string
      >
    )[k] || '▣';
  return rotateShape(parseShape(pattern), r);
}
export function at(s: EmbersRun, x: number, y: number, except?: string) {
  return s.gear.find(
    (i) => i.k !== except && x >= i.x && x < i.x + i.w && y >= i.y && y < i.y + i.h,
  );
}
export function linked(s: EmbersRun) {
  const m = slot(s, 'mod');
  if (!m || !s.mod) return false;
  const pt = shape('mod', m.r).buffPoints[0];
  return at(s, m.x + pt.x, m.y + pt.y)?.k === s.mod.slice(0, -1);
}
export function equip(s: EmbersRun, k: string, x: number, y: number, r = 0) {
  if (!s.bag[k] || (!weapons.includes(k) && !limits[k] && k !== 'mod')) return false;
  const { width: w, height: h, cells } = shape(k, r);
  if (x < 0 || y < 0 || x + w > 5 || y + h > 2 || cells.some((c) => at(s, x + c.x, y + c.y, k)))
    return false;
  remove(s, k);
  s.gear.push({ k, x, y, w, h, r, n: Math.min(s.bag[k], limits[k] || 1) });
  return true;
}
export function fit(s: EmbersRun, k: string) {
  for (let y = 0; y < 2; y++)
    for (let x = 0; x < 5; x++)
      for (let r = 0; r < (k === 'mod' ? 4 : 2); r++) {
        if (equip(s, k, x, y, r)) {
          if (k !== 'mod' || linked(s)) return true;
          remove(s, k);
        }
      }
  return false;
}
export const ready = (s: EmbersRun, k: string) => !!s.bag[k] && (k === 'gun' || s.dur[k] > 0);
export function autoPack(s: EmbersRun, k: string, withMod = true) {
  s.gear = [];
  const put = (id: string, x: number, y: number, r?: number) => equip(s, id, x, y, r);
  const heal = s.bag.med ? 'med' : 'green';
  const hasMod = withMod && s.mod?.slice(0, -1) === k;
  if (k === 'cross') {
    put(k, 0, 0);
    put('knife', 3, 1);
    put(s.bag[s.boltType] ? s.boltType : s.bag.bolt ? 'bolt' : 'ap', 4, 0);
    if (hasMod) put('mod', 3, 0, 2);
    else put(heal, 3, 0);
  } else if (k === 'bow') {
    put(k, 0, 0);
    put('knife', 3, 0);
    put('arrow', 1, 1);
    put(heal, 2, 1);
    if (hasMod) put('mod', 0, 1, 3);
  } else {
    put('knife', 0, 0);
    put('gun', 3, 0);
    put('ammo', 1, 1);
    put(heal, 0, 1);
    if (hasMod) put('mod', 2, 0, k === 'knife' ? 2 : 0);
    if (!s.bag.gun && s.bag.bow) {
      put('bow', 2, 1);
      fit(s, 'arrow');
    }
  }
  s.main = k;
}
export function canMake(s: EmbersRun, rec: Recipe) {
  const [k, cost, , lv = 0] = rec;
  return (
    lv <= s.step &&
    (!weapons.includes(k) || !s.bag[k]) &&
    Object.entries(cost).every(([id, n]) => (s.bag[id] || 0) >= n)
  );
}
export function make(s: EmbersRun, rec: Recipe) {
  if (!canMake(s, rec)) return false;
  const [k, cost, count] = rec;
  for (const id in cost) spend(s, id, cost[id]);
  add(s, { [k]: count });
  if (base[k]) s.dur[k] = base[k];
  if (k === 'bolt' || k === 'ap') s.boltType = k;
  s.crafts++;
  return true;
}
export function repair(s: EmbersRun, k: string, sub = false) {
  if (!s.bag[k] || s.dur[k] >= maxDur(s, k)) return false;
  let mat = k === 'bow' ? 'rope' : 'iron';
  if (sub) {
    if (s.step !== 4 || s.sub || s.up?.slice(0, -1) !== k || s.bag[mat]) return false;
    mat = mat === 'iron' ? 'rope' : 'iron';
  }
  if (!s.bag[mat]) return false;
  pay(s, { [mat]: 1 });
  if (sub) s.sub = true;
  s.dur[k] = Math.min(maxDur(s, k), s.dur[k] + (k === 'bow' ? 4 : 3));
  s.repairs++;
  return true;
}
export function scrap(s: EmbersRun, k: string) {
  if (!base[k] || !s.bag[k]) return;
  if (k === 'cross' && s.loaded) {
    add(s, { [s.loaded]: 1 });
    s.loaded = null;
  }
  spend(s, k);
  delete s.dur[k];
  if (s.up?.slice(0, -1) === k) s.up = 'lost';
  add(s, { [({ knife: 'iron', bow: 'wood', cross: 'lock' } as Record<string, string>)[k]]: 1 });
}
export function improve(s: EmbersRun, k: string, i: number) {
  if (s.up || s.step < 2 || !ready(s, k)) return false;
  s.up = k + i;
  if (!i && (k === 'knife' || k === 'bow')) s.dur[k] += 4;
  return true;
}
export function attach(s: EmbersRun, k: string, i: number) {
  if (s.swapped || s.step < 2) return;
  remove(s, 'mod');
  s.mod = k + i;
  s.bag.mod = 1;
  s.swapped = true;
}
export function load(s: EmbersRun, k: string, prep = false) {
  if ((k === 'cross' && s.loaded) || !ready(s, k)) return false;
  let id = k === 'gun' ? 'ammo' : s.boltType;
  const amount = (a: string) => (prep ? s.bag[a] || 0 : slot(s, a)?.n || 0);
  if (k === 'cross' && !amount(id)) id = id === 'ap' ? 'bolt' : 'ap';
  const n = Math.min(k === 'gun' ? 6 - s.mag : 1, amount(id));
  if (!n) return false;
  spend(s, id, n);
  if (k === 'gun') s.mag += n;
  else s.loaded = id;
  return true;
}
export function heal(s: EmbersRun, prep = false) {
  const id = ['green', 'med'].find((k) => (prep ? s.bag[k] : slot(s, k)));
  if (!id || s.hp >= 100) return false;
  spend(s, id);
  s.hp = Math.min(100, s.hp + (id === 'med' ? 75 : 35));
  return true;
}
export function aid(s: EmbersRun) {
  if (s.aid || s.step < 2 || !s.picked) return '';
  const b = s.bag;
  if (s.hp > 0 && s.hp < 45 && !b.green && !b.med) return '恢复至 45 生命';
  if (
    !s.mag &&
    !b.ammo &&
    !b.kit &&
    !(b.knife && (s.dur.knife || b.iron)) &&
    !(b.iron && b.cloth) &&
    !(((b.bow && (s.dur.bow || b.rope)) || (b.wood && b.rope)) && (b.arrow || b.twig)) &&
    !(
      ((b.cross && (s.dur.cross || b.iron)) || (b.wood && b.lock)) &&
      (b.bolt || b.ap || s.loaded || b.twig)
    )
  )
    return '手枪补 2 发';
  return '';
}
export function supply(s: EmbersRun, i: number) {
  if (s.picked || s.step < 2) return;
  add(s, supplies[i][1]);
  s.picked = supplies[i][0];
}
export function enemies(step: number, variant: string) {
  const boss = variant === '再生' ? 'regen' : variant === '盾卫' ? 'shield' : 'brute';
  return [
    ['walker'],
    ['walker', 'thrower'],
    ['walker', 'thrower'],
    [variant === '标准' ? 'walker' : 'pup', 'walker', 'thrower'],
    ['walker', boss, 'thrower'],
  ][step];
}
export function arrive(s: EmbersRun, step: number) {
  s.step = step;
  s.saved = null;
  s.swapped = false;
  s.picked = '';
  s.drop = '';
  s.evaded = false;
  s.usedGrip = false;
  s.usedSight = false;
  if (step === 0) {
    add(s, { wood: 1, rope: 1, iron: 1, cloth: 1, twig: 1 });
    return;
  }
  if (step === 1) {
    add(s, { green: 1, red: 1, wood: 1, rope: 1, iron: 1, lock: 1, twig: 1 });
    s.drop = '弩图纸 · 弩机 · 木板 · 铁片 · 绳子 · 木条束 · 红绿草';
    return;
  }
  if (step === 2) {
    s.bag.gun = 1;
    s.mag = 3;
  }
  let n = s.seed >>> 0;
  for (let j = 0; j <= step - 2; j++) {
    n = (n + 0x6d2b79f5) >>> 0;
    let t = Math.imul(n ^ (n >>> 15), 1 | n);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    n = (t ^ (t >>> 14)) >>> 0;
  }
  const roll =
    s.luck === '全空'
      ? 0
      : s.luck === '固定'
        ? [6, 7, 8][step - 2]
        : Math.floor((n / 4294967296) * 10);
  const item = ['', '', 'ammo', 'ammo', 'twig', 'twig', 'iron', 'rope', 'green', 'red'][roll];
  if (item) add(s, { [item]: item === 'ammo' ? 2 : 1 });
  s.drop =
    (step === 2 ? '手枪 · 3 发　/　' : '') +
    (item ? names[item] + ' ×' + (item === 'ammo' ? 2 : 1) : '本次没有额外掉落');
}
export function begin(seed: number, variant: string, luck: string, build = -1) {
  const s: EmbersRun = {
    step: 0,
    saved: null,
    swapped: false,
    picked: '',
    drop: '',
    evaded: false,
    usedGrip: false,
    usedSight: false,
    seed,
    variant,
    luck,
    build,
    hp: 100,
    dur: {},
    bag: {},
    gear: [],
    main: 'bow',
    kills: 0,
    shots: 0,
    hits: 0,
    parries: 0,
    crafts: 0,
    repairs: 0,
    retreats: 0,
    clock: 0,
    mag: 0,
    loaded: null,
    boltType: 'bolt',
    up: '',
    mod: '',
    aid: false,
    sub: false,
  };
  if (build === -1) arrive(s, 0);
  else {
    s.hp = 80;
    s.dur = { knife: 5, bow: 2, cross: 4 };
    add(s, { knife: 1, bow: 1, cross: 1, med: 1, iron: 1, rope: 1, arrow: 2, bolt: 1 });
    arrive(s, 2);
    const [, k, u, m] = builds[build];
    improve(s, k, u);
    attach(s, k, m);
    supply(s, [2, 1, 1, 0][build]);
    if (build === 1) repair(s, 'bow');
    if (build === 3) make(s, recipes.at(-1)!);
    if (build === 1 || build === 2) make(s, recipes[build === 1 ? 2 : 4]);
    if (build === 2 || build === 3) load(s, k, true);
    autoPack(s, k);
  }
  return s;
}
