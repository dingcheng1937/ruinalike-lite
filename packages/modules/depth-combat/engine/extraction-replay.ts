import type { AttacheCaseBoard } from '../../../shared/case/engine/case-board.ts';
import { makeSeededRng } from './corridor-adapter.ts';
import { organizeLoot } from './field-kit.ts';
import {
  CORRIDOR_MUTATORS,
  ROGUELITE_ENEMY_SPECS,
  type ArenaEnemySpec,
  type CorridorMutatorId,
} from './fps-arena-engine.ts';
import type {
  AgentContractId,
  LockdownLevel,
  RunRiskEvent,
  RunRouteChoice,
  ShopOffer,
} from './extraction-types.ts';

export interface LockdownLevelDef {
  level: LockdownLevel;
  label: string;
  shortTag: string;
  desc: string;
  hpMult: number;
  dmgMult: number;
  shieldMult: number;
  shopMarkupMult: number;
  rewardMult: number;
  eventChance: number;
}

export const LOCKDOWN_LEVEL_DEFS: readonly LockdownLevelDef[] = [
  {
    level: 0,
    label: 'Lv.0 标准封锁',
    shortTag: '标准 ×1.0',
    desc: '常规五房搜打撤曲线，每房提供 3 条差异化路线与偶发高危事件。',
    hpMult: 1,
    dmgMult: 1,
    shieldMult: 1,
    shopMarkupMult: 1,
    rewardMult: 1,
    eventChance: 0.45,
  },
  {
    level: 1,
    label: 'Lv.1 戒严收紧',
    shortTag: '戒严 ×1.2',
    desc: '敌人生命 +12%、伤害 +6%、护盾 +8%，黑市溢价 +10%；撤离总估值 ×1.20。',
    hpMult: 1.12,
    dmgMult: 1.06,
    shieldMult: 1.08,
    shopMarkupMult: 1.1,
    rewardMult: 1.2,
    eventChance: 0.65,
  },
  {
    level: 2,
    label: 'Lv.2 高压封锁',
    shortTag: '高压 ×1.45',
    desc: '敌人生命 +18%、伤害 +12%、护盾 +15%，黑市溢价 +15% 且高频触发风险事件；撤离估值 ×1.45。',
    hpMult: 1.18,
    dmgMult: 1.12,
    shieldMult: 1.15,
    shopMarkupMult: 1.15,
    rewardMult: 1.45,
    eventChance: 0.85,
  },
  {
    level: 3,
    label: 'Lv.3 极危深渊',
    shortTag: '极危 ×1.8',
    desc: '全面极危压制（生命 +26% / 伤害 +20% / 护盾 +25%），每房必现高危事件；撤离估值 ×1.80。',
    hpMult: 1.26,
    dmgMult: 1.2,
    shieldMult: 1.25,
    shopMarkupMult: 1.2,
    rewardMult: 1.8,
    eventChance: 1,
  },
];

export interface AgentContractDef {
  id: AgentContractId;
  name: string;
  tag: string;
  desc: string;
  shopDiscountMult: number;
}

export const AGENT_CONTRACT_DEFS: readonly AgentContractDef[] = [
  {
    id: 'standard',
    name: '标准外勤',
    tag: '均衡白手',
    desc: '2 基础包 + 6 件原始素材，稳健白手起步。',
    shopDiscountMult: 1,
  },
  {
    id: 'stalker',
    name: '近战潜行者',
    tag: '短斧贴身',
    desc: '开局额外配备消防短斧（耐久 36）与铁片 ×1，移除木条束，专攻近战快击开线与处决。',
    shopDiscountMult: 1,
  },
  {
    id: 'gunsmith',
    name: '军工技师',
    tag: '红点改装',
    desc: '开局自带激光瞄具（星标红点）与弹药组件包 ×1，快速成型精准枪械连线构筑。',
    shopDiscountMult: 1,
  },
  {
    id: 'smuggler',
    name: '黑市走私客',
    tag: '高危背货',
    desc: '开局携带锁定保护的加密军用盘（◆48 · 占 2 格），且全场黑市要价额外 −10%。',
    shopDiscountMult: 0.9,
  },
];

export function getLockdownDef(level: LockdownLevel = 0): LockdownLevelDef {
  return LOCKDOWN_LEVEL_DEFS[level] ?? LOCKDOWN_LEVEL_DEFS[0];
}

