import test from 'node:test';
import assert from 'node:assert/strict';
import { arena } from './sector04-fixture.ts';
import { CEL, encounterMotion } from '../packages/modules/depth-combat/components/fps/encounter-motion.ts';
import { MeleeFeedback } from '../packages/modules/depth-combat/components/fps/melee-feedback.ts';
import { attackWindupMs, type ArenaEvent, type FpsArenaEngine } from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import { AXE, FIST, KNIFE, PIPE, type MeleeAim } from '../packages/modules/depth-combat/engine/melee.ts';

function step(a: FpsArenaEngine, ms: number, aim?: MeleeAim, pattern = [10]) {
  const events: ArenaEvent[] = [];
  for (let i = 0; ms > 0; i++) {
    const delta = Math.min(ms, pattern[i % pattern.length]);
    events.push(...a.advanceFrame(delta, { sampleMeleeAim: () => aim }).events);
    ms -= delta;
  }
  return events;
}

function start(slot = 1) {
  const a = arena('duel');
  if (slot === -1) assert.ok(a.toggleHolster());
  else a.selectSlot(slot);
  return a;
}

function pixel(a: FpsArenaEngine, part: 'head' | 'hand' | 'body' | 'legs' = 'body'): MeleeAim {
  return { hit: { enemyUid: a.enemies[0].uid, part, lx: 70, ly: 145, wx: 640, wy: 360 } };
}

function windup(a: FpsArenaEngine, heavy = false) {
  const e = a.enemies[0];
  for (let i = 0; i < 1200 && !e.chargeMs; i++) a.advanceFrame(10);
  assert.equal(e.tacticalAttack?.windupKind, heavy ? 'heavy' : 'fast');
  return Math.ceil((attackWindupMs(e) - e.chargeMs) / 10) * 10;
}

function retreat(a: FpsArenaEngine, lead: number, heavy = false) {
  if (heavy) step(a, windup(a));
  step(a, windup(a, heavy) - lead);
  a.corridor!.key('KeyS', true);
  const events = step(a, lead);
  a.corridor!.key('KeyS', false);
  return events;
}

test('货梯单挑 · 拳、刀、斧、管射程递增，预览与生效帧共享边界，原四场不变', () => {
  for (const [slot, reach] of [[-1, 1.3], [0, 1.65], [2, 2.05], [1, 2.55]]) {
    for (const offset of [0, .001]) {
      const a = start(slot);
      const e = a.enemies[0];
      e.lanePosition = 0;
      e.distance = reach + offset;
      const aim = pixel(a);
      const preview = a.meleePreview(aim);
      assert.equal(preview.targets.length, Number(!offset));
      assert.equal(preview.justShort, !!offset);
      const before = a.knife;
      assert.ok(a.requestMeleeAttack('light').started);
      const events = step(a, 140, aim);
      assert.equal(events.filter(ev => ev.enemyUid).length, Number(!offset));
      assert.equal(events[0].meleeMiss, offset ? 'just-short' : undefined);
      assert.equal(before - a.knife, offset ? 0 : preview.action.hitCost);
    }
  }
  for (const id of ['mixed', 'infected', 'hunter', 'thrower'] as const) {
    const other = arena(id);
    assert.equal(other.meleeDuel, false);
    assert.equal(other.fistAction, FIST);
    assert.equal(other.realtime?.meleeBreathMs, 2400);
  }
  const old = arena('infected');
  for (const [i, spec] of [KNIFE, PIPE, AXE].entries()) {
    old.selectSlot(i);
    assert.deepEqual(old.meleeSpec, spec);
  }
});

test('货梯单挑 · 走廊允许主动贴身抢拳，原版前进线不移动', () => {
  for (const a of [start(-1), arena('infected')]) {
    a.corridor!.key('KeyW', true);
    step(a, 1000);
    const e = a.enemies[0];
    assert.ok(Math.abs(e.distance - (a.meleeDuel ? 1.1 : 1.55)) < 1e-6);
    if (!a.meleeDuel) continue;
    assert.equal(e.aiState, 'windup');
    assert.equal(a.meleePreview().cost, 12);
    assert.ok(a.requestMeleeAttack('light').started);
    const hit = step(a, 60)[0];
    assert.equal(hit.stoppedAttack, true);
    assert.equal(hit.meleeStopMs, 32);
    assert.equal(e.chargeMs, 0);
    assert.equal(a.stats.interrupts, 1);
    assert.equal(a.getExecutionTarget(), null);
  }
});

