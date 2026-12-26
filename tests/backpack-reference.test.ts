import assert from 'node:assert/strict';
import test from 'node:test';
import {
  readReference,
  recipeCosts,
  validateReference,
} from '../tools/balance/backpack/reference.ts';

test('cited reference data stays distinct from local definitions and counts duplicate ingredients', () => {
  const ref = readReference();
  assert.equal(ref.version, '1.1.10');
  assert.equal(ref.items.length, 25);
  const pan = ref.items.find((i) => i.id === 'pan')!;
  assert.deepEqual(pan.bounds, [2, 2]);
  assert.equal(pan.slots, 3);
  assert.equal(ref.items.find((i) => i.id === 'fanny-pack')!.effect.triggerRateBonusPct, 10);
  const recipes = recipeCosts(ref);
  assert.deepEqual(
    recipes.map((i) => [i.id, i.cost, i.price, i.freed]),
    [
      ['hero-sword', 7, 7, 1],
      ['hero-longsword', 15, 15, 1],
      ['stone-armor', 13, 13, 2],
      ['spiked-shield', 8, 8, 2],
      ['strong-health-potion', 8, 8, 1],
    ],
  );
  assert.ok(
    ref.items.every(
      (i) => i.source.endsWith('/' + i.id) && i.gridSource.endsWith('/' + i.id + '/'),
    ),
  );
});

test('reference data rejects unknown mappings, impossible footprints and missing evidence', () => {
  const ref = readReference();
  const item = ref.items[0];
  const check = (overrides: object) =>
    validateReference({ ...ref, items: [{ ...item, ...overrides }, ...ref.items.slice(1)] });
  assert.throws(() => check({ recipe: ['not-a-material'] }), /未知参考材料/);
  assert.throws(
    () => check({ mapping: { ...item.mapping, itemIds: ['not_in_game'] } }),
    /未知项目物品/,
  );
  assert.throws(() => check({ slots: 6 }), /占格/);
  assert.throws(() => check({ source: '' }));
  assert.throws(() => check({ apply: true }));
  assert.throws(() => check({ id: 'whetstone' }), /重复/);
});
