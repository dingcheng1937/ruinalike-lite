import { ActionRulesSchema, type DepthEncounterDef } from '../../../schema/combat.ts';
import type { AttacheCaseBoard } from '../../../shared/case/engine/case-board.ts';
import { BeltFight, type BeltWeapon, type Loadout, type CombatMemory } from './belt.ts';
import { type Foe, type Grip, type Order, type Part, type Strike } from './track.ts';

export class ActionFight extends BeltFight {
  tuning = ActionRulesSchema.parse(this.rules.action ?? {});
  private readonly baseGuardCost = this.tuning.guardCost;
  readonly triggeredAt = new Map<string, number>();
  private trigger(g: BeltWeapon, key: 'precisionBonus' | 'interruptDamage' | 'guardSaving') {
    const source = this.neighbors(g.uid).find(i => this.board.getDef(i)?.beltEffect?.[key] === g[key]);
    if (source) this.triggeredAt.set(source.uid, this.time);
  }
  readonly activations = { precision: 0, interrupt: 0, guard: 0 };
  stats = { parries: 0, blocks: 0, executions: 0, knifeSpent: 0, weak: 0 };
  blade = '';
  slots: string[] = [];
  knownTypes = new Set<string>();
  durability: Record<string, number> = {};
  links = this.board.beltLinks();
  cores = new Map<string, { uid: string; ready: number; period: number; name: string }>();
  // Absolute deadlines use simulation time only, so pauses cannot age any of them.
  recoveryEnd = new Map<string, number>();
  defended = new Map<string, 'perfect' | 'normal'>();
  retreat = 0;
  readonly chaseDelay = 2000;
  backing = 0;
  whiffs = new Set<string>();
  stepIn = new Set<string>();
  knockback = new Map<string, { start: number; meters: number; launch: boolean }>();
  readyAt = new Map<string, number>();
  readonly recoveryDuration = 2000;
  rageRecovery = 0;
  preselected?: Order & { weapon: string };
  rush?: { start: number; target: string; shift: number };
  grace = 0;
  guardUntil = 0;
  nextGuard = 0;

