import assert from 'node:assert/strict';
import test from 'node:test';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import {
  combineKit,
  formulas,
  kitBonus,
  moveKit,
  organizeLoot,
  planCombineKit,
  storagePages,
  transferKit,
} from '../packages/modules/depth-combat/engine/field-kit.ts';

function setup() {
  const run = new FpsRunController(17);
  run.prepareKit(true);
  const b = run.board;
  const item = (id: string) => [...b.bags, ...b.placed, ...b.tray].find((i) => i.id === id)!;
  return { run, b, item };
}

test('moving and rotating a loaded pack preserves its contents and rolls back collisions', () => {
  const { b, item } = setup();
  const pack = item('reload_pack').uid;
  const gun = item('m870_shotgun').uid;
  assert.equal(moveKit(b, pack, 'gear', 3, 0, 0), '');
  assert.equal(moveKit(b, gun, 'gear', 3, 0, 0), '');
  const before = b.snapshotLayout();
  assert.ok(moveKit(b, pack, 'gear', 2, 0, 0));
  assert.deepEqual(b.snapshotLayout(), before);
  assert.equal(moveKit(b, pack, 'gear', 5, 1, 1), '');
  assert.deepEqual(
    [item('m870_shotgun').x, item('m870_shotgun').y, item('m870_shotgun').rotation],
    [5, 1, 1],
  );
  assert.equal(kitBonus(b, item('m870_shotgun')), 'reload');
  assert.equal(b.undo(), true);
  assert.deepEqual(b.snapshotLayout(), before);
  assert.equal(transferKit(b, pack), '');
  assert.ok(b.tray.some((i) => i.uid === gun));
  assert.equal(kitBonus(b, item('m870_shotgun')), undefined);
});

test('a gun spanning two packs is usable but has no bonus and blocks moving either pack', () => {
  const { b, item } = setup();
  assert.equal(moveKit(b, item('reload_pack').uid, 'gear', 3, 0, 0), '');
  for (const ammo of b.placed.filter((i) => i.id === 'pistol_round'))
    assert.equal(transferKit(b, ammo.uid), '');
  assert.equal(moveKit(b, item('m870_shotgun').uid, 'gear', 2, 0, 0), '');
  assert.equal(kitBonus(b, item('m870_shotgun')), undefined);
  assert.match(moveKit(b, item('reload_pack').uid, 'gear', 4, 0, 0), /横跨/);
});

test('only equipped items and bonuses enter combat, stowed knife keeps its condition', () => {
  const baseline = setup().run.startCombat();
  assert.ok(!baseline.slots.some((s) => s.key === 'm870_shotgun'));
  const { run, b, item } = setup();
  for (const id of ['reload_pack', 'm870_shotgun', 'aid_pack', 'combat_knife'])
    assert.equal(transferKit(b, item(id).uid), '');
  const aid = item('aid_pack');
  assert.equal(moveKit(b, item('green_herb').uid, 'gear', aid.x, aid.y, 0), '');
  run.hp = 20;
  const combat = run.startCombat();
  assert.ok(combat.slots.some((s) => s.key === 'm870_shotgun'));
  assert.equal(
    combat.activeSpecs.m870_shotgun.reloadTime,
    baseline.activeSpecs.m870_shotgun.reloadTime * 0.85,
  );
  assert.equal(combat.knife, 0);
  combat.useHeal();
  assert.equal(combat.hp, 62);
  combat.outcome = 'victory';
  run.completeCombat();
  assert.equal(run.knife, 60);
});

test('herbs require a shared edge and an unlocked pair; undo restores both exact instances', () => {
  const { b, item } = setup();
  const lock = new Set<string>();
  const herb = () => formulas(b, lock).find((f) => f.result === 'mixed_herb');
  assert.equal(herb(), undefined);
  assert.equal(moveKit(b, item('red_herb').uid, 'gear', 2, 3, 0), '');
  const snap = b.snapshotLayout(),
    recipe = herb()!;
  lock.add(item('green_herb').uid);
  assert.equal(herb(), undefined);
  assert.ok(combineKit(b, recipe, lock));
  assert.deepEqual(b.snapshotLayout(), snap);
  lock.clear();
  assert.equal(combineKit(b, recipe, lock), '');
  assert.ok(item('mixed_herb'));
  assert.ok(!item('red_herb'));
  assert.ok(combineKit(b, recipe, lock));
  b.undo();
  assert.deepEqual(b.snapshotLayout(), snap);
});

