import assert from 'node:assert/strict';
import test from 'node:test';
import {
  barterPreview,
  consumptionHint,
  departureNotices,
  draftPreview,
  lastMaterialHint,
  recipeObstacle,
  restPreview,
  weaponCondition,
} from '../packages/modules/depth-combat/components/fps/supply-preview.ts';
import {
  formulas,
  organizeLoot,
  planCombineKit,
  planKitRepair,
  transferKit,
} from '../packages/modules/depth-combat/engine/field-kit.ts';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';

function clearToDraft(run: FpsRunController) {
  const combat = run.startCombat();
  for (const e of combat.livingEnemies) e.hp = 0;
  combat.outcome = 'victory';
  run.completeCombat();
  run.advanceFromReport();
  assert.equal(run.phase, 'draft');
}

function firstDraft(bladeTier = 0) {
  const run = new FpsRunController(17, undefined, undefined, { mode: 'extraction', meta: { bladeTier } });
  run.quickCraftStarterGear();
  clearToDraft(run);
  return run;
}

function quantity(run: FpsRunController, id: string) {
  return [...run.board.placed, ...run.board.tray]
    .filter((i) => i.id === id)
    .reduce((n, i) => n + (i.count ?? 1), 0);
}

test('departure distinguishes stored arrows from a dry bow and leaves a knife-only start alone', () => {
  const run = new FpsRunController(17, undefined, undefined, { mode: 'extraction' });
  const { board, lockedIngredients } = run;
  assert.ok(run.quickCraftStarterGear().ok);
  const hints = () => departureNotices(board, lockedIngredients);
  const arrows = board.placed.find(i => i.id === 'arrow')!;
  const bow = board.placed.find(i => i.id === 'bow')!;
  lockedIngredients.add(arrows.uid);
  assert.deepEqual(hints(), [], 'craft locks are not ammo locks');
  assert.equal(transferKit(board, arrows.uid), '');
  const layout = board.snapshotLayout();
  assert.match(hints()[0].message, /木箭在主背包/);
  assert.equal(hints()[0].target?.uid, arrows.uid);
  assert.deepEqual(board.snapshotLayout(), layout);
  board.tray = board.tray.filter(i => i.uid !== arrows.uid);
  assert.match(hints()[0].message, /缺木箭/);
  assert.equal(hints()[0].target, undefined);
  assert.equal(transferKit(board, bow.uid), '');
  assert.deepEqual(hints(), []);
});

test('either equipped bolt type works, broken weapons take priority and respect repair locks', () => {
  for (const ammo of ['piercer', 'bolt']) {
    const { board, locks, iron, knife } = secondRoom();
    const [crossbow] = board.addItemToTray('crossbow', 1);
    const [stack] = board.addItemToTray(ammo, 2);
    organizeLoot(board);
    assert.equal(transferKit(board, crossbow.uid), '');
    assert.equal(departureNotices(board, locks)[0].target?.uid, stack.uid);
    assert.equal(transferKit(board, stack.uid), '');
    assert.deepEqual(departureNotices(board, locks), []);
    for (const item of board.placed) {
      if (item.uid === knife.uid || item.id === 'crossbow') item.durability = 0;
    }
    locks.add(iron.uid);
    const notices = departureNotices(board, locks);
    assert.equal(notices.length, 2);
    for (const hint of notices) assert.match(hint.message, /已损坏.*未锁定的铁片/);
    locks.clear();
    for (const hint of departureNotices(board, locks)) assert.match(hint.message, /可用铁片修理/);
    assert.equal(board.tray.find(i => i.uid === iron.uid)?.count, iron.count);
  }
});

