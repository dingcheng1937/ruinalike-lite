import { organizeLoot, transferKit } from './field-kit.ts';
import {
  ENEMY_SPECS,
  ROGUELITE_ENEMY_SPECS,
  type ArenaWaveDef,
} from './fps-arena-engine.ts';
import { FpsRunController } from './fps-run.ts';

export type PackDemoScenario = 'starter' | 'overflow' | 'links';
export type EconomyDemoStage = 'shop' | 'route' | 'extract';

export interface RangedDemoStation {
  id: string;
  label: string;
  tip: string;
  wave: ArenaWaveDef;
}

/** Standardized Action-Overhaul Training Loadouts & Waves (shared across tests, comparison, and playtest). */
export const ACTION_MELEE_LOADOUT: ReadonlyArray<
  readonly [id: string, x: number, y: number, count?: number]
> = [
  ['combat_knife', 0, 0, 1],
  ['steel_pipe', 1, 0, 1],
  ['hand_axe', 4, 0, 1],
  ['green_herb', 6, 0, 1],
];

export const ACTION_MELEE_SINGLE_WAVE: ArenaWaveDef = {
  key: 'action_melee_single',
  room: 'loading',
  corridorRoom: 'wide_hall',
  label: '单敌近战 · 距离、前摇与防反基准',
  desc: '验证前摇→唯一接触帧→锁防/可取消后摇、蓄力重击、空格格挡精防与 F 反踢处决。',
  props: [],
  enemies: [{ spec: ROGUELITE_ENEMY_SPECS.infected, distance: 3.8 }],
};

export const ACTION_RANGED_LOADOUT: ReadonlyArray<
  readonly [id: string, x: number, y: number, count?: number]
> = [
  ['sls_pistol', 0, 0, 1],
  ['m870_shotgun', 2, 0, 1],
  ['crossbow', 0, 2, 1],
  ['bow', 3, 2, 1],
  ['combat_knife', 5, 0, 1],
  ['pistol_round', 6, 0, 10],
  ['pistol_round', 6, 1, 10],
  ['shell_round', 3, 3, 6],
  ['bolt', 6, 2, 6],
  ['arrow', 4, 3, 8],
];

export const ACTION_RANGED_SINGLE_WAVE: ArenaWaveDef = {
  key: 'action_ranged_single',
  room: 'corridor',
  corridorRoom: 'narrow_corridor',
  label: '单敌远程 · 瞄准、切枪、自动上弦与断斧基准',
  desc: '验证单次输入、弹药守恒、切枪过渡、弩自动上弦、凌空断斧与 V 切换空手。',
  props: [],
  enemies: [{ spec: ROGUELITE_ENEMY_SPECS.thrower, distance: 7.4 }],
};

export const ACTION_MIXED_LOADOUT: ReadonlyArray<
  readonly [id: string, x: number, y: number, count?: number]
> = [
  ['sls_pistol', 0, 0, 1],
  ['crossbow', 2, 0, 1],
  ['bow', 0, 2, 1],
  ['hand_axe', 3, 2, 1],
  ['combat_knife', 5, 0, 1],
  ['pistol_round', 6, 0, 10],
  ['pistol_round', 6, 1, 8],
  ['bolt', 5, 2, 5],
  ['piercer', 6, 2, 3],
  ['arrow', 5, 3, 8],
  ['green_herb', 6, 3, 1],
];

export const ACTION_MIXED_TRIO_WAVE: ArenaWaveDef = {
  key: 'action_mixed_trio',
  room: 'junction',
  corridorRoom: 'junction',
  label: '三敌混合遭遇 · 综合动作战斗验证',
  desc: '2 名近战（感染者 + 猎杀者）与 1 名后排投掷手：检验弓弩手绘材质与自动上弦、左手血条/受击与右手体力/攻击动画、V 切换空手、空格精防与 F 反踢处决。按 T 随时重开。',
  props: [],
  enemies: [
    { spec: ROGUELITE_ENEMY_SPECS.infected, distance: 4.2 },
    { spec: ROGUELITE_ENEMY_SPECS.hunter, distance: 5.6 },
    { spec: ROGUELITE_ENEMY_SPECS.thrower, distance: 8.6 },
  ],
};

/** D3 弓、弩与枪械专项靶场配装（真实装备盘物品，跳过序章直接检视远程手感）。 */
export const RANGED_DEMO_LOADOUT: ReadonlyArray<
  readonly [id: string, x: number, y: number, count?: number]
