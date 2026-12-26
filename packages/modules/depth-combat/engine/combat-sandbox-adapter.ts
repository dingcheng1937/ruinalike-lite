import {
  CORRIDOR_ROOMS,
  type CorridorRoomConfig,
  type CorridorRoomId,
} from '../../../combat-core/corridor-rooms.ts';
import type { GridCaseCatalog } from '../../../schema/grid-case.ts';
import { AttacheCaseBoard, type CaseInstance } from '../../../shared/case/engine/case-board.ts';
import { shapeGeometry } from '../../../shared/case/engine/shape.ts';
import { loadingBayWave, startArena } from './corridor-adapter.ts';
import {
  ENEMY_SPECS,
  PART_DRILL_THROWER,
  ROGUELITE_ENEMY_SPECS,
  type ArenaEnemySpec,
  type ArenaEnvPropSpec,
  type ArenaWaveDef,
  type CorridorMutatorId,
  type FpsArenaEngine,
  type RogueliteEnemyId,
} from './fps-arena-engine.ts';
import {
  applyFpsRunPresetToBoard,
  createFpsRunCatalog,
  type FpsRunPresetId,
} from './fps-run-catalog.ts';
import type { FpsCaseAmmoId } from './fps-weapons.ts';
import { MeleeYard } from './melee-yard.ts';

export type SandboxEnemySource = 'classic' | 'roguelite';
export type SandboxRoomSelection = CorridorRoomId | 'open_corridor';
export type SandboxConsumableId = 'green_herb' | 'mixed_herb' | 'spray' | 'flare' | 'one_shot_shield';

export interface SandboxEnemyEntry {
  specId: RogueliteEnemyId;
  source: SandboxEnemySource;
  distance: number;
  hpMult?: number;
  speedMult?: number;
  windupMult?: number;
  stanceMult?: number;
}

export interface SandboxWeaponEntry {
  id: string;
  durability?: number;
}

export interface SandboxAttachmentBinding {
  modId: string;
  targetWeaponId: string;
}

export interface SandboxLoadoutConfig {
  presetId?: FpsRunPresetId;
  weapons: SandboxWeaponEntry[];
  attachments: SandboxAttachmentBinding[];
  ammo: Partial<Record<FpsCaseAmmoId, number>>;
  consumables: Partial<Record<SandboxConsumableId, number>>;
  hp: number;
  maxHp: number;
  knife: number;
  fieldEquipment: boolean;
}

export interface SandboxScenarioConfig {
  id: string;
  name: string;
  tag: string;
  desc: string;
  seed: number;
  roomId: SandboxRoomSelection;
  roomOverride?: Partial<CorridorRoomConfig>;
  mutator?: CorridorMutatorId;
  restrainedTorsoPush: boolean;
  props: ArenaEnvPropSpec[];
  enemies: SandboxEnemyEntry[];
  loadout: SandboxLoadoutConfig;
}

export interface SandboxBoardBuildResult {
  board: AttacheCaseBoard;
  catalog: GridCaseCatalog;
  placedWeapons: CaseInstance[];
  linkedAttachments: string[];
  unplacedIds: string[];
}

export interface SandboxArenaBuildResult extends SandboxBoardBuildResult {
  refill: () => void;
  arena: FpsArenaEngine;
  wave: ArenaWaveDef;
  room?: CorridorRoomConfig;
  activeModLinks: string[];
}

export interface DrillArenaBuildResult {
  refill: () => void;
  arena: FpsArenaEngine;
  wave: ArenaWaveDef;
  room?: CorridorRoomConfig;
  yard?: MeleeYard;
  drillMode: number;
  enemyAttackClamp?: 'slash-heavy' | 'grab-only';
  isPartsDrill: boolean;
}

export const DRILL_MODES = [
  '1v1 博弈',
  '快劈重劈',
  '扑抓脱困',
  '后排飞斧',
  '三敌控场',
  '最后一挡',
  '部位拆解',
  '四枪实战',
  '双敌逼近',
  '近战演武场',
] as const;

