import type { DepthEncounterDef, DepthWeaponId } from '../../../schema/combat.ts';
import type { GridCaseCatalog } from '../../../schema/grid-case.ts';
import { AttacheCaseBoard } from '../../../shared/case/engine/case-board.ts';
import type { PersistedEnemySnapshot } from './combat-types.ts';
import { Track, labels, type Grip, type Foe, type Part } from './track.ts';

export interface CombatMemory {
  slots: string[];
  modes: Record<string, boolean>;
  blade: string;
  durability: Record<string, number>;
  known: string[];
}
export interface Loadout {
  archive?: string[];
  combat?: CombatMemory;
  hp: number;
  maxHp: number;
  ammo: Record<DepthWeaponId, number>;
  knife: number;
  bonus: number;
  guard?: { itemId: string; threshold: number };
  saved?: PersistedEnemySnapshot[] | null;
}
export interface BeltWeapon extends Grip {
  precisionBonus: number;
  interruptDamage: number;
  guardSaving: number;
  cost: number;
  stamina: number;
  ammo?: DepthWeaponId;
  push?: number;
  linked: boolean;
  fired: number;
}
export function trialBoard(catalog: GridCaseCatalog, index: number) {
  const trial = catalog.trials![index];
  return new AttacheCaseBoard({ ...catalog, initialLoadout: trial.layout });
}
export function trialLoad(catalog: GridCaseCatalog, index: number): Loadout {
  return {
    hp: 100,
    maxHp: 100,
    ammo: { pistol: 12, shotgun: 5 },
    knife: 100,
    bonus: catalog.trials![index].bonus,
  };
}
export function weapons(board: AttacheCaseBoard): BeltWeapon[] {
  const links = board.beltLinks();
  const belt = board.placed.filter((i) => board.inBelt(i)).sort((a, b) => a.y - b.y || a.x - b.x);
  return belt.flatMap((i) => {
    const def = board.getDef(i)!;
    const grip = board.resolveGrip(i, links);
    if (!grip) return [];
    const gun: BeltWeapon = {
      ...grip,
      grade: def.grade ?? 1,
      ammoGrade: def.ammoGrade ?? 1,
      uid: i.uid,
      name: grip.label,
      ammo: def.weaponId,
      active: false,
      shots: 0,
      delay: 0,
      status: '待命',
      progress: 0,
      fired: -1000,
    };
    gun.kind = !gun.ammo ? 'knife' : gun.ammo === 'shotgun' ? 'spread' : 'shot';
    return [gun];
  });
}

export class BeltFight extends Track {
  declare guns: BeltWeapon[];
  stamina: number;
  energyWait = 0;
  kicks = 0;
  kickWait = 0;
  pending?: { id: string; target: string };
  consumed: string[] = [];
  cap: number;
  ammo: Loadout['ammo'];
  knife: number;
  board: AttacheCaseBoard;
  guard?: Loadout['guard'];

