import type { ActivePlayerAction } from '../../engine/action-state-machine.ts';
import { FIXED_STEP_MS } from '../../engine/combat-clock.ts';
import type { ArenaEvent, FpsArenaEngine } from '../../engine/fps-arena-engine.ts';
import { CORRIDOR_CAMERA_SPEC } from '../../../../combat-space/tactical-projection.ts';

// The order is also the preset ladder. A switch only changes its own bit.
export const BARREL_LAYERS = [
  ['power', '威力数字'], ['flash', '桶身闪白'], ['recoil', '受力偏转'], ['sound', '木质撞击声'],
  ['trail', '挥击拖影'], ['chips', '木屑飞溅'], ['wave', '冲击波与闪光'], ['stop', '命中顿帧'],
  ['camera', '方向震动'], ['split', '满蓄碎桶'],
] as const;

type Layer = typeof BARREL_LAYERS[number][0];
const preset = (level: number) => (1 << level) - 1;
const enabled = (mask: number, i: number) => !!(mask & (1 << i));
const bits = Object.fromEntries(BARREL_LAYERS.map(([id], i) => [id, 1 << i])) as Record<Layer, number>;

interface Swing {
  id: number;
  mask: number;
  charging: boolean;
}

export interface BarrelStrike {
  id: number;
  mask: number;
  at: number;
  recovery: number;
  heavy: boolean;
  charge: number;
  hit?: NonNullable<ArenaEvent['barrelImpact']> & { u: number; v: number };
  audio: boolean;
}

// Spatial feedback belongs to the cover, not to a crosshair that moves after impact.
export function barrelSurface(a: FpsArenaEngine, hit?: ArenaEvent['barrelImpact']) {
  const p = a.corridor;
  const box = hit && p?.yard?.barrels.get(hit.bay)?.box;
  if (!p || !hit || !box) return;
  const dx = box.x - p.x, dz = box.z - p.z;
  const distance = Math.max(.01, Math.hypot(dx, dz));
  const side = ((hit.x - box.x) * dz - (hit.z - box.z) * dx) / distance;
  const eye = CORRIDOR_CAMERA_SPEC.eyeY - .47 * (a.tactical?.crouchProgress ?? 0);
  const lift = eye + distance * Math.tan(p.pitch * Math.PI / 180);
  return { ...hit, u: Math.max(-.84, Math.min(.84, side / box.half)), v: Math.max(.16, Math.min(.92, lift / box.height)) };
}

export function barrelFrame(last: BarrelStrike | undefined, now: number, reduced: boolean, current = true) {
  if (!last) return;
  const age = Math.max(0, now - last.at);
  const live = current && age < last.recovery;
  const on = (name: Layer) => !!last.hit && !!(last.mask & bits[name]);
  const split = on('split') && last.heavy && last.charge === 1;
  // Only stretch the displayed recovery. Keep all world effects on arena time.
  const hold = on('stop') ? Math.min(last.recovery * .3, split ? 112 : last.heavy ? 86 : 44) : 0;
  const hand = Math.min(1, Math.max(0, (age - hold) / (last.recovery - hold)));
  const stopMs = live ? Math.max(0, hold - age) : 0;
  const splitMs = last.recovery - 65;
  return {
    ...last, age, hand, stopMs,
    power: on('power') && age < 470,
    flash: on('flash') && age < 50,
    recoil: on('recoil') && !reduced && age < 280,
    chips: on('chips') && !reduced && age < (last.heavy ? 440 : 340),
    wave: on('wave') && age < (last.heavy ? 218 : 160),
    camera: on('camera') && !reduced && age < 160,
    trail: !!(last.mask & bits.trail) && !reduced && live && age < hold + (last.heavy ? 152 : 112),
    split: live && split && age < splitMs,
    splitProgress: Math.min(1, age / Math.max(1, splitMs)),
  };
}
export type BarrelFrame = NonNullable<ReturnType<typeof barrelFrame>>;

export class BarrelLab {
  level = 0;
  mask = 0;
  open = false;
  cursor = 0;
  private swing?: Swing;
  last?: BarrelStrike;
  count = 0;

  get pending() { return !!this.swing && this.swing.mask !== this.mask; }

  reset() {
    this.last = this.swing = undefined;
    this.count = 0;
  }

  settings() {
    return {
      level: this.level, mask: this.mask, open: this.open, cursor: this.cursor,
      custom: this.mask !== preset(this.level),
      checks: BARREL_LAYERS.map((_, i) => enabled(this.mask, i)),
    };
  }

  key(code: string) {
    const n = BARREL_LAYERS.length;
    if (code === 'KeyH') this.open = !this.open;
    else if (this.open && (code === 'ArrowUp' || code === 'ArrowDown')) {
      this.cursor = (this.cursor + (code === 'ArrowUp' ? -1 : 1) + n) % n;
    } else if (this.open && (code === 'Enter' || code === 'NumpadEnter')) {
      this.mask ^= 1 << this.cursor;
    } else {
      const next = code === 'Home' ? 0 : code === 'End' ? n : code === 'BracketLeft' ? this.level - 1
        : code === 'BracketRight' ? this.level + 1 : undefined;
      if (next === undefined) return false;
      this.level = Math.max(0, Math.min(n, next));
      this.mask = preset(this.level);
      this.cursor = Math.max(0, this.level - 1);
    }
    return true;
  }

  // A charged release receives a new actionId. It still belongs to the press
  // that started the charge. Buffered inputs acquire a preset only on wind-up.
  track(a: FpsArenaEngine) {
    const action = a.playerAction.active;
    if (action?.kind !== 'melee') this.swing = undefined;
    else if (action.actionId !== this.swing?.id) {
      const charging = a.playerAction.phase === 'melee_charge';
      const mask = !charging && action.swingKind === 'thrust' && this.swing?.charging ? this.swing.mask : this.mask;
      this.swing = { id: action.actionId, mask, charging };
    }
    return this.swing?.mask ?? this.mask;
  }

  settle(a: FpsArenaEngine, action: ActivePlayerAction, events: readonly ArenaEvent[], audible: boolean) {
    if (this.last?.id === action.actionId) return;
    const mask = this.track(a);
    const hit = barrelSurface(a, events.find(e => e.barrelImpact)?.barrelImpact);
    this.count++;
    this.last = {
      // The settlement callback runs just before the arena advances this tick.
      id: action.actionId, at: a.elapsedMs + FIXED_STEP_MS, mask, hit,
      heavy: action.swingKind === 'thrust', charge: action.chargePower ?? 0,
      recovery: action.recoveryTotalMs, audio: !!hit && audible && !!(mask & bits.sound),
    };
    return this.last;
  }

  frame(a: FpsArenaEngine, reduced: boolean) {
    // Guard can legitimately cancel open recovery. Restore the target before
    // a follow-up, while particles from the previous strike continue to age.
    return barrelFrame(this.last, a.elapsedMs, reduced, this.last?.id === a.playerAction.active?.actionId);
  }

  snapshot(a: FpsArenaEngine, reduced: boolean) {
    return { ...this.settings(), count: this.count, activeMask: this.swing?.mask, pending: this.pending,
      reduced, strike: this.frame(a, reduced) };
  }
}
