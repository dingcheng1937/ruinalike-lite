import { AXE, PIPE, KNIFE } from './melee.ts';
import type { ResolvedWeaponMod } from '../../../shared/case/engine/case-board.ts';

export type FpsFireParadigm = 'hitscan' | 'projectile' | 'charge_pierce' | 'beam' | 'melee';
export type FpsResourceType = 'ammo' | 'heat' | 'mana' | 'durability' | 'consumable';
export type FpsOpticKind =
  | 'iron'
  | 'holo'
  | 'ghost_ring'
  | 'scope'
  | 'ladder'
  | 'minigun'
  | 'rail'
  | 'laser'
  | 'tome'
  | 'staff'
  | 'wand'
  | 'prism'
  | 'knife'
  | 'flashbang';

export type FpsShellKind = 'brass' | '12g' | '556' | '338' | null;
export type FpsJuicePresetKey = 'raw' | 'tactical' | 'arcade';
export type FpsElementTag = 'physical' | 'fire' | 'shock' | 'frost' | 'plasma';
export type FpsCaseAmmoId = 'arrow'|'bolt'|'piercer'|'pistol_round' | 'shell_round' | 'heavy_round';

/** Pure visual & tactile parameters (strictly zero audio fields). */
export interface FpsJuiceConfig {
  shakeScale: number;
  hitstop: boolean;
  vfx: boolean;
  flash: boolean;
  sway: boolean;
  adsMode: 'hold' | 'toggle';
}

export const FPS_JUICE_PRESETS: Record<FpsJuicePresetKey, FpsJuiceConfig> = {
  raw: {
    shakeScale: 0,
    hitstop: false,
    vfx: false,
    flash: false,
    sway: false,
    adsMode: 'hold',
  },
  tactical: {
    shakeScale: 1.0,
    hitstop: true,
    vfx: true,
    flash: true,
    sway: true,
    adsMode: 'hold',
  },
  arcade: {
    shakeScale: 1.7,
    hitstop: true,
    vfx: true,
    flash: true,
    sway: false,
    adsMode: 'hold',
  },
};

export interface FpsWeaponInfo {
  tag: string;
  paradigm: string;
  ballistics: string;
  alt: string;
  feel: string;
}

export interface FpsWeaponSpec {
  melee?: import('../../../schema/corridor-fps.ts').MeleeProfile;
  instanceUid?:string;
  drawSeconds?:number;
  linkedPart?:string;
  stanceMultiplier?:number;
  id: string;
  tab: 0 | 1 | 2;
  name: string;
  short: string;
  badge: string;
  paradigm: FpsFireParadigm;
  optic: FpsOpticKind;
  resType: FpsResourceType;
  magSize: number;
  reloadTime: number;
  rpm: number;
  auto: boolean;
  damage: number;
  pellets: number;
  range: number;
  hipSpread: number;
  adsSpread: number;
  /** RE4R dynamic crosshair focus time in seconds while ADS is active. */
  focusDuration: number;
  bloomPerShot: number;
  maxBloom: number;
  adsZoom: number;
  adsSpeed: number;
  recoilPitch: number;
  recoilYaw: number;
  shake: number;
  kickBack: number;
  swayAmp: number;
  ap: boolean;
  pierce?: boolean;
  shell: FpsShellKind;
  hasLaser?: boolean;
  flashColor: string;
  re4HandKind?: 'shot' | 'spread' | 'knife' | null;
  ammoPool?: 'pistol' | 'shotgun' | 'smg' | 'rifle' | 'grenade';
  element?: FpsElementTag;
  caseItemId?: string;
  caseAmmoId?: FpsCaseAmmoId;
  heatPerShot?: number;
  recoilRecoveryMult?: number;
  aoeRadius?: number;
  manaCost?: number;
  info: FpsWeaponInfo;
}

/**
 * Complete 12-archetype spectrum ported from 2d_fps_v2.html (audio-free).
 * Tab 0: Modern firearms | Tab 1: Heavy & Sci-Fi | Tab 2: Elemental & Arcane
 */
