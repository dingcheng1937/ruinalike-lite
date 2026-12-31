import test from 'node:test';
import assert from 'node:assert/strict';
import { anatomyEncounter, defaultTrial, type Trial } from '../apps/spectrum-breach/sector04/anatomy.ts';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import type { FpsArenaEngine } from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import { arena } from './sector04-fixture.ts';

function setup(change: Partial<Trial> = {}) {
  const { wave, room, loadout, firstWeapon, magazines } = anatomyEncounter({ ...defaultTrial, ...change });
  const run = new FpsRunController(42);
  run.board.placed = [];
  run.board.tray = [];
  run.board.rebuildOccupancy();
  for (const [id, x, y, count = 1] of loadout) {
    const [item] = run.board.addItemToTray(id, count);
    assert.ok(run.board.placeFromTray(item.uid, x, y, 0), id);
  }
  run.board.rebuildOccupancy();
  run.nextWave = wave;
  const c = run.startCombat('action-drill', room, magazines);
  c.setRpgCombatMode(true);
  assert.ok(c.selectSlot(c.slots.findIndex(s => s.key === firstWeapon)));
  return c;
}
function step(c: FpsArenaEngine, ms: number) {
  for (let i = 0; i < ms; i += 10) c.advanceFrame(10);
}
function windup(c: FpsArenaEngine) {
  const e = c.enemies[0];
  while (!e.chargeMs && c.elapsedMs < 9000) c.advanceFrame(10);
  assert.ok(e.chargeMs > 0);
  return e;
}

test('枪刀 · 左手一发在膛，右手换弹时格挡中断，不丢弹、不复制、不能同时开枪', () => {
  const c = setup();
  assert.deepEqual(c.hands, { left: 'pistol', right: 'knife', occupied: 2, capacity: 2 });
  assert.equal(c.knife, 60);
  assert.equal(c.blade?.id, 'combat_knife');
  assert.equal(c.requestSlotSwitch(1), false);
  assert.equal(c.toggleHolster(), false);
  const count = () => [c.activeAmmo!.mag, c.activeAmmo!.reserve];
  assert.deepEqual(count(), [1, 6]);
  assert.ok(c.requestReload());
  step(c, 420);
  assert.equal(c.hands?.right, 'magazine');
  assert.equal(c.commitUnifiedRangedFire(c.activeWeapon, []).fired, false);
  c.requestGuard();
  assert.equal(c.actionSnapshot().phase, 'guard');
  assert.equal(c.hands?.right, 'knife');
  assert.equal(c.commitUnifiedRangedFire(c.activeWeapon, []).fired, false);
  assert.deepEqual(count(), [1, 6]);
  c.releaseGuard();
  assert.ok(c.commitUnifiedRangedFire(c.activeWeapon, [], { consumeResource: true }).fired);
  assert.deepEqual(count(), [0, 6]);
  step(c, 300);
  assert.ok(c.requestReload());
  step(c, c.actionSnapshot().reloadRemainingMs + 20);
  assert.deepEqual(count(), [6, 0]);
  assert.equal(c.hands?.right, 'knife');
});

test('枪刀 · 稳定手枪射击，满韧吃痛仍劈，低韧击膝失衡，打手只断这一招', () => {
  for (const part of ['hand', 'legs', 'head', 'body'] as const) {
    for (const weakened of [false, true]) {
      const c = setup({ weakened });
      const e = windup(c);
      assert.equal(e.stance, weakened ? 24 : 44);
      const shot = c.commitUnifiedRangedFire(c.activeWeapon, [{ enemyUid: e.uid, part }],
        { consumeResource: true, focused: true });
      assert.equal(shot.fired, true);
      assert.equal(shot.events.find(ev => ev.enemyUid === e.uid)?.part, part);
      assert.equal(c.activeAmmo?.mag, 0);
      if (part === 'hand') {
        assert.ok(shot.events.some(ev => ev.stoppedAttack));
        assert.equal(e.chargeMs, 0);
        assert.equal(e.downMs, 0);
        step(c, 900);
        assert.equal(c.hp, 100);
      } else if (part === 'legs' && weakened) {
        assert.equal(e.staggerKind, 'knee');
        assert.ok(e.downMs > 0);
        assert.equal(e.chargeMs, 0);
      } else {
        assert.ok(e.chargeMs > 0 && !e.downMs, part);
        step(c, 1000);
        assert.ok(c.hp < 100, part);
      }
    }
  }
});

