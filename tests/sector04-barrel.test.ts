import test from 'node:test';
import assert from 'node:assert/strict';
import { fistCel } from '../apps/spectrum-breach/sector04/fist-cel.ts';
import { arena } from './sector04-fixture.ts';
import { BarrelLab, barrelFrame, BARREL_LAYERS } from '../packages/modules/depth-combat/components/fps/barrel-lab.ts';
import type { ArenaEvent } from '../packages/modules/depth-combat/engine/fps-arena-types.ts';

test('货梯空手从待机到收拳始终露出手背，格挡沿用同一侧手套', () => {
  for (const side of [-1, 1]) {
    let last = Infinity;
    for (const reach of [0, .35, .37, .8, 1]) {
      const [cel, x, , , , flip] = fistCel(side, reach);
      assert.equal(cel, 'punch');
      assert.equal(flip, side < 0);
      assert.ok(x * side > 0 && Math.abs(x) < last);
      last = Math.abs(x);
    }
    assert.equal(last, 65);
    const [cel, x, y, , , flip] = fistCel(side, 0, { rise: 1, y: 478 });
    assert.deepEqual([cel, x, y, flip], ['punch', 152 * side, 478, side < 0]);
  }
});

function setup(level = 0, audible = true) {
  const a = arena('barrel');
  const lab = new BarrelLab();
  const events: ArenaEvent[] = [];
  for (let i = 0; i < level; i++) lab.key('BracketRight');
  function step(ms: number, pattern = [10]) {
    for (let i = 0; ms > 0; i++) {
      const dt = Math.min(ms, pattern[i % pattern.length]);
      const frame = a.advanceFrame(dt, {
        onMeleeStrikeSettled(action, result) {
          lab.settle(a, action, result, audible);
        },
      });
      lab.track(a);
      events.push(...frame.events);
      ms -= dt;
    }
  }
  function start(held = 0) {
    if (held) {
      a.beginMeleeCharge();
      lab.track(a);
      step(held);
    }
    const request = a.requestMeleeAttack(held ? 'thrust' : 'light');
    lab.track(a);
    return request;
  }
  return { a, p: a.corridor!, lab, events, start, step };
}

function switches(f: NonNullable<ReturnType<typeof barrelFrame>>) {
  return [f.power, f.flash, f.recoil, f.audio, f.trail, f.chips, f.wave, f.stopMs > 0, f.camera, f.split];
}

test('木桶 · 0–10 档只改变反馈，轻击、短蓄和满蓄共用同一结算帧与下次出手时刻', () => {
  for (const [held, power, stamina] of [[0, 23, 18], [220, 46, 30], [800, 69, 45]]) {
    for (let level = 0; level <= 10; level++) {
      const { a, p, lab, start, step, events } = setup(level);
      assert.equal(a.activeWeapon.id, 'steel_pipe');
      assert.equal(a.enemies.length, 0);
      assert.equal(a.slots.length, 1);
      assert.equal(p.boxes.length, 1);
      assert.equal(a.meleePreview().box, p.boxes[0]);
      const anchor = { ...p.boxes[0] };
      const before = a.knife;
      assert.equal(start(held).started, true);
      assert.equal(a.maxStamina - a.stamina, stamina);
      const wind = held ? 110 : 90;
      step(wind - 10);
      assert.equal(lab.last, undefined);
      assert.equal(a.knife, before);
      step(10);
      const f = barrelFrame(lab.last, a.elapsedMs, false)!;
      assert.ok(f);
      assert.equal(f.at, held + wind);
      assert.equal(f.age, 0);
      assert.equal(f.hit?.power, power);
      assert.equal(f.hit?.z, anchor.z - anchor.half);
      assert.equal(f.hit?.x, 0);
      assert.deepEqual(switches(f), BARREL_LAYERS.map((_, i) => i < level && (i !== 9 || held === 800)));
      assert.equal(a.stats.damageDealt, 0);
      assert.equal(a.knife, before - (held ? 4 : 2));
      assert.equal(f.recovery, held ? 590 : 390);
      step(f.recovery - 10);
      assert.equal(a.recoveringMelee, true);
      assert.equal(barrelFrame(lab.last, a.elapsedMs, false)?.split, false);
      step(10);
      assert.equal(a.elapsedMs - held, held ? 700 : 480);
      assert.equal(a.playerAction.phase, 'idle');
      assert.equal(a.meleePreview().ready, true);
      assert.equal(events.filter(ev => ev.barrelImpact).length, 1);
      assert.deepEqual(p.boxes[0], anchor);
      assert.deepEqual([p.x, p.z], [0, 0]);
      assert.equal(p.cleared, false);
      assert.equal(a.outcome, null);
      assert.equal(start().started, true);
    }
  }
});

