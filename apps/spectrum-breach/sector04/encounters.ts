import { CORRIDOR_ROOMS } from '../../../packages/combat-core/corridor-rooms.ts';
import {
  ACTION_MELEE_LOADOUT, ACTION_MELEE_SINGLE_WAVE, ACTION_MIXED_LOADOUT, ACTION_MIXED_TRIO_WAVE,
  ACTION_RANGED_SINGLE_WAVE,
} from '../../../packages/modules/depth-combat/engine/demo-presets.ts';
import type { ArenaWaveDef } from '../../../packages/modules/depth-combat/engine/fps-arena-types.ts';

export const sectorRoom = {
  ...CORRIDOR_ROOMS.sealed_room,
  halfWidth: 3.2, forwardWall: 12, backwardLimit: -4, ceilingH: 3.4,
  covers: [
    { bay: 0, x: -2.68, z: 2.85, half: .46, height: 1.15 },
    { bay: 1, x: 2.67, z: 2.75, half: .48, height: 1.2 },
  ],
};

export const encounters = {
  mixed: {
    title: '三人伏击', hint: '前排逼近时，留意后排举起的飞斧。',
    enemies: ACTION_MIXED_TRIO_WAVE.enemies,
  },
  infected: {
    title: '持斧者', hint: '侧举快劈，过顶重劈。等斧刃闪光再格挡。',
    enemies: ACTION_MELEE_SINGLE_WAVE.enemies,
  },
  duel: {
    title: '近战 v2', hint: '抬臂时蓄力破防或刺腿。撞上架防，按 E 蹲避冲抓。',
    enemies: [{ ...ACTION_MELEE_SINGLE_WAVE.enemies[0], distance: 3.1 }],
  },
  veteran: {
    title: '老练斧手', hint: '金光时收手，等架防转蓝再重击。被弹开时防快劈。',
    enemies: [{ ...ACTION_MELEE_SINGLE_WAVE.enemies[0], distance: 3.1 }],
  },
  hunter: {
    title: '猎杀者', hint: '看肩膀前送的瞬间，防住从低处刺来的刀。',
    enemies: [{ ...ACTION_MIXED_TRIO_WAVE.enemies[1], distance: 3.8 }],
  },
  thrower: {
    title: '投掷手', hint: '举斧时射击持斧手。飞斧离手后，按 E 蹲避。',
    enemies: ACTION_RANGED_SINGLE_WAVE.enemies,
  },
  barrel: {
    title: '木桶实验', hint: '从基础挥击开始，逐档加入反馈。第 10 档满蓄重击可敲碎木桶。',
    enemies: [],
  },
};
export type EncounterId = keyof typeof encounters;

export function isDuel(id: EncounterId) {
  return id === 'duel' || id === 'veteran';
}

export function isMeleeEncounter(id: EncounterId) {
  return isDuel(id) || id === 'infected' || id === 'hunter' || id === 'barrel';
}

export function sectorEncounter(id: EncounterId) {
  const encounter = encounters[id];
  const close = isMeleeEncounter(id);
  const wave: ArenaWaveDef = {
    key: 'sector04_' + id, label: encounter.title, desc: encounter.hint,
    room: close ? 'corridor' : 'junction', props: [],
    enemies: encounter.enemies.map(enemy => enemy.spec.id !== 'infected' ? enemy : {
      ...enemy, spec: { ...enemy.spec, name: id === 'veteran' ? encounter.title : encounters.infected.title,
        parts: [...enemy.spec.parts, 'hand'] },
    }),
    realtime: isDuel(id) || id === 'barrel'
      ? { duel: id === 'veteran' ? 'veteran' : 'regular', meleeBreathMs: 1050, throwBreathMs: 4400, groupGapMs: 1550,
          ...(id === 'barrel' && { fixedBarrel: true }) }
      : { meleeBreathMs: 2400, throwBreathMs: 4400, groupGapMs: 1550 },
  };
  return {
    wave, room: sectorRoom,
    loadout: id === 'barrel' ? ACTION_MELEE_LOADOUT.filter(([key]) => key === 'steel_pipe')
      : close ? ACTION_MELEE_LOADOUT : ACTION_MIXED_LOADOUT,
    firstWeapon: close ? 'steel_pipe' : 'sls_pistol',
  };
}
