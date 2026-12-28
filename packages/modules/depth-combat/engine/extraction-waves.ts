import type { AttacheCaseBoard } from '../../../shared/case/engine/case-board.ts';
import { makeSeededRng } from './corridor-adapter.ts';
import {
  CORRIDOR_MUTATORS,
  ENEMY_SPECS,
  ROGUELITE_ENEMY_SPECS,
  type ArenaEnemySpec,
  type ArenaWaveDef,
  type CorridorMutatorId,
} from './fps-arena-engine.ts';
import type { LockdownLevel, RunDraftOption, RunRouteChoice } from './extraction-types.ts';
import {
  buildWildcardRouteForStage,
  scaleEnemyForLockdown,
} from './extraction-replay.ts';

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

export const CLASSIC_DRAFT_POOL: readonly RunDraftOption[] = [
  {
    id: 'draft_frost_mag',
    itemId: 'frost_mag',
    title: '寒霜弹匣',
    tag: 'L 型跨系遗物',
    shapeLabel: '2格 L型 · 1☆ · ◆56',
    desc: '实弹枪械命中附寒 +26，冻结后可切霰弹或处决触发 2.2× 碎冰暴击。',
    rarity: 'relic',
  },
  {
    id: 'draft_flux_conduit',
    itemId: 'flux_conduit',
    title: '聚能转接环',
    tag: 'T 型双星遗物',
    shapeLabel: '2格 T型 · 2☆ · ◆64',
    desc: '任意实弹爆头或凌空断斧时，同步回魔 +22 并降低重火热量 28%。',
    rarity: 'relic',
  },
  {
    id: 'draft_m24_sniper',
    itemId: 'm24_sniper',
    extraItemId: 'heavy_round',
    extraCount: 6,
    title: 'M24 穿甲狙击 + AP×6',
    tag: '穿甲重狙',
    shapeLabel: '3×2 格 · ◆82',
    desc: '高倍光学镜 + 穿甲贯穿，一击击穿重甲精英与能量盾卫正面护盾。',
    rarity: 'weapon',
  },
  {
    id: 'draft_m79_launcher',
    itemId: 'm79_launcher',
    extraItemId: 'heavy_round',
    extraCount: 4,
    title: 'M79 榴弹发射器 + AP×4',
    tag: '高爆 AOE',
    shapeLabel: '3×2 格 · ◆84',
    desc: '重力抛射高爆榴弹，无视重甲范围破势与震退压制集群。',
    rarity: 'weapon',
  },
  {
    id: 'draft_astral_wand',
    itemId: 'astral_wand',
    title: '星界魔杖',
    tag: '多目标追踪',
    shapeLabel: '2×2 格 · ◆76',
    desc: '右键扫描锁定最多 6 个目标，左键齐射穿甲追踪飞弹引爆过载。',
    rarity: 'weapon',
  },
  {
    id: 'draft_vector_smg',
    itemId: 'vector_smg',
    extraItemId: 'pistol_round',
    extraCount: 10,
    title: 'Vector 冲锋枪 + 9mm×10',
    tag: '全自动压制',
    shapeLabel: '2×2 格 · ◆62',
    desc: '920 RPM 极速扫腿与叠加寒意，高速敌群压制的利器。',
    rarity: 'weapon',
  },
  {
    id: 'draft_speed_loader',
    itemId: 'speed_loader',
    title: '快速装弹器',
    tag: '星标配件',
    shapeLabel: '1格 · 1☆ · ◆38',
    desc: '星标指向枪械：换弹时间 ×0.72，后坐回正速度显著加快。',
    rarity: 'mod',
  },
  {
    id: 'draft_shotgun_choke',
    itemId: 'shotgun_choke',
    title: '霰弹收束器',
    tag: '星标配件',
    shapeLabel: '1格 · 1☆ · ◆36',
    desc: '星标指向霰弹/手枪/冲锋：大幅收束散布圈 ×0.68，中距弹丸更集中。',
    rarity: 'mod',
  },
  {
    id: 'draft_precision_core',
    itemId: 'precision_core',
    title: '精准机芯',
    tag: '星标配件',
    shapeLabel: '1格 · 1☆ · ◆42',
    desc: '星标指向任意武器：近距爆头与弱点伤害再乘 1.35×。',
    rarity: 'mod',
  },
  {
    id: 'draft_mixed_supply',
    itemId: 'mixed_herb',
    extraItemId: 'flare',
    extraCount: 1,
    title: '混合草药 + 闪光弹',
    tag: '救急补给',
    shapeLabel: '1格 + 1格 · ◆46',
    desc: '提供 +75 HP 紧急回复与一枚全场致盲 3.5s 的战术闪光弹。',
    rarity: 'supply',
  },
];