test('货梯单挑 · 侧举和过顶各有步幅与收招，接触帧按退步后的位置判定', () => {
  for (const [heavy, lead, damage, reach, recovery] of [
    [false, 80, 12, 1.15, 640], [true, 200, 19, .95, 880],
  ] as const) {
    for (const miss of [false, true]) {
      const a = start();
      const e = a.enemies[0];
      const events = retreat(a, lead - (miss ? 0 : 10), heavy);
      assert.equal(a.hp, 100 - (heavy ? 12 : 0) - (miss ? 0 : damage));
      assert.equal(events.at(-1)?.meleeMiss === 'enemy-whiff', miss);
      assert.equal(!!e.whiffOpen, miss);
      assert.equal(e.recoveryMs, miss ? recovery : 340);
      assert.ok(Math.abs(e.distance - (lead - (miss ? 0 : 10)) * .00225 - reach) < 1e-6);
      assert.equal(a.getExecutionTarget(), null);
      if (miss) {
        const foot = e.distance;
        step(a, recovery - 10);
        assert.equal(e.distance, foot);
        assert.equal(e.whiffOpen, true);
        step(a, 10);
        assert.equal(e.whiffOpen, false);
        assert.equal(e.restMs, 1050);
      }
    }
  }
});

test('货梯单挑 · 挥空后的首次反击只在命中时消费，力竭或擦边落空不能冒领奖励', () => {
  const a = start(0);
  const e = a.enemies[0];
  retreat(a, 150);
  const aim = pixel(a);
  assert.ok(a.meleePreview(aim).duel?.counter);
  a.stamina = 0;
  assert.equal(a.requestMeleeAttack('light').started, false);
  a.stamina = 100;
  assert.ok(a.requestMeleeAttack('light').started);
  assert.equal(step(a, 300, {})[0].kind, 'safe');
  assert.equal(e.whiffOpen, true);
  assert.ok(a.requestMeleeAttack('light').started);
  const counter = step(a, 300, aim)[0];
  assert.equal(counter.duelHit?.counter, true);
  assert.equal(a.stats.counterHits, 1);
  assert.equal(e.whiffOpen, false);
  assert.ok(a.requestMeleeAttack('light').started);
  const next = step(a, 80, aim)[0];
  assert.equal(next.duelHit?.counter, false);
  assert.ok(counter.dmg! > next.dmg!);
  assert.equal(a.stats.counterHits, 1);
});

test('货梯单挑 · 反击以接触时刻为准，最后一帧能打中，晚一帧按普通伤害结算', () => {
  for (const wait of [550, 560]) {
    const a = start();
    retreat(a, 220);
    step(a, wait);
    assert.equal(a.meleePreview().duel?.counter, wait === 550);
    assert.ok(a.requestMeleeAttack('light').started);
    const hit = step(a, 90)[0];
    assert.equal(hit.duelHit?.counter, wait === 550);
    assert.equal(a.stats.counterHits, Number(wait === 550));
  }
});

test('货梯单挑 · 斧柄推开、内段与刃口的伤害和停顿来自同一次空间采样', () => {
  for (const [distance, zone, damage, stop] of [
    [1.2, 'haft', 11, 44], [1.45, undefined, 31, 72], [1.6, 'edge', 36, 84],
  ] as const) {
    const a = start(2);
    const e = a.enemies[0];
    e.lanePosition = 0;
    e.distance = distance;
    assert.equal(a.meleePreview().duel?.zone, zone);
    assert.ok(a.requestMeleeAttack('light').started);
    const hit = step(a, 110)[0];
    assert.equal(hit.duelHit?.zone, zone);
    assert.equal(hit.dmg, damage);
    assert.equal(hit.meleeStopMs, stop);
    assert.ok(Math.abs(e.distance - distance - (zone === 'haft' ? .55 : .4)) < 1e-7);
  }
});

