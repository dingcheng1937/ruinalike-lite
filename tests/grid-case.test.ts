import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GridCaseCatalog } from '../packages/schema/index.ts';
import { AttacheCaseBoard } from '../packages/shared/case/engine/case-board.ts';
import { CraftTransaction, listAvailableRecipes } from '../packages/shared/case/engine/craft.ts';
import { LayoutHistory, Occupancy } from '../packages/shared/case/engine/grid.ts';
import { parseShape, rotateShape, shapeGeometry } from '../packages/shared/case/engine/shape.ts';

const TEST_CATALOG: GridCaseCatalog = {
  config: {
    cols: 7,
    rows: 5,
    initialUnlockedRect: [0, 0, 6, 4],
  },
  items: {
    pistol: {
      id: 'pistol',
      name: '银鹰手枪',
      type: 'weapon',
      weaponId: 'pistol',
      description: '9mm 制式手枪',
      shapePattern: '▣▣\n▣▣',
    },
    laser_sight: {
      id: 'laser_sight',
      name: '激光瞄具',
      type: 'attachment',
      description: '邻接手枪提升稳瞄速度与散布精度',
      shapePattern: '▣☆',
      exploreItemId: 'laser_sight',
      adjacencyMod: {
        targetTypes: ['weapon'],
        targetIds: ['pistol'],
        focusTimeMult: 0.72,
        spreadMult: 0.75,
        description: '稳瞄速度 +28% · 散布 -25%',
      },
    },
    green_herb: {
      id: 'green_herb',
      name: '绿色草药',
      type: 'medical',
      healAmount: 30,
      exploreItemId: 'green_herb',
      description: '恢复 30 HP',
      shapePattern: '▣',
    },
    red_herb: {
      id: 'red_herb',
      name: '红色草药',
      type: 'component',
      exploreItemId: 'red_herb',
      description: '药草调配原料',
      shapePattern: '▣',
    },
    mixed_herb: {
      id: 'mixed_herb',
      name: '混合草药',
      type: 'medical',
      healAmount: 100,
      exploreItemId: 'mixed_herb',
      description: '完全恢复 HP',
      shapePattern: '▣',
    },
    hip_pouch: {
      id: 'hip_pouch',
      name: '战术扩展包',
      type: 'key',
      exploreItemId: 'hip_pouch',
      unlockCellsOnAcquire: 4,
      description: '扩展手提箱容量',
      shapePattern: '▣▣',
    },
  },
  recipes: [
    {
      id: 'mix_herb',
      resultId: 'mixed_herb',
      ingredients: ['green_herb', 'red_herb'],
      label: '调配红绿混合草药',
      syncExplore: true,
    },
  ],
  initialLoadout: {
    placed: [{ id: 'pistol', x: 0, y: 0, rotation: 0 }],
    tray: ['green_herb', 'red_herb'],
  },
};

test('ShapeKit preserves relative leading whitespace and rotates buff points accurately', () => {
  const tShape = parseShape(' ▣ \n▣▣▣');
  assert.equal(tShape.width, 3);
  assert.equal(tShape.height, 2);
  assert.deepEqual(tShape.cells, [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: 1, y: 1 },
    { x: 2, y: 1 },
  ]);

  const rot90 = rotateShape(parseShape('▣☆'), 1);
  assert.equal(rot90.width, 1);
  assert.equal(rot90.height, 1);
  assert.deepEqual(rot90.buffPoints, [{ x: 0, y: 1, buffType: 'star' }]);

  const abs = shapeGeometry('▣☆', 0, 2, 1);
  assert.deepEqual(abs.cells, [{ x: 2, y: 1 }]);
  assert.deepEqual(abs.buffPoints, [{ x: 3, y: 1, buffType: 'star' }]);
});

test('Occupancy and LayoutHistory enforce collision and undo/redo', () => {
  const occ = new Occupancy();
  assert.equal(occ.add('a', [{ x: 0, y: 0 }]).ok, true);
  assert.equal(occ.add('b', [{ x: 0, y: 0 }]).ok, false);
  occ.remove('a');
  assert.equal(occ.has(0, 0), false);

  const hist = new LayoutHistory<{ v: number }>(10);
  hist.push({ v: 1 });
  hist.push({ v: 2 });
  const u1 = hist.undo({ v: 3 });
  assert.deepEqual(u1, { v: 2 });
  const r1 = hist.redo({ v: 2 });
  assert.deepEqual(r1, { v: 3 });
});

