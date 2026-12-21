import type { DepthEncounterDef, TrackRules } from '../../../schema/combat.ts';
import type { PersistedEnemySnapshot } from './combat-types.ts';

export const labels = {
  head: '头',
  body: '躯干',
  legs: '腿',
  hand: '持械手',
  weak: '隐弱',
  shell: '未知躯壳',
};
export type Part = keyof typeof labels;
export interface Order {
  enemy: string;
  part: Part;
}
export interface Grip {
  uid: string;
  name: string;
  order?: Order;
  once?: Order;
  auto?: boolean;
  grade?: number;
  ammoGrade?: number;
  intercept?: string;
  waiting?: boolean;
  cooldown: number;
  range: number;
  damage: number;
  side?: number;
  progress: number;
  active: boolean;
  kind?: 'knife' | 'shot' | 'spread';
  shots: number;
  delay: number;
  status: string;
}
export function spawn(enc: DepthEncounterDef, saved?: PersistedEnemySnapshot[] | null) {
  return enc.wave.flatMap((unit, index) => {
    const uid = 'E' + (index + 1);
    const prev = saved?.find((e) => e.uid === uid);
    if (saved && !prev) return [];
    const spec = enc.track!.enemies[unit.archetypeId];
    return [
      {
        uid,
        unit,
        spec,
        index,
        distance: unit.distance ?? unit.depth / 10,
        hp: prev?.hp ?? spec.hp,
        stance: spec.stance,
        slow: 0,
        down: 0,
        rest: 0,
        charge: 0,
      },
    ];
  });
}
export type Foe = ReturnType<typeof spawn>[number];

