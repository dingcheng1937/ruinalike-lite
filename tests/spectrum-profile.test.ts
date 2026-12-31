import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { FpsRunController, type RunSummary } from '../packages/modules/depth-combat/engine/fps-run.ts';
import {
  buyMetaUpgrade,
  availableStash,
  commitStashWithdrawals,
  createDemoProfileStorage,
  loadMetaProfile,
  loadRecord,
  planExtractionSettlement,
  saveMetaProfile,
  saveRunResult,
  sellStashItem,
  settleRunExtractionToMeta,
  STASH_CAPACITY,
} from '../packages/modules/depth-combat/components/fps/spectrum-profile.ts';

const metaKey = 'ruinalike_spectrum_meta_v2';
const spray = { id: 'spray', name: '急救喷雾', count: 1, value: 26 };
const drive = { id: 'encrypted_drive', name: '加密军用盘', count: 1, value: 48, lootTier: 'contraband' } as const;

function localProfile(t: TestContext) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) {
      values.set(key, value);
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  return storage;
}

function summary(extractionStatus: RunSummary['extractionStatus']): RunSummary {
  const run = new FpsRunController(17, undefined, undefined, {
    mode: extractionStatus === 'classic_win' ? 'classic' : 'extraction',
  });
  return {
    ...run.buildRunSummary(),
    outcome: extractionStatus === 'kia' ? 'defeated' : 'victory',
    extractionStatus,
    extractedItems: extractionStatus === 'kia' ? [] : [spray, drive],
  };
}

test('经济演示使用正常撤离、升级和战绩规则，不解锁新档，也不改变另一场演示', (t) => {
  const local = localProfile(t);
  const demo = createDemoProfileStorage();
  const parallel = createDemoProfileStorage();
  const before = loadMetaProfile();
  const result = settleRunExtractionToMeta(summary('extracted'), demo);
  assert.ok(result.ok);
  assert.deepEqual(result.stashedItems, [spray]);
  assert.equal(loadMetaProfile(demo).supplyPoints, before.supplyPoints + drive.value);
  assert.equal(loadMetaProfile(demo).stash.length, before.stash.length + 1);
  assert.equal(loadMetaProfile(demo).extractions, 1);
  assert.ok(buyMetaUpgrade('bladeTier', demo).ok);
  assert.equal(loadMetaProfile(demo).upgrades.bladeTier, 1);
  assert.deepEqual(saveRunResult('A', true, demo), { bestGrade: 'A', wins: 1, runs: 1 });
  assert.equal(loadRecord(demo).runs, 1);
  assert.deepEqual(loadMetaProfile(parallel), before);
  assert.equal(loadRecord(parallel).runs, 0);
  assert.equal(local.getItem(metaKey), null);
  assert.equal(local.getItem('ruinalike_fps_run_record_v1'), null);
  assert.deepEqual(loadMetaProfile(), before);
});

test('背包演示只在本次副本迁移、变现、扣仓，不覆盖旧档或后来发生的正式结算', (t) => {
  const local = localProfile(t);
  const legacy = JSON.stringify({ ...loadMetaProfile(), unlocked: undefined, extractions: 1 });
  local.setItem(metaKey, legacy);
  saveRunResult('B', true);
  const demo = createDemoProfileStorage();
  const original = loadMetaProfile(demo);
  assert.ok(original.unlocked);
  assert.equal(local.getItem(metaKey), legacy);
  assert.equal(loadRecord(demo).runs, 1);
  const [sale, withdrawal] = original.stash;
  const run = new FpsRunController(17, undefined, undefined, { mode: 'extraction' });
  assert.ok(run.importStashItemToTray(withdrawal).uid);
  assert.equal(sellStashItem(sale.stashUid, run.pendingWithdrawals, demo).gained, sale.value);
  assert.equal(local.getItem(metaKey), legacy);
  const live = settleRunExtractionToMeta(summary('extracted'));
  assert.ok(live.ok);
  assert.ok(commitStashWithdrawals(run.pendingWithdrawals, demo).ok);
  assert.equal(loadMetaProfile(demo).stash.length, 0);
  assert.deepEqual(loadMetaProfile(), live.profile);
  assert.deepEqual(loadMetaProfile(createDemoProfileStorage()), live.profile);
});

