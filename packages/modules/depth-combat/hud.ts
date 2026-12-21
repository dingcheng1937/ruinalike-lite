import type { ActionFight } from './engine/action.ts';
import type { Part } from './engine/track.ts';

export const hudLimits = { enemies: 3, parts: 5, cols: 7, rows: 5, slots: 6 } as const;
export type HudIntent =
  | { type: 'point'; enemy: string }
  | { type: 'aim'; enemy: string; part: Part }
  | { type: 'execute' | 'intel'; enemy: string }
  | { type: 'slot'; index: number }
  | { type: 'bind'; index: number; uid: string }
  | { type: 'blade'; uid: string }
  | { type: 'cancel' | 'pause' | 'guard' | 'withdraw' | 'release' };
type Immutable<T> = { readonly [K in keyof T]: Immutable<T[K]> };
export type HudSnapshot = Immutable<ReturnType<typeof snapshot>>;

// Copy every nested value. No engine instances or catalog references cross the boundary.
export function snapshot(f: ActionFight, selected: string, name: (id: string) => string) {
  const active = f.guns.find((g) => g.active);
  const live = !f.paused && !f.outcome;
  const { cols, rows } = f.board;
  return {
    version: '0.1' as const,
    time: f.time,
    paused: f.paused,
    outcome: f.outcome,
    selected,
    hp: f.hp,
    maxHp: f.maxHp,
    stamina: f.stamina,
    maxStamina: f.rules.stamina,
    blade: f.blade,
    knife: f.knife,
    used: f.used,
    capacity: f.cap,
    guardCost: f.tuning.guardCost,
    backing: f.backing,
    chaseDelay: f.chaseDelay,
    enraged: f.enraged,
    rageRecovery: f.rageRecovery,
    guardRemaining: Math.max(0, f.guardUntil - f.time),
    guardRecovery: Math.max(0, Math.max(f.nextGuard, f.bladeUntil) - f.time),
    canGuard: live && f.time >= Math.max(f.bladeUntil, f.nextGuard),
    canWithdraw: live && f.canLeave,
    withdrawing: !!f.fleeing,
    retreat: f.retreat,
    exit: f.tuning.exit,
    preselected: f.preselected && { ...f.preselected },
    weapon: active && {
      uid: active.uid,
      name: name(active.uid),
      ammo: active.ammo ? f.ammo[active.ammo] : null,
      draw: active.delay,
      cooldown: active.cooldown,
      remaining: Math.max(0, active.cooldown - active.progress),
      status: active.status,
      cores: f.neighbors(active.uid).map((i) => ({
        uid: i.uid,
        name: name(i.uid),
        triggered: f.time - (f.triggeredAt.get(i.uid) ?? -1000) < 600,
        remaining: Math.max(0, (f.cores.get(i.uid)?.ready ?? 0) - f.time),
      })),
    },
    slots: f.slots.map((uid) => ({
      uid,
      name: name(uid),
      disabled: !uid || f.consumed.includes(uid),
    })),
    board: {
      cols,
      rows,
      items: f.board.placed.map((i) => ({
        uid: i.uid,
        name: name(i.uid),
        cells: f.board.cells(i).map(({ x, y }) => ({ x, y })),
        consumed: f.consumed.includes(i.uid),
        durability: f.durability[i.uid] as number | undefined,
        bindable: f.bindable.some((x) => x.uid === i.uid),
      })),
    },
    enemies: f.living.map((e) => ({
      uid: e.uid,
      name: f.unknown(e) ? '未知' : e.spec.name,
      hp: e.hp,
      maxHp: e.spec.hp,
      distance: e.distance,
      down: e.down,
      ranged: e.spec.ranged,
      pursuing: f.pursuit.has(e.uid),
      defended: f.defended.has(e.uid),
      charge: e.charge,
      perfectMs: f.perfectWindow(e),
      yellow: f.yellow(e),
      windup: f.windup(e),
      executable: f.executionTarget(e.uid) === e,
      parts: f.known(e).map(({ part, x, y }) => ({ part, x, y })),
    })),
    strikes: f.strikes.map((s) => ({ ...s, effects: [...s.effects] })),
  };
}
