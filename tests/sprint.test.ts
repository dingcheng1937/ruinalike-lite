import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Run } from '../games/rpd-last-roll/sprint/run.ts';
import { Kit } from '../games/rpd-last-roll/sprint/kit.ts';
import { catalog, waves, readGame } from '../tools/release/sprint-kit.ts';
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
    b.advance(10000);
    assert.equal(b.hp, id === 'shield' ? 75 : 50);
    assert.equal(b.guns[0].cooldown, id === 'shield' ? 1500 : 1200);
    k.board.moveToTray(uid);
    assert.equal(weapons(k.board)[0].cooldown, 1500);
    assert.equal(fight().absorb(25), false);
  }
});

test('unspent shield, medication, ammunition and layout persist across fights; retry starts clean', () => {
  const r = new Run(catalog, waves, 17);
  const initial = r.board.serialize();
  function fight(b: Run['fight']) {
    b.toggle()
    while(!b.outcome && b.time<30000){
      const foe=b.living.find(e=>e.spec.ranged)??b.living[0]
      const down=b.executionTarget()
      if(down)b.execute(down)
      else b.target(b.guns[0].uid,foe.uid,foe.hp>20?'legs':'body')
      b.advance(50)
    }
  }
  const first = r.fight;
  fight(first);
  r.finish(first);
  r.finish(first);
  assert.equal(r.reports.length, 1);
  r.take(0);
  r.take(1);
  assert.equal(r.load.ammo.pistol, 12);
  assert.equal(r.begin('shield'), '');
  assert.ok(r.commit(0, 0));
  const uid = r.board.placed.find((i) => i.id === 'shield')!.uid;
  r.board.moveToTray(uid);
  r.heal();
  r.heal();
  r.start();
  const second = r.fight;
  assert.equal(second.shields.length, 0);
  fight(second);
  r.finish(second);
  assert.equal(r.count('green_herb'), 0);
  assert.equal(r.reports[1].meds, 1);
  assert.equal(r.reports[1].blocks, 0);
  r.take(1);
  assert.ok(r.board.placeFromTray(uid, 0, 0, 0).ok);
  r.start();
  const third = r.fight;
  assert.equal(third.shields[0].uid, uid);
  assert.equal(third.hp, 50);
  assert.equal(third.ammo.pistol, 13);
  third.toggle();
  third.advance(3000); // Let the first axe consume the carried shield before firing.
  third.toggle();
  fight(third);
  r.finish(third);
  assert.equal(r.count('shield'), 0);
  assert.equal(r.reports[2].blocks, 1);
  assert.equal(r.phase, 'end');
  const again = new Run(catalog, waves, 17);
  assert.deepEqual(again.stages, r.stages);
  assert.deepEqual(again.board.serialize(), initial);
  assert.equal(again.load.hp, 100);
});

test('full case: both ends below row two match preview, tray and unsupported cells are inert', () => {
  assert.equal(catalog.config.beltRows, undefined);
  const r = new Run(
    {
      ...catalog,
      config: { ...catalog.config, rows: 4, beltRows: 4, initialUnlockedRect: [0, 0, 7, 4] },
    },
    waves,
    17,
    true,
  );
  assert.equal(r.begin('speed_loader'), '');
  assert.ok(r.commit(0, 0));
  const b = r.board;
  const item = (id: string) => b.placed.find((i) => i.id === id)!;
  const move = (id: string, x: number, y: number) =>
    assert.ok(b.moveOnBoard(item(id).uid, x, y, 0).ok);
  const gun = item('sls_pistol');
  const mod = item('speed_loader');
  const preview = () => r.guns.find((g) => g.uid === gun.uid);
  assert.equal(preview()?.cooldown, 1200);
  move(gun.id, 1, 2);
  assert.equal(preview()?.cooldown, 1500);
  move(mod.id, 0, 2);
  move('combat_knife', 6, 2);
  assert.ok(b.autoPlaceInBoard('shield').ok);
  move('shield', 5, 2);
  const fight = () => new BeltFight(r.stage, b, r.load);
  const f = fight();
  assert.deepEqual(
    f.guns,
    r.guns.map((g) => ({ ...g, waiting: true })),
  );
  assert.equal(f.shields.length, 1);
  assert.equal(f.supplies.length, 1);
  assert.ok(f.absorb(25));
  assert.equal(f.shields.length, 0);
  f.hold(gun.uid);
  f.aim('E1', 'body');
  f.toggle();
  f.advance(1190);
  assert.equal(f.ammo.pistol, 16);
  f.advance(10);
  assert.equal(f.ammo.pistol, 15);
  b.unlockedCells.delete('1,3');
  assert.equal(preview(), undefined);
  assert.equal(b.beltLinks().length, 0);
  b.unlockedCells.add('1,3');
  b.unlockedCells.delete('0,2');
  assert.equal(preview()?.cooldown, 1500);
  b.unlockedCells.add('0,2');
  for (const i of [mod, item('shield'), item('green_herb')]) assert.ok(b.moveToTray(i.uid).ok);
  assert.equal(preview()?.cooldown, 1500);
  assert.equal(fight().shields.length, 0);
  assert.equal(fight().supplies.length, 0);
  assert.ok(b.placeFromTray(mod.uid, 0, 2, 0).ok);
  assert.ok(b.moveToTray(gun.uid).ok);
  assert.equal(preview(), undefined);
  assert.equal(
    fight().guns.some((g) => g.uid === gun.uid),
    false,
  );
  assert.equal(b.beltLinks().length, 0);
});

test('mixed fight: same commands at fixed ticks survive pause and different frame sizes', () => {
  function play(frame: number) {
    const r = new Run(catalog, waves, 17, true);
    r.start();
    const f = r.fight;
    f.toggle();
    function until(t: number) {
      while (f.time < t && !f.outcome) f.advance(Math.min(frame, t - f.time - f.carry));
    }
    f.mode(f.guns[0]);
    f.target(f.guns[0].uid,'E1','body')
    until(1430);
    f.toggle();
    f.advance(5000);
    assert.equal(f.time, 1430);
    f.toggle();
    f.target(f.guns[0].uid,'E2','hand',true)
    until(1860);
    assert.equal(f.interrupts, 1);
    assert.equal(f.guns[0].intercept, undefined);
    until(12000);
    return [f.hp, f.ammo, f.strikes, f.foes];
  }
  assert.deepEqual(play(6.25), play(50));
});
