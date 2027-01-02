import assert from 'node:assert/strict';
import test from 'node:test';
import {
  UNARMED_DISPLAY,
  UNARMED_ENEMY_SPEC,
  UNARMED_TUNING,
  unarmedEncounter,
  unarmedStats,
} from '../apps/spectrum-breach/sector04/unarmed.ts';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import type { ArenaEvent, FpsArenaEngine } from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import { FIST, MELEE } from '../packages/modules/depth-combat/engine/melee.ts';
import { MELEE_TIMING_TABLE } from '../packages/modules/depth-combat/engine/action-state-machine.ts';
import { ROGUELITE_ENEMY_SPECS } from '../packages/modules/depth-combat/engine/fps-arena-types.ts';
import { TacticalPlayer, createEnemyAttack } from '../packages/combat-core/tactical.ts';
import { fistCel, unarmedFistCel } from '../apps/spectrum-breach/sector04/fist-cel.ts';

function setupUnarmed(seed = 42) {
  const { wave, room } = unarmedEncounter();
  const run = new FpsRunController(seed);
  run.board.placed = [];
  run.board.tray = [];
  run.board.rebuildOccupancy();
  run.nextWave = wave;
  const c = run.startCombat('action-drill', room);
  // Mirror SpectrumRunView calling setRpgCombatMode(true) when visorHud is attached.
  c.setRpgCombatMode(true);
  return c;
}

function step(c: FpsArenaEngine, ms: number): ArenaEvent[] {
  const out: ArenaEvent[] = [];
  for (let i = 0; i < ms; i += 10) out.push(...c.advanceFrame(10).events);
  return out;
}

function waitForBlockableStrike(c: FpsArenaEngine) {
  const e = c.enemies[0];
  let guard = 0;
  while (guard < 2500) {
    if (e.chargeMs > 0 && e.tacticalAttack && !e.tacticalAttack.isGrab) return;
    if (e.chargeMs > 0 && e.tacticalAttack?.isGrab) {
      // Crouch-evade the occasional grab cleanly so we test blockable strikes.
      c.tactical!.crouching = true;
      step(c, 800);
      c.tactical!.crouching = false;
    } else {
      step(c, 10);
    }
    guard++;
  }
  assert.fail('timed out waiting for enemy blockable strike');
}

function parryKickStomp(c: FpsArenaEngine) {
  const e = c.enemies[0];
  waitForBlockableStrike(c);
  // Wait until inside the 260ms parry window.
  let wait = 0;
  while (!c.isEnemyInYellowWindow(e) && e.chargeMs > 0 && wait < 200) {
    step(c, 10);
    wait++;
  }
  assert.ok(c.isEnemyInYellowWindow(e), 'should reach yellow parry window');
  c.requestGuard();
  const parryEvents = step(c, 320);
  c.releaseGuard();
  const parry = parryEvents.find((ev) => ev.kind === 'parry');
  assert.ok(parry, 'expected perfect parry');
  assert.equal(parry.dmg, 2, '徒手精防应有 2 点微震残伤');
  if (c.outcome === 'defeated') return;
  assert.ok(c.kickReady, '精防后应开启反踢窗口');

  // Counter-kick (8 dmg) -> enemy goes prone.
  const kickStart = c.triggerExecute();
  assert.equal(kickStart, null, '走廊踢击在 220ms 接触时结算');
  const kickEvents = step(c, 600);
  const kick = kickEvents.find((ev) => ev.kind === 'execute' && !ev.isProneFinish);
  assert.ok(kick, '追踢命中');
  assert.equal(kick.dmg, UNARMED_DISPLAY.kickDamage);

  // Move close to prone enemy and stomp-execute (17 dmg).
  if (e.hp > 0) {
    e.distance = e.visualDistance = 1.1;
    assert.ok(c.getProneFinishTarget(), '倒地目标应可踩踏处决');
    assert.equal(c.proneFinish.kind, 'stomp');
    c.triggerExecute();
    const finishEvents = step(c, 900);
    const stomp = finishEvents.find((ev) => ev.kind === 'execute' && ev.isProneFinish);
    assert.ok(stomp, '踩踏处决命中');
    assert.equal(stomp.dmg, UNARMED_DISPLAY.stompDamage);
    assert.equal(stomp.sfx, 'kick');
  }
}