test('木桶 · 单项逐一独开与逐一关掉，不依赖顿帧触发声、木屑、冲击波或镜头', () => {
  for (const all of [false, true]) {
    for (let i = 0; i < BARREL_LAYERS.length; i++) {
      const { lab, a, start, step } = setup(all ? 10 : 0);
      lab.key('KeyH');
      while (lab.cursor !== i) lab.key('ArrowDown');
      lab.key('Enter');
      const desired = BARREL_LAYERS.map((_, k) => k === i ? !all : all);
      assert.equal(lab.settings().custom, true);
      assert.deepEqual(lab.settings().checks, desired);
      assert.equal(start(800).started, true);
      step(120);
      assert.deepEqual(switches(barrelFrame(lab.last, a.elapsedMs, false)!), desired);
      lab.key(all ? 'End' : 'Home');
      assert.equal(lab.settings().custom, false);
      assert.deepEqual(lab.settings().checks, Array(10).fill(all));
    }
  }
});

test('木桶 · 蓄力和起手各自锁定设置，切档不重置，打断或取消不算击中', () => {
  const { a, p, lab, step, start } = setup(7);
  p.key('KeyA', true);
  step(110);
  p.key('KeyA', false);
  const x = p.x;
  a.beginMeleeCharge();
  step(410);
  lab.key('End');
  step(400);
  assert.equal(a.requestMeleeAttack('thrust').started, true);
  step(110);
  const heavy = barrelFrame(lab.last, a.elapsedMs, false)!;
  assert.equal(heavy.mask, 127);
  assert.equal(heavy.wave, true);
  assert.equal(heavy.stopMs, 0);
  assert.equal(heavy.split, false);
  assert.ok(heavy.hit!.u < -.35 && heavy.hit!.u >= -.91);
  assert.equal(p.x, x);
  step(590);
  assert.equal(start().started, true);
  lab.key('Home');
  step(90);
  assert.equal(lab.last?.mask, 1023);
  assert.equal(lab.count, 2);
  step(390);
  const before = a.knife;
  assert.equal(start(170).started, false);
  step(300);
  a.beginMeleeCharge();
  step(550);
  a.cancelMeleeCharge();
  step(250);
  assert.equal(lab.count, 2);
  assert.equal(a.knife, before);
  assert.equal(lab.key('Enter'), false);
  lab.key('KeyH');
  lab.key('ArrowUp');
  lab.key('Enter');
  const settings = lab.settings();
  lab.reset();
  assert.deepEqual(lab.settings(), settings);
  assert.equal(lab.last, undefined);
  assert.equal(lab.count, 0);
});