test('upgrading deployed bag consumes only parts and preserves equipment', () => {
  const { b, item } = setup();
  assert.equal(moveKit(b, item('precision_parts').uid, 'gear', 2, 3, 0), '');
  const lock = new Set<string>();
  const recipe = formulas(b, lock).find((f) => f.result === 'reload_pack')!;
  assert.equal(combineKit(b, recipe, lock), '');
  assert.ok(b.bags.some((i) => i.id === 'reload_pack' && i.y === 2));
  assert.ok(item('combat_knife'));
  assert.ok(!item('precision_parts'));
});

test('failed craft never deletes inputs, new loot can overflow onto another grid page', () => {
  const { b } = setup();
  b.tray = [];
  b.addItemToTray('flux_core');
  for (let i = 1; i < b.cols * b.rows; i++) b.addItemToTray('red_herb');
  organizeLoot(b);
  const snap = b.snapshotLayout(),
    lock = new Set<string>();
  const shield = formulas(b, lock).find((f) => f.result === 'one_shot_shield')!;
  assert.match(combineKit(b, shield, lock), /放不下/);
  assert.deepEqual(b.snapshotLayout(), snap);
  b.addItemToTray('green_herb');
  organizeLoot(b);
  assert.equal(storagePages(b), 2);
  assert.equal(
    formulas(b, lock).some((f) => f.result === 'mixed_herb'),
    false,
  );
});

