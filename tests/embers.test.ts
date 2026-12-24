import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as r from '../apps/spectrum-breach/embers/run.ts';
test('all shortcuts equip a linked 10-cell kit with no overlap', () => {
  for (let i = 0; i < 4; i++) {
    const s = r.begin(42, '标准', '全空', i);
    assert.ok(r.linked(s));
    for (const item of s.gear) {
      const { cells } = r.shape(item.k, item.r);
      for (const cell of cells) assert.equal(r.at(s, item.x + cell.x, item.y + cell.y), item);
    }
    assert.ok(r.slot(s, s.main));
    assert.ok(s.gear.reduce((n, item) => n + item.w * item.h, 0) <= 10);
  }
});
test('one bundle makes one batch, scrap refunds no rope, max repair cannot charge twice', () => {
  const s = r.begin(42, '标准', '全空');
  assert.ok(r.make(s, r.recipes[1]));
  assert.ok(r.make(s, r.recipes[2]));
  assert.equal(s.bag.arrow, 4);
  assert.equal(r.make(s, r.recipes[2]), false);
  r.add(s, { rope: 1 });
  s.dur.bow = 0;
  assert.ok(r.repair(s, 'bow'));
  r.add(s, { rope: 1 });
  assert.equal(r.repair(s, 'bow'), false);
  r.scrap(s, 'bow');
  assert.equal(s.bag.wood, 1);
  assert.equal(s.bag.rope, 1);
  assert.equal(s.bag.bow, undefined);
});
test('preloading and scrapping the crossbow return only its loaded bolt and lock', () => {
  const s = r.begin(42, '盾卫', '全空', 2);
  assert.equal(s.loaded, 'bolt');
  assert.equal(s.bag.bolt, 3);
  r.scrap(s, 'cross');
  assert.equal(s.bag.bolt, 4);
  assert.equal(s.loaded, null);
  assert.equal(s.bag.lock, 1);
  assert.equal(s.up, 'lost');
  assert.equal(r.linked(s), false);
});
test('aid checks stored resources, alternative repair is once only in the last wave', () => {
  const s = r.begin(42, '标准', '全空', 2);
  s.dur.cross = 0;
  delete s.bag.iron;
  assert.equal(r.repair(s, 'cross', true), false);
  r.arrive(s, 4);
  r.supply(s, 1);
  assert.ok(r.repair(s, 'cross', true));
  r.add(s, { rope: 1 });
  assert.equal(r.repair(s, 'cross', true), false);
  s.hp = 20;
  assert.equal(r.aid(s), '');
  r.heal(s, true);
  assert.equal(s.hp, 95);
  s.hp = 1;
  assert.equal(r.aid(s), '恢复至 45 生命');
  s.hp = 60;
  s.mag = 0;
  assert.equal(r.aid(s), '');
  s.bag = { gun: 1 };
  assert.equal(r.aid(s), '手枪补 2 发');
  s.aid = true;
  assert.equal(r.aid(s), '');
});
test('deterministic loot per wave and guardian variants', () => {
  for (const [variant, boss] of [
    ['标准', 'brute'],
    ['再生', 'regen'],
    ['盾卫', 'shield'],
  ]) {
    const s = r.begin(211, variant, '随机', 3);
    r.arrive(s, 3);
    r.arrive(s, 4);
    assert.equal(s.bag.ammo, 6);
    assert.ok(r.enemies(4, variant).includes(boss));
  }
});