export const V2_SPECTRUM_WEAPONS: readonly FpsWeaponSpec[] = [
  // ================= Tab 0: Modern Firearms =================
  {
    id: 'g19',
    tab: 0,
    name: 'G19 战术手枪',
    short: 'G19 手枪',
    badge: 'Hitscan 半自动',
    paradigm: 'hitscan',
    optic: 'iron',
    resType: 'ammo',
    magSize: 15,
    reloadTime: 1.1,
    rpm: 480,
    auto: false,
    damage: 32,
    pellets: 1,
    range: 55,
    hipSpread: 16,
    adsSpread: 2,
    focusDuration: 0.22,
    bloomPerShot: 4.5,
    maxBloom: 40,
    adsZoom: 1.28,
    adsSpeed: 9.5,
    recoilPitch: 13,
    recoilYaw: 4,
    shake: 5,
    kickBack: 22,
    swayAmp: 2.2,
    ap: false,
    shell: 'brass',
    flashColor: '#fde047',
    ammoPool: 'pistol',
    info: {
      tag: 'HITSCAN',
      paradigm: '即时射线 (Semi-Auto Hitscan)',
      ballistics: '零飞行延迟，单发精准点射',
      alt: '右键举起夜光三点机瞄，收束散布',
      feel: '清脆套筒后座、黄铜抛壳、枪口焰闪光',
    },
  },
  {
    id: 'vector',
    tab: 0,
    name: 'Vector .45 冲锋枪',
    short: 'Vector 冲锋',
    badge: '超高射速全自动',
    paradigm: 'hitscan',
    optic: 'holo',
    resType: 'ammo',
    magSize: 33,
    reloadTime: 1.45,
    rpm: 1100,
    auto: true,
    damage: 18,
    pellets: 1,
    range: 45,
    hipSpread: 26,
    adsSpread: 6,
    focusDuration: 0.24,
    bloomPerShot: 4.5,
    maxBloom: 40,
    adsZoom: 1.42,
    adsSpeed: 8.8,
    recoilPitch: 7.5,
    recoilYaw: 6.5,
    shake: 4.5,
    kickBack: 16,
    swayAmp: 2.2,
    ap: false,
    shell: 'brass',
    flashColor: '#fde047',
    ammoPool: 'smg',
    info: {
      tag: 'BULLET HOSE',
      paradigm: '全自动高射速泼水 (1100 RPM)',
      ballistics: '高频持续射线 + 累积散布爬升',
      alt: '右键全息红点瞄准，压枪控散布',
      feel: '极速枪口焰闪烁、密集抛壳瀑布',
    },
  },
  {
    id: 'm870',
    tab: 0,
    name: 'M870 霰弹枪',
    short: 'M870 霰弹',
    badge: '多弹丸散射',
    paradigm: 'hitscan',
    optic: 'ghost_ring',
    resType: 'ammo',
    magSize: 6,
    reloadTime: 1.75,
    rpm: 76,
    auto: false,
    damage: 20,
    pellets: 8,
    range: 30,
    hipSpread: 56,
    adsSpread: 24,
    focusDuration: 0.3,
    bloomPerShot: 8,
    maxBloom: 40,
    adsZoom: 1.24,
    adsSpeed: 7.2,
    recoilPitch: 34,
    recoilYaw: 10,
    shake: 14,
    kickBack: 44,
    swayAmp: 2.4,
    ap: false,
    shell: '12g',
    flashColor: '#fb923c',
    ammoPool: 'shotgun',
    info: {
      tag: 'MULTI-PELLET',
      paradigm: '多弹丸锥形散射 (8 颗鹿弹)',
      ballistics: '单次触发 8 条随机散布射线',
      alt: '右键幽灵环瞄具，显著收束弹丸散布',
      feel: '重型后坐上跳、200ms 延迟泵动下沉与红壳抛飞',
    },
  },
  {
    id: 'm24',
    tab: 0,
    name: 'M24 栓动狙击枪',
    short: 'M24 狙击',
    badge: '高倍光学穿甲',
    paradigm: 'hitscan',
    optic: 'scope',
    resType: 'ammo',
    magSize: 5,
    reloadTime: 2.0,
    rpm: 55,
    auto: false,
    damage: 140,
    pellets: 1,
    range: 80,
    hipSpread: 62,
    adsSpread: 0.5,
    focusDuration: 0.25,
    bloomPerShot: 10,
    maxBloom: 36,
    adsZoom: 2.65,
    adsSpeed: 5.8,
    recoilPitch: 42,
    recoilYaw: 6,
    shake: 16,
    kickBack: 48,
    swayAmp: 11,
    ap: true,
    pierce: true,
    shell: '338',
    flashColor: '#fef08a',
    ammoPool: 'rifle',
    info: {
      tag: 'SNIPER AP',
      paradigm: '高倍光学镜 + 穿甲狙击',
      ballistics: '可击穿重甲，带呼吸晃动',
      alt: '右键 2.65x 密位镜，按住 Shift 屏息稳枪',
      feel: '暗角呼吸脉动屏息、延迟拉栓动作、远距穿甲',
    },
  },

  // ================= Tab 1: Heavy & Sci-Fi =================
  {
    id: 'm134',
    tab: 1,
    name: 'M134 加特林机枪',
    short: 'M134 加特林',
    badge: '预热旋转机枪',
    paradigm: 'hitscan',
    optic: 'minigun',
    resType: 'ammo',
    magSize: 150,
    reloadTime: 2.4,
    rpm: 1500,
    auto: true,
    damage: 16,
    pellets: 1,
    range: 55,
    hipSpread: 34,
    adsSpread: 22,
    focusDuration: 0.2,
    bloomPerShot: 3.5,
    maxBloom: 40,
    adsZoom: 1.15,
    adsSpeed: 5.0,
    recoilPitch: 4.5,
    recoilYaw: 5.5,
    shake: 5.5,
    kickBack: 14,
    swayAmp: 2.0,
    ap: false,
    shell: 'brass',
    flashColor: '#fde047',
    ammoPool: 'smg',
    info: {
      tag: 'SPIN-UP',
      paradigm: '预热旋转多管压制 (Spin-up)',
      ballistics: '枪管转速达标 (≥72%) 后倾泻弹幕',
      alt: '右键空转预热保持转速，随时瞬间开火',
      feel: '6 管高速旋转、准星预热进度弧、密集弹壳雨',
    },
  },
  {
    id: 'm79',
    tab: 1,
    name: 'M79 榴弹发射器',
    short: 'M79 榴弹',
    badge: '重力抛物线 AOE',
    paradigm: 'projectile',
    optic: 'ladder',
    resType: 'ammo',
    magSize: 1,
    reloadTime: 1.15,
    rpm: 60,
    auto: false,
    damage: 130,
    pellets: 1,
    range: 55,
    hipSpread: 6,
    adsSpread: 2,
    focusDuration: 0.2,
    bloomPerShot: 0,
    maxBloom: 0,
    adsZoom: 1.22,
    adsSpeed: 7.0,
    recoilPitch: 28,
    recoilYaw: 5,
    shake: 15,
    kickBack: 38,
    swayAmp: 1.8,
    ap: true,
    shell: null,
    flashColor: '#fbbf24',
    ammoPool: 'grenade',
    aoeRadius: 155,
    info: {
      tag: 'PROJECTILE AOE',
      paradigm: '重力抛射物 + 范围爆炸',
      ballistics: '可见实体榴弹按抛物线飞行并范围杀伤',
      alt: '右键立起梯形表尺，显示抛物线落点预测',
      feel: '大幅后坐上跳 + 扩散金色冲击波环',
    },
  },
  {
    id: 'x09',
    tab: 1,
    name: 'X-09 电磁轨炮',
    short: 'X-09 轨炮',
    badge: '蓄力全穿透',
    paradigm: 'charge_pierce',
    optic: 'rail',
    resType: 'ammo',
    magSize: 4,
    reloadTime: 1.9,
    rpm: 45,
    auto: false,
    damage: 185,
    pellets: 1,
    range: 90,
    hipSpread: 4,
    adsSpread: 0.5,
    focusDuration: 0.1,
    bloomPerShot: 0,
    maxBloom: 0,
    adsZoom: 1.55,
    adsSpeed: 6.5,
    recoilPitch: 46,
    recoilYaw: 4,
    shake: 20,
    kickBack: 46,
    swayAmp: 1.5,
    ap: true,
    pierce: true,
    shell: null,
    flashColor: '#22d3ee',
    ammoPool: 'rifle',
    info: {
      tag: 'CHARGE PIERCE',
      paradigm: '电磁蓄力 + 全层穿透射线',
      ballistics: '无视装甲并同时贯穿 10m/25m/50m 所有目标',
      alt: '按住左键或右键蓄力，松开释放等离子光环',
      feel: '双轨青光聚能、40ms 强烈顿帧与扩散等离子环',
    },
  },
  {
    id: 'helios',
    tab: 1,
    name: 'Helios 脉冲激光',
    short: 'Helios 激光',
    badge: '持续光束过热',
    paradigm: 'beam',
    optic: 'laser',
    resType: 'heat',
    magSize: 100,
    reloadTime: 1.6,
    rpm: 900,
    auto: true,
    damage: 11,
    pellets: 1,
    range: 65,
    hipSpread: 2,
    adsSpread: 0.5,
    focusDuration: 0.1,
    bloomPerShot: 0,
    maxBloom: 0,
    adsZoom: 1.35,
    adsSpeed: 7.5,
    recoilPitch: 1.2,
    recoilYaw: 1.2,
    shake: 2.2,
    kickBack: 4,
    swayAmp: 1.2,
    ap: false,
    shell: null,
    flashColor: '#f97316',
    info: {
      tag: 'BEAM / HEAT',
      paradigm: '持续灼烧光束 + 过热散热机制',
      ballistics: '零延迟高频跳伤，在靶面留下发光焦痕',
      alt: '右键聚焦为高能过载光矛（伤害 +64%，升温更快）',
      feel: '热量表脉动、过热白色蒸汽喷涌散热',
    },
  },

  // ================= Tab 2: Elemental & Arcane Magic =================
  {
    id: 'fire_tome',
    tab: 2,
    name: '炽炎法典 - 火球术',
    short: '炽炎火球',
    badge: '蓄力陨石 + 燃烧',
    paradigm: 'projectile',
    optic: 'tome',
    resType: 'mana',
    magSize: 100,
    reloadTime: 1.0,
    rpm: 150,
    auto: false,
    damage: 55,
    pellets: 1,
    range: 60,
    hipSpread: 4,
    adsSpread: 1,
    focusDuration: 0.15,
    bloomPerShot: 0,
    maxBloom: 0,
    adsZoom: 1.18,
    adsSpeed: 6.5,
    recoilPitch: 16,
    recoilYaw: 3,
    shake: 12,
    kickBack: 20,
    swayAmp: 1.8,
    ap: true,
    shell: null,
    flashColor: '#fb923c',
    aoeRadius: 65,
    manaCost: 14,
    info: {
      tag: 'CHARGE + DOT',
      paradigm: '元素抛射物 + 持续燃烧 (DoT)',
      ballistics: '左键速射火弹；命中后附加持续燃烧火焰',
      alt: '按住右键蓄力巨型陨石火球，松开引爆大范围 AOE',
      feel: '法典悬浮聚能、火尾抛射、目标持续跳字燃烧',
    },
  },
  {
    id: 'storm_staff',
    tab: 2,
    name: '风暴法杖 - 连锁闪电',
    short: '连锁闪电',
    badge: '即时弹射链伤',
    paradigm: 'hitscan',
    optic: 'staff',
    resType: 'mana',
    magSize: 100,
    reloadTime: 1.0,
    rpm: 220,
    auto: false,
    damage: 46,
    pellets: 1,
    range: 65,
    hipSpread: 4,
    adsSpread: 1,
    focusDuration: 0.1,
    bloomPerShot: 0,
    maxBloom: 0,
    adsZoom: 1.15,
    adsSpeed: 7.5,
    recoilPitch: 10,
    recoilYaw: 4,
    shake: 8,
    kickBack: 14,
    swayAmp: 1.8,
    ap: false,
    shell: null,
    flashColor: '#38bdf8',
    manaCost: 16,
    info: {
      tag: 'CHAIN / BOUNCE',
      paradigm: '即时折线电弧 + 自动连锁弹射',
      ballistics: '命中后自动向周围最多 3 个目标弹射闪电',
      alt: '右键释放过载雷霆震荡，大范围 4 连清场',
      feel: '程序化锯齿电弧、蓝紫闪光连跳',
    },
  },
  {
    id: 'astral_wand',
    tab: 2,
    name: '星界魔杖 - 追踪飞弹',
    short: '星界飞弹',
    badge: '多目标锁定追踪',
    paradigm: 'projectile',
    optic: 'wand',
    resType: 'mana',
    magSize: 100,
    reloadTime: 1.0,
    rpm: 260,
    auto: false,
    damage: 42,
    pellets: 1,
    range: 65,
    hipSpread: 4,
    adsSpread: 1,
    focusDuration: 0.1,
    bloomPerShot: 0,
    maxBloom: 0,
    adsZoom: 1.2,
    adsSpeed: 7.0,
    recoilPitch: 8,
    recoilYaw: 2,
    shake: 5,
    kickBack: 10,
    swayAmp: 1.5,
    ap: true,
    shell: null,
    flashColor: '#c084fc',
    manaCost: 12,
    info: {
      tag: 'MULTI-LOCK',
      paradigm: '多目标扫瞄锁定 + 贝塞尔曲线追踪',
      ballistics: '飞弹沿弧线自动拐弯并打击锁定目标',
      alt: '按住右键扫过目标锁定最多 6 发，松开齐射！',
      feel: '菱形 LOCK 标记脉冲、星光拖尾齐射',
    },
  },
  {
    id: 'frost_prism',
    tab: 2,
    name: '凛冬魔导器 - 冰霜射线',
    short: '凛冬冰霜',
    badge: '冰冻控场 + 碎冰',
    paradigm: 'beam',
    optic: 'prism',
    resType: 'mana',
    magSize: 100,
    reloadTime: 1.0,
    rpm: 600,
    auto: true,
    damage: 9,
    pellets: 1,
    range: 55,
    hipSpread: 8,
    adsSpread: 2,
    focusDuration: 0.1,
    bloomPerShot: 0,
    maxBloom: 0,
    adsZoom: 1.25,
    adsSpeed: 7.0,
    recoilPitch: 1,
    recoilYaw: 1,
    shake: 2,
    kickBack: 4,
    swayAmp: 1.2,
    ap: false,
    shell: null,
    flashColor: '#38bdf8',
    manaCost: 14,
    info: {
      tag: 'CC + SHATTER',
      paradigm: '减速控场光束 + 冻结碎冰暴击',
      ballistics: '持续冰霜喷流可让移动目标彻底冻结成冰块',
      alt: '右键发射破冰长矛，命中冻结目标触发 2.8× 碎冰！',
      feel: '目标冻结覆膜急停、青白冰晶爆碎 + 35ms 顿帧',
    },
  },
];