export function getAgentContractDef(id: AgentContractId = 'standard'): AgentContractDef {
  return AGENT_CONTRACT_DEFS.find((c) => c.id === id) ?? AGENT_CONTRACT_DEFS[0];
}

export function scaleEnemyForLockdown(
  spec: ArenaEnemySpec,
  lockdownLevel: LockdownLevel,
): ArenaEnemySpec {
  if (lockdownLevel <= 0) return spec;
  const def = getLockdownDef(lockdownLevel);
  return {
    ...spec,
    maxHp: Math.round(spec.maxHp * def.hpMult),
    damage: Math.round(spec.damage * def.dmgMult),
    maxShield: spec.maxShield ? Math.round(spec.maxShield * def.shieldMult) : undefined,
  };
}

/** Applies optional non-standard contract opening items cleanly onto the finite carry board. */
export function applyContractStarterGear(
  board: AttacheCaseBoard,
  contractId: AgentContractId,
  lockedIngredients: Set<string>,
): void {
  if (contractId === 'standard') return;
  if (contractId === 'stalker') {
    const sticksIdx = board.tray.findIndex((i) => i.id === 'sticks');
    if (sticksIdx >= 0) board.tray.splice(sticksIdx, 1);
    const [axe] = board.addItemToTray('hand_axe', 1);
    if (axe) axe.durability = 36;
    board.addItemToTray('scrap', 1);
  } else if (contractId === 'gunsmith') {
    board.addItemToTray('laser_sight', 1);
    board.addItemToTray('ammo_parts', 1);
  } else if (contractId === 'smuggler') {
    const [drive] = board.addItemToTray('encrypted_drive', 1);
    if (drive) lockedIngredients.add(drive.uid);
  }
  organizeLoot(board);
}

const MUTATOR_KEYS = Object.keys(CORRIDOR_MUTATORS) as CorridorMutatorId[];

function jitter(rng: () => number, base: number): number {
  return Number((base + (rng() * 1.1 - 0.5)).toFixed(1));
}

function pickWildMutator(rng: () => number): CorridorMutatorId {
  const idx = Math.floor(rng() * MUTATOR_KEYS.length);
  return MUTATOR_KEYS[Math.min(MUTATOR_KEYS.length - 1, Math.max(0, idx))];
}

/**
 * Generates a deterministic 3rd wildcard route (`id: 'wild'`) for Rooms 2-4 and 7-9
 * using an isolated RNG stream so core route IDs and existing seeded baselines never drift.
 */