test('枪刀 · 精防短按后仍可追踢，体力门槛、220 ms 接触和冲量只结算一次', () => {
  const c = setup();
  const e = windup(c);
  while (e.chargeMs && !c.isEnemyInYellowWindow(e)) c.advanceFrame(10);
  c.requestGuard();
  c.releaseGuard();
  assert.ok(c.parryCommitted);
  assert.equal(c.requestMeleeAttack('quick_knife').started, false);
  assert.equal(c.commitUnifiedRangedFire(c.activeWeapon, []).fired, false);
  assert.equal(c.requestReload(), false);
  step(c, 350);
  assert.equal(c.parryCommitted, false);
  assert.equal(c.stats.parries, 1);
  assert.equal(c.hp, 100);
  assert.equal(c.knife, 58);
  assert.equal(c.getExecutionTarget(), e);
  c.stamina = c.kickCost - 1;
  assert.equal(c.kickReady, false);
  c.triggerExecute();
  assert.ok(!c.interaction && c.meleeWarning.includes('体力不足'));
  c.stamina = 50;
  assert.ok(c.kickReady);
  assert.ok(c.toggleTacticalFocus());
  c.triggerExecute();
  c.triggerExecute();
  assert.equal(c.rpgFocus.active, false);
  assert.equal(c.stamina, 26);
  const before = e.hp;
  step(c, 210);
  assert.equal(e.hp, before);
  step(c, 10);
  const after = e.hp;
  assert.ok(after < before && e.proneMs);
  step(c, 330);
  assert.equal(c.stamina, 26);
  assert.equal(e.hp, after);
  assert.equal(c.timeline.entries.filter(x => x.phase === 'interaction_contact').length, 1);
});

test('枪刀 · 右手短刺没有接触采样或超距就收空，换弹被中断，绝不回退扇扫', () => {
  for (const close of [true, false]) {
    const c = setup();
    const e = c.enemies[0];
    if (close) e.distance = e.visualDistance = 1.1;
    assert.ok(c.requestReload());
    assert.ok(c.requestMeleeAttack('quick_knife').started);
    const before = e.hp;
    step(c, 610);
    assert.equal(e.hp, before);
    assert.equal(c.activeAmmo?.mag, 1);
    assert.equal(c.meleeWarning, '', '准星没对上时不误报距离');
    const aim = { hit: { enemyUid: e.uid, part: 'body' as const, lx: 80, ly: 120, wx: 640, wy: 360 } };
    assert.ok(c.requestMeleeAttack('quick_knife', aim).started);
    step(c, 160);
    assert.equal(e.hp < before, close);
    assert.equal(c.meleeWarning, close ? '' : '短刺够不到 · 再靠近些');
  }
});

test('枪刀 · 侧方投掷手按实际直线距离预判，够不到就收空，靠近后才能接触', () => {
  const c = setup({ pressure: true });
  const e = c.enemies[1];
  const aim = { hit: { enemyUid: e.uid, part: 'body' as const, lx: 80, ly: 120, wx: 640, wy: 360 } };
  e.distance = e.visualDistance = 1.6;
  e.lanePosition = -1.18;
  c.corridor!.yaw = -36;
  assert.equal(c.meleePreview(aim).targets.length, 0);
  assert.ok(c.requestMeleeAttack('quick_knife', aim).started);
  step(c, 110);
  assert.deepEqual([e.hp, c.knife, c.meleeWarning], [280, 60, '短刺够不到 · 再靠近些']);
  assert.ok(c.recoveringMelee);
  step(c, 420);
  e.distance = e.visualDistance = 1.6;
  e.lanePosition = -.2;
  c.corridor!.yaw = -7;
  assert.equal(c.meleePreview(aim).targets[0]?.foe.uid, e.uid);
  assert.ok(c.requestMeleeAttack('quick_knife', aim).started);
  step(c, 110);
  assert.deepEqual([e.hp, c.knife, c.meleeWarning], [266, 58, '']);
});

