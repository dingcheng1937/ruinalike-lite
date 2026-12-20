import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Kit } from '../games/rpd-last-roll/sprint/kit.ts';
import { catalog, readGame } from '../tools/release/sprint-kit.ts';
import { BeltFight, trialLoad, weapons } from '../packages/modules/depth-combat/engine/belt.ts';
import { DepthCombatCatalogSchema } from '../packages/schema/combat.ts';

test('craft is atomic on cancellation, overlap and full case', () => {
  const k = new Kit(catalog);
  k.board.autoPlaceInBoard('core');
  const before = k.board.serialize();
  assert.equal(k.begin('shield'), '');
  assert.equal(k.commit(1, 0), false);
  k.cancel();
  assert.deepEqual(k.board.serialize(), before);
  while (k.board.autoPlaceInBoard('green_herb').ok) {
    /* fill */
  }
  const full = k.board.serialize();
  assert.match(k.begin('shield'), /空间不足/);
  assert.deepEqual(k.board.serialize(), full);
});
test('guard blocks only one heavy hit and loader needs an aligned belt star', () => {
  const enc = DepthCombatCatalogSchema.parse(readGame('combat')).encounters.enc_power;
  for (const id of ['shield', 'speed_loader']) {
    const k = new Kit(catalog);
    k.board.autoPlaceInBoard('core');
    assert.equal(k.begin(id), '');
    assert.ok(k.commit(0, 0));
    assert.equal(k.count('core'), 0);
    const uid = k.board.placed.at(-1)!.uid;
    const fight = () =>
      new BeltFight(enc, k.board, {
        ...trialLoad(
          { ...catalog, trials: [{ bonus: 0, label: 'test', layout: catalog.initialLoadout }] },
          0,
        ),
        guard: { itemId: 'shield', threshold: 25 },
      });
    const b = fight();
    assert.equal(b.absorb(15), false);
    b.toggle();
    b.advance(6000);
    assert.equal(b.hp, id === 'shield' ? 75 : 50);
    assert.equal(b.guns[0].cooldown, id === 'shield' ? 1500 : 1200);
    k.board.moveToTray(uid);
    assert.equal(weapons(k.board)[0].cooldown, 1500);
    assert.equal(fight().absorb(25), false);
  }
});