export const EXTENDED_EXTRACTION_DRAFT_POOL: readonly RunDraftOption[] = [
  ...CLASSIC_DRAFT_POOL,
  {
    id: 'draft_m870_shotgun',
    itemId: 'm870_shotgun',
    extraItemId: 'shell_round',
    extraCount: 5,
    title: 'M870 战术霰弹 + 12G×5',
    tag: '近距破势 · 现代枪械',
    shapeLabel: '3×2 格 · ◆68',
    desc: '近距离高破势霰弹枪，配 5 发 12G 鹿弹，稳压贴脸突击与破盾后补刀。',
    rarity: 'weapon',
  },
  {
    id: 'draft_m14_dmr',
    itemId: 'm14_dmr',
    extraItemId: 'heavy_round',
    extraCount: 6,
    title: 'M14 精确步枪 + AP×6',
    tag: '新武器 · 半自动精确',
    shapeLabel: '2×3 格 · ◆78',
    desc: '中距半自动高伤点射，兼顾爆头倍率与破势效率，也可在黑市高价抵扣。',
    rarity: 'weapon',
  },
  {
    id: 'draft_tesla_projector',
    itemId: 'tesla_projector',
    title: '弧光投射器',
    tag: '新武器 · 等离子过载',
    shapeLabel: '3×2 格 · ◆82',
    desc: '不消耗占格弹药的等离子重火，命中燃烧目标立即触发全场过载爆破。',
    rarity: 'weapon',
  },
  {
    id: 'draft_void_lance',
    itemId: 'void_lance',
    title: '虚空长矛',
    tag: '新武器 · 魔力穿甲',
    shapeLabel: '1×3 格 · ◆80',
    desc: '细长 3 格高单发穿甲雷击法器，自带 AP 贯穿直击重盾与精英弱点。',
    rarity: 'weapon',
  },
  {
    id: 'draft_cryo_lens',
    itemId: 'cryo_lens',
    title: '寒冰棱镜',
    tag: 'L 型异形遗物',
    shapeLabel: '2格 L型 · 1☆ · ◆62',
    desc: '星标指向现代枪械：实弹命中附寒 +34，碎冰暴击倍率再 +0.3×。',
    rarity: 'relic',
  },
  {
    id: 'draft_chain_capacitor',
    itemId: 'chain_capacitor',
    title: '连锁电容',
    tag: 'L 型异形遗物',
    shapeLabel: '2格 L型 · 1☆ · ◆62',
    desc: '星标指向电/等离子武器：增伤 +15%，过载爆破与全场溅射伤害显著强化。',
    rarity: 'relic',
  },
  {
    id: 'draft_void_lens',
    itemId: 'void_lens',
    title: '裂隙透镜',
    tag: 'T 型双星遗物',
    shapeLabel: '2格 T型 · 2☆ · ◆68',
    desc: '星标指向任意武器：爆头/弱点 ×1.25、破势 +50%，破盾瞬间回魔与排热。',
    rarity: 'relic',
  },
  {
    id: 'draft_blood_pact_grip',
    itemId: 'blood_pact_grip',
    title: '血契握把',
    tag: 'U 型异形遗物',
    shapeLabel: '5格 U型 · 1☆ · ◆65',
    desc: '星标指向近战武器：近战与处决伤害 +25%、处决回血 +8 HP，格挡刀耗 +2。',
    rarity: 'relic',
  },
  {
    id: 'draft_thermal_vent',
    itemId: 'thermal_vent',
    title: '散热阀门',
    tag: 'U 型异形遗物',
    shapeLabel: '3格 U型 · 1☆ · ◆60',
    desc: '星标指向重火/魔法武器：热耗与魔耗降低 22%，基础伤害 -5%。',
    rarity: 'relic',
  },
  {
    id: 'draft_cryo_arc_kit',
    itemId: 'cryo_catalyst',
    extraItemId: 'gunsmith_kit',
    extraCount: 1,
    title: '冷凝触媒 + 枪械保养组',
    tag: '双竞争原料',
    shapeLabel: '1格 + 1格 · ◆70',
    desc: '可在整备台分别二选一合成寒霜遗物与枪械配件，或拆单抵扣黑市补给。',
    rarity: 'mod',
  },
  {
    id: 'draft_sealed_isotope',
    itemId: 'sealed_isotope',
    title: '密封同位素罐',
    tag: '高价值撤离战利品',
    shapeLabel: '2×2 占4格 · ◆96',
    desc: '无战斗属性。撑到第 5 房撤离可获巨额局外配给，也可在黑市忍痛换大批救命弹药。',
    rarity: 'contraband',
  },
  {
    id: 'draft_blackbox_recorder',
    itemId: 'blackbox_recorder',
    title: '战术黑匣子',
    tag: '高价值撤离战利品',
    shapeLabel: '1×3 占3格 · ◆74',
    desc: '横向占 3 格的高价值军用黑匣。留着带出撤离，还是折价换一管急救喷雾？',
    rarity: 'contraband',
  },
  {
    id: 'draft_crystalline_sample',
    itemId: 'crystalline_sample',
    title: '异域晶簇',
    tag: '高价值撤离战利品',
    shapeLabel: 'L型 占3格 · ◆68',
    desc: 'L 型异常结晶，挤压星标走线，撤离变现与黑市抵扣的硬通货。',
    rarity: 'contraband',
  },
  {
    id: 'draft_encrypted_drive',
    itemId: 'encrypted_drive',
    extraItemId: 'spray',
    extraCount: 1,
    title: '加密军用盘 + 急救喷雾',
    tag: '战利品与急救',
    shapeLabel: '1×2 格 + 1 格 · ◆74',
    desc: '紧凑 2 格加密盘（◆48）配一罐 +60 HP 急救喷雾（◆26），进退皆宜。',
    rarity: 'contraband',
  },
];