export function buildWildcardRouteForStage(params: {
  seed: number;
  nextRoomIdx: number;
  extractionInterval: number;
  scaleEnemy: (id: keyof typeof ROGUELITE_ENEMY_SPECS) => ArenaEnemySpec;
  lockdownLevel: LockdownLevel;
}): RunRouteChoice | null {
  const { seed, nextRoomIdx, extractionInterval, scaleEnemy, lockdownLevel } = params;
  const stepInCycle = nextRoomIdx % extractionInterval;
  if (stepInCycle === 0 || stepInCycle === extractionInterval - 1) return null;

  const rng = makeSeededRng(seed ^ (0x93d1 + nextRoomIdx * 79 + lockdownLevel * 13));
  const roomNum = nextRoomIdx + 1;
  const mutator = pickWildMutator(rng);
  const lateRoom = stepInCycle >= 2 || nextRoomIdx >= extractionInterval;

  const templates: Array<() => RunRouteChoice> = [
    () => ({
      id: 'wild',
      sceneKey: 'arcane',
      title: `地下泵房伏击（第 ${roomNum} 房 · 变体）`,
      tag: '窄廊双猎杀 / 高值回血',
      desc: '湿滑窄廊双猎杀者突进！清场前可先领取红草、铁片与加密军用盘（◆48）。',
      tradeoffNote: '窄廊转角无爆炸机关，考验精防反踢与快速破势。',
      mutator,
      rewards: [
        { itemId: 'encrypted_drive', count: 1, label: '加密军用盘（◆48）' },
        { itemId: 'red_herb', count: 1, label: '红色草药 ×1' },
        { itemId: 'scrap', count: 1, label: '铁片 ×1' },
      ],
      nextWave: {
        key: `run_r${roomNum}_wild_pump`,
        room: 'corridor',
        corridorRoom: 'narrow_corridor',
        label: `第 ${roomNum} 房 · 地下泵房窄廊`,
        desc: '双猎杀者前后压线，优先精防贴身目标接踢击制造喘息。',
        mutator,
        props: [],
        enemies: [
          { spec: scaleEnemy('hunter'), distance: jitter(rng, 5.2) },
          { spec: scaleEnemy('hunter'), distance: jitter(rng, 8.2) },
        ],
      },
    }),
    () => ({
      id: 'wild',
      sceneKey: 'safehouse',
      title: `战地急救隔离室（第 ${roomNum} 房 · 变体）`,
      tag: '再生突袭 / 医疗补给',
      desc: '再生体与潜伏爬行者盘踞医疗站！入场前紧急包扎 +15 HP，并缴获急救喷雾与铁片。',
      tradeoffNote: '无违禁高价战利品，但能稳住中盘血线并带出救命喷雾。',
      mutator,
      rewards: [
        { itemId: 'spray', count: 1, label: '战地急救喷雾（+60 HP）' },
        { itemId: 'scrap', count: 1, label: '铁片 ×1' },
      ],
      healHp: 15,
      nextWave: {
        key: `run_r${roomNum}_wild_medbay`,
        room: 'loading',
        corridorRoom: 'wide_hall',
        label: `第 ${roomNum} 房 · 急救隔离宽厅`,
        desc: '侧翼留有油桶可压制再生体回血，小心爬行者低位偷袭。',
        mutator,
        props: [{ kind: 'barrel', distance: 6.4, lane: -1 }],
        enemies: [
          { spec: { ...scaleEnemy('crawler'), hidden: false }, distance: jitter(rng, 4.6) },
          { spec: scaleEnemy('regenerator'), distance: jitter(rng, 7.6) },
        ],
      },
    }),
    () => ({
      id: 'wild',
      sceneKey: 'armory',
      title: `军械暗哨交叉口（第 ${roomNum} 房 · 变体）`,
      tag: '双投掷手 / 枪弹改装',
      desc: '两名投掷手与爬行者构筑交叉火力！缴获 9mm×6 与精密零件，直接拉高枪械战力。',
      tradeoffNote: '双飞斧交错来袭，需善用掩体、蹲避或远程先手打断。',
      mutator,
      rewards: [
        { itemId: 'pistol_round', count: 6, label: '9mm 弹药 ×6' },
        { itemId: 'precision_parts', count: 1, label: '精密零件（破势/刀柄/快拔）' },
      ],
      nextWave: {
        key: `run_r${roomNum}_wild_outpost`,
        room: 'junction',
        corridorRoom: 'junction',
        label: `第 ${roomNum} 房 · 军械暗哨交叉口`,
        desc: '双飞斧投掷手压制中后排，先用近战/枪械清空前排并侧移点杀。',
        mutator,
        props: [],
        enemies: [
          { spec: { ...scaleEnemy('crawler'), hidden: false }, distance: jitter(rng, 4.7) },
          { spec: scaleEnemy('thrower'), distance: jitter(rng, 8.0) },
          { spec: scaleEnemy('thrower'), distance: jitter(rng, 9.6) },
        ],
      },
    }),
    () => ({
      id: 'wild',
      sceneKey: 'armory',
      title: `配电中枢过载厅（第 ${roomNum} 房 · 变体）`,
      tag: '重盾督军 / 黑匣破甲',
      desc: '重盾督军镇守配电厅！缴获战术黑匣子（◆74）与破甲弩矢 ×2，可借电箱一举破盾。',
      tradeoffNote: '3 格黑匣子挤占 4×4 空间，正面硬打护盾消耗极大。',
      mutator,
      rewards: [
        { itemId: 'blackbox_recorder', count: 1, label: '战术黑匣子（◆74 · 3格）' },
        { itemId: 'piercer', count: 2, label: '破甲弩矢 ×2' },
      ],
      nextWave: {
        key: `run_r${roomNum}_wild_substation`,
        room: 'loading',
        corridorRoom: 'wide_hall',
        label: `第 ${roomNum} 房 · 配电中枢大厅`,
        desc: '用侧翼电箱局部麻痹并重创重盾，或用破甲矢强穿。',
        mutator,
        props: [{ kind: 'electric_box', distance: 6.5, lane: 1 }],
        enemies: [
          { spec: scaleEnemy('infected'), distance: jitter(rng, 5.0) },
          { spec: scaleEnemy('bulwark'), distance: jitter(rng, 7.8) },
        ],
      },
    }),
    () => ({
      id: 'wild',
      sceneKey: 'arcane',
      title: `违禁品走私暗仓（第 ${roomNum} 房 · 变体）`,
      tag: '重甲看守 / 巨额同位素',
      desc: '重甲电锯精英与爬行者把守暗仓！直取密封同位素罐（◆96 · 2×2）与双份铁片。',
      tradeoffNote: '2×2 同位素罐零战力，携带它迎战重甲电锯风险极高。',
      mutator,
      rewards: [
        { itemId: 'sealed_isotope', count: 1, label: '密封同位素罐（◆96 · 2×2）' },
        { itemId: 'scrap', count: 2, label: '铁片 ×2' },
      ],
      nextWave: {
        key: `run_r${roomNum}_wild_vault`,
        room: 'corridor',
        corridorRoom: 'narrow_corridor',
        label: `第 ${roomNum} 房 · 走私暗仓窄廊`,
        desc: '重甲电锯正面跳弹，务必瞄头/打腿或用穿甲矢破势。',
        mutator,
        props: [],
        enemies: [
          { spec: { ...scaleEnemy('crawler'), hidden: false }, distance: jitter(rng, 4.8) },
          { spec: { ...scaleEnemy('brute'), hidden: false }, distance: jitter(rng, 8.2) },
        ],
      },
    }),
    () => ({
      id: 'wild',
      sceneKey: 'armory',
      title: lateRoom
        ? `警械弹药库（第 ${roomNum} 房 · 变体）`
        : `消防器材间（第 ${roomNum} 房 · 变体）`,
      tag: lateRoom ? '霰弹破势 / 强攻' : '消防短斧 / 闪光弹',
      desc: lateRoom
        ? '突入警械库迎战三敌围堵，直接缴获 M870 战术霰弹与 12G 鹿弹 ×4！'
        : '突入消防器材间迎战猎杀者与感染者，缴获消防短斧、闪光弹与加密军用盘。',
      tradeoffNote: lateRoom
        ? 'M870 占 6 格大空间，需要立刻为霰弹与鹿弹腾出装备位。'
        : '无造弩零件，适合走近战重击 + 枪械切枪路线。',
      mutator,
      rewards: lateRoom
        ? [
            { itemId: 'm870_shotgun', count: 1, label: 'M870 战术霰弹（3×2）' },
            { itemId: 'shell_round', count: 4, label: '12G 霰弹 ×4' },
          ]
        : [
            { itemId: 'hand_axe', count: 1, label: '消防短斧（近战群扫）' },
            { itemId: 'flare', count: 1, label: '战术闪光弹 ×1' },
            { itemId: 'encrypted_drive', count: 1, label: '加密军用盘（◆48）' },
          ],
      nextWave: {
        key: `run_r${roomNum}_wild_armory_cache`,
        room: 'junction',
        corridorRoom: 'junction',
        label: `第 ${roomNum} 房 · 器材室交叉口`,
        desc: '三敌交替逼近，利用掩体与 V 快击开线控制前排节奏。',
        mutator,
        props: [{ kind: 'barrel', distance: 6.8, lane: -1 }],
        enemies: [
          { spec: scaleEnemy('infected'), distance: jitter(rng, 4.9) },
          { spec: scaleEnemy('hunter'), distance: jitter(rng, 7.0) },
          { spec: scaleEnemy('infected'), distance: jitter(rng, 9.2) },
        ],
      },
    }),
  ];

  // Filter out the heaviest brute/bulwark templates in Room 2 so early runs stay fair.
  const eligible =
    stepInCycle === 1 && nextRoomIdx < extractionInterval
      ? [templates[0], templates[1], templates[2], templates[5]]
      : templates;
  const picked = eligible[Math.floor(rng() * eligible.length)]();

  const lockDef = getLockdownDef(lockdownLevel);
  if (rng() <= lockDef.eventChance) {
    applyRiskEventToRoute(picked, rng, scaleEnemy);
  }
  return picked;
}

