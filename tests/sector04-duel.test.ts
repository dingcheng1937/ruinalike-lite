import test from 'node:test';
import assert from 'node:assert/strict';
import { arena } from './sector04-fixture.ts';
import { CEL, encounterMotion } from '../packages/modules/depth-combat/components/fps/encounter-motion.ts';
import { MeleeFeedback } from '../packages/modules/depth-combat/components/fps/melee-feedback.ts';
import { duelImpactFrame, readDuelImpact, type DuelStrike } from '../packages/modules/depth-combat/components/fps/duel-impact.ts';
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

function start(slot = 1, id: 'duel' | 'veteran' = 'duel') {
  const a = arena(id);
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
    assert.ok(e.downMs && !e.duelGuard);
    return [a.hp, e.hp, e.distance, a.stats, a.stamina, e.downMs, events];
  };
  assert.deepEqual(play([7, 13, 31, 9, 45]), play([10]));
  assert.deepEqual(play([1000 / 30]), play([1000 / 144]));
});

// Enter through the regular room and movement controls. No guard state or
// attack timers are injected. The first pipe swing lands at 390 ms.
function drawGuard(id: 'duel' | 'veteran' = 'duel', knife = false) {
  const a = start(knife ? 0 : 1, id);
  a.corridor!.key('KeyW', true);
  step(a, knife ? 610 : 300);
  assert.ok(a.requestMeleeAttack('light').started);
  step(a, knife ? 340 : 480, pixel(a));
  a.corridor!.key('KeyW', false);
  assert.equal(a.enemies[0].aiState, 'guard');
  return a;
}

// Read the same fixed-tick callback as the live view. The sample point is
// deliberately independent of the swing and is never used for collision.
function captureBlow(a: FpsArenaEngine, held = 0, pattern = [10]) {
  let strike: DuelStrike | undefined;
  if (held) {
    a.beginMeleeCharge();
    step(a, held);
  }
  assert.ok(a.requestMeleeAttack(held ? 'thrust' : 'light').started);
  for (let i = 0; i < 30; i++) {
    const { events } = a.advanceFrame(pattern[i % pattern.length], {
      sampleMeleeAim: () => pixel(a),
      onMeleeStrikeSettled(action, [event]) {
        strike = readDuelImpact(a, action, event, { x: 0, y: 1, z: 2, labelSide: -1 }, 1);
      },
    });
    if (events.some(ev => ev.isQuickKnife)) break;
  }
  return strike;
}

test('货梯受击 · 顿帧只压住前景，闪白与飞溅各自退场，未命中没有撞击', () => {
  assert.equal(captureBlow(start()), undefined);
  for (const pattern of [[10], [7, 13, 31, 9, 45]]) {
    const a = start();
    a.corridor!.key('KeyW', true);
    step(a, 300);
    const hit = captureBlow(a, 0, pattern);
    assert.ok(hit);
    assert.deepEqual([hit.at, hit.stop, hit.damage, hit.tool], [390, 56, 18, 'pipe']);
    step(a, 420 - a.elapsedMs);
    const frame = duelImpactFrame(hit, a, false)!;
    assert.deepEqual([frame.age, frame.hand, frame.stopMs, frame.spray, frame.sparks], [30, 0, 26, true, false]);
    assert.ok(frame.flash > 0 && frame.number && frame.wave && frame.trail);
    const reduced = duelImpactFrame(hit, a, true)!;
    assert.ok(reduced.number && !reduced.spray && !reduced.trail && !reduced.sparks && reduced.flash < frame.flash);
    step(a, 30);
    const release = duelImpactFrame(hit, a, false)!;
    assert.ok(release.hand > 0 && !release.flash && !release.stopMs && release.spray);
    step(a, 330);
    assert.equal(duelImpactFrame(hit, a, false)?.live, false);
    assert.equal(a.enemies[0].aiState, 'guard');
    assert.equal(a.enemies[0].hp, 232);
    step(a, 70);
    assert.equal(duelImpactFrame(hit, a, false), undefined);
  }
});