export function describe(s: Omit<Strike, 'seq' | 'time'>) {
  const who =
    s.kind === 'hurt'
      ? s.enemy + s.source + ' → 你'
      : s.source + ' → ' + s.enemy + (s.part ? labels[s.part] : '');
  return (
    who +
    ' −' +
    s.hp +
    '（余 ' +
    s.left +
    '）' +
    (s.stance ? ' 架势 −' + s.stance : '') +
    ' ' +
    s.effects.join(' ')
  );
}
export interface Strike {
  seq: number;
  time: number;
  enemy: string;
  source: string;
  side?: number;
  weapon?: string;
  part?: Part;
  kind: 'shot' | 'spread' | 'knife' | 'kick' | 'hurt';
  hp: number;
  stance: number;
  left: number;
  effects: string[];
  calculation?: string;
  feedback?: string;
  grade?: number;
}
export class Track {
  strikes: Strike[] = [];
  private sequence = 0;
  lessons = new Set<string>();
  teaching = false;
  known(e: Foe): { part: Part; x: number; y: number; lesson?: string }[] {
    const anatomy =
      e.spec.anatomy ??
      (['body', 'legs', 'head', 'hand'] as Part[]).map((part) => ({
        part,
        x: 0.5,
        y: 0.4,
        lesson: undefined,
      }));
    return anatomy.filter(
      (a) =>
        (a.part !== 'hand' || e.spec.ranged) &&
        (!this.teaching || !a.lesson || this.lessons.has(e.unit.archetypeId + '/' + a.lesson)),
    );
  }
  learn(e: Foe, lesson: string) {
    if (e.spec.anatomy?.some((a) => a.lesson === lesson))
      this.lessons.add(e.unit.archetypeId + '/' + lesson);
  }
  resetKnowledge(teaching: boolean) {
    this.teaching = teaching;
    this.lessons.clear();
    for (const g of this.guns) g.intercept = undefined;
    const valid = (o: Order) =>
      this.living.some((e) => e.uid === o.enemy && this.known(e).some((a) => a.part === o.part));
    if (!valid(this.focus)) this.focus.part = 'body';
    for (const g of this.guns) if (g.order && !valid(g.order)) g.order = undefined;
    this.history = [];
    this.strikes = this.strikes.filter(
      (s) =>
        !s.part ||
        this.foes.some((e) => e.uid === s.enemy && this.known(e).some((a) => a.part === s.part)),
    );
  }
  record(event: Omit<Strike, 'seq' | 'time'>) {
    this.strikes.unshift({ ...event, seq: ++this.sequence, time: this.time });
    if (this.strikes.length > 150) this.strikes.pop();
    this.log(describe(event));
  }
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
    return this.foes
      .filter((e) => e.hp > 0)
      .sort((a, b) => a.distance - b.distance || a.index - b.index);
  }
  log(message: string) {
    this.history.unshift((this.time / 1000).toFixed(2) + '  ' + message);
    if (this.history.length > 300) this.history.pop();
  }
  eta(g: Grip) {
    return Math.max(10, g.cooldown - g.progress) + g.delay;
  }
  blockReason(g: Grip, e: Foe): string {
    if (!e.hp || !e.charge || !e.spec.ranged || !this.known(e).some((a) => a.part === 'hand'))
      return '不可打断';
    if (this.outcome || this.fleeing) return '停火';
    if (g.waiting) return '待选敌';
    if (!g.active) return '未握持';
    if (e.distance > g.range) return '超距';
    if (this.eta(g) >= e.spec.windup - e.charge) return '敌先结算';
    return '';
  }
  intercept(e: Foe, g: Grip) {
    if (!this.guns.includes(g) || !this.foes.includes(e) || this.blockReason(g, e)) return;
    for (const other of this.guns) if (other.intercept === e.uid) other.intercept = undefined;
    g.intercept = e.uid;
    this.log('#' + (this.guns.indexOf(g) + 1) + ' 下一发打断 ' + e.uid + ' · 随后归队');
  }
  current(g: Grip): Order {
    return g.intercept ? { enemy: g.intercept, part: 'hand' } : (g.order ?? this.focus);
  }
  aim(enemy: string, part: Part, uid?: string) {
    const foe = this.foes.find((e) => e.uid === enemy && e.hp);
    if (!foe || !this.known(foe).some((a) => a.part === part) || this.outcome) return;
    const gun = this.guns.find((g) => g.uid === uid);
    if (uid && !gun) return;
    if (gun) {
      gun.waiting = false;
      gun.intercept = undefined;
      gun.order = { enemy, part };
    } else {
      this.focus = { enemy, part };
      for (const g of this.guns) if (g.active && !g.order) g.waiting = false;
    }
    this.log(
      (gun ? gun.name + ' ' + (this.guns.indexOf(gun) + 1) : '集火') +
        ' → ' +
        enemy +
        ' · ' +
        labels[part],
    );
  }
  rally() {
    for (const g of this.guns) {
      g.order = undefined;
      g.intercept = undefined;
    }
    this.log('全员集火');
  }
  toggle() {
    if (this.outcome) return;
    this.paused = !this.paused;
    this.log(!this.started ? '开始交战' : this.paused ? '战术暂停' : '继续交战');
    this.started = true;
  }
  withdraw() {
    if (!this.fleeing && !this.outcome) {
      for (const g of this.guns) g.intercept = undefined;
      this.fleeing = 3000;
      this.log('撤离倒计时');
    }
  }
  removeDead() {
    const living = this.living;
    if (!living.length) {
      this.outcome = 'victory';
      return;
    }
    if (!living.some((e) => e.uid === this.focus.enemy)) {
      this.focus = { enemy: living[0].uid, part: 'body' };
    }
    for (const g of this.guns) {
      if (g.order && !living.some((e) => e.uid === g.order?.enemy)) g.order = undefined;
    }
  }
  push(e: Foe, meters: number) {
    e.distance += meters;
    if (e.distance > e.spec.range) e.charge = 0;
  }
  damageRules(g: Grip, _e: Foe, _part: Part) {
    return {
      factors: undefined as string | undefined,
      base: g.damage,
      handDamage: this.rules.parts.handDamage,
      torsoStance: 10,
      legDamage: 0.5,
      legStance: 20,
      headStance: 5,
    };
  }
  hit(g: Grip, e: Foe, part: Part) {
    const p = this.rules.parts;
    if (!this.known(e).some((a) => a.part === part)) return;
    const before = { hp: e.hp, stance: e.stance };
    const effects: string[] = [];
    const rule = this.damageRules(g, e, part);
    let damage = rule.base;
    let stagger = part === 'shell' ? 0 : rule.torsoStance;
    if (part === 'legs') {
      damage *= rule.legDamage;
      stagger = rule.legStance;
      e.slow = p.slowMs;
      effects.push('减速');
    } else if (part === 'head') {
      damage *= e.distance <= p.headRange ? p.near : p.far;
      stagger = rule.headStance;
    } else if (part === 'hand') {
      damage = rule.handDamage;
      stagger = 0;
      if (e.charge > 0) {
        e.charge = 0;
        e.rest = e.spec.interruptRest ?? e.spec.rest;
        this.interrupts++;
        effects.push('打断');
      }
    }
    e.hp = Math.max(0, e.hp - Math.floor(damage));
    if (e.hp && !e.down) {
      e.stance = Math.max(0, e.stance - stagger);
      if (!e.stance) {
        e.down = p.kneeMs;
        e.rest = e.charge = 0;
        this.knees++;
        effects.push('跪倒');
      }
    }
    if (g.intercept) {
      g.intercept = undefined;
      g.order = undefined;
      effects.push('归队');
    }
    if (g.once) {
      g.once = undefined;
      effects.push('归队');
    }
    this.afterHit(g, e, part, effects, before.hp - e.hp);
    const total = Math.floor(damage);
    const calculation =
      rule.factors &&
      [
        rule.factors,
        damage === total ? '= ' + total : '= ' + Number(damage.toFixed(3)) + ' ↓ ' + total,
        total > before.hp ? '· 剩余生命 ' + before.hp : '',
      ]
        .join(' ')
        .trim();
    this.reportHit(e, before, effects, g, part, calculation);
  }
  afterHit(_g: Grip, _e: Foe, _p: Part, _effects: string[], _damage: number) {}
  reportHit(
    e: Foe,
    before: { hp: number; stance: number },
    effects: string[],
    g?: Grip,
    part?: Part,
    calculation?: string,
  ) {
    if (!e.hp) {
      effects.push('击杀');
      const released = this.guns.flatMap((gun, i) => (gun.order?.enemy === e.uid ? [i + 1] : []));
      const retarget = this.focus.enemy === e.uid;
      this.removeDead();
      if (!this.outcome) {
        if (retarget) effects.push('转火 ' + this.focus.enemy);
        if (released.length) effects.push('#' + released.join('/') + ' 归队');
      }
    }
    this.record({
      enemy: e.uid,
      source: g ? '#' + (this.guns.indexOf(g) + 1) + g.name : '踢击',
      side: g?.side,
      weapon: g?.uid,
      part,
      kind: !g ? 'kick' : (g.kind ?? 'shot'),
      ...(calculation && { calculation }),
      hp: before.hp - e.hp,
      stance: before.stance - e.stance,
      left: e.hp,
      effects,
    });
  }
  absorb(_damage: number) {
    return false;
  }
  windup(e: Foe) {
    return e.spec.windup;
  }
  incoming(_e: Foe, damage: number, effects: string[]) {
    if (this.absorb(damage)) {
      effects.push('护盾挡下重击');
      return 0;
    }
    return damage;
  }
  advanceEnemy(e: Foe) {
    if (!e.hp) return;
    const s = e.spec;
    const speed = s.speed * (e.slow ? 1 - this.rules.parts.legSlow : 1);
    e.slow = Math.max(0, e.slow - 10);
    if (e.down) {
      e.down = Math.max(0, e.down - 10);
      if (!e.down) e.stance = s.stance;
    } else if (e.rest) e.rest = Math.max(0, e.rest - 10);
    else if (!e.charge && e.distance > s.range) {
      e.distance = Math.max(s.range, Math.round((e.distance - speed / 100) * 1e6) / 1e6);
    } else if ((e.charge += 10) >= this.windup(e)) {
      e.charge = 0;
      e.rest = s.rest;
      const effects: string[] = [];
      const loss = Math.min(this.hp, this.incoming(e, s.damage, effects));
      this.damageTaken += loss;
      this.hp -= loss;
      this.record({
        enemy: e.uid,
        source: s.ranged ? '飞斧' : '扑击',
        kind: 'hurt',
        hp: loss,
        stance: 0,
        left: this.hp,
        effects,
      });
      if (!this.hp) this.outcome = 'defeated';
    }
  }
  tickPlayer() {}
  prepareShot(_gun: Grip) {
    return true;
  }
  cooldownStep(_g: Grip) {
    return 10;
  }
  tickGun(g: Grip) {
    if (g.intercept) {
      const target = this.living.find((e) => e.uid === g.intercept);
      if (!target || !target.charge || !g.active || this.fleeing) g.intercept = undefined;
    }
    if (!g.active || this.fleeing || g.waiting) return;
    if (g.delay > 0) {
      g.delay = Math.max(0, g.delay - 10);
      g.status = '换握';
      if (g.delay || g.progress < g.cooldown) return;
    }
    g.progress = Math.min(g.progress + this.cooldownStep(g), g.cooldown);
    g.status = '充能';
    if (g.progress < g.cooldown) return;
    const order = this.current(g);
    const e = this.foes.find((f) => f.uid === order.enemy && f.hp);
    if (!e || e.distance > g.range) {
      g.status = '等接近';
      return;
    }
    if (!this.known(e).some((a) => a.part === order.part)) return;
    if (!this.prepareShot(g)) return;
    g.shots++;
    g.progress = 0;
    this.hit(g, e, order.part);
    for (const other of this.guns)
      if (other.intercept === e.uid && (!e.hp || !e.charge)) other.intercept = undefined;
  }
  // Fixed 10 ms ticks keep the same order for browser frames and scripted runs.
  retreatTick() {
    return this.fleeing && (this.fleeing -= 10) <= 0;
  }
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
      if (this.retreatTick()) {
        this.outcome = 'evacuated';
        return;
      }
      for (const g of this.guns) {
        this.tickGun(g);
        if (this.outcome) return;
      }
    }
  }
}
