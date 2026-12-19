import type { DepthCombatRequest } from '../hooks.ts';
import type { DepthCombatResult } from './combat-engine.ts';

type Rules = NonNullable<DepthCombatRequest['encounter']['duel']>;
export type Part = keyof Rules['parts'];
export type Pack = 'fast' | 'shield' | 'bare';
export type Choice = 'kick' | 'heal' | 'fire' | 'leave' | 'skip';

export class Duel {
  rules: Rules;
  weapon: 'pistol' | 'shotgun';
  request: DepthCombatRequest;
  pack: Pack;
  hp: number;
  enemy: number;
  stance: number;
  ammo: number;
  shield: boolean;
  target: Part = 'legs';
  phase: 'danger' | 'running' | 'knee' | 'done' = 'danger';
  outcome?: DepthCombatResult['outcome'];
  hold = false;
  fleeing = false;
  elapsed = 0;
  progress = 0;
  rest = 0;
  axe: number;
  shots = 0;
  kicks = 0;
  knees = 0;
  blocks = 0;
  hurt = 0;
  healed = false;
  message = '';

  constructor(req: DepthCombatRequest, pack: Pack, weapon: 'pistol' | 'shotgun' = 'pistol') {
    this.request = req;
    const rules = req.encounter.duel!;
    this.weapon = weapon === 'shotgun' && rules.shotgun && req.availableWeapons.includes('shotgun') ? 'shotgun' : 'pistol';
    this.rules = this.weapon === 'shotgun' ? { ...rules, ...rules.shotgun } : rules;
    this.pack = pack === 'shield' && !req.hasBarrier ? 'bare' : pack;
    this.shield = this.pack === 'shield';
    this.hp = req.playerHp;
    this.enemy = req.enemiesSnapshot?.[0]?.hp ?? rules.hp;
    this.stance = rules.stance;
    this.ammo = req.ammo[this.weapon].mag + req.ammo[this.weapon].reserve;
    this.axe = rules.windup;
  }

  get cooldown() { return this.pack === 'fast' ? this.rules.fast : this.rules.cooldown; }
  get nextShot() { return this.hold || this.fleeing || !this.ammo ? Infinity : this.cooldown - this.progress; }
  get medicine() { return this.pack === 'fast' && !this.healed ? this.request.medicalItems[0] : undefined; }

  preview(part: Part) {
    const [hit, stagger] = this.rules.parts[part];
    if (this.nextShot >= this.rest + this.axe) {
      return this.shield ? '路障抵挡' : '敌先结算 · 无法打断';
    }
    if (hit >= this.enemy) return '先手击杀';
    if (stagger >= this.stance) return '击破架势 · 跪倒';
    if (part === 'hand' && this.nextShot >= this.rest) return '先手打断';
    return this.shield ? '命中 · 路障抵挡' : '命中 · 未打断';
  }

  resume() {
    if (this.phase === 'danger') this.phase = 'running';
  }

  leave() {
    if (this.phase === 'knee') this.finish('evacuated');
    else if (!this.outcome) {
      this.fleeing = true;
      this.resume();
    }
  }

  private finish(outcome: DepthCombatResult['outcome']) {
    this.outcome = outcome;
    this.phase = 'done';
  }

  private resetAxe() {
    this.rest = this.rules.rest;
    this.axe = this.rules.windup;
  }

  private shoot() {
    const [hit, stagger] = this.rules.parts[this.target];
    this.shots++;
    this.ammo--;
    this.progress = 0;
    this.enemy = Math.max(0, this.enemy - hit);
    this.stance = Math.max(0, this.stance - stagger);
    this.message = '命中 −' + hit + '  /  架势 −' + stagger;
    if (!this.enemy) this.finish('victory');
    else if (!this.stance) {
      this.phase = 'knee';
      this.knees++;
      this.message = '架势击破 · 飞斧取消';
    } else if (this.target === 'hand' && !this.rest) {
      this.resetAxe();
      this.message = '持械手命中 · 飞斧打断';
    }
  }

