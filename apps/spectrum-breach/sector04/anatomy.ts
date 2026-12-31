import { sectorEncounter } from './encounters.ts';
import { PART_DRILL_THROWER, type ArenaWaveDef } from '../../../packages/modules/depth-combat/engine/fps-arena-types.ts';

export const rigs = {
  bare: { title: '原装', hint: '最后一发留给手腕，或等他站不稳再打膝盖。' },
  disrupt_core: { title: '截击机芯', hint: '前摇中打断或击落飞斧，返还两发子弹。' },
  stagger_muzzle: { title: '破势枪口', hint: '近距离多削韧，逼近后再打膝盖。' },
} as const;

export type Rig = keyof typeof rigs;
export type Trial = {
  rig: Rig;
  weakened: boolean;
  pressure: boolean;
  focus: boolean;
};
export const defaultTrial: Trial = { rig: 'bare', weakened: false, pressure: false, focus: true };

export function anatomyEncounter(trial: Trial = defaultTrial) {
  const { room, wave: single } = sectorEncounter('infected');
  const wave: ArenaWaveDef = {
    ...single,
    key: 'sector04_anatomy',
    label: '枪刀交锋',
    desc: '辨认斧手重心和持械肩，选择截击、击膝或举刀。',
    enemies: [{ ...single.enemies[0], distance: 3.25, openingStance: trial.weakened ? 24 : 44 }],
    realtime: {
      ...single.realtime!,
      paired: { gun: 'sls_pistol', blade: 'combat_knife', kickCost: 24, focus: trial.focus },
    },
  };
  // Both threats inhabit the same room and clock. Nothing is re-equipped between attacks.
  if (trial.pressure) wave.enemies.push({ spec: PART_DRILL_THROWER, distance: 7.4 });
  // The magazine is part of the grid stack. The attachment's star faces the pistol.
  const loadout: [string, number, number, number?][] = [
    ['sls_pistol', 1, 0], ['combat_knife', 4, 0], ['pistol_round', 6, 0, 7],
  ];
  if (trial.rig !== 'bare') loadout.push([trial.rig, 0, 0]);
  return { wave, room, loadout, firstWeapon: 'sls_pistol', magazines: { sls_pistol: 1 } };
}