> = [
  ['bow', 0, 0, 1],
  ['crossbow', 0, 1, 1],
  ['sls_pistol', 3, 0, 1],
  ['simple_knife', 5, 0, 1],
  ['m870_shotgun', 3, 2, 1],
  ['arrow', 6, 0, 8],
  ['piercer', 6, 1, 4],
  ['bolt', 6, 2, 6],
  ['pistol_round', 0, 3, 10],
  ['shell_round', 1, 3, 4],
  ['pistol_round', 2, 3, 10],
  ['shell_round', 6, 3, 4],
];

/** D3 四组靶位：Z / X 切换，T 重置。 */
export const RANGED_DEMO_STATIONS: readonly RangedDemoStation[] = [
  {
    id: 'mixed',
    label: '靶位 1/4 · 近远双靶（拉弓射腿 / 弩断飞斧）',
    tip: '右键瞄准：木弓按住左键拉满松放；弩发射后自动上弦；数字键切手枪/霰弹。Z/X 切靶，T 重置。',
    wave: {
      key: 'demo_ranged_mixed',
      room: 'loading',
      corridorRoom: 'wide_hall',
      label: '远程检视 · 近远双靶',
      desc: '检验木弓蓄力、简易弩打断后排飞斧与手枪收束点射。',
      props: [],
      enemies: [
        { spec: ROGUELITE_ENEMY_SPECS.infected, distance: 5.6 },
        { spec: ROGUELITE_ENEMY_SPECS.thrower, distance: 8.6 },
      ],
    },
  },
  {
    id: 'shield',
    label: '靶位 2/4 · 能量盾卫（破甲矢 / 跪倒开盾 / 电箱）',
    tip: '检验破甲弩矢正面削盾、手枪打腿破势跪倒绕盾，以及右侧电箱局部麻痹破盾。Z/X 切靶，T 重置。',
    wave: {
      key: 'demo_ranged_shield',
      room: 'loading',
      corridorRoom: 'wide_hall',
      label: '远程检视 · 能量盾卫',
      desc: '对比普通实弹、破甲弩矢、打腿破势与侧翼电箱。',
      props: [{ kind: 'electric_box', distance: 6.4, lane: 1 }],
      enemies: [{ spec: ROGUELITE_ENEMY_SPECS.shield_guard, distance: 7.4 }],
    },
  },
  {
    id: 'regen',
    label: '靶位 3/4 · 再生精英 + 油桶（控火压制 / 贴身自伤）',
    tip: '检验油桶低伤轻燃抑制再生体回血，以及 ≤2.2m 贴身引爆自伤反馈。Z/X 切靶，T 重置。',
    wave: {
      key: 'demo_ranged_regen',
      room: 'corridor',
      corridorRoom: 'narrow_corridor',
      label: '远程检视 · 再生与油桶',
      desc: '检验油桶引爆节奏与弱点连续击杀。',
      props: [{ kind: 'barrel', distance: 6.0, lane: -1 }],
      enemies: [{ spec: ROGUELITE_ENEMY_SPECS.regenerator, distance: 6.8 }],
    },
  },
  {
    id: 'brute',
    label: '靶位 4/4 · 重甲电锯（跳弹反馈 / 头部与破甲突破）',
    tip: '普通子弹打重甲躯干跳弹，检验瞄头弱点、霰弹近距破势与破甲弩矢。Z/X 切靶，T 重置。',
    wave: {
      key: 'demo_ranged_brute',
      room: 'junction',
      corridorRoom: 'junction',
      label: '远程检视 · 重甲电锯',
      desc: '检验重甲跳弹反馈与头部弱点打击感。',
      props: [{ kind: 'electric_box', distance: 6.6, lane: 1 }],
      enemies: [{ spec: { ...ROGUELITE_ENEMY_SPECS.brute, hidden: false }, distance: 7.6 }],
    },
  },
];

/** D6 画面、画风与 HUD 可读性检视配装与波次。 */
export const VISUAL_DEMO_LOADOUT: ReadonlyArray<
  readonly [id: string, x: number, y: number, count?: number]
> = [
  ['bow', 0, 0, 1],
  ['crossbow', 0, 1, 1],
  ['hand_axe', 3, 0, 1],
  ['sls_pistol', 5, 0, 1],
  ['simple_knife', 3, 2, 1],
  ['arrow', 4, 2, 8],
  ['piercer', 5, 2, 4],
  ['pistol_round', 6, 2, 10],
];

export function buildVisualDemoWave(): ArenaWaveDef {
  return {
    key: 'demo_visual_inspect',
    room: 'loading',
    corridorRoom: 'wide_hall',
    label: '画面与 HUD 检视 · 工业走廊',
    desc: '按数字键 1–6 切全武器姿态，按 G 即时切换工业写实 / 美漫描边，观察敌人轮廓、预警、准星与 HUD 清晰度。',
    props: [
      { kind: 'barrel', distance: 6.4, lane: -1 },
      { kind: 'electric_box', distance: 6.8, lane: 1 },
    ],
    enemies: [
      { spec: { ...ENEMY_SPECS.infected, speed: 0.35, damage: 4 }, distance: 4.8 },
      { spec: { ...ENEMY_SPECS.thrower, speed: 0.25, damage: 4 }, distance: 8.2 },
    ],
  };
}

