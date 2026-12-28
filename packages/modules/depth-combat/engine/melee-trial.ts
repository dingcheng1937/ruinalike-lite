import {
  ENEMY_SPECS,
  ROGUELITE_ENEMY_SPECS,
  type ArenaWaveDef,
} from './fps-arena-types.ts';

// Use the same 7 × 4 equipment grid and real magazine rules in both drills.
// The order of weapons here is also the order of their numeric shortcuts.
export const TRIAL_LOADOUT: readonly [string, number, number, number?][] = [
  ['simple_knife', 0, 0],
  ['steel_pipe', 3, 2],
  ['hand_axe', 1, 0],
  ['sls_pistol', 3, 0],
  ['crossbow', 0, 2],
  ['bow', 3, 3],
  ['pistol_round', 5, 0, 10],
  ['pistol_round', 6, 1, 10],
  ['bolt', 6, 0, 6],
  ['arrow', 5, 1, 8],
];

// Mirrors real post-prologue / Room 2 scarcity: 36-durability simple_knife,
// 4 rounds of 9mm, 3 crossbow bolts, 4 wooden arrows, and 1 green herb.
export const STARTER_CROWD_LOADOUT: readonly [string, number, number, number?][] = [
  ['simple_knife', 0, 0],
  ['sls_pistol', 1, 0],
  ['crossbow', 0, 2],
  ['bow', 3, 3],
  ['pistol_round', 4, 0, 4],
  ['bolt', 4, 1, 3],
  ['arrow', 4, 2, 4],
  ['green_herb', 5, 0, 1],
];

export function meleeTrialWave(mixed: boolean): ArenaWaveDef {
  const enemies = [{ spec: ENEMY_SPECS.infected, distance: 4 }];
  if (mixed) enemies.push(
    { spec: ENEMY_SPECS.thrower, distance: 8.5 },
    { spec: ENEMY_SPECS.infected, distance: 5.5 },
  );
  return {
    key: mixed ? 'melee_combo' : 'melee_duel',
    room: mixed ? 'junction' : 'corridor',
    label: mixed ? '三敌 · 远近配合' : '单挑 · 近战手感',
    desc: mixed ? '打散前排，侧移后换远程武器，拦下后排的投斧手。' : '看准眼形准星的变化，试试不同武器的轻击、重击和精防。',
    enemies,
    props: [],
  };
}

export function meleeCrowdWave(count: 4 | 6 = 4): ArenaWaveDef {
  const enemies =
    count === 6
      ? [
          { spec: ROGUELITE_ENEMY_SPECS.infected, distance: 4.0 },
          { spec: ROGUELITE_ENEMY_SPECS.hunter, distance: 5.2 },
          { spec: ROGUELITE_ENEMY_SPECS.infected, distance: 5.8 },
          { spec: ROGUELITE_ENEMY_SPECS.infected, distance: 7.0 },
          { spec: ROGUELITE_ENEMY_SPECS.thrower, distance: 8.5 },
          { spec: ROGUELITE_ENEMY_SPECS.arcanist, distance: 9.5 },
        ]
      : [
          { spec: ROGUELITE_ENEMY_SPECS.infected, distance: 4.0 },
          { spec: ROGUELITE_ENEMY_SPECS.hunter, distance: 5.4 },
          { spec: ROGUELITE_ENEMY_SPECS.infected, distance: 6.0 },
          { spec: ROGUELITE_ENEMY_SPECS.thrower, distance: 8.5 },
        ];
  return {
    key: count === 6 ? 'melee_crowd_6' : 'melee_crowd_4',
    room: 'junction',
    label: count === 6 ? '六敌 · 双排群战与初期耐久' : '四敌 · 快击开线与初期耐久',
    desc: '保留正式 V 近战快击：持枪按 V 刺断前排后侧移开火拔除后排，验证 36 耐久小刀与稀缺弹药配合。',
    enemies,
    props: [],
  };
}