test('draft previews use actual counts and next unlocks, without taking any route or reward', () => {
  const run = firstDraft();
  const before = run.board.snapshotLayout();
  const reports = structuredClone(run.reports);
  const [bundle, bolts, disk] = run.currentDrafts.map((o) => draftPreview(run, o));
  assert.ok(bundle.uses.includes('木箭 ×4'));
  assert.ok(bundle.uses.includes('短弩矢 ×3'));
  assert.ok(bundle.uses.includes('破甲弩矢 ×2（缺铁片）'));
  assert.equal(bolts.items[0].count, 1);
  assert.ok(!run.board.recipes.some((r) => r.id === 'craft_piercer'));
  assert.deepEqual(run.board.snapshotLayout(), before);
  assert.deepEqual(run.reports, reports);
  assert.equal(run.phase, 'draft');
  run.chooseDraft('draft_early_drive');
  for (const { id, before, count } of disk.items) assert.equal(quantity(run, id), before + count);
});

test('locked stacks count toward inventory but not projected craft materials, even after merging', () => {
  const run = firstDraft();
  const [iron] = run.board.addItemToTray('scrap');
  const [wood] = run.board.addItemToTray('sticks');
  run.lockedIngredients.add(iron.uid);
  run.lockedIngredients.add(wood.uid);
  const before = run.board.snapshotLayout();
  const bundle = draftPreview(run, run.currentDrafts[0]);
  assert.equal(bundle.items[0].before, 1);
  assert.equal(bundle.merged, true);
  assert.equal(bundle.protectedStack, true);
  assert.equal(bundle.barterValue, 4, 'the locked stack cannot pay for a trade');
  assert.ok(bundle.uses.includes('木箭 ×4（先解锁木条束）'));
  run.lockedIngredients.delete(wood.uid);
  const unlocked = draftPreview(run, run.currentDrafts[0]);
  assert.ok(unlocked.uses.includes('破甲弩矢 ×2（先解锁铁片）'));
  assert.deepEqual(run.board.snapshotLayout(), before);
});

test('both early rooms quote the actual whole stacks awarded, distinct from nominal prices', () => {
  for (const room of [1, 2]) {
    for (const idx of [0, 1, 2]) {
      const run = firstDraft();
      if (room === 2) {
        assert.ok(run.chooseDraft('draft_early_drive'));
        run.leaveShop();
        assert.ok(run.chooseRoute('armory'));
        clearToDraft(run);
      }
      const option = run.currentDrafts[idx];
      const preview = draftPreview(run, option);
      if (room === 1) {
        assert.ok(preview.shapeLabel.includes('标价 ◆' + [18, 28, 58][idx]));
        assert.equal(preview.barterValue, [8, 9, 52][idx]);
      }
      const counts = new Map(run.listBarterCandidates().map((c) => [c.uid, c.count]));
      assert.ok(run.chooseDraft(option.id));
      const awarded = run.listBarterCandidates().filter((c) => c.count > (counts.get(c.uid) ?? 0));
      const payable = awarded.filter((c) => !c.protectedReason);
      assert.equal(preview.barterValue, payable.reduce((sum, c) => sum + c.value, 0));
      for (const { id, before, count } of preview.items) {
        assert.equal(quantity(run, id), before + count);
      }
    }
  }
});

test('rest respects the upgraded HP cap and never presents a missing tactical knife as a repair', () => {
  for (const tier of [0, 1, 2]) {
    for (const missing of [0, 4, 21]) {
      const run = firstDraft(tier);
      const knife = run.board.placed.find((i) => i.id === 'simple_knife')!;
      knife.durability = 18;
      const reserve = run.knife;
      run.hp = run.maxHp - missing;
      const beforeHp = run.hp;
      assert.equal(run.maxHp, 100 + tier * 10);
      assert.match(weaponCondition(run), /简易小刀 18\/36/);
      assert.doesNotMatch(weaponCondition(run), /制式/);
      assert.equal(restPreview(run), missing ? '生命 +' + Math.min(missing, 15) : '当前无收益');
      run.skipDraftForRest();
      assert.equal(run.hp - beforeHp, Math.min(missing, 15));
      assert.equal(run.knife, reserve);
      assert.equal(knife.durability, 18);
    }
  }
  const run = firstDraft();
  run.board.addItemToTray('combat_knife');
  run.knife = run.maxKnife - 2;
  assert.equal(restPreview(run), '制式战术小刀耐久 +2');
  run.skipDraftForRest();
  assert.equal(run.knife, run.maxKnife);
});

