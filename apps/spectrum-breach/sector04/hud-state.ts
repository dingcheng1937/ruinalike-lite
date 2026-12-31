import { slotReadout, type VisorHudRenderInput } from '../../../packages/modules/depth-combat/components/fps/visor-combat-hud.ts';
import type { ArenaEnemy, ArenaEvent, FpsArenaEngine } from '../../../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import { MELEE } from '../../../packages/modules/depth-combat/engine/melee.ts';
import { labels } from '../../../packages/modules/depth-combat/engine/track.ts';
import { duelDefenseHint, duelReadout, names } from './hud.ts';

type Frame = VisorHudRenderInput;
type Tone = 'warm' | 'cold' | 'danger' | 'muted' | 'plain';
export type Cue = { label: string; tone: Tone; key?: string; progress?: number };

// These bands describe the floor only. They never decide whether a strike can land.
export function distanceBand(metres: number) {
  return metres <= 1.2 ? '贴身' : metres <= 1.9 ? '短兵' : metres <= 2.7 ? '中距'
    : metres <= 3.8 ? '突进' : '远程';
}

function distance(a: FpsArenaEngine, enemy: ArenaEnemy) {
  return Math.hypot(enemy.distance, (enemy.lanePosition ?? 0) - (a.corridor?.x ?? a.tactical?.position ?? 0));
}

export function equipment({ engine: a, aim, melee }: Frame) {
  const fists = a.holstered || (a.activeSlot.kind === 'weapon' && a.activeWeapon.paradigm === 'melee'
    && (a.unarmed || melee?.action === a.fistAction));
  const items = a.slots.map((slot, index) => {
    const id = slot.weaponId ?? slot.kind;
    const read = slotReadout(a, slot, aim, 1);
    return { id, name: names[id] ?? slot.label, key: String(index + 1), ...read };
  });
  // With no equipped weapon the engine already provides a numbered fist
  // slot. V cannot holster that slot, so don't advertise a second fist.
  const unarmed = items.findIndex(item => item.id === 'unarmed');
  if (unarmed < 0) items.push({ id: 'unarmed', name: '徒手', key: 'V', text: '', empty: false });
  const index = fists ? (unarmed < 0 ? items.length - 1 : unarmed) : a.activeSlotIndex;
  return { current: items[index], spare: items.filter((_, i) => i !== index) };
}

function defense(a: FpsArenaEngine): Cue {
  if (a.guardBrokenMs > 0 || a.guardNeedsRelease)
    return { label: '破防', key: a.guardNeedsRelease ? '松开空格' : undefined, tone: 'danger' };
  if (a.defenseLocked || a.interaction || a.grabbedByUid) return { label: '防御锁定', tone: 'muted' };
  if (a.tactical?.guardHeld) return { label: '格挡中', tone: 'cold' };
  if (a.stamina < MELEE.parry) return { label: '力竭', tone: 'danger' };
  if (a.stamina < MELEE.block) return a.canAffordParry && a.guardRecoveryMs <= 0
    ? { label: '仅精防', key: '空格', tone: 'warm' } : { label: '无法防御', tone: 'muted' };
  return { label: '格挡', key: '空格', tone: 'plain' };
}

// Only mark the flanks. A body on the centre line already has its own wind-up animation.
function pressure(a: FpsArenaEngine) {
  if (a.interaction || a.outcome || a.grabbedByUid) return;
  const foes = a.livingEnemies.filter(e => !e.downMs && !e.proneMs && !e.stunMs && !e.spec.ranged
    && e.smashBay === undefined && a.corridor?.reachable(e));
  const close = foes.filter(e => distance(a, e) <= 1.9);
  const active = foes.find(e => e.chargeMs > 0);
  if (close.length < 2 && !active) return;
  const side = active ? a.getEnemyLaneSide(active.uid) : undefined;
  const flanks = close.length > 1 ? close.map(e => a.getEnemyLaneSide(e.uid)) : [];
  return { side, crowded: close.length > 1, left: flanks.includes('left'), right: flanks.includes('right') };
}

function meleeSight({ engine: a, hoveredTarget, melee }: Frame) {
  if (!melee || a.interaction || a.grabbedByUid || a.outcome) return;
  const { targets, obstacles, cost, ready } = melee;
  const aimed = targets.find(t => t.foe.uid === hoveredTarget?.enemy.uid);
  const barrel = a.corridor?.yard?.fixedBarrel && obstacles.some(hit => hit.box);
  const direct = barrel || !!aimed || !!melee.part || (!hoveredTarget && targets.some(t => Math.abs(t.angle) < .02));
  const sides = targets.filter(t => t !== aimed && !melee.part && Math.abs(t.angle) >= .02);
  const state = direct ? 'inside' : targets.length ? 'side' : obstacles.length ? 'solid'
    : hoveredTarget ? 'outside' : 'empty';
  const charge = a.meleeCharge;
  const swinging = a.recoveringMelee;
  const limited = !swinging && a.stamina < cost;
  return {
    state, cost, limited, ready: ready && !a.playerAction.isSwitching && !a.playerAction.isReloading,
    zone: melee.duel?.zone, counter: melee.duel?.counter, defense: melee.duel?.defense,
    left: sides.some(t => t.angle < 0), right: sides.some(t => t.angle > 0),
    progress: charge?.progress ?? (swinging ? a.meleeReturnProgress : undefined),
    charging: !!charge,
  };
}

