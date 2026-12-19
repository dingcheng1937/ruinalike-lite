import type { DepthEncounterDef, TrackRules } from '../../../schema/combat.ts';
import type { PersistedEnemySnapshot } from './combat-types.ts';

export const labels = { head: '头', body: '躯干', legs: '腿', hand: '持械手' };
export type Part = keyof typeof labels;
export interface Order { enemy: string; part: Part }
export interface Grip {
  uid: string;
  name: string;
  order?: Order;
  cooldown: number;
  range: number;
  damage: number;
  progress: number;
  active: boolean;
  shots: number;
  delay: number;
  status: string;
}
export function spawn(enc: DepthEncounterDef, saved?: PersistedEnemySnapshot[] | null) {
  return enc.wave.flatMap((unit, index) => {
    const uid = 'E' + (index + 1);
    const prev = saved?.find(e => e.uid === uid);
    if (saved && !prev) return [];
    const spec = enc.track!.enemies[unit.archetypeId];
    return [{uid, unit, spec, index, distance: unit.distance ?? unit.depth / 10,
      hp: prev?.hp ?? spec.hp, stance: spec.stance, slow: 0, down: 0, rest: 0, charge: 0}];
  });
}
export type Foe = ReturnType<typeof spawn>[number];

export class Track {
  rules: TrackRules;
  foes: Foe[];
  guns: Grip[];
  focus: Order;
  hp = 100;
  maxHp = 100;
  time = 0;
  carry = 0;
  paused = true;
  started = false;
  fleeing = 0;
  outcome?: 'defeated' | 'victory' | 'evacuated';
  interrupts = 0;
  knees = 0;
  damageTaken = 0;
  history: string[] = [];
  constructor(enc: DepthEncounterDef, guns: Grip[], saved?: PersistedEnemySnapshot[] | null) {
    this.rules = enc.track!;
    this.foes = spawn(enc, saved);
    this.guns = guns;
    this.focus = { enemy: this.living[0]?.uid ?? '', part: 'body' };
  }
  get living() {
    return this.foes.filter(e => e.hp > 0).sort((a,b) => a.distance-b.distance || a.index-b.index);
  }
  log(message: string) {
    this.history.unshift((this.time/1000).toFixed(2) + '  ' + message);
    if (this.history.length > 300) this.history.pop();
  }
  aim(enemy: string, part: Part, uid?: string) {
    const foe = this.foes.find(e => e.uid === enemy && e.hp);
    if (!foe || (part === 'hand' && !foe.spec.ranged) || this.outcome) return;
    const gun = this.guns.find(g => g.uid === uid);
    if (gun) gun.order = { enemy, part };
    else this.focus = { enemy, part };
    this.log((gun ? gun.name+' '+(this.guns.indexOf(gun)+1) : '集火') + ' → ' + enemy + ' · ' + labels[part]);
  }
  rally() {
    for (const g of this.guns) g.order = undefined;
    this.log('全员集火');
  }
  toggle() {
    if (this.outcome) return;
    this.paused = !this.paused;
    this.log(!this.started?'开始交战':this.paused?'战术暂停':'继续交战');
    this.started = true;
  }
  withdraw() {
    if (!this.fleeing && !this.outcome) {
      this.fleeing = 3000;
      this.log('撤离倒计时');
    }
  }
  removeDead() {
    const living = this.living;
    if (!living.length) { this.outcome = 'victory'; return; }
    if (!living.some(e => e.uid === this.focus.enemy)) {
      this.focus = { enemy: living[0].uid, part: 'body' };
    }
    for (const g of this.guns) {
      if (g.order && !living.some(e => e.uid === g.order?.enemy)) g.order = undefined;
    }
  }
  push(e: Foe, meters: number) {
    e.distance += meters;
    if (e.distance > e.spec.range) e.charge = 0;
  }
  hit(g: Grip, e: Foe, part: Part) {
    const p = this.rules.parts;
    let damage = g.damage;
    let stagger = 10;
    if (part === 'legs') {
      damage *= 0.5;
      stagger = 20;
      e.slow = p.slowMs;
    } else if (part === 'head') {
      damage *= e.distance <= p.headRange ? p.near : p.far;
      stagger = 5;
    } else if (part === 'hand') {
      damage = p.handDamage;
      stagger = 0;
      if (e.charge > 0) {
        e.charge = 0;
        e.rest = e.spec.rest;
        this.interrupts++;
        this.log(e.uid + ' 飞斧中断');
      }
    }
    e.hp = Math.max(0, e.hp - Math.floor(damage));
    this.log(g.name + ' → ' + e.uid + labels[part] + ' −' + Math.floor(damage));
    if (!e.hp) return this.removeDead();
    if (!e.down) {
      e.stance = Math.max(0, e.stance - stagger);
      if (!e.stance) {
        e.down = p.kneeMs;
        e.rest = e.charge = 0;
        this.knees++;
        this.log(e.uid + ' 跪倒');
      }
    }
  }
  advanceEnemy(e: Foe) {
    if (!e.hp) return;
    const s = e.spec;
    const speed = s.speed * (e.slow ? 1-this.rules.parts.legSlow : 1);
    e.slow = Math.max(0,e.slow-10);
    if (e.down) {
      e.down = Math.max(0,e.down-10);
      if (!e.down) e.stance = s.stance;
    } else if (e.rest) e.rest = Math.max(0,e.rest-10);
    else if (e.distance > s.range) {
      e.distance = Math.max(s.range, Math.round((e.distance-speed/100)*1e6)/1e6);
    } else if ((e.charge += 10) >= s.windup) {
      e.charge = 0;
      e.rest = s.rest;
      this.damageTaken += Math.min(this.hp,s.damage);
      this.hp = Math.max(0,this.hp-s.damage);
      this.log(e.uid + (s.ranged ? ' 飞斧' : ' 扑击') + ' −' + s.damage);
      if (!this.hp) this.outcome = 'defeated';
    }
  }
  tickPlayer() {}
  prepareShot(_gun: Grip) { return true; }
  tickGun(g: Grip) {
    if (!g.active || this.fleeing) return;
    if (g.delay > 0) { g.delay -= 10; g.status = '换握'; return; }
    g.progress = Math.min(g.progress + 10, g.cooldown);
    g.status = '充能';
    if (g.progress < g.cooldown) return;
    const order = g.order ?? this.focus;
    const e = this.foes.find(f => f.uid === order.enemy && f.hp);
    if (!e || e.distance > g.range) { g.status = '等接近'; return; }
    if (!this.prepareShot(g)) return;
    g.shots++;
    g.progress = 0;
    this.hit(g,e,order.part);
  }
  // Fixed 10 ms ticks keep the same order for browser frames and scripted runs.
  advance(ms: number) {
    if (this.paused || this.outcome || !Number.isFinite(ms) || ms <= 0) return;
    this.carry += ms;
    while (this.carry >= 10 && !this.outcome) {
      this.carry -= 10;
      this.time += 10;
      for (const e of this.foes) {
        this.advanceEnemy(e);
        if (this.outcome) return;
      }
      this.tickPlayer();
      if (this.outcome) return;
      if (this.fleeing && (this.fleeing -= 10) <= 0) { this.outcome = 'evacuated'; return; }
      for (const g of this.guns) {
        this.tickGun(g);
        if (this.outcome) return;
      }
    }
  }
}
