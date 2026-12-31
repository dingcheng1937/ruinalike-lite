import test from 'node:test';
import assert from 'node:assert/strict';
import { arena } from './sector04-fixture.ts';
import { handMotion } from '../apps/spectrum-breach/sector04/hand-motion.ts';
import type { FpsArenaEngine } from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';

function until(engine: FpsArenaEngine, predicate: () => boolean) {
  const start = engine.elapsedMs;
  while (!predicate()) {
    assert.ok(!engine.outcome && engine.elapsedMs - start < 16000, 'encounter stalled');
    engine.advanceFrame(10);
  }
  return engine.elapsedMs - start;
}

test('04 · 同一动作时钟，接近变慢，斜劈与突进轨迹沿用正常速度', () => {
  for (const id of ['infected', 'hunter'] as const) {
    const current = arena(id);
    const original = arena(id, false, false);
    assert.equal(current.toggleTacticalFocus(), false);
    assert.equal(current.advanceFrame(100).steps, 10);
    original.advanceFrame(100);
    const approach = (a: FpsArenaEngine) => until(a, () => a.enemies[0].chargeMs > 0);
    assert.ok(approach(current) > approach(original) * 1.6);
    const trace = (a: FpsArenaEngine) => {
      const positions = [];
      const actor = a.enemies[0];
      while (actor.chargeMs && positions.length < 200) {
        positions.push([actor.chargeMs, actor.distance]);
        a.advanceFrame(10);
      }
      return positions;
    };
    assert.deepEqual(trace(current), trace(original));
    assert.equal(current.enemies[0].restMs, 2400);
    assert.equal(current.enemies[0].recoveryMs, 340);
    assert.ok(arena(id, false).toggleTacticalFocus(), 'v2 对照可用');
  }
});

test('04 · 格挡只结算一次，收招与喘息分开，喘息时玩家可行动', () => {
  const a = arena('infected');
  const actor = a.enemies[0];
  until(a, () => actor.chargeMs > 0);
  assert.ok(a.triggerGuard());
  until(a, () => !actor.chargeMs);
  assert.deepEqual([a.hp, a.knife, a.stamina, actor.recoveryMs], [100, 54, 80, 450]);
  assert.equal(until(a, () => !actor.recoveryMs), 450);
  assert.equal(actor.restMs, 2400);
  a.releaseGuard();
  assert.ok(a.requestSlotSwitch(0));
  const start = a.elapsedMs;
  until(a, () => a.activeWeapon.id === 'combat_knife');
  assert.ok(actor.restMs > 0);
  assert.equal(a.hp, 100);
  assert.equal(a.interaction, undefined);
  until(a, () => !!actor.chargeMs);
  assert.equal(a.elapsedMs - start, 2410);
  assert.equal(actor.tacticalAttack?.windupKind, 'heavy');
  assert.equal(until(a, () => !actor.chargeMs), 880);
});

test('04 · 侧翼也减速，三人都能取得出手机会，飞斧在喘息中全速抵达', () => {
  const a = arena('mixed');
  const old = arena('mixed', false, false);
  for (const c of [a, old]) for (let i = 0; i < 200; i++) c.advanceFrame(10);
  assert.ok(a.enemies[1].distance > old.enemies[1].distance);
  const order = [];
  let last = 0;
  for (let i = 0; i < 3; i++) {
    until(a, () => a.enemies.some(e => e.chargeMs > 0));
    assert.ok(a.elapsedMs - last >= a.realtime!.groupGapMs);
    const actor = a.enemies.find(e => e.chargeMs > 0)!;
    order.push(actor.spec.id);
    until(a, () => !actor.chargeMs);
    last = a.elapsedMs;
  }
  assert.deepEqual(order, ['infected', 'hunter', 'thrower']);
  assert.equal(a.incomingAxes[0].durationMs, 950);
  const hp = a.hp;
  assert.equal(until(a, () => !a.incomingAxes.length), 940); // Release tick includes the first 10 ms.
  assert.ok(a.hp < hp);
  assert.ok(a.enemies[2].restMs > 0);
});

test('04 · 投掷前摇沿用原值，慢速目镜 v2 只留在原入口', () => {
  const release = (a: FpsArenaEngine) => {
    until(a, () => !!a.enemies[0].chargeMs);
    const time = until(a, () => !!a.incomingAxes.length);
    return [time, a.incomingAxes[0].durationMs];
  };
  assert.deepEqual(release(arena('thrower')), release(arena('thrower', false, false)));
  assert.deepEqual(release(arena('thrower', false)), [3610, 1568]);
});