function canShoot({ engine: a, weapon, weaponRaised }: Frame) {
  return !!weaponRaised && a.activeSlot.kind === 'weapon' && weapon.paradigm !== 'melee'
    && (!weapon.drawSeconds || a.drawFraction > 0) && a.playerAction.fireCooldownMs <= 0
    && (a.activeAmmo?.mag ?? 0) > 0 && a.activeItem?.durability !== 0;
}

function targetInfo(input: Frame, shoot: boolean) {
  const { hoveredTarget, engine: a, weapon } = input;
  if (!hoveredTarget || a.interaction || a.grabbedByUid || a.outcome) return;
  const { enemy, part } = hoveredTarget;
  const metres = distance(a, enemy);
  const inRange = shoot && enemy.distance <= weapon.range;
  const interrupt = inRange && part === 'hand' && enemy.chargeMs > 0;
  const advice = interrupt ? '打断' : !inRange ? '' : part === 'head' ? '高伤' : part === 'legs' ? '减速' : '';
  return {
    name: enemy.spec.name, metres, band: distanceBand(metres), part: labels[part], advice, interrupt,
    contact: duelReadout(input),
    hp: Math.max(0, Math.ceil(enemy.hp)), maxHp: enemy.spec.maxHp, stance: enemy.stance / enemy.spec.maxStance,
  };
}

function action(input: Frame, shoot: boolean, sight: ReturnType<typeof meleeSight>): Cue | undefined {
  const { engine: a, weapon, aim, hoveredAxe, grabWarning } = input;
  if (a.outcome || a.interaction || a.grabbedByUid || a.paused) return;
  const low = a.tactical?.crouching;
  if (grabWarning || a.incomingAxes.length) {
    const rush = a.meleeDuel && a.livingEnemies[0]?.tacticalAttack?.retaliation;
    const threat = grabWarning ? rush ? '冲抓' : '扑抓' : '飞斧';
    if (low) return { label: threat + ' · 保持蹲伏', tone: 'cold' };
    if (!grabWarning && hoveredAxe && shoot)
      return { label: (weapon.drawSeconds ? '松开左键截击' : '左键截击') + '  /  E 蹲避', tone: 'warm' };
    return { label: threat + ' · 蹲避', key: 'E', tone: 'danger' };
  }
  if (a.getExecutionTarget()) return { label: '反踢', key: 'F', tone: 'cold' };
  if (a.getProneFinishTarget()) return a.canFinish ? { label: '重创', key: 'F', tone: 'warm' }
    : { label: a.finishWarning, tone: 'danger' };
  if (input.dodging) return { label: '闪避中', tone: 'cold' };
  if (a.playerAction.isSwitching) return { label: '切换中', tone: 'muted' };
  const defense = duelDefenseHint(input);
  if (defense) return defense;
  if (a.meleeWarning) return { label: a.meleeWarning, tone: 'danger' };
  const down = a.livingEnemies.find(e => e.proneMs && e.proneMs > 0);
  if (down) return { label: a.corridor?.withinFinishReach(down) ? '对准倒地敌人' : '靠近倒地敌人', tone: 'warm' };
  if (input.guarding) return;
  if (a.activeSlot.kind === 'heal') {
    if (!a.healCount) return { label: '草药已用完', tone: 'muted' };
    return a.hp >= a.maxHp ? { label: '生命已满', tone: 'plain' } : { label: '使用草药', key: '左键', tone: 'cold' };
  }
  if (a.playerAction.isReloading || aim.reloading) return {
    label: weapon.id === 'crossbow' ? '上弦中' : '装填中', tone: 'warm',
    progress: 1 - aim.reloadTimer / Math.max(.01, aim.reloadDuration),
  };
  if (weapon.resType === 'ammo' && a.activeItem?.durability === 0) return { label: '武器损坏', tone: 'danger' };
  if (weapon.resType === 'ammo' && a.activeAmmo?.mag === 0) {
    if (!a.canReload()) return { label: '弹药耗尽', tone: 'danger' };
    return weapon.id === 'crossbow' ? { label: '等待上弦', tone: 'warm' } : { label: '装填', key: 'R', tone: 'warm' };
  }
  const charge = a.meleeCharge;
  if (charge) {
    if (!charge.ready) return { label: '重击蓄力', tone: 'warm' };
    const prefix = charge.power === 1 ? '满蓄' : '重击';
    if (sight?.state === 'solid') return { label: prefix + ' · 受阻', tone: 'danger' };
    if (sight?.state === 'outside') return { label: prefix + ' · 够不着', tone: 'muted' };
    if (sight?.state === 'empty') return { label: prefix + ' · 未对准', tone: 'muted' };
    if (sight?.zone === 'haft') return { label: '过近 · 斧柄推击', tone: 'warm' };
    if (sight?.counter) return { label: '反击 · 松开右键', tone: 'cold' };
    return { label: prefix + ' · 松开右键', tone: 'warm' };
  }
  if (sight?.limited && sight.state !== 'empty') return { label: '体力不足 · 需 ' + sight.cost, tone: 'danger' };
  if (weapon.drawSeconds && a.drawFraction > 0)
    return { label: a.drawFraction >= .95 ? '满弓 · 松开左键' : '拉弓蓄力', progress: a.drawFraction, tone: 'warm' };
  if (low) return { label: '起身', key: 'E', tone: 'cold' };
}

