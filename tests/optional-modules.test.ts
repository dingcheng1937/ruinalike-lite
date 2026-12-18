import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { parsePuzzleTag } from '../packages/modules/puzzle-lock/hooks.ts';
import { statusResourceHooks } from '../packages/modules/status-resource/hooks.ts';
import { createGameSession } from '../packages/core/engine/session.ts';
import { loadGameBundleFromDisk } from '../tools/walkthrough/run-walkthrough.ts';

test('puzzle locks reject missing presets and preserve code digits on repeated reads', () => {
  assert.equal(parsePuzzleTag('preset:missing'), null);
  assert.equal(parsePuzzleTag('invalid;;1;;;;A;;B;;ok;;fail'), null);
  const raw = 'keypad;;012;;;;A;;B;;ok;;fail';
  assert.equal(parsePuzzleTag(raw)?.answer, '012');
  assert.deepEqual(parsePuzzleTag(raw), parsePuzzleTag(raw));
});

test('health changes clamp, ignore negative amounts and commit before flashing', () => {
  let hp = 8;
  const flashes: number[] = [];
  const ctx: import('../packages/core/engine/module-hooks.ts').HeadlessModuleContext = {
    hasFlag: () => false, hasItem: () => false, openPuzzle: async () => false,
    addItem: () => assert.fail(), removeItem: () => assert.fail(), jumpToKnot: () => assert.fail(), addFlag: () => assert.fail(),
    getFlagNumber: () => hp, setFlag: (_: string, value) => { hp = Number(value); },
    flash: () => { flashes.push(hp); } };
  const { damage_hp, heal_hp } = statusResourceHooks.externalFunctions!;
  assert.equal(damage_hp.lookaheadSafe, false);
  assert.equal(heal_hp.lookaheadSafe, false);
  for (const amount of [-1, 5, 5]) damage_hp.handler(ctx, amount);
  assert.deepEqual(flashes, [3, 0]);
  heal_hp.handler(ctx, 150);
  assert.equal(hp, 100);
});

test('item combination consumes both herbs once and rejects missing or repeated recipes', async () => {
  const { bundle } = loadGameBundleFromDisk(path.resolve('games/rpd-prologue'));
  const session = createGameSession(bundle, { modules: [statusResourceHooks] });
  const id = 'rpd_p_comb_mixed_herb';
  await assert.rejects(session.combine('missing'), /未定义/);
  session.importStateData({ ...session.exportStateData(), inventory: { green_herb: 1, red_herb: 1 } });
  await session.combine(id);
  await assert.rejects(session.combine(id), /缺少/);
  assert.deepEqual(session.exportStateData().inventory, { mixed_herb: 1 });
});
