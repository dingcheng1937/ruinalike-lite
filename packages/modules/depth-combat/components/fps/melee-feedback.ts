import { CORRIDOR_CAMERA_SPEC } from '../../../../combat-space/tactical-projection.ts';
import type { ArenaEnemy, ArenaEvent } from '../../engine/fps-arena-types.ts';
import { deflected } from '../../engine/melee-duel.ts';

type Attack = 'light' | 'thrust';
type Pose = { pose: number; swayAngle: number; stride?: number };
type Frame = Pose & { x: number; y: number; width: number; height: number; crouchDrop?: number };
export type TrialSwing = {
  tool: 'knife' | 'axe' | 'pipe' | 'fist';
  heavy: boolean;
  impact?: { event: ArenaEvent; direction?: { side: number; drop: number } };
  frames: readonly (Frame & { enemy: { uid: string } })[];
};
export type StrikeMark = {
  tool: TrialSwing['tool'] | 'wood' | 'wall';
  age: number;
  heavy: boolean;
  origin?: { x: number; y: number };
};

// Hold the player's picture at contact, then finish on the original recovery
// tick. This never extends a guard lock, a buffered input or an enemy action.
export function contactTiming(age: number, recovery: number, stop: number, current: boolean) {
  const live = current && age < recovery;
  const hold = Math.min(recovery * .3, stop);
  const hand = Math.min(1, Math.max(0, (age - hold) / Math.max(1, recovery - hold)));
  return { live, hold, hand, stopMs: live ? Math.max(0, hold - age) : 0 };
}

// Visual time only. Guard input, attack windows and simulation always use the arena clock.
export class MeleeFeedback {
  weaponMs = 0;
  queued?: Attack;
  readonly reactions = new Map<string, {
    ms: number; strikeMs?: number; headStrike?: boolean; pose?: Pose; frame?: Frame;
  }>();
  readonly wounds = new Map<string, StrikeMark>();
  readonly fragments: (StrikeMark & { angle: number })[] = [];

  contact(events: readonly ArenaEvent[], reduced: boolean,
    enemies: readonly (Pick<ArenaEnemy, 'uid' | 'recentHitPart'> & { chargeMs?: number })[] = [], swing?: TrialSwing,
    parryStopMs = 110) {
    for (const ev of events) {
      const parry = ev.kind === 'parry' && ev.hitSource !== 'axe';
      const ms = parry ? parryStopMs : ev.meleeStopMs;
      if (!ms) continue;
      if (deflected(ev.duelHit)) {
        // The attacker rebounds. The defender neither bleeds nor freezes on
        // the previous cel while the grab or return cut starts.
        if (!reduced) this.weaponMs = Math.max(this.weaponMs, ms);
        continue;
      }
      if (swing && ev.isQuickKnife) {
        if (ev.enemyUid && swing.tool !== 'fist') {
          const origin = ev.wx !== undefined && ev.wy !== undefined ? { x: ev.wx, y: ev.wy } : undefined;
          this.wounds.set(ev.enemyUid, { tool: swing.tool, heavy: swing.heavy, age: 0, origin });
        } else if (ev.meleeObstacle) {
          const { material, angle } = ev.meleeObstacle;
          this.fragments.push({ tool: material, angle, heavy: swing.heavy, age: 0 });
        }
      }
      if (reduced) continue;
      if (!parry) this.weaponMs = Math.max(this.weaponMs, ms);
      if (ev.enemyUid) {
        const target = enemies.find(e => e.uid === ev.enemyUid);
        // A light stab can land without stopping the incoming axe. Keep its
        // tell and glint in sync with the live contact tick.
        if (ev.duelHit && target?.chargeMs) continue;
        const strikeMs = ev.kind === 'hit' && ev.isQuickKnife ? ms : undefined;
        // Only the primary strike updates recentHitPart. Secondary targets can
        // still carry an old headshot from a previous attack.
        const headStrike = !!strikeMs && ev === events[0] && target?.recentHitPart === 'head';
        // Keep contact on the visible pose even if the hit just interrupted a wind-up.
        const frame = swing?.frames.find(l => l.enemy.uid === ev.enemyUid);
        this.reactions.set(ev.enemyUid, { ms, strikeMs, headStrike, frame });
      }
    }
  }

  cancel() {
    this.weaponMs = 0;
    this.queued = undefined;
  }

  reset() {
    this.cancel();
    this.reactions.clear();
    this.wounds.clear();
    this.fragments.length = 0;
  }