test('枪刀 · 专注按真实时间扣费，耗尽后恢复原速，其他货梯禁用', () => {
  for (const hz of [30, 60, 120, 144]) {
    const slow = setup();
    assert.ok(slow.toggleTacticalFocus());
    for (let n = 0; n < hz; n++) slow.advanceFrame(1000 / hz);
    assert.equal(slow.elapsedMs, 300, String(hz));
    assert.equal(Math.round(slow.rpgFocus.value), 72, String(hz));
  }
  const c = setup();
  assert.ok(c.toggleTacticalFocus());
  step(c, 1000);
  assert.equal(c.elapsedMs, 300);
  assert.equal(Math.round(c.rpgFocus.value), 72);
  step(c, 2600);
  assert.equal(c.rpgFocus.active, false);
  const start = c.elapsedMs;
  step(c, 1000);
  assert.equal(c.elapsedMs, start + 1000);
  for (const a of [setup({ focus: false }), arena('infected'), arena('duel'), arena('mixed')]) {
    assert.equal(a.toggleTacticalFocus(), false);
    step(a, 1000);
    assert.equal(a.elapsedMs, 1000);
    if (!a.paired) assert.equal(a.kickCost, 0);
  }
});

test('枪刀 · 同盘配件真实连线，后排投掷手保留两次命中致残规则', () => {
  for (const rig of ['bare', 'disrupt_core', 'stagger_muzzle'] as const) {
    const c = setup({ rig, pressure: true });
    assert.equal(c.enemies.length, 2);
    assert.equal(c.enemies[1].spec.limbBreakHits, 2);
    assert.equal(c.hasCore('sls_pistol', 'disrupt_core'), rig === 'disrupt_core');
    assert.equal(c.hasCore('sls_pistol', 'stagger_muzzle'), rig === 'stagger_muzzle');
    const e = windup(c);
    const shot = c.commitUnifiedRangedFire(c.activeWeapon, [{ enemyUid: e.uid, part: 'hand' }], { consumeResource: true });
    assert.ok(shot.events.some(ev => ev.stoppedAttack));
    const refund = rig === 'disrupt_core' ? 2 : 0;
    assert.equal(shot.events[0].resourceRefund?.amount ?? 0, refund);
    assert.deepEqual([c.activeAmmo!.mag, c.activeAmmo!.reserve], [refund, 6]);
    assert.equal(c.board.placed.find(item => item.id === 'pistol_round')?.count, 6 + refund);
  }
});

test('枪刀 · 举早格挡，松手抢按仍在冷却，迟按不能把伤害改判为精防', () => {
  for (const mode of ['hold', 'release', 'retry', 'late']) {
    const c = setup();
    const e = windup(c);
    if (mode !== 'late') c.requestGuard();
    if (mode === 'retry' || mode === 'release') c.releaseGuard();
    step(c, 500);
    if (mode === 'retry') {
      assert.ok(c.guardRecoveryMs > 0);
      assert.ok(!c.isEnemyInYellowWindow(e));
      c.requestGuard();
      assert.equal(c.actionSnapshot().phase, 'guard');
    }
    step(c, 200);
    if (mode === 'late') c.requestGuard();
    const defended = mode === 'hold' || mode === 'retry';
    assert.equal(c.hp, defended ? 100 : 88, mode);
    assert.equal(c.knife, defended ? 50 : 60, mode);
    assert.equal(c.stats.parries, 0, mode);
    assert.equal(c.kickReady, false);
    c.releaseGuard();
    step(c, 860);
    assert.ok(c.requestReload(), mode);
  }
});

