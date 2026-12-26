import assert from 'node:assert/strict';
import test from 'node:test';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import {
  FpsPrologue, PROLOGUE_SEED, prologueTask, prologueMagazines, rememberPrologueMagazines,
} from '../packages/modules/depth-combat/engine/fps-prologue.ts';
import { checkKitLayout, organizeLoot, transferKit } from '../packages/modules/depth-combat/engine/field-kit.ts';
import {
  consumePrologueKit, restorePrologueKit, savePrologueKit,
} from '../packages/modules/depth-combat/components/fps/prologue-save.ts';

function extraction(seed = PROLOGUE_SEED) {
  return new FpsRunController(seed, undefined, undefined, { mode: 'extraction' });
}

function inventory(run: FpsRunController, id: string) {
  return [...run.board.placed, ...run.board.tray]
    .filter(i => i.id === id).reduce((sum, i) => sum + (i.count ?? 1), 0);
}

function prologue() {
  const run = extraction();
  const lesson = new FpsPrologue(run);
  function prepare(index = lesson.index) {
    // Follow each suggested craft or double-click, including stowing older gear.
    for (let step = 0; step < 20; step++) {
      const task = prologueTask(run.board, index);
      if (!task) return;
      if (task.recipe) assert.ok(run.craftRecipe(task.recipe).ok, task.text);
      else if (task.item) assert.equal(transferKit(run.board, task.item.uid), '', task.text);
      else assert.fail(task.text);
    }
    assert.fail('preparation hints looped without equipping the required items');
  }
  function start() {
    const combat = run.startCombat('run', undefined, prologueMagazines(run.board));
    lesson.selectWeapon(combat);
    return combat;
  }
  function win(combat = start()) {
    combat.outcome = 'victory';
    rememberPrologueMagazines(combat);
    assert.ok(run.completeCombat());
    lesson.advance();
  }
  return { run, lesson, prepare, start, win };
}

test('the first encounter has only fists and awards the real starter kit once', () => {
  const { run, lesson, start, win } = prologue();
  assert.equal(run.phase, 'prep');
  assert.deepEqual(run.board.snapshotLayout(), { bags: [], placed: [], tray: [] });
  const first = start();
  assert.equal(first.activeWeapon.id, 'unarmed');
  assert.equal(first.knife, 0);
  assert.equal(first.proneFinish.kind, 'stomp');
  first.triggerQuickKnife();
  assert.equal(first.stamina, 88);
  first.hp = 1;
  win(first);
  assert.equal(run.phase, 'prep');
  assert.equal(run.hp, 50);
  assert.equal(run.board.getUnlockedCount(), 12);
  assert.equal(run.board.tray.length, 6);
  const starter = run.board.snapshotLayout();
  lesson.advance();
  assert.deepEqual(run.board.snapshotLayout(), starter);
  assert.ok(run.quickCraftStarterGear().ok);
  assert.equal(prologueTask(run.board, lesson.index), undefined);
  win();
  assert.equal(inventory(run, 'crossbow'), 1);
  assert.equal(inventory(run, 'bolt'), 3);
  assert.equal(inventory(run, 'sls_pistol'), 0);
});

test('retry restores pre-prep gear, health and locks without accumulating rewards or deaths', () => {
  const { run, lesson, prepare, start, win } = prologue();
  win();
  prepare();
  const bow = start();
  bow.hp = 73;
  win(bow);
  const checkpoint = run.board.snapshotLayout();
  const wave = run.nextWave;
  for (let attempt = 0; attempt < 2; attempt++) {
    prepare();
    const combat = start();
    assert.equal(combat.activeWeapon.id, 'crossbow');
    combat.fireWeapon(combat.activeWeapon, []);
    assert.equal(inventory(run, 'bolt'), 2);
    run.lockedIngredients.add(run.board.placed[0].uid);
    combat.hp = 0;
    combat.outcome = 'defeated';
    rememberPrologueMagazines(combat);
    run.completeCombat();
    lesson.retry();
    assert.equal(run.phase, 'prep');
    assert.equal(run.activeCombat, null);
    assert.equal(run.outcome, null);
    assert.equal(run.extractionStatus, null);
    assert.equal(run.reports.length, 2);
    assert.equal(run.hp, 73);
    assert.equal(run.nextWave, wave);
    assert.deepEqual(run.board.snapshotLayout(), checkpoint);
    assert.equal(run.lockedIngredients.size, 0);
    assert.equal(run.board.history.canUndo(), false);
  }
  prepare();
  win();
  assert.equal(inventory(run, 'sls_pistol'), 1);
  assert.equal(inventory(run, 'pistol_round'), 4);
});