test('P2 precision_parts three-way comparison covers preview, consumption, undo and combat effects on same seed', () => {
  // Baseline Stage 1 combat without crafting precision_parts
  const baseRun = setup().run;
  const baseCombat = baseRun.startCombat();
  const baseReload = baseCombat.activeSpecs.sls_pistol.reloadTime;
  const baseFoe = baseCombat.livingEnemies[0];
  baseFoe.distance = 3.0;
  const stanceBeforeBase = baseFoe.stance;
  baseCombat.fireWeapon(baseCombat.activeSpecs.sls_pistol, [{ enemyUid: baseFoe.uid, part: 'body' }]);
  const baseBodyStanceLoss = stanceBeforeBase - baseFoe.stance;

  // Prepare shared layout with precision_parts at (1,2), adjacent to sls_pistol (1,1), combat_knife (0,2), inside lower field_pack (0,2)
  const { run, b, item } = setup();
  const lock = new Set<string>();
  assert.equal(transferKit(b, item('flare').uid), '');
  assert.equal(moveKit(b, item('precision_parts').uid, 'gear', 1, 2, 0), '');
  const sharedSnap = b.snapshotLayout();

  const choices = formulas(b, lock).filter((f) =>
    f.input.some((i) => i.id === 'precision_parts'),
  );
  assert.deepEqual(
    choices.map((f) => f.result),
    ['reload_pack', 'reload_pack', 'stagger_muzzle', 'durable_grip'],
  );

  // 1. Branch A: precision_parts -> stagger_muzzle (破势枪口)
  const muzzleFormula = choices.find((f) => f.result === 'stagger_muzzle')!;
  const snapBeforeMuzzle = b.snapshotLayout();
  const muzzlePlan = planCombineKit(b, muzzleFormula, lock);
  assert.equal(muzzlePlan.ok, true);
  if (muzzlePlan.ok) {
    assert.equal(muzzlePlan.output.rotation, 3, 'auto-aims star up into sls_pistol');
    assert.deepEqual(muzzlePlan.alternatives, ['快拔包', '耐用刀柄']);
  }
  assert.deepEqual(b.snapshotLayout(), snapBeforeMuzzle, 'preview must not mutate board');

  assert.equal(combineKit(b, muzzleFormula, lock), '');
  assert.equal(item('precision_parts'), undefined);
  assert.equal(
    formulas(b, lock).some((f) => f.id === 'craft_durable_grip' || f.id === 'craft_reload_pack'),
    false,
  );
  assert.equal(b.beltLinks().length, 1);

  const muzzleRun = new FpsRunController(17);
  muzzleRun.prepareKit(true);
  muzzleRun.board.restoreLayout(b.snapshotLayout());
  const muzzleCombat = muzzleRun.startCombat();
  assert.ok(muzzleCombat.activeModLinks.includes('破势枪口 → 银鹰手枪'));
  const muzzleFoe = muzzleCombat.livingEnemies[0];
  muzzleFoe.distance = 3.0;
  const stanceBeforeMuzzle = muzzleFoe.stance;
  muzzleCombat.fireWeapon(muzzleCombat.activeSpecs.sls_pistol, [{ enemyUid: muzzleFoe.uid, part: 'body' }]);
  assert.equal(stanceBeforeMuzzle - muzzleFoe.stance, baseBodyStanceLoss + 28);
  assert.equal(muzzleCombat.stats.modBreakdown['破势枪口'], 1);

  // Undo restores precision_parts and all 3 choices
  assert.equal(b.undo(), true);
  assert.deepEqual(b.snapshotLayout(), sharedSnap);

  // 2. Branch B: precision_parts -> durable_grip (耐用刀柄)
  const gripFormula = formulas(b, lock).find((f) => f.result === 'durable_grip')!;
  const gripPlan = planCombineKit(b, gripFormula, lock);
  assert.equal(gripPlan.ok, true);
  if (gripPlan.ok) {
    assert.equal(gripPlan.output.rotation, 2, 'auto-aims star left into combat_knife');
    assert.deepEqual(gripPlan.alternatives, ['快拔包', '破势枪口']);
  }
  assert.equal(combineKit(b, gripFormula, lock), '');
  assert.equal(item('precision_parts'), undefined);
  assert.equal(b.beltLinks().length, 1);

  const gripRun = new FpsRunController(17);
  gripRun.prepareKit(true);
  gripRun.board.restoreLayout(b.snapshotLayout());
  const gripCombat = gripRun.startCombat();
  assert.ok(gripCombat.activeModLinks.includes('耐用刀柄 → 制式战术小刀'));
  // Advance into real Stage 1 melee contact: perfect parry costs 1 (down from 2), normal block costs 5 (down from 10)
  gripCombat.corridor!.key('KeyW', true);
  for (let i = 0; i < 600 && gripCombat.stats.parries === 0; i++) {
    const swinging = gripCombat.livingEnemies.find((e) => gripCombat.isEnemyInYellowWindow(e));
    if (swinging) {
      gripCombat.corridor!.key('KeyW', false);
      gripCombat.triggerGuard();
      gripCombat.releaseGuard();
    }
    gripCombat.step(0.02);
  }
  assert.equal(gripCombat.stats.parries, 1);
  assert.equal(gripCombat.knife, 59);
  for (let i = 0; i < 600 && gripCombat.stats.blocks === 0; i++) {
    if (!gripCombat.guardNeedsRelease && !gripCombat.tactical?.guardHeld) {
      const early = gripCombat.livingEnemies.find(
        (e) => e.chargeMs > 300 && !e.tacticalAttack?.isGrab,
      );
      if (early) gripCombat.triggerGuard();
    }
    if (gripCombat.guardNeedsRelease) gripCombat.releaseGuard();
    gripCombat.step(0.02);
  }
  assert.equal(gripCombat.stats.blocks, 1);
  assert.equal(60 - gripCombat.knife, gripCombat.stats.parries * 1 + gripCombat.stats.blocks * 5);
  assert.equal(
    gripCombat.stats.modBreakdown['耐用刀柄'],
    gripCombat.stats.parries + gripCombat.stats.blocks,
  );

  // Undo restores precision_parts again
  assert.equal(b.undo(), true);
  assert.deepEqual(b.snapshotLayout(), sharedSnap);

  // 3. Branch C: field_pack + precision_parts -> reload_pack (快拔包) on upper pistol bag
  assert.equal(moveKit(b, item('shell_round').uid, 'gear', 2, 3, 0), '');
  assert.equal(moveKit(b, item('precision_parts').uid, 'gear', 2, 2, 0), '');
  const reloadFormulas = formulas(b, lock).filter((f) => f.result === 'reload_pack');
  assert.equal(reloadFormulas.length, 2, 'touches both upper and lower field_packs');
  const upperPackFormula = reloadFormulas.find((f) => f.input[0].y === 0)!;
  const upperPlan = planCombineKit(b, upperPackFormula, lock);
  assert.equal(upperPlan.ok, true);
  if (upperPlan.ok) {
    assert.ok(upperPlan.alternatives.includes('快拔包（3行）'));
    assert.ok(upperPlan.alternatives.includes('破势枪口'));
    assert.ok(upperPlan.alternatives.includes('耐用刀柄'));
  }
  const snapBeforePack = b.snapshotLayout();
  assert.equal(combineKit(b, upperPackFormula, lock), '');
  assert.equal(item('precision_parts'), undefined);
  assert.ok(b.bags.some((bag) => bag.id === 'reload_pack' && bag.x === 0 && bag.y === 0));
  assert.equal(kitBonus(b, item('sls_pistol')), 'reload');

  const packCombat = run.startCombat();
  assert.ok(packCombat.activeModLinks.includes('快拔包 → 银鹰手枪'));
  assert.equal(packCombat.activeSpecs.sls_pistol.reloadTime, baseReload * 0.85);
  packCombat.fireWeapon(packCombat.activeSpecs.sls_pistol, []);
  assert.equal(packCombat.completeReload(), 1);
  assert.equal(packCombat.stats.modBreakdown['快拔包'], 1);

  assert.equal(b.undo(), true);
  assert.deepEqual(b.snapshotLayout(), snapBeforePack);
  assert.equal(kitBonus(b, item('sls_pistol')), undefined);
});

