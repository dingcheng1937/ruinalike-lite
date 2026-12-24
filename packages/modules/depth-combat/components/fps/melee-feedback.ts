import type { ArenaEvent } from '../../engine/fps-arena-types.ts';

type Attack = 'light' | 'thrust';
type Pose = { pose:number; swayAngle:number; stride?:number };

// Visual time only. Guard input, attack windows and simulation always use the arena clock.
export class MeleeFeedback {
  weaponMs = 0;
  queued?: Attack;
  readonly reactions = new Map<string,{ ms:number; pose?:Pose }>();

  contact(events:readonly ArenaEvent[], reduced:boolean) {
    if (reduced) return;
    for (const ev of events) {
      const parry = ev.kind === 'parry' && ev.hitSource !== 'axe';
      const ms = parry ? 110 : ev.meleeStopMs;
      if (!ms) continue;
      if (!parry) this.weaponMs = Math.max(this.weaponMs,ms);
      if (ev.enemyUid) this.reactions.set(ev.enemyUid,{ms});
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

  advance(ms:number) {
    const free = Math.max(0,ms-this.weaponMs);
    this.weaponMs = Math.max(0,this.weaponMs-ms);
    for (const [id,held] of this.reactions) {
      held.ms -= ms;
      if (held.ms <= 0) this.reactions.delete(id);
    }
    return free;
  }
}
