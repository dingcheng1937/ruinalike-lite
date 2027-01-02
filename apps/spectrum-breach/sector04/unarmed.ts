import { ACTION_MELEE_SINGLE_WAVE } from '../../../packages/modules/depth-combat/engine/demo-presets.ts';
import type { FpsArenaEngine } from '../../../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import type { ArenaEnemySpec, ArenaWaveDef } from '../../../packages/modules/depth-combat/engine/fps-arena-types.ts';
import { sectorRoom } from './encounters.ts';

/**
 * Unarmed 1v1 trial tuning (100 HP player vs 200 HP initial infected axeman, 27 dmg/hit):
 * - Default fist: 4 dmg, 6 stance, cannot interrupt active enemy windup.
 * - Parry -> F kick (8) -> F stomp execution (17) = 25 dmg/cycle (8 cycles = 200 HP).
 * - Parry chip: 2 HP (8 * 2 = 16 HP) | Normal block chip: 22 HP | Unblocked hit: 27 HP.
 * - 80% parry (8/10): 16 + 2*22 = 60 (40 HP left) or 16 + 2*27 = 70 (30 HP left).
 * - Max 3 unblocked hits: 16 + 3*27 = 97 (3 HP left); 4th hit = 124 (defeated).
 * - Holding normal block (<70% parry, 4 blocks): 16 + 4*22 = 104 (defeated).
 * - Pacing (second human pass): approach speed 0.95 and 1200ms grab windup keep the
 *   unblockable grab readable for E crouch-evade without changing damage or parry windows.
 * - Third pass: left jab (random hand) is slow, costs 22 stamina, only harasses (chance to
 *   cancel an enemy windup into guard) and cannot break poise. Right-click charged heavy
 *   costs 34-48 stamina and deals 32 stance ("poise") damage: 2 consecutive heavies
 *   overcome natural stance regen to break 55 stance and open the existing stagger/stomp
 *   window. The 8-cycle parry-kick-stomp route is intact.
 */
// Corridor mode applies a shared 0.8x healthDamage multiplier to base values:
// 5 -> 4 fist, 10 -> 8 kick, 21 -> 17 stomp (25/cycle x 8 = 200 HP),
// 34 -> 27 unblocked hit, ceil(27 * 0.78) = 22 normal block, ceil(27 * 0.07) = 2 parry chip.
export const UNARMED_TUNING = {
  fistDamage: 5,
  fistStance: 6,
  kickDamage: 10,
  stompDamage: 21,
  blockChipRatio: 0.78,
  parryChipRatio: 0.07,
  noPunchInterrupt: true,
  /** Opt-in readable grab tell for the unarmed drill only (base grab is 680ms). */
  grabWindupMs: 1200,
  lightStaminaCost: 22,
  lightWindupMs: 90,
  lightRecoveryMs: 420,
  feintChance: 0.6,
  heavyStaminaCost: 34,
  heavyFullStaminaCost: 48,
  heavyDamage: 7,
  heavyStance: 32,
  heavyWindupMs: 130,
  heavyRecoveryMs: 620,
} as const;

export const UNARMED_DISPLAY = {
  fistDamage: 4,
  kickDamage: 8,
  stompDamage: 17,
  hitDamage: 27,
  blockChip: 22,
  parryChip: 2,
  heavyDamage: 6,
  heavyStance: 32,
} as const;

export const UNARMED_ENEMY_SPEC: ArenaEnemySpec = {
  ...ACTION_MELEE_SINGLE_WAVE.enemies[0].spec,
  name: '持斧感染者',
  maxHp: 200,
  damage: 34,
  maxStance: 55,
  speed: 0.95,
  parts: [...ACTION_MELEE_SINGLE_WAVE.enemies[0].spec.parts, 'hand'],
};

export const unarmedRoom = {
  ...sectorRoom,
  forwardWall: 12,
};

export function unarmedEncounter() {
  const wave: ArenaWaveDef = {
    key: 'sector04_unarmed',
    label: '空手格斗 1v1',
    desc: '纯空手迎战初始持斧者。左键出拳伤害极低，普通格挡仍会重伤；需精防 ≥80% 攻击并衔接 F 追踢与踩踏处决，至多承受 3 次受击。',
    room: 'corridor',
    props: [],
    enemies: [{ spec: UNARMED_ENEMY_SPEC, distance: 3.3 }],
    realtime: {
      meleeBreathMs: 1550,
      throwBreathMs: 4400,
      groupGapMs: 1550,
      unarmed: UNARMED_TUNING,
    },
  };
  return {
    wave,
    room: unarmedRoom,
    loadout: [] as Array<[string, number, number, number?]>,
    firstWeapon: 'unarmed',
  };
}

export function unarmedStats(combat: Pick<FpsArenaEngine, 'stats' | 'hp' | 'outcome' | 'corridor'>) {
  const parries = combat.stats.parries;
  const blocks = combat.stats.blocks;
  const directHits = combat.stats.injuries.filter((i) => i.note === '未防御近战命中').length;
  const grabs = combat.stats.injuries.filter((i) => i.note === '抓抱').length;
  const totalStrikes = parries + blocks + directHits;
  const parryRate = totalStrikes > 0 ? Math.round((parries / totalStrikes) * 100) : 0;
  const cleared = combat.outcome === 'victory' || !!combat.corridor?.cleared;
  return {
    parries,
    blocks,
    directHits,
    grabs,
    totalStrikes,
    parryRate,
    executions: combat.stats.executions,
    hpLeft: Math.max(0, Math.ceil(combat.hp)),
    cleared,
    meetsTarget: cleared && parryRate >= 80 && directHits <= 3,
  };
}