test('货梯单挑 · 高举和侧举的动作、刃光、前冲和踉跄以同一个接触时刻为准', () => {
  for (const high of [false, true]) {
    const a = start();
    const e = a.enemies[0];
    const pose = () => encounterMotion(e, a.elapsedMs, undefined, true);
    if (high) step(a, windup(a));
    const duration = windup(a, high);
    assert.equal(pose().pose, CEL.lift);
    step(a, duration - 310);
    assert.equal(pose().pose, high ? CEL.high : CEL.ready);
    assert.equal(a.meleeGlint(e), 0);
    assert.equal(e.distance, 1.6);
    step(a, 100);
    assert.ok(a.meleeGlint(e) > 0);
    a.corridor!.key('KeyS', true);
    step(a, 130);
    assert.equal(pose().pose, CEL.swing);
    assert.equal(e.visualDistance, e.distance);
    step(a, 60);
    assert.equal(pose().pose, CEL.strike);
    assert.equal(e.whiffOpen, undefined);
    step(a, 20);
    a.corridor!.key('KeyS', false);
    assert.ok(e.whiffOpen);
    step(a, 170);
    assert.equal(pose().pose, CEL.follow);
    const overextended = pose().height;
    step(a, e.recoveryMs!);
    assert.equal(pose().pose, CEL.breath);
    assert.ok(pose().height > overextended);
  }
});

test('货梯单挑 · 战术刀命中头部增伤、刺腿减速削势，普通刺击和完全打空各自结算', () => {
  for (const part of ['head', 'body', 'legs', null] as const) {
    const a = start(0);
    const e = a.enemies[0];
    e.distance = 1.52;
    e.lanePosition = 0;
    const aim = part ? pixel(a, part) : {};
    assert.equal(a.meleePreview(aim).part, part ?? undefined);
    a.requestMeleeAttack('light');
    const event = step(a, 60, aim)[0];
    assert.equal(event.part, part ?? undefined);
    assert.equal(event.dmg ?? 0, part === 'head' ? 24 : part ? 14 : 0);
    assert.equal(e.stance, part === 'legs' ? 28 : part ? 36 : 44);
    assert.equal(e.slowMs > 0, part === 'legs');
    assert.equal(a.stats.headshots, Number(part === 'head'));
    assert.equal(a.stats.legHits, Number(part === 'legs'));
    assert.equal(event.kind, part ? 'hit' : 'safe');
  }
});

test('货梯单挑 · 刺腿只缩短剩余垫步，贴身、出刀太迟或面对重劈仍会受伤', () => {
  for (const [heavy, lead, forward, miss] of [
    [false, 330, 0, true], [false, 330, 80, false], [false, 110, 0, false], [true, 330, 0, false],
  ] as const) {
    const a = start(0);
    const e = a.enemies[0];
    if (heavy) step(a, windup(a));
    step(a, windup(a, heavy) - lead - forward);
    if (forward) {
      a.corridor!.key('KeyW', true);
      step(a, forward);
      a.corridor!.key('KeyW', false);
    }
    const startHp = a.hp;
    assert.ok(a.requestMeleeAttack('light').started);
    const hit = step(a, lead - 10, pixel(a, 'legs')).find(ev => ev.duelHit);
    assert.equal(hit?.stoppedAttack, false);
    assert.equal(a.stats.legHits, 1);
    assert.equal(a.stats.interrupts, 0);
    assert.equal(a.hp, startHp);
    assert.ok(e.chargeMs > 0);
    step(a, 10);
    assert.equal(e.chargeMs, 0);
    assert.equal(!!e.whiffOpen, miss);
    assert.equal(startHp - a.hp, miss ? 0 : heavy ? 19 : 12);
    if (miss) assert.ok(Math.abs(e.distance - 1.33) < 1e-6);
  }
});