export const EARLY_SURVIVAL_DRAFTS: readonly RunDraftOption[] = [
  {
    id: 'draft_survival_bundle',
    itemId: 'sticks',
    extraItemId: 'string',
    extraCount: 1,
    title: '制箭木条束 + 备用弦绳',
    tag: '原始求生补给',
    shapeLabel: '1格 + 1格 · ◆18',
    desc: '补充削箭木条束与修弓弦绳，稳住前期弓/弩远程续航。',
    rarity: 'supply',
  },
  {
    id: 'draft_piercer_pack',
    itemId: 'piercer',
    extraItemId: 'scrap',
    extraCount: 1,
    title: '破甲弩矢 + 维修铁片',
    tag: '破盾穿甲备品',
    shapeLabel: '1格 + 1格 · ◆28',
    desc: '携带破甲弩矢应对护盾与重甲，附带铁片供修理小刀或简易弩。',
    rarity: 'supply',
  },
  {
    id: 'draft_early_drive',
    itemId: 'encrypted_drive',
    extraItemId: 'scrap',
    extraCount: 1,
    title: '加密军用盘 + 铁片',
    tag: '高价值战利品',
    shapeLabel: '1×2 格 + 1 格 · ◆58',
    desc: '2 格高价值战利品（◆48），留到第 5 房撤离变现或在黑市抵扣急需物资。',
    rarity: 'contraband',
  },
];

export const LATE_TIER_WEAPON_IDS = new Set([
  'x09_railgun',
  'helios_laser',
  'tesla_projector',
  'astral_wand',
  'void_lance',
  'm24_sniper',
  'm79_launcher',
  'm870_shotgun',
]);

/** A1 题材收敛：纯科幻重火与元素法器收敛为深层 6-10 房异常原型战利品（1-5 房聚焦硬核求生与现代枪械）。 */
export const ANOMALY_PROTOTYPE_WEAPON_IDS = new Set([
  'x09_railgun',
  'helios_laser',
  'tesla_projector',
  'astral_wand',
  'void_lance',
  'fire_tome',
  'frost_prism',
  'storm_staff',
]);

const MUTATOR_KEYS = Object.keys(CORRIDOR_MUTATORS) as CorridorMutatorId[];

export function scaleEnemyForDepth(spec: ArenaEnemySpec, depthTier: number): ArenaEnemySpec {
  if (depthTier <= 0) return spec;
  return {
    ...spec,
    maxHp: Math.round(spec.maxHp * (1 + 0.24 * depthTier)),
    maxStance: Math.round(spec.maxStance * (1 + 0.18 * depthTier)),
    damage: Math.round(spec.damage * (1 + 0.15 * depthTier)),
    maxShield: spec.maxShield ? Math.round(spec.maxShield * (1 + 0.22 * depthTier)) : undefined,
  };
}

function jitterDist(rng: () => number, base: number): number {
  return Number((base + (rng() * 1.1 - 0.5)).toFixed(1));
}

function pickMutator(rng: () => number): CorridorMutatorId {
  const idx = Math.floor(rng() * MUTATOR_KEYS.length);
  return MUTATOR_KEYS[Math.min(MUTATOR_KEYS.length - 1, Math.max(0, idx))];
}

export function buildStageOneWave(
  isExtractionMode: boolean,
  rng: () => number,
  lockdownLevel: LockdownLevel = 0,
): ArenaWaveDef {
  if (isExtractionMode) {
    const infected = scaleEnemyForLockdown(ROGUELITE_ENEMY_SPECS.infected, lockdownLevel);
    return {
      key: 'extract_r1',
      room: 'corridor',
      corridorRoom: 'narrow_corridor',
      label: '第 1 房 · 装卸窄廊（白手求生）',
      desc: '有限后墙窄廊，无爆炸机关。用亲手制作的木弓拉满控腿或爆头，贴身切简易小刀格挡/精防接踢击。',
      mutator: pickMutator(rng),
      props: [],
      enemies: [
        { spec: infected, distance: jitterDist(rng, 7.0) },
        { spec: infected, distance: jitterDist(rng, 9.4) },
      ],
    };
  }
  return {
    mutator: pickMutator(rng),
    ...loadingBayWave(jitterDist(rng, 8), jitterDist(rng, 10), ENEMY_SPECS.infected),
  };
}