export const LAST_GUARD_DRILL_INDEX = 5;
export const PARTS_DRILL_INDEX = 6;
export const FIREARMS_DRILL_INDEX = 7;
export const LOADING_DRILL_INDEX = 8;
export const YARD_DRILL_INDEX = 9;

export const SANDBOX_WEAPON_GROUPS: ReadonlyArray<{
  label: string;
  ids: readonly string[];
}> = [
  {
    label: '现代枪械',
    ids: ['sls_pistol', 'm870_shotgun', 'vector_smg', 'm24_sniper', 'm14_dmr', 'm79_launcher'],
  },
  {
    label: '求生弓弩',
    ids: ['bow', 'crossbow'],
  },
  {
    label: '近战冷兵器',
    ids: ['combat_knife', 'simple_knife', 'hand_axe', 'steel_pipe'],
  },
  {
    label: '科幻重火',
    ids: ['x09_railgun', 'helios_laser', 'tesla_projector'],
  },
  {
    label: '元素法器',
    ids: ['fire_tome', 'frost_prism', 'storm_staff', 'astral_wand', 'void_lance'],
  },
];

export const SANDBOX_STAR_ATTACHMENTS: readonly string[] = [
  'laser_sight',
  'stagger_muzzle',
  'disrupt_core',
  'superconductor_coil',
  'durable_grip',
  'speed_loader',
  'shotgun_choke',
  'precision_core',
  'frost_mag',
  'flux_conduit',
  'cryo_lens',
  'chain_capacitor',
  'void_lens',
  'blood_pact_grip',
  'thermal_vent',
];

export const SANDBOX_AMMO_IDS: readonly FpsCaseAmmoId[] = [
  'pistol_round',
  'shell_round',
  'heavy_round',
  'arrow',
  'bolt',
  'piercer',
];

export const SANDBOX_CONSUMABLE_IDS: readonly SandboxConsumableId[] = [
  'green_herb',
  'mixed_herb',
  'spray',
  'flare',
  'one_shot_shield',
];