  choose(action: Choice) {
    if (this.phase !== 'knee') return;
    if (action === 'leave') return this.leave();
    if (action === 'heal') {
      if (!this.medicine || this.hp >= this.request.maxHp) return;
      this.hp = Math.min(this.request.maxHp, this.hp + this.medicine.healAmount);
      this.healed = true;
    }
    if (action === 'fire' && !this.ammo) return;
    this.stance = this.rules.stance;
    this.resetAxe();
    this.rest += this.rules.windup + this.rules.rest;
    this.phase = 'running';
    this.message = '敌人失去一轮行动';
    if (action === 'kick') {
      this.kicks++;
      this.enemy = Math.max(0, this.enemy - this.rules.kick);
      if (!this.enemy) this.finish('victory');
    }
    if (action === 'fire') this.shoot();
  }

  // Advance directly to the next event. A simultaneous axe precedes the shot.
  advance(ms: number) {
    while (ms > 0 && this.phase === 'running') {
      const dt = Math.min(ms, this.nextShot, this.rest || this.axe);
      this.elapsed += dt;
      ms -= dt;
      if (Number.isFinite(this.nextShot)) this.progress += dt;
      if (this.rest) {
        this.rest -= dt;
        if (!this.rest && !this.fleeing) this.phase = 'danger';
      } else {
        this.axe -= dt;
        if (!this.axe) {
          if (this.shield) {
            this.shield = false;
            this.blocks++;
            this.message = '路障破裂 · 伤害抵挡';
          } else {
            this.hp = Math.max(0, this.hp - this.rules.damage);
            this.hurt += this.rules.damage;
            this.message = '飞斧命中 −' + this.rules.damage;
          }
          if (!this.hp) return this.finish('defeated');
          if (this.fleeing) return this.finish('evacuated');
          this.resetAxe();
        }
      }
      if (this.nextShot === 0) {
        this.shoot();
        if (this.rest && !this.outcome && this.stance) this.phase = 'running';
      }
    }
  }

  result(): DepthCombatResult {
    if (!this.outcome) throw new Error('战斗尚未结束');
    const req = this.request;
    const pool = { ...req.ammo[this.weapon] };
    pool.reserve -= Math.max(0, this.shots - pool.mag);
    pool.mag = Math.max(0, pool.mag - this.shots);
    const inventoryDelta: Record<string, number> = {};
    if (this.blocks) inventoryDelta.portable_barrier = -1;
    if (this.healed) inventoryDelta[req.medicalItems[0].id] = -1;
    return {
      outcome: this.outcome, nextHp: this.hp, nextKnifeDurability: req.knifeDurability,
      nextAmmo: { ...req.ammo, [this.weapon]: pool }, inventoryDelta,
      remainingEnemies: this.outcome === 'evacuated' ? [{
        ...req.encounter.wave[0], uid: 'E1', hp: this.enemy, maxHp: this.rules.hp,
      }] : [],
      stats: {
        shotsFired: this.shots, shotsHit: this.shots, weakpointHits: 0, staggers: this.knees,
        parries: 0, blocks: this.blocks, meleeExecutions: this.kicks, axesShotDown: 0,
        kills: Number(this.outcome === 'victory'), damageTaken: this.hurt, healsUsed: Number(this.healed),
        railTargetsHit: 0, coversDestroyed: this.blocks, bossCancels: 0, latchersCleared: 0,
        pistolShots: this.weapon === 'pistol' ? this.shots : 0,
        shotgunShots: this.weapon === 'shotgun' ? this.shots : 0, knifeSpent: 0, evacuated: this.outcome === 'evacuated',
      },
    };
  }
}

export function playDuel(req: DepthCombatRequest, goal: DepthCombatResult['outcome']) {
  const battle = new Duel(req, 'fast', req.availableWeapons.includes('pistol') ? 'pistol' : 'shotgun');
  battle.hold = goal === 'defeated';
  while (!battle.outcome) {
    if (battle.phase === 'knee') {
      battle.target = 'body';
      battle.choose(goal === 'evacuated' ? 'leave' : 'kick');
    } else {
      if (!battle.ammo && !battle.hold) battle.leave();
      else if (!battle.shots && battle.enemy > battle.rules.parts.body[0]) battle.target = 'hand';
      else battle.target = battle.enemy <= battle.rules.parts.body[0] ? 'body' : 'legs';
      battle.resume();
      battle.advance(Math.min(battle.nextShot, battle.rest || battle.axe));
    }
  }
  return battle.result();
}