export function buildStageTwoRoutePool(isExtractionMode: boolean, rng: () => number): RunRouteChoice[] {
  const mArmory = pickMutator(rng);
  const mArcane = pickMutator(rng);
  const mMarket = pickMutator(rng);
  const E = isExtractionMode ? ROGUELITE_ENEMY_SPECS : ENEMY_SPECS;

  return [
    {
      id: 'armory',
      sceneKey: 'armory',
      title: '军械重火库',
      tag: '重火 / 破盾线',
      desc: '遭遇能量盾卫与飞斧投掷手，入场前领取 X-09 电磁轨炮、超导核与穿甲弹。',
      tradeoffNote: '放弃魔导元素装备与草药补给，优先强化穿甲破盾。',
      mutator: mArmory,
      rewards: [
        { itemId: 'x09_railgun', count: 1, label: 'X-09 电磁轨炮' },
        { itemId: 'flux_core', count: 1, label: '超导核（可制线圈/护盾）' },
        { itemId: 'heavy_round', count: 6, label: '重型穿甲弹 ×6' },
      ],
      nextWave: {
        key: 'run_s2_armory',
        label: '军械外廊 · 盾卫伏击',
        desc: '能量盾卫正面抗实弹：射击电箱破盾、AP 贯通、打腿破势跪倒或致盲绕盾。',
        mutator: mArmory,
        props: [
          { kind: 'electric_box', distance: 5.4, lane: 1 },
          { kind: 'barrel', distance: 7.4, lane: -1 },
        ],
        enemies: [
          { spec: E.shield_guard, distance: jitterDist(rng, 5.2) },
          { spec: E.thrower, distance: jitterDist(rng, 8.4) },
        ],
      },
    },
    {
      id: 'arcane',
      sceneKey: 'arcane',
      title: '异常魔导室',
      tag: '元素 / 控再生',
      desc: '遭遇再生体精英与幼体，入场前领取凛冬冰霜、炽炎法典与精密零件。',
      tradeoffNote: '放弃重火破甲线，优先补齐冰火异常与燃烧压制。',
      mutator: mArcane,
      rewards: [
        { itemId: 'frost_prism', count: 1, label: '凛冬冰霜' },
        { itemId: 'fire_tome', count: 1, label: '炽炎法典' },
        { itemId: 'precision_parts', count: 1, label: '精密零件（破势/刀柄）' },
        { itemId: 'green_herb', count: 1, label: '绿色草药' },
      ],
      nextWave: {
        key: 'run_s2_arcane',
        label: '魔导隔间 · 再生狂潮',
        desc: '再生体精英会持续回血：射击油桶或用火焰/冰冻压制再生。',
        mutator: mArcane,
        props: [
          { kind: 'barrel', distance: 5.6, lane: -1 },
          { kind: 'electric_box', distance: 6.9, lane: 1 },
        ],
        enemies: [
          { spec: E.latcher, distance: jitterDist(rng, 4.3) },
          { spec: E.regenerator, distance: jitterDist(rng, 6.4) },
          { spec: E.latcher, distance: jitterDist(rng, 7.5) },
        ],
      },
    },
    {
      id: 'blackmarket',
      sceneKey: 'safehouse',
      title: '黑市改装间',
      tag: '混搭 / 跨系遗物',
      desc: '遭遇近敌与投掷手，入场前领取跨系遗物与高频火力补充。',
      tradeoffNote: '没有恢复草药，但可立刻搭建「实弹 × 元素」混搭。',
      mutator: mMarket,
      rewards: [
        { itemId: 'flux_conduit', count: 1, label: '聚能转接环（T型遗物）' },
        { itemId: 'vector_smg', count: 1, label: 'Vector 冲锋枪' },
        { itemId: 'pistol_round', count: 10, label: '9mm 弹药 ×10' },
      ],
      nextWave: {
        key: 'run_s2_market',
        label: '黑市暗廊 · 交叉火网',
        desc: '近敌逼近，击爆电箱拖住前排，给拦截后排飞斧留出时间。',
        mutator: mMarket,
        props: [{ kind: 'electric_box', distance: 5.9, lane: -1 }],
        enemies: [
          { spec: E.latcher, distance: jitterDist(rng, 4.2) },
          { spec: E.thrower, distance: jitterDist(rng, 8.3) },
        ],
      },
    },
  ];
}

export function buildFinalWave(
  isExtractionMode: boolean,
  mutator: CorridorMutatorId,
  rng: () => number,
): ArenaWaveDef {
  const E = isExtractionMode ? ROGUELITE_ENEMY_SPECS : ENEMY_SPECS;
  return {
    key: 'run_s3_final',
    room: 'junction',
    label: '核心封锁线 · 交叉终战',
    desc: '感染者与投掷手掩护重甲电锯精英。瞄准头部或用穿甲武器破甲，半血后精英会狂暴。',
    mutator,
    props: [
      { kind: 'barrel', distance: 5.5, lane: -1 },
      { kind: 'electric_box', distance: 7.4, lane: 1 },
    ],
    enemies: [
      { spec: E.infected, distance: jitterDist(rng, 4.8) },
      { spec: E.thrower, distance: jitterDist(rng, 8.6) },
      { spec: { ...E.brute, hidden: false }, distance: jitterDist(rng, 9.4) },
    ],
  };
}

/**
 * 5-room extraction cycle route generator:
 * Tightens free ammo handouts so players feel real scarcity and must weigh carrying contraband
 * to the Room 5 extraction lift vs trading high-value loot in the post-room black-market shop.
 */
