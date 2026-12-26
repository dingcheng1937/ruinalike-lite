import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import { organizeLoot } from '../packages/modules/depth-combat/engine/field-kit.ts';
import {
  defaultMetaProfile, loadMetaProfile, saveRunResult,
} from '../packages/modules/depth-combat/components/fps/spectrum-profile.ts';
import {
  consumePrologueKit, prologueEntry, rememberUnplayedPrologue, restorePrologueKit, savePrologueKit,
} from '../packages/modules/depth-combat/components/fps/prologue-save.ts';

const key = 'ruinalike_spectrum_prologue_v1';
const meta = 'ruinalike_spectrum_meta_v2';

function localProfile(t: TestContext) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map<string, string>();
  const storage = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem(k: string, v: string) { values.set(k, v); },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  return values;
}

function run() {
  return new FpsRunController(17, undefined, undefined, { mode: 'extraction' });
}

function finishedKit() {
  const action = run();
  assert.equal(action.quickCraftStarterGear().ok, true);
  const board = action.board;
  board.placed.find(i => i.id === 'simple_knife')!.durability = 15;
  board.placed.find(i => i.id === 'arrow')!.count = 2;
  const [bow] = board.addItemToTray('crossbow');
  Object.assign(bow, { rotation: 1, durability: 5, chamber: 'bolt', loaded: 1 });
  board.addItemToTray('bolt', 2);
  const [gun] = board.addItemToTray('sls_pistol');
  gun.loaded = 2;
  board.addItemToTray('pistol_round', 3);
  organizeLoot(board);
  return board;
}

test('only a new player starts the prologue automatically, including after legacy migration', t => {
  const values = localProfile(t);
  assert.equal(prologueEntry(), 'first');
  assert.equal(values.size, 0);
  saveRunResult('C', false);
  assert.equal(prologueEntry(), undefined);
  assert.equal(loadMetaProfile().unlocked, false);
  values.clear();
  const { unlocked, ...legacy } = defaultMetaProfile();
  assert.equal(unlocked, false);
  values.set(meta, JSON.stringify({ ...legacy, extractions: 1 }));
  assert.equal(prologueEntry(), undefined);
  assert.equal(loadMetaProfile().unlocked, true);
  savePrologueKit(finishedKit());
  assert.equal(values.has(key), false);
});

test('a new player can finish classic first without losing the prologue', t => {
  localProfile(t);
  rememberUnplayedPrologue();
  saveRunResult('A', true);
  assert.equal(prologueEntry(), 'first');
  savePrologueKit(finishedKit());
  assert.equal(restorePrologueKit(run().board), true);
  assert.equal(restorePrologueKit(run().board), true);
  assert.equal(consumePrologueKit(), true);
  assert.equal(consumePrologueKit(), false);
  rememberUnplayedPrologue();
  assert.equal(prologueEntry(), undefined);
});

test('full kit replaces the starter once, survives reentry and cannot be granted by replay', t => {
  const values = localProfile(t);
  const source = finishedKit();
  const expected = source.snapshotLayout();
  const protectedId = source.tray.find(i => i.id === 'sls_pistol')!.uid;
  savePrologueKit(source, new Set([protectedId, 'stale_id']));
  assert.equal(prologueEntry(), 'pending');
  assert.equal(values.size, 1);
  source.tray.length = 0;
  savePrologueKit(source);
  const action = run();
  assert.equal(action.quickCraftStarterGear().ok, true);
  assert.ok(action.board.moveToTray(action.board.placed[0].uid).ok);
  assert.ok(action.board.history.canUndo());
  assert.ok(restorePrologueKit(action.board, action.lockedIngredients));
  assert.deepEqual([...action.lockedIngredients], [protectedId]);
  assert.deepEqual(action.board.snapshotLayout(), expected);
  assert.equal(action.board.uidCounter, source.uidCounter);
  assert.equal(action.board.history.canUndo(), false);
  assert.equal(action.board.unlockedCells.size, 12);
  assert.equal(action.startCombat().countGridAmmo('pistol_round'), 0);
  const reentry = run().board;
  assert.ok(restorePrologueKit(reentry));
  assert.deepEqual(reentry.snapshotLayout(), expected);
  consumePrologueKit();
  savePrologueKit(finishedKit());
  assert.equal(values.get(key), 'done');
  assert.equal(prologueEntry(), undefined);
  assert.equal(restorePrologueKit(run().board), false);
  assert.deepEqual(loadMetaProfile(), defaultMetaProfile());
  assert.equal(values.size, 1);
});

test('a stale UID counter cannot duplicate a carried item on the next pickup', t => {
  const values = localProfile(t);
  const source = finishedKit();
  savePrologueKit(source);
  const raw = JSON.parse(values.get(key)!);
  raw.uidCounter = 100;
  values.set(key, JSON.stringify(raw));
  const board = run().board;
  assert.ok(restorePrologueKit(board));
  const [newItem] = board.addItemToTray('scrap');
  assert.equal(newItem.uid, 'case_' + (source.uidCounter + 1));
});

test('corrupt or overlapping kits leave the regular first room intact', t => {
  const values = localProfile(t);
  savePrologueKit(finishedKit());
  const saved = values.get(key)!;
  const target = run().board;
  const initial = target.serialize();
  for (const damage of ['bad json', 'uid', 'id', 'count', 'overlap', 'withdrawal']) {
    const kit = JSON.parse(saved);
    const item = kit.placed[0];
    if (damage === 'uid') item.uid = kit.bags[0].uid;
    if (damage === 'id') item.id = 'unknown';
    if (damage === 'count') item.count = -1;
    if (damage === 'overlap') Object.assign(kit.bags[1], { x: 0, y: 0 });
    if (damage === 'withdrawal') item.origins = [{ source: 'stash', value: 10 }];
    values.set(key, damage === 'bad json' ? '{' : JSON.stringify(kit));
    assert.equal(restorePrologueKit(target), false, damage);
    assert.deepEqual(target.serialize(), initial);
    assert.equal(prologueEntry(), undefined);
  }
});

test('blocked local storage keeps the handoff and receipt in memory for this session', t => {
  localProfile(t);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, get() { throw new Error('storage unavailable'); },
  });
  const source = finishedKit();
  savePrologueKit(source);
  assert.equal(prologueEntry(), 'pending');
  const target = run().board;
  assert.ok(restorePrologueKit(target));
  assert.deepEqual(target.snapshotLayout(), source.snapshotLayout());
  consumePrologueKit();
  assert.equal(prologueEntry(), undefined);
  assert.equal(restorePrologueKit(run().board), false);
});
