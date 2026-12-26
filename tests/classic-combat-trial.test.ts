import assert from 'node:assert/strict';
import test from 'node:test';
import { ranges, Trial } from '../demos/classic-combat/trial.ts';

const trial = (zone: number, weapon: number) => new Trial({ ...ranges[zone - 1] }, zone, weapon);
const start = (t: Trial) => ({ x: 0, z: t.field.startZ, yaw: 0, pitch: 0 });
function ticks(t: Trial, count: number, p = start(t)) {
  for (let i = 0; i < count; i++) t.step(1 / 120, p);
}

test('a tapped baton lands after 150 ms unless interrupted by switching weapons', () => {
  for (const interrupt of [false, true]) {
    const t = trial(1, 1);
    t.trigger(true, start(t));
    t.release();
    ticks(t, 17);
    assert.equal(t.damage, 0);
    if (interrupt) t.select(3);
    ticks(t, 1);
    assert.equal(t.damage, interrupt ? 0 : 52);
    ticks(t, 60);
    assert.equal(t.hits, interrupt ? 0 : 1);
  }
});

test('a held saw cuts repeatedly while in reach and stops on release', () => {
  const t = trial(1, 2);
  t.trigger(true, start(t));
  ticks(t, 27);
  assert.equal(t.damage, 3 * 17);
  ticks(t, 13, { ...start(t), z: -4 });
  t.release();
  ticks(t, 60);
  assert.deepEqual([t.attacks, t.hits], [4, 3]);
});

test('pistol head hits double body damage and a broken dummy waits for a clear spawn', () => {
  const t = trial(1, 3);
  const first = t.live[0];
  t.trigger(true, { ...start(t), pitch: -.25 });
  ticks(t, 30);
  assert.equal(t.damage, 40);
  t.release();
  t.trigger(true, start(t));
  assert.equal(t.damage, 120);
  assert.equal(t.kills, 1);
  ticks(t, 210, { ...start(t), x: first.x, z: first.z });
  assert.ok(!t.field.targets.includes(first));
  ticks(t, 1);
  assert.equal(first.hp, 100);
  assert.ok(t.field.targets.includes(first));
  assert.equal(t.outcome, '');
});

test('a shotgun blast groups nine near pellets into one hit and spreads at distance', () => {
  const near = trial(1, 4), far = trial(2, 4);
  near.trigger(true, start(near));
  far.trigger(true, start(far));
  assert.equal(near.damage, 9 * 14);
  assert.equal(near.hits, 1);
  assert.ok(far.damage > 0 && far.damage < near.damage);
});

test('the launcher travels before contact, then breaks one dummy and splashes nearby targets', () => {
  const t = trial(1, 5);
  t.trigger(true, start(t));
  ticks(t, 12);
  assert.equal(t.rounds.length, 1);
  assert.equal(t.damage, 0);
  ticks(t, 1);
  assert.equal(t.rounds.length, 0);
  assert.equal(t.kills, 1);
  assert.ok(t.dummies[2].hp < 100);
  assert.equal(t.dummies[3].hp, 100);
});

test('stepping back during a melee warning or sidestepping a locked shot avoids damage', () => {
  for (const dodge of [false, true]) {
    const close = trial(3, 1), p = start(close);
    ticks(close, 252, p);
    assert.ok(close.live[0].windup > 0);
    for (let i = 0; i < 72; i++) {
      if (dodge) p.z -= 2.25 / 120;
      close.step(1 / 120, p);
    }
    assert.equal(close.hp, dodge ? 100 : 84);

    const far = trial(3, 1), q = { ...start(far), x: 2.8, z: 7 };
    ticks(far, 240, q);
    assert.ok(far.live[2].windup > 0);
    for (let i = 0; i < 120; i++) {
      if (dodge) q.x -= 2.25 / 120;
      far.step(1 / 120, q);
    }
    assert.equal(far.hp, dodge ? 100 : 88);
  }
});

test('mixed combat ends on the fourth kill or player death and then freezes play', () => {
  const win = trial(3, 3), loss = trial(3, 3);
  const p = start(win);
  for (let i = 0; i < 8 && win.live.length; i++) {
    const foe = win.live[0];
    win.trigger(true, { ...p, yaw: Math.atan2(foe.x - p.x, foe.z - p.z) });
    win.release();
    ticks(win, 27);
  }
  ticks(loss, 2400);
  assert.deepEqual([win.outcome, win.kills], ['won', 4]);
  assert.deepEqual([loss.outcome, loss.hp], ['lost', 0]);
  for (const t of [win, loss]) {
    const snapshot = () => [t.time, t.hp, t.kills, t.attacks, t.weapon, t.live.map(e => [e.x, e.z, e.hp])];
    const before = snapshot();
    t.select(5);
    t.trigger(true, p);
    ticks(t, 240);
    assert.deepEqual(snapshot(), before);
  }
});