export function buildExtractionRoutesForNextRoom(
  nextRoomIdx: number,
  extractionInterval: number,
  rng: () => number,
  seed = 42,
  lockdownLevel: LockdownLevel = 0,
): RunRouteChoice[] {
  const depthTier = Math.floor(nextRoomIdx / extractionInterval);
  const stepInCycle = nextRoomIdx % extractionInterval; // 1, 2, 3, 4 (0 is start of cycle 2)
  const S = (id: keyof typeof ROGUELITE_ENEMY_SPECS) =>
    scaleEnemyForLockdown(scaleEnemyForDepth(ROGUELITE_ENEMY_SPECS[id], depthTier), lockdownLevel);
  const withWild = (base: RunRouteChoice[]) => {
    const wild = buildWildcardRouteForStage({
      seed,
      nextRoomIdx,
      extractionInterval,
      scaleEnemy: S,
      lockdownLevel,
    });
    return wild ? [...base, wild] : base;
  };
  const mA = pickMutator(rng);
  const mB = pickMutator(rng);
  const roomNum = nextRoomIdx + 1;

  // Room 5 or Room 10: Extraction Lift Boss Gate!
  if (stepInCycle === extractionInterval - 1) {
    const bossWave: ArenaWaveDef = {
      key: `extract_gate_r${roomNum}`,
      room: 'junction',
      corridorRoom: 'sealed_room',
      label: `第 ${roomNum} 房 · 升降梯封闭封锁线（守关战）`,
      desc: '封闭守关战！封锁执行者·铁幕镇守撤离升降梯，利用破甲矢/打腿跪倒开盾或侧翼电箱局部麻痹破局。',
      mutator: mA,
      props: [{ kind: 'electric_box', distance: 6.6, lane: 1 }],
      enemies: [
        { spec: { ...S('crawler'), hidden: false }, distance: jitterDist(rng, 4.8) },
        { spec: S('warden'), distance: jitterDist(rng, 8.4) },
      ],
    };
    return [
      {
        id: 'armory',
        sceneKey: 'armory',
        title: `强袭撤离井（第 ${roomNum} 房守关）`,
        tag: '高价值战利品 · 撤离门前',
        desc: '直扑升降梯主井，回收战术黑匣子（◆74）与破甲弩矢 ×2 + 铁片，迎战守关铁幕！',
        tradeoffNote: '无战前生命恢复，携带黑匣子会占去 3 格空间。',
        mutator: mA,
        rewards: [
          { itemId: 'blackbox_recorder', count: 1, label: '战术黑匣子（◆74 · 3格战利品）' },
          { itemId: 'piercer', count: 2, label: '破甲弩矢 ×2' },
          { itemId: 'scrap', count: 1, label: '铁片 ×1' },
        ],
        nextWave: bossWave,
      },
      {
        id: 'safehouse',
        sceneKey: 'safehouse',
        title: `维修旁道切入（第 ${roomNum} 房守关）`,
        tag: '应急喘息 · 撤离门前',
        desc: '绕行电梯检修井，拾取铁片/绳子各 1 与一枚闪光弹并包扎 +15 HP，稳妥迎战守关执行者。',
        tradeoffNote: '放弃额外黑匣子，优先修理装备与保命撤离。',
        mutator: mA,
        rewards: [
          { itemId: 'flare', count: 1, label: '战术闪光弹 ×1' },
          { itemId: 'scrap', count: 1, label: '铁片 ×1' },
          { itemId: 'string', count: 1, label: '绳子 ×1' },
        ],
        repairKnife: 18,
        healHp: 15,
        nextWave: bossWave,
      },
    ];
  }

  // Room 6 (start of Deep Sector Cycle 2 — includes staging maintenance & scarce ammo so pushing deeper is a real tactical choice)
  if (stepInCycle === 0) {
    return [
      {
        id: 'armory',
        sceneKey: 'armory',
        title: `深层军械封锁廊（第 ${roomNum} 房）`,
        tag: '深层区 · 估值×1.35',
        desc: '深入二层封锁区：开启前哨补给箱整修冷兵器与伤口（+20 HP / 修械 +24），回收加密军用盘、枪械保养组、铁片与 9mm×4。',
        tradeoffNote: '深层敌人生命与伤害显著提升，阵亡将损失全部未投保物品。',
        mutator: mA,
        rewards: [
          { itemId: 'encrypted_drive', count: 1, label: '加密军用盘（◆48）' },
          { itemId: 'gunsmith_kit', count: 1, label: '枪械保养组（二选一配件）' },
          { itemId: 'scrap', count: 1, label: '铁片 ×1（深层整修）' },
          { itemId: 'pistol_round', count: 4, label: '9mm 弹药 ×4' },
        ],
        repairKnife: 20,
        repairMelee: 24,
        healHp: 20,
        nextWave: {
          key: `run_r${roomNum}_deep_armory`,
          room: 'loading',
          corridorRoom: 'wide_hall',
          label: `第 ${roomNum} 房 · 深层军械外廊`,
          desc: '深层猎杀者切入接敌，盾卫稳步压线。',
          mutator: mA,
          props: [{ kind: 'electric_box', distance: 6.4, lane: 1 }],
          enemies: [
            { spec: S('hunter'), distance: jitterDist(rng, 5.4) },
            { spec: S('shield_guard'), distance: jitterDist(rng, 7.6) },
          ],
        },
      },
      {
        id: 'arcane',
        sceneKey: 'arcane',
        title: `深层异常样本库（第 ${roomNum} 房）`,
        tag: '深层区 · 异形晶簇',
        desc: '潜伏爬行者与异常术士盘踞样本库，突入前完成应急包扎与修械（+20 HP / 修械 +24），回收异域晶簇、冷凝触媒与制箭素材。',
        tradeoffNote: '高价值 L 型晶簇占格更紧，需结合黑市易物控制耐久与血线。',
        mutator: mB,
        rewards: [
          { itemId: 'crystalline_sample', count: 1, label: '异域晶簇（◆68 · L型3格）' },
          { itemId: 'cryo_catalyst', count: 1, label: '冷凝触媒（二选一冰系遗物）' },
          { itemId: 'scrap', count: 1, label: '铁片 ×1' },
          { itemId: 'sticks', count: 1, label: '木条束 ×1' },
        ],
        repairKnife: 20,
        repairMelee: 24,
        healHp: 20,
        nextWave: {
          key: `run_r${roomNum}_deep_arcane`,
          room: 'corridor',
          corridorRoom: 'narrow_corridor',
          label: `第 ${roomNum} 房 · 深层样本管廊`,
          desc: '前排潜伏爬行者骚扰，后排异常术士远程蓄力。',
          mutator: mB,
          props: [],
          enemies: [
            { spec: { ...S('crawler'), hidden: false }, distance: jitterDist(rng, 4.8) },
            { spec: S('infected'), distance: jitterDist(rng, 6.6) },
            { spec: S('arcanist'), distance: jitterDist(rng, 9.4) },
          ],
        },
      },
    ];
  }

  // Step 1 in cycle (Room 2 or Room 7) — introduces Crossbow materials & first ranged threat!
  if (stepInCycle === 1) {
    return withWild([
      {
        id: 'armory',
        sceneKey: 'armory',
        title: `机工整备间（第 ${roomNum} 房 · 解锁简易弩）`,
        tag: '投掷威胁 / 造弩原料',
        desc: '遭遇近敌与后排飞斧投掷手！回收弩机、木板、木条束、铁片与加密军用盘（◆48），可合成简易弩与破甲矢。',
        tradeoffNote: '简易弩可一箭打断投掷手蓄力；击破本房即可缴获首把稀缺弹药手枪。',
        mutator: mA,
        rewards: [
          { itemId: 'trigger', count: 1, label: '弩机（贴木板合成简易弩）' },
          { itemId: 'plank', count: 1, label: '木板 ×1' },
          { itemId: 'sticks', count: 1, label: '木条束（削箭/弩矢）' },
          { itemId: 'scrap', count: 1, label: '铁片（修刀/制破甲矢）' },
          { itemId: 'encrypted_drive', count: 1, label: '加密军用盘（◆48 · 2格战利品）' },
        ],
        nextWave: {
          key: `run_r${roomNum}_armory`,
          room: 'corridor',
          corridorRoom: 'wide_hall',
          label: `第 ${roomNum} 房 · 宽厅投掷威胁`,
          desc: '利用掩体躲飞斧或用简易弩直接打断后排投掷手，近敌逼近时切小刀格挡反击。',
          mutator: mA,
          props: [],
          enemies: [
            { spec: S('infected'), distance: jitterDist(rng, 5.4) },
            { spec: S('thrower'), distance: jitterDist(rng, 8.6) },
          ],
        },
      },
      {
        id: 'arcane',
        sceneKey: 'arcane',
        title: `冷凝暗廊（第 ${roomNum} 房 · 绳索修弓）`,
        tag: '猎杀者 / 异形晶簇',
        desc: '猎杀者与潜伏爬行者出没！回收木条束、绳子、铁片、红草与高价值异域晶簇（◆68）。',
        tradeoffNote: 'L 型晶簇占 3 格但估值丰厚；绳子与铁片可立即修满弓刀耐久。',
        mutator: mB,
        rewards: [
          { itemId: 'sticks', count: 1, label: '木条束 ×1' },
          { itemId: 'string', count: 1, label: '绳子（修弓）' },
          { itemId: 'scrap', count: 1, label: '铁片（修刀）' },
          { itemId: 'red_herb', count: 1, label: '红色草药（可合混药）' },
          { itemId: 'crystalline_sample', count: 1, label: '异域晶簇（◆68 · L型战利品）' },
        ],
        nextWave: {
          key: `run_r${roomNum}_cryo`,
          room: 'corridor',
          corridorRoom: 'narrow_corridor',
          label: `第 ${roomNum} 房 · 冷凝暗廊`,
          desc: '猎杀者快速突进，满蓄木弓打腿延后起手，或用精防接踢击稳住阵脚。',
          mutator: mB,
          props: [],
          enemies: [
            { spec: { ...S('crawler'), hidden: false }, distance: jitterDist(rng, 4.8) },
            { spec: S('hunter'), distance: jitterDist(rng, 7.0) },
          ],
        },
      },
    ]);
  }

  // Step 2 in cycle (Room 3 or Room 8) — first real firearm vs bow/crossbow/melee mix!
  if (stepInCycle === 2) {
    return withWild([
      {
        id: 'arcane',
        sceneKey: 'arcane',
        title: `审讯隔间（第 ${roomNum} 房 · 再生精英）`,
        tag: '再生精英 / 巨额战利品',
        desc: '再生体精英与异常术士把守，藏有密封同位素罐（◆96 · 4格战利品）与冷凝触媒！',
        tradeoffNote: '同位素罐占 2×2 四格且零战力；侧翼有 1 枚油桶可供控火压制再生（贴身引爆会误伤自己）。',
        mutator: mA,
        rewards: [
          { itemId: 'sealed_isotope', count: 1, label: '密封同位素罐（◆96 · 2×2战利品）' },
          { itemId: 'cryo_catalyst', count: 1, label: '冷凝触媒（二选一冰系遗物）' },
          { itemId: 'ammo_parts', count: 1, label: '弹药组件包（可压 9mm ×3）' },
        ],
        nextWave: {
          key: `run_r${roomNum}_interrogation`,
          room: 'corridor',
          corridorRoom: 'narrow_corridor',
          label: `第 ${roomNum} 房 · 审讯隔间`,
          desc: '再生体持续回血，利用油桶轻燃抑再生并集火弱点，用弩或手枪打断后排术士。',
          mutator: mA,
          props: [{ kind: 'barrel', distance: 6.4, lane: -1 }],
          enemies: [
            { spec: S('regenerator'), distance: jitterDist(rng, 6.0) },
            { spec: S('arcanist'), distance: jitterDist(rng, 9.2) },
          ],
        },
      },
      {
        id: 'blackmarket',
        sceneKey: 'safehouse',
        title: `封锁中庭（第 ${roomNum} 房 · 盾卫防线）`,
        tag: '能量盾卫 / 枪械改装',
        desc: '能量盾卫与猎杀者封锁中庭！拾取枪械保养组、精密零件与加密军用盘（◆48）。',
        tradeoffNote: '手枪弹稀缺：优先用破甲弩矢、打腿跪倒开盾或侧翼局部电箱打开护盾缺口。',
        mutator: mB,
        rewards: [
          { itemId: 'gunsmith_kit', count: 1, label: '枪械保养组（装弹器/收束器）' },
          { itemId: 'precision_parts', count: 1, label: '精密零件（破势/刀柄/快拔包）' },
          { itemId: 'encrypted_drive', count: 1, label: '加密军用盘（◆48）' },
        ],
        nextWave: {
          key: `run_r${roomNum}_courtyard`,
          room: 'loading',
          corridorRoom: 'wide_hall',
          label: `第 ${roomNum} 房 · 封锁中庭`,
          desc: '猎杀者掩护盾卫推进，注意有限后墙距离，切忌无脑后退触发追击。',
          mutator: mB,
          props: [{ kind: 'electric_box', distance: 6.5, lane: 1 }],
          enemies: [
            { spec: S('hunter'), distance: jitterDist(rng, 5.2) },
            { spec: S('shield_guard'), distance: jitterDist(rng, 7.8) },
          ],
        },
      },
    ]);
  }

  // Step 3 in cycle (Room 4 or Room 9 — pre-extraction high pressure room)
  return withWild([
    {
      id: 'armory',
      sceneKey: 'armory',
      title: `高压突围廊（第 ${roomNum} 房 · 撤离前哨）`,
      tag: '重甲电锯 / 高价值黑匣',
      desc: '撤离点前的重兵防线：重甲电锯精英与投掷手驻守，缴获战术黑匣子（◆74）与超导核。',
      tradeoffNote: '非 AP 打电锯躯干会跳弹，务必瞄头/打腿或备好破甲弩矢！',
      mutator: mA,
      rewards: [
        { itemId: 'blackbox_recorder', count: 1, label: '战术黑匣子（◆74 · 1×3战利品）' },
        { itemId: 'flux_core', count: 1, label: '超导核（可合超导线圈/一次性护盾）' },
        { itemId: 'ammo_parts', count: 1, label: '弹药组件包（可压 9mm ×3）' },
      ],
      nextWave: {
        key: `run_r${roomNum}_gauntlet`,
        room: 'junction',
        corridorRoom: 'junction',
        label: `第 ${roomNum} 房 · 撤离前哨交叉口`,
        desc: '重甲电锯稳步压上，先解决前排或用弩断投掷手，切忌贴身引爆油桶。',
        mutator: mA,
        props: [{ kind: 'barrel', distance: 6.6, lane: -1 }],
        enemies: [
          { spec: S('infected'), distance: jitterDist(rng, 5.2) },
          { spec: { ...S('brute'), hidden: false }, distance: jitterDist(rng, 8.4) },
          { spec: S('thrower'), distance: jitterDist(rng, 9.8) },
        ],
      },
    },
    {
      id: 'arcane',
      sceneKey: 'arcane',
      title: `反应堆旁道（第 ${roomNum} 房 · 撤离前哨）`,
      tag: '双精英压制 / 进阶主武',
      desc: '重盾督军与异常术士双线堵截，可拾取 M14 精确射手步枪（◆78）与电弧继电器。',
      tradeoffNote: 'M14 占 6 格且消耗稀缺重弹，需权衡自用还是到黑市折价换取救命补给。',
      mutator: mB,
      rewards: [
        { itemId: 'm14_dmr', count: 1, label: 'M14 精确射手步枪（◆78 · 2×3）' },
        { itemId: 'arc_relay', count: 1, label: '电弧继电器（可合转接环/电容）' },
        { itemId: 'red_herb', count: 1, label: '红色草药' },
      ],
      nextWave: {
        key: `run_r${roomNum}_reactor`,
        room: 'corridor',
        corridorRoom: 'junction',
        label: `第 ${roomNum} 房 · 反应堆交叉口`,
        desc: '重盾督军正面压境，利用破甲弩矢、打腿跪倒或侧翼局部电箱打开窗口。',
        mutator: mB,
        props: [{ kind: 'electric_box', distance: 6.8, lane: 1 }],
        enemies: [
          { spec: S('bulwark'), distance: jitterDist(rng, 6.0) },
          { spec: S('arcanist'), distance: jitterDist(rng, 9.2) },
        ],
      },
    },
  ]);
}

