import { GridCaseCatalogSchema, type GridCaseCatalog } from '../../../schema/grid-case.ts';
import type { AttacheCaseBoard, CaseInstance } from '../../../shared/case/engine/case-board.ts';
import { shapeGeometry } from '../../../shared/case/engine/shape.ts';

export type FpsRunPresetId = 'precision_exec' | 'scifi_breaker' | 'elemental_combo' | 'melee';

export interface FpsRunPresetDef {
  id: FpsRunPresetId;
  name: string;
  tag: string;
  desc: string;
  placed: Array<{ id: string; x: number; y: number; rotation?: number }>;
  tray: string[];
}

export const FPS_RUN_PRESETS: readonly FpsRunPresetDef[] = [
  {
    id: 'precision_exec',
    name: '精准枪械处决流',
    tag: '现代枪械',
    desc: '激光瞄具 + 破势枪口 + 截击机芯：控腿原地跪倒、凌空断斧返弹、红点稳锁爆头。',
    placed: [
      { id: 'sls_pistol', x: 0, y: 0, rotation: 0 },
      { id: 'laser_sight', x: 2, y: 0, rotation: 2 }, // ★ left -> sls_pistol
      { id: 'm870_shotgun', x: 0, y: 2, rotation: 0 },
      { id: 'stagger_muzzle', x: 3, y: 2, rotation: 2 }, // ★ left -> m870_shotgun
      { id: 'disrupt_core', x: 2, y: 1, rotation: 2 }, // ★ left -> sls_pistol
      { id: 'combat_knife', x: 6, y: 0, rotation: 0 },
      { id: 'pistol_round', x: 4, y: 0, rotation: 0 },
      { id: 'pistol_round', x: 4, y: 1, rotation: 0 },
      { id: 'shell_round', x: 5, y: 0, rotation: 0 },
      { id: 'shell_round', x: 5, y: 1, rotation: 0 },
      { id: 'green_herb', x: 6, y: 2, rotation: 0 },
      { id: 'flare', x: 5, y: 2, rotation: 0 },
    ],
    tray: ['flux_core', 'precision_parts', 'red_herb'],
  },
  {
    id: 'scifi_breaker',
    name: '科幻重火破甲流',
    tag: '科幻重火',
    desc: 'X-09 电磁轨炮 + Helios 热能激光 + 超导线圈：无视重甲贯穿清线，一次性护盾护航满蓄力。',
    placed: [
      { id: 'x09_railgun', x: 0, y: 0, rotation: 0 },
      { id: 'superconductor_coil', x: 3, y: 0, rotation: 2 }, // ★ left -> x09_railgun
      { id: 'helios_laser', x: 0, y: 2, rotation: 0 },
      { id: 'one_shot_shield', x: 5, y: 0, rotation: 0 },
      { id: 'combat_knife', x: 6, y: 0, rotation: 0 },
      { id: 'flare', x: 4, y: 2, rotation: 0 },
      { id: 'green_herb', x: 5, y: 2, rotation: 0 },
    ],
    tray: ['flux_core', 'arc_relay', 'red_herb', 'encrypted_drive'],
  },
  {
    id: 'elemental_combo',
    name: '冰火元素控场流',
    tag: '元素魔法',
    desc: '凛冬冰霜 + 炽炎法典 + 连锁闪电：冰冻碎冰暴击、挂火闪电过载爆破，绕过高速移动与重甲。',
    placed: [
      { id: 'frost_prism', x: 0, y: 0, rotation: 0 },
      { id: 'superconductor_coil', x: 2, y: 0, rotation: 2 }, // ★ left -> frost_prism
      { id: 'fire_tome', x: 0, y: 2, rotation: 0 },
      { id: 'storm_staff', x: 4, y: 0, rotation: 0 },
      { id: 'combat_knife', x: 6, y: 0, rotation: 0 },
      { id: 'flare', x: 5, y: 0, rotation: 0 },
      { id: 'green_herb', x: 5, y: 1, rotation: 0 },
      { id: 'red_herb', x: 5, y: 2, rotation: 0 },
    ],
    tray: ['cryo_catalyst', 'arc_relay', 'encrypted_drive'],
  },
  {
    id:'melee', name:'近战突围', tag:'冷兵器',
    desc:'短斧重劈，钢管横扫，小刀反击。左键或 V 轻击，右键蓄力松开重击，空格格挡。',
    placed:[
      {id:'hand_axe',x:0,y:0}, {id:'steel_pipe',x:2,y:1},
      {id:'combat_knife',x:5,y:0}, {id:'durable_grip',x:4,y:0},
      {id:'green_herb',x:0,y:2}, {id:'green_herb',x:1,y:2},
    ],
    tray:['precision_parts','red_herb','encrypted_drive'],
  },
];

// Double check: ensure scifi_breaker has exact non-overlapping coordinates and a superconductor coil!
// Fixed above: x09(0,0 3x2), super(3,0 2x1 -> cells (3,0),(4,0)? Wait: shapePattern '▣☆' rotated 2 has buff at left (2,0) if placed at (3,0)!).
// Wait: let's make sure the star points cleanly into the target weapon's occupied cell!
// In shape.ts:
//   '▣☆' rot 0: body (0,0), star (1,0) -> points RIGHT
//   '▣☆' rot 1: body (0,0), star (0,1) -> points DOWN
//   '▣☆' rot 2: body (0,0), star (-1,0) normalized -> star (0,0), body (1,0) -> points LEFT!
//   So placing rot 2 at x=2 puts star at (2,0) and body at (3,0)! That means star overlaps (2,0)!
//   Let's verify shapeGeometry in grid-case tests: buffPoints are checked for adjacency against weapon cells,
//   so putting a star *overlapping* a weapon is rejected! The star must be OUTSIDE the attachment and ON an adjacent weapon cell.

