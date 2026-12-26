import { ENEMY_SPECS, type ArenaWaveDef } from './fps-arena-types.ts';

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
