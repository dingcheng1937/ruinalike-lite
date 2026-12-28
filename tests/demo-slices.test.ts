import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildEconomyDemoRun,
  buildPackDemoRun,
  buildVisualDemoWave,
  RANGED_DEMO_LOADOUT,
  RANGED_DEMO_STATIONS,
} from '../packages/modules/depth-combat/engine/demo-presets.ts';
import {
  carriedTray,
  checkKitLayout,
  groundTray,
} from '../packages/modules/depth-combat/engine/field-kit.ts';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';

test('D4 pack demo scenarios stay valid on real 4x4 AttacheCaseBoard and overflow hits groundTray', () => {
  const starter = buildPackDemoRun('starter');
  assert.equal(starter.phase, 'prep');
  assert.equal(groundTray(starter.board).length, 0);
  assert.equal(checkKitLayout(starter.board, starter.board.snapshotLayout()), '');

  const overflow = buildPackDemoRun('overflow');
  assert.equal(overflow.phase, 'prep');
  assert.ok(groundTray(overflow.board).length > 0, 'overflow scenario must demonstrate ground tray');
  assert.ok(carriedTray(overflow.board).length > 0);
  assert.equal(checkKitLayout(overflow.board, overflow.board.snapshotLayout()), '');

  const links = buildPackDemoRun('links');
  assert.equal(links.phase, 'prep');
  assert.ok(links.board.placed.some((i) => i.id === 'laser_sight'));
  assert.equal(checkKitLayout(links.board, links.board.snapshotLayout()), '');
});

test('D5 economy demo stages land directly on valid shop, 3-route event, and Room-5 extraction phases', () => {
  const shopRun = buildEconomyDemoRun('shop');
  assert.equal(shopRun.phase, 'shop');
  assert.ok(shopRun.currentShopOffers.length >= 5);
  assert.ok(shopRun.listBarterCandidates().some((c) => c.lootTier === 'contraband'));

  const routeRun = buildEconomyDemoRun('route');
  assert.equal(routeRun.phase, 'route');
  assert.equal(routeRun.currentRoutes.length, 3);
  assert.equal(routeRun.currentRoutes[2].id, 'wild');

  const extractRun = buildEconomyDemoRun('extract');
  assert.equal(extractRun.phase, 'extract');
  assert.ok(extractRun.previewExtraction().total > 0);
});

test('D3 ranged stations and D6 visual wave launch cleanly on real FpsArenaEngine', () => {
  for (const station of RANGED_DEMO_STATIONS) {
    const run = new FpsRunController(42, undefined, undefined, { mode: 'classic' });
    run.board.placed = [];
    run.board.tray = [];
    run.board.rebuildOccupancy();
    for (const [id, x, y, count] of RANGED_DEMO_LOADOUT) {
      const added = run.board.addItemToTray(id, count ?? 1);
      const inst = added[0] ?? run.board.tray.find((t) => t.id === id);
      if (inst) run.board.placeFromTray(inst.uid, x, y, 0);
    }
    run.board.rebuildOccupancy();
    run.nextWave = station.wave;
    const arena = run.startCombat('practice');
    assert.ok(arena.livingEnemies.length >= 1, station.id);
    assert.ok(arena.slots.some((s) => s.weaponId === 'bow'));
    assert.ok(arena.slots.some((s) => s.weaponId === 'crossbow'));
    assert.ok(arena.slots.some((s) => s.weaponId === 'sls_pistol'));
    assert.ok(arena.slots.some((s) => s.weaponId === 'm870_shotgun'));
    assert.ok(arena.slots.some((s) => s.weaponId === 'simple_knife'));
  }

  const visRun = new FpsRunController(42, undefined, undefined, { mode: 'classic' });
  visRun.board.placed = [];
  visRun.board.tray = [];
  visRun.board.rebuildOccupancy();
  for (const [id, x, y, count] of RANGED_DEMO_LOADOUT) {
    const added = visRun.board.addItemToTray(id, count ?? 1);
    const inst = added[0] ?? visRun.board.tray.find((t) => t.id === id);
    if (inst) assert.ok(visRun.board.placeFromTray(inst.uid, x, y, 0).ok, id);
  }
  visRun.nextWave = buildVisualDemoWave();
  const visArena = visRun.startCombat('practice');
  assert.equal(visArena.livingEnemies.length, 2);
});