// Keep the previous result on its own clock. In particular, a whiff never grants an F action.
export class SectorFeedback {
  private owner?: FpsArenaEngine;
  private result?: Cue & { at: number; duration: number };

  observe(a: FpsArenaEngine, events: readonly ArenaEvent[]) {
    const remember = (label: string, tone: Tone, duration = 570) => {
      this.owner = a;
      this.result = { at: a.elapsedMs, duration, label, tone };
    };
    if (events.some(e => e.isQuickKnife)) {
      const hits = events.filter(e => e.isQuickKnife && e.enemyUid);
      const solid = events.find(e => e.isQuickKnife && e.meleeObstacle)?.meleeObstacle;
      if (hits.length) {
        const total = hits.reduce((sum, hit) => sum + (hit.dmg ?? 0), 0);
        const heavy = a.playerAction.active?.swingKind === 'thrust';
        const label = hits[0].duelHit?.title ?? (hits.length > 1 ? '扫中 ' + hits.length + ' 人' : hits[0].part === 'head'
          ? '命中头部' : heavy ? '重击命中' : '命中');
        const stopped = hits[0].duelHit && hits[0].isArmor;
        remember(stopped ? label : label + '  −' + total, stopped ? 'danger' : hits[0].duelHit?.counter ? 'cold' : 'warm');
      } else if (solid) remember(solid.material === 'wall' ? '触墙' : '击中木箱', 'muted');
      else remember(events.some(e => e.meleeMiss === 'just-short') ? '挥空 · 差一点' : '挥空', 'muted', 440);
    }
    for (const ev of events) {
      if (ev.kind === 'heal') remember(ev.label, 'cold');
      else if (ev.meleeMiss === 'enemy-whiff') remember('敌人扑空', 'cold', 520);
      else if (ev.kind === 'axe_intercept') remember('击落飞斧', 'cold');
      else if (ev.kind === 'crouch_evade') remember('蹲避成功', 'cold');
      else if (ev.kind === 'dodge') remember('闪避成功', 'cold');
      else if (ev.kind === 'hurt' || (ev.enemyUid && (ev.kind === 'block' || ev.kind === 'parry'))) {
        const loss = ev.dmg ? '  −' + ev.dmg : '';
        if (ev.kind === 'hurt') remember('受伤' + loss, 'danger');
        else if (ev.kind === 'parry') remember('精防' + loss, 'cold');
        else remember('格挡' + loss, 'warm');
      }
    }
  }

  current(a: FpsArenaEngine) {
    if (this.owner !== a || !this.result) return;
    const age = a.elapsedMs - this.result.at;
    if (age >= 0 && age < this.result.duration) return this.result;
  }
}

// Share the real belt and V holster. The field keeps its own sight, tutorial
// messages and action prompts, so no drill callouts or aim tests are needed.
export function fieldState(input: Frame) {
  const a = input.engine;
  const gear = equipment(input);
  const charge = a.meleeCharge;
  return {
    guard: defense(a), gear, pressure: pressure(a), expanded: false,
    sight: charge ? {
      charging: true, cost: charge.cost, limited: charge.cost > a.stamina,
    } : undefined,
  };
}

export function hudState(input: Frame, feedback: SectorFeedback) {
  const { engine: a } = input;
  const shoot = canShoot(input);
  const sight = meleeSight(input);
  const target = targetInfo(input, shoot);
  const call = a.rpgFocus.callouts[0];
  const previous = feedback.current(a);
  const result = call && call.simTimeMs > (previous?.at ?? -1) && a.elapsedMs - call.simTimeMs < 550
    ? { label: call.title + (call.dmg ? '  −' + call.dmg : ''), tone: 'warm' as const } : previous;
  return {
    sight, target, guard: defense(a), gear: equipment(input), result, pressure: pressure(a),
    expanded: !!input.switchNotice, action: action(input, shoot, sight),
  };
}

export type HudState = ReturnType<typeof hudState>;