test('04 · 仅在前摇中射中持械手才提示打断，已经离手的飞斧不消失', () => {
  for (const id of ['mixed', 'thrower'] as const) {
    for (const windingUp of [false, true]) {
      const a = arena(id);
      const enemy = a.enemies[0];
      assert.ok(enemy.spec.parts.includes('hand'));
      if (windingUp) until(a, () => enemy.chargeMs > 0);
      const events = a.fireWeapon(a.activeWeapon, [{ enemyUid: enemy.uid, part: 'hand' }]);
      assert.equal(a.recordRpgEvents(events)[0].title, windingUp ? '打断' : '命中持械手');
      assert.equal(a.stats.interrupts, Number(windingUp));
      assert.equal(enemy.chargeMs, 0);
      assert.equal(a.incomingAxes.length, 0);
    }
  }
  const a = arena('thrower');
  until(a, () => a.incomingAxes.length > 0);
  const axe = a.incomingAxes[0];
  a.fireWeapon(a.activeWeapon, [{ enemyUid: a.enemies[0].uid, part: 'hand' }]);
  assert.equal(a.stats.interrupts, 0);
  assert.equal(a.incomingAxes[0], axe);
  until(a, () => !a.incomingAxes.length);
  assert.ok(a.hp < a.maxHp);
});

test('04 · 钢管姿势跟随真实起手和接触，跨过防御锁定后收势进度保持连续', () => {
  for (const mode of ['light', 'thrust'] as const) {
    const a = arena('infected');
    assert.deepEqual(handMotion(a), { kind: 'ready', weapon: 'steel_pipe' });
    if (mode === 'thrust') {
      a.beginMeleeCharge();
      until(a, () => a.meleeCharge?.power === 1);
      assert.deepEqual(handMotion(a), { kind: 'charge', weapon: 'steel_pipe', progress: 1 });
    }
    const start = a.elapsedMs;
    assert.equal(a.requestMeleeAttack(mode).started, true);
    const active = a.playerAction.active!;
    assert.equal(handMotion(a).kind, 'windup');
    until(a, () => active.settled);
    assert.equal(a.elapsedMs-start, active.windupMs);
    for (let ms = 0; ms < active.recoveryTotalMs; ms+=10) {
      const motion = handMotion(a);
      assert.equal(motion.kind, 'swing');
      assert.equal(motion.heavy, mode === 'thrust');
      assert.equal(motion.contactMs, ms);
      assert.equal(motion.progress, ms/active.recoveryTotalMs);
      a.advanceFrame(10);
    }
    assert.equal(handMotion(a).kind, 'ready');
  }
});

test('04 · 刚够重击、部分蓄力或体力见底时，钢管都从松手前的高度挥下', () => {
  for (const [hold, stamina] of [[220, 100], [450, 100], [800, 35]]) {
    const a = arena('infected');
    a.stamina = stamina;
    a.beginMeleeCharge();
    until(a, () => a.elapsedMs >= hold);
    const before = handMotion(a);
    assert.equal(before.kind, 'charge');
    assert.ok(before.progress > 0 && before.progress < 1);
    assert.ok(a.requestMeleeAttack('thrust').started);
    const after = handMotion(a);
    assert.equal(after.kind, 'windup');
    assert.equal(after.lift, before.progress);
  }
});

test('04 · 格挡和换装取消钢管蓄力，旧武器先降下、切换后才抬起新武器', () => {
  const a = arena('hunter');
  a.beginMeleeCharge();
  until(a, () => !!a.meleeCharge?.ready);
  a.requestGuard();
  assert.equal(handMotion(a).kind, 'guard');
  assert.equal(a.meleeCharge, undefined);
  a.releaseGuard();
  assert.equal(a.requestMeleeAttack('thrust').started, false);
  a.beginMeleeCharge();
  until(a, () => !!a.meleeCharge?.ready);
  assert.ok(a.requestSlotSwitch(0));
  assert.deepEqual(handMotion(a), { kind: 'switch', weapon: 'steel_pipe', lowered: 0 });
  until(a, () => a.activeWeapon.id === 'combat_knife');
  assert.deepEqual(handMotion(a), { kind: 'switch', weapon: 'combat_knife', lowered: 1 });
  until(a, () => !a.playerAction.isSwitching);
  assert.deepEqual(handMotion(a), { kind: 'ready', weapon: 'combat_knife' });
  assert.equal(a.meleeCharge, undefined);
  assert.equal(a.stamina, 100);
});

test('04 · 后坐与装填读取真实枪械状态，格挡中断换弹不会补发或补弹', () => {
  const a = arena('thrower');
  assert.ok(a.commitUnifiedRangedFire(a.activeWeapon, []).fired);
  assert.deepEqual(handMotion(a), { kind: 'cycle', weapon: 'sls_pistol', age: 0 });
  until(a, () => !a.playerAction.fireCooldownMs);
  assert.ok(a.requestReload());
  until(a, () => a.actionSnapshot().phaseProgress > .45);
  const reload = handMotion(a);
  assert.equal(reload.kind, 'reload');
  assert.equal(reload.progress, a.actionSnapshot().phaseProgress);
  a.requestGuard();
  assert.equal(handMotion(a).kind, 'guard');
  assert.equal(a.playerAction.isReloading, false);
  assert.equal(a.activeAmmo?.mag, 9);
  a.releaseGuard();
  assert.ok(a.requestReload());
  until(a, () => !a.playerAction.isReloading);
  assert.equal(a.activeAmmo?.mag, 10);
  assert.equal(a.stats.shotsFired, 1);
  assert.equal(handMotion(a).kind, 'ready');
});