  resumeUntil = 0;
  bladeUntil = 0;
  nextLeap = 0;
  private readonly approachAt = new Map<string, number>();
  private readonly throws = new Map<string, number>();
  pursuit = new Map<string, number>();
  blindUntil = 0;
  canLeave: boolean;
  protected get allowAuto(): boolean { return false; }
  constructor(enc: DepthEncounterDef, board: AttacheCaseBoard, load: Loadout) {
    super(enc, board, load);
    this.canLeave = !!enc.canEvacuate;
    const saved = load.combat;
    this.knownTypes = new Set([...(saved?.known ?? []), ...(load.archive ?? [])]);
    this.blade = this.blades.find((g) => g.uid === saved?.blade)?.uid ?? this.blades[0]?.uid ?? '';
    this.refreshGuardCost();
    this.durability = { ...saved?.durability };
    for (const g of this.guns) {
      g.progress = g.cooldown;
      g.auto = this.allowAuto && (saved?.modes[g.uid] ?? false);
      if (!g.ammo) this.durability[g.uid] ??= g.uid === this.blade ? load.knife : this.tuning.spare;
    }
    if (this.blade) {
      if (!saved || saved.blade === this.blade) this.durability[this.blade] = load.knife;
      this.knife = this.durability[this.blade];
    } else this.knife = 0;
    for (const i of board.placed) {
      const d = board.getDef(i)!;
      if (d.shieldMs)
        this.cores.set(i.uid, { uid: i.uid, period: d.shieldMs, ready: 0, name: d.name });
    }
    const available = this.bindable.map((i) => i.uid);
    this.slots = Array.from({ length: this.tuning.slots }, (_, i) => {
      const id = saved?.slots[i] ?? available[i];
      return available.includes(id) ? id : '';
    });
  }
  get blades() {
    return this.guns.filter((g) => !g.ammo);
  }
  get bindable() {
    return this.board.placed.filter(
      (i) =>
        !this.consumed.includes(i.uid) &&
        (this.guns.some((g) => g.uid === i.uid) ||
          this.supplies.includes(i) ||
          this.board.getDef(i)?.use === 'flash'),
    );
  }
  bind(id: string, index: number) {
    if (
      !this.paused ||
      this.outcome ||
      index < 0 ||
      index >= this.slots.length ||
      !this.bindable.some((i) => i.uid === id)
    )
      return;
    const from = this.slots.indexOf(id);
    if (from >= 0) this.slots[from] = this.slots[index];
    this.slots[index] = id;
  }
  memory(): CombatMemory {
    return {
      slots: [...this.slots],
      modes: Object.fromEntries(this.guns.map((g) => [g.uid, !!g.auto])),
      blade: this.blade,
      durability: { ...this.durability },
      known: [...this.knownTypes],
    };
  }
  neighbors(uid: string) {
    return this.links
      .filter((l) => l.targetUid === uid)
      .map((l) => this.board.placed.find((i) => i.uid === l.sourceUid)!);
  }
  unknown(e: Foe) {
    return e.spec.hidden && !this.knownTypes.has(e.unit.archetypeId);
  }
  override known(e: Foe) {
    if (this.unknown(e)) return [{ part: 'shell' as const, x: 0.5, y: 0.48 }];
    return e.spec.anatomy ?? super.known(e);
  }
  unlock(e: Foe, debug = false) {
    if (!this.living.includes(e) || !this.unknown(e) || !this.paused || this.outcome) return;
    const note = this.board.placed.find(
      (i) => this.board.getDef(i)?.use === 'intel' && !this.consumed.includes(i.uid),
    );
    if (!debug && !note) return this.log('缺少通用情报');
    if (!debug) this.consumed.push(note!.uid);
    this.knownTypes.add(e.unit.archetypeId);
    if (
      this.preselected?.part === 'shell' &&
      this.foes.some(
        (foe) => foe.uid === this.preselected?.enemy && foe.unit.archetypeId === e.unit.archetypeId,
      )
    )
      this.preselected = undefined;
    for (const g of this.guns)
      for (const order of [g.order, g.once])
        if (
          order?.part === 'shell' &&
          this.foes.some((f) => f.uid === order.enemy && f.unit.archetypeId === e.unit.archetypeId)
        )
          order.part = 'body';
    this.log('已解析 · ' + e.spec.name);
  }
  override toggle() {
    if (this.outcome) return;
    if (this.paused && this.started) {
      this.resumeUntil = this.time + this.tuning.resume;
    }
    super.toggle();
  }
  private refreshGuardCost() {
    // Guard follows the selected defensive blade, not the attacking hand.
    const saving = this.blades.find(g => g.uid === this.blade)?.guardSaving ?? 0;
    this.tuning.guardCost = Math.max(1, this.baseGuardCost - saving);
  }
  swapBlade(uid: string) {
    if (
      !this.paused ||
      this.outcome ||
      this.blade === uid ||
      !this.blades.some((g) => g.uid === uid)
    )
      return;
    this.blade = uid;
    this.refreshGuardCost();
    this.knife = this.durability[uid];
    this.defended.clear();
    this.guardUntil = this.time;
    if (this.started) this.bladeUntil = this.time + this.tuning.bladeDraw;
  }
  spend(cost: number, uid = this.blade) {
    if (!uid) return;
    this.stats.knifeSpent += Math.min(cost, this.durability[uid]);
    this.durability[uid] = Math.max(0, this.durability[uid] - cost);
    if (uid === this.blade) this.knife = this.durability[uid];
  }
  projectile(e: Foe) {
    return e.spec.ranged && !this.pursuit.has(e.uid);
  }
  perfectWindow(e: Foe) {
    return this.projectile(e) ? this.tuning.projectilePerfect : this.tuning.perfect;
  }
  yellow(e: Foe) {
    return (
      !!e.charge &&
      this.windup(e) - e.charge <= this.perfectWindow(e) &&
      this.time >= Math.max(this.nextGuard, this.bladeUntil, this.resumeUntil) &&
      this.knife >= this.tuning.guardCost
    );
  }
  defend() {
    if (this.paused || this.outcome || this.time < Math.max(this.bladeUntil, this.nextGuard))
      return false;
    const t = this.tuning;
    for (const e of this.living)
      if (e.charge && !this.whiffs.has(e.uid) && !this.defended.has(e.uid)) {
        this.defended.set(e.uid, this.yellow(e) ? 'perfect' : 'normal');
      }
    this.guardUntil = this.time + t.guard;
    this.nextGuard = this.time + t.recovery;

    return true;
  }
  override incoming(e: Foe, damage: number, effects: string[]) {
    const t = this.tuning;
    if (this.whiffs.delete(e.uid)) {
      this.defended.delete(e.uid);
      effects.push('挥空');
      return 0;
    }
    const guard = this.defended.get(e.uid);
    if (guard) {
      this.defended.delete(e.uid);
      this.stats.blocks++;
      const sound = !!this.blade && this.knife >= t.guardCost;
      if (sound && t.guardCost < this.baseGuardCost) {
        this.activations.guard++;
        this.trigger(this.blades.find(g => g.uid === this.blade)!, 'guardSaving');
      }
      this.spend(t.guardCost);
      if (sound && guard === 'perfect') {
        this.stats.parries++;
        // A thrown weapon cannot transfer a parry back to its owner.
        if (this.projectile(e)) {
          effects.push('完美弹反', '弹开飞斧');
          return 0;
        }
        e.rest = Math.max(e.rest, t.stagger);
        const loss = Math.min(e.stance, Math.ceil(e.spec.stance * 0.6));
        e.stance -= loss;
        effects.push('完美弹反', '架势 −' + loss);
        if (!e.stance) {
          e.down = this.rules.parts.kneeMs;
          this.knees++;
          effects.push('跪倒');
        }
        return 0;
      }
      effects.push(sound ? '普通格挡' : '勉强招架');
      return Math.ceil(damage * (sound ? t.chip : t.brokenChip));
    }
    for (const g of this.guns)
      if (g.active)
        for (const i of this.neighbors(g.uid)) {
          const core = this.cores.get(i.uid);
          if (core && core.ready <= this.time) {
            core.ready = this.time + core.period;
            this.triggeredAt.set(i.uid, this.time);
            effects.push('护盾');
            return 0;
          }
        }
    if (this.absorb(damage)) {
      effects.push('消耗护盾');
      return 0;
    }
    if (this.fleeing) this.retreat = Math.max(0, this.retreat - t.penalty);
    return damage;
  }
  executionTarget(preferred = '') {
    if (
      this.paused ||
      this.fleeing ||
      this.outcome ||
      !this.blade ||
      this.time < this.bladeUntil ||
      this.knife < this.tuning.executeCost
    )
      return;
    const targets = this.living.filter((e) => e.down);
    return targets.find((e) => e.uid === preferred) ?? targets[0];
  }
  execute(e: Foe) {
    const t = this.tuning;
    if (this.executionTarget(e.uid) !== e) return false;
    this.preselected = undefined;
    const shift = Math.max(0, this.living[0].distance - t.contact);
    this.rush = { start: this.time, target: e.uid, shift };
    for (const foe of this.living) foe.distance -= shift;
    this.stats.executions++;
    this.spend(t.executeCost);
    const before = { hp: e.hp, stance: e.spec.stance };
    e.hp = Math.max(0, e.hp - t.executeDamage);
    e.down = 0;
    e.stance = e.spec.stance;
    e.rest = 0;
    this.reportHit(e, before, ['冲锋处决']);
    return true;
  }
  override withdraw() {
    if (!this.canLeave || this.paused || this.outcome || this.fleeing) return;
    this.preselected = undefined;
    this.fleeing = this.tuning.exit - this.retreat;
    this.rageRecovery = 0;
    this.grace = this.tuning.grace;
    this.pending = undefined;
  }
  private scheduleLeap() {
    // All enemies have moved for this tick. Resolve the shared launch slot once.
    const t = this.tuning;
    const living = this.living;
    if (!this.approachAt.size) {
      for (const e of living) {
        const travel = Math.max(0, e.distance - t.far) * t.perMeter;
        this.approachAt.set(e.uid, this.time + travel + e.slow * this.rules.parts.legSlow);
      }
    }
    if (this.time < this.nextLeap || this.time < this.blindUntil) return;
    const leader = living.find(e => !e.charge && !e.down && !e.rest &&
      this.time >= (this.approachAt.get(e.uid) ?? 0));
    if (!leader) return;
    this.nextLeap = this.time + t.spacing;
    this.pursuit.set(leader.uid, leader.distance);
    leader.charge = 10;
  }
  // The simulation advances in 10ms steps at pace times wall speed.
  override retreatTick() {
    if (this.enraged) this.scheduleLeap();
    const delta = 10 / this.tuning.pace;
    if (this.fleeing) {
      this.backing = Math.min(this.chaseDelay, this.backing + delta);
      this.retreat = Math.min(this.tuning.exit, this.retreat + delta);
      this.fleeing = this.tuning.exit - this.retreat;
      return this.fleeing < 1e-6;
    }
    if (this.rageRecovery > 0) {
      this.rageRecovery -= delta;
      if (this.rageRecovery <= 1e-6) {
        this.rageRecovery = 0;
        this.backing = 0;
        this.approachAt.clear();
      }
    } else {
      // Preparation drains at half the rate it builds, even during exit grace.
      this.backing = Math.max(0, this.backing - delta / 2);
      if (this.backing < 1e-6) this.backing = 0;
    }
    const decay = Math.max(0, delta - this.grace);
    this.grace = Math.max(0, this.grace - delta);
    this.retreat = Math.max(0, this.retreat - decay * this.tuning.decay);
    return false;
  }
  get enraged() {
    return this.backing + 1e-6 >= this.chaseDelay;
  }
  release() {
    if (this.fleeing && this.enraged) this.rageRecovery = this.recoveryDuration;
    this.fleeing = 0;
  }
  flash(uid: string) {
    if (
      this.paused ||
      this.outcome ||
      !this.bindable.some((i) => i.uid === uid && this.board.getDef(i)?.use === 'flash')
    )
      return;
    this.consumed.push(uid);
    this.blindUntil = this.time + this.tuning.blind;
    for (const e of this.living) {
      e.charge = 0;
      e.rest = this.tuning.blind;
    }
    this.defended.clear();
    this.pursuit.clear();
    this.whiffs.clear();
    this.stepIn.clear();
    this.log('闪光 · 全场致盲');
  }
  override windup(e: Foe) {
    return this.pursuit.has(e.uid) ? this.tuning.leap : e.spec.windup;
  }
  override advanceEnemy(e: Foe) {
    if (!e.hp) return;
    const t = this.tuning;
    if (this.fleeing) e.distance += t.backSpeed / 100;
    if (e.down || !e.charge) {
      this.whiffs.delete(e.uid);
      this.stepIn.delete(e.uid);
      this.pursuit.delete(e.uid);
      this.defended.delete(e.uid);
    }
    if (this.time < this.blindUntil) {
      e.rest = 0;
      if (e.down) super.advanceEnemy(e);
      else e.slow = Math.max(0, e.slow - 10);
      return;
    }
    if ((this.fleeing || this.enraged) && !e.charge && !e.down && !e.rest) {
      e.slow = Math.max(0, e.slow - 10);
      e.distance = Math.max(
        t.contact,
        e.distance - (e.spec.speed * (e.slow ? 1 - this.rules.parts.legSlow : 1)) / 100,
      );
      return;
    }
    // After two resolved throws, close the gap against a drawn blade.
    // A switch never changes the kind of an attack already in progress.
    if (
      e.spec.ranged && !e.down && !e.rest && !e.charge &&
      (this.throws.get(e.uid) ?? 0) >= 2 &&
      this.blades.some(g => g.active && this.durability[g.uid] >= t.bladeCost)
    ) {
      const speed = e.spec.speed * (e.slow ? 1 - this.rules.parts.legSlow : 1);
      e.slow = Math.max(0, e.slow - 10);
      e.distance = Math.max(t.contact, e.distance - speed / 100);
      if (e.distance <= t.contact + t.leapMeters && this.time >= this.nextLeap) {
        this.pursuit.set(e.uid, e.distance);
        this.nextLeap = this.time + t.spacing;
        e.charge = 10;
      }
      return;
    }
    const distance = this.pursuit.get(e.uid);
    const leap = distance !== undefined && e.charge > 0;
    const misses = this.whiffs.has(e.uid);
    if (e.charge && this.stepIn.has(e.uid) && !misses && e.distance > e.spec.range && !leap) {
      // Close the remaining gap over the original windup, without restarting it.
      e.distance -=
        (e.distance - e.spec.range) * Math.min(1, 10 / Math.max(10, this.windup(e) - e.charge));
    }
    if (leap && !misses && e.charge + 10 >= t.leap)
      e.distance = Math.max(t.contact, e.distance - t.leapMeters);
    const attacking = e.charge > 0;
    const parries = this.stats.parries;
    super.advanceEnemy(e);
    if (attacking && !leap && e.spec.ranged && !e.charge)
      this.throws.set(e.uid, (this.throws.get(e.uid) ?? 0) + 1);
    if (leap && !e.charge) {
      this.pursuit.delete(e.uid);
      // A normal attack's rest must not flatten the distance and injury modifiers.
      const travel = distance * t.perMeter + (e.slow ? e.slow * this.rules.parts.legSlow : 0);
      const parried = this.stats.parries > parries;
      e.rest = Math.max(parried ? t.stagger : 0, t.chaseRest + travel);
    }
    if (e.down) e.rest = 0;
    if (attacking && !e.charge && e.rest) this.recoveryEnd.set(e.uid, this.time + e.rest);
  }

