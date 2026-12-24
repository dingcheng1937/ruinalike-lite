import assert from 'node:assert/strict';
import test from 'node:test';
import { SurvivalRun, waves, type Card } from '../apps/spectrum-breach/survival/run.ts';
import { ENEMY_SPECS } from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';

function start(seed = 42) {
  const run = new SurvivalRun(seed);
  run.start();
  return run;
}

function clear(run: SurvivalRun) {
  const arena = run.battle!.arena;
  for (const enemy of arena.enemies) enemy.hp = 0;
  arena.outcome = 'victory';
  run.settle();
  run.settle();
}

test('survival preserves spent rounds, health, knife and empty magazines between waves', () => {
  const run = start();
  const a = run.battle!.arena;
  a.hp = 61;
  a.knife = 35;
  for (let i = 0; i < 10; i++) a.fireWeapon(a.activeWeapon, []);
  clear(run);
  assert.equal(run.ammo('pistol_round'), 10);
  assert.equal(run.needsReload, true);
  const id = run.choices.find(
    (c) => !['rush', 'trauma', 'vitality', 'cache', 'salvage'].includes(c),
  );
  assert.ok(id);
  run.choose(id);
  run.choose(id);
  assert.equal(run.picked.length, 1);
  const next = run.battle!.arena;
  assert.equal(next.hp, 61);
  assert.equal(next.knife, 35);
  assert.deepEqual(next.ammoPools.sls_pistol, { mag: 0, magMax: 10, reserve: 17 });
  assert.equal(next.countGridAmmo('shell_round'), 10);
});

test('survival seed repeats five waves, distinct offers, caps and final settlement', () => {
  function play(seed: number) {
    const run = start(seed);
    const record = [];
    for (let wave = 1; wave <= waves.length; wave++) {
      assert.equal(run.battle!.arena.corridor?.room?.canEvacuate, false);
      if (wave === waves.length) {
        const boss = run.battle!.arena.enemies.find((e) => e.spec.elite);
        assert.ok(boss?.revealed && boss.spec.parts.includes('head'));
      }
      const enemies = run.battle!.wave.enemies.map((e) => [e.spec.id, e.distance]);
      clear(run);
      assert.equal(run.cleared, wave);
      record.push([enemies, run.choices]);
      if (wave === waves.length) break;
      assert.equal(new Set(run.choices).size, 3);
      run.choose(run.choices.includes('cache') ? 'cache' : run.choices[0]);
      assert.ok(run.ammo('pistol_round') <= 40 && run.ammo('shell_round') <= 16);
    }
    assert.equal(run.phase, 'won');
    assert.equal(run.kills, 15);
    assert.equal(run.picked.length, 4);
    assert.equal(run.battle, undefined);
    assert.equal(run.ammo('pistol_round'), 40);
    assert.equal(run.ammo('shell_round'), 16);
    return record;
  }
  assert.deepEqual(play(42), play(42));
  assert.notDeepEqual(play(42), play(17));
});

test('survival critical health guarantees first aid and excludes lethal costs, death resets cleanly', () => {
  const run = start();
  run.battle!.arena.hp = 20;
  clear(run);
  assert.equal(run.choices[0], 'trauma');
  assert.ok(!run.choices.includes('rush'));
  run.choose('rush');
  assert.equal(run.phase, 'draft');
  run.choose('trauma');
  const next = run.battle!.arena;
  assert.equal(next.hp, 65);
  next.hp = 0;
  next.outcome = 'defeated';
  run.settle();
  assert.equal(run.phase, 'lost');
  assert.equal(run.cleared, 1);
  assert.equal(run.choices.length, 0);
  const retry = start(run.seed);
  assert.equal(retry.battle!.arena.hp, 100);
  assert.deepEqual(retry.picked, []);
  assert.equal(retry.ammo('pistol_round'), 20);
});

test('survival upgrades affect the next battle without mutating shared enemy specs', () => {
  const apply = (card: Card) => {
    const run = start();
    clear(run);
    run.choices = [card];
    run.choose(card);
    return run.battle!.arena;
  };
  const base = structuredClone(ENEMY_SPECS.latcher);
  assert.equal(apply('power').enemies[0].damageTakenMult, 1.3);
  const rush = apply('rush');
  assert.equal(rush.hp, 80);
  assert.equal(rush.enemies[0].damageTakenMult, 1.55);
  assert.equal(apply('plate').enemies[0].spec.damage, Math.round(base.damage * 0.7));
  assert.equal(apply('frost').enemies[0].spec.speed, base.speed * 0.75);
  assert.equal(apply('vitality').maxHp, 125);
  assert.equal(apply('salvage').countGridAmmo('pistol_round'), 32);
  assert.equal(apply('cache').countGridAmmo('shell_round'), 15);
  assert.deepEqual(ENEMY_SPECS.latcher, base);
});