export const RE4_BASE_WEAPONS: Record<string, FpsWeaponSpec> = {
  sls_pistol: {
    id: 'sls_pistol',
    tab: 0,
    name: '银鹰手枪 (9mm)',
    short: '银鹰手枪',
    badge: 'RE4R 动态收束',
    paradigm: 'hitscan',
    optic: 'iron',
    resType: 'ammo',
    magSize: 10,
    reloadTime: 1.15,
    rpm: 360,
    auto: false,
    damage: 24,
    pellets: 1,
    range: 14,
    hipSpread: 40,
    adsSpread: 3,
    focusDuration: 0.36,
    bloomPerShot: 14,
    maxBloom: 42,
    adsZoom: 1.24,
    adsSpeed: 8.6,
    recoilPitch: 14,
    recoilYaw: 4.5,
    shake: 6.2,
    kickBack: 26,
    swayAmp: 3.6,
    ap: false,
    shell: 'brass',
    flashColor: '#ffbe63',
    re4HandKind: 'shot',
    ammoPool: 'pistol',
    recoilRecoveryMult: 1,
    info: {
      tag: 'RE4R HANDGUN',
      paradigm: '动态收束单发点射',
      ballistics: '右键等待准星收束后精确爆头/打腿失衡；连点会炸开准星',
      alt: '右键越肩 1.24x 推镜（装配激光瞄具可瞬时锁点）',
      feel: '写实手部后座、橘色枪口焰点亮暗廊、黄铜抛壳',
    },
  },
  m870_shotgun: {
    id: 'm870_shotgun',
    tab: 0,
    name: 'M870 泵动霰弹枪',
    short: 'M870 霰弹',
    badge: '8 弹丸轰飞',
    paradigm: 'hitscan',
    optic: 'ghost_ring',
    resType: 'ammo',
    magSize: 6,
    reloadTime: 1.85,
    rpm: 73,
    auto: false,
    damage: 56,
    pellets: 8,
    range: 9,
    hipSpread: 58,
    adsSpread: 30,
    focusDuration: 0.35,
    bloomPerShot: 18,
    maxBloom: 46,
    adsZoom: 1.2,
    adsSpeed: 6.8,
    recoilPitch: 36,
    recoilYaw: 11,
    shake: 14.5,
    kickBack: 46,
    swayAmp: 4.2,
    ap: false,
    shell: '12g',
    flashColor: '#ff963b',
    re4HandKind: 'spread',
    ammoPool: 'shotgun',
    recoilRecoveryMult: 1,
    info: {
      tag: 'RE4R SHOTGUN',
      paradigm: '近距 8 颗鹿弹扩散压制',
      ballistics: '单发每颗弹丸独立判部位，贴脸 ≤2.5m 轰飞普通敌人',
      alt: '右键幽灵环收束鹿弹散布圈（装收束器再缩 30%）',
      feel: '重型后坐、200ms 延迟泵动下沉与红壳抛飞',
    },
  },
  combat_knife: {
    id: 'combat_knife',
    tab: 0,
    name: '制式战术小刀',
    short: '战术小刀',
    badge: '近战 / 刀反 / 处决',
    paradigm: 'melee',
    optic: 'knife',
    resType: 'durability',
    magSize: 100,
    reloadTime: 0.5,
    rpm: 115,
    auto: false,
    damage: 26,
    pellets: 1,
    range: 2.8,
    hipSpread: 0,
    adsSpread: 0,
    focusDuration: 0.1,
    bloomPerShot: 0,
    maxBloom: 0,
    adsZoom: 1.06,
    adsSpeed: 10,
    recoilPitch: 8,
    recoilYaw: 5,
    shake: 4.5,
    kickBack: 18,
    swayAmp: 1.0,
    ap: false,
    shell: null,
    flashColor: '#cbd5e1',
    re4HandKind: 'knife',
    info: {
      tag: 'RE4R KNIFE',
      paradigm: '近身挥砍 + 格挡弹反 + 跪倒处决',
      ballistics: '2.8m 内挥砍省弹，按空格格挡/黄区完美弹反，F 处决跪倒敌人',
      alt: '空格键防御敌方近战与飞斧',
      feel: '冷银弧光、弹反清脆顿帧与白蓝反光',
    },
  },
  flare: {
    id: 'flare',
    tab: 1,
    name: '闪光弹',
    short: '闪光弹',
    badge: '抛物线致盲 AOE',
    paradigm: 'projectile',
    optic: 'flashbang',
    resType: 'consumable',
    magSize: 1,
    reloadTime: 0.4,
    rpm: 50,
    auto: false,
    damage: 12,
    pellets: 1,
    range: 16,
    hipSpread: 4,
    adsSpread: 1,
    focusDuration: 0.1,
    bloomPerShot: 0,
    maxBloom: 0,
    adsZoom: 1.12,
    adsSpeed: 7.5,
    recoilPitch: 12,
    recoilYaw: 2,
    shake: 9,
    kickBack: 14,
    swayAmp: 1.5,
    ap: true,
    shell: null,
    flashColor: '#f8fafc',
    re4HandKind: null,
    aoeRadius: 210,
    info: {
      tag: 'FLASHBANG',
      paradigm: '重力抛物线投掷 + 全场致盲',
      ballistics: '落地闪爆打断蓄力并致盲全场敌人 3.5 秒',
      alt: '右键预览抛物线轨迹与爆炸覆盖范围',
      feel: '白炽闪爆冲击波、制造处决与换弹窗口',
    },
  },
  vector_smg: {
    id: 'vector_smg',
    tab: 0,
    name: 'Vector .45 冲锋枪',
    short: 'Vector 冲锋',
    badge: 'RE4R 进阶全自动',
    paradigm: 'hitscan',
    optic: 'holo',
    resType: 'ammo',
    magSize: 33,
    reloadTime: 1.45,
    rpm: 920,
    auto: true,
    damage: 16,
    pellets: 1,
    range: 12,
    hipSpread: 32,
    adsSpread: 8,
    focusDuration: 0.25,
    bloomPerShot: 4.5,
    maxBloom: 44,
    adsZoom: 1.32,
    adsSpeed: 8.8,
    recoilPitch: 7.5,
    recoilYaw: 6.2,
    shake: 4.8,
    kickBack: 16,
    swayAmp: 2.5,
    ap: false,
    shell: 'brass',
    flashColor: '#fde047',
    re4HandKind: 'shot',
    ammoPool: 'smg',
    recoilRecoveryMult: 1,
    info: {
      tag: 'RE4R SMG',
      paradigm: '高射速压制冲锋枪',
      ballistics: '连射快速累积散布，适合近中距扫腿制造跪倒',
      alt: '右键全息红点稳控压枪',
      feel: '高频枪口闪与黄铜弹壳雨',
    },
  },
  m24_sniper: {
    id: 'm24_sniper',
    tab: 0,
    name: 'M24 栓动狙击枪',
    short: 'M24 狙击',
    badge: '2.35x 穿甲贯穿',
    paradigm: 'hitscan',
    optic: 'scope',
    resType: 'ammo',
    magSize: 5,
    reloadTime: 2.0,
    rpm: 52,
    auto: false,
    damage: 128,
    pellets: 1,
    range: 24,
    hipSpread: 64,
    adsSpread: 0.6,
    focusDuration: 0.25,
    bloomPerShot: 12,
    maxBloom: 36,
    adsZoom: 2.35,
    adsSpeed: 5.8,
    recoilPitch: 40,
    recoilYaw: 6,
    shake: 16,
    kickBack: 46,
    swayAmp: 10.5,
    ap: true,
    pierce: true,
    shell: '338',
    flashColor: '#fef08a',
    re4HandKind: 'spread',
    ammoPool: 'rifle',
    recoilRecoveryMult: 1,
    info: {
      tag: 'RE4R RIFLE',
      paradigm: '高倍光学镜 + 穿甲贯穿',
      ballistics: '击穿重甲并贯穿同一直线上前后排敌人',
      alt: '右键开镜，按住 Shift 屏息稳枪',
      feel: '暗角呼吸脉动 + 强顿帧重型后坐',
    },
  },
  m79_launcher: {
    id: 'm79_launcher',
    tab: 1,
    name: 'M79 榴弹发射器',
    short: 'M79 榴弹',
    badge: '抛物线高爆 AOE',
    paradigm: 'projectile',
    optic: 'ladder',
    resType: 'ammo',
    magSize: 1,
    reloadTime: 1.25,
    rpm: 56,
    auto: false,
    damage: 118,
    pellets: 1,
    range: 18,
    hipSpread: 8,
    adsSpread: 2,
    focusDuration: 0.18,
    bloomPerShot: 0,
    maxBloom: 0,
    adsZoom: 1.2,
    adsSpeed: 6.8,
    recoilPitch: 28,
    recoilYaw: 4,
    shake: 15,
    kickBack: 40,
    swayAmp: 2.0,
    ap: true,
    shell: null,
    flashColor: '#fbbf24',
    re4HandKind: 'spread',
    ammoPool: 'grenade',
    aoeRadius: 175,
    info: {
      tag: 'RE4R LAUNCHER',
      paradigm: '重力抛射高爆榴弹',
      ballistics: '无视装甲范围杀伤并击退爆炸圈内全部敌人',
      alt: '右键立起梯形表尺预览落点弧线',
      feel: '强烈镜头震动与范围冲击波环',
    },
  },
};