test('货梯受击 · 贴身斧柄只有钝击，后退到刃口区才出切痕', () => {
  for (const [distance, damage, stop, spray] of [[1.2, 11, 44, false], [1.6, 36, 84, true]] as const) {
    const a = start(2);
    a.enemies[0].lanePosition = 0;
    a.enemies[0].distance = distance;
    const frame = duelImpactFrame(captureBlow(a), a, false);
    assert.ok(frame?.wave && frame.number);
    assert.deepEqual([frame.damage, frame.stopMs, frame.spray], [damage, stop, spray]);
  }
});

test('货梯受击 · 架防只弹刀，蓄力跨过原门槛才有破防伤害和双层碎屑', () => {
  for (const held of [0, 500, 510, 810]) {
    const a = drawGuard();
    const hit = captureBlow(a, held);
    assert.ok(hit);
    const frame = duelImpactFrame(hit, a, false)!;
    const broken = held >= 510;
    assert.equal(frame.kind, broken ? 'break' : 'guard');
    assert.equal(frame.damage, 232 - a.enemies[0].hp);
    assert.equal(frame.strong, broken);
    assert.equal(frame.number, broken);
    assert.equal(frame.spray, broken);
    assert.ok(frame.metal && frame.sparks);
    assert.ok(!duelImpactFrame(hit, a, true)?.sparks);
    assert.equal(frame.stopMs, broken ? 88 : 48);
    step(a, 140);
    assert.ok(broken ? a.enemies[0].downMs : a.enemies[0].tacticalAttack?.isGrab);
  }
});

test('货梯反制 · 四种武器顶着连打都先被抓，不能直接接踢飞或倒地重创', () => {
  for (const id of ['duel', 'veteran'] as const) for (const slot of [-1, 0, 1, 2]) {
    const a = start(slot, id);
    const e = a.enemies[0];
    const aim = pixel(a);
    a.corridor!.key('KeyW', true);
    for (let i = 0; i < 150 && !a.grabbedByUid && e.hp && a.hp; i++) {
      assert.equal(a.getExecutionTarget(), null);
      assert.equal(a.getProneFinishTarget(), null);
      if (a.meleePreview(aim).targets.length) a.requestMeleeAttack('light');
      step(a, 100, aim, [7, 13, 31, 9, 40]);
    }
    assert.equal(a.grabbedByUid, e.uid, id + ' ' + slot);
    assert.equal(a.stats.executions, 0);
  }
});

test('货梯反制 · 架防仍损少量韧性，敌方精防回韧且延长玩家收招，均弹刀不出血', () => {
  for (const id of ['duel', 'veteran'] as const) {
    const a = drawGuard(id);
    const e = a.enemies[0];
    const perfect = id === 'veteran';
    assert.equal(e.spec.maxStance, 44);
    assert.equal(e.hp, 232);
    const stance = e.stance;
    const defense = perfect ? 'parry' : 'block';
    assert.equal(a.meleePreview().duel?.defense, defense);
    assert.ok(a.requestMeleeAttack('light').started);
    const [hit] = step(a, 90);
    assert.equal(hit.duelHit?.defense, defense);
    assert.equal(hit.label, perfect ? '被精防' : '被格挡');
    assert.ok(hit.isArmor && !hit.isCrit && !hit.dmg);
    assert.deepEqual([e.hp, a.stats.damageDealt, a.stats.parries, a.knife], [232, 18, 0, 56]);
    assert.ok(perfect ? e.stance > stance : e.stance < stance && e.stance > stance - 6);
    assert.equal(a.playerAction.active?.recoveryTotalMs, perfect ? 570 : 390);
    const fx = new MeleeFeedback();
    fx.contact([hit], false, [e], { tool: 'pipe', heavy: false, frames: [] });
    assert.deepEqual([fx.weaponMs, fx.wounds.size, fx.reactions.size], [perfect ? 86 : 48, 0, 0]);
  }
});

