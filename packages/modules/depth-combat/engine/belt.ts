import type { DepthEncounterDef, DepthWeaponId } from '../../../schema/combat.ts';
import type { GridCaseCatalog } from '../../../schema/grid-case.ts';
import { AttacheCaseBoard } from '../../../shared/case/engine/case-board.ts';
import type { PersistedEnemySnapshot } from './combat-types.ts';
import { Track, type Grip, type Foe, type Part } from './track.ts';

export interface Loadout {
  hp: number;
  maxHp: number;
  ammo: Record<DepthWeaponId, number>;
  knife: number;
  bonus: number;
  saved?: PersistedEnemySnapshot[] | null;
}
export interface BeltWeapon extends Grip {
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
    if (!def.grip) return [];
    const gun: BeltWeapon = {
      ...def.grip,
      uid: i.uid,
      name: def.grip.label,
      ammo: def.weaponId,
      active: false,
      linked: false,
      shots: 0,
      delay: 0,
      status: '待命',
      progress: 0,
      fired: -1000,
    };
    for (const l of links.filter((link) => link.targetUid === i.uid)) {
      const source = belt.find((s) => s.uid === l.sourceUid);
      const effect = source && board.getDef(source)?.beltEffect;
      if (!effect) continue;
      if (effect.cooldown) gun.cooldown = Math.min(gun.cooldown, effect.cooldown);
      if (effect.stamina) gun.stamina = Math.min(gun.stamina, effect.stamina);
      gun.linked = true;
    }
    gun.kind = !gun.ammo ? 'knife' : gun.push ? 'spread' : 'shot';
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

  constructor(enc: DepthEncounterDef, board: AttacheCaseBoard, load: Loadout) {
    super(enc, weapons(board), load.saved);
    this.board = board;
    this.stamina = this.rules.stamina;
    this.hp = load.hp;
    this.maxHp = load.maxHp;
    this.cap = this.rules.control + load.bonus;
    this.ammo = { ...load.ammo };
    this.knife = load.knife;
    this.focus = { enemy: '', part: 'body' };
    for (const g of this.guns) g.waiting = true;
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
  hold(uid: string) {
    const g = this.guns.find((g) => g.uid === uid);
    if (!g || this.outcome || this.fleeing) return;
    if (!g.active) {
      if (!g.ammo && !this.knife) return this.log('刀具已损坏');
      if (this.used + g.cost > this.cap)
        return this.log('还缺 ' + (this.used + g.cost - this.cap) + ' 点控制力');
      if (this.started && this.focus.enemy) g.delay = 350;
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
        (replaced ? '已替换 · ' : '') + (id === 'kick' ? '预选踢击 ' + target : '预选腰带物品'),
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
  override afterHit(g: BeltWeapon, e: Foe, part: Part, effects: string[]) {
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
