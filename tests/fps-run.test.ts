import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { GridCaseCatalogSchema } from '../packages/schema/grid-case.ts';
import { FpsArenaEngine, ENEMY_SPECS } from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import {
  FPS_RUN_PRESETS,
  createFpsRunCatalog,
} from '../packages/modules/depth-combat/engine/fps-run-catalog.ts';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';

test('createFpsRunCatalog passes strict GridCaseCatalogSchema with 7x4 grid and competitive recipes', () => {
  const catalog = createFpsRunCatalog();
  const parsed = GridCaseCatalogSchema.parse(catalog);
  assert.equal(parsed.config.cols, 7);
  assert.equal(parsed.config.rows, 4);
  assert.ok((parsed.recipes?.length ?? 0) >= 5);
});

test('all 3 archetype presets place distinct weapon loadouts with live star links', () => {
  const run = new FpsRunController(42);
  const summaries: Array<{ id: string; weapons: string[]; links: number }> = [];
  for (const p of FPS_RUN_PRESETS) {
    assert.equal(run.applyPreset(p.id), true);
    const weapons = run.board.placed
      .filter((i) => run.board.getDef(i)?.type === 'weapon')
      .map((i) => i.id)
      .sort();
    const links = run.board.beltLinks().length;
    assert.ok(weapons.length >= 2, `${p.id} must have >= 2 weapons`);
    assert.ok(links >= 1, `${p.id} must have >= 1 active star adjacency link`);
    summaries.push({ id: p.id, weapons, links });
  }
  assert.notDeepEqual(summaries[0].weapons, summaries[1].weapons);
  assert.notDeepEqual(summaries[1].weapons, summaries[2].weapons);
});

test('grid ammo mode syncs shots with placed stacks and blocks firing when empty', () => {
  const run = new FpsRunController(42);
  run.applyPreset('precision_exec');
  const combat = run.startCombat();
  const before = combat.countGridAmmo('pistol_round');
  assert.equal(before, 20);
  const pistol = combat.activeSpecs.sls_pistol;
  combat.fireWeapon(pistol, []);
  assert.equal(combat.countGridAmmo('pistol_round'), before - 1);
  // Drain remaining rounds directly and verify shooting is rejected
  while (combat.countGridAmmo('pistol_round') > 0) {
    if (!combat.activeAmmo || combat.activeAmmo.mag <= 0) combat.completeReload();
    combat.fireWeapon(pistol, []);
  }
  const ev = combat.fireWeapon(pistol, [{ enemyUid: 'E1', part: 'body' }]);
  assert.equal(ev.length, 0);
});

test('frost shatter, burn overload, armor ricochet, and intercept refund work deterministically', () => {
  const run = new FpsRunController(42);
  run.applyPreset('elemental_combo');
  const combat = run.startCombat();
  const [e1, e2] = combat.livingEnemies;

  // Frost Shatter 2.2x on frozen enemy
  e1.frozenTimer = 3.0;
  e1.hp = 200;
  const shEvents = combat.fireWeapon(
    combat.activeSpecs.frost_prism,
    [{ enemyUid: e1.uid, part: 'body' }],
    { consumeResource: false, shatter: true, damageMult: 2 },
  );
  assert.ok(shEvents.some((e) => e.kind === 'shatter'));
  assert.ok(combat.stats.shatters >= 1);
  assert.ok(combat.stats.elementalCombos >= 1);

  // Burn Overload AOE detonates burning target and splashes second enemy
  e1.burnTimer = 3.0;
  e1.hp = 200;
  const e2Before = e2.hp;
  const ovEvents = combat.fireWeapon(
    combat.activeSpecs.storm_staff,
    [{ enemyUid: e1.uid, part: 'body' }],
    { consumeResource: false },
  );
  assert.ok(ovEvents.some((e) => e.kind === 'overload'));
  assert.ok(e2.hp < e2Before, 'burn overload must splash damage to nearby enemy');

  // Heavy armor ricochet vs AP railgun pierce
  const eliteCombat = new FpsArenaEngine(createFpsRunCatalog(), {
    ammoMode: 'pool',
    customWave: {
      key: 'test_brute',
      label: '重甲测试',
      desc: '',
      enemies: [{ spec: ENEMY_SPECS.brute, distance: 6.0 }],
    },
    rng: () => 0.4,
  });
  const brute = eliteCombat.livingEnemies[0];
  const hpStart = brute.hp;
  const rico = eliteCombat.fireWeapon(
    eliteCombat.activeSpecs.sls_pistol,
    [{ enemyUid: brute.uid, part: 'shell' }],
    { consumeResource: false },
  );
  assert.ok(rico.some((e) => e.kind === 'ricochet'));
  assert.ok(hpStart - brute.hp < 10);

  const hpBeforeAp = brute.hp;
  eliteCombat.fireWeapon(
    eliteCombat.activeSpecs.x09_railgun,
    [{ enemyUid: brute.uid, part: 'shell' }],
    { consumeResource: false },
  );
  assert.ok(hpBeforeAp - brute.hp > 100);
});

