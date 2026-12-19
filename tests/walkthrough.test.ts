import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { WalkthroughStepSchema } from '../packages/schema/walkthrough.ts';
import { runWalkthroughSteps, runWalkthroughSuite } from '../packages/core/engine/session.ts';
import { loadGameBundleFromDisk, loadHeadlessModulesForGame, runGameWalkthrough } from '../tools/walkthrough/run-walkthrough.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gamesRoot = path.join(root, 'tests', 'fixtures');
const modulesRoot = path.join(root, 'packages', 'modules');

test('rpd-demo headless walkthrough completes full main loop within 3 seconds', async () => {
  const res = await runGameWalkthrough(gamesRoot, 'rpd-demo');
  assert.equal(res.ok, true, res.failure?.message ?? 'walkthrough failed');
  assert.ok(res.stepsExecuted >= 20);
  assert.ok(res.durationMs < 3000, `Expected < 3000ms, got ${res.durationMs}ms`);
  assert.equal(res.state.currentLocation, 'rpd_d_dark_room');
  assert.equal(res.state.quests.rpd_demo_escape?.completed, true);
});

test('runWalkthroughSteps supports stopAtCheckpoint state replay for debug jumps', async () => {
  const { bundle, walkthrough } = loadGameBundleFromDisk(path.join(gamesRoot, 'rpd-demo'));
  const modules = await loadHeadlessModulesForGame(modulesRoot, bundle.manifest.modules ?? []);
  const res = await runWalkthroughSteps(bundle, walkthrough, {
    stopAtCheckpoint: 'before_office',
    modules,
  });
  assert.equal(res.ok, true, res.failure?.message ?? 'walkthrough failed');
  assert.equal(res.state.currentLocation, 'rpd_d_west_office');
  assert.equal(res.state.inventory.re2_map_1f, 1);
  assert.equal(res.state.inventory.re2_officer_notebook, 1);
});

test('empty case reserves allow record extraction and a 21 HP bypass, but not a free frontal victory', async () => {
  const { bundle, walkthrough } = loadGameBundleFromDisk(path.join(root, 'games', 'rpd-last-roll'));
  const modules = await loadHeadlessModulesForGame(modulesRoot, bundle.manifest.modules ?? []);
  const defaults = bundle.combat!.runDefaults;
  defaults.knifeDurability = 0;
  defaults.startAmmo = { pistol: { mag: 0, reserve: 0 }, shotgun: { mag: 0, reserve: 0 } };
  const bypass = walkthrough.segments!.find(s => s.id === 'seg_maint_bypass')!;
  const start = bypass.initialState!;
  const run = async (hp: number, steps: NonNullable<typeof walkthrough.steps>) =>
    (await runWalkthroughSuite(bundle, { title: '低补给', segments: [{
      id: 'scarcity', title: '资源耗尽', steps,
      initialState: { ...start, flags: { ...start.flags, 'status.hp': hp } },
    }] }, { modules })).segments[0].result;
  const extract = { hotspot: 'lr_spot_hall_desk', choices: [0] };
  // Skip the optional cache. Both mandatory fights must be resolved by the engine.
  const main = walkthrough.steps!;
  const shortcut = main.findIndex(step => step.hotspot === 'lr_spot_office_spade');
  assert.ok(shortcut >= 0);
  const minimal = await runWalkthroughSteps(bundle, {
    title: '空弹匣与损坏刀具开局',
    steps: [
      ...main.slice(0, shortcut + 1).filter(step => step.hotspot !== 'lr_spot_cache_box'),
      { travel: 'hall' },
      { ...extract, assert: { flags: { 'event.extract_tier': 'record' } } },
    ],
  }, { modules });
  assert.ok(minimal.ok, minimal.failure?.message ?? 'minimum route failed');
  const safe = await run(20, [
    { travel: 'maint_duct', expectBlocked: true }, { travel: 'office' }, { travel: 'hall' },
    { ...extract, assert: { flags: { 'event.extract_tier': 'record' } } },
  ]);
  assert.ok(safe.ok, safe.failure?.message ?? 'route failed');
  const photo = await run(21, [
    { travel: 'maint_duct', assert: { hpRange: [1, 1] } }, ...bypass.steps.slice(1),
  ]);
  assert.ok(photo.ok, photo.failure?.message ?? 'route failed');
  const assault = await run(20, [{
    hotspot: 'lr_spot_gate_store_combat', combatOutcome: 'victory',
    assert: { flags: { 'event.run_failed': true, 'event.store_cleared': false } },
  }]);
  assert.ok(assault.ok, assault.failure?.message ?? 'route failed');
});

test('walkthrough rejects injected damage, ammunition and remaining enemy health', () => {
  for (const [key, value] of Object.entries({
    combatDamage: 12, combatAmmoUsed: { pistol: 4 }, combatEnemyHpLeft: 1,
  })) {
    assert.equal(WalkthroughStepSchema.safeParse({ combatOutcome: 'victory', [key]: value }).success, false);
  }
});
