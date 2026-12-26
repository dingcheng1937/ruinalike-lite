import assert from 'node:assert/strict';
import test from 'node:test';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import {
  loadMetaProfile,
  planExtractionSettlement,
  settleRunExtractionToMeta,
  STASH_CAPACITY,
} from '../packages/modules/depth-combat/components/fps/spectrum-profile.ts';

// Simulate no-consumption victories to isolate the inventory and settlement path.
function reachElevator(seed: number, rooms: 5 | 10) {
  const run = new FpsRunController(seed, undefined, undefined, { mode: 'extraction' });
  run.quickCraftStarterGear();
  for (let room = 1; room <= rooms; room++) {
    const arena = run.startCombat();
    for (const enemy of arena.livingEnemies) enemy.hp = 0;
    arena.outcome = 'victory';
    run.completeCombat();
    run.advanceFromReport();
    assert.ok(run.chooseDraft(run.currentDrafts[0].id));
    if (room === rooms) break;
    if (room === 5) assert.ok(run.continueDeeper());
    run.leaveShop();
    assert.ok(run.chooseRoute(run.currentRoutes[0].id));
  }
  assert.equal(run.phase, 'extract');
  return run;
}

for (const seed of [17, 42]) {
  for (const rooms of [5, 10] as const) {
    test(`room ${rooms}, seed ${seed}: preview matches itemized report, credits and saved stash`, (t) => {
      const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
      const values = new Map<string, string>();
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
          getItem: (key: string) => values.get(key) ?? null,
          setItem: (key: string, value: string) => values.set(key, value),
        },
      });
      t.after(() => {
        if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
        else Reflect.deleteProperty(globalThis, 'localStorage');
      });

      const run = reachElevator(seed, rooms);
      const before = loadMetaProfile();
      const base = run.collectBoardInventoryRecords();
      const preview = run.previewExtraction();
      const multiplier = rooms === 5 ? 1 : 1.35;
      const valuesByItem = base.map((item) => Math.round(item.value * multiplier));
      assert.deepEqual(preview.items.map((item) => item.value), valuesByItem);
      assert.equal(preview.total, valuesByItem.reduce((sum, value) => sum + value, 0));
      if (rooms === 10) {
        const roundedOnce = Math.round(base.reduce((sum, item) => sum + item.value, 0) * multiplier);
        assert.notEqual(preview.total, roundedOnce, 'fixture must distinguish the two rounding orders');
      }
      const quote = planExtractionSettlement(preview.items, before.stash.length);
      assert.ok(quote.pointsGained > 0 && quote.stashedItems.length > 0);
      assert.ok(quote.stashedItems.every((item) => item.lootTier !== 'contraband'));
      assert.deepEqual(run.collectBoardInventoryRecords(), base, 'preview leaves base values intact');
      assert.ok(run.extractNow());
      const summary = run.buildRunSummary();
      assert.equal(summary.extractionStatus, rooms === 5 ? 'extracted' : 'deep_extracted');
      assert.deepEqual(summary.extractedItems, preview.items);
      assert.equal(summary.extractedValue, preview.total);

      const settled = settleRunExtractionToMeta(summary);
      assert.ok(settled.ok);
      assert.deepEqual(settled.stashedItems, quote.stashedItems);
      const after = loadMetaProfile();
      assert.equal(after.supplyPoints - before.supplyPoints, quote.pointsGained);
      assert.equal(after.stash.length, before.stash.length + quote.stashedItems.length);
      assert.ok(after.stash.length <= STASH_CAPACITY);
      for (const [idx, item] of quote.stashedItems.entries()) {
        const saved = after.stash[before.stash.length + idx];
        assert.equal(saved.id, item.id);
        assert.equal(saved.value, item.value);
        assert.equal(saved.count, item.count);
        assert.equal(saved.durability, item.durability);
      }
    });
  }
}