test('the safehouse caps healing and skips an absent tactical knife, just like rest', () => {
  const run = firstDraft();
  for (let room = 1; room <= 4; room++) {
    if (room > 1) clearToDraft(run);
    run.skipDraftForRest();
    run.leaveShop();
    if (room < 4) assert.ok(run.chooseRoute(run.currentRoutes[0].id));
  }
  const route = run.currentRoutes.find((choice) => choice.id === 'safehouse')!;
  run.hp = run.maxHp - 2;
  const reserve = run.knife;
  const preview = run.planRecovery(route);
  assert.equal(preview.hp, run.maxHp);
  assert.equal(preview.knife, reserve);
  assert.ok(run.chooseRoute(route.id));
  assert.equal(run.hp, preview.hp);
  assert.equal(run.knife, preview.knife);
});

test('barter nets entire stacks against all rewards, deduplicates selections and rejects sold offers', () => {
  const run = firstDraft();
  run.chooseDraft('draft_early_drive');
  run.board.addItemToTray('scrap', 2);
  run.board.addItemToTray('sealed_isotope');
  organizeLoot(run.board);
  const pay = run
    .listBarterCandidates()
    .filter((c) => ['scrap', 'encrypted_drive', 'sealed_isotope'].includes(c.id))
    .map((c) => c.uid);
  const offers = ['shop_survival_kit', 'shop_piercer_bolts', 'shop_survival_kit'];
  pay.push(pay[0]);
  const before = run.board.snapshotLayout();
  const preview = barterPreview(run, offers, pay);
  assert.ok(preview.changes);
  assert.deepEqual(run.board.snapshotLayout(), before);
  assert.equal(run.lastShopNote, '');
  assert.equal(preview.changes.find((c) => c.id === 'scrap')?.delta, -2);
  assert.equal(preview.changes.find((c) => c.id === 'piercer')?.delta, 4);
  assert.ok(run.barterForShopOffers(offers, pay).ok);
  for (const { id, after } of preview.changes) assert.equal(quantity(run, id), after);
  assert.ok(barterPreview(run, offers, pay).error);
});

test('shop quotes and commits enforce protection and cap treatment at actual missing HP and durability', () => {
  const run = firstDraft();
  run.chooseDraft('draft_early_drive');
  const knife = run.board.placed.find((i) => i.id === 'simple_knife')!;
  knife.durability = 35;
  run.hp = run.maxHp - 2;
  const offers = ['shop_blade_service'];
  const drive = run.listBarterCandidates().find((c) => c.id === 'encrypted_drive')!;
  run.lockedIngredients.add(drive.uid);
  assert.match(barterPreview(run, offers, [drive.uid]).error!, /锁定/);
  run.lockedIngredients.clear();
  const weapons = run.listBarterCandidates().filter((c) => ['simple_knife', 'bow'].includes(c.id));
  assert.match(
    barterPreview(
      run,
      offers,
      weapons.map((w) => w.uid),
    ).error!,
    /保留/,
  );
  const preview = barterPreview(run, offers, [drive.uid]);
  assert.deepEqual(preview.services, ['生命 +2', '简易小刀耐久 +1']);
  assert.equal(knife.durability, 35);
  assert.ok(run.barterForShopOffers(offers, [drive.uid]).ok);
  assert.equal(run.hp, run.maxHp);
  assert.equal(knife.durability, 36);
});

