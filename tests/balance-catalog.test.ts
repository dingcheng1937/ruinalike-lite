import assert from 'node:assert/strict';
import test from 'node:test';
import { readCatalog, damageBand, shieldEstimate } from '../tools/balance/catalog.ts';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import { createFpsRunCatalog } from '../packages/modules/depth-combat/engine/fps-run-catalog.ts';
import { ROGUELITE_ENEMY_SPECS } from '../packages/modules/depth-combat/engine/fps-arena-types.ts';
import {
  SPECTRUM_RUN_WEAPONS,
  directShieldDamage,
  piercerDamage,
} from '../packages/modules/depth-combat/engine/fps-weapons.ts';

test('balance catalog includes real extraction definitions and later recipes', () => {
  const index = readCatalog();
  const base = createFpsRunCatalog();
  assert.equal(
    index.items.filter((i) => i.source === 'fps-run-catalog.ts').length,
    Object.keys(base.items).length,
  );
  assert.equal(index.items.find((i) => i.id === 'piercer')?.stack, 4);
  assert.equal(index.items.find((i) => i.id === 'crossbow')?.repair?.gain, 4);
  assert.equal(
    index.weapons.find((i) => i.id === 'crossbow')?.damage,
    SPECTRUM_RUN_WEAPONS.crossbow.damage,
  );
  assert.equal(
    index.enemies.find((i) => i.id === 'shield_guard')?.maxShield,
    ROGUELITE_ENEMY_SPECS.shield_guard.maxShield,
  );
  assert.equal(
    index.enemies.find((i) => i.id === 'infected')?.windupScale,
    ROGUELITE_ENEMY_SPECS.infected.windupScale,
  );
  assert.equal(index.recipes.find((r) => r.id === 'craft_piercer')?.count, 2);
  assert.equal(index.recipes.find((r) => r.id === 'craft_piercer')?.room, 2);
  assert.equal(new Set(index.recipes.map((r) => r.id)).size, index.recipes.length);
});

test('design estimate returns only attainable integer hit bands', () => {
  assert.deepEqual(damageBand(200, 3), { min: 67, max: 99 });
  assert.deepEqual(damageBand(100, 1), { min: 100, max: null });
  assert.equal(damageBand(3, 4), null);
  assert.throws(() => damageBand(90, 0));
  for (let hp = 1; hp <= 35; hp++)
    for (let hits = 1; hits <= 12; hits++) {
      const band = damageBand(hp, hits);
      for (let dmg = 1; dmg <= 36; dmg++) {
        assert.equal(
          !!band && dmg >= band.min && (band.max === null || dmg <= band.max),
          Math.ceil(hp / dmg) === hits,
        );
      }
    }
});

test('shield estimates respect discrete bolt and direct shield rounding without changing ordinary hits', () => {
  assert.deepEqual(shieldEstimate(110, 2), {
    perShot: 170,
    shieldBand: { min: 171, max: 340 },
    weaponBand: { min: 18, max: 35 },
  });
  assert.equal(shieldEstimate(110, 1).weaponBand?.min, 36);
  assert.equal(shieldEstimate(2, 2).weaponBand, null);
  for (let damage = 1; damage <= 120; damage++) {
    assert.equal(piercerDamage(damage), Math.round(damage * 1.22));
    assert.equal(directShieldDamage(damage, false), Math.max(1, Math.round(damage * 0.3)));
    assert.equal(directShieldDamage(damage, true), Math.round(damage * 2.5));
  }
  for (const hp of [1, 12, 110, 171, 240])
    for (const shots of [1, 2, 3, 4]) {
      const band = shieldEstimate(hp, shots).weaponBand;
      for (let d = 1; d <= 100; d++) {
        assert.equal(
          !!band && d >= band.min && (band.max === null || d <= band.max),
          Math.ceil(hp / directShieldDamage(piercerDamage(d), true)) === shots,
        );
      }
    }
});

test('the last piercer leaves an empty crossbow and preserves the run-local bolt damage', () => {
  const base = SPECTRUM_RUN_WEAPONS.crossbow;
  const damage = base.damage + 7;
  const run = new FpsRunController(17, undefined, undefined, {
    mode: 'extraction',
    weaponBases: { crossbow: { ...base, damage } },
  });
  run.board.placed = [];
  run.board.rebuildOccupancy();
  for (const id of ['crossbow', 'piercer', 'bolt']) assert.ok(run.board.autoPlaceInBoard(id).ok);
  const a = run.startCombat();
  assert.equal(a.activeWeapon.caseAmmoId, 'piercer');
  assert.equal(a.activeWeapon.damage, piercerDamage(damage));
  const wear = a.activeItem!.durability!;
  a.fireWeapon(a.activeWeapon, []);
  assert.equal(a.activeWeapon.caseAmmoId, 'bolt');
  assert.equal(a.activeWeapon.damage, damage);
  assert.equal(a.countGridAmmo('piercer'), 0);
  assert.equal(a.activeAmmo!.mag, 0);
  assert.equal(a.activeAmmo!.reserve, 1);
  assert.equal(a.completeReload(), 1);
  assert.equal(a.countGridAmmo('bolt'), 1);
  a.fireWeapon(a.activeWeapon, []);
  assert.equal(a.countGridAmmo('bolt'), 0);
  assert.equal(a.activeItem!.durability, wear - 2);
  assert.equal(a.canReload(), false);
  assert.equal(SPECTRUM_RUN_WEAPONS.crossbow.damage, base.damage);
});

test('a run-local weapon base survives board resync with no leak to default or classic runs', () => {
  const base = SPECTRUM_RUN_WEAPONS.bow;
  const weaponBases = { bow: { ...base, damage: base.damage + 7 } };
  const changed = new FpsRunController(17, undefined, undefined, {
    mode: 'extraction',
    weaponBases,
  });
  const control = new FpsRunController(17, undefined, undefined, { mode: 'extraction' });
  for (const run of [changed, control]) assert.ok(run.quickCraftStarterGear().ok);
  const a = changed.startCombat(),
    b = control.startCombat();
  assert.deepEqual(
    a.slots.map((s) => s.key),
    b.slots.map((s) => s.key),
  );
  for (let n = 0; n < 3; n++) {
    a.syncFromBoard();
    b.syncFromBoard();
    assert.equal(a.activeSpecs.bow.damage, b.activeSpecs.bow.damage + 7);
    assert.equal(b.activeSpecs.bow.damage, base.damage);
    assert.deepEqual(a.activeSpecs.sls_pistol, b.activeSpecs.sls_pistol);
  }
  const classic = new FpsRunController(17).startCombat();
  assert.equal(classic.activeSpecs.bow.damage, base.damage);
  changed.restart();
  assert.ok(changed.quickCraftStarterGear().ok);
  assert.equal(changed.startCombat().activeSpecs.bow.damage, base.damage);
});
