import { GridCaseCatalogSchema, type GridCaseCatalog } from '../../../schema/grid-case.ts';
import type { AttacheCaseBoard } from '../../../shared/case/engine/case-board.ts';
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
    tray: ['flux_core', 'precision_parts', 'red_herb'],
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
    tray: ['flux_core', 'precision_parts'],
  },
  {
    id:'melee', name:'近战突围', tag:'冷兵器',
    desc:'短斧重劈，钢管横扫，小刀反击。左键或 V 轻击，右键蓄力松开重击，空格格挡。',
    placed:[
      {id:'hand_axe',x:0,y:0}, {id:'steel_pipe',x:2,y:1},
      {id:'combat_knife',x:5,y:0}, {id:'durable_grip',x:4,y:0},
      {id:'green_herb',x:0,y:2}, {id:'green_herb',x:1,y:2},
    ],
    tray:['precision_parts','red_herb'],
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

export function createFpsRunCatalog(): GridCaseCatalog {
  return GridCaseCatalogSchema.parse({
    config: {
      cols: 7,
      rows: 4,
      initialUnlockedRect: [0, 0, 7, 4],
    },
    items: {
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
        description:'横扫可命中三人。重砸削势后按 F 踢开。',glyph:'钢管',color:'#84cbd5',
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
    },
    recipes: [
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
    ],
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