test('a whetstone only shows gains for retained, damaged weapons and caps each instance', () => {
  const run = firstDraft();
  run.chooseDraft('draft_early_drive');
  const offer = ['shop_blade_service'];
  const drive = run.listBarterCandidates().find((c) => c.id === 'encrypted_drive')!;
  const knife = run.board.placed.find((i) => i.id === 'simple_knife')!;
  assert.deepEqual(barterPreview(run, offer, [drive.uid]).services, ['当前无需整修']);
  knife.durability = 18;
  const [spare] = run.board.addItemToTray('simple_knife');
  spare.durability = 2;
  const [tactical] = run.board.addItemToTray('combat_knife');
  const payments = [drive.uid, tactical.uid];
  const preview = barterPreview(run, offer, payments);
  assert.deepEqual(preview.services, ['简易小刀耐久 +18', '简易小刀耐久 +25']);
  const reserve = run.knife;
  assert.ok(run.barterForShopOffers(offer, payments).ok);
  assert.equal(run.knife, reserve);
  assert.equal(knife.durability, 36);
  assert.equal(spare.durability, 27);
});

function secondRoom(count = 1) {
  const run = firstDraft();
  run.skipDraftForRest();
  run.leaveShop();
  assert.ok(run.chooseRoute('armory'));
  const { board, lockedIngredients: locks } = run;
  const knife = board.placed.find((i) => i.id === 'simple_knife')!;
  knife.durability = 18;
  // Route supplies may auto-equip. Isolate one known pair on the storage grid.
  board.placed = [knife];
  board.rebuildOccupancy();
  board.tray = [];
  const [wood] = board.addItemToTray('sticks', count);
  const [iron] = board.addItemToTray('scrap', count);
  organizeLoot(board);
  const find = (id: string) => formulas(board, locks).find((f) => f.id === id)!;
  return { run, board, locks, knife, wood, iron, find };
}

test('quick craft reports what stayed in storage when a starter bag was removed', () => {
  for (const packs of [0, 1, 2]) {
    const run = new FpsRunController(17, undefined, undefined, { mode: 'extraction' });
    const { board } = run;
    for (const bag of board.bags.slice(packs)) assert.equal(transferKit(board, bag.uid), '');
    const { ok, note } = run.quickCraftStarterGear();
    assert.ok(ok);
    assert.equal(quantity(run, 'arrow'), 4);
    assert.equal(quantity(run, 'bow'), 1);
    assert.equal(quantity(run, 'simple_knife'), 1);
    if (packs === 2) assert.match(note, /已合成并装入装备栏/);
    else {
      assert.doesNotMatch(note, /已合成并装入/);
      assert.match(note, /简易木弓.*主背包/);
      assert.equal(note.includes('简易小刀'), packs === 0);
      assert.ok(board.tray.some(i => i.id === 'bow'));
    }
  }
});

test('room 2 compares the last unlocked ingredients with actual recipe yields and capped repairs', () => {
  const { board, locks, knife, iron, wood } = secondRoom();
  knife.durability = 35;
  const layout = board.snapshotLayout();
  const hint = lastMaterialHint(board, locks);
  assert.match(hint, /木条束剩 1 份/);
  assert.match(hint, /木箭 ×4/);
  assert.match(hint, /短弩矢 ×3/);
  assert.match(hint, /铁片剩 1 份.*破甲弩矢 ×2.*修简易小刀（耐久 \+1）/);
  locks.add(iron.uid);
  assert.doesNotMatch(lastMaterialHint(board, locks), /铁片|破甲|修/);
  locks.add(wood.uid);
  assert.equal(lastMaterialHint(board, locks), '');
  locks.delete(iron.uid);
  assert.match(lastMaterialHint(board, locks), /修简易小刀/);
  assert.doesNotMatch(lastMaterialHint(board, locks), /木条束|破甲/);
  assert.deepEqual(board.snapshotLayout(), layout);
  const extra = secondRoom(2);
  assert.equal(lastMaterialHint(extra.board, extra.locks), '');
});