/** D4 4×4 背包整备与合成沙盒（零战斗，复用真实 FpsRunController + FieldKit）。 */
export function buildPackDemoRun(scenario: PackDemoScenario, seed = 17): FpsRunController {
  if (scenario === 'starter') {
    return new FpsRunController(seed, undefined, undefined, {
      mode: 'extraction',
      finiteCarry: true,
      directCraft: true,
    });
  }

  if (scenario === 'overflow') {
    const run = new FpsRunController(seed, undefined, undefined, {
      mode: 'extraction',
      finiteCarry: true,
      directCraft: true,
    });
    run.quickCraftStarterGear();
    run.stageIndex = 2;
    run.syncExtractionRecipes();
    run.hp = 68;
    const knife = run.board.placed.find((i) => i.id === 'simple_knife');
    if (knife) knife.durability = 14;
    for (const [id, count] of [
      ['sls_pistol', 1],
      ['pistol_round', 4],
      ['crossbow', 1],
      ['piercer', 2],
      ['scrap', 1],
      ['sticks', 1],
      ['spray', 1],
      ['encrypted_drive', 1],
      ['blackbox_recorder', 1],
      ['sealed_isotope', 1],
      ['crystalline_sample', 1],
    ] as const) {
      run.board.addItemToTray(id, count);
    }
    organizeLoot(run.board);
    return run;
  }

  // 'links': Star-link attachments + competitive recipes + expanded dual tactical bags
  const run = new FpsRunController(seed, undefined, undefined, {
    mode: 'extraction',
    meta: { packTier: 2 },
    finiteCarry: true,
    directCraft: true,
  });
  run.board.placed = [];
  run.board.tray = [];
  run.board.rebuildOccupancy();
  run.stageIndex = 2;
  run.syncExtractionRecipes();
  for (const [id, count] of [
    ['sls_pistol', 1],
    ['m870_shotgun', 1],
    ['simple_knife', 1],
    ['pistol_round', 10],
    ['shell_round', 5],
    ['laser_sight', 1],
    ['speed_loader', 1],
    ['shotgun_choke', 1],
    ['frost_mag', 1],
    ['precision_parts', 1],
    ['gunsmith_kit', 1],
  ] as const) {
    run.board.addItemToTray(id, count);
  }
  organizeLoot(run.board);
  for (const id of ['sls_pistol', 'pistol_round', 'simple_knife', 'laser_sight']) {
    const inst = run.board.tray.find((i) => i.id === id);
    if (inst) transferKit(run.board, inst.uid);
  }
  organizeLoot(run.board);
  return run;
}

/** D5 黑市、三路线与五房撤离直达沙盒（复用真实 FpsRunController 完整状态链，跳过战斗）。 */
export function buildEconomyDemoRun(stage: EconomyDemoStage, seed = 17): FpsRunController {
  const run = new FpsRunController(seed, undefined, undefined, {
    mode: 'extraction',
    lockdownLevel: stage === 'route' ? 2 : 0,
  });
  run.quickCraftStarterGear();

  const fastWinRoom = () => {
    const arena = run.startCombat();
    for (const enemy of arena.livingEnemies) enemy.hp = 0;
    arena.outcome = 'victory';
    run.completeCombat();
    run.advanceFromReport();
  };

  if (stage === 'shop') {
    fastWinRoom();
    run.chooseDraft('draft_early_drive');
    run.leaveShop();
    run.chooseRoute('armory');
    fastWinRoom();
    run.skipDraftForRest();
    run.hp = 64;
    const knife = run.board.placed.find((i) => i.id === 'simple_knife');
    if (knife) knife.durability = 12;
    run.board.addItemToTray('blackbox_recorder', 1);
    run.board.addItemToTray('sealed_isotope', 1);
    organizeLoot(run.board);
    return run;
  }

  if (stage === 'route') {
    fastWinRoom();
    run.chooseDraft('draft_early_drive');
    run.leaveShop();
    return run;
  }

  // 'extract': Reach Room 5 Extraction Lift with real loot + valuation preview
  for (let room = 1; room <= 5; room++) {
    fastWinRoom();
    if (room === 1) run.chooseDraft('draft_early_drive');
    else run.skipDraftForRest();
    if (room < 5) {
      run.leaveShop();
      run.chooseRoute(run.currentRoutes[0].id);
    }
  }
  return run;
}