test('货梯单挑 · 斧头落下时只有扎到持械手才打断，躯干受伤仍能完成劈砍', () => {
  for (const hand of [false, true]) {
    const a = start(0);
    const e = a.enemies[0];
    step(a, windup(a) - 130);
    const aim = pixel(a, hand ? 'hand' : 'body');
    assert.equal(e.aiState, 'lunge');
    assert.equal(a.meleePreview(aim).duel?.interrupt, hand);
    assert.ok(a.requestMeleeAttack('light').started);
    const events = step(a, 60, aim);
    assert.equal(events[0].stoppedAttack, hand);
    const fx = new MeleeFeedback();
    fx.contact(events, false, [e], { tool: 'knife', heavy: false, frames: [] });
    assert.equal(fx.reactions.has(e.uid), hand);
    assert.equal(fx.weaponMs, 38);
    step(a, 100);
    assert.equal(a.hp, hand ? 100 : 88);
    assert.equal(a.stats.interrupts, Number(hand));
    assert.equal(e.chargeMs, 0);
    assert.equal(e.tacticalAttack, undefined);
    assert.equal(e.attackSettled, true);
  }
});

test('货梯单挑 · 已经举防但退开不扣费，精防仍能反踢再追近重创', () => {
  for (const evade of [true, false]) {
    const a = start();
    const e = a.enemies[0];
    step(a, windup(a) - 200);
    const original = a.knife;
    if (evade) a.corridor!.key('KeyS', true);
    assert.ok(a.requestGuard());
    step(a, 200);
    a.releaseGuard();
    if (evade) {
      assert.deepEqual([a.hp, a.stamina, a.knife, a.stats.parries], [100, 100, original, 0]);
      assert.equal(a.getExecutionTarget(), null);
      assert.equal(e.whiffOpen, true);
      continue;
    }
    assert.equal(a.stats.parries, 1);
    assert.equal(a.getExecutionTarget(), e);
    a.triggerExecute();
    step(a, 680);
    assert.equal(e.hp, 194);
    assert.ok(e.proneMs);
    assert.equal(a.getProneFinishTarget(), null);
    a.corridor!.key('KeyW', true);
    step(a, 940);
    a.corridor!.key('KeyW', false);
    assert.equal(a.getProneFinishTarget(), e);
    a.triggerExecute();
    step(a, 920);
    assert.equal(a.stats.executions, 2);
    assert.equal(e.hp, 118);
  }
});

test('货梯单挑 · 格挡、扑抓和撞箱不产生挥空反击', () => {
  const a = start();
  const time = windup(a);
  a.requestGuard();
  step(a, time);
  assert.equal(a.stats.blocks, 1);
  assert.ok(!a.enemies[0].whiffOpen);
  const grab = start();
  const e = grab.enemies[0];
  e.attackIndex = 3;
  grab.tactical!.toggleCrouch();
  step(grab, 4490);
  assert.ok(e.grabMissMs);
  assert.ok(!e.whiffOpen);
  const box = start();
  box.enemies[0].lanePosition = box.corridor!.x = 2.68;
  box.enemies[0].distance = 3.5;
  assert.equal(box.meleePreview().duel, undefined);
  box.requestMeleeAttack('light');
  assert.ok(step(box, 100).some(ev => ev.meleeObstacle));
  assert.equal(box.stats.counterHits, 0);
});

test('货梯单挑 · 诱空后蓄力斧反击跨渲染帧率一致，无双扣与第二次接触', () => {
  const play = (pattern: number[]) => {
    const a = start(2);
    const advance = (ms: number) => step(a, ms, undefined, pattern);
    advance(4030);
    a.corridor!.key('KeyS', true);
    a.beginMeleeCharge();
    advance(260);
    a.corridor!.key('KeyS', false);
    assert.ok(a.meleePreview().duel?.counter);
    assert.equal(a.meleePreview().duel?.zone, 'edge');
    const cost = a.meleeCharge!.cost;
    const before = a.knife;
    assert.ok(a.requestMeleeAttack('thrust').started);
    const events = advance(1200).filter(e => e.isQuickKnife);
    assert.equal(events.length, 1);
    assert.equal(events[0].duelHit?.counter, true);
    assert.equal(events[0].meleeStopMs, 120);
    assert.equal(before - a.knife, AXE.heavy.hitCost);
    assert.ok(Math.abs(a.stamina - (100 - cost + 12)) < 1e-6);
    assert.equal(a.stats.counterHits, 1);
    const e = a.enemies[0];
    return [a.hp, e.hp, e.distance, a.stats, a.stamina, e.downMs, events];
  };
  assert.deepEqual(play([7, 13, 31, 9, 45]), play([10]));
  assert.deepEqual(play([1000 / 30]), play([1000 / 144]));
});