export function buildRouteChoicesForStage(
  isExtractionMode: boolean,
  stageIndex: number,
  extractionInterval: number,
  rng: () => number,
  seed = 42,
  lockdownLevel: LockdownLevel = 0,
): RunRouteChoice[] {
  if (isExtractionMode) {
    return buildExtractionRoutesForNextRoom(
      stageIndex + 1,
      extractionInterval,
      rng,
      seed,
      lockdownLevel,
    );
  }

  if (stageIndex === 0) {
    const pool = buildStageTwoRoutePool(isExtractionMode, rng);
    const dropIdx = Math.floor(rng() * pool.length);
    return pool.filter((_, idx) => idx !== dropIdx).slice(0, 2);
  }

  const finalMutator = pickMutator(rng);
  const finalWave = buildFinalWave(isExtractionMode, finalMutator, rng);
  return [
    {
      id: 'safehouse',
      sceneKey: 'safehouse',
      title: '战术安全屋',
      tag: '续航 / 稳健备战',
      desc: '补充弹药、修刀 +30 与休整 +25 HP，确保稳健进入重甲终战。',
      tradeoffNote: '放弃额外穿甲弹与稀缺核心奖励。',
      mutator: finalMutator,
      rewards: [
        { itemId: 'pistol_round', count: 10, label: '9mm 弹药 ×10' },
        { itemId: 'shell_round', count: 4, label: '12G 霰弹 ×4' },
        { itemId: 'green_herb', count: 1, label: '绿色草药' },
      ],
      repairKnife: 30,
      healHp: 25,
      nextWave: finalWave,
    },
    {
      id: 'armory',
      sceneKey: 'armory',
      title: '封锁前军械补给',
      tag: '强攻 / 高收益',
      desc: '领取重型穿甲弹 ×6、超导核与截击机芯，直面二阶段狂暴重甲精英。',
      tradeoffNote: '无生命恢复与修刀补给，考验残血控场与护盾取舍。',
      mutator: finalMutator,
      rewards: [
        { itemId: 'heavy_round', count: 6, label: '重型穿甲弹 ×6' },
        { itemId: 'flux_core', count: 1, label: '超导核' },
        { itemId: 'disrupt_core', count: 1, label: '截击机芯' },
      ],
      nextWave: finalWave,
    },
  ];
}