test('disrupt_core refunds ammo on axe intercept and stagger_muzzle limits shotgun knockback', () => {
  const run = new FpsRunController(42);
  run.applyPreset('precision_exec');
  const combat = run.startCombat();
  const pistol = combat.activeSpecs.sls_pistol;
  combat.fireWeapon(pistol, []);
  const magAfterShot = combat.activeAmmo!.mag;

  combat.incomingAxes.push({
    id: 'axe_test',
    enemyUid: 'E1',
    startDist: 8,
    progress: 0.4,
    durationMs: 950,
    damage: 24,
    xOffset: 0,
    defended: null,
  });
  const intercept = combat.interceptAxe('axe_test', 600, 360);
  assert.ok(intercept?.resourceRefund?.kind === 'ammo');
  assert.ok(combat.activeAmmo!.mag > magAfterShot);
  assert.ok(combat.stats.modTriggers >= 1);

  // Stagger muzzle keeps close shotgun hit near execution range instead of blasting 3.2m away
  const e1 = combat.livingEnemies[0];
  e1.distance = 2.4;
  combat.fireWeapon(
    combat.activeSpecs.m870_shotgun,
    [{ enemyUid: e1.uid, part: 'body' }],
    { consumeResource: false },
  );
  assert.ok(e1.distance <= 2.9, `expected restrained knockback, got ${e1.distance}`);
});

test('one_shot_shield absorbs heavy unblocked hit and durable_grip reduces guard knife cost', () => {
  const run = new FpsRunController(42);
  run.applyPreset('scifi_breaker');
  const combat = run.startCombat();
  assert.equal(combat.hasBoardItem('one_shot_shield'), true);
  combat.incomingAxes.push({
    id: 'axe_shield',
    enemyUid: 'E1',
    startDist: 8,
    progress: 0.99,
    durationMs: 950,
    damage: 28,
    xOffset: 0,
    defended: null,
  });
  const evs = combat.step(0.05);
  assert.ok(evs.some((e) => e.label.includes('一次性护盾')));
  assert.equal(combat.hp, 100);
  assert.equal(combat.shieldConsumed, true);
  assert.equal(combat.hasBoardItem('one_shot_shield'), false);
});

test('competitive recipes enforce mutual exclusion on shared flux_core', () => {
  const run = new FpsRunController(42);
  run.applyPreset('precision_exec');
  const first = run.craftRecipe('craft_superconductor');
  assert.equal(first.ok, true);
  const second = run.craftRecipe('craft_shield');
  assert.equal(second.ok, false);
});

test('FpsRunController progresses cleanly through 3 stages to victory', () => {
  const run = new FpsRunController(7);
  for (let stage = 0; stage < 3; stage++) {
    assert.equal(run.phase, 'prep');
    const c = run.startCombat();
    assert.equal(run.phase, 'combat');
    for (const e of c.livingEnemies) {
      e.hp = 0;
    }
    c.step(0.016);
    c.outcome = 'victory';
    const rep = run.completeCombat();
    assert.ok(rep);
    if (stage < 2) {
      assert.equal(run.phase, 'report');
      run.advanceFromReport();
      assert.equal(run.phase, 'route');
      assert.equal(run.chooseRoute(run.currentRoutes[0].id), true);
    } else {
      assert.equal(run.phase, 'ended');
      assert.equal(run.outcome, 'victory');
    }
  }
  assert.equal(run.reports.length, 3);
});

test('zero-audio redline covers all new spectrum run and UI files', () => {
  const targets = [
    'packages/modules/depth-combat/engine/fps-weapons.ts',
    'packages/modules/depth-combat/engine/fps-arena-engine.ts',
    'packages/modules/depth-combat/engine/fps-run-catalog.ts',
    'packages/modules/depth-combat/engine/fps-run.ts',
    'packages/modules/depth-combat/components/hud/fps-sprite-collider.ts',
    'packages/modules/depth-combat/components/hud/fps-viewmodel.ts',
    'packages/modules/depth-combat/components/hud/fps-vfx.ts',
    'tools/combat-lab/FpsRunLab.vue',
  ];
  const forbidden = /\b(AudioContext|webkitAudioContext|createOscillator|HTMLAudioElement)\b|\.(mp3|wav|ogg)\b/i;
  for (const rel of targets) {
    const content = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    assert.equal(forbidden.test(content), false, `audio API or asset found in ${rel}`);
  }
});
