import { field, type Field } from '../classic-fps/courses.ts';
import { stepMotion, WALK_SPEED, type Target } from '../classic-fps/motion.ts';
import { blast, cast, direction, melee, type Aim, type Pos } from './strikes.ts';

export const ranges = [
  field('近身练习', 'CONTACT', '短棍点按挥击，动力锯按住切割。试着边退边打。', 12, 14, -3, [
    { x: -3.5, z: 2.4, w: 1.6, d: 2 }, { x: 3, z: 1.4, w: 2, d: 2 },
  ], [[0, -1.5], [-1.9, .35], [1.7, .2], [.4, 3.3]]),
  field('远程靶道', 'BALLISTICS', '点射静靶，比较霰弹远近散布，再用爆破弹预判移动靶。', 16, 24, -9, [
    { x: -5, z: .5, w: 1.8, d: 2 }, { x: 4.9, z: .5, w: 1.8, d: 2 },
  ], [[0, -2], [-2.4, -5], [2.8, -3], [-2, 5], [2, 5], [0, 1.5]]),
  field('混合对抗', 'RESPONSE', '红色预警后撤避近击，横移躲开红弹，击破全部四个对手。', 16, 18, -5, [
    { x: -4.6, z: -1, w: 2, d: 2 }, { x: 4.6, z: -1, w: 2, d: 2 },
  ], [[0, -1], [-2.5, 1.5], [2.8, 4], [-1, 6]]),
];

export const weapons = [
  { name: '短棍', label: '挥击', cycle: .54, tip: '点击挥击 · 出手后 0.15 秒接触' },
  { name: '动力锯', label: '持续', cycle: .105, tip: '按住切割 · 持续贴近目标' },
  { name: '手枪', label: '点射', cycle: .22, tip: '点击点射 · 头部伤害翻倍' },
  { name: '霰弹枪', label: '散布', cycle: .84, tip: '单发 9 颗弹丸 · 靠近提高命中数' },
  { name: '爆破器', label: '弹道', cycle: .96, tip: '预判提前量 · 爆炸半径 3 米' },
];

type Dummy = Target & {
  id: number; hp: number; flash: number; delay: number; windup: number;
  vx: number; vz: number; shot: Pos | null;
};
type Round = { point: Pos; dir: Pos; hostile: boolean; life: number };
type Fx = { point: Pos; kind: 'strike' | 'spark' | 'burst' | 'red'; life: number; duration: number };
const stand = (t: Target, id: number): Dummy => ({
  ...t, id, hp: 100, flash: 0, delay: .7 + id * .42, windup: 0, vx: 0, vz: 0, shot: null,
});
const eye = (p: Aim) => ({ x: p.x, z: p.z, y: 1.56 });
const gap = (p: Target, q: {x: number; z: number}) => Math.hypot(p.x - q.x, p.z - q.z);
const playerDisc = (p: Aim) => ({ x: p.x, z: p.z, radius: .22 });
const unitTo = (a: Pos, b: Pos) => {
  const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z;
  const length = Math.hypot(x, y, z) || 1;
  return { x: x / length, y: y / length, z: z / length };
};

export class Trial {
  readonly zone: number;
  readonly field: Field;
  readonly dummies: Dummy[];
  live: Dummy[];
  weapon: number;
  time = 0;
  cooldown = 0;
  switching = 0;
  attacks = 0;
  hits = 0;
  kills = 0;
  damage = 0;
  hp = 100;
  hurt = 0;
  outcome: '' | 'won' | 'lost' = '';
  rounds: Round[] = [];
  effects: Fx[] = [];
  feedback = '';
  feedbackTime = 0;
  marker = 0;
  private swinging = false;
  private held = false;

  constructor(room: Field, zone: number, weapon = [1, 3, 4][zone - 1]) {
    this.field = room;
    this.zone = zone;
    this.weapon = weapon;
    this.dummies = ranges[zone - 1].targets.map(stand);
    this.live = this.dummies.slice();
    room.targets = this.live;
  }

