import { anatomyEncounter, type Trial } from '../../anatomy.ts';

export const mutationModes = { always: '必定异变', chance: '八成异变', never: '不异变' } as const;
export type MutationMode = keyof typeof mutationModes;

// Only the S13 drill opts in. The room, pistol, grid and knife come from S09.
// The two lives are budgeted against the original seven rounds and knife.
export function scavengerEncounter(trial: Trial, mode: MutationMode) {
  const encounter = anatomyEncounter({ ...trial, pressure: false });
  const { wave } = encounter;
  wave.key = 'sector04_paper';
  wave.label = '纸人忌点睛';
  wave.desc = '命中眼睛后再击倒拾荒者，观察撑地的左手。';
  const spawn = wave.enemies[0];
  spawn.spec = { ...spawn.spec, name: '持斧拾荒者', maxHp: 35, impactMaterial: 'paper' };
  spawn.revival = {
    chance: mode === 'always' ? 1 : mode === 'never' ? 0 : .8,
    fallMs: 1500, splitMs: 1220, riseMs: 880,
    next: { ...spawn.spec, name: '异变拾荒者', maxHp: 52, speed: 1.96, damage: 25, range: 2.04 },
    sweep: { width: 1.46, reach: 1.79, step: .42, windupMs: 800, restMs: 1250 },
  };
  return encounter;
}
