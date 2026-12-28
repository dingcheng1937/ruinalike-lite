import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BENCHMARK_SEEDS,
  FpsRunController,
  type AgentContractId,
  type LockdownLevel,
} from '../packages/modules/depth-combat/engine/fps-run.ts';
import {
  ANOMALY_PROTOTYPE_WEAPON_IDS,
  buildDraftOptions,
} from '../packages/modules/depth-combat/engine/extraction-waves.ts';
import {
  carriedTray,
  checkKitLayout,
  groundTray,
} from '../packages/modules/depth-combat/engine/field-kit.ts';
import {
  loadMetaProfile,
  settleRunExtractionToMeta,
} from '../packages/modules/depth-combat/components/fps/spectrum-profile.ts';

function clearCurrentRoom(run: FpsRunController) {
  const arena = run.startCombat();
  for (const enemy of arena.livingEnemies) enemy.hp = 0;
  arena.outcome = 'victory';
  assert.ok(run.completeCombat());
  run.advanceFromReport();
}

test('A1 survival convergence: Rooms 1-5 drafts exclude sci-fi/magic weapons while Deep Sector & classic retain them', () => {
  for (const seed of BENCHMARK_SEEDS) {
    const run = new FpsRunController(seed, undefined, undefined, { mode: 'extraction' });
    for (let stageIndex = 0; stageIndex < 5; stageIndex++) {
      const drafts = buildDraftOptions({
        isExtractionMode: true,
        seed,
        stageIndex,
        extractionInterval: 5,
        board: run.board,
        draftPickedIds: new Set(),
      });
      for (const opt of drafts) {
        assert.equal(
          ANOMALY_PROTOTYPE_WEAPON_IDS.has(opt.itemId),
          false,
          `Room ${stageIndex + 1} seed ${seed} leaked anomaly prototype ${opt.itemId}`,
        );
      }
    }
  }

  // Deep Sector (stageIndex >= 5) unlocks anomaly prototypes in the pool
  const deepSeen = new Set<string>();
  const probe = new FpsRunController(17, undefined, undefined, { mode: 'extraction' });
  for (let seed = 1; seed <= 40; seed++) {
    for (const opt of buildDraftOptions({
      isExtractionMode: true,
      seed,
      stageIndex: 6,
      extractionInterval: 5,
      board: probe.board,
      draftPickedIds: new Set(),
    })) {
      if (ANOMALY_PROTOTYPE_WEAPON_IDS.has(opt.itemId)) deepSeen.add(opt.itemId);
    }
  }
  assert.ok(deepSeen.size > 0, 'Deep Sector should unlock anomaly prototype weapons');

  // Classic mode keeps full tri-spectrum drafts untouched
  const classicSeen = new Set<string>();
  const classic = new FpsRunController(17, undefined, undefined, { mode: 'classic' });
  for (let seed = 1; seed <= 30; seed++) {
    for (const opt of buildDraftOptions({
      isExtractionMode: false,
      seed,
      stageIndex: 1,
      board: classic.board,
      draftPickedIds: new Set(),
    })) {
      if (ANOMALY_PROTOTYPE_WEAPON_IDS.has(opt.itemId)) classicSeen.add(opt.itemId);
    }
  }
  assert.ok(classicSeen.size > 0, 'Classic mode must retain tri-spectrum weapons');
});

test('agent contracts grant distinct opening gear cleanly inside 4x4 finite carry and apply smuggler discount', () => {
  const contracts: AgentContractId[] = ['standard', 'stalker', 'gunsmith', 'smuggler'];
  for (const contractId of contracts) {
    const run = new FpsRunController(17, undefined, undefined, {
      mode: 'extraction',
      contractId,
    });
    assert.equal(groundTray(run.board).length, 0, `${contractId} should fit without ground overflow`);
    assert.equal(checkKitLayout(run.board, run.board.snapshotLayout()), '');
    const ids = carriedTray(run.board).map((i) => i.id);
    if (contractId === 'stalker') {
      assert.ok(ids.includes('hand_axe'));
      assert.ok(!ids.includes('sticks'));
    } else if (contractId === 'gunsmith') {
      assert.ok(ids.includes('laser_sight'));
      assert.ok(ids.includes('ammo_parts'));
    } else if (contractId === 'smuggler') {
      const drive = carriedTray(run.board).find((i) => i.id === 'encrypted_drive');
      assert.ok(drive);
      assert.ok(run.lockedIngredients.has(drive.uid));
    }
  }

  // Smuggler receives 10% black-market discount compared to standard
  const std = new FpsRunController(17, undefined, undefined, { mode: 'extraction', contractId: 'standard' });
  const smg = new FpsRunController(17, undefined, undefined, { mode: 'extraction', contractId: 'smuggler' });
  std.quickCraftStarterGear();
  smg.quickCraftStarterGear();
  clearCurrentRoom(std);
  clearCurrentRoom(smg);
  std.skipDraftForRest();
  smg.skipDraftForRest();
  const stdPrice = std.currentShopOffers.find((o) => o.id === 'shop_survival_kit')!.requiredValue;
  const smgPrice = smg.currentShopOffers.find((o) => o.id === 'shop_survival_kit')!.requiredValue;
  assert.equal(stdPrice, 48);
  assert.ok(smgPrice < stdPrice);
});