test('P2 full-case rollback protects items and history across equip, pack stow and craftRecipe', () => {
  const { run, b, item } = setup();
  // Fill the single remaining free gear cell (2,3) with flux_core so gear is 12/12 full
  assert.equal(moveKit(b, item('flux_core').uid, 'gear', 2, 3, 0), '');
  b.history.clear();
  const fullGearSnap = b.snapshotLayout();

  // 1. 1x2 shield craft in 12/12 full gear fails cleanly via both planCombineKit and run.craftRecipe
  const shieldFormula = formulas(b, run.lockedIngredients).find((f) => f.id === 'craft_shield')!;
  const badPlan = planCombineKit(b, shieldFormula, run.lockedIngredients);
  assert.equal(badPlan.ok, false);
  const res = run.craftRecipe('craft_shield');
  assert.equal(res.ok, false);
  assert.match(res.reason ?? '', /放不下/);
  assert.deepEqual(b.snapshotLayout(), fullGearSnap);
  assert.equal(b.history.canUndo(), false);

  // 2. Equipping an attachment crafted in store into 12/12 full gear rolls back cleanly
  assert.equal(run.craftRecipe('craft_stagger_muzzle').ok, true);
  const afterCraftSnap = b.snapshotLayout();
  assert.match(transferKit(b, item('stagger_muzzle').uid), /没有合适的连续空格/);
  assert.deepEqual(b.snapshotLayout(), afterCraftSnap);

  // 3. Deploying reload_pack onto occupied gear cells or stowing loaded field_pack into full store rolls back
  assert.match(moveKit(b, item('reload_pack').uid, 'gear', 0, 0, 0), /位置已占用/);
  const loadedPack = b.bags.find((bag) => bag.id === 'field_pack' && bag.y === 0)!;
  assert.match(transferKit(b, loadedPack.uid), /没有合适的连续空格/);
  assert.deepEqual(b.snapshotLayout(), afterCraftSnap);
});