export const SANDBOX_SCENARIOS: readonly SandboxScenarioConfig[] = [
  {
    id: 'p2r_opening',
    name: '白手弓刀起步',
    tag: 'P2R 第1房',
    desc: '窄廊有限后墙，木弓 + 简易小刀对抗 2 名 P2R 感染者，开启 P2R 躯干击退收紧，检验起步求生压迫感。',
    seed: 17,
    roomId: 'narrow_corridor',
    restrainedTorsoPush: true,
    props: [],
    enemies: [
      { specId: 'infected', source: 'roguelite', distance: 6.2 },
      { specId: 'infected', source: 'roguelite', distance: 8.8 },
    ],
    loadout: {
      weapons: [
        { id: 'bow', durability: 8 },
        { id: 'simple_knife', durability: 16 },
      ],
      attachments: [],
      ammo: { arrow: 8 },
      consumables: { green_herb: 1 },
      hp: 100,
      maxHp: 100,
      knife: 16,
      fieldEquipment: true,
    },
  },
  {
    id: 'p2r_crossbow_pistol',
    name: '弩枪切换压迫',
    tag: 'P2R 第2房',
    desc: '宽大厅对抗 2 感染者 + 1 投掷手：简易弩配破甲矢、4 发稀缺银鹰手枪与 1 个低伤油桶，验证武器切换与控距。',
    seed: 17,
    roomId: 'wide_hall',
    restrainedTorsoPush: true,
    props: [{ kind: 'barrel', distance: 6.8, lane: 1 }],
    enemies: [
      { specId: 'infected', source: 'roguelite', distance: 5.5 },
      { specId: 'infected', source: 'roguelite', distance: 7.4 },
      { specId: 'thrower', source: 'roguelite', distance: 9.6 },
    ],
    loadout: {
      weapons: [
        { id: 'crossbow', durability: 10 },
        { id: 'sls_pistol' },
        { id: 'simple_knife', durability: 20 },
      ],
      attachments: [],
      ammo: { bolt: 6, piercer: 4, pistol_round: 4 },
      consumables: { green_herb: 1 },
      hp: 100,
      maxHp: 100,
      knife: 20,
      fieldEquipment: true,
    },
  },
  {
    id: 'p1_melee_squad',
    name: '宽厅近战三敌',
    tag: 'P1 近战基线',
    desc: '宽大厅 3 名经典感染者，配备短斧 + 钢管 + 制式小刀（耐用刀柄星标加成），复现 P1 近战基线对照。',
    seed: 17,
    roomId: 'wide_hall',
    restrainedTorsoPush: false,
    props: [],
    enemies: [
      { specId: 'infected', source: 'classic', distance: 4.0 },
      { specId: 'infected', source: 'classic', distance: 4.4 },
      { specId: 'infected', source: 'classic', distance: 4.9 },
    ],
    loadout: {
      presetId: 'melee',
      weapons: [{ id: 'hand_axe' }, { id: 'steel_pipe' }, { id: 'combat_knife' }],
      attachments: [{ modId: 'durable_grip', targetWeaponId: 'combat_knife' }],
      ammo: {},
      consumables: { green_herb: 2 },
      hp: 100,
      maxHp: 100,
      knife: 60,
      fieldEquipment: false,
    },
  },
  {
    id: 'firearms_parts',
    name: '四枪部位拆解',
    tag: '现代枪械',
    desc: '交叉口全现代枪械（手枪/冲锋枪/霰弹/狙击）配激光瞄具与破势枪口，检验举枪收束、后坐与打腿破势接踢。',
    seed: 42,
    roomId: 'junction',
    restrainedTorsoPush: false,
    props: [{ kind: 'electric_box', distance: 7.5, lane: -1 }],
    enemies: [
      { specId: 'infected', source: 'classic', distance: 4.8 },
      { specId: 'infected', source: 'classic', distance: 6.4 },
      { specId: 'thrower', source: 'classic', distance: 8.8 },
    ],
    loadout: {
      weapons: [
        { id: 'sls_pistol' },
        { id: 'vector_smg' },
        { id: 'm870_shotgun' },
        { id: 'm24_sniper' },
        { id: 'combat_knife' },
      ],
      attachments: [
        { modId: 'laser_sight', targetWeaponId: 'sls_pistol' },
        { modId: 'stagger_muzzle', targetWeaponId: 'm870_shotgun' },
      ],
      ammo: { pistol_round: 30, shell_round: 12, heavy_round: 10 },
      consumables: { green_herb: 1, flare: 1 },
      hp: 100,
      maxHp: 100,
      knife: 60,
      fieldEquipment: false,
    },
  },
  {
    id: 'elite_pressure',
    name: '封闭房精英压迫',
    tag: '高压精英',
    desc: '封闭房间禁撤退，重甲电锯精英 + 能量盾卫压境，测试破盾、穿甲、精防反击与空间闪避。',
    seed: 42,
    roomId: 'sealed_room',
    restrainedTorsoPush: true,
    props: [{ kind: 'electric_box', distance: 5.5, lane: 1 }],
    enemies: [
      { specId: 'shield_guard', source: 'roguelite', distance: 5.2 },
      { specId: 'brute', source: 'roguelite', distance: 7.6 },
    ],
    loadout: {
      weapons: [
        { id: 'sls_pistol' },
        { id: 'm870_shotgun' },
        { id: 'm24_sniper' },
        { id: 'combat_knife' },
      ],
      attachments: [
        { modId: 'laser_sight', targetWeaponId: 'sls_pistol' },
        { modId: 'stagger_muzzle', targetWeaponId: 'm870_shotgun' },
        { modId: 'precision_core', targetWeaponId: 'm24_sniper' },
      ],
      ammo: { pistol_round: 24, shell_round: 12, heavy_round: 12 },
      consumables: { mixed_herb: 1, flare: 1, one_shot_shield: 1 },
      hp: 100,
      maxHp: 100,
      knife: 60,
      fieldEquipment: false,
    },
  },
  {
    id: 'elemental_scifi',
    name: '科幻与元素联携',
    tag: '高阶构筑',
    desc: '宽大厅对抗盾卫、再生体和投掷手。携带轨炮、凛冬冰霜、炽炎法典、风暴法杖和制式小刀，测试蓄力穿甲与元素反应。',
    seed: 9,
    roomId: 'wide_hall',
    mutator: 'wet_conduit',
    restrainedTorsoPush: false,
    props: [
      { kind: 'barrel', distance: 6.4, lane: -1 },
      { kind: 'electric_box', distance: 8.2, lane: 1 },
    ],
    enemies: [
      { specId: 'shield_guard', source: 'classic', distance: 5.4 },
      { specId: 'regenerator', source: 'classic', distance: 7.2 },
      { specId: 'thrower', source: 'classic', distance: 9.8 },
    ],
    loadout: {
      weapons: [
        { id: 'x09_railgun' },
        { id: 'frost_prism' },
        { id: 'fire_tome' },
        { id: 'storm_staff' },
        { id: 'combat_knife' },
      ],
      attachments: [
        { modId: 'superconductor_coil', targetWeaponId: 'x09_railgun' },
        { modId: 'cryo_lens', targetWeaponId: 'frost_prism' },
      ],
      ammo: {},
      consumables: { spray: 1, one_shot_shield: 1 },
      hp: 100,
      maxHp: 100,
      knife: 60,
      fieldEquipment: false,
    },
  },
  {
    id: 'unarmed',
    name: '赤手空拳',
    tag: '徒手 1v1',
    desc: '单人对练。左键或 V 出拳，空格格挡，精防后按 F 反踢，追上倒地的敌人再按 F 踩踏处决。徒手防御仍会损失生命。',
    seed: 17,
    roomId: 'narrow_corridor',
    restrainedTorsoPush: false,
    props: [],
    enemies: [{ specId: 'infected', source: 'classic', distance: 3.2 }],
    loadout: {
      weapons: [], attachments: [], ammo: {}, consumables: {},
      hp: 100, maxHp: 100, knife: 0, fieldEquipment: false,
    },
  },
];

