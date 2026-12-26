import { CORRIDOR_CAMERA_SPEC } from '../../../../combat-space/tactical-projection.ts';
import type { ArenaEnemy, ArenaEvent } from '../../engine/fps-arena-types.ts';

type Attack = 'light' | 'thrust';
type Pose = { pose: number; swayAngle: number; stride?: number };

// Visual time only. Guard input, attack windows and simulation always use the arena clock.
export class MeleeFeedback {
  weaponMs = 0;
  queued?: Attack;
  readonly reactions = new Map<string, { ms: number; strikeMs?: number; headStrike?: boolean; pose?: Pose }>();

  contact(events: readonly ArenaEvent[], reduced: boolean,
    enemies: readonly Pick<ArenaEnemy, 'uid' | 'recentHitPart'>[] = []) {
    if (reduced) return;
    for (const ev of events) {
      const parry = ev.kind === 'parry' && ev.hitSource !== 'axe';
      const ms = parry ? 110 : ev.meleeStopMs;
      if (!ms) continue;
      if (!parry) this.weaponMs = Math.max(this.weaponMs, ms);
      if (ev.enemyUid) {
        const strikeMs = ev.kind === 'hit' && ev.isQuickKnife ? ms : undefined;
        // Only the primary strike updates recentHitPart. Secondary targets can
        // still carry an old headshot from a previous attack.
        const headStrike = !!strikeMs && ev === events[0] &&
          enemies.find(e => e.uid === ev.enemyUid)?.recentHitPart === 'head';
        this.reactions.set(ev.enemyUid, { ms, strikeMs, headStrike });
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
  }

  advance(ms: number) {
    const free = Math.max(0, ms - this.weaponMs);
    this.weaponMs = Math.max(0, this.weaponMs - ms);
    for (const [id, held] of this.reactions) {
      held.ms -= ms;
      if (held.ms <= 0) this.reactions.delete(id);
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
  contact(events: readonly ArenaEvent[]) {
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
    this.trauma = disabled ? 0 : Math.max(0, this.trauma - dt * camera.decayPerSecond);
    const k = this.trauma ** 2 * Math.max(0, Math.min(1, strength));
    const phase = nowMs * 0.019;
    if (!k) return { yaw: 0, pitch: 0, roll: 0 };
    return {
      yaw: k * noise(phase) * 2.3,
      pitch: k * noise(phase + 34) * 2.8,
      roll: k * noise(phase + 68) * camera.maxRollDeg,
    };
  }
}