test('four fixed encounters carry real weapons, wear and remaining ammo into room one', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  const { run, lesson, prepare, start, win } = prologue();
  win();
  for (const weapon of ['bow', 'crossbow', 'sls_pistol']) {
    prepare();
    const combat = start();
    assert.equal(combat.activeWeapon.id, weapon);
    if (weapon === 'sls_pistol') {
      assert.equal(combat.activeAmmo?.mag, 0);
      assert.equal(combat.activeAmmo?.reserve, 4);
      assert.equal(combat.completeReload(), 4);
      assert.equal(combat.activeAmmo?.mag, 4);
      assert.equal(combat.activeAmmo?.reserve, 0);
    }
    combat.fireWeapon(combat.activeWeapon, []);
    assert.equal(combat.stats.shotsFired, 1);
    if (weapon === 'crossbow') assert.equal(combat.completeReload(), 1);
    win(combat);
  }
  assert.equal(run.phase, 'draft');
  run.skipDraftForRest();
  assert.equal(run.phase, 'shop');
  lesson.leaveShop();
  assert.ok(lesson.atLift);
  assert.equal(run.phase, 'prep');
  const layout = run.board.snapshotLayout();
  assert.equal(checkKitLayout(run.board, layout), '');
  savePrologueKit(run.board);
  const main = extraction(42);
  assert.ok(restorePrologueKit(main.board));
  assert.deepEqual(main.board.snapshotLayout(), layout);
  assert.deepEqual(main.nextWave, extraction(42).nextWave);
  assert.equal(main.stageIndex, 0);
  assert.equal(main.reports.length, 0);
  assert.equal(main.roomsUntilExtraction, 5);
  assert.equal(main.board.getUnlockedCount(), 12);
  for (const id of ['simple_knife', 'bow', 'crossbow', 'sls_pistol', 'laser_sight']) {
    assert.equal(inventory(main, id), 1, id);
  }
  for (const id of ['bow', 'crossbow']) {
    const item = [...main.board.placed, ...main.board.tray].find(i => i.id === id);
    assert.equal(item?.durability, 7);
  }
  assert.equal(inventory(main, 'arrow'), 3);
  assert.equal(inventory(main, 'bolt'), 2);
  assert.equal(inventory(main, 'pistol_round'), 3);
  assert.equal(prologueMagazines(main.board).sls_pistol, 3);
  const first = main.startCombat('run', undefined, prologueMagazines(main.board));
  consumePrologueKit();
  assert.equal(first.countGridAmmo('pistol_round'), 3);
  assert.equal(first.ammoPools.sls_pistol.mag, 3);
  main.restart();
  assert.equal(restorePrologueKit(main.board), false);
  assert.equal(inventory(main, 'sls_pistol'), 0);
  assert.equal(main.board.tray.length, 6);
});

test('barter consumes the actual loot and final repacking preserves an uncocked crossbow', () => {
  const { run, lesson, prepare, start, win } = prologue();
  win();
  assert.ok(run.quickCraftStarterGear().ok);
  win();
  prepare();
  const bow = start();
  bow.fireWeapon(bow.activeWeapon, []);
  win(bow);
  prepare();
  win();
  assert.ok(run.chooseDraft('draft_early_drive'));
  const drive = run.listBarterCandidates().find(item => item.id === 'encrypted_drive')!;
  assert.ok(run.barterForShopOffers(['shop_survival_kit'], [drive.uid]).ok);
  const traded = run.board.snapshotLayout();
  lesson.leaveShop();
  lesson.leaveShop();
  assert.deepEqual(run.board.snapshotLayout(), traded);
  assert.equal(inventory(run, 'encrypted_drive'), 0);
  assert.equal(inventory(run, 'scrap'), 2);
  assert.equal(inventory(run, 'string'), 1);
  assert.equal(inventory(run, 'sticks'), 1);
  prepare(2);
  assert.equal(prologueMagazines(run.board).crossbow, 0);
  assert.equal(inventory(run, 'bolt'), 2);
  assert.equal(inventory(run, 'pistol_round'), 4);
  assert.equal(checkKitLayout(run.board, run.board.snapshotLayout()), '');
});

for (const location of ['equipped', 'stored', 'absent']) {
  test('room two grants exactly four rounds with pistol ' + location, () => {
    const run = extraction(42);
    assert.ok(run.quickCraftStarterGear().ok);
    run.startCombat().outcome = 'victory';
    run.completeCombat();
    run.advanceFromReport();
    run.skipDraftForRest();
    run.leaveShop();
    assert.ok(run.chooseRoute(run.currentRoutes[0].id));
    if (location !== 'absent') {
      const [gun] = run.board.addItemToTray('sls_pistol');
      run.board.addItemToTray('pistol_round', 3);
      organizeLoot(run.board);
      if (location === 'equipped') {
        for (const item of run.board.placed.filter(i => i.id !== 'simple_knife')) {
          assert.equal(transferKit(run.board, item.uid), '');
        }
        assert.equal(transferKit(run.board, gun.uid), '');
      }
    }
    const before = inventory(run, 'pistol_round');
    run.startCombat().outcome = 'victory';
    run.completeCombat();
    assert.equal(inventory(run, 'sls_pistol'), 1);
    assert.equal(inventory(run, 'pistol_round'), before + 4);
    if (location === 'absent') assert.match(run.milestoneNote, /缴获.*银鹰手枪/);
    else {
      assert.match(run.milestoneNote, /补给/);
      assert.doesNotMatch(run.milestoneNote, /缴获/);
    }
    assert.equal(run.completeCombat(), null);
    assert.equal(inventory(run, 'pistol_round'), before + 4);
  });
}