function applyRiskEventToRoute(
  route: RunRouteChoice,
  rng: () => number,
  scaleEnemy: (id: keyof typeof ROGUELITE_ENEMY_SPECS) => ArenaEnemySpec,
): void {
  const roll = Math.floor(rng() * 4);
  if (roll === 0) {
    const event: RunRiskEvent = {
      id: 'lockdown_surge',
      title: '封锁加压 · 增援悬赏',
      badge: '⚡ 风险事件：增援悬赏',
      desc: '增援 1 名感染者前排施压，额外悬赏加密军用盘（◆48）与铁片 ×1。',
    };
    route.riskEvent = event;
    route.rewards.push(
      { itemId: 'encrypted_drive', count: 1, label: '⚡ 悬赏：加密军用盘（◆48）' },
      { itemId: 'scrap', count: 1, label: '⚡ 悬赏：铁片 ×1' },
    );
    route.nextWave.enemies.push({
      spec: scaleEnemy('infected'),
      distance: jitter(rng, 9.8),
    });
  } else if (roll === 1) {
    const event: RunRiskEvent = {
      id: 'power_outage',
      title: '断电暗廊 · 盲战加码',
      badge: '⚡ 风险事件：断电暗廊',
      desc: '区域断电移除场景机关，额外配发闪光弹 ×1 与高价异域晶簇（◆68）。',
    };
    route.riskEvent = event;
    route.nextWave.props = [];
    route.rewards.push(
      { itemId: 'flare', count: 1, label: '⚡ 应急：战术闪光弹 ×1' },
      { itemId: 'crystalline_sample', count: 1, label: '⚡ 加码：异域晶簇（◆68）' },
    );
  } else if (roll === 2) {
    const event: RunRiskEvent = {
      id: 'med_airdrop',
      title: '应急空投 · 急行突袭',
      badge: '⚡ 风险事件：应急空投',
      desc: '战前立即回血 +20 HP 并附赠绿草 ×1，但室内敌人突袭攻速提升 10%。',
    };
    route.riskEvent = event;
    route.healHp = (route.healHp ?? 0) + 20;
    route.rewards.push({ itemId: 'green_herb', count: 1, label: '⚡ 空投：绿色草药 ×1' });
    route.nextWave.enemies = route.nextWave.enemies.map((e) => ({
      ...e,
      spec: {
        ...e.spec,
        windupScale: Number(((e.spec.windupScale ?? 1) * 0.9).toFixed(2)),
      },
    }));
  } else {
    const event: RunRiskEvent = {
      id: 'blackmarket_rush',
      title: '黑市急单 · 战后特惠',
      badge: '⚡ 风险事件：黑市急单',
      desc: '肃清本房后，黑市将额外刷出 1 件限时 6 折特供私货（破甲矢/配件/喷雾）。',
    };
    route.riskEvent = event;
  }
}