const ITEM_VALUES: Record<string, number> = {
  sls_pistol: 52,
  m870_shotgun: 68,
  vector_smg: 62,
  m24_sniper: 82,
  m79_launcher: 84,
  m14_dmr: 78,
  combat_knife: 34,
  simple_knife: 18,
  bow: 26,
  crossbow: 40,
  hand_axe: 46,
  steel_pipe: 40,
  x09_railgun: 88,
  helios_laser: 80,
  tesla_projector: 82,
  fire_tome: 72,
  frost_prism: 70,
  storm_staff: 68,
  astral_wand: 76,
  void_lance: 80,
  pistol_round: 12,
  shell_round: 14,
  heavy_round: 18,
  arrow: 8,
  bolt: 10,
  piercer: 18,
  scrap: 10,
  cloth: 8,
  plank: 10,
  string: 10,
  sticks: 8,
  trigger: 22,
  ammo_parts: 16,
  laser_sight: 36,
  stagger_muzzle: 38,
  disrupt_core: 42,
  superconductor_coil: 48,
  durable_grip: 34,
  one_shot_shield: 44,
  speed_loader: 38,
  shotgun_choke: 36,
  precision_core: 42,
  frost_mag: 56,
  flux_conduit: 64,
  cryo_lens: 62,
  chain_capacitor: 62,
  void_lens: 68,
  blood_pact_grip: 65,
  thermal_vent: 60,
  flare: 18,
  green_herb: 12,
  red_herb: 12,
  mixed_herb: 28,
  spray: 26,
  flux_core: 36,
  precision_parts: 34,
  cryo_catalyst: 36,
  arc_relay: 36,
  gunsmith_kit: 34,
  sealed_isotope: 96,
  blackbox_recorder: 74,
  crystalline_sample: 68,
  encrypted_drive: 48,
};

export const SURVIVAL_REPAIR_SPEC: Record<
  string,
  { max: number; mat: 'scrap' | 'string'; gain: number; matName: string }
> = {
  simple_knife: { max: 36, mat: 'scrap', gain: 18, matName: '铁片' },
  bow: { max: 8, mat: 'string', gain: 4, matName: '绳子' },
  crossbow: { max: 8, mat: 'scrap', gain: 4, matName: '铁片' },
  hand_axe: { max: 60, mat: 'scrap', gain: 20, matName: '铁片' },
  steel_pipe: { max: 60, mat: 'scrap', gain: 20, matName: '铁片' },
};

export const SURVIVAL_CRAFT_OUTPUTS: Record<string, { count: number; durability?: number }> = {
  craft_simple_knife: { count: 1, durability: 36 },
  craft_bow: { count: 1, durability: 8 },
  craft_arrow: { count: 4 },
  craft_crossbow: { count: 1, durability: 8 },
  craft_bolt: { count: 3 },
  craft_piercer: { count: 2 },
  craft_pistol_ammo: { count: 3 },
};

export function estimateCaseInstanceValue(board: AttacheCaseBoard, inst: CaseInstance): number {
  const def = board.getDef(inst);
  const base = def?.value ?? ITEM_VALUES[inst.id] ?? 20;
  const stackLimit = def?.stackLimit ?? 1;
  if (stackLimit > 1) {
    return Math.max(4, Math.round((base * (inst.count ?? 1)) / stackLimit));
  }
  const rep = SURVIVAL_REPAIR_SPEC[inst.id];
  if (rep) {
    return Math.max(6, Math.round((base * (inst.durability ?? rep.max)) / rep.max));
  }
  return base;
}

