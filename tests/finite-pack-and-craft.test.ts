import assert from 'node:assert/strict';
import test from 'node:test';
import {
  carriedTray,
  carryCellsMax,
  carryCellsUsed,
  discardToGround,
  EXTRACTION_CARRY_COLS,
  formulas,
  groundTray,
  isFiniteCarry,
  organizeLoot,
  pickupFromGround,
  transferKit,
} from '../packages/modules/depth-combat/engine/field-kit.ts';
import { FpsPrologue, prologueTask } from '../packages/modules/depth-combat/engine/fps-prologue.ts';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import { createFpsRunCatalog } from '../packages/modules/depth-combat/engine/fps-run-catalog.ts';

const catalog = createFpsRunCatalog();

test('extraction carry bag is capped at 4x4 (16 cells) while classic mode keeps full 7x4 page width', () => {
  const extraction = new FpsRunController(17, catalog, undefined, { mode: 'extraction' });
  assert.equal(isFiniteCarry(extraction.board), true);
  assert.equal(extraction.board.carryCols, EXTRACTION_CARRY_COLS);
  assert.equal(carryCellsMax(extraction.board), 16);
  assert.equal(extraction.board.directCraft, true);

  const classic = new FpsRunController(17, catalog, undefined, { mode: 'classic' });
  assert.equal(isFiniteCarry(classic.board), false);
  assert.equal(carryCellsMax(classic.board), 28);
  assert.equal(Boolean(classic.board.directCraft), false);
});

test('full 4-encounter prologue carryover fits 100% inside 12 gear + 16 carry cells with zero ground overflow', () => {
  const run = new FpsRunController(17, catalog, undefined, { mode: 'extraction' });
  const prologue = new FpsPrologue(run);

  for (let sceneIdx = 0; sceneIdx < 4; sceneIdx++) {
    for (let step = 0; step < 12; step++) {
      const task = prologueTask(run.board, prologue.index);
      if (!task) break;
      if (task.item) {
        assert.equal(transferKit(run.board, task.item.uid), '');
      } else if (task.recipe) {
        assert.equal(run.craftRecipe(task.recipe).ok, true);
      } else {
        assert.fail(`blocked prologue task at scene ${sceneIdx}: ${task.text}`);
      }
    }
    assert.equal(groundTray(run.board).length, 0, `scene ${sceneIdx} should not leave items on ground`);
    const combat = run.startCombat('run');
    assert.ok(combat);
    prologue.selectWeapon(combat);
    for (const enemy of combat.enemies) enemy.hp = 0;
    combat.step(0.05);
    assert.ok(run.completeCombat());
    prologue.advance();
  }

  // Pick a draft reward after encounter 4 and verify carryover still fits without forced loss.
  assert.equal(run.phase, 'draft');
  assert.equal(run.chooseDraft(run.currentDrafts[0].id), true);
  assert.equal(run.phase, 'shop');
  prologue.leaveShop();
  assert.equal(prologue.atLift, true);
  assert.equal(groundTray(run.board).length, 0);
  assert.ok(carryCellsUsed(run.board) <= 16);

  const carriedIds = new Set([...run.board.placed, ...carriedTray(run.board)].map((i) => i.id));
  for (const weaponId of ['simple_knife', 'bow', 'crossbow', 'sls_pistol']) {
    assert.ok(carriedIds.has(weaponId), `expected ${weaponId} in carried inventory`);
  }
});