  overridesFor(g: BeltWeapon, _selected: string) {
    return g.active ? [] : this.guns.filter((x) => x.active);
  }
  override switchTo(uid: string, selected = '') {
    const g = this.guns.find((x) => x.uid === uid);
    if (
      !g ||
      this.outcome ||
      this.fleeing ||
      (this.started && this.paused) ||
      g.cost > this.cap ||
      (!g.ammo && !this.durability[uid])
    )
      return false;
    if (this.preselected?.weapon !== uid) this.preselected = undefined;
    if (g.active) return true;
    for (const x of this.overridesFor(g, selected)) this.hold(x.uid);
    this.hold(uid);
    return g.active;
  }
  override hold(uid: string) {
    const g = this.guns.find((x) => x.uid === uid);
    if (!g || this.outcome || this.fleeing || (this.started && this.paused)) return;
    if (!g.active) {
      if (this.guns.some((x) => x.active) || g.cost > this.cap || (!g.ammo && !this.durability[uid])) return;
      g.side = g.cost > 1 ? 0 : 1;
      g.delay = this.tuning.draw;
    }
    this.preselected = undefined;
    g.active = !g.active;
    if (!this.allowAuto) g.order = undefined;
    g.once = undefined;
    g.intercept = undefined;
    g.waiting = !g.order;
  }
  mode(g: BeltWeapon) {
    if (!this.allowAuto) return;
    if (this.preselected?.weapon === g.uid) this.preselected = undefined;
    g.auto = !g.auto;
    g.order = g.once = undefined;
    g.waiting = true;
    g.intercept = undefined;
  }
  override current(g: Grip): Order {
    return (this.allowAuto && g.auto ? g.once ?? g.order : undefined) ?? { enemy: '', part: 'body' };
  }
  override aim(enemy: string, part: Part, uid?: string) {
    if (uid) this.target(uid, enemy, part);
  }
  target(uid: string, enemy: string, part: Part, once = false) {
    const g = this.guns.find((x) => x.uid === uid && x.active);
    const e = this.living.find((x) => x.uid === enemy);
    if (
      !g ||
      !e ||
      this.paused ||
      this.fleeing ||
      this.outcome ||
      !this.known(e).some((a) => a.part === part)
    )
      return;
    const order = { enemy, part };
    if (once) {
      if (!g.auto) {
        this.preselected = undefined;
        return;
      }
      if (g.order) g.once = order;
      else this.log('请先建立自动连线');
    } else if (g.auto) {
      g.order = order;
      g.once = undefined;
      g.waiting = false;
    } else {
      if (g.delay && g.progress >= g.cooldown) {
        this.preselected = { weapon: uid, ...order };
        return;
      }
      if (g.delay || g.progress < g.cooldown) return this.log('尚未就绪');
      if (e.distance > g.range) return this.log('超出射程');
      if (!this.prepareShot(g)) return this.log(g.status);
      g.shots++;
      g.progress = 0;
      this.hit(g, e, part);
    }
  }
  override removeDead() {
    if (this.preselected && !this.living.some((e) => e.uid === this.preselected?.enemy)) {
      this.preselected = undefined;
    }
    for (const g of this.guns) {
      if (g.order && !this.living.some((e) => e.uid === g.order?.enemy)) {
        g.order = undefined;
        g.once = undefined;
        g.waiting = true;
      }
      if (g.once && !this.living.some((e) => e.uid === g.once?.enemy)) g.once = undefined;
    }
    if (!this.living.length) this.outcome = 'victory';
  }
  override prepareShot(g: BeltWeapon) {
    if (g.ammo) return super.prepareShot(g);
    if (this.durability[g.uid] < this.tuning.bladeCost) {
      g.active = false;
      g.status = '已损毁';
      return false;
    }
    if (this.stamina < g.stamina) {
      this.energyWait += 10;
      g.status = '缺体力';
      return false;
    }
    this.stamina -= g.stamina;
    this.spend(this.tuning.bladeCost, g.uid);
    g.fired = this.time;
    return true;
  }
  override orderAction(id: string) {
    if (id !== 'kick' && !this.paused && !this.fleeing) super.orderAction(id);
  }
  band(distance: number) {
    const t = this.tuning;
    return distance <= t.contact
      ? '贴脸'
      : distance <= t.near
        ? '近距'
        : distance <= t.far
          ? '中距'
          : '远距';
  }
  override afterHit(g: BeltWeapon, e: Foe, part: Part, effects: string[], damage: number) {
    if (part === 'weak') this.stats.weak++;
    if (damage > 0 && g.precisionBonus && this.preciseHit(e, part)) {
      this.activations.precision++;
      this.trigger(g, 'precisionBonus');
    }
    if (part === 'hand' && g.interruptDamage && effects.includes('打断')) {
      this.activations.interrupt++;
      this.trigger(g, 'interruptDamage');
    }
    if (damage > 0 && part !== 'shell') {
      const launch = g.kind === 'spread' && !e.spec.elite && e.distance <= 2;
      const [min, max] = launch
        ? [4, 6]
        : g.kind === 'spread'
          ? [1.5, 4]
          : g.kind === 'knife'
            ? [0.5, 1.4]
            : [0.8, 2];
      const meters = min + (max - min) * Math.min(1, damage / e.spec.hp);
      e.distance += meters;
      this.knockback.set(e.uid, { start: this.time, meters, launch });
      effects.push((launch ? '击飞 ' : '击退 ') + meters.toFixed(1) + 'm');
      if (e.charge && e.hp) {
        if (launch) {
          e.charge = 0;
          e.rest = e.spec.interruptRest ?? e.spec.rest;
          this.interrupts++;
          effects.push('打断');
        } else if (
          !this.projectile(e) &&
          this.windup(e) - e.charge <= this.perfectWindow(e) &&
          !this.whiffs.has(e.uid)
        ) {
          this.whiffs.add(e.uid);
          effects.push('精准击退');
        } else if (!this.projectile(e)) this.stepIn.add(e.uid);
      }
    }
    if (!e.hp || !e.charge) {
      this.defended.delete(e.uid);
      this.pursuit.delete(e.uid);
      this.whiffs.delete(e.uid);
      this.stepIn.delete(e.uid);
    }
  }
  available(g: BeltWeapon) {
    return (
      !g.delay &&
      g.progress >= g.cooldown &&
      (g.ammo
        ? this.ammo[g.ammo] > 0
        : this.durability[g.uid] >= this.tuning.bladeCost && this.stamina >= g.stamina)
    );
  }
  override cooldownStep(g: Grip) {
    return g.kind === 'spread' && this.living[0]?.distance <= this.tuning.near
      ? 10 / this.tuning.closeDelay
      : 10;
  }
  override tickGun(g: BeltWeapon) {
    if (!g.active || this.fleeing) return;
    // An unassigned grip can become ready, but current() never supplies a global target.
    g.waiting = false;
    const wasReady = this.available(g);
    super.tickGun(g);
    const shot = this.preselected;
    if (shot?.weapon === g.uid && !g.delay) {
      this.preselected = undefined;
      if (!g.auto) this.target(g.uid, shot.enemy, shot.part);
    }
    g.waiting = !g.order;
    if (!wasReady && this.available(g)) this.readyAt.set(g.uid, this.time);
    if (!g.delay && g.progress >= g.cooldown && !g.order)
      g.status = this.available(g)
        ? '就绪'
        : g.ammo
          ? '缺弹'
          : this.durability[g.uid] < this.tuning.bladeCost
            ? '已损毁'
            : '缺体力';
  }
  private preciseHit(e: Foe, part: Part) {
    return part === 'weak' || (part === 'head' && e.distance <= this.rules.parts.headRange);
  }
  override damageRules(g: BeltWeapon, e: Foe, part: Part) {
    const t = this.tuning;
    const range = g.kind !== 'spread' && e.distance > t.far ? t.falloff : 1;
    const precision = this.preciseHit(e, part);
    const multiplier = part === 'weak' ? t.weak : part === 'shell' ? t.shell : 1;
    const p = this.rules.parts;
    const factors = part === 'hand'
      ? ['持械手 ' + p.handDamage,
         e.charge && g.interruptDamage ? '+ 截击 ' + g.interruptDamage :
         !e.charge ? '（未蓄力）' : '']
      : ['基础 ' + g.damage,
         range !== 1 && '× 远距 ' + range,
         multiplier !== 1 && '× 部位 ' + multiplier,
         precision && g.precisionBonus && '× 精准 ' + (1 + g.precisionBonus),
         part === 'legs' && '× 腿 ' + t.legDamage,
         part === 'head' && (e.distance <= p.headRange ? '× 近距头部 ' + p.near : '× 远距头部 ' + p.far),
         g.precisionBonus && !precision && '（未命中近距头部或弱点）'];
    return {
      ...t,
      factors: factors.filter(Boolean).join(' '),
      handDamage: this.rules.parts.handDamage + (e.charge > 0 ? g.interruptDamage : 0),
      base: g.damage * range * multiplier * (precision ? 1 + g.precisionBonus : 1),
    };
  }
  override record(s: Omit<Strike, 'seq' | 'time'>) {
    const g = this.guns.find((g) => g.uid === s.weapon);
    if (s.kind !== 'hurt') {
      const ratio = s.hp / (g?.damage ?? this.tuning.executeDamage);
      s.grade = Math.max(g?.grade ?? 1, g?.ammoGrade ?? 1);
      if (!g) s.source = '处决';
      s.feedback = !s.hp
        ? '免'
        : s.part === 'weak' || !g
          ? '爆'
          : s.effects.includes('打断') || s.effects.includes('跪倒') || ratio > 1
            ? '强'
            : ratio < this.tuning.legDamage || s.part === 'shell'
              ? '弱'
              : '好';
    } else if (this.pursuit.has(s.enemy)) s.source = '追击';
    if (s.kind === 'hurt') {
      const base = this.foes.find(e => e.uid === s.enemy)?.spec.damage;
      s.calculation = '来袭 ' + base + ' → 实伤 ' + s.hp;
    } else if (!g) s.calculation = '处决 ' + this.tuning.executeDamage + ' → 实伤 ' + s.hp;
    super.record(s);
  }
}