test('wildcard 3rd route & risk events expand Rooms 2-4 without perturbing core routes, and rush orders appear in shop', () => {
  const run = new FpsRunController(17, undefined, undefined, {
    mode: 'extraction',
    lockdownLevel: 3,
  });
  run.quickCraftStarterGear();
  clearCurrentRoom(run);
  run.skipDraftForRest();
  run.leaveShop();

  // Room 2 offers 3 routes: core armory, core arcane, plus seeded wildcard route with guaranteed Lv.3 risk event
  assert.equal(run.currentRoutes.length, 3);
  assert.deepEqual(
    run.currentRoutes.map((r) => r.id),
    ['armory', 'arcane', 'wild'],
  );
  const wild = run.currentRoutes[2];
  assert.ok(wild.riskEvent, 'Lockdown Lv.3 must trigger a risk event on the wildcard route');

  // Verify blackmarket_rush triggers shop_rush_order after clearing the event room
  let foundRush = false;
  for (let seed = 1; seed <= 50 && !foundRush; seed++) {
    const probe = new FpsRunController(seed, undefined, undefined, {
      mode: 'extraction',
      lockdownLevel: 3,
    });
    probe.quickCraftStarterGear();
    clearCurrentRoom(probe);
    probe.skipDraftForRest();
    probe.leaveShop();
    const w = probe.currentRoutes.find((r) => r.id === 'wild');
    if (w?.riskEvent?.id !== 'blackmarket_rush') continue;
    assert.ok(probe.chooseRoute('wild'));
    clearCurrentRoom(probe);
    probe.skipDraftForRest();
    assert.ok(
      probe.currentShopOffers.some((o) => o.id === 'shop_rush_order'),
      'blackmarket_rush event must unlock shop_rush_order in the next shop',
    );
    foundRush = true;
  }
  assert.ok(foundRush, 'Should observe at least one blackmarket_rush seed across 1..50');
});

test('lockdown levels scale enemy stats, reward multipliers, and progressive meta unlock up to Lv.3', (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });

  const lv0 = new FpsRunController(17, undefined, undefined, { mode: 'extraction', lockdownLevel: 0 });
  const lv3 = new FpsRunController(17, undefined, undefined, { mode: 'extraction', lockdownLevel: 3 });
  assert.ok(lv3.nextWave.enemies[0].spec.maxHp > lv0.nextWave.enemies[0].spec.maxHp);
  assert.equal(lv0.extractionMultiplier, 1);
  assert.equal(lv3.extractionMultiplier, 1.8);

  // Progressive unlock Lv.0 -> Lv.1 -> Lv.2 -> Lv.3 upon extracting at current max level
  for (const level of [0, 1, 2, 3] as LockdownLevel[]) {
    const run = new FpsRunController(17, undefined, undefined, {
      mode: 'extraction',
      lockdownLevel: level,
      extractionInterval: 2,
      maxRooms: 2,
    });
    run.quickCraftStarterGear();
    clearCurrentRoom(run);
    run.skipDraftForRest();
    run.leaveShop();
    assert.ok(run.chooseRoute(run.currentRoutes[0].id));
    clearCurrentRoom(run);
    run.skipDraftForRest();
    assert.ok(run.extractNow());
    const summary = run.buildRunSummary();
    assert.equal(summary.lockdownLevel, level);
    if (level >= 2) assert.ok(summary.medals.includes(`封锁 Lv.${level} 突围`));
    const settled = settleRunExtractionToMeta(summary);
    assert.ok(settled.ok);
    const profile = loadMetaProfile();
    assert.equal(profile.bestLockdownCleared, level);
    assert.equal(profile.maxLockdownUnlocked, Math.min(3, level + 1));
  }
});