test('starter credits and gear stay unavailable before a first extraction, even after defeat or classic victory', (t) => {
  localProfile(t);
  const initial = loadMetaProfile();
  assert.equal(initial.unlocked, false);
  assert.equal(initial.supplyPoints, 60);
  assert.equal(initial.stash.length, 2);
  const uid = initial.stash[0].stashUid;
  assert.equal(buyMetaUpgrade('packTier').ok, false);
  assert.equal(sellStashItem(uid).ok, false);
  assert.deepEqual(availableStash(initial), []);
  assert.equal(commitStashWithdrawals(new Map([[uid, initial.stash[0]]])).ok, false);
  assert.equal(settleRunExtractionToMeta(summary('classic_win')).ok, false);
  settleRunExtractionToMeta(summary('kia'));
  assert.deepEqual(loadMetaProfile(), initial);
});

test('migrate legacy v2 access once, using actual changes including returned item identifiers', (t) => {
  const storage = localProfile(t);
  const { unlocked, ...starter } = loadMetaProfile();
  assert.equal(unlocked, false);
  const reversed = { ...starter, stash: [...starter.stash].reverse() };
  storage.setItem(metaKey, JSON.stringify(reversed));
  assert.equal(loadMetaProfile().unlocked, false);
  assert.equal(JSON.parse(storage.getItem(metaKey)!).unlocked, false);
  for (const change of [
    { extractions: 1 },
    { deepExtractions: 1 },
    { supplyPoints: 0 },
    { stash: [] },
    { upgrades: { ...starter.upgrades, safePocketTier: 1 } },
    { stash: [{ ...starter.stash[0], stashUid: 'stash_returned' }, starter.stash[1]] },
    { stash: [{ ...starter.stash[0], count: 2 }, starter.stash[1]] },
  ]) {
    const legacy = { ...starter, ...change };
    storage.setItem(metaKey, JSON.stringify(legacy));
    assert.deepEqual(loadMetaProfile(), { unlocked: true, ...legacy });
    assert.deepEqual(JSON.parse(storage.getItem(metaKey)!), { unlocked: true, ...legacy });
  }
  // An unlocked profile keeps access even when it once again matches all starter values.
  storage.setItem(metaKey, JSON.stringify({ ...starter, supplyPoints: 24 }));
  assert.equal(sellStashItem(starter.stash[0].stashUid).ok, true);
  saveMetaProfile({ ...loadMetaProfile(), stash: starter.stash });
  assert.equal(loadMetaProfile().supplyPoints, 60);
  assert.equal(loadMetaProfile().unlocked, true);
});

for (const status of ['extracted', 'deep_extracted'] as const) {
  test(`first ${status} unlocks saved credits, upgrades and starter gear without double granting`, (t) => {
    localProfile(t);
    const initial = loadMetaProfile();
    const settled = settleRunExtractionToMeta(summary(status));
    assert.equal(settled.ok, true);
    const profile = loadMetaProfile();
    assert.equal(profile.unlocked, true);
    assert.equal(profile.extractions, 1);
    assert.equal(profile.deepExtractions, status === 'deep_extracted' ? 1 : 0);
    assert.equal(profile.supplyPoints, initial.supplyPoints + drive.value);
    assert.deepEqual(profile.stash.slice(0, 2), initial.stash);
    assert.equal(profile.stash.length, 3);
    assert.equal(buyMetaUpgrade('safePocketTier').ok, true);
    const insured = loadMetaProfile();
    assert.equal(insured.upgrades.safePocketTier, 1);
    assert.equal(insured.supplyPoints, profile.supplyPoints - 50);
    settleRunExtractionToMeta(summary('classic_win'));
    assert.deepEqual(loadMetaProfile(), insured);
  });
}

