import { anatomyEncounter, type Trial } from '../../anatomy.ts';
import { sectorRoom } from '../../encounters.ts';

// Each kick and follow-up can move the target 3.25 m before gun recoil.
// Keep the rear wall and crates fixed. Only this drill needs a longer deck.
export const paperRoom = { ...sectorRoom, forwardWall: 28 };

export const mutationModes = { always: '必定异变', chance: '八成异变', never: '不异变' } as const;
export type MutationMode = keyof typeof mutationModes;

// S13 and its S14 sprite comparison use this exact encounter. The room, pistol, grid and knife come from S09.
// At 1000 HP two RPG finishers cost 608 HP. That leaves room for
// three 56-point kicks and six 35-point headshots before the last finish.
export function scavengerEncounter(trial: Trial, mode: MutationMode) {
  const encounter = anatomyEncounter({ ...trial, pressure: false });
  const { wave } = encounter;
  wave.key = 'sector04_paper';
  wave.label = '纸人忌点睛';
  wave.desc = '打膝破韧，追踢后靠近补刀。点睛击杀后观察撑地的左手。';
  const spawn = wave.enemies[0];
  spawn.spec = { ...spawn.spec, name: '持斧拾荒者', maxHp: 500, impactMaterial: 'paper' };
  spawn.revival = {
    chance: mode === 'always' ? 1 : mode === 'never' ? 0 : .8,
    fallMs: 1500, splitMs: 1220, riseMs: 880,
    next: { ...spawn.spec, name: '异变拾荒者', maxHp: 52, speed: 1.96, damage: 25, range: 2.04 },
    sweep: { width: 1.46, reach: 1.79, step: .42, windupMs: 800, restMs: 1250 },
  };
  // Four legal stacks, including the chambered round. A gun-only clear
  // also fits the drill without relying on headshot crits or ammo refunds.
  const rounds = encounter.loadout.find(([id]) => id === 'pistol_round')!;
  rounds[3] = 10;
  encounter.loadout.push(['pistol_round', 6, 1, 10], ['pistol_round', 6, 2, 10], ['pistol_round', 6, 3, 10]);
  return { ...encounter, room: paperRoom };
}