test('S15 空手 · 默认纯空手开局，出拳低伤且不硬打断敌人挥斧，不影响默认模式数值', () => {
  const c = setupUnarmed();
  const e = c.enemies[0];
  assert.equal(c.unarmed, true);
  assert.equal(c.activeWeapon.id, 'unarmed');
  assert.equal(c.fistAction.damage, UNARMED_TUNING.fistDamage);
  assert.equal(e.hp, UNARMED_ENEMY_SPEC.maxHp);
  assert.equal(FIST.damage, 6, '不得修改全局默认 FIST 数值');

  // Right-click charges the S15 heavy poise strike (never pulls out a knife).
  c.beginMeleeCharge();
  assert.ok(c.meleeCharge, 'S15 空手右键应进入重拳蓄力');
  assert.equal(c.meleeCharge.minimum, UNARMED_TUNING.heavyStaminaCost);
  c.cancelMeleeCharge();
  assert.equal(c.playerAction.phase, 'idle');

  // Approach and let enemy start a blockable windup, then punch: low damage & no free interrupt.
  waitForBlockableStrike(c);
  e.distance = e.visualDistance = 1.25;
  const hpBefore = e.hp;
  const start = c.requestMeleeAttack('light');
  assert.ok(start.started);
  step(c, 160);
  assert.equal(hpBefore - e.hp, UNARMED_DISPLAY.fistDamage);
  assert.ok(e.chargeMs > 0 || e.contactMs || e.duelGuard, '轻拳只能牵制转架防，不得硬打断或击晕');
  assert.equal(e.downMs, 0);
});

test('S15 空手 · 踢击命中后可立即取消后摇向前冲刺，命中前不得提前取消', () => {
  const c = setupUnarmed(47);
  const e = c.enemies[0];
  waitForBlockableStrike(c);
  let wait = 0;
  while (!c.isEnemyInYellowWindow(e) && e.chargeMs > 0 && wait < 200) {
    step(c, 10);
    wait++;
  }
  c.requestGuard();
  step(c, 320);
  c.releaseGuard();
  assert.ok(c.kickReady);
  c.triggerExecute();
  assert.equal(c.interaction?.kind, 'kick');
  step(c, 150);
  assert.equal(c.cancelKickRecovery(), false, '踢击尚未接触前不得取消');
  step(c, 140);
  assert.equal(c.enemies[0].hp, 192, '220ms 接触结算 8 点伤害');
  assert.equal(c.cancelKickRecovery(), true, '接触后 70ms 允许方向键立即取消后摇前冲');
  assert.equal(c.interaction, undefined);
  assert.equal(c.enemies[0].visualDistance, c.enemies[0].distance);
});

test('S15 空手 · 100% 精防 8 轮追踢踩踏击败 200 HP 初始敌人，剩余 84 HP', () => {
  const c = setupUnarmed();
  for (let round = 1; round <= 8; round++) {
    parryKickStomp(c);
    assert.equal(c.enemies[0].hp, Math.max(0, 200 - round * 25));
  }
  assert.equal(c.corridor?.cleared, true);
  const st = unarmedStats(c);
  assert.deepEqual([st.parries, st.blocks, st.directHits, st.parryRate, st.hpLeft, st.meetsTarget], [8, 0, 0, 100, 84, true]);
});

test('S15 空手 · 80% 精防（8 精防 + 2 普通格挡）胜出；低于 70%（4 普通格挡）倒下防逃课', () => {
  // 80% parry with 2 normal blocks -> 16 + 2*22 = 60 dmg -> 40 HP left (victory).
  const win = setupUnarmed(43);
  for (let i = 0; i < 2; i++) {
    waitForBlockableStrike(win);
    win.requestGuard();
    const evs = step(win, 900);
    win.releaseGuard();
    const blk = evs.find((ev) => ev.kind === 'block');
    assert.ok(blk && blk.dmg === 22, '徒手普通格挡应承受 22 点残伤');
  }
  for (let round = 0; round < 8; round++) parryKickStomp(win);
  assert.equal(win.corridor?.cleared, true);
  const winStats = unarmedStats(win);
  assert.deepEqual([winStats.parries, winStats.blocks, winStats.parryRate, winStats.hpLeft, winStats.meetsTarget], [8, 2, 80, 40, true]);

  // 4 normal blocks + 8 parries = 104 dmg -> player defeated before clearing.
  const cheese = setupUnarmed(44);
  for (let i = 0; i < 4; i++) {
    waitForBlockableStrike(cheese);
    cheese.requestGuard();
    step(cheese, 900);
    cheese.releaseGuard();
  }
  assert.equal(cheese.hp, 12);
  for (let round = 0; round < 6 && !cheese.outcome; round++) parryKickStomp(cheese);
  assert.equal(cheese.outcome, 'defeated');
});