test('枪刀 · 踢击的距离、箱体、前排拦截与朝向均由原走廊判定，拒绝不扣体', () => {
  const c = setup({ weakened: true, pressure: true });
  const e = windup(c), other = c.enemies[1], room = c.corridor!;
  c.commitUnifiedRangedFire(c.activeWeapon, [{ enemyUid: e.uid, part: 'legs' }],
    { focused: true, consumeResource: true });
  assert.ok(e.downMs > 0 && c.kickReady);
  function denied() {
    assert.equal(c.kickReady, false);
    c.triggerExecute();
    assert.ok(!c.interaction);
    assert.equal(c.stamina, 100);
    assert.ok(c.meleeWarning);
  }
  e.distance = 1.91;
  denied();
  assert.match(c.meleeWarning, /距离/);
  e.distance = 1.7;
  room.yaw = 31;
  denied();
  room.yaw = 0;
  other.lanePosition = 0;
  other.distance = 1.1;
  denied();
  other.distance = 4.3;
  assert.ok(c.kickReady);
  const box = room.boxes[0];
  room.x = e.lanePosition = box.x;
  room.z = box.z - .85;
  denied();
  assert.match(c.meleeWarning, /掩体/);
});

test('枪刀 · 同一发腿部射击的实际削韧差异，耗尽刀耐久不再出短刺', () => {
  for (const rig of ['bare', 'stagger_muzzle'] as const) {
    const c = setup({ rig });
    const e = windup(c);
    c.commitUnifiedRangedFire(c.activeWeapon, [{ enemyUid: e.uid, part: 'legs' }],
      { focused: true, consumeResource: true });
    assert.equal(e.stance, rig === 'bare' ? 16 : 2);
    assert.ok(e.chargeMs);
    c.knife = 0;
    assert.equal(c.hands?.right, 'empty');
    assert.equal(c.requestMeleeAttack('quick_knife').started, false);
    assert.match(c.meleeWarning, /刀刃/);
  }
});

test('枪刀 · 追踢与补刀只固定交手者，后排继续逼近，接触时刻记在同一战斗时钟', () => {
  for (const action of ['kick', 'finish'] as const) {
    const c = setup({ weakened: true, pressure: true });
    const e = windup(c);
    const back = c.enemies[1];
    const start = c.elapsedMs, depth = back.distance;
    if (action === 'kick') {
      c.commitUnifiedRangedFire(c.activeWeapon, [{ enemyUid: e.uid, part: 'legs' }],
        { focused: true, consumeResource: true });
    } else {
      e.chargeMs = 0;
      e.tacticalAttack = undefined;
      e.proneMs = 1200;
    }
    c.triggerExecute();
    assert.equal(c.interaction?.kind, action);
    const { duration } = c.interaction!;
    step(c, duration);
    assert.ok(back.distance < depth - .1, '后排没有推进');
    assert.equal(c.elapsedMs, start + duration);
    const hits = c.timeline.entries.filter(x => x.phase === 'interaction_contact');
    assert.deepEqual(hits.map(h => h.timeMs), [start + (action === 'kick' ? 220 : 410)]);
  }
});

test('枪刀 · 已离手飞斧能在追踢中命中，致死时不再结算未触及的踢击', () => {
  for (const fatal of [false, true]) {
    const c = setup({ pressure: true });
    while (!c.incomingAxes.length && c.elapsedMs < 11000) c.advanceFrame(10);
    const axe = c.incomingAxes[0];
    assert.ok(axe?.flight);
    const e = c.enemies[0];
    e.downMs = 1000;
    e.staggerKind = 'knee';
    while (axe.progress < .9 && c.incomingAxes.length) c.advanceFrame(10);
    assert.ok(c.incomingAxes.length && c.kickReady);
    const hp = fatal ? 1 : 100;
    c.hp = hp;
    c.triggerExecute();
    step(c, 180);
    assert.equal(c.incomingAxes.length, 0);
    assert.ok(c.hp < hp);
    assert.equal(c.outcome, fatal ? 'defeated' : null);
    step(c, 420);
    assert.equal(c.interaction, undefined);
    assert.equal(e.hp < 250, !fatal);
    assert.equal(c.stats.injuries.filter(item => item.source.includes('飞斧')).length, 1);
  }
});