test('overflow loot lands in groundTray, is excluded from barter/extraction, supports undo/swap, and clears on departure', () => {
  const run = new FpsRunController(17, catalog, undefined, { mode: 'extraction' });
  assert.equal(run.quickCraftStarterGear().ok, true);

  // Fill Carry Bag Page 0 (4x4 = 16 cells) with 1 green_herb + four 2x2 sealed_isotope items (17 cells)
  // so one 2x2 isotope spills onto Ground Overflow!
  run.board.addItemToTray('green_herb', 1);
  for (let k = 0; k < 4; k++) run.board.addItemToTray('sealed_isotope', 1);
  organizeLoot(run.board);

  assert.ok(carryCellsUsed(run.board) <= 16);
  const groundBefore = groundTray(run.board);
  assert.equal(groundBefore.length, 1, 'excess item beyond 16 carry cells spills onto ground');
  const spilled = groundBefore[0];
  assert.equal(spilled.id, 'sealed_isotope');

  // Ground items cannot be used for black-market barter or extraction valuation.
  const barterUids = new Set(run.listBarterCandidates().map((c) => c.uid));
  assert.equal(barterUids.has(spilled.uid), false, 'ground items must be excluded from black-market barter');
  const extractedCount = run
    .previewExtraction()
    .items.filter((i) => i.id === 'sealed_isotope')
    .reduce((sum, i) => sum + i.count, 0);
  assert.equal(extractedCount, 3, 'only the 3 carried isotopes count toward extraction value');

  // Picking up a 2x2 ground item while Carry Bag only has 3 free cells fails cleanly without overwriting.
  assert.match(pickupFromGround(run.board, spilled.uid), /已满/);

  // Discarding one carried green_herb (1x1) frees the 16th cell so the 4th 2x2 isotope fits!
  const herb = carriedTray(run.board).find((i) => i.id === 'green_herb')!;
  assert.equal(discardToGround(run.board, herb.uid, run.lockedIngredients), '');
  assert.equal(pickupFromGround(run.board, spilled.uid), '');
  assert.equal(carryCellsUsed(run.board), 16);
  assert.deepEqual(
    groundTray(run.board).map((i) => i.id),
    ['green_herb'],
  );

  // Undo restores the previous swap step atomically.
  assert.equal(run.board.undo(), true);
  assert.equal(groundTray(run.board).length, 2);
  assert.equal(pickupFromGround(run.board, spilled.uid), '');

  // Starting combat permanently abandons items left in groundTray.
  const combat = run.startCombat('run');
  assert.ok(combat);
  assert.equal(groundTray(run.board).length, 0);
  assert.equal(
    run.board.tray.some((i) => i.id === 'green_herb'),
    false,
    'departing into combat permanently discards ground items',
  );
});

test('directCraft crafts across zones, far corners, and ground overflow without moving ingredients, while respecting locks', () => {
  const run = new FpsRunController(17, catalog, undefined, { mode: 'extraction' });
  run.stageIndex = 1;
  run.syncExtractionRecipes();
  const b = run.board;
  b.placed = [];
  b.tray = [];
  b.rebuildOccupancy();

  // Put sticks in gear (0, 0) and scrap at far corner of Carry Bag (3, 3) -> craft_piercer succeeds directly.
  const [sticks] = b.addItemToTray('sticks', 1);
  assert.equal(b.placeFromTray(sticks.uid, 0, 0, 0).ok, true);
  const [scrap] = b.addItemToTray('scrap', 1);
  scrap.x = 3;
  scrap.y = 3;

  // Put trigger at (0, 0) in Carry Bag and plank on Ground Overflow (y = 4) -> craft_crossbow also available!
  const [trigger] = b.addItemToTray('trigger', 1);
  trigger.x = 0;
  trigger.y = 0;
  const [plank] = b.addItemToTray('plank', 1);
  plank.x = 0;
  plank.y = b.rows; // Ground page 1

  const availableIds = formulas(b, run.lockedIngredients).map((f) => f.id);
  assert.ok(availableIds.includes('craft_piercer'));
  assert.ok(availableIds.includes('craft_crossbow'));

  // Locking plank blocks craft_crossbow without affecting craft_piercer.
  run.lockedIngredients.add(plank.uid);
  assert.equal(run.craftRecipe('craft_crossbow').ok, false);
  assert.equal(run.craftRecipe('craft_piercer').ok, true);
  assert.ok([...b.placed, ...b.tray].some((i) => i.id === 'piercer' && i.count === 2));

  // Unlocking plank lets craft_crossbow consume the ground plank directly and place crossbow into carry space.
  run.lockedIngredients.delete(plank.uid);
  assert.equal(run.craftRecipe('craft_crossbow').ok, true);
  const crossbow = [...b.placed, ...carriedTray(b)].find((i) => i.id === 'crossbow');
  assert.ok(crossbow, 'crafted crossbow is placed directly into carried space');
  assert.equal(groundTray(b).length, 0);
});