test('货梯反制 · 金色窗口以接触帧为界，停手能等架防自然结束', () => {
  for (const wait of [110, 120]) {
    const a = drawGuard('veteran');
    step(a, wait);
    const defense = wait === 110 ? 'parry' : 'block';
    assert.equal(a.meleePreview().duel?.defense, defense);
    assert.ok(a.requestMeleeAttack('light').started);
    assert.equal(step(a, 90)[0].duelHit?.defense, defense);
    assert.equal(a.enemies[0].tacticalAttack?.isGrab ?? false, wait === 120);
  }
  const a = drawGuard();
  step(a, 1100);
  const e = a.enemies[0];
  assert.equal(e.duelGuard, undefined);
  assert.ok(!e.tacticalAttack?.retaliation && !a.grabbedByUid);
  assert.equal(e.hp, 232);
});

test('货梯反制 · 冲抓扛住后续轻击，锁招后下蹲和后撤均能躲过，不白送破势', () => {
  for (const answer of ['attack', 'duckEarly', 'duck', 'retreat']) {
    const a = drawGuard();
    const e = a.enemies[0];
    assert.ok(a.requestMeleeAttack('light').started);
    step(a, 90);
    assert.equal(e.duelGuard?.reply, 'grab');
    if (answer === 'duckEarly') a.toggleCrouch();
    step(a, 170);
    assert.ok(e.tacticalAttack?.retaliation && e.tacticalAttack.isGrab);
    if (answer === 'attack') {
      step(a, 250);
      assert.ok(a.requestMeleeAttack('light').started);
      const [hit] = step(a, 100);
      assert.equal(hit.duelHit?.defense, 'braced');
      assert.ok(hit.dmg && hit.dmg < 18 && !hit.stoppedAttack);
      step(a, 400);
      assert.equal(a.grabbedByUid, e.uid);
      assert.equal(e.stance, e.spec.maxStance);
    } else {
      if (answer === 'retreat') a.corridor!.key('KeyS', true);
      if (answer === 'duck') a.toggleCrouch();
      const events = step(a, 730);
      assert.ok(!a.grabbedByUid && !e.whiffOpen);
      assert.equal(a.hp, 100);
      assert.ok(e.stance < e.spec.maxStance);
      if (answer === 'retreat') assert.ok(events.some(ev => ev.label === '冲抓扑空'));
      else {
        assert.ok(e.grabMissMs);
        assert.equal(a.stats.crouchEvades, answer === 'duck' ? 1 : 0);
      }
    }
    assert.equal(a.getExecutionTarget(), null);
  }
});

test('货梯反制 · 贴身不松手会被主动冲抓，连按 F 挣脱后不能一棍续踢，下一轮换反劈', () => {
  const a = drawGuard();
  const e = a.enemies[0];
  a.corridor!.key('KeyW', true);
  step(a, 770);
  assert.ok(e.tacticalAttack?.retaliation && e.tacticalAttack.isGrab);
  step(a, 650);
  assert.equal(a.grabbedByUid, e.uid);
  for (let i = 0; i < 24 && a.interaction; i++) {
    if (a.canStruggle) a.triggerExecute();
    step(a, 100);
  }
  assert.ok(!a.grabbedByUid && !a.interaction && a.hp < 100);
  let sawCut = false;
  for (let i = 0; i < 32; i++) {
    if (a.meleePreview().targets.length) a.requestMeleeAttack('light');
    step(a, 100);
    assert.ok(!e.downMs && !a.getExecutionTarget() && !a.getProneFinishTarget());
    if (e.tacticalAttack?.retaliation) {
      assert.equal(e.tacticalAttack.name, '压身反劈');
      sawCut = true;
    }
  }
  assert.ok(sawCut && !a.grabbedByUid && a.stats.executions === 0);
});

test('货梯反制 · 提前蹲守或蹲着打架防会吃压身反劈，真实受伤后敌人才回满韧性', () => {
  for (const hitGuard of [false, true]) {
    const a = drawGuard();
    const e = a.enemies[0];
    a.toggleCrouch();
    step(a, 200);
    if (hitGuard) assert.ok(a.requestMeleeAttack('light').started);
    step(a, 500);
    assert.equal(e.tacticalAttack?.name, '压身反劈');
    assert.ok(e.stance < e.spec.maxStance);
    step(a, 650);
    assert.deepEqual([a.hp, e.stance], [88, e.spec.maxStance]);
  }
});