export function createSandboxCatalog(cols = 16, rows = 10): GridCaseCatalog {
  const base = createFpsRunCatalog();
  return {
    ...base,
    config: {
      cols,
      rows,
      beltRows: rows,
      initialUnlockedRect: [0, 0, cols, rows],
    },
    initialLoadout: { placed: [], tray: [] },
  };
}

function resolveEnemySpec(entry: SandboxEnemyEntry): ArenaEnemySpec {
  const base =
    entry.source === 'classic' && Object.hasOwn(ENEMY_SPECS, entry.specId)
      ? ENEMY_SPECS[entry.specId as keyof typeof ENEMY_SPECS]
      : ROGUELITE_ENEMY_SPECS[entry.specId] ?? ENEMY_SPECS.infected;
  const hpMult = entry.hpMult && entry.hpMult > 0 ? entry.hpMult : 1;
  const speedMult = entry.speedMult && entry.speedMult > 0 ? entry.speedMult : 1;
  const windupMult = entry.windupMult && entry.windupMult > 0 ? entry.windupMult : 1;
  const stanceMult = entry.stanceMult && entry.stanceMult > 0 ? entry.stanceMult : 1;
  return {
    ...base,
    parts: [...base.parts],
    maxHp: Math.max(1, Math.round(base.maxHp * hpMult)),
    maxStance: Math.max(1, Math.round(base.maxStance * stanceMult)),
    speed: Number((base.speed * speedMult).toFixed(3)),
    windupMs: Math.max(150, Math.round(base.windupMs * windupMult)),
  };
}

function occupiedKeys(board: AttacheCaseBoard): Set<string> {
  const used = new Set<string>();
  for (const inst of board.placed) {
    const def = board.getDef(inst);
    if (!def) continue;
    for (const c of shapeGeometry(def.shapePattern, inst.rotation, inst.x, inst.y).cells) {
      used.add(`${c.x},${c.y}`);
    }
  }
  return used;
}