test('木桶 · 只在生效帧判距，过界、转身击墙和满蓄挥空均只留挥击轨迹', () => {
  for (const kind of ['retreat', 'wall', 'early']) {
    const { a, p, lab, step, start, events } = setup(10);
    if (kind === 'wall') {
      p.x = 2;
      p.lookRelative(90, 0, 1);
    } else {
      p.z = kind === 'early' ? -1.12 : -.93;
    }
    assert.equal(start(800).started, true);
    if (kind === 'retreat') {
      assert.ok(a.meleePreview(undefined, true).box);
      p.key('KeyS', true);
    }
    step(110);
    const f = barrelFrame(lab.last, a.elapsedMs, false)!;
    assert.equal(f.hit, undefined);
    assert.deepEqual(switches(f), [false, false, false, false, true, false, false, false, false, false]);
    if (kind === 'wall') assert.equal(events[0].meleeObstacle?.material, 'wall');
    else assert.equal(events[0].kind, 'safe');
    assert.equal(lab.count, 1);
  }
  for (let level = 0; level <= 10; level++) {
    const { a, p } = setup(level);
    p.z = -.809;
    assert.ok(a.meleePreview().box);
    p.z = -.811;
    assert.equal(a.meleePreview().box, undefined);
    a.beginMeleeCharge();
    p.z = -.959;
    assert.ok(a.meleePreview().box);
    p.z = -.961;
    assert.equal(a.meleePreview().box, undefined);
  }
});

test('木桶 · 顶住木桶不自动横移，击打不离场或击飞，普通遭遇不挂载单桶', () => {
  const { a, p, step, start } = setup(10);
  p.key('KeyW', true);
  step(2200);
  p.key('KeyW', false);
  assert.equal(p.x, 0);
  assert.equal(p.sliding, null);
  assert.ok(p.z < p.boxes[0].z - p.boxes[0].half);
  const startZ = p.z;
  for (let i = 0; i < 4; i++) {
    assert.ok(start().started);
    step(500, [7, 23, 12, 46]);
  }
  step(5000);
  assert.equal(p.z, startZ);
  assert.equal(p.boxes[0].z, 1.8);
  assert.equal(p.yard!.barrels.get(0)!.flight, undefined);
  assert.equal(p.yard!.last?.contacts[0].metres, 0);
  assert.equal(p.cleared, false);
  assert.equal(a.outcome, null);
  for (const id of ['duel', 'veteran', 'mixed'] as const) assert.equal(arena(id).corridor?.yard, undefined);
});

test('木桶 · 格挡取消开放后摇时先复原，紧接的轻击仍由真实接触帧结算', () => {
  const { a, lab, step, start } = setup(10);
  assert.ok(start(820).started);
  step(260);
  assert.equal(lab.frame(a, false)?.split, true);
  a.requestGuard();
  assert.equal(a.playerAction.phase, 'guard');
  assert.equal(lab.frame(a, false)?.split, false);
  assert.equal(lab.frame(a, false)?.chips, true);
  step(50);
  a.releaseGuard();
  assert.ok(start().started);
  step(80);
  assert.equal(lab.count, 1);
  step(10);
  assert.equal(lab.count, 2);
  assert.equal(lab.last?.hit?.power, 23);
});

test('木桶 · 7 进 8 档只有持械短停，低动态及静音优先，重练无残留', () => {
  for (const level of [7, 8, 10]) {
    const { a, lab, start, step } = setup(level, false);
    assert.ok(start(800).started);
    step(120, [7, 26, 31, 13]);
    const f = barrelFrame(lab.last, a.elapsedMs, false)!;
    step(30);
    const later = barrelFrame(lab.last, a.elapsedMs, false)!;
    assert.equal(later.age, f.age + 30);
    assert.equal(later.hand === f.hand, level >= 8);
    assert.ok(later.chips && later.wave && later.trail && later.power);
    assert.equal(later.audio, false);
    const reduced = barrelFrame(lab.last, a.elapsedMs, true)!;
    assert.equal(reduced.camera || reduced.chips || reduced.recoil || reduced.trail, false);
    assert.equal(reduced.hit, later.hit);
    assert.equal(reduced.stopMs, later.stopMs);
    assert.equal(reduced.split, level === 10);
    step(550);
    assert.equal(a.recoveringMelee, false);
    assert.equal(barrelFrame(lab.last, a.elapsedMs, false)?.hand, 1);
  }
});