  advance(ms: number) {
    const free = Math.max(0, ms - this.weaponMs);
    this.weaponMs = Math.max(0, this.weaponMs - ms);
    for (const [id, held] of this.reactions) {
      held.ms -= ms;
      if (held.ms <= 0) this.reactions.delete(id);
    }
    for (const [id, mark] of this.wounds) {
      mark.age += ms;
      if (mark.age >= 280) this.wounds.delete(id);
    }
    for (let i = this.fragments.length - 1; i >= 0; i--) {
      if ((this.fragments[i].age += ms) >= 190) this.fragments.splice(i, 1);
    }
    return free;
  }
}

const camera = CORRIDOR_CAMERA_SPEC.impact;

// Continuous value noise, independent of frame rate and the combat RNG.
function noise(phase: number) {
  const i = Math.floor(phase);
  const t = phase - i;
  const sample = (n: number) => {
    const v = Math.sin(n * 47.117 + 19.37) * 43758.5453;
    return 2 * (v - Math.floor(v)) - 1;
  };
  return sample(i) + (sample(i + 1) - sample(i)) * t * t * (3 - 2 * t);
}

export class ImpactCamera {
  trauma = 0;
  private jolt?: { time: number; force: number; side: number; drop: number; directional?: boolean; guard?: boolean };

  reset() {
    this.trauma = 0;
    this.jolt = undefined;
  }

  contact(events: readonly ArenaEvent[], swing?: TrialSwing, directional = false) {
    if (swing && events.some(e => e.meleeStopMs || e.barrelImpact)) {
      // One impulse per swing, regardless of the number of bodies or crates.
      const solid = !events.some(e => e.enemyUid && !deflected(e.duelHit));
      const { tool, heavy } = swing;
      const force = solid ? .5 : tool === 'fist' ? .32 : tool === 'knife' ? .62 : tool === 'pipe' ? .82 : 1;
      this.jolt = {
        time: 0, force: force * (heavy ? 1.26 : 1), directional,
        side: swing.impact?.direction?.side ?? (solid ? -1 : 1) * (tool === 'knife' ? .52 : -1),
        drop: swing.impact?.direction?.drop ??
          (heavy && events.some(e => e.barrelImpact) ? 1.35 : tool === 'pipe' ? .24 : tool === 'axe' ? 1 : -.75),
      };
      this.trauma = Math.max(this.trauma, solid ? .25 : force * .55);
      return;
    }
    if (directional) {
      // The initial guard request also emits a block event. Recoil requires actual contact.
      const event = events.find(e => e.kind === 'hurt') ?? events.find(e =>
        e.enemyUid && (e.kind === 'block' || e.kind === 'parry'));
      if (event) {
        const guard = event.kind !== 'hurt';
        const side = event.laneSide === 'left' ? 1 : event.laneSide === 'right' ? -1 : 0;
        this.jolt = { directional, guard, time: 0, side: guard ? 0 : side, drop: guard ? .38 : -.85,
          force: guard ? .6 : event.hitSource === 'heavy' ? 1.4 : 1 };
        this.trauma = guard ? .32 : .65;
      }
      return;
    }
    let impulse = 0;
    for (const e of events) {
      if (
        e.kind === 'parry' ||
        (e.hitSource === 'heavy' && (e.kind === 'hurt' || e.kind === 'block')) ||
        (e.meleeStopMs ?? 0) >= 90 ||
        e.isProneFinish
      )
        impulse = camera.heavy;
      else if (
        e.meleeStopMs ||
        e.kind === 'hurt' ||
        (e.hitSource === 'slash' && e.kind === 'block')
      )
        impulse = Math.max(impulse, camera.light);
    }
    this.trauma = Math.min(1, this.trauma + impulse);
  }

  step(dt: number, nowMs: number, disabled: boolean, strength: number = camera.strength) {
    if (disabled) this.reset();
    this.trauma = Math.max(0, this.trauma - dt * camera.decayPerSecond);
    const k = this.trauma ** 2 * Math.max(0, Math.min(1, strength));
    const phase = nowMs * 0.019;
    const jolt = this.jolt;
    if (!jolt && !k) return { yaw: 0, pitch: 0, roll: 0 };
    const t = jolt ? Math.min(1, (jolt.time += dt) / (jolt.guard ? .085 : .16)) : 1;
    if (jolt?.directional && t >= 1) this.reset();
    if (t >= 1) this.jolt = undefined;
    const pulse = jolt ? jolt.force * Math.sin(3 * Math.PI * t) * (1 - t) ** 2 * strength : 0;
    const side = pulse * (jolt?.side ?? 0);
    const shake = jolt?.directional ? 0 : k;
    return {
      yaw: shake * noise(phase) * 2.3 + side * 2.4,
      pitch: shake * noise(phase + 34) * 2.8 + pulse * (jolt?.drop ?? 0) * 2.3,
      roll: shake * noise(phase + 68) * camera.maxRollDeg + side * 1.25,
    };
  }
}