  get ready() { return !this.outcome && this.cooldown <= 0 && this.switching <= 0; }
  get phase() { return Math.max(0, 1 - this.cooldown / weapons[this.weapon - 1].cycle); }

  aimedDistance(p: Aim) {
    const hit = cast(this.field, eye(p), direction(p.yaw, p.pitch), 48, this.weapon === 3 || this.weapon === 4);
    return hit && hit.index >= 0 ? gap(this.live[hit.index], p) : null;
  }

  select(id: number) {
    if (id === this.weapon || this.outcome || !weapons[id - 1]) return;
    this.weapon = id;
    this.held = this.swinging = false;
    this.switching = .23;
    this.cooldown = 0;
    this.feedbackTime = this.marker = 0;
  }

  release() { this.held = false; }

  trigger(down: boolean, p: Aim) {
    this.held = down;
    if (!down || !this.ready) return;
    this.cooldown = weapons[this.weapon - 1].cycle;
    this.attacks++;
    if (this.weapon === 1) {
      this.swinging = true;
    } else if (this.weapon === 5) {
      this.rounds.push({ point: eye(p), dir: direction(p.yaw, p.pitch), hostile: false, life: 4 });
    } else this.strike(p);
  }

  private fx(point: Pos, kind: Fx['kind']) {
    const duration = kind === 'burst' ? .36 : .15;
    this.effects.push({ point, kind, life: duration, duration });
  }

  private apply(amounts: number[], detail: string) {
    let total = 0, count = 0, fallen = 0;
    this.live.forEach((enemy, i) => {
      if (!amounts[i]) return;
      count++;
      enemy.flash = .13;
      total += amounts[i];
      enemy.hp = Math.max(0, enemy.hp - amounts[i]);
      if (!enemy.hp) {
        fallen++;
        enemy.delay = 1.6;
        enemy.windup = 0;
      }
    });
    if (fallen) {
      this.kills += fallen;
      this.field.targets = this.live = this.live.filter(e => e.hp > 0);
      if (!this.live.length && this.zone === 3) this.outcome = 'won';
    }
    if (total) {
      this.hits++;
      this.marker = .13;
      this.damage += total;
    }
    const label = count > 1 ? detail + ' · ' + count + ' 靶' : detail;
    this.feedback = total ? label + '  ' + total + (fallen ? '  击破' : '') : '未命中';
    this.feedbackTime = total ? .65 : .3;
  }

  private strike(p: Aim) {
    const id = this.weapon;
    const amounts = this.live.map(() => 0);
    let pellets = 0, head = false;
    // Use a reproducible pellet pattern so distance is the variable under test.
    for (let i = 0; i < (id === 4 ? 9 : 1); i++) {
      const angle = (i - 1) * Math.PI / 4;
      const spread = i === 0 ? 0 : i % 2 ? .047 : .092;
      const dir = direction(p.yaw + Math.sin(angle) * spread, p.pitch + Math.cos(angle) * spread);
      const hit = id <= 2
        ? melee(this.field, p, id === 1 ? 1.65 : 1.32, id === 1 ? .19 : .10)
        : cast(this.field, eye(p), dir, 48, true);
      if (!hit) continue;
      this.fx(hit.point, hit.index < 0 ? 'spark' : 'strike');
      if (hit.index < 0) continue;
      pellets++;
      head = hit.head;
      amounts[hit.index] += id === 1 ? 52 : id === 2 ? 17 : id === 3 ? head ? 80 : 40 : 14;
    }
    this.apply(amounts, id === 4 ? pellets + '/9 弹丸' : id === 3 && head ? '爆头' : weapons[id - 1].label);
  }

  private wound(amount: number) {
    this.hurt = .36;
    this.hp = Math.max(0, this.hp - amount);
    if (!this.hp) this.outcome = 'lost';
  }