test('a full warehouse keeps ownership until departure, even on cancel, reload and return', (t) => {
  localProfile(t);
  const profile = loadMetaProfile();
  const knife = { id: 'simple_knife', name: '简易小刀', durability: 3, count: 1, value: 17 };
  const stash = [{ ...knife, stashUid: 'old' },
    ...Array.from({ length: STASH_CAPACITY - 1 }, (_, i) => ({ ...spray, stashUid: String(i) }))];
  const before = { ...profile, unlocked: true, stash };
  saveMetaProfile(before);
  const run = new FpsRunController(17, undefined, undefined, { mode: 'extraction' });
  run.importStashItemToTray(stash[0]);
  assert.equal(availableStash(loadMetaProfile(), run.pendingWithdrawals).length, STASH_CAPACITY - 1);
  assert.equal(sellStashItem('old', run.pendingWithdrawals).ok, false);
  run.restart(42);
  assert.deepEqual(availableStash(loadMetaProfile(), run.pendingWithdrawals), stash);
  const uid = run.importStashItemToTray(stash[0]).uid!;
  assert.equal(run.exportItemToStash(uid).item?.value, 17);
  assert.equal(run.pendingWithdrawals.size, 0);
  assert.deepEqual(loadMetaProfile(), before);
  assert.equal(sellStashItem('old').gained, 17);
  assert.equal(sellStashItem('old').ok, false);
});

test('only the returned share is sellable, and a stale second departure cannot spend it again', (t) => {
  localProfile(t);
  const rounds = { stashUid: 'ammo', id: 'pistol_round', name: '9mm', count: 3, value: 5 };
  saveMetaProfile({ ...loadMetaProfile(), unlocked: true, stash: [rounds] });
  const run = new FpsRunController(17, undefined, undefined, { mode: 'extraction' });
  const uid = run.importStashItemToTray(rounds).uid!;
  assert.ok(run.board.split(uid));
  const single = run.board.tray.at(-1)!;
  assert.equal(run.exportItemToStash(single.uid).item?.value, 1);
  assert.equal(sellStashItem('ammo', run.pendingWithdrawals).gained, 1);
  assert.equal(sellStashItem('ammo', run.pendingWithdrawals).ok, false);
  assert.deepEqual(loadMetaProfile().stash, [{ ...rounds, count: 2, value: 4 }]);
  const stale = new Map(run.pendingWithdrawals);
  assert.ok(commitStashWithdrawals(run.pendingWithdrawals).ok);
  assert.equal(commitStashWithdrawals(stale).ok, false);
  assert.equal(loadMetaProfile().stash.length, 0);
  assert.equal(loadMetaProfile().supplyPoints, 61);
});

test('only the first pistol and knife are discounted, overflow and insured loot preserve their values', (t) => {
  localProfile(t);
  const pistol = { id: 'sls_pistol', name: '手枪', count: 1, value: 30 };
  const knife = { id: 'combat_knife', name: '小刀', count: 1, value: 21 };
  const preview = planExtractionSettlement(
    [pistol, knife, pistol, knife, drive, spray, spray],
    STASH_CAPACITY - 1,
  );
  assert.deepEqual(preview, { pointsGained: 11 + 7 + 30 + 21 + 48 + 26, stashedItems: [spray] });
  const profile = loadMetaProfile();
  profile.upgrades.safePocketTier = 2;
  saveMetaProfile({ ...profile, unlocked: true });
  const kia = { ...summary('kia'), rescuedItems: [drive, spray] };
  const rescue = settleRunExtractionToMeta(kia);
  assert.equal(rescue.profile.extractions, 0);
  assert.equal(rescue.pointsGained, 48);
  assert.deepEqual(rescue.stashedItems, [spray]);
  assert.equal(loadMetaProfile().stash.length, 3);
});

test('failed profile writes never report a withdrawal, sale, upgrade or settlement', (t) => {
  const storage = localProfile(t);
  const before = { ...loadMetaProfile(), unlocked: true };
  saveMetaProfile(before);
  storage.setItem = () => { throw new Error('quota'); };
  const uid = before.stash[0].stashUid;
  const pending = new Map([[uid, before.stash[0]]]);
  const pulled = commitStashWithdrawals(pending);
  assert.equal(pending.size, 1);
  const sold = sellStashItem(uid);
  assert.equal(sold.gained, 0);
  const settled = settleRunExtractionToMeta(summary('extracted'));
  assert.equal(settled.pointsGained, 0);
  assert.deepEqual(settled.stashedItems, []);
  for (const change of [pulled, sold, buyMetaUpgrade('packTier'), settled]) {
    assert.equal(change.ok, false);
    assert.ok(change.reason);
    assert.deepEqual(change.profile, before);
  }
  assert.deepEqual(loadMetaProfile(), before);
});