test('S15 空手 · 顶多未防受击 3 次（8 精防 + 3 直吃 = 剩 3 HP 极限通关），第 4 次挨打必败', () => {
  const clutch = setupUnarmed(45);
  for (let i = 0; i < 3; i++) {
    waitForBlockableStrike(clutch);
    const evs = step(clutch, 900);
    const hurt = evs.find((ev) => ev.kind === 'hurt');
    assert.ok(hurt && hurt.dmg === 27, '未防直吃应扣 27 生命');
  }
  assert.equal(clutch.hp, 19);
  for (let round = 0; round < 8; round++) parryKickStomp(clutch);
  assert.equal(clutch.corridor?.cleared, true);
  const st = unarmedStats(clutch);
  assert.deepEqual([st.parries, st.directHits, st.hpLeft], [8, 3, 3]);

  // 4th unblocked hit kills the player outright (4 * 27 = 108 >= 100).
  const dead = setupUnarmed(46);
  for (let i = 0; i < 4 && !dead.outcome; i++) {
    waitForBlockableStrike(dead);
    step(dead, 900);
  }
  assert.equal(dead.outcome, 'defeated');
  assert.equal(dead.hp, 0);
});

test('S15 空手 · 拳击双拳待机与高位护脸取 fist 向上拳面，出拳外伸切 punch，且不影响原木桶 fistCel', () => {
  const leftIdle = unarmedFistCel(-1, 0);
  const rightIdle = unarmedFistCel(1, 0);
  assert.equal(leftIdle[0], 'fist');
  assert.equal(rightIdle[0], 'fist');
  assert.equal(leftIdle[5], true);
  assert.equal(rightIdle[5], false);
  assert.ok(leftIdle[2] < rightIdle[2], '正架左手微高于右手');
  assert.equal(unarmedFistCel(1, 0.8)[0], 'punch', '出拳外伸切换为手背突刺帧');
  assert.equal(unarmedFistCel(-1, 0, { rise: 1, y: 478 })[0], 'fist', '格挡保持双拳高位抱架');
  // Legacy S05 barrel lab cel remains unchanged.
  assert.equal(fistCel(1, 0)[0], 'punch');
});

test('S15 空手 · 放慢接近与抓投前摇，且共用默认移速与抓投前摇不变', () => {
  assert.equal(UNARMED_ENEMY_SPEC.speed, 0.95);
  assert.equal(UNARMED_TUNING.grabWindupMs, 1200);
  assert.equal(ROGUELITE_ENEMY_SPECS.infected.speed, 0.86, '不得改动共用敌人移速');
  assert.equal(createEnemyAttack(new TacticalPlayer(), 'melee', 3).windupMs, 680, '不得改动共用抓投前摇');

  const c = setupUnarmed(42);
  const e = c.enemies[0];
  let elapsed = 0;
  let firstAtRange: number | null = null;
  const seen = new Set<object>();
  const grabs: number[] = [];
  for (let i = 0; i < 1600 && !c.outcome; i++) {
    c.advanceFrame(10);
    elapsed += 10;
    if (firstAtRange === null && e.distance <= e.spec.range) firstAtRange = elapsed;
    if (e.tacticalAttack && !seen.has(e.tacticalAttack)) {
      seen.add(e.tacticalAttack);
      if (e.tacticalAttack.isGrab) grabs.push(e.tacticalAttack.windupMs ?? 0);
    }
  }
  assert.ok(firstAtRange !== null && firstAtRange > 2000, `接近应慢于 2 秒，实测 ${firstAtRange}ms`);
  assert.ok(grabs.length > 0, '应能观察到抓投前摇');
  assert.ok(grabs.every((ms) => ms === 1200), `抓投前摇应为 1200ms，实测 ${grabs.join(',')}`);
});