export function createFpsRunCatalog(options?: { baselineOnly?: boolean }): GridCaseCatalog {
  const baselineOnly = Boolean(options?.baselineOnly);
  const baseItems: Record<string, Record<string, unknown>> = {
      // ===== Modern Firearms & Melee =====
      sls_pistol: {
        id: 'sls_pistol',
        name: '银鹰手枪',
        type: 'weapon',
        weaponId: 'pistol',
        description: '占格弹药 · 动态收束精准点射，打腿减速/断斧/近距爆头。',
        shapePattern: '▣▣\n▣▣',
        glyph: '手枪',
        color: '#60a5fa',
      },
      m870_shotgun: {
        id: 'm870_shotgun',
        name: 'M870 霰弹枪',
        type: 'weapon',
        weaponId: 'shotgun',
        description: '占格弹药 · 8 弹丸轰飞，贴脸可破势或触发碎冰暴击。',
        shapePattern: '▣▣▣\n▣▣▣',
        glyph: '霰弹',
        color: '#fb923c',
      },
      vector_smg: {
        id: 'vector_smg',
        name: 'Vector 冲锋枪',
        type: 'weapon',
        weaponId: 'pistol',
        description: '占格弹药 · 全自动高射速泼水，扫腿破势压制幼体集群。',
        shapePattern: '▣▣\n▣▣',
        glyph: '冲锋',
        color: '#93c5fd',
      },
      m24_sniper: {
        id: 'm24_sniper',
        name: 'M24 穿甲狙击',
        type: 'weapon',
        weaponId: 'shotgun',
        description: '占格弹药 · 高倍光学穿甲贯穿，一击击穿重甲精英。',
        shapePattern: '▣▣▣\n▣▣▣',
        glyph: '狙击',
        color: '#fde047',
      },
      m79_launcher: {
        id: 'm79_launcher',
        name: 'M79 榴弹发射器',
        type: 'weapon',
        weaponId: 'shotgun',
        description: '占格重弹 · 重力抛射高爆榴弹，范围破势破盾清线。',
        shapePattern: '▣▣▣\n▣▣▣',
        glyph: '榴弹',
        color: '#f59e0b',
      },
      combat_knife: {
        id: 'combat_knife',
        name: '制式战术小刀',
        type: 'key',
        description: '近战挥砍、空格弹反与 [F] 体术处决共享耐久。',
        shapePattern: '▣\n▣',
        glyph: '短刀',
        color: '#cbd5e1',
      },

      hand_axe: {
        id:'hand_axe',name:'短斧',type:'weapon',shapePattern:'▣▣\n▣▣',
        description:'斜劈与重劈。重击能打断精英蓄力，收招较慢。',glyph:'短斧',color:'#ef9866',
      },
      steel_pipe: {
        id:'steel_pipe',name:'钢管',type:'weapon',shapePattern:'▣▣▣',
        description:'横扫最多命中两人。重砸削势后按 F 踢开。',glyph:'钢管',color:'#84cbd5',
      },
      // ===== Heavy Sci-Fi (Heat / Charge) =====
      x09_railgun: {
        id: 'x09_railgun',
        name: 'X-09 电磁轨炮',
        type: 'weapon',
        description: '蓄力过热 · 无视重甲直线全穿透，引爆燃烧目标触发过载。',
        shapePattern: '▣▣▣\n▣▣▣',
        glyph: '轨炮',
        color: '#22d3ee',
      },
      helios_laser: {
        id: 'helios_laser',
        name: 'Helios 热能激光',
        type: 'weapon',
        description: '过热光束 · 持续灼烧焦痕，举起后 Shift + 左键强化穿甲。',
        shapePattern: '▣▣▣\n▣▣▣',
        glyph: '激光',
        color: '#f97316',
      },

      // ===== Elemental & Arcane Magic (Mana) =====
      fire_tome: {
        id: 'fire_tome',
        name: '炽炎法典',
        type: 'weapon',
        description: '魔力 · 抛射火球附加燃烧，举起后按住 Shift + 左键蓄力，松开左键释放陨石。',
        shapePattern: '▣▣\n▣▣',
        glyph: '炎',
        color: '#fb923c',
      },
      frost_prism: {
        id: 'frost_prism',
        name: '凛冬冰霜',
        type: 'weapon',
        description: '魔力 · 持续减速冻结重甲与快敌，举起后 Shift + 左键发射破冰矛。',
        shapePattern: '▣▣\n▣▣',
        glyph: '冰',
        color: '#38bdf8',
      },
      storm_staff: {
        id: 'storm_staff',
        name: '风暴法杖',
        type: 'weapon',
        description: '魔力 · 连锁电弧弹射集群，命中燃烧目标引爆过载震荡。',
        shapePattern: '▣\n▣\n▣',
        glyph: '电',
        color: '#a78bfa',
      },
      astral_wand: {
        id: 'astral_wand',
        name: '星界魔杖',
        type: 'weapon',
        description: '魔力 · 按住右键扫过目标，左键齐射最多 6 枚飞弹。',
        shapePattern: '▣▣\n▣▣',
        glyph: '星',
        color: '#c084fc',
      },

      // ===== Grid Ammo Stacks =====
      pistol_round: {
        id: 'pistol_round',
        name: '9mm 弹药',
        type: 'component',
        stackLimit: 10,
        description: '每格最多 10 发，供银鹰手枪与冲锋枪占格消耗。',
        shapePattern: '▣',
        glyph: '9mm',
        color: '#fbbf24',
      },
      shell_round: {
        id: 'shell_round',
        name: '12G 霰弹',
        type: 'component',
        stackLimit: 4,
        description: '每格最多 4 发，供 M870 霰弹枪占格消耗。',
        shapePattern: '▣',
        glyph: '12G',
        color: '#f97316',
      },
      heavy_round: {
        id: 'heavy_round',
        name: '重型穿甲弹',
        type: 'component',
        stackLimit: 8,
        description: '每格最多 8 发，供狙击/榴弹占格消耗。',
        shapePattern: '▣',
        glyph: 'AP',
        color: '#facc15',
      },

      // ===== Star Attachments & Defense =====
      laser_sight: {
        id: 'laser_sight',
        name: '激光瞄具',
        type: 'attachment',
        description: '星标(☆)指向枪械：准星中心变红，加快收束，缩小霰弹散布。',
        shapePattern: '▣☆',
        glyph: '◎',
        color: '#f43f5e',
        adjacencyMod: {
          targetIds: ['sls_pistol', 'm870_shotgun', 'vector_smg', 'm24_sniper'],
          focusTimeMult: 0.45,
          spreadMult: 0.72,
          description: '红点准星 + 加速收束 + 霰弹散布×0.72',
        },
      },
      stagger_muzzle: {
        id: 'stagger_muzzle',
        name: '破势枪口',
        type: 'attachment',
        description: '星标(☆)指向手枪/霰弹：近距额外削减架势并防止把目标击飞过远。',
        shapePattern: '▣☆',
        glyph: '破',
        color: '#fbbf24',
        adjacencyMod: {
          targetIds: ['sls_pistol', 'm870_shotgun'],
          dmgMult: 1.08,
          description: '近距破势+28 · 霰弹稳控原地跪倒',
        },
      },
      disrupt_core: {
        id: 'disrupt_core',
        name: '截击机芯',
        type: 'attachment',
        description: '星标(☆)指向任意武器：击落飞斧或打断蓄力时+20伤、延长硬直并返还弹药/魔力。',
        shapePattern: '▣☆',
        glyph: '截',
        color: '#34d399',
        adjacencyMod: {
          targetTypes: ['weapon'],
          description: '断斧/打断 +20伤 & 返还资源',
        },
      },
      superconductor_coil: {
        id: 'superconductor_coil',
        name: '超导线圈',
        type: 'attachment',
        description: '星标(☆)指向科幻/魔法：减热耗/降魔耗、增伤18%，命中燃烧目标触发过载爆破。',
        shapePattern: '▣☆',
        glyph: '超',
        color: '#22d3ee',
        adjacencyMod: {
          targetIds: ['x09_railgun', 'helios_laser', 'fire_tome', 'frost_prism', 'storm_staff'],
          dmgMult: 1.18,
          reloadTimeMult: 0.78,
          description: '重火/魔法增伤+18% · 引爆燃烧过载',
        },
      },
      durable_grip: {
        id: 'durable_grip',
        name: '耐用刀柄',
        type: 'attachment',
        description: '星标(☆)指向战术小刀，格挡消耗从 10 降至 5，弹反从 2 降至 1。',
        shapePattern: '▣☆',
        glyph: '柄',
        color: '#94a3b8',
        adjacencyMod: {
          targetIds: ['combat_knife'],
          description: '格挡与弹反耐久消耗减半',
        },
      },
      one_shot_shield: {
        id: 'one_shot_shield',
        name: '一次性护盾',
        type: 'attachment',
        description: '整件摆入箱中即可生效：自动抵消一次 ≥20 伤的未格挡重击（消耗护盾）。',
        shapePattern: '▣\n▣',
        glyph: '盾',
        color: '#c084fc',
      },
      speed_loader: {
        id: 'speed_loader',
        name: '快速装弹器',
        type: 'attachment',
        description: '星标(☆)指向现代枪械：换弹时间 ×0.72，后坐回正加速。',
        shapePattern: '▣☆',
        glyph: '速',
        color: '#facc15',
        adjacencyMod: {
          targetIds: ['sls_pistol', 'm870_shotgun', 'vector_smg', 'm24_sniper', 'm79_launcher'],
          reloadTimeMult: 0.72,
          description: '换弹×0.72 · 后坐恢复加速',
        },
      },
      shotgun_choke: {
        id: 'shotgun_choke',
        name: '霰弹收束器',
        type: 'attachment',
        description: '星标(☆)指向霰弹枪/手枪/冲锋：大幅收束散布圈 ×0.68。',
        shapePattern: '▣☆',
        glyph: '束',
        color: '#fb923c',
        adjacencyMod: {
          targetIds: ['m870_shotgun', 'sls_pistol', 'vector_smg'],
          spreadMult: 0.68,
          description: '散布×0.68 · 弹丸密集命中',
        },
      },
      precision_core: {
        id: 'precision_core',
        name: '精准机芯',
        type: 'attachment',
        description: '星标(☆)指向任意武器：近距爆头与弱点伤害 ×1.35。',
        shapePattern: '▣☆',
        glyph: '精',
        color: '#f43f5e',
        adjacencyMod: {
          targetTypes: ['weapon'],
          description: '近距爆头/弱点 ×1.35',
        },
      },
      frost_mag: {
        id: 'frost_mag',
        name: '寒霜弹匣',
        type: 'attachment',
        description: 'L 型跨系遗物：星标(☆)指向实弹枪械，命中叠加 +26 寒意，冻结后接碎冰。',
        shapePattern: '▣☆\n▣.',
        glyph: '霜匣',
        color: '#38bdf8',
        adjacencyMod: {
          targetIds: ['sls_pistol', 'm870_shotgun', 'vector_smg', 'm24_sniper'],
          description: '实弹附寒 +26 · 跨系冻结碎冰',
        },
      },
      flux_conduit: {
        id: 'flux_conduit',
        name: '聚能转接环',
        type: 'attachment',
        description: 'T 型双星跨系遗物：星标(☆)指向武器，实弹爆头或断斧时回魔 +22 且散热 -28%。',
        shapePattern: '☆▣☆\n.▣.',
        glyph: '转接',
        color: '#2dd4bf',
        adjacencyMod: {
          targetTypes: ['weapon'],
          description: '爆头/断斧回魔+22 · 重火散热-28%',
        },
      },

      // ===== Consumables & Shared Craft Components =====
      flare: {
        id: 'flare',
        name: '闪光弹',
        type: 'key',
        description: '打断蓄力并致盲全场 3.5 秒，制造处决与换弹窗口。',
        shapePattern: '▣',
        glyph: '闪',
        color: '#f8fafc',
      },
      green_herb: {
        id: 'green_herb',
        name: '绿色草药',
        type: 'medical',
        healAmount: 35,
        description: '恢复 +35 HP，可与红草调配混合草药。',
        shapePattern: '▣',
        glyph: '绿草',
        color: '#4ade80',
      },
      red_herb: {
        id: 'red_herb',
        name: '红色草药',
        type: 'component',
        description: '单独不可使用，可与绿草合成恢复 +75 HP 的混合草药。',
        shapePattern: '▣',
        glyph: '红草',
        color: '#f87171',
      },
      mixed_herb: {
        id: 'mixed_herb',
        name: '混合草药',
        type: 'medical',
        healAmount: 75,
        description: '大幅恢复 +75 HP。',
        shapePattern: '▣',
        glyph: '混药',
        color: '#22c55e',
      },
      flux_core: {
        id: 'flux_core',
        name: '超导核',
        type: 'component',
        description: '共享稀缺原料：二选一合成「超导线圈」或「一次性护盾」。',
        shapePattern: '▣',
        glyph: '核',
        color: '#38bdf8',
      },
      precision_parts: {
        id: 'precision_parts',
        name: '精密零件',
        type: 'component',
        description: '共享稀缺原料：二选一合成「破势枪口」或「耐用刀柄」。',
        shapePattern: '▣',
        glyph: '零件',
        color: '#fbbf24',
      },
    };

  const extendedItems: Record<string, Record<string, unknown>> = {
    // ===== Survival Primitive Weapons, Ammo & Materials =====
    simple_knife: {
      id: 'simple_knife',
      name: '简易小刀',
      type: 'weapon',
      description: '铁片+布条制成：轻便近战与格挡弹反（初始耐久 36，铁片可修 +18）。',
      shapePattern: '▣\n▣',
      glyph: '小刀',
      color: '#cbd5e1',
    },
    bow: {
      id: 'bow',
      name: '简易木弓',
      type: 'weapon',
      description: '木板+绳子制成：举弓按住左键蓄力松开放箭，满蓄打腿可延后敌人起手（耐久 8，绳子修 +4）。',
      shapePattern: '▣▣▣',
      glyph: '木弓',
      color: '#d99b52',
    },
    crossbow: {
      id: 'crossbow',
      name: '简易弩',
      type: 'weapon',
      description: '弩机+木板制成，射后自动上弦，命中远程必打断，可装填破甲弩矢直击护盾（耐久 8，铁片修 +4）。',
      shapePattern: '▣▣▣\n▣▣▣',
      glyph: '简易弩',
      color: '#b5844c',
    },
    arrow: {
      id: 'arrow',
      name: '木箭',
      type: 'component',
      stackLimit: 8,
      description: '每格最多 8 支，木条束可制 4 支，供简易木弓拉弦射击。',
      shapePattern: '▣',
      glyph: '木箭',
      color: '#e5b869',
    },
    bolt: {
      id: 'bolt',
      name: '短弩矢',
      type: 'component',
      stackLimit: 6,
      description: '每格最多 6 支，木条束可制 3 支，供简易弩稳定点射与打断。',
      shapePattern: '▣',
      glyph: '弩矢',
      color: '#d6a45c',
    },
    piercer: {
      id: 'piercer',
      name: '破甲弩矢',
      type: 'component',
      stackLimit: 4,
      description: '每格最多 4 支，木条束+铁片可制 2 支，装备时优先装填，自带穿甲破盾。',
      shapePattern: '▣',
      glyph: '破甲矢',
      color: '#7dd3fc',
    },
    scrap: {
      id: 'scrap',
      name: '铁片',
      type: 'component',
      stackLimit: 9,
      description: '原始金属料：贴布条制简易小刀、贴木条束制破甲弩矢，或直接修理小刀/简易弩。',
      shapePattern: '▣',
      glyph: '铁片',
      color: '#94a3b8',
    },
    cloth: {
      id: 'cloth',
      name: '布条',
      type: 'component',
      stackLimit: 9,
      description: '包扎与缠柄用布条：贴铁片合成简易小刀。',
      shapePattern: '▣',
      glyph: '布条',
      color: '#e2dad0',
    },
    plank: {
      id: 'plank',
      name: '木板',
      type: 'component',
      stackLimit: 9,
      description: '结实木料：贴绳子合成简易木弓，贴弩机合成简易弩。',
      shapePattern: '▣',
      glyph: '木板',
      color: '#c89558',
    },
    string: {
      id: 'string',
      name: '绳子',
      type: 'component',
      stackLimit: 9,
      description: '高韧弦绳：贴木板合成简易木弓，或直接修理受损木弓（+4 耐久）。',
      shapePattern: '▣',
      glyph: '绳子',
      color: '#e6c28b',
    },
    sticks: {
      id: 'sticks',
      name: '木条束',
      type: 'component',
      stackLimit: 9,
      description: '可削制木箭 ×4 或短弩矢 ×3；贴铁片可制破甲弩矢 ×2。',
      shapePattern: '▣',
      glyph: '木条',
      color: '#d4a36a',
    },
    trigger: {
      id: 'trigger',
      name: '弩机',
      type: 'component',
      stackLimit: 9,
      description: '精密扳机组件：贴木板合成简易弩。',
      shapePattern: '▣',
      glyph: '弩机',
      color: '#7fa8be',
    },
    ammo_parts: {
      id: 'ammo_parts',
      name: '弹药组件包',
      type: 'component',
      stackLimit: 9,
      description: '底火与弹壳套件：压制 9mm 弹药 ×3。',
      shapePattern: '▣',
      glyph: '弹件',
      color: '#fbbf24',
    },
    m14_dmr: {
      id: 'm14_dmr',
      name: 'M14 精确射手步枪',
      type: 'weapon',
      weaponId: 'shotgun',
      description: '占格重弹 · 半自动中距精确点射，高爆头与破势效率。',
      shapePattern: '▣▣\n▣▣\n▣▣',
      glyph: 'M14',
      color: '#eab308',
    },
    tesla_projector: {
      id: 'tesla_projector',
      name: '弧光投射器',
      type: 'weapon',
      description: '过热等离子 · 中近距高频电浆弧光，命中燃烧目标立即引爆全场过载。',
      shapePattern: '▣▣▣\n▣▣▣',
      glyph: '弧光',
      color: '#38bdf8',
    },
    void_lance: {
      id: 'void_lance',
      name: '虚空长矛',
      type: 'weapon',
      description: '魔力穿甲 · 高单发穿甲雷击长矛，无占格弹药负担，直击护盾与弱点。',
      shapePattern: '▣\n▣\n▣',
      glyph: '虚矛',
      color: '#818cf8',
    },
    spray: {
      id: 'spray',
      name: '急救喷雾',
      type: 'medical',
      healAmount: 60,
      description: '战术急救气雾剂，战中或整备立即恢复 +60 HP。',
      shapePattern: '▣',
      glyph: '喷雾',
      color: '#34d399',
    },
    cryo_catalyst: {
      id: 'cryo_catalyst',
      name: '冷凝触媒',
      type: 'component',
      description: '共享稀缺原料：二选一合成 L 型遗物「寒霜弹匣」或「寒冰棱镜」。',
      shapePattern: '▣',
      glyph: '冷媒',
      color: '#7dd3fc',
    },
    arc_relay: {
      id: 'arc_relay',
      name: '电弧继电器',
      type: 'component',
      description: '共享稀缺原料：二选一合成 T 型「聚能转接环」或 L 型「连锁电容」。',
      shapePattern: '▣',
      glyph: '继电',
      color: '#2dd4bf',
    },
    gunsmith_kit: {
      id: 'gunsmith_kit',
      name: '枪械保养组',
      type: 'component',
      description: '共享稀缺原料：二选一合成「快速装弹器」或「霰弹收束器」。',
      shapePattern: '▣',
      glyph: '枪组',
      color: '#fde047',
    },
    cryo_lens: {
      id: 'cryo_lens',
      name: '寒冰棱镜',
      type: 'attachment',
      lootTier: 'relic',
      description: 'L 型遗物：星标(☆)指向现代枪械，命中附寒 +34，碎冰暴击倍率 +0.3×。',
      shapePattern: '▣☆\n▣.',
      glyph: '冰镜',
      color: '#0ea5e9',
      adjacencyMod: {
        targetIds: ['sls_pistol', 'm870_shotgun', 'vector_smg', 'm24_sniper', 'm14_dmr', 'bow', 'crossbow'],
        description: '实弹/弓弩附寒 +34 · 碎冰倍率 +0.3×',
      },
    },
    chain_capacitor: {
      id: 'chain_capacitor',
      name: '连锁电容',
      type: 'attachment',
      lootTier: 'relic',
      description: 'L 型遗物：星标(☆)指向电/等离子武器，增伤 +15%，过载爆破与溅射伤害显著提升。',
      shapePattern: '▣☆\n.▣',
      glyph: '电容',
      color: '#a855f7',
      adjacencyMod: {
        targetIds: ['storm_staff', 'astral_wand', 'x09_railgun', 'tesla_projector', 'void_lance'],
        dmgMult: 1.15,
        description: '电/等离子增伤+15% · 强化过载溅射',
      },
    },
    void_lens: {
      id: 'void_lens',
      name: '裂隙透镜',
      type: 'attachment',
      lootTier: 'relic',
      description: 'T 型双星遗物：星标(☆)指向任意武器，爆头/弱点伤害 ×1.25、破势 +50%，破盾回魔散热。',
      shapePattern: '☆▣☆\n.▣.',
      glyph: '裂镜',
      color: '#6366f1',
      adjacencyMod: {
        targetTypes: ['weapon'],
        description: '弱点/爆头×1.25 & 破势+50% · 破盾充能',
      },
    },
    blood_pact_grip: {
      id: 'blood_pact_grip',
      name: '血契握把',
      type: 'attachment',
      lootTier: 'relic',
      description: 'U 型异形遗物：星标(☆)指向近战武器，近战与处决伤害 +25%、处决回血 +8 HP，格挡刀耗 +2。',
      shapePattern: '▣.▣\n▣.▣\n▣☆▣',
      glyph: '血契',
      color: '#ef4444',
      adjacencyMod: {
        targetIds: ['combat_knife', 'simple_knife', 'hand_axe', 'steel_pipe'],
        description: '近战/处决 +25% & 处决回血+8 · 格挡耗耐+2',
      },
    },
    thermal_vent: {
      id: 'thermal_vent',
      name: '散热阀门',
      type: 'attachment',
      lootTier: 'relic',
      description: 'U 型异形遗物：星标(☆)指向重火/魔法武器，热耗与魔耗降低 22%，基础伤害 -5%。',
      shapePattern: '▣.▣\n▣☆▣',
      glyph: '阀门',
      color: '#fb923c',
      adjacencyMod: {
        targetIds: [
          'x09_railgun',
          'helios_laser',
          'tesla_projector',
          'fire_tome',
          'frost_prism',
          'storm_staff',
          'astral_wand',
          'void_lance',
        ],
        dmgMult: 0.95,
        description: '热耗/魔耗 -22% · 伤害 -5%',
      },
    },
    sealed_isotope: {
      id: 'sealed_isotope',
      name: '密封同位素罐',
      type: 'component',
      lootTier: 'contraband',
      description: '高价值封锁区战利品（4格）：无战斗属性，撑到第 5 房撤离可高额变现，或在黑市抵扣大批救命补给。',
      shapePattern: '▣▣\n▣▣',
      glyph: '同位素',
      color: '#f59e0b',
    },
    blackbox_recorder: {
      id: 'blackbox_recorder',
      name: '战术黑匣子',
      type: 'component',
      lootTier: 'contraband',
      description: '高价值封锁区战利品（3格长条）：卡占横向格位，撤离变现丰厚，也是黑市硬通货。',
      shapePattern: '▣▣▣',
      glyph: '黑匣',
      color: '#fb923c',
    },
    crystalline_sample: {
      id: 'crystalline_sample',
      name: '异域晶簇',
      type: 'component',
      lootTier: 'contraband',
      description: '高价值异常战利品（L型3格）：挤压配件走线空间，撤离带出或折价换弹药的艰难抉择。',
      shapePattern: '▣.\n▣▣',
      glyph: '晶簇',
      color: '#38bdf8',
    },
    encrypted_drive: {
      id: 'encrypted_drive',
      name: '加密军用盘',
      type: 'component',
      lootTier: 'contraband',
      description: '高价值情报战利品（2格）：可塞在背包边角带出撤离，也可在弹尽时抵扣一盒黑市弹药。',
      shapePattern: '▣\n▣',
      glyph: '军盘',
      color: '#34d399',
    },
  };

  const mergedItems = baselineOnly ? baseItems : { ...baseItems, ...extendedItems };
  if (!baselineOnly) {
    for (const [id, item] of Object.entries(mergedItems)) {
      item.value = ITEM_VALUES[id] ?? 24;
      if (id === 'frost_mag' || id === 'flux_conduit') item.lootTier = 'relic';
      if (id === 'laser_sight' && item.adjacencyMod) {
        item.adjacencyMod = {
          ...(item.adjacencyMod as Record<string, unknown>),
          targetIds: ['sls_pistol', 'm870_shotgun', 'vector_smg', 'm24_sniper', 'm14_dmr', 'bow', 'crossbow'],
          focusTimeMult: 0.25,
        };
      }
      if (id === 'speed_loader' && item.adjacencyMod) {
        item.adjacencyMod = {
          ...(item.adjacencyMod as Record<string, unknown>),
          targetIds: ['sls_pistol', 'm870_shotgun', 'vector_smg', 'm24_sniper', 'm79_launcher', 'm14_dmr', 'crossbow'],
        };
      }
      if (id === 'frost_mag' && item.adjacencyMod) {
        item.adjacencyMod = {
          ...(item.adjacencyMod as Record<string, unknown>),
          targetIds: ['sls_pistol', 'm870_shotgun', 'vector_smg', 'm24_sniper', 'm14_dmr', 'bow', 'crossbow'],
        };
      }
      if (id === 'durable_grip' && item.adjacencyMod) {
        item.adjacencyMod = {
          ...(item.adjacencyMod as Record<string, unknown>),
          targetIds: ['combat_knife', 'simple_knife'],
        };
      }
    }
  }

  const baseRecipes = [
      {
        id: 'craft_superconductor',
        resultId: 'superconductor_coil',
        ingredients: ['flux_core'],
        label: '超导核 → 超导线圈',
        description: '与「一次性护盾」互斥',
      },
      {
        id: 'craft_shield',
        resultId: 'one_shot_shield',
        ingredients: ['flux_core'],
        label: '超导核 → 一次性护盾',
        description: '与「超导线圈」互斥',
      },
      {
        id: 'craft_stagger_muzzle',
        resultId: 'stagger_muzzle',
        ingredients: ['precision_parts'],
        label: '精密零件 → 破势枪口',
        description: '与「耐用刀柄」互斥',
      },
      {
        id: 'craft_durable_grip',
        resultId: 'durable_grip',
        ingredients: ['precision_parts'],
        label: '精密零件 → 耐用刀柄',
        description: '与「破势枪口」互斥',
      },
      {
        id: 'craft_mixed_herb',
        resultId: 'mixed_herb',
        ingredients: ['green_herb', 'red_herb'],
        label: '绿草 + 红草 → 混合草药',
        description: '恢复 +75 HP',
      },
    ];

  const extendedRecipes = [
    {
      id: 'craft_simple_knife',
      resultId: 'simple_knife',
      ingredients: ['scrap', 'cloth'],
      label: '铁片 + 布条 → 简易小刀',
      description: '自制防身与精防近战武器（耐久 36）',
    },
    {
      id: 'craft_bow',
      resultId: 'bow',
      ingredients: ['plank', 'string'],
      label: '木板 + 绳子 → 简易木弓',
      description: '按住左键蓄力射击（耐久 8）',
    },
    {
      id: 'craft_arrow',
      resultId: 'arrow',
      ingredients: ['sticks'],
      label: '木条束 → 木箭 ×4',
      description: '削制 4 支木箭供简易木弓使用',
    },
    {
      id: 'craft_crossbow',
      resultId: 'crossbow',
      ingredients: ['trigger', 'plank'],
      label: '弩机 + 木板 → 简易弩',
      description: '自动上弦，高破势且可打断投掷手（耐久 8）',
    },
    {
      id: 'craft_bolt',
      resultId: 'bolt',
      ingredients: ['sticks'],
      label: '木条束 → 短弩矢 ×3',
      description: '削制 3 支短弩矢供简易弩使用',
    },
    {
      id: 'craft_piercer',
      resultId: 'piercer',
      ingredients: ['sticks', 'scrap'],
      label: '木条束 + 铁片 → 破甲弩矢 ×2',
      description: '穿甲破盾专用的重型弩矢',
    },
    {
      id: 'craft_pistol_ammo',
      resultId: 'pistol_round',
      ingredients: ['ammo_parts'],
      label: '弹药组件包 → 9mm 弹药 ×3',
      description: '手压 3 发稀缺 9mm 手枪弹',
    },
    {
      id: 'craft_frost_mag',
      resultId: 'frost_mag',
      ingredients: ['cryo_catalyst'],
      label: '冷凝触媒 → 寒霜弹匣',
      description: '与「寒冰棱镜」互斥',
    },
    {
      id: 'craft_cryo_lens',
      resultId: 'cryo_lens',
      ingredients: ['cryo_catalyst'],
      label: '冷凝触媒 → 寒冰棱镜',
      description: '与「寒霜弹匣」互斥',
    },
    {
      id: 'craft_flux_conduit',
      resultId: 'flux_conduit',
      ingredients: ['arc_relay'],
      label: '电弧继电器 → 聚能转接环',
      description: '与「连锁电容」互斥',
    },
    {
      id: 'craft_chain_capacitor',
      resultId: 'chain_capacitor',
      ingredients: ['arc_relay'],
      label: '电弧继电器 → 连锁电容',
      description: '与「聚能转接环」互斥',
    },
    {
      id: 'craft_speed_loader',
      resultId: 'speed_loader',
      ingredients: ['gunsmith_kit'],
      label: '枪械保养组 → 快速装弹器',
      description: '与「霰弹收束器」互斥',
    },
    {
      id: 'craft_shotgun_choke',
      resultId: 'shotgun_choke',
      ingredients: ['gunsmith_kit'],
      label: '枪械保养组 → 霰弹收束器',
      description: '与「快速装弹器」互斥',
    },
  ];

  return GridCaseCatalogSchema.parse({
    config: {
      cols: 7,
      rows: 4,
      initialUnlockedRect: [0, 0, 7, 4],
    },
    items: mergedItems,
    recipes: baselineOnly ? baseRecipes : [...baseRecipes, ...extendedRecipes],
    initialLoadout: {
      placed: [
        { id: 'sls_pistol', x: 0, y: 0, rotation: 0 },
        { id: 'm870_shotgun', x: 0, y: 2, rotation: 0 },
        { id: 'combat_knife', x: 6, y: 0, rotation: 0 },
        { id: 'pistol_round', x: 4, y: 0, rotation: 0 },
        { id: 'shell_round', x: 4, y: 1, rotation: 0 },
        { id: 'green_herb', x: 6, y: 2, rotation: 0 },
        { id: 'flare', x: 5, y: 2, rotation: 0 },
      ],
      tray: ['laser_sight', 'disrupt_core', 'flux_core', 'precision_parts', 'red_herb'],
    },
  });
}