function fitsAt(
  board: AttacheCaseBoard,
  used: Set<string>,
  shapePattern: string,
  x: number,
  y: number,
  rotation: number,
  padding = 0,
): boolean {
  const geom = shapeGeometry(shapePattern, rotation, x, y);
  for (const c of geom.cells) {
    if (c.x < 0 || c.y < 0 || c.x >= board.cols || c.y >= board.rows) return false;
    if (!board.unlockedCells.has(`${c.x},${c.y}`)) return false;
    if (used.has(`${c.x},${c.y}`)) return false;
    if (padding > 0) {
      for (let dy = -padding; dy <= padding; dy++) {
        for (let dx = -padding; dx <= padding; dx++) {
          if (used.has(`${c.x + dx},${c.y + dy}`)) return false;
        }
      }
    }
  }
  return true;
}

function placeAnywhere(
  board: AttacheCaseBoard,
  itemId: string,
  count = 1,
  padding = 0,
): CaseInstance[] {
  const def = board.itemsById[itemId];
  if (!def) return [];
  const added = board.addItemToTray(itemId, count);
  const placed: CaseInstance[] = [];
  for (const inst of added) {
    const used = occupiedKeys(board);
    let done = false;
    const minMargin = padding > 0 ? 1 : 0;
    for (let pad = padding; pad >= 0 && !done; pad--) {
      for (let y = minMargin; y < board.rows && !done; y++) {
        for (let x = minMargin; x < board.cols && !done; x++) {
          if (fitsAt(board, used, def.shapePattern, x, y, 0, pad)) {
            const res = board.placeFromTray(inst.uid, x, y, 0);
            if (res.ok) {
              placed.push(inst);
              done = true;
            }
          }
        }
      }
      if (!done && minMargin > 0 && pad === 0) {
        for (let y = 0; y < board.rows && !done; y++) {
          for (let x = 0; x < board.cols && !done; x++) {
            if (fitsAt(board, used, def.shapePattern, x, y, 0, 0)) {
              const res = board.placeFromTray(inst.uid, x, y, 0);
              if (res.ok) {
                placed.push(inst);
                done = true;
              }
            }
          }
        }
      }
    }
  }
  return placed;
}

function placeAttachmentLinked(
  board: AttacheCaseBoard,
  modId: string,
  target: CaseInstance,
): boolean {
  const modDef = board.itemsById[modId];
  const targetDef = board.getDef(target);
  if (!modDef || !targetDef) return false;
  const targetCells = new Set(
    shapeGeometry(targetDef.shapePattern, target.rotation, target.x, target.y).cells.map(
      (c) => `${c.x},${c.y}`,
    ),
  );
  const used = occupiedKeys(board);

  let chosen: { x: number; y: number; rotation: number } | null = null;
  for (let rot = 0; rot < 4 && !chosen; rot++) {
    for (let y = 0; y < board.rows && !chosen; y++) {
      for (let x = 0; x < board.cols && !chosen; x++) {
        if (!fitsAt(board, used, modDef.shapePattern, x, y, rot, 0)) continue;
        const geom = shapeGeometry(modDef.shapePattern, rot, x, y);
        if (geom.buffPoints.some((bp) => targetCells.has(`${bp.x},${bp.y}`))) {
          chosen = { x, y, rotation: rot };
        }
      }
    }
  }
  if (!chosen) return false;

  const added = board.addItemToTray(modId, 1);
  const inst = added[0];
  if (!inst) return false;
  const res = board.placeFromTray(inst.uid, chosen.x, chosen.y, chosen.rotation);
  if (!res.ok) {
    board.tray = board.tray.filter((t) => t.uid !== inst.uid);
    return false;
  }
  return true;
}