test('CraftTransaction deducts tray-first and rolls back cleanly', () => {
  const recipes = listAvailableRecipes(TEST_CATALOG.recipes!, ['green_herb']);
  assert.equal(recipes.length, 1);
  assert.equal(recipes[0].canCraft, false);

  const tx = new CraftTransaction();
  const res = tx.begin(TEST_CATALOG.recipes![0], {
    tray: [
      { uid: 't1', id: 'green_herb' },
      { uid: 't2', id: 'red_herb' },
    ],
    placed: [{ uid: 'p1', id: 'green_herb', x: 0, y: 0 }],
  });
  assert.equal(res.ok, true);
  assert.equal(res.containers.tray.length, 0);
  assert.equal(res.containers.placed.length, 1);

  const restored = tx.rollback();
  assert.ok(restored);
  assert.equal(restored.tray.length, 2);
});

test('AttacheCaseBoard computes weapon adjacency mods, syncs explore inventory, and round-trips serialization', () => {
  const board = new AttacheCaseBoard(TEST_CATALOG);
  assert.equal(board.getUnlockedCount(), 24);

  // Sync explore items: laser_sight + hip_pouch
  board.syncFromExploreInventory({ laser_sight: 1, hip_pouch: 1 });
  assert.equal(board.getUnlockedCount(), 28);
  const sight = board.tray.find((t) => t.id === 'laser_sight');
  assert.ok(sight);

  // Place laser_sight rotated 180° at (2, 0) so ☆ points left into pistol (0..1, 0..1)
  const placeRes = board.placeFromTray(sight.uid, 2, 0, 2);
  assert.equal(placeRes.ok, true, placeRes.reason ?? '');

  const mods = board.computeWeaponMods();
  assert.ok(Math.abs(mods.pistol.focusTimeMult - 0.72) < 1e-6);
  assert.ok(Math.abs(mods.pistol.spreadMult - 0.75) < 1e-6);
  assert.equal(mods.shotgun.focusTimeMult, 1);

  // Craft mixed_herb inside board & verify rollback restores ingredients
  assert.equal(board.beginCraft('mix_herb').ok, true);
  assert.equal(board.rollbackCraft(), true);
  assert.equal(board.tray.filter((t) => t.id === 'green_herb').length, 1);

  // Serialization round-trip
  const raw = board.serialize();
  const restored = AttacheCaseBoard.deserialize(raw, TEST_CATALOG);
  assert.equal(restored.getUnlockedCount(), 28);
  assert.ok(Math.abs(restored.computeWeaponMods().pistol.focusTimeMult - 0.72) < 1e-6);
});

test('committed supplies survive reopen once, cannot be undone or duplicated', () => {
  const board = new AttacheCaseBoard(TEST_CATALOG);
  assert.equal(board.listRecipes(true)[0].canCraft,true);
  assert.equal(board.beginCraft('mix_herb').ok,true);
  assert.equal(board.commitCraftToBoard(0,0).ok,false);
  assert.equal(board.commitCraftToTray().ok,true);
  board.acknowledgeInventory({mixed_herb:1});
  assert.equal(board.undo(),false);
  assert.equal(board.listRecipes(true)[0].canCraft,false);
  const restored = AttacheCaseBoard.deserialize(board.serialize(),TEST_CATALOG);
  restored.syncFromExploreInventory({mixed_herb:1});
  assert.equal(restored.tray.filter(t=>t.id==='mixed_herb').length,1);
  restored.syncFromExploreInventory({});
  assert.equal(restored.tray.length,0);
  assert.equal(restored.undo(),false);
});

test('adjacency mods only count the belt when a belt is configured', () => {
  const catalog: GridCaseCatalog = {
    ...TEST_CATALOG,
    config: { ...TEST_CATALOG.config!, beltRows: 2 },
  };
  const board = new AttacheCaseBoard(catalog);
  board.syncFromExploreInventory({ laser_sight: 1 });
  const sight = board.tray.find((t) => t.id === 'laser_sight');
  assert.ok(sight);
  // 腰带内：瞄具 buff 点指向手枪，加成生效
  assert.equal(board.placeFromTray(sight.uid, 2, 0, 2).ok, true);
  assert.ok(board.computeWeaponMods().pistol.focusTimeMult < 1);
  // 移到腰带外，但 buff 点仍指向手枪：邻接仍成立，却不应提供加成
  assert.equal(board.moveOnBoard(sight.uid, 0, 2, 3).ok, true);
  assert.equal(board.getAdjacencyLinks().length, 1);
  assert.equal(board.beltLinks().length, 0);
  assert.equal(board.computeWeaponMods().pistol.focusTimeMult, 1);
  assert.equal(board.computeWeaponMods().pistol.spreadMult, 1);
});

test('auto placement into the board is undoable', () => {
  const board = new AttacheCaseBoard(TEST_CATALOG);
  assert.equal(board.autoPlaceInBoard('green_herb').ok, true);
  assert.ok(board.undo());
  assert.equal(board.tray.filter((t) => t.id === 'green_herb').length, 1);
});