test('room 2 crafting distinguishes the last repair material from a spare unit', () => {
  for (const [id, result, output] of [
    ['craft_arrow', 'arrow', 4],
    ['craft_bolt', 'bolt', 3],
    ['craft_piercer', 'piercer', 2],
  ] as const) {
    const { run, board, locks, find } = secondRoom();
    const f = find(id);
    const plan = planCombineKit(board, f, locks);
    assert.ok(plan.ok);
    const hint = consumptionHint(board, locks, plan.consumed, id);
    assert.equal(hint.includes('修简易小刀'), id === 'craft_piercer');
    assert.ok(run.craftRecipe(id).ok);
    assert.equal(quantity(run, result), output);
    assert.equal(quantity(run, 'scrap'), id === 'craft_piercer' ? 0 : 1);
  }
  const { board, locks, find } = secondRoom(2);
  const f = find('craft_piercer');
  const hint = consumptionHint(board, locks, f.input, f.id);
  assert.doesNotMatch(hint, /不足|修简易小刀/);
  assert.match(hint, /余1/);
});

test('repair previews track the first unlocked unit across pages and cap the actual gain', () => {
  const { run, board, locks, knife, iron, find } = secondRoom();
  knife.durability = 35;
  const other = { ...iron, uid: 'spare', y: board.rows };
  board.tray.push(other);
  const f = find('craft_piercer');
  assert.doesNotMatch(consumptionHint(board, locks, f.input, f.id), /修简易小刀/);
  locks.add(iron.uid);
  const plan = planKitRepair(board, knife, locks)!;
  assert.equal(plan.material, other);
  assert.equal(plan.after - plan.cur, 1);
  assert.match(consumptionHint(board, locks, [other]), /破甲弩矢/);
  assert.ok(run.repairWeaponWithMaterial(knife.uid).ok);
  assert.equal(knife.durability, plan.after);
  assert.ok(board.tray.includes(iron) && !board.tray.includes(other));
});

test('the recipe book distinguishes locks and missing ingredients in directCraft, and page/adjacency in classic mode', () => {
  const { board, locks, iron } = secondRoom();
  const recipe = board.recipes.find((r) => r.id === 'craft_piercer')!;
  const reason = () => recipeObstacle(board, locks, recipe, formulas(board, locks), 0);
  assert.equal(board.directCraft, true);
  assert.equal(reason(), '');
  locks.add(iron.uid);
  assert.match(reason(), /锁定/);
  locks.clear();
  // In directCraft mode, separated positions and ground overflow items remain directly craftable.
  iron.y = board.rows;
  assert.equal(reason(), '');
  iron.y = 0;
  iron.x = 3;
  assert.equal(reason(), '');
  // Classic non-directCraft mode preserves page and edge-adjacency checks.
  board.directCraft = false;
  board.carryCols = undefined;
  iron.y = board.rows;
  assert.match(reason(), /同一页/);
  iron.y = 0;
  iron.x = 4;
  assert.match(reason(), /相邻/);
  board.directCraft = true;
  board.tray.pop();
  assert.match(reason(), /缺少铁片/);
});

test('a full page can still stack arrows, but a locked destination blocks the batch without writes', () => {
  const { run, board, locks, find } = secondRoom(2);
  const [arrows] = board.addItemToTray('arrow', 2);
  for (let k = 3; k < board.rows * board.cols; k++) board.addItemToTray('red_herb');
  organizeLoot(board);
  const before = board.snapshotLayout();
  const f = find('craft_arrow');
  locks.add(arrows.uid);
  assert.equal(planCombineKit(board, f, locks).ok, false);
  assert.equal(run.craftRecipe(f.id).ok, false);
  locks.clear();
  const plan = planCombineKit(board, f, locks);
  assert.ok(plan.ok);
  assert.equal(plan.output.count, 6);
  assert.equal(plan.output.uid, arrows.uid);
  assert.deepEqual(board.snapshotLayout(), before);
  assert.equal(board.history.canUndo(), false);
  assert.ok(run.craftRecipe(f.id).ok);
  assert.deepEqual(board.snapshotLayout(), plan.layout);
});