  private fly(round: Round, p: Aim, dt: number) {
    const length = dt * (round.hostile ? 4.8 : 11);
    const targets = round.hostile ? [playerDisc(p)] : this.live;
    const contact = cast({ targets, boxes: this.field.boxes }, round.point, round.dir, length);
    if (contact) {
      if (round.hostile) {
        if (contact.index >= 0) this.wound(12);
        this.fx(contact.point, 'red');
      } else {
        const factors = blast(this.field, contact.point, 3);
        this.fx(contact.point, 'burst');
        this.apply(factors.map((k, i) => i === contact.index ? 125 : Math.round(k * 105)), '爆破');
      }
      return false;
    }
    round.point.x += length * round.dir.x;
    round.point.y += length * round.dir.y;
    round.point.z += length * round.dir.z;
    round.life -= dt;
    return round.life > 0;
  }

  private move(e: Dummy, p: Aim, dt: number, yaw: number, speed: number) {
    const targets = this.live.filter(t => t !== e).map(t => ({ x: t.x, z: t.z, radius: t.radius + .09 }));
    targets.push({ ...playerDisc(p), radius: .31 });
    stepMotion(e, { boxes: this.field.boxes, targets }, yaw, 0, speed / WALK_SPEED, dt);
  }

  private opponent(e: Dummy, p: Aim, dt: number) {
    const near = e.id < 2;
    const distance = gap(e, p);
    const origin = { x: e.x, z: e.z, y: 1.25 };
    const aim = unitTo(origin, eye(p));
    const blocked = cast({ boxes: this.field.boxes, targets: [] }, origin, aim, distance);
    if (e.windup > 0) {
      e.windup = Math.max(0, e.windup - dt);
      if (!e.windup) {
        if (near) {
          if (distance < 1.72 && !blocked) this.wound(16);
        } else if (e.shot) {
          this.rounds.push({ point: origin, dir: e.shot, hostile: true, life: 5 });
        }
        e.delay = near ? .95 : 1.75;
      }
      return;
    }
    e.delay = Math.max(0, e.delay - dt);
    if ((near && distance > 1.36) || blocked) {
      this.move(e, p, dt, Math.atan2(p.x - e.x, p.z - e.z), near ? 1.38 : .9);
    } else if (!e.delay) {
      e.shot = aim;
      e.windup = near ? .5 : .74;
      e.vx = e.vz = 0;
    }
  }

  step(dt: number, p: Aim) {
    this.effects = this.effects.filter(fx => (fx.life -= dt) > 0);
    this.hurt = Math.max(0, this.hurt - dt);
    this.marker = Math.max(0, this.marker - dt);
    this.feedbackTime = Math.max(0, this.feedbackTime - dt);
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.outcome) return;
    this.time += dt;
    this.switching = Math.max(0, this.switching - dt);
    if (this.swinging && this.phase >= .27) {
      this.swinging = false;
      this.strike(p);
    }
    if (this.weapon === 2 && this.held && this.ready) this.trigger(true, p);
    if (this.outcome) return;
    this.rounds = this.rounds.filter(round => !this.outcome && this.fly(round, p, dt));
    if (this.outcome) return;
    for (const e of this.dummies) {
      e.flash = Math.max(0, e.flash - dt);
      if (this.zone === 3) {
        if (e.hp > 0) this.opponent(e, p, dt);
        if (this.outcome) break;
      } else if (!e.hp) {
        const spawn = ranges[this.zone - 1].targets[e.id];
        if ((e.delay -= dt) <= 0 && gap(spawn, p) > .6 && this.live.every(other => gap(other, spawn) > .65)) {
          Object.assign(e, stand(spawn, e.id));
          this.live.push(e);
        }
      } else if (this.zone === 2 && e.id === 5) {
        this.move(e, p, dt, Math.sign(Math.cos(this.time * .55)) * Math.PI / 2, 1.35);
      }
    }
  }
}