export function buildRushShopOffer(params: {
  seed: number;
  stageIndex: number;
  discountMult: number;
}): ShopOffer {
  const rng = makeSeededRng(params.seed ^ (0x5a31 + params.stageIndex * 41));
  const price = (base: number) => Math.max(14, Math.round(base * params.discountMult));
  const pool: ShopOffer[] = [
    {
      id: 'shop_rush_order',
      title: '⚡ 黑市急单：破甲弩矢 ×4 + 铁片',
      tag: '限时特惠 · 6 折',
      desc: '风险事件触发的限时急单！大幅低于常规溢价，仅限本房有效。',
      baseValue: 28,
      requiredValue: price(28),
      markupRatio: 1,
      rewards: [
        { itemId: 'piercer', count: 4, label: '破甲弩矢 ×4' },
        { itemId: 'scrap', count: 1, label: '铁片 ×1' },
      ],
      purchased: false,
    },
    {
      id: 'shop_rush_order',
      title: '⚡ 黑市急单：激光瞄具 + 9mm×6',
      tag: '限时特惠 · 6 折',
      desc: '风险事件触发的限时改装急单！附带星标红点与稀缺枪弹。',
      baseValue: 40,
      requiredValue: price(36),
      markupRatio: 0.9,
      rewards: [
        { itemId: 'laser_sight', count: 1, label: '激光瞄具（星标红点）' },
        { itemId: 'pistol_round', count: 6, label: '9mm 弹药 ×6' },
      ],
      purchased: false,
    },
    {
      id: 'shop_rush_order',
      title: '⚡ 黑市急单：战地急救喷雾 + 闪光弹',
      tag: '限时特惠 · 6 折',
      desc: '风险事件触发的保命组合包，远低于常规黑市要价。',
      baseValue: 42,
      requiredValue: price(34),
      markupRatio: 0.8,
      rewards: [
        { itemId: 'spray', count: 1, label: '急救喷雾 ×1' },
        { itemId: 'flare', count: 1, label: '闪光弹 ×1' },
      ],
      purchased: false,
    },
  ];
  return pool[Math.floor(rng() * pool.length)];
}