export interface Re4ModSummary {
  spreadMult: number;
  focusTimeMult: number;
  reloadTimeMult: number;
  magBonus: number;
  dmgMult: number;
  hasLaser: boolean;
  recoilRecoveryMult: number;
  activeLabels: string[];
}

export interface SpectrumModSummary extends Re4ModSummary {
  hasSuperconductor: boolean;
  hasStaggerMuzzle: boolean;
  hasInterceptCore: boolean;
  hasPrecisionCore: boolean;
  hasDurableGrip: boolean;
  hasOneShotShield: boolean;
  hasSpeedLoader: boolean;
  hasShotgunChoke: boolean;
  hasFrostMag: boolean;
  hasFluxConduit: boolean;
  hasCryoLens: boolean;
  hasChainCapacitor: boolean;
  hasVoidLens: boolean;
  hasBloodPactGrip: boolean;
  hasThermalVent: boolean;
}

export function resolveRe4ModSummary(mod?: Partial<ResolvedWeaponMod> | null): Re4ModSummary {
  const labels = mod?.activeLabels ? [...mod.activeLabels] : [];
  const hasLaser = labels.some((l) => /激光|laser/i.test(l)) || (mod?.focusTimeMult ?? 1) < 1;
  const reloadMult = mod?.reloadTimeMult ?? 1;
  return {
    spreadMult: mod?.spreadMult ?? 1,
    focusTimeMult: mod?.focusTimeMult ?? 1,
    reloadTimeMult: reloadMult,
    magBonus: mod?.magBonus ?? 0,
    dmgMult: mod?.dmgMult ?? 1,
    hasLaser,
    recoilRecoveryMult: reloadMult < 1 ? 1.25 : 1,
    activeLabels: labels,
  };
}