export function buildSandboxBoard(
  catalogInput: GridCaseCatalog | undefined,
  loadout: SandboxLoadoutConfig,
): SandboxBoardBuildResult {
  const usePresetBoard = Boolean(loadout.presetId);
  const catalog = catalogInput ?? (usePresetBoard ? createFpsRunCatalog() : createSandboxCatalog());
  const board = new AttacheCaseBoard(catalog);
  board.placed = [];
  board.tray = [];
  board.rebuildOccupancy();

  if (loadout.presetId) {
    applyFpsRunPresetToBoard(board, loadout.presetId);
    board.tray = [];
    board.rebuildOccupancy();
    const placedWeapons = board.placed.filter((inst) => {
      const def = board.getDef(inst);
      return def?.type === 'weapon' || inst.id === 'combat_knife';
    });
    return {
      board,
      catalog,
      placedWeapons,
      linkedAttachments: board.beltLinks().map((l) => l.label),
      unplacedIds: [],
    };
  }

  const placedWeapons: CaseInstance[] = [];
  const unplacedIds: string[] = [];

  for (const weapon of loadout.weapons) {
    const placed = placeAnywhere(board, weapon.id, 1, 2);
    if (!placed.length) {
      unplacedIds.push(weapon.id);
      continue;
    }
    const inst = placed[0];
    if (weapon.durability !== undefined) {
      inst.durability = Math.max(0, Math.round(weapon.durability));
    }
    placedWeapons.push(inst);
  }

  for (const binding of loadout.attachments) {
    const target = placedWeapons.find((w) => w.id === binding.targetWeaponId);
    if (!target || !placeAttachmentLinked(board, binding.modId, target)) {
      unplacedIds.push(`${binding.modId}->${binding.targetWeaponId}`);
    }
  }

  for (const ammoId of SANDBOX_AMMO_IDS) {
    const count = Math.max(0, Math.round(loadout.ammo[ammoId] ?? 0));
    if (count <= 0) continue;
    const placed = placeAnywhere(board, ammoId, count, 0);
    if (!placed.length) unplacedIds.push(ammoId);
  }

  for (const consumableId of SANDBOX_CONSUMABLE_IDS) {
    const count = Math.max(0, Math.round(loadout.consumables[consumableId] ?? 0));
    if (count <= 0) continue;
    const placed = placeAnywhere(board, consumableId, count, 0);
    if (!placed.length) unplacedIds.push(consumableId);
  }

  board.tray = [];
  board.rebuildOccupancy();

  return {
    board,
    catalog,
    placedWeapons,
    linkedAttachments: board.beltLinks().map((l) => l.label),
    unplacedIds,
  };
}

// Capture only the starting limits. All live quantities stay on the arena/board.
function practiceRefill(arena: FpsArenaEngine) {
  const ammo = new Map(SANDBOX_AMMO_IDS.map(id => [id, arena.countGridAmmo(id)]));
  const startingKnife = arena.knifeReserve;
  const durability = new Map(arena.board.placed.map(item => [item.uid, item.durability]));
  return () => {
    if (arena.outcome) return;
    arena.hp = arena.maxHp;
    arena.stamina = arena.maxStamina;
    for (const item of arena.board.placed) {
      const limit = durability.get(item.uid);
      if (limit !== undefined) item.durability = limit;
      else if (item.id === 'hand_axe' || item.id === 'steel_pipe') item.durability = 60;
      else if (item.id === 'simple_knife') item.durability = 36;
    }
    arena.knifeReserve = arena.fieldEquipment ? arena.blade?.durability ?? startingKnife : startingKnife;
    arena.restockGridAmmo(ammo);
  };
}