test('S15 空手 · 轻拳放慢并提高体力消耗，不削韧且保留共用默认拳击基线', () => {
  assert.equal(MELEE.fist, 12, '不得改动共用默认拳击体力');
  assert.equal(MELEE_TIMING_TABLE.fist.light.recoveryTotalMs, 250, '不得改动共用默认拳击时长');
  assert.equal(UNARMED_TUNING.lightStaminaCost, 22);
  assert.equal(UNARMED_TUNING.lightWindupMs + UNARMED_TUNING.lightRecoveryMs, 510);

  const c = setupUnarmed(42);
  const e = c.enemies[0];
  const res = c.requestMeleeAttack('light');
  assert.equal(res.started, true);
  assert.equal(c.stamina, 100 - UNARMED_TUNING.lightStaminaCost);
  const act = c.playerAction.active;
  assert.ok(act, '应进入轻拳动作');
  assert.equal(act.windupMs + act.recoveryTotalMs, 510, '出拳应明显放慢');

  waitForBlockableStrike(c);
  e.distance = e.visualDistance = 1.25;
  const stance = e.stance;
  c.stamina = 100;
  c.requestMeleeAttack('light');
  const events = step(c, 200);
  const hit = events.find((ev) => ev.kind === 'hit' && ev.dmg === UNARMED_DISPLAY.fistDamage);
  assert.ok(hit, '轻拳应命中 4 伤');
  assert.equal(e.stance, stance, '轻拳不得削韧破防');
  assert.ok(e.chargeMs > 0 || e.contactMs || e.duelGuard, '轻拳不得硬打断敌人挥斧');
});

test('S15 空手 · 右键重拳蓄力削韧，累计两次才触发共用架势破防', () => {
  const c = setupUnarmed(42);
  const e = c.enemies[0];
  const heavy = () => {
    c.stamina = 100;
    c.beginMeleeCharge();
    assert.ok(c.meleeCharge, 'S15 空手应允许右键蓄力重拳');
    step(c, 260);
    const charge = c.meleeCharge;
    assert.ok(charge?.ready, '蓄力应就绪');
    const started = c.requestMeleeAttack('thrust');
    assert.equal(started.started, true);
    assert.ok(charge && c.stamina <= 100 - charge.cost + 1e-6, '重拳应扣除对应体力');
    const act = c.playerAction.active;
    assert.equal(act?.windupMs ?? 0, UNARMED_TUNING.heavyWindupMs);
    e.distance = e.visualDistance = 1.2;
    const events = step(c, 320);
    return events.find((ev) => ev.kind === 'hit' && ev.label.includes('重拳'));
  };
  const first = heavy();
  assert.ok(first && first.dmg === UNARMED_DISPLAY.heavyDamage, '首次重拳命中 6 伤');
  assert.equal(e.stance, UNARMED_ENEMY_SPEC.maxStance - UNARMED_TUNING.heavyStance, '首次仅削韧不破防');
  assert.equal(e.downMs, 0);
  step(c, 700);

  const second = heavy();
  assert.ok(second && second.label.includes('破防重拳'), '第二次累计削韧应破防');
  assert.ok(e.downMs > 0, '破防应进入共用硬直窗口');
  assert.equal(e.stance, UNARMED_ENEMY_SPEC.maxStance, '破防后架势重置');
});

test('S15 空手 · 轻拳牵制有概率令敌人取消起手转为架防', () => {
  let feints = 0;
  for (let seed = 42; seed < 62; seed++) {
    const c = setupUnarmed(seed);
    const e = c.enemies[0];
    waitForBlockableStrike(c);
    e.distance = e.visualDistance = 1.25;
    c.requestMeleeAttack('light');
    step(c, 200);
    if (e.duelGuard && e.chargeMs <= 0) feints++;
  }
  assert.ok(feints > 0 && feints < 20, `应部分触发牵制转架防而非必中，实测 ${feints}/20`);
});