/**
 * Safely applies one of the 3 archetype presets to a board (always places non-overlapping items).
 * Any item that does not fit falls back into the tray so zero items are lost.
 */
export function applyFpsRunPresetToBoard(board: AttacheCaseBoard, presetId: FpsRunPresetId): boolean {
  const preset = FPS_RUN_PRESETS.find((p) => p.id === presetId);
  if (!preset) return false;

  board.placed = [];
  board.tray = [];
  board.rebuildOccupancy();

  const tryPlace = (id: string, x: number, y: number, rotation = 0) => {
    const def = board.getDef(id);
    if (!def) return;
    const stackLimit = def.stackLimit ?? 1;
    const added = board.addItemToTray(id, stackLimit > 1 ? stackLimit : 1);
    const inst = added[0] ?? board.tray.find((t) => t.id === id);
    if (!inst) return;
    const move = board.placeFromTray(inst.uid, x, y, rotation);
    if (!move.ok) {
      const auto = board.autoPlaceInBoard(id);
      if (auto.ok) {
        board.tray = board.tray.filter((t) => t.uid !== inst.uid);
      }
    }
  };

  for (const p of preset.placed) {
    tryPlace(p.id, p.x, p.y, p.rotation ?? 0);
  }
  for (const i of board.placed)
    if (i.id === 'hand_axe' || i.id === 'steel_pipe') i.durability = 60;
  for (const id of preset.tray) {
    board.addItemToTray(id, 1);
  }
  return true;
}