  constructor(enc: DepthEncounterDef, board: AttacheCaseBoard, load: Loadout) {
    super(enc, weapons(board), load.saved);
    this.board = board;
    this.guard = load.guard;
    this.stamina = this.rules.stamina;
    this.hp = load.hp;
    this.maxHp = load.maxHp;
    this.cap = this.rules.control + load.bonus;
    this.ammo = { ...load.ammo };
    this.knife = load.knife;
    this.focus = { enemy: '', part: 'body' };
    for (const g of this.guns) g.waiting = true;
  }
  get shields() {
    return this.board.placed.filter(
      (i) => i.id === this.guard?.itemId && this.board.inBelt(i) && !this.consumed.includes(i.uid),
    );
  }
  override absorb(damage: number) {
    if (!this.guard || damage < this.guard.threshold || !this.shields.length) return false;
    this.consumed.push(this.shields[0].uid);
    return true;
  }
  readyWeapon() {
    const gun = this.guns.find(
      (g) => g.cost <= this.cap && (g.ammo ? this.ammo[g.ammo] : this.knife) > 0,
    );
    if (gun && !gun.active) this.hold(gun.uid);
  }
  // Headless walkthroughs must issue the same initial commands as a player.
  equipDefault() {
    for (const g of this.guns) {
      if (
        !g.active &&
        g.cost + this.used <= this.cap &&
        (g.ammo ? this.ammo[g.ammo] : this.knife) > 0
      )
        this.hold(g.uid);
    }
    if (this.living.length) this.aim(this.living[0].uid, 'body');
  }
  get used() {
    return this.guns.reduce((n, g) => n + (g.active ? g.cost : 0), 0);
  }
  switchTo(uid: string, selected = '', replaceAll = false) {
    const next = this.guns.find((g) => g.uid === uid);
    if (!next || this.outcome || this.fleeing) return false;
    if (next.active) return true;
    const active = this.guns.filter((g) => g.active);
    const old =
      active.find((g) => g.uid === selected) ?? (active.length === 1 ? active[0] : undefined);
    const missing = this.used + next.cost - this.cap;
    if (next.cost > this.cap || (missing > 0 && !replaceAll && (!old || missing > old.cost))) {
      this.log(
        old
          ? '替换' + old.name + '后仍缺 ' + (missing - old.cost) + ' 控制点，保留原配置'
          : '控制点不足，先选择要替换的武器',
      );
      return false;
    }
    if (!next.ammo && !this.knife) {
      this.log('刀具已损坏');
      return false;
    }
    const replaced = missing <= 0 ? [] : replaceAll ? active : old ? [old] : [];
    const order = replaced.length === 1 ? replaced[0].order : undefined;
    const earliest = Math.max(0, ...replaced.map((g) => this.eta(g)));
    for (const g of replaced) this.hold(g.uid);
    this.hold(uid);
    next.order = order;
    next.waiting = !order && !this.focus.enemy;
    // Retain earned progress but never jump ahead of the slot we took over.
    if (this.started && !next.waiting) next.delay += Math.max(0, earliest - this.eta(next));
    return true;
  }
  waitReason(g: BeltWeapon) {
    if (this.fleeing || this.outcome) return '停火';
    if (!g.active) return '未握持';
    const e = this.living.find((f) => f.uid === this.current(g).enemy);
    if (g.waiting || !e) return '待选部位';
    if (g.ammo && !this.ammo[g.ammo]) return '缺弹';
    if (e.distance > g.range) return '超距 · 射程 ' + g.range + 'm';
    if (this.stamina < g.stamina) return '缺体力';
    return '';
  }
  get nextShot() {
    if (this.outcome || this.fleeing) return '停火';
    const queue = this.guns
      .filter((g) => g.active)
      .map((g) => {
        const o = this.current(g);
        const e = this.living.find((f) => f.uid === o.enemy);
        const blocked = this.waitReason(g);
        const wait =
          blocked ||
          (g.delay ? '换握' : g.progress < g.cooldown ? '冷却' : '就绪') +
            ' ' +
            (this.eta(g) / 1000).toFixed(2) +
            's';
        return {
          eta: blocked ? Infinity : this.eta(g),
          text:
            '#' +
            (this.guns.indexOf(g) + 1) +
            g.name +
            ' → ' +
            (e ? o.enemy + labels[o.part] : '未指定') +
            ' · ' +
            wait,
        };
      });
    return queue.sort((a, b) => a.eta - b.eta)[0]?.text ?? '待握持';
  }
  hold(uid: string) {
    const g = this.guns.find((g) => g.uid === uid);
    if (!g || this.outcome || this.fleeing) return;
    if (!g.active) {
      if (!g.ammo && !this.knife) return this.log('刀具已损坏');
      if (this.used + g.cost > this.cap)
        return this.log('还缺 ' + (this.used + g.cost - this.cap) + ' 点控制力');
      if (this.started && this.focus.enemy) g.delay = Math.max(g.delay, 350);
      g.waiting = true;
      g.order = undefined;
    }
    g.intercept = undefined;
    g.active = !g.active;
    this.log(g.name + (g.active ? ' 已握持' : ' 已挂起'));
  }
  override blockReason(g: BeltWeapon, e: Foe) {
    const reason = super.blockReason(g, e);
    if (reason) return reason;
    if (g.ammo) {
      const shared = this.guns.filter(
        (other) =>
          other.active &&
          !other.waiting &&
          other.ammo === g.ammo &&
          (this.eta(other) < this.eta(g) ||
            (this.eta(other) === this.eta(g) && this.guns.indexOf(other) < this.guns.indexOf(g))),
      );
      if (this.ammo[g.ammo] <= shared.length) return '余弹不足';
    } else if (!this.knife || this.stamina < g.stamina) return '刀具或体力不足';
    return '';
  }
  get supplies() {
    return this.board.placed.filter(
      (i) =>
        this.board.inBelt(i) &&
        !this.consumed.includes(i.uid) &&
        (this.board.getDef(i)?.healAmount || this.board.getDef(i)?.beltEffect?.restore),
    );
  }
  get regen() {
    return (
      this.rules.regen +
      Math.max(0, ...this.supplies.map((i) => this.board.getDef(i)?.beltEffect?.regen ?? 0))
    );
  }
  kickReason(target: string) {
    const e = this.living.find((f) => f.uid === target);
    if (!e) return '先选择敌人';
    if (!e.down && e.distance > this.rules.kick.range) return '超出近踢范围';
    if (this.kickWait) return '踢击冷却中';
    if (this.stamina < this.rules.kick.cost) return '体力不足';
    return '';
  }
  orderAction(id: string, target = this.focus.enemy) {
    if (!this.started || this.outcome) return;
    if (this.pending?.id === id && this.pending.target === target) {
      this.pending = undefined;
      return;
    }
    if (id === 'kick') {
      const reason = this.kickReason(target);
      if (reason) return this.log(reason);
    } else {
      const item = this.supplies.find((i) => i.uid === id);
      if (!item) return this.log('物品不可用');
      const def = this.board.getDef(item)!;
      if (def.healAmount ? this.hp >= this.maxHp : this.stamina >= this.rules.stamina)
        return this.log('已满 · 未消耗');
    }
    const replaced = !!this.pending;
    this.pending = { id, target };
    if (this.paused)
      this.log(
        (replaced ? '已替换 · ' : '') + (id === 'kick' ? '预选踢击 ' + target : '预选背包物品'),
      );
  }
  override tickPlayer() {
    this.stamina = Math.min(
      this.rules.stamina,
      Math.round((this.stamina + this.regen / 100) * 10000) / 10000,
    );
    this.kickWait = Math.max(0, this.kickWait - 10);
    const action = this.pending;
    if (!action) return;
    this.pending = undefined;
    if (action.id === 'kick') {
      const e = this.living.find((f) => f.uid === action.target);
      const k = this.rules.kick;
      if (!e || this.kickReason(action.target))
        return this.log('踢击取消 · ' + this.kickReason(action.target));

      this.kicks++;
      this.kickWait = k.cooldown;
      this.stamina -= k.cost;
      const before = { hp: e.hp, stance: e.stance };
      e.hp = Math.max(0, e.hp - (e.down ? k.downDamage : k.damage));
      this.push(e, k.push);
      this.reportHit(e, before, ['击退 ' + k.push + 'm']);
      return;
    }
    const item = this.supplies.find((i) => i.uid === action.id);
    if (!item) return;
    const def = this.board.getDef(item)!;
    if (def.healAmount && this.hp < this.maxHp)
      this.hp = Math.min(this.maxHp, this.hp + def.healAmount);
    else if (def.beltEffect?.restore && this.stamina < this.rules.stamina)
      this.stamina = Math.min(this.rules.stamina, this.stamina + def.beltEffect.restore);
    else return this.log('已满 · 未消耗');
    this.consumed.push(item.uid);
    this.log('使用 ' + def.name);
  }
  override afterHit(g: BeltWeapon, e: Foe, part: Part, effects: string[], _damage: number) {
    if (g.push && e.hp && part === 'body' && e.distance <= 4) {
      this.push(e, g.push);
      effects.push('击退 ' + g.push + 'm');
    }
  }
  override tickGun(g: BeltWeapon) {
    if (this.fleeing) {
      g.status = '撤离';
      return;
    }
    super.tickGun(g);
  }
  override prepareShot(g: BeltWeapon) {
    if (g.ammo) {
      if (!this.ammo[g.ammo]) {
        g.status = '缺弹';
        return false;
      }
      this.ammo[g.ammo]--;
    } else {
      if (!this.knife) {
        g.active = false;
        return false;
      }
      if (this.stamina < g.stamina) {
        g.status = '缺体力';
        this.energyWait += 10;
        return false;
      }
      this.stamina -= g.stamina;
      if (!--this.knife) g.active = false;
    }
    g.fired = this.time;
    return true;
  }
}