export function buildSandboxArena(
  scenario: SandboxScenarioConfig,
  catalogOverride?: GridCaseCatalog,
): SandboxArenaBuildResult {
  const built = buildSandboxBoard(catalogOverride, scenario.loadout);
  const room: CorridorRoomConfig | undefined =
    scenario.roomId === 'open_corridor'
      ? undefined
      : {
          ...CORRIDOR_ROOMS[scenario.roomId],
          ...scenario.roomOverride,
        };

  const enemies =
    scenario.enemies.length > 0
      ? scenario.enemies.map((entry) => ({
          spec: resolveEnemySpec(entry),
          distance: Math.max(1.8, Number(entry.distance) || 5),
        }))
      : [{ spec: { ...ENEMY_SPECS.infected }, distance: 5.5 }];

  const wave: ArenaWaveDef = {
    key: `sandbox_${scenario.id}`,
    room: scenario.roomId === 'junction' ? 'junction' : 'corridor',
    corridorRoom: scenario.roomId === 'open_corridor' ? undefined : scenario.roomId,
    label: scenario.name,
    desc: scenario.desc,
    mutator: scenario.mutator,
    props: scenario.props.map((p) => ({ ...p })),
    enemies,
  };

  const arena = startArena({
    grid: built.catalog,
    board: built.board,
    wave,
    room,
    seed: Math.max(1, Math.floor(scenario.seed) || 17),
    practice: scenario.roomId === 'open_corridor',
    restrainedTorsoPush: scenario.restrainedTorsoPush,
    fieldEquipment: scenario.loadout.fieldEquipment,
    hp: Math.max(1, Math.round(scenario.loadout.hp)),
    maxHp: Math.max(1, Math.round(scenario.loadout.maxHp)),
    knife: built.placedWeapons.length ? Math.max(0, Math.round(scenario.loadout.knife)) : 0,
  });

  return {
    ...built,
    refill: practiceRefill(arena),
    arena,
    wave,
    room,
    activeModLinks: [...arena.activeModLinks],
  };
}

export function buildDrillArena(
  mode: number,
  options?: {
    station?: number;
    roomId?: CorridorRoomId;
    meleeKit?: boolean;
    seed?: number;
    catalog?: GridCaseCatalog;
    carryOver?: {
      slot: number;
      stamina: number;
      knife: number;
      gearDurability: Map<string, number | undefined>;
    };
  },
): DrillArenaBuildResult {
  const catalog = options?.catalog ?? createFpsRunCatalog();
  const board = new AttacheCaseBoard(catalog);
  board.placed = [];
  board.tray = [];
  board.rebuildOccupancy();

  const isYard = mode === YARD_DRILL_INDEX;
  const yard = isYard ? new MeleeYard(options?.station ?? 0) : undefined;
  const put = (id: string, x: number, y: number, count = 1) => {
    const added = board.addItemToTray(id, count);
    const inst = added[0] ?? board.tray.find((t) => t.id === id);
    if (inst) board.placeFromTray(inst.uid, x, y, 0);
  };

  let knife = 60;
  put('sls_pistol', 0, 0);
  if (mode === FIREARMS_DRILL_INDEX || mode === LOADING_DRILL_INDEX) {
    put('vector_smg', 2, 0);
    put('m870_shotgun', 0, 2);
    put('m24_sniper', 3, 2);
    put('combat_knife', 6, 0);
    for (const x of [4, 5]) for (const y of [0, 1]) put('pistol_round', x, y, 10);
    put('shell_round', 6, 2, 4);
    put('heavy_round', 6, 3, 8);
  } else {
    put('combat_knife', 6, 0);
    if (mode === LAST_GUARD_DRILL_INDEX) knife = 2;
    else for (const x of [3, 4, 5]) put('pistol_round', x, 0, 10);
  }

  if (yard || (options?.meleeKit && [0, 1, 3, 4].includes(mode))) {
    applyFpsRunPresetToBoard(board, 'melee');
  }
  board.tray = [];
  board.rebuildOccupancy();

  if (yard && options?.carryOver) {
    knife = options.carryOver.knife;
    for (const item of board.placed) {
      item.durability = options.carryOver.gearDurability.get(item.id);
    }
  }

  const wave: ArenaWaveDef =
    mode === LOADING_DRILL_INDEX
      ? loadingBayWave()
      : {
          room: mode === FIREARMS_DRILL_INDEX ? 'junction' : 'corridor',
          key: `drill_${mode}`,
          label: DRILL_MODES[mode] ?? '攻防练习',
          desc: '',
          enemies: yard
            ? yard.wave()
            : mode === 4
              ? [4, 4.2, 4.4].map((distance) => ({ spec: { ...ENEMY_SPECS.infected }, distance }))
              : mode === FIREARMS_DRILL_INDEX
                ? [
                    { spec: { ...ENEMY_SPECS.infected }, distance: 4 },
                    { spec: { ...ENEMY_SPECS.thrower }, distance: 8.5 },
                    { spec: { ...ENEMY_SPECS.infected }, distance: 5.5 },
                  ]
                : mode === 3
                  ? [{ spec: { ...ENEMY_SPECS.thrower }, distance: 7.5 }]
                  : mode === PARTS_DRILL_INDEX
                    ? [{ spec: { ...PART_DRILL_THROWER }, distance: 5.2 }]
                    : [{ spec: { ...ENEMY_SPECS.infected }, distance: mode === 0 ? 5.2 : 4 }],
        };

  const room: CorridorRoomConfig | undefined =
    yard?.room ?? (options?.roomId ? CORRIDOR_ROOMS[options.roomId] : undefined);

  const arena = startArena({
    grid: catalog,
    board,
    wave,
    room,
    seed: options?.seed ?? 42,
    practice: !room,
    hp: 100,
    maxHp: 100,
    knife,
  });

  yard?.install(arena);

  if (mode === LAST_GUARD_DRILL_INDEX) {
    const idx = arena.slots.findIndex((s) => s.key === 'combat_knife');
    if (idx >= 0) arena.selectSlot(idx);
  }
  if (yard && options?.carryOver) {
    arena.selectSlot(options.carryOver.slot);
    arena.stamina = options.carryOver.stamina;
  }

  const enemyAttackClamp =
    mode === 2 ? 'grab-only' : mode === 1 || mode === LAST_GUARD_DRILL_INDEX ? 'slash-heavy' : undefined;

  return {
    refill: practiceRefill(arena),
    arena,
    wave,
    room,
    yard,
    drillMode: mode,
    enemyAttackClamp,
    isPartsDrill: mode === PARTS_DRILL_INDEX,
  };
}