export interface CaseAttachmentDiagnostic {
  uid: string;
  itemId: string;
  name: string;
  status: 'active' | 'unlinked' | 'wrong_target';
  linkedTargets: string[];
  reason: string;
}

/**
 * Inspects every placed directional attachment (`adjacencyMod`) on the board and reports
 * whether its star(s) actively link a compatible target or explain why it is inactive.
 */
export function diagnoseCaseAttachments(board: AttacheCaseBoard): CaseAttachmentDiagnostic[] {
  const links = board.beltLinks();
  const out: CaseAttachmentDiagnostic[] = [];

  for (const inst of board.placed) {
    const def = board.getDef(inst);
    if (!def?.adjacencyMod) continue;

    const activeLinks = links.filter((l) => l.sourceUid === inst.uid);
    if (activeLinks.length > 0) {
      const targetNames = activeLinks
        .map((l) => {
          const t = board.placed.find((p) => p.uid === l.targetUid);
          return t ? (board.getDef(t)?.name ?? t.id) : l.targetUid;
        })
        .filter(Boolean);
      out.push({
        uid: inst.uid,
        itemId: inst.id,
        name: def.name,
        status: 'active',
        linkedTargets: targetNames,
        reason: `已连接 ${targetNames.join('、')}`,
      });
      continue;
    }

    const geom = shapeGeometry(def.shapePattern, inst.rotation, inst.x, inst.y);
    const pointedOwners: string[] = [];
    for (const bp of geom.buffPoints) {
      if (bp.x < 0 || bp.y < 0 || bp.x >= board.cols || bp.y >= board.rows) continue;
      const owner = board.occupancy.ownerOf(bp.x, bp.y);
      if (owner && owner !== inst.uid && !pointedOwners.includes(owner)) {
        pointedOwners.push(owner);
      }
    }

    if (pointedOwners.length === 0) {
      out.push({
        uid: inst.uid,
        itemId: inst.id,
        name: def.name,
        status: 'unlinked',
        linkedTargets: [],
        reason: '星标(☆)指向空位或箱壁，按 R 旋转对准目标武器',
      });
      continue;
    }

    const hitNames = pointedOwners.map((uid) => {
      const p = board.placed.find((i) => i.uid === uid);
      return p ? (board.getDef(p)?.name ?? p.id) : uid;
    });
    const allowed =
      def.adjacencyMod.targetIds
        ?.map((id) => board.getDef(id)?.name ?? id)
        .slice(0, 3)
        .join('/') ??
      (def.adjacencyMod.targetTypes?.includes('weapon') ? '任意武器' : '适配目标');
    out.push({
      uid: inst.uid,
      itemId: inst.id,
      name: def.name,
      status: 'wrong_target',
      linkedTargets: hitNames,
      reason: `星标指向了「${hitNames.join('、')}」，仅适配 ${allowed}`,
    });
  }

  return out;
}