export function buildDraftOptions(params: {
  isExtractionMode: boolean;
  seed: number;
  stageIndex: number;
  extractionInterval?: number;
  board: AttacheCaseBoard;
  draftPickedIds: ReadonlySet<string>;
}): RunDraftOption[] {
  const {
    isExtractionMode,
    seed,
    stageIndex,
    extractionInterval = 5,
    board,
    draftPickedIds,
  } = params;
  const pool = isExtractionMode ? EXTENDED_EXTRACTION_DRAFT_POOL : CLASSIC_DRAFT_POOL;
  const rewardRng = makeSeededRng(seed ^ (0x51a7 + stageIndex));
  const owned = new Set([...board.placed, ...board.tray].map((i) => i.id));
  const shuffle = <T,>(arr: T[]): T[] => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rewardRng() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  if (isExtractionMode) {
    // A1 convergence:
    // - Rooms 1-2: survival materials, primitive ammo, mods & contraband.
    // - Rooms 3-5: grounded modern firearms + tactical mods + rare anomaly relics (no sci-fi/magic weapons).
    // - Deep Sector (Room 6+): unlocks rare anomaly prototype weapons (tesla_projector, void_lance, astral_wand).
    const groundedPool =
      stageIndex < extractionInterval
        ? pool.filter((o) => !ANOMALY_PROTOTYPE_WEAPON_IDS.has(o.itemId))
        : pool;
    const stagePool =
      stageIndex < 2
        ? [
            ...EARLY_SURVIVAL_DRAFTS,
            ...groundedPool.filter(
              (o) => !LATE_TIER_WEAPON_IDS.has(o.itemId) && o.rarity !== 'weapon',
            ),
          ]
        : groundedPool;
    const contrabands = shuffle(
      stagePool.filter((o) => o.rarity === 'contraband' && !draftPickedIds.has(o.id)),
    );
    const relicsOrWeapons = shuffle(
      stagePool.filter(
        (o) =>
          (o.rarity === 'relic' || o.rarity === 'weapon' || o.rarity === 'mod') &&
          !draftPickedIds.has(o.id) &&
          !owned.has(o.itemId),
      ),
    );
    const others = shuffle(
      stagePool.filter(
        (o) =>
          o.rarity !== 'contraband' &&
          !draftPickedIds.has(o.id) &&
          (o.rarity === 'supply' || !owned.has(o.itemId)),
      ),
    );
    const picks: RunDraftOption[] = [];
    if (stageIndex === 0) {
      picks.push(EARLY_SURVIVAL_DRAFTS[0], EARLY_SURVIVAL_DRAFTS[1], EARLY_SURVIVAL_DRAFTS[2]);
      return picks;
    }
    if (contrabands.length > 0) picks.push(contrabands[0]);
    if (relicsOrWeapons.length > 0) picks.push(relicsOrWeapons[0]);
    for (const cand of [...others, ...shuffle([...stagePool])]) {
      if (picks.length >= 3) break;
      if (!picks.some((p) => p.id === cand.id)) picks.push(cand);
    }
    return picks;
  }

  const relics = pool.filter(
    (o) => o.rarity === 'relic' && !draftPickedIds.has(o.id) && !owned.has(o.itemId),
  );
  const others = pool.filter(
    (o) =>
      o.rarity !== 'relic' &&
      !draftPickedIds.has(o.id) &&
      (o.rarity === 'supply' || !owned.has(o.itemId)),
  );

  const picks: RunDraftOption[] = [];
  const sRelics = shuffle(relics);
  const sOthers = shuffle(others);
  if (sRelics.length > 0) picks.push(sRelics[0]);
  for (const cand of sOthers) {
    if (picks.length >= 3) break;
    if (!picks.some((p) => p.id === cand.id)) picks.push(cand);
  }
  for (const cand of shuffle([...pool])) {
    if (picks.length >= 3) break;
    if (!picks.some((p) => p.id === cand.id)) picks.push(cand);
  }
  return picks;
}