export function cloneScenario(scenario: SandboxScenarioConfig): SandboxScenarioConfig {
  return JSON.parse(JSON.stringify(scenario)) as SandboxScenarioConfig;
}

export function encodeScenarioJson(scenario: SandboxScenarioConfig): string {
  return JSON.stringify(scenario, null, 2);
}

export function parseScenarioJson(raw: string): SandboxScenarioConfig {
  const parsed = JSON.parse(raw) as Partial<SandboxScenarioConfig>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('场景 JSON 格式无效');
  }
  const fallback = cloneScenario(SANDBOX_SCENARIOS[0]);
  return {
    ...fallback,
    ...parsed,
    id: typeof parsed.id === 'string' && parsed.id.trim() ? parsed.id.trim() : 'custom',
    name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : '自定义场景',
    tag: typeof parsed.tag === 'string' ? parsed.tag : '自定义',
    desc: typeof parsed.desc === 'string' ? parsed.desc : '',
    seed: Number.isFinite(Number(parsed.seed)) ? Math.max(1, Math.floor(Number(parsed.seed))) : 17,
    roomId:
      parsed.roomId === 'open_corridor' ||
      (typeof parsed.roomId === 'string' && Object.hasOwn(CORRIDOR_ROOMS, parsed.roomId))
        ? parsed.roomId
        : 'wide_hall',
    restrainedTorsoPush: Boolean(parsed.restrainedTorsoPush),
    props: Array.isArray(parsed.props) ? parsed.props : [],
    enemies: Array.isArray(parsed.enemies) && parsed.enemies.length > 0 ? parsed.enemies : fallback.enemies,
    loadout: {
      ...fallback.loadout,
      ...parsed.loadout,
      weapons: Array.isArray(parsed.loadout?.weapons) ? parsed.loadout.weapons : fallback.loadout.weapons,
      attachments: Array.isArray(parsed.loadout?.attachments) ? parsed.loadout.attachments : [],
      ammo: parsed.loadout?.ammo ?? {},
      consumables: parsed.loadout?.consumables ?? {},
    },
  };
}
