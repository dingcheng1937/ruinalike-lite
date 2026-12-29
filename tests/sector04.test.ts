import test from 'node:test';
import assert from 'node:assert/strict';
import { sectorEncounter, type EncounterId } from '../apps/spectrum-breach/sector04/encounters.ts';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import type { FpsArenaEngine } from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';

function arena(id: EncounterId, realtime = true, visor = true) {
  const { wave, room, loadout, firstWeapon } = sectorEncounter(id);
  const run = new FpsRunController(42);
  run.board.placed = [];
  run.board.tray = [];
  run.board.rebuildOccupancy();
  for (const [key, x, y, count = 1] of loadout) {
    const [instance] = run.board.addItemToTray(key, count);
    assert.ok(run.board.placeFromTray(instance.uid, x, y, 0), key);
  }
  run.board.rebuildOccupancy();
  run.nextWave = realtime ? wave : { ...wave, realtime: undefined };
  const engine = run.startCombat('action-drill', room);
  engine.setRpgCombatMode(visor);
  engine.selectSlot(engine.slots.findIndex(s => s.key === firstWeapon));
  return engine;
}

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