export function resolveSpectrumModSummary(
  mod?: Partial<ResolvedWeaponMod> | null,
  sourceIds: readonly string[] = [],
): SpectrumModSummary {
  const base = resolveRe4ModSummary(mod);
  const srcSet = new Set(sourceIds);
  const has = (id: string, re: RegExp) =>
    srcSet.has(id) || base.activeLabels.some((l) => re.test(l));
  return {
    ...base,
    hasLaser: base.hasLaser || has('laser_sight', /激光|laser/i),
    hasSuperconductor: has('superconductor_coil', /超导|superconduct/i),
    hasStaggerMuzzle: has('stagger_muzzle', /破势枪口|stagger/i),
    hasInterceptCore: has('disrupt_core', /截击|disrupt|intercept/i),
    hasPrecisionCore: has('precision_core', /精准|precision/i),
    hasDurableGrip: has('durable_grip', /耐用刀柄|durable/i),
    hasOneShotShield: has('one_shot_shield', /一次性护盾|shield/i),
    hasSpeedLoader: has('speed_loader', /快速装弹|loader/i),
    hasShotgunChoke: has('shotgun_choke', /收束|choke/i),
    hasFrostMag: has('frost_mag', /寒霜弹匣|frost_mag/i),
    hasFluxConduit: has('flux_conduit', /聚能转接|flux_conduit/i),
    hasCryoLens: has('cryo_lens', /寒冰棱镜|cryo_lens/i),
    hasChainCapacitor: has('chain_capacitor', /连锁电容|chain_capacitor/i),
    hasVoidLens: has('void_lens', /裂隙透镜|void_lens/i),
    hasBloodPactGrip: has('blood_pact_grip', /血契握把|blood_pact_grip/i),
    hasThermalVent: has('thermal_vent', /散热阀门|thermal_vent/i),
  };
}

