import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createEnemyAttack } from '../packages/combat-core/tactical.ts';
import { startArena } from '../packages/modules/depth-combat/engine/corridor-adapter.ts';
import { GridCaseCatalogSchema } from '../packages/schema/grid-case.ts';
import {
  FpsArenaEngine,
  ENEMY_SPECS,
  ROGUELITE_ENEMY_SPECS,
} from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import {
  FPS_RUN_PRESETS,
  createFpsRunCatalog,
  diagnoseCaseAttachments,
} from '../packages/modules/depth-combat/engine/fps-run-catalog.ts';
import { BENCHMARK_SEEDS, FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';

test('createFpsRunCatalog passes strict GridCaseCatalogSchema with 7x4 grid and competitive recipes', () => {
  const catalog = createFpsRunCatalog();
  const parsed = GridCaseCatalogSchema.parse(catalog);
  assert.equal(parsed.config.cols, 7);
  assert.equal(parsed.config.rows, 4);
  assert.ok((parsed.recipes?.length ?? 0) >= 5);
});

test('all archetype presets place distinct weapon loadouts with live star links', () => {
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

test('FpsRunController progresses cleanly through 3 stages (report -> draft -> route) to victory and S/A/B/C summary', () => {
  const run = new FpsRunController(7);
  for (let stage = 0; stage < 3; stage++) {
    assert.equal(run.phase, 'prep');
    if (stage > 0) {
      assert.equal(run.applyPreset('scifi_breaker'), false, 'mid-run preset switch must be locked');
    }
    const c = run.startCombat();
    assert.equal(run.phase, 'combat');
    assert.equal(c.room, ['loading', 'corridor', 'junction'][stage]);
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
      assert.equal(run.phase, 'draft');
      assert.equal(run.currentDrafts.length, 3);
      assert.equal(run.chooseDraft(run.currentDrafts[0].id), true);
      assert.equal(run.phase, 'route');
      assert.equal(run.chooseRoute(run.currentRoutes[0].id), true);
    } else {
      assert.equal(run.phase, 'ended');
      assert.equal(run.outcome, 'victory');
    }
  }
  assert.equal(run.reports.length, 3);
  const summary = run.buildRunSummary();
  assert.equal(summary.outcome, 'victory');
  assert.ok(['S', 'A', 'B', 'C'].includes(summary.grade));
});

test('diagnoseCaseAttachments detects active, unlinked, and wrong-target star links', () => {
  const run = new FpsRunController(42);
  run.applyPreset('precision_exec');
  const active = diagnoseCaseAttachments(run.board);
  assert.ok(active.length >= 3);
  assert.ok(active.every((d) => d.status === 'active'));

  // Rotate laser_sight to point away into empty space
  const laser = run.board.placed.find((i) => i.id === 'laser_sight')!;
  laser.rotation = 0;
  const diag = diagnoseCaseAttachments(run.board).find((d) => d.uid === laser.uid)!;
  assert.notEqual(diag.status, 'active');

  // Place stagger_muzzle pointing into combat_knife (wrong target)
  const muzzle = run.board.placed.find((i) => i.id === 'stagger_muzzle')!;
  muzzle.x = 5;
  muzzle.y = 0;
  muzzle.rotation = 0;
  run.board.rebuildOccupancy();
  const wrong = diagnoseCaseAttachments(run.board).find((d) => d.uid === muzzle.uid)!;
  assert.equal(wrong.status, 'wrong_target');
});

test('corridor props, regenerator suppression, shield guard AP shred, and brute enrage work deterministically', () => {
  const catalog = createFpsRunCatalog();
  const c = new FpsArenaEngine(catalog, {
    ammoMode: 'pool',
    customWave: {
      key: 'test_vertical',
      label: '机关与精英测试',
      desc: '',
      mutator: 'wet_conduit',
      props: [
        { kind: 'barrel', distance: 5.5, lane: -1 },
        { kind: 'electric_box', distance: 6.5, lane: 1 },
      ],
      enemies: [
        { spec: ENEMY_SPECS.regenerator, distance: 5.0 },
        { spec: ENEMY_SPECS.shield_guard, distance: 6.0 },
        { spec: ENEMY_SPECS.brute, distance: 7.5 },
      ],
    },
    rng: () => 0.4,
  });

  const regen = c.enemies[0];
  const shield = c.enemies[1];
  const brute = c.enemies[2];

  // Regenerator heals when not burning/frozen
  regen.hp = 120;
  c.step(0.6);
  assert.ok(regen.hp > 120, 'regenerator must heal when healthy');

  // Trigger barrel -> burns regenerator and suppresses regen
  const barrelEvs = c.triggerProp(c.props[0].id);
  assert.ok(barrelEvs.some((e) => e.kind === 'prop'));
  assert.ok(regen.burnTimer > 0);
  const regenHpBurning = regen.hp;
  const burnStepEvs = c.step(0.6);
  assert.equal(burnStepEvs.some((e) => e.kind === 'regen'), false);
  assert.ok(regen.hp <= regenHpBurning);

  // Trigger electric box -> stuns enemies and triggers overload on burning foes
  const boxEvs = c.triggerProp(c.props[1].id);
  assert.ok(boxEvs.some((e) => e.kind === 'overload'));
  assert.ok(shield.shieldHp < ENEMY_SPECS.shield_guard.maxShield!);
  assert.ok(c.stats.propsTriggered === 2);

  // Brute half-HP triggers phase 2 enrage (reset state since props may have already injured brute)
  brute.enraged = false;
  brute.hp = Math.round(ENEMY_SPECS.brute.maxHp * 0.52);
  const hitEvs = c.fireWeapon(c.activeSpecs.x09_railgun, [{ enemyUid: brute.uid, part: 'body' }], {
    consumeResource: false,
  });
  assert.equal(brute.enraged, true);
  assert.ok(hitEvs.some((e) => e.kind === 'enrage'));
});

test('cross-spectrum relics (frost_mag, flux_conduit), tray salvage, and 6 benchmark seeds work reliably', () => {
  const seenMutators = new Set<string>();
  for (const seed of BENCHMARK_SEEDS) {
    const r = new FpsRunController(seed);
    assert.ok(r.nextWave.mutator);
    seenMutators.add(r.nextWave.mutator!);
  }
  assert.ok(seenMutators.size >= 2, 'benchmark seeds must vary mutators');

  const run = new FpsRunController(42);
  run.applyPreset('precision_exec');
  // Salvage tray precision_parts into ammo
  const parts = run.board.tray.find((t) => t.id === 'precision_parts')!;
  assert.equal(run.salvageTrayItem(parts.uid, 'ammo').ok, true);

  // Equip L-shape frost_mag & T-shape flux_conduit on a custom test board
  const custom = new FpsRunController(17);
  custom.board.placed = [];
  custom.board.tray = [];
  custom.board.rebuildOccupancy();
  const addPlace = (id: string, x: number, y: number, rotation = 0) => {
    const added = custom.board.addItemToTray(id, 1);
    const res = custom.board.placeFromTray(added[0].uid, x, y, rotation);
    assert.equal(res.ok, true, `failed to place ${id} at (${x},${y})`);
  };
  addPlace('sls_pistol', 0, 0, 0); // (0..1, 0..1)
  addPlace('flux_conduit', 2, 0, 0); // body (2,0)(2,1), stars (1,0) & (3,0)
  addPlace('frost_mag', 3, 2, 2); // star left -> WAIT put at (0,2) rot 0 star right? No put at (2,2)
  custom.board.placed = custom.board.placed.filter((p) => p.id !== 'frost_mag');
  custom.board.rebuildOccupancy();
  // Place frost_mag at (2,1)? No, use x=0,y=2 pistol? Keep it simple: put pistol at (0,0) and frost_mag at (2,0)
  const fmRun = new FpsRunController(17);
  fmRun.board.placed = [];
  fmRun.board.tray = [];
  fmRun.board.rebuildOccupancy();
  const p2 = fmRun.board.addItemToTray('sls_pistol', 1)[0];
  fmRun.board.placeFromTray(p2.uid, 0, 0, 0);
  const fc = fmRun.board.addItemToTray('flux_conduit', 1)[0];
  fmRun.board.placeFromTray(fc.uid, 2, 0, 0); // star left hits (1,0) pistol!
  const fm = fmRun.board.addItemToTray('frost_mag', 1)[0];
  fmRun.board.placeFromTray(fm.uid, 0, 2, 3); // rot 3: cell (0,2)(1,2), star up at (0,1) pistol!
  const c = fmRun.startCombat();
  const foe = c.livingEnemies[0];
  const evs = c.fireWeapon(c.activeSpecs.sls_pistol, [{ enemyUid: foe.uid, part: 'head' }], {
    consumeResource: false,
  });
  assert.ok(foe.chill >= 26, 'frost_mag must apply chill on firearm hit');
  assert.ok(evs.some((e) => e.secondaryRefund?.mana === 22), 'flux_conduit must refund mana on headshot');
  assert.ok(c.stats.modBreakdown['寒霜弹匣'] >= 1);
  assert.ok(c.stats.modBreakdown['聚能转接环'] >= 1);

  // M79 & Astral Wand salvo check
  const salvo = c.resolveAstralSalvo([foe.uid], 42);
  assert.ok(salvo.length >= 1);
  const rep = c.buildBattleReport();
  assert.ok(rep.tacticalNotes.length >= 1);
  assert.ok(Object.keys(rep.buildSide.modBreakdown).length >= 2);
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
    'packages/modules/depth-combat/components/hud/combat-art/spectrum.ts',
    'packages/modules/depth-combat/components/fps/spectrum-profile.ts',
    'tools/combat-lab/FpsRunLab.vue',
  ];
  const forbidden = /\b(AudioContext|webkitAudioContext|createOscillator|HTMLAudioElement)\b|\.(mp3|wav|ogg)\b/i;
  for (const rel of targets) {
    const content = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    assert.equal(forbidden.test(content), false, `audio API or asset found in ${rel}`);
  }
});

for (const mode of ['run', 'practice'] as const) {
  test(mode + ' keeps its arena and uses the same decaying escape and grab damage', () => {
    const c = new FpsRunController(17).startCombat(mode);
    assert.equal(c.room, mode === 'run' ? 'loading' : 'corridor');
    assert.ok(c.corridor);
    const foe = c.livingEnemies[0];
    c.grabbedByUid = foe.uid;
    c.interaction = { kind: 'grab', foe, ms: 0, duration: 260, start: foe.distance };
    c.step(.76);
    assert.equal(c.hp, 96);
    for (let i = 0; i < 4; i++) assert.equal(c.struggle(), null);
    assert.equal(c.struggleProgress, 80);
    c.paused = true;
    c.step(1);
    assert.equal(c.hp, 96);
    assert.equal(c.struggleProgress, 80);
    c.paused = false;
    c.step(.4);
    assert.equal(c.struggleProgress, 60);
    assert.equal(c.struggle(), null);
    assert.equal(c.struggle()?.kind, 'safe');
    assert.equal(c.grabbedByUid, null);
  });

  test(mode + ' breaks full elite stance on a perfect melee parry', () => {
    const run = new FpsRunController(17);
    run.nextWave = { ...run.nextWave, enemies: [{ spec: ENEMY_SPECS.brute, distance: 1.6 }] };
    const c = run.startCombat(mode);
    const e = c.enemies[0];
    e.lanePosition = 0;
    for (let i = 0; i < 300 && !c.isEnemyInYellowWindow(e); i++) c.step(.01);
    assert.ok(c.isEnemyInYellowWindow(e));
    assert.equal(e.stance, e.spec.maxStance);
    c.triggerGuard();
    c.releaseGuard();
    c.step(.26);
    assert.equal(c.stats.parries, 1);
    assert.equal(e.staggerKind, 'face');
    assert.ok(e.downMs > 0);
  });
}

test('both corridors scale the same pistol hit to 80% of arena damage', () => {
  const hit = (c: FpsArenaEngine) => {
    const e = c.enemies[0];
    const hp = e.hp;
    c.fireWeapon(c.activeSpecs.sls_pistol, [{ enemyUid: e.uid, part: 'body' }], { consumeResource: false });
    return hp - e.hp;
  };
  const baseline = new FpsRunController(17);
  const damage = hit(new FpsArenaEngine(baseline.catalog, {
    customWave: baseline.nextWave, tacticalMovement: true, existingBoard: baseline.board,
    weaponPack: 'grid_loadout', ammoMode: 'grid', usePlacedWeaponsOnly: true,
  }));
  assert.ok(damage > 0);
  for (const mode of ['run', 'practice'] as const) {
    assert.equal(hit(new FpsRunController(17).startCombat(mode)), Math.round(damage * .8));
  }
});

function reachDraft(run: FpsRunController, shoot = false) {
  const c = run.startCombat();
  assert.equal(run.completeCombat(), null, 'a live wave cannot be skipped');
  if (shoot) c.fireWeapon(c.activeSpecs.sls_pistol, [{enemyUid: c.enemies[0].uid, part: 'body'}]);
  c.outcome = 'victory';
  assert.ok(run.completeCombat());
  assert.equal(run.completeCombat(), null);
  run.advanceFromReport();
  assert.equal(run.currentDrafts.length, 3);
}

function inventory(run: FpsRunController, id: string) {
  return [...run.board.placed, ...run.board.tray]
    .filter(item => item.id === id)
    .reduce((sum, item) => sum + (item.count ?? 1), 0);
}

test('ammunition is conserved on all three reward paths, including a full case', () => {
  for (const mode of ['empty', 'partial', 'full']) {
    const run = new FpsRunController(17);
    reachDraft(run);
    run.skipDraftForRest();
    run.chooseRoute(run.currentRoutes[0].id);
    reachDraft(run);
    run.skipDraftForRest();
    const board = run.board;
    board.placed = [];
    board.tray = [];
    board.rebuildOccupancy();
    if (mode === 'partial') {
      const stack = board.addItemToTray('heavy_round', 5)[0];
      assert.ok(board.placeFromTray(stack.uid, 0, 0).ok);
    }
    if (mode === 'full') {
      for (let i = 0; i < 28; i++) assert.ok(board.autoPlaceInBoard('green_herb').ok);
    }
    const before = inventory(run, 'heavy_round');
    assert.ok(run.chooseRoute('armory'));
    assert.equal(run.chooseRoute('armory'), false);
    assert.equal(inventory(run, 'heavy_round'), before + 6);
    const reserve = board.tray.find(i => i.id === 'heavy_round');
    if (mode === 'full') {
      assert.equal(reserve?.count, 6);
      assert.equal(run.placeFirstFit(reserve!.uid), false);
      assert.equal(run.salvageTrayItem(reserve!.uid, 'ammo').ok, false);
      assert.equal(inventory(run, 'heavy_round'), 6);
    } else assert.equal(reserve, undefined);
  }

  const run = new FpsRunController(17);
  const before = inventory(run, 'pistol_round');
  assert.ok(run.salvageTrayItem(run.board.tray[0].uid, 'ammo').ok);
  assert.equal(inventory(run, 'pistol_round'), before + 6);
  reachDraft(run);
  const option = run.currentDrafts[0];
  run.currentDrafts = [{ ...option, extraItemId: 'heavy_round', extraCount: 6 }];
  assert.ok(run.chooseDraft(option.id));
  assert.equal(inventory(run, 'heavy_round'), 6);
});

test('same seed replays encounters and offers regardless of combat RNG or restart history', () => {
  const run = new FpsRunController(17);
  const play = (shoot: boolean) => {
    const waves = [];
    const offers = [];
    for (let i = 0; i < 2; i++) {
      waves.push(run.nextWave);
      reachDraft(run, shoot);
      offers.push(run.currentDrafts.map(d => d.id));
      run.skipDraftForRest();
      offers.push(run.currentRoutes.map(r => r.id));
      const next = run.currentRoutes[0];
      assert.ok(run.chooseRoute(next.id));
      assert.deepEqual(run.nextWave, next.nextWave);
    }
    return { waves: [...waves, run.nextWave], offers };
  };
  const expected = play(false);
  run.restart(91);
  play(true);
  run.restart(17);
  assert.equal(run.latestReport, null);
  assert.equal(run.hp, 100);
  assert.equal(run.knife, 60);
  assert.equal(inventory(run, 'pistol_round'), 20);
  assert.deepEqual(play(true), expected);
});

test('rest, active relic and battle losses carry into the final encounter', () => {
  const run = new FpsRunController(17);
  run.hp = 60;
  run.knife = 30;
  reachDraft(run);
  run.skipDraftForRest();
  assert.equal(run.hp, 75);
  assert.equal(run.knife, 42);
  run.chooseRoute(run.currentRoutes[0].id);
  const board = run.board;
  const star = board.addItemToTray('frost_mag')[0];
  const shotgun = board.placed.find(i => i.id === 'm870_shotgun')!;
  assert.ok(board.moveToTray(shotgun.uid).ok);
  assert.ok(run.placeFirstFit(star.uid));
  assert.ok(board.beltLinks().some(l => l.sourceUid === star.uid));
  const fight = run.startCombat();
  const target = fight.livingEnemies[0];
  fight.fireWeapon(fight.activeSpecs.sls_pistol, [{enemyUid: target.uid, part: 'body'}]);
  assert.ok(target.chill > 0);
  fight.hp -= 10;
  fight.knife -= 8;
  fight.outcome = 'victory';
  run.completeCombat();
  run.advanceFromReport();
  run.chooseDraft(run.currentDrafts[0].id);
  run.chooseRoute('armory');
  const final = run.startCombat();
  assert.ok(final.livingEnemies.some(e => e.spec.id === 'brute' && e.revealed));
  assert.equal(final.hp, 65);
  assert.equal(final.knife, 34);
  assert.equal(final.countGridAmmo('pistol_round'), 19);
  assert.ok(final.board.beltLinks().some(l => l.sourceUid === star.uid));
});

function preparedMelee() {
  const run = new FpsRunController(42);
  run.applyPreset('melee');
  run.prepareKit(false);
  const arena = run.startCombat();
  arena.selectSlot(2);
  const foe = arena.enemies[0];
  foe.hp = 500;
  foe.stance = 500;
  foe.distance = 1.6;
  foe.lanePosition = 0;
  return { arena, foe };
}

test('axe recovery can outlast a glint but still leave time to parry the incoming cut', () => {
  const { arena: a, foe } = preparedMelee();
  a.selectSlot(0);
  foe.distance = 5; // Isolate the incoming attack from the player's hit reaction.
  assert.ok(a.triggerQuickKnife('thrust').length);
  foe.distance = 1.6;
  foe.tacticalAttack = createEnemyAttack(a.tactical!, 'melee', 0);
  const start = a.elapsedMs;
  function sample(ms: number) {
    a.elapsedMs = start + ms;
    foe.chargeMs = foe.tacticalAttack!.windupMs! - (400 - ms);
    return a.meleeGlint(foe);
  }
  assert.ok(sample(200) > 0);
  assert.equal(a.meleeReturnProgress, 0);
  assert.equal(a.triggerGuard(), null);
  assert.equal(a.tactical!.guardHeld, false);
  assert.equal(sample(310), 0);
  assert.ok(a.recoveringMelee && !a.defenseLocked);
  assert.equal(a.meleeReturnProgress, 10 / 550);
  a.triggerGuard();
  assert.equal(foe.defended, 'perfect');
  a.elapsedMs = start + 850;
  assert.equal(a.meleeReturnProgress, 1);
});

test('weapon lockout blocks either dodge chord order, never movement, and survives a slot change', () => {
  for (const [slot,lock,delay,heavyLock,heavyDelay] of [[0,200,560,300,850],[1,170,480,250,700],[2,100,300,150,420]]) {
    for (const heavy of [false, true]) {
      const {arena:a}=preparedMelee();
      a.selectSlot(slot);
      const p=a.corridor!;
      const [one,two]=heavy ? ['ShiftLeft','KeyD'] : ['KeyD','ShiftLeft'];
      assert.ok(a.triggerQuickKnife(heavy ? 'thrust' : 'light').length);
      a.selectSlot((slot+1)%3);
      a.elapsedMs += (heavy ? heavyLock : lock)-1;
      assert.equal(a.triggerGuard(),null);
      assert.ok(!a.tactical?.guardHeld);
      p.key(one,true);
      p.key(two,true);
      assert.equal(p.dodging,null);
      assert.equal(p.direction,'KeyD');
      a.elapsedMs++;
      assert.equal(p.dodging,null);
      a.triggerGuard();
      assert.ok(a.tactical?.guardHeld);
      a.releaseGuard();
      p.key(two,false);
      p.key(two,true);
      assert.equal(p.dodging,'KeyD');
      p.release();
      a.elapsedMs += (heavy ? heavyDelay-heavyLock : delay-lock)-1;
      assert.deepEqual(a.triggerQuickKnife(),[]);
      a.elapsedMs++;
      assert.ok(a.triggerQuickKnife().length);
    }
  }
});

test('melee preview matches the actual knife, axe and pipe sweep, including cover', () => {
  for (const [slot,count,heavyCount] of [[0,3,3],[1,2,2],[2,1,1]]) {
    for (const heavy of [false,true]) {
      const { arena:a, foe } = preparedMelee();
      a.selectSlot(slot);
      a.enemies = [0,.58,-.62].map((lanePosition,i) => ({...foe, uid:'T'+i, lanePosition}));
      if (heavy) { a.beginMeleeCharge(); a.elapsedMs+=800 }
      const before=a.knife;
      const preview=a.meleePreview();
      assert.equal(a.knife,before);
      assert.ok(preview.ready);
      assert.equal(preview.targets.length,heavy?heavyCount:count);
      const events=heavy?a.releaseMeleeCharge():a.triggerQuickKnife();
      assert.deepEqual(events.filter(e=>e.enemyUid).map(e=>e.enemyUid),preview.targets.map(t=>t.foe.uid));
      assert.ok(!a.meleePreview().ready);
      assert.equal(before-a.knife,preview.action.hitCost);
    }
  }
  const {arena:a,foe}=preparedMelee();
  const p=a.corridor!,box=p.boxAt(0);
  p.x=foe.lanePosition=box.x;
  p.z=box.z-.9;
  foe.distance=1.6;
  a.enemies=[foe];
  assert.equal(a.meleePreview().targets.length,0);
  assert.equal(a.meleePreview().box?.bay,0);
  p.damageBox(0,100);
  assert.equal(a.meleePreview().targets[0].foe.uid,foe.uid);
  foe.distance=4;
  assert.equal(a.meleePreview().targets.length,0);
});

test('a knife thrust stops at the nearest body even with the rear enemy listed first', () => {
  for (const heavy of [false, true]) {
    const { arena, foe } = preparedMelee();
    const rear = { ...foe, uid: 'rear', distance: 1.65 };
    arena.enemies = [rear, foe];
    if (heavy) {
      arena.beginMeleeCharge();
      arena.elapsedMs += 800;
    }
    assert.deepEqual(arena.meleePreview().targets.map(t => t.foe.uid), [foe.uid]);
    const hits = heavy ? arena.releaseMeleeCharge() : arena.triggerQuickKnife();
    assert.deepEqual(hits.map(hit => hit.enemyUid), [foe.uid]);
    assert.equal(rear.hp, 500);
  }
});

test('charge scales one player strike, capped by time and available stamina', () => {
  const strike = (ms: number, stamina = 100) => {
    const { arena, foe } = preparedMelee();
    const knife = arena.knife;
    arena.stamina = stamina;
    arena.beginMeleeCharge();
    arena.elapsedMs += ms;
    assert.deepEqual(arena.triggerQuickKnife(), []);
    const preview = arena.meleeCharge!;
    const events = arena.releaseMeleeCharge();
    assert.equal(arena.meleeCharge, undefined);
    assert.deepEqual(arena.releaseMeleeCharge(), []);
    assert.equal(arena.stamina, stamina - (preview.ready ? preview.cost : 0));
    assert.equal(arena.knife, knife - (preview.ready ? 4 : 0));
    assert.equal(arena.meleeSpec.heavy.damage, 38);
    return { damage: events[0]?.dmg, push: foe.distance - 1.6, preview };
  };
  assert.equal(strike(219).damage, undefined);
  assert.equal(strike(900, 21).damage, undefined);
  const min = strike(220);
  const mid = strike(510);
  const full = strike(800);
  assert.deepEqual([min.preview.cost, mid.preview.cost, full.preview.cost], [24, 30, 36]);
  assert.ok(min.damage! < mid.damage! && mid.damage! < full.damage!);
  assert.ok(min.push < mid.push && mid.push < full.push && full.push > .72);
  assert.ok(Math.abs(full.push - 1.08) < .001);
  assert.deepEqual(strike(5000), full);
  const capped = strike(800, 28);
  assert.ok(capped.preview.limited);
  assert.ok(capped.damage! < mid.damage! && capped.damage! > min.damage!);
  assert.ok(capped.push < mid.push && capped.push > min.push);
  assert.equal(capped.preview.cost, 28);
});

test('misses and multi-target hits pay once, rejected swings do not consume durability', () => {
  const { arena: c, foe } = preparedMelee();
  c.selectSlot(0);
  const knife = c.knife;
  foe.distance = 9;
  c.triggerQuickKnife();
  assert.equal(c.stamina, 76);
  assert.equal(c.knife, knife);
  c.elapsedMs += 560;
  foe.distance = 2;
  c.enemies.push({ ...foe, uid: 'second', distance: 2.2 });
  c.stamina = 24;
  assert.equal(c.triggerQuickKnife().length, 2);
  assert.equal(c.stamina, 0);
  c.elapsedMs += 560;
  assert.deepEqual(c.triggerQuickKnife(), []);
  assert.match(c.meleeWarning, /体力不足/);
  assert.equal(c.knife, knife - 3);
  c.step(.1);
  assert.equal(c.stamina, 1);
});

test('guard, weapon changes and broken weapons cancel heavy attacks without charging', () => {
  const { arena: c } = preparedMelee();
  c.beginMeleeCharge();
  c.step(.3);
  assert.ok(c.meleeCharge?.ready);
  c.triggerGuard();
  assert.deepEqual(c.releaseMeleeCharge(), []);
  c.releaseGuard();
  c.beginMeleeCharge();
  c.step(.3);
  c.selectSlot(0);
  assert.deepEqual(c.releaseMeleeCharge(), []);
  c.knife = 0;
  c.beginMeleeCharge();
  assert.equal(c.meleeCharge, undefined);
  assert.match(c.meleeWarning, /耐久/);
  assert.equal(c.stamina, 100);
  c.triggerQuickKnife();
  assert.equal(c.stamina, 88);
});

test('empty corridor loadout punches without supplying a phantom blade', () => {
  const run = new FpsRunController(17);
  run.board.placed = [];
  run.board.rebuildOccupancy();
  const a = startArena({
    grid: run.catalog, board: run.board, wave: run.nextWave, seed: 17, hp: 100, maxHp: 100, knife: 0,
  });
  assert.equal(a.activeWeapon.id, 'unarmed');
  assert.ok(a.unarmed);
  assert.equal(a.proneFinish.kind, 'stomp');
  assert.equal(a.triggerExecute(), null);
  assert.equal(a.interaction, undefined, 'standing targets cannot be stomped');
  a.beginMeleeCharge();
  assert.equal(a.meleeWarning, '徒手 · 左键出拳');
  assert.equal(a.triggerQuickKnife()[0].kind, 'safe');
  assert.equal(a.stamina, 88);
  assert.deepEqual(a.triggerQuickKnife(), []);
  assert.equal(a.knife, 0);
  assert.equal(run.board.placed.length, 0);
});

test('field melee switches retain the condition of each equipped instance', () => {
  const run = new FpsRunController(17);
  run.applyPreset('melee');
  run.prepareKit(false);
  const [axe, pipe] = ['hand_axe', 'steel_pipe'].map(id => run.board.placed.find(i => i.id === id)!);
  axe.durability = 23;
  pipe.durability = 31;
  const a = startArena({
    grid: run.catalog, board: run.board, wave: run.nextWave, fieldEquipment: true,
    seed: 17, hp: 100, maxHp: 100, knife: 0,
  });
  for (const [item, kind, remaining] of [[axe, 'axe', 23], [pipe, 'pipe', 31], [axe, 'axe', 22]] as const) {
    a.selectSlot(a.slots.findIndex(s => s.caseUid === item.uid));
    assert.equal(a.meleeSpec.kind, kind);
    assert.equal(a.knife, remaining);
    a.knife--;
  }
  assert.equal(pipe.durability, 30);
});

function proneEncounter(id: string, durability: number) {
  const run = new FpsRunController(17);
  run.board.placed = [];
  run.board.rebuildOccupancy();
  if (id !== 'unarmed') {
    assert.ok(run.board.autoPlaceInBoard(id).ok);
    run.board.placed[0].durability = durability;
  }
  const a = startArena({
    grid: run.catalog, board: run.board, wave: run.nextWave, seed: 17,
    hp: 100, maxHp: 100, knife: id === 'combat_knife' ? durability : 0,
  });
  const foe = a.livingEnemies[0];
  foe.lanePosition = a.tactical!.position;
  foe.proneMs = 2400;
  return { a, foe };
}

test('every prone finish locks its tool through contact and charges only once', () => {
  for (const [id, kind, cost] of [
    ['unarmed', 'stomp', 0], ['combat_knife', 'knife', 18], ['simple_knife', 'knife', 4],
    ['hand_axe', 'axe', 6], ['steel_pipe', 'pipe', 4],
  ] as const) {
    const { a, foe } = proneEncounter(id, cost);
    const hp = foe.hp;
    assert.equal(a.getProneFinishTarget(), null);
    foe.distance = 1.6;
    assert.equal(a.getProneFinishTarget(), foe);
    assert.ok(a.canFinish, id);
    a.triggerExecute();
    assert.equal(a.interaction?.finish?.kind, kind);
    assert.equal(a.selectSlot(0), null);
    a.step(.409);
    assert.equal(foe.hp, hp);
    assert.equal(a.knife, cost);
    assert.equal(a.triggerExecute(), null);
    const events = a.step(.002);
    assert.equal(events.length, 1);
    assert.ok(events[0].isProneFinish);
    assert.equal(hp - foe.hp, 96);
    assert.equal(a.knife, 0);
    assert.equal(a.interaction?.finish?.kind, kind);
    a.step(.45);
    assert.equal(a.interaction, undefined);
    assert.equal(a.stats.executions, 1);
    assert.equal(a.proneFinish.kind, 'stomp');
  }
});

test('insufficient positive durability blocks a finish without a free stomp', () => {
  for (const [id, cost] of [['simple_knife', 4], ['combat_knife', 18], ['hand_axe', 6], ['steel_pipe', 4]] as const) {
    const { a, foe } = proneEncounter(id, cost - 1);
    foe.distance = 1.6;
    assert.equal(a.canFinish, false, id);
    assert.ok(a.triggerExecute()?.label.includes(`需 ${cost} 耐久`));
    assert.equal(a.interaction, undefined);
    assert.equal(a.knife, cost - 1);
    assert.equal(a.stats.executions, 0);
  }
});

test('melee loadout retains per-item condition through switches, repairs and fallback', () => {
  const run = new FpsRunController(42);
  run.applyPreset('melee');
  run.prepareKit(false);
  const a=run.startCombat();
  const axe=a.blade!;
  assert.equal(axe.id,'hand_axe');
  const foe=a.enemies[0];
  foe.distance=2;
  foe.lanePosition=0;
  assert.equal(a.triggerQuickKnife('thrust')[0].dmg,69);
  assert.equal(axe.durability,54);
  assert.deepEqual(a.triggerQuickKnife(),[]);
  assert.equal(a.canFinish, true);
  assert.equal(a.proneFinish.kind, 'axe');
  assert.equal(a.proneFinish.cost, a.meleeAction('thrust').hitCost);
  a.selectSlot(1);
  assert.equal(a.meleeSpec.kind,'pipe');
  a.knife=0;
  assert.ok(a.unarmed);
  a.selectSlot(2);
  assert.equal(a.canFinish,true);
  assert.equal(a.knife,60);
  a.selectSlot(0);
  assert.equal(a.knife,54);
  a.outcome='victory';
  run.completeCombat();
  assert.equal(run.knife,60);
  run.advanceFromReport();
  run.skipDraftForRest();
  run.chooseRoute(run.currentRoutes[0].id);
  assert.equal(run.board.placed.find(i=>i.id==='steel_pipe')!.durability,0);
  assert.ok(run.salvageTrayItem(run.board.tray[0].uid,'hand_axe').ok);
  const b = run.startCombat();
  assert.equal(b.knife,60);
  b.selectSlot(1);
  assert.equal(b.knife,0);
  b.selectSlot(2);
  assert.equal(b.knife,72);
});

test('a gun keeps the last selected melee weapon for quick strikes and blocks', () => {
  const run=new FpsRunController(42);
  run.applyPreset('melee');
  assert.ok(run.board.autoPlaceInBoard('sls_pistol').ok);
  const a=run.startCombat();
  a.selectSlot(1);
  a.selectSlot(a.slots.findIndex(s=>s.key==='sls_pistol'));
  assert.equal(a.activeWeapon.id,'sls_pistol');
  assert.equal(a.meleeName,'钢管');
  const foe=a.enemies[0];
  foe.distance=2;
  foe.lanePosition=0;
  assert.equal(a.triggerQuickKnife()[0].dmg,18);
  assert.equal(a.knife,58);
  assert.equal(a.knifeReserve,60);
  assert.equal(a.enemyMelee(foe)?.kind,'axe');
});

test('normal supplies sustain a no-shot run via every second-stage encounter', () => {
  const routes = new Set<string>();
  for (const [seed,index] of [[17,0],[17,1],[9,0]]) {
    const run = new FpsRunController(seed);
    run.applyPreset('melee');
    run.prepareKit(false);
    for (let stage=0;stage<3;stage++) {
      const a=run.startCombat();
      if (stage===1) routes.add(run.nextWave.key);
      a.corridor!.key('KeyW',true);
      let guardTicks = 0;
      for (let t = 0; t < 1200 && !a.outcome; t++) {
        if (a.grabbedByUid) a.struggle();
        else if (!a.interaction) {
          a.corridor!.key('KeyW', true);
          if (a.knife < 3 && a.activeSlotIndex < 2) a.selectSlot(a.activeSlotIndex + 1);
          if (guardTicks) {
            if (!--guardTicks) a.releaseGuard();
          } else if (!a.defenseLocked && !a.guardRecoveryMs &&
                     a.livingEnemies.some(e => a.isEnemyInYellowWindow(e))) {
            a.triggerGuard();
            guardTicks = 6;
          } else if (a.getExecutionTarget()) a.triggerExecute();
          else if (!a.recoveringMelee) {
            const { targets, box } = a.meleePreview();
            if (a.meleeCharge) {
              if (a.meleeCharge.power === 1 && targets.length) a.releaseMeleeCharge();
            } else if (a.stamina >= a.attackCost.full && a.knife >= 6 && a.meleeSpec.kind === 'axe') {
              a.beginMeleeCharge();
            } else if (targets.length || box) a.triggerQuickKnife();
          }
        }
        for (let j = 0; j < 3 && !a.outcome; j++) a.step(1/60);
      }
      assert.equal(a.outcome,'victory',run.nextWave.key);
      assert.equal(a.stats.shotsFired,0);
      assert.equal(run.emergencyNote,'');
      run.completeCombat();
      if(stage===2) break;
      run.advanceFromReport();
      run.skipDraftForRest();
      run.chooseRoute(run.currentRoutes[stage?0:index].id);
    }
    assert.equal(run.outcome,'victory');
  }
  assert.deepEqual([...routes].sort(),['run_s2_arcane','run_s2_armory','run_s2_market']);
});

test('last two pipe points fund a sweep without a free repair or drawing a stored knife', () => {
  const run=new FpsRunController(9);
  run.applyPreset('melee');
  run.prepareKit(false);
  const pipe=run.board.placed.find(i=>i.id==='steel_pipe')!;
  run.board.placed=[pipe];
  pipe.durability=2;
  run.board.rebuildOccupancy();
  const c=run.startCombat();
  assert.equal(run.emergencyNote,'');
  assert.equal(c.knife,2);
  c.enemies[0].distance=1.6;
  c.enemies[0].lanePosition=0;
  assert.equal(c.triggerQuickKnife()[0].dmg,18);
  assert.equal(pipe.durability,0);
  assert.equal(c.unarmed,true);
});

test('extended Roguelite item library, survival crafting, nerfed props, body-shot pacing, and stagger shield window work deterministically', () => {
  const run = new FpsRunController(42, undefined, undefined, { mode: 'extraction' });
  const items = Object.keys(run.catalog.items);
  assert.equal(items.length, 63, 'extended Roguelite catalog must expose all 63 items (50 + 13 survival craft items)');
  for (const id of [
    'simple_knife',
    'bow',
    'crossbow',
    'arrow',
    'bolt',
    'piercer',
    'scrap',
    'cloth',
    'plank',
    'string',
    'sticks',
    'trigger',
    'ammo_parts',
    'm14_dmr',
    'tesla_projector',
    'void_lance',
    'cryo_lens',
    'chain_capacitor',
    'void_lens',
    'blood_pact_grip',
    'thermal_vent',
    'sealed_isotope',
    'blackbox_recorder',
    'crystalline_sample',
    'encrypted_drive',
  ]) {
    assert.ok((run.catalog.items[id]?.value ?? 0) > 0, `${id} must carry positive barter/extraction value`);
  }

  // Room 1 starts super clean: 2 basic packs (12 cells), 0 equipped items, 6 raw survival items, 0 barrel props
  assert.equal(run.board.bags.length, 2);
  assert.equal(run.board.getUnlockedCount(), 12);
  assert.equal(run.board.placed.length, 0);
  assert.equal(run.board.tray.length, 6);
  assert.equal(run.nextWave.props?.length ?? 0, 0, 'Room 1 must have no explosive barrel/electric props');
  assert.equal(run.nextWave.corridorRoom, 'narrow_corridor', 'extraction rooms use bounded corridor rooms');

  // One-click survival starter craft uses real recipes to build knife, bow, and 4 arrows
  const quick = run.quickCraftStarterGear();
  assert.equal(quick.ok, true);
  const bowInst = run.board.placed.find((i) => i.id === 'bow')!;
  const knifeInst = run.board.placed.find((i) => i.id === 'simple_knife')!;
  assert.ok(bowInst && knifeInst);
  assert.equal(bowInst.durability, 8);
  assert.equal(knifeInst.durability, 36);
  assert.equal(inventory(run, 'arrow'), 4);

  // Material repair restores bow durability with string
  bowInst.durability = 3;
  run.board.addItemToTray('string', 1);
  const repaired = run.repairWeaponWithMaterial(bowInst.uid);
  assert.equal(repaired.ok, true);
  assert.equal(bowInst.durability, 7);

  // Roguelite enemies keep readable tells without sluggish bullet-sponge HP
  assert.ok(ROGUELITE_ENEMY_SPECS.infected.speed >= 0.8 && ROGUELITE_ENEMY_SPECS.infected.speed < ENEMY_SPECS.infected.speed);
  assert.ok(ROGUELITE_ENEMY_SPECS.infected.windupMs > ENEMY_SPECS.infected.windupMs);
  assert.ok(ROGUELITE_ENEMY_SPECS.infected.maxHp >= ENEMY_SPECS.infected.maxHp);

  // Plain torso pistol shot against a walking enemy no longer gives free 0.45m knockback or 360ms wince freeze
  const walkArena = new FpsArenaEngine(createFpsRunCatalog(), {
    ammoMode: 'pool',
    tacticalMovement: true,
    restrainedTorsoPush: true,
    customWave: {
      key: 'walk_torso',
      label: '躯干压制测试',
      desc: '',
      enemies: [{ spec: ROGUELITE_ENEMY_SPECS.infected, distance: 5.0 }],
    },
    rng: () => 0.9,
  });
  const walker = walkArena.livingEnemies[0];
  walker.chargeMs = 0;
  const distBefore = walker.distance;
  walkArena.fireWeapon(walkArena.activeSpecs.sls_pistol, [{ enemyUid: walker.uid, part: 'body' }], {
    consumeResource: false,
  });
  assert.ok(walker.distance - distBefore <= 0.12, 'plain torso shot must not heavily push back walking enemy');
  assert.equal(walker.winceMs ?? 0, 0, 'plain torso shot must not freeze walking enemy');

  // Nerfed props: barrel deals ~30 base dmg and splashes player when triggered within 2.2m;
  // electric_box only hits enemies within 3.0m radius.
  const propArena = new FpsArenaEngine(createFpsRunCatalog(), {
    ammoMode: 'pool',
    tacticalMovement: true,
    customWave: {
      key: 'nerfed_props',
      label: '机关重做测试',
      desc: '',
      props: [
        { kind: 'barrel', distance: 1.8, lane: -1 },
        { kind: 'electric_box', distance: 5.0, lane: 1 },
      ],
      enemies: [
        { spec: ROGUELITE_ENEMY_SPECS.infected, distance: 1.8 },
        { spec: ROGUELITE_ENEMY_SPECS.infected, distance: 10.5 },
      ],
    },
  });
  propArena.enemies[0].lanePosition = -1.45;
  propArena.enemies[1].lanePosition = -1.45;
  const nearHp0 = propArena.enemies[0].hp;
  const farHp0 = propArena.enemies[1].hp;
  const barrelEvs = propArena.triggerProp(propArena.props[0].id);
  assert.ok(barrelEvs.some((e) => e.kind === 'hurt'), 'close barrel detonation must splash player');
  assert.equal(propArena.hp, 88);
  assert.equal(nearHp0 - propArena.enemies[0].hp, 30, 'nerfed barrel base damage must be 30');
  const boxEvs = propArena.triggerProp(propArena.props[1].id);
  assert.equal(propArena.enemies[1].hp, farHp0, 'distant enemy beyond 3.0m must not be hit by electric box');
  assert.ok(boxEvs.some((e) => e.kind === 'prop'));

  // New competitive recipes enforce mutual exclusion (unlock stage >= 2 recipes)
  run.stageIndex = 2;
  run.syncExtractionRecipes();
  run.board.addItemToTray('cryo_catalyst', 1);
  assert.equal(run.craftRecipe('craft_cryo_lens').ok, true);
  assert.equal(run.craftRecipe('craft_frost_mag').ok, false);

  // Staggered-down shield guard opens shield bypass window for non-AP pistol
  const shieldArena = new FpsArenaEngine(createFpsRunCatalog(), {
    ammoMode: 'pool',
    customWave: {
      key: 'shield_window',
      label: '护盾破势测试',
      desc: '',
      enemies: [{ spec: ROGUELITE_ENEMY_SPECS.shield_guard, distance: 4.2 }],
    },
  });
  const guardFoe = shieldArena.livingEnemies[0];
  const hpBefore = guardFoe.hp;
  const shieldBefore = guardFoe.shieldHp;
  guardFoe.downMs = 2000;
  shieldArena.fireWeapon(shieldArena.activeSpecs.sls_pistol, [{ enemyUid: guardFoe.uid, part: 'head' }], {
    consumeResource: false,
  });
  assert.equal(guardFoe.shieldHp, shieldBefore, 'downed enemy shield must be bypassed');
  assert.ok(guardFoe.hp < hpBefore, 'non-AP headshot during stagger down must damage HP directly');

  // Verify L-shape cryo_lens and T-shape void_lens trigger in combat
  const relicRun = new FpsRunController(17, undefined, undefined, { mode: 'extraction' });
  relicRun.board.bags = [
    { id: 'field_pack', uid: 'b0', x: 0, y: 0, rotation: 0 },
    { id: 'wide_pack', uid: 'b1', x: 3, y: 0, rotation: 0 },
    { id: 'field_pack', uid: 'b2', x: 0, y: 2, rotation: 0 },
    { id: 'wide_pack', uid: 'b3', x: 3, y: 2, rotation: 0 },
  ];
  relicRun.board.placed = [];
  relicRun.board.tray = [];
  relicRun.board.rebuildOccupancy();
  const m14 = relicRun.board.addItemToTray('m14_dmr', 1)[0];
  assert.equal(relicRun.board.placeFromTray(m14.uid, 0, 0, 0).ok, true); // occupies (0..1, 0..2)
  const cryo = relicRun.board.addItemToTray('cryo_lens', 1)[0];
  assert.equal(relicRun.board.placeFromTray(cryo.uid, 2, 0, 2).ok, true); // star left into (1,1)
  const vlens = relicRun.board.addItemToTray('void_lens', 1)[0];
  assert.equal(relicRun.board.placeFromTray(vlens.uid, 2, 2, 0).ok, true); // star left into (1,2)
  const ammo = relicRun.board.addItemToTray('heavy_round', 8)[0];
  assert.equal(relicRun.board.placeFromTray(ammo.uid, 5, 0, 0).ok, true);
  const combat = relicRun.startCombat();
  const target = combat.livingEnemies[0];
  combat.fireWeapon(combat.activeSpecs.m14_dmr, [{ enemyUid: target.uid, part: 'head' }]);
  assert.ok(target.chill >= 34, 'cryo_lens must add +34 chill on modern rifle hit');
  assert.ok((combat.stats.modBreakdown['寒冰棱镜'] ?? 0) >= 1);
  assert.ok((combat.stats.modBreakdown['裂隙透镜'] ?? 0) >= 1);
});

test('high-markup post-room barter shop enforces no-change trade, weapon protection, and meta discounts', () => {
  const baseRun = new FpsRunController(17, undefined, undefined, { mode: 'extraction' });
  const discRun = new FpsRunController(17, undefined, undefined, {
    mode: 'extraction',
    meta: { barterTier: 2 },
  });
  baseRun.quickCraftStarterGear();
  discRun.quickCraftStarterGear();

  // Stage-0 meta stash import/export works only before first combat
  const imported = baseRun.importStashItemToTray({ id: 'sealed_isotope' });
  assert.equal(imported.ok, true);
  const exported = baseRun.exportItemToStash(imported.uid!);
  assert.equal(exported.ok, true);
  assert.equal(exported.item?.value, 96);
  baseRun.importStashItemToTray({ id: 'sealed_isotope' });

  for (const r of [baseRun, discRun]) {
    const c = r.startCombat();
    for (const e of c.livingEnemies) e.hp = 0;
    c.outcome = 'victory';
    r.completeCombat();
    r.advanceFromReport();
    r.skipDraftForRest();
    assert.equal(r.phase, 'shop');
  }

  assert.equal(baseRun.importStashItemToTray({ id: 'spray' }).ok, false, 'locked after combat starts');
  assert.ok(
    discRun.currentShopOffers[0].requiredValue < baseRun.currentShopOffers[0].requiredValue,
    'barterTier upgrade must discount black-market markup',
  );

  // Under-paying with a low-value green_herb must be rejected without consuming items
  const herbCand = baseRun.listBarterCandidates().find((c) => c.id === 'green_herb')!;
  const firstOffer = baseRun.currentShopOffers[0];
  const underPay = baseRun.barterForShopOffers([firstOffer.id], [herbCand.uid]);
  assert.equal(underPay.ok, false);
  assert.ok([...baseRun.board.placed, ...baseRun.board.tray].some((i) => i.uid === herbCand.uid));

  // Trading high-value sealed_isotope (96) for high-markup Room-1 survival kit forfeits surplus with zero change
  const isotope = baseRun.listBarterCandidates().find((c) => c.id === 'sealed_isotope')!;
  const sticksBefore = inventory(baseRun, 'sticks');
  const deal = baseRun.barterForShopOffers([firstOffer.id], [isotope.uid]);
  assert.equal(deal.ok, true);
  assert.ok((deal.forfeitedValue ?? 0) > 0, 'surplus value must be forfeited with no change');
  assert.ok(!baseRun.board.tray.some((i) => i.uid === isotope.uid));
  assert.equal(inventory(baseRun, 'sticks'), sticksBefore + 1);

  // Last remaining weapon cannot be traded away
  baseRun.board.placed = baseRun.board.placed.filter((i) => i.id === 'simple_knife');
  baseRun.board.tray = [];
  baseRun.board.rebuildOccupancy();
  const lastWeapon = baseRun.listBarterCandidates().find((c) => c.id === 'simple_knife')!;
  assert.ok(lastWeapon.protectedReason);
  assert.equal(
    baseRun.barterForShopOffers([baseRun.currentShopOffers[2].id], [lastWeapon.uid]).ok,
    false,
  );
});

test('5-room extraction cycle supports safe Room-5 extraction, deep Room-10 1.35x push, and KIA safe-pocket rescue', () => {
  const clearCurrentRoom = (run: FpsRunController, win = true) => {
    const c = run.startCombat();
    if (win) {
      for (const e of c.livingEnemies) e.hp = 0;
      c.outcome = 'victory';
    } else {
      c.hp = 0;
      c.outcome = 'defeated';
    }
    run.completeCombat();
  };

  // 1. Safe extraction at Room 5 (also verifies Room 2 scarce pistol milestone!)
  const safeRun = new FpsRunController(42, undefined, undefined, { mode: 'extraction' });
  safeRun.quickCraftStarterGear();
  for (let room = 0; room < 5; room++) {
    clearCurrentRoom(safeRun, true);
    assert.equal(safeRun.phase, 'report');
    if (room === 1) {
      assert.ok(safeRun.milestoneNote.includes('银鹰手枪'), 'clearing Room 2 must grant scarce pistol milestone');
      assert.equal(inventory(safeRun, 'pistol_round'), 4);
    }
    safeRun.advanceFromReport();
    assert.equal(safeRun.phase, 'draft');
    assert.ok(safeRun.chooseDraft(safeRun.currentDrafts[0].id));
    if (room < 4) {
      assert.equal(safeRun.phase, 'shop');
      safeRun.leaveShop();
      assert.equal(safeRun.phase, 'route');
      assert.ok(safeRun.chooseRoute(safeRun.currentRoutes[0].id));
    } else {
      assert.equal(safeRun.phase, 'extract', 'Room 5 must open extraction point');
    }
  }
  assert.equal(safeRun.extractNow(), true);
  const safeSummary = safeRun.buildRunSummary();
  assert.equal(safeSummary.outcome, 'victory');
  assert.equal(safeSummary.extractionStatus, 'extracted');
  assert.equal(safeSummary.stagesCleared, 5);
  assert.ok(safeSummary.extractedValue > 0);
  assert.ok(safeSummary.extractedItems.length >= 5);

  // 2. Push deeper past Room 5 into Room 6-10, then die at Room 7 with safePocketTier = 1
  const deepRun = new FpsRunController(42, undefined, undefined, {
    mode: 'extraction',
    meta: { safePocketTier: 1 },
  });
  deepRun.board.addItemToTray('sealed_isotope', 1); // value 96 contraband
  for (let room = 0; room < 5; room++) {
    clearCurrentRoom(deepRun, true);
    deepRun.advanceFromReport();
    deepRun.skipDraftForRest();
    if (room < 4) {
      deepRun.leaveShop();
      deepRun.chooseRoute(deepRun.currentRoutes[0].id);
    }
  }
  assert.equal(deepRun.phase, 'extract');
  assert.equal(deepRun.continueDeeper(), true);
  assert.equal(deepRun.phase, 'shop', 'pushing deeper visits black-market supply before Room 6');
  deepRun.leaveShop();
  assert.ok(deepRun.chooseRoute(deepRun.currentRoutes[0].id));
  assert.equal(deepRun.stageIndex, 5);
  assert.equal(deepRun.extractionMultiplier, 1.35);

  // Die in Room 6 -> loses un-insured gear, rescues top-value non-weapon item
  clearCurrentRoom(deepRun, false);
  assert.equal(deepRun.phase, 'ended');
  const kiaSummary = deepRun.buildRunSummary();
  assert.equal(kiaSummary.outcome, 'defeated');
  assert.equal(kiaSummary.extractionStatus, 'kia');
  assert.equal(kiaSummary.rescuedItems.length, 1);
  assert.equal(kiaSummary.rescuedItems[0].id, 'sealed_isotope');
  assert.ok(kiaSummary.lostValue > 0);
});
