import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runWalkthroughSteps } from '../packages/core/engine/session.ts';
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