/**
 * Resolves a project RE4R weapon spec with live attache-case adjacency mods applied.
 */
export function resolveRe4WeaponSpec(
  weaponId: string,
  mod?: Partial<ResolvedWeaponMod> | null,
): FpsWeaponSpec {
  const base = RE4_BASE_WEAPONS[weaponId] ?? RE4_BASE_WEAPONS.sls_pistol;
  const summary = resolveRe4ModSummary(mod);

  const hipSpread = Math.max(0.5, base.hipSpread * summary.spreadMult);
  const adsSpread = Math.max(0.4, base.adsSpread * summary.spreadMult);
  const focusDuration = summary.hasLaser
    ? Math.max(0.08, base.focusDuration * 0.25)
    : Math.max(0.1, base.focusDuration * summary.focusTimeMult);
  const adsSpeed = base.adsSpeed / Math.max(0.55, summary.focusTimeMult);
  const magSize = Math.max(1, base.magSize + summary.magBonus);
  const reloadTime = Math.max(0.45, base.reloadTime * summary.reloadTimeMult);
  const damage = Math.max(1, Math.round(base.damage * summary.dmgMult));

  return {
    ...base,
    magSize,
    reloadTime,
    damage,
    hipSpread,
    adsSpread,
    focusDuration,
    adsSpeed,
    hasLaser: summary.hasLaser || base.hasLaser,
    recoilRecoveryMult: summary.recoilRecoveryMult,
  };
}

const v2ById = Object.fromEntries(V2_SPECTRUM_WEAPONS.map((w) => [w.id, w])) as Record<
  string,
  FpsWeaponSpec
>;

/**
 * Unified 10-weapon corridor-tuned catalog for the Spectrum Tactical 2D FPS Roguelite Run.
 * Combines Modern Firearms (ammo grid), Heavy Sci-Fi (charge/heat), and Elemental Magic (mana).
 */