test('货梯反制 · 正面满蓄钢管和斧刃都留下少量韧性，不能一击破势', () => {
  for (const slot of [1, 2]) {
    const a = start(slot);
    const e = a.enemies[0];
    a.corridor!.key('KeyW', true);
    step(a, 300);
    a.corridor!.key('KeyW', false);
    a.beginMeleeCharge();
    step(a, 800);
    assert.equal(a.meleeCharge?.power, 1);
    assert.ok(a.requestMeleeAttack('thrust').started);
    const [hit] = step(a, 150);
    assert.ok(hit.dmg && !hit.duelHit?.counter && !e.downMs);
    assert.equal(e.stance, slot === 1 ? 6 : 8);
  }
});

test('货梯反制 · 钢管蓄力达到一半才能破防，破势后仍须走近才能踢', () => {
  for (const wait of [500, 510]) {
    const a = drawGuard();
    const e = a.enemies[0];
    a.beginMeleeCharge();
    step(a, wait);
    const defense = wait === 510 ? 'break' : 'block';
    assert.equal(a.meleePreview().duel?.defense, defense);
    assert.ok(a.requestMeleeAttack('thrust').started);
    const [hit] = step(a, 230);
    assert.equal(hit.duelHit?.defense, defense);
    assert.equal(a.getExecutionTarget(), null);
    if (wait === 510) {
      assert.ok(e.downMs && !e.duelGuard && !e.tacticalAttack && e.hp < 232);
      a.corridor!.key('KeyW', true);
      step(a, 660);
      assert.equal(a.getExecutionTarget(), e);
    } else assert.ok(e.tacticalAttack?.isGrab && !e.downMs && e.hp === 232);
  }
});

test('货梯反制 · 战术刀绕过两种架防刺腿，刺头被挡没有暴击、伤口或重复扣费', () => {
  for (const id of ['duel', 'veteran'] as const) for (const part of ['head', 'legs'] as const) {
    const a = drawGuard(id, true);
    const e = a.enemies[0];
    const aim = pixel(a, part);
    const marks = e.decals.length;
    const defense = part === 'legs' ? 'low' : id === 'veteran' ? 'parry' : 'block';
    assert.equal(a.meleePreview(aim).duel?.defense, defense);
    assert.ok(a.requestMeleeAttack('light').started);
    const [hit] = step(a, 140, aim);
    assert.equal(hit.duelHit?.defense, defense);
    assert.deepEqual([a.knife, a.stats.headshots, a.stats.legHits], [56, 0, part === 'legs' ? 1 : 0]);
    if (part === 'legs') {
      assert.ok(e.slowMs && !e.duelGuard && !e.tacticalAttack && e.hp === 222);
    } else {
      assert.ok(!hit.isCrit && hit.isArmor);
      assert.deepEqual([e.decals.length, e.hp], [marks, 236]);
    }
  }
});

test('货梯反制 · 被精防仍能格挡或精防反劈，吃刀后下次架防处于精防冷却', () => {
  for (const answer of ['block', 'parry', 'none']) {
    const a = drawGuard('veteran');
    const e = a.enemies[0];
    assert.ok(a.requestMeleeAttack('light').started);
    step(a, answer === 'parry' ? 510 : 260);
    assert.equal(e.tacticalAttack?.name, '精防反劈');
    assert.equal(a.isEnemyInYellowWindow(e), answer === 'parry');
    if (answer !== 'none') assert.ok(a.requestGuard());
    step(a, 500);
    assert.equal(a.hp, answer === 'none' ? 88 : 100);
    assert.equal(a.stats.parries, answer === 'parry' ? 1 : 0);
    assert.equal(a.getExecutionTarget(), answer === 'parry' ? e : null);
    if (answer === 'block') assert.ok(e.stance < e.spec.maxStance);
    if (answer === 'none') {
      step(a, 660);
      assert.ok(a.requestMeleeAttack('light').started);
      step(a, 300);
      assert.equal(e.duelGuard?.veteran, false);
      assert.equal(a.meleePreview().duel?.defense, 'block');
    }
  }
});