export const SPECTRUM_RUN_WEAPONS: Record<string, FpsWeaponSpec> = {
  sls_pistol: {
    ...RE4_BASE_WEAPONS.sls_pistol,
    rpm: 195,
    reloadTime: 1.55,
    hipSpread: 44,
    adsSpread: 2.5,
    focusDuration: 0.65,
    bloomPerShot: 18,
    maxBloom: 52,
    element: 'physical',
    caseItemId: 'sls_pistol',
    caseAmmoId: 'pistol_round',
  },
  m870_shotgun: {
    ...RE4_BASE_WEAPONS.m870_shotgun,
    element: 'physical',
    caseItemId: 'm870_shotgun',
    caseAmmoId: 'shell_round',
  },
  combat_knife: {
    ...RE4_BASE_WEAPONS.combat_knife,
    element: 'physical',
    caseItemId: 'combat_knife', melee: KNIFE,
  },
  simple_knife: {
    ...RE4_BASE_WEAPONS.combat_knife,
    id: 'simple_knife',
    caseItemId: 'simple_knife',
    name: '简易小刀',
    short: '简易小刀',
    badge: '自制近战 / 精防',
    melee: KNIFE,
    element: 'physical',
    info: {
      tag: 'SHIV',
      paradigm: '自制近战 + 格挡弹反',
      ballistics: '轻重击与格挡消耗实例耐久（铁片可修），精防接踢击省弹核心',
      alt: '空格格挡 / 精防，F 踢击或处决',
      feel: '短促轻快，耐久有限需精打细算',
    },
  },
  bow: {
    ...RE4_BASE_WEAPONS.sls_pistol,
    id: 'bow',
    caseItemId: 'bow',
    name: '简易木弓',
    short: '简易木弓',
    badge: '蓄力木箭 / 延后起手',
    optic: 'iron',
    resType: 'ammo',
    caseAmmoId: 'arrow',
    magSize: 1,
    reloadTime: 0.45,
    rpm: 132,
    auto: false,
    damage: 46,
    pellets: 1,
    range: 18,
    hipSpread: 26,
    adsSpread: 1.4,
    focusDuration: 0.42,
    drawSeconds: 0.8,
    bloomPerShot: 4,
    maxBloom: 18,
    adsZoom: 1.24,
    adsSpeed: 7.8,
    recoilPitch: 3,
    recoilYaw: 1,
    shake: 1.8,
    kickBack: 10,
    swayAmp: 2.2,
    ap: false,
    shell: null,
    element: 'physical',
    info: {
      tag: 'WOOD BOW',
      paradigm: '拉弓蓄力松开放箭',
      ballistics: '按住右键举弓后按住左键蓄力，松开发射；满蓄打腿延后敌人本次出招',
      alt: '未松手前松开右键取消拉弓零消耗',
      feel: '安静稳重、考验拉满时机与拉距节奏',
    },
  },
  crossbow: {
    ...RE4_BASE_WEAPONS.sls_pistol,
    id: 'crossbow',
    caseItemId: 'crossbow',
    name: '简易弩',
    short: '简易弩',
    badge: '手摇上弦 / 断远程',
    optic: 'iron',
    resType: 'ammo',
    caseAmmoId: 'bolt',
    magSize: 1,
    reloadTime: 1.8,
    rpm: 100,
    auto: false,
    damage: 56,
    pellets: 1,
    range: 20,
    hipSpread: 20,
    adsSpread: 1.2,
    focusDuration: 0.26,
    bloomPerShot: 4,
    maxBloom: 16,
    adsZoom: 1.32,
    adsSpeed: 7.6,
    recoilPitch: 7,
    recoilYaw: 1.5,
    shake: 3.5,
    kickBack: 14,
    swayAmp: 1.8,
    ap: false,
    shell: null,
    element: 'physical',
    info: {
      tag: 'CROSSBOW',
      paradigm: '单发强破势 + 手动 R 上弦',
      ballistics: '命中远程敌人必定打断蓄力；携破甲弩矢时优先装填穿甲破盾',
      alt: '发射后按 R 手摇上弦或切刀近战周旋',
      feel: '沉稳狙断，单发高收益与上弦空档并存',
    },
  },
  hand_axe: {
    ...RE4_BASE_WEAPONS.combat_knife,
    id: 'hand_axe', caseItemId:'hand_axe', name:'短斧', short:'短斧', melee:AXE,
    damage:AXE.light.damage, range:AXE.light.reach, badge:'近战 / 重劈',
    info:{tag:'HATCHET', paradigm:'斜劈与重劈', ballistics:'重劈可打断精英蓄力',alt:'空格架斧',feel:'伤害高，收招慢'},
  },
  steel_pipe: {
    ...RE4_BASE_WEAPONS.combat_knife,
    id:'steel_pipe', caseItemId:'steel_pipe', name:'钢管', short:'钢管', melee:PIPE,
    damage:PIPE.light.damage, range:PIPE.light.reach, badge:'近战 / 压制',
    info:{tag:'PIPE',paradigm:'横扫与重砸',ballistics:'横扫最多两人，重砸削势',alt:'空格招架',feel:'打出空间，接踢击'},
  },
  flare: {
    ...RE4_BASE_WEAPONS.flare,
    element: 'physical',
    caseItemId: 'flare',
  },
  vector_smg: {
    ...RE4_BASE_WEAPONS.vector_smg,
    element: 'physical',
    caseItemId: 'vector_smg',
    caseAmmoId: 'pistol_round',
  },
  m24_sniper: {
    ...RE4_BASE_WEAPONS.m24_sniper,
    element: 'physical',
    caseItemId: 'm24_sniper',
    caseAmmoId: 'heavy_round',
  },
  m79_launcher: {
    ...RE4_BASE_WEAPONS.m79_launcher,
    element: 'fire',
    caseItemId: 'm79_launcher',
    caseAmmoId: 'heavy_round',
  },
  x09_railgun: {
    ...v2ById.x09,
    id: 'x09_railgun',
    name: 'X-09 电磁轨炮',
    short: 'X-09 轨炮',
    resType: 'heat',
    magSize: 100,
    heatPerShot: 64,
    range: 24,
    damage: 145,
    adsZoom: 1.4,
    ap: true,
    pierce: true,
    element: 'plasma',
    caseItemId: 'x09_railgun',
    ammoPool: undefined,
  },
  helios_laser: {
    ...v2ById.helios,
    id: 'helios_laser',
    name: 'Helios 热能激光',
    short: 'Helios 激光',
    range: 22,
    damage: 11,
    element: 'fire',
    caseItemId: 'helios_laser',
    heatPerShot: 34,
  },
  fire_tome: {
    ...v2ById.fire_tome,
    id: 'fire_tome',
    range: 20,
    damage: 56,
    element: 'fire',
    caseItemId: 'fire_tome',
    manaCost: 20,
  },
  frost_prism: {
    ...v2ById.frost_prism,
    id: 'frost_prism',
    range: 20,
    damage: 10,
    element: 'frost',
    caseItemId: 'frost_prism',
    manaCost: 16,
  },
  storm_staff: {
    ...v2ById.storm_staff,
    id: 'storm_staff',
    range: 22,
    damage: 46,
    element: 'shock',
    caseItemId: 'storm_staff',
    manaCost: 22,
  },
  astral_wand: {
    ...v2ById.astral_wand,
    id: 'astral_wand',
    range: 22,
    damage: 42,
    element: 'shock',
    caseItemId: 'astral_wand',
    manaCost: 14,
  },
  m14_dmr: {
    ...RE4_BASE_WEAPONS.m24_sniper,
    id: 'm14_dmr',
    name: 'M14 精确射手步枪',
    short: 'M14 步枪',
    badge: '半自动 / 精确',
    optic: 'iron',
    rpm: 260,
    magSize: 12,
    reloadTime: 1.85,
    damage: 62,
    pellets: 1,
    range: 20,
    hipSpread: 46,
    adsSpread: 2.4,
    focusDuration: 0.32,
    adsZoom: 1.75,
    recoilPitch: 22,
    ap: false,
    pierce: false,
    element: 'physical',
    caseItemId: 'm14_dmr',
    caseAmmoId: 'heavy_round',
    info: {
      tag: 'M14 DMR',
      paradigm: '中距半自动精确点射',
      ballistics: '消耗重弹，高爆头与破势效率',
      alt: '右键精确瞄准',
      feel: '连射节奏稳定，适合中距拆解弱点',
    },
  },
  tesla_projector: {
    ...v2ById.x09,
    id: 'tesla_projector',
    name: '弧光投射器',
    short: '弧光投射',
    badge: '重火 / 过载',
    resType: 'heat',
    magSize: 100,
    heatPerShot: 34,
    reloadTime: 1.4,
    rpm: 180,
    damage: 48,
    range: 16,
    adsZoom: 1.3,
    adsSpread: 2.0,
    hipSpread: 8,
    focusDuration: 0.12,
    recoilPitch: 10,
    ap: false,
    pierce: false,
    element: 'plasma',
    caseItemId: 'tesla_projector',
    ammoPool: undefined,
    info: {
      tag: 'TESLA',
      paradigm: '中近距高频等离子弧光',
      ballistics: '命中燃烧目标立即引爆全场过载',
      alt: 'R 键主动排热',
      feel: '连发两枪即逼近过热，讲究穿插爆发',
    },
  },
  void_lance: {
    ...v2ById.storm_staff,
    id: 'void_lance',
    name: '虚空长矛',
    short: '虚空长矛',
    badge: '奥术 / 穿甲',
    resType: 'mana',
    magSize: 100,
    manaCost: 30,
    reloadTime: 1.0,
    rpm: 75,
    damage: 88,
    range: 22,
    adsZoom: 1.4,
    adsSpread: 1.0,
    hipSpread: 6,
    focusDuration: 0.2,
    recoilPitch: 18,
    ap: true,
    pierce: true,
    element: 'shock',
    caseItemId: 'void_lance',
    info: {
      tag: 'VOID LANCE',
      paradigm: '高单发穿甲雷击长矛',
      ballistics: '自带 AP 与直线贯穿，直击精英弱点与护盾',
      alt: '自然回魔供能',
      feel: '不吃占格弹药的重型破甲法器',
    },
  },
};

/** Resolve both rounding steps separately. The contact may still modify damage between them. */
export function piercerDamage(crossbowDamage: number): number {
  return Math.round(crossbowDamage * 1.22);
}

export function directShieldDamage(damage: number, amplified: boolean): number {
  return amplified ? Math.round(damage * 2.5) : Math.max(1, Math.round(damage * 0.3));
}

/**
 * Resolves any weapon across Modern / Sci-Fi / Magic spectrum with live grid-case mods.
 */
export function resolveSpectrumWeaponSpec(
  weaponId: string,
  mod?: Partial<SpectrumModSummary> | null,
  configured?: FpsWeaponSpec,
): FpsWeaponSpec {
  const base = configured ??
    SPECTRUM_RUN_WEAPONS[weaponId] ?? RE4_BASE_WEAPONS[weaponId] ?? v2ById[weaponId] ?? SPECTRUM_RUN_WEAPONS.sls_pistol;
  if (!mod) return { ...base };

  const spreadMult = mod.spreadMult ?? 1;
  const focusTimeMult = mod.focusTimeMult ?? 1;
  const reloadTimeMult = mod.reloadTimeMult ?? 1;
  const dmgMult = mod.dmgMult ?? 1;
  const magBonus = mod.magBonus ?? 0;
  const hasLaser = Boolean(mod.hasLaser);
  const hasSuper = Boolean(mod.hasSuperconductor);
  const hasThermalVent = Boolean(mod.hasThermalVent);
  const hasBloodPact = Boolean(mod.hasBloodPactGrip);

  const isTechOrMagic = base.resType === 'heat' || base.resType === 'mana';
  const isMelee = base.paradigm === 'melee';
  const hipSpread = Math.max(0.5, base.hipSpread * spreadMult);
  const adsSpread = Math.max(0.4, base.adsSpread * spreadMult);
  const focusDuration = hasLaser
    ? Math.max(0.08, base.focusDuration * 0.25)
    : Math.max(0.1, base.focusDuration * focusTimeMult * (hasSuper && isTechOrMagic ? 0.72 : 1));
  const adsSpeed = base.adsSpeed / Math.max(0.55, focusTimeMult);
  const magSize = base.resType === 'ammo' ? Math.max(1, base.magSize + magBonus) : base.magSize;
  const reloadTime = Math.max(0.45, base.reloadTime * reloadTimeMult);
  const damage = Math.max(
    1,
    Math.round(base.damage * dmgMult * (hasBloodPact && isMelee ? 1.25 : 1)),
  );
  const ventMult = hasThermalVent && isTechOrMagic ? 0.78 : 1;
  const heatPerShot =
    base.heatPerShot !== undefined
      ? Math.max(8, Math.round(base.heatPerShot * (hasSuper ? 0.72 : 1) * ventMult))
      : undefined;
  const manaCost =
    base.manaCost !== undefined
      ? Math.max(4, Math.round(base.manaCost * (hasSuper ? 0.78 : 1) * ventMult))
      : undefined;

  return {
    ...base,
    magSize,
    reloadTime,
    damage,
    hipSpread,
    adsSpread,
    focusDuration,
    adsSpeed,
    heatPerShot,
    manaCost,
    hasLaser: hasLaser || base.hasLaser,
    recoilRecoveryMult: hasLaser ? 1.3 : reloadTimeMult < 1 ? 1.25 : 1,
  };
}

// Only the opt-in field loadout resolves these profiles. They share projection,
// recoil, line of sight, part hits and resource consumption with single shots.
export function fieldWeapon(item:import('../../../shared/case/engine/case-board.ts').CaseInstance,linkedPart?:string):FpsWeaponSpec{
 const bow=item.id==='bow',cross=item.id==='crossbow';
 const base=SPECTRUM_RUN_WEAPONS[item.id]??SPECTRUM_RUN_WEAPONS.sls_pistol;
 const w={...base,instanceUid:item.uid,linkedPart};
 if(bow||cross){
   const ap=cross&&item.chamber==='piercer';
   return {...w,id:item.id,caseItemId:item.id,name:bow?'简易弓':'简易弩',short:bow?'简易弓':'简易弩',
    caseAmmoId:bow?'arrow':ap?'piercer':'bolt',magSize:1,ap,
    damage:bow?44:ap?68:55,rpm:bow?(linkedPart==='rest'?200:128):100,
    drawSeconds:bow?(item.upgrade==='draw'?.6:.8):undefined,
    stanceMultiplier:item.upgrade==='heavy'?1.4:1,
    reloadTime:cross&&item.upgrade==='crank'?1.35:1.8,
    focusDuration:bow?.42:.26,adsSpread:1.2,recoilPitch:bow?2:7,recoilYaw:1,shake:1,
   };
 }
 if(item.upgrade==='stable')w.rpm*=1.35;
 if(item.upgrade==='quick')w.adsSpeed*=1.45;
 if(linkedPart==='laser')w.focusDuration*=.6;
 if(linkedPart==='clip')w.reloadTime*=.7;
 return w;
}
