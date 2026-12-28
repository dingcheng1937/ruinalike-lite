import assert from 'node:assert/strict';
import test from 'node:test';
import { playBattle } from '../tools/balance/combat.ts';
import { runTrial, quantity, type Setup } from '../tools/balance/trial.ts';
import { metrics } from '../tools/balance/search.ts';
import { formatReplay } from '../tools/balance/report.ts';
import { SPECTRUM_RUN_WEAPONS } from '../packages/modules/depth-combat/engine/fps-weapons.ts';
import { FpsRunController } from '../packages/modules/depth-combat/engine/fps-run.ts';
import { ROGUELITE_ENEMY_SPECS } from '../packages/modules/depth-combat/engine/fps-arena-types.ts';

const setup: Setup = { seed: 17, strategy: 'crossbow', choice: 'trade', supply: 'fixed' };
const box = { kind: 'box' } as const;
const bow = { kind: 'weapon', id: 'crossbow', field: 'damage' } as const;
const shield = { kind: 'enemy', id: 'shield_guard', field: 'maxShield' } as const;

test('real five-room trace separates arrows, wear, resupply, drives and the actual extraction', () => {
  const t = runTrial(setup);
  assert.equal(t.status, 'extracted');
  assert.equal(t.rooms.length, 5);
  const [first, second, third] = t.rooms;
  assert.equal(first.net.arrow, 4);
  assert.equal(first.rewards?.boxCount, 4);
  assert.deepEqual(first.rewards?.trade, { count: 4, paid: 48, price: 36, forfeited: 12 });
  assert.equal(second.net.pistol_round, undefined);
  assert.equal(quantity(second.after, 'pistol_round'), 0);
  assert.equal(quantity(second.rewards!.after, 'pistol_round'), 4);
  assert.equal(third.ammo, 'piercer');
  assert.equal(third.before.gear.piercer, 4);
  assert.equal(third.net.piercer, third.shots.length);
  assert.equal(third.wear.crossbow, third.shots.length);
  assert.equal(third.shots[0].shieldLost, 110);
  assert.ok(third.shots[0].healthLost < third.shots[0].damage);
  assert.equal(third.breakMs, third.shots[0].ms);
  assert.equal(third.breakHits, 1);
  assert.equal(third.shots[0].damage, 68);
  assert.ok(
    third.shots[1].ms - third.shots[0].ms >= SPECTRUM_RUN_WEAPONS.crossbow.reloadTime * 1000,
  );
  assert.equal(t.value, 394);
  assert.equal(t.points, 188);
  assert.equal(t.stash.length, 11);
  assert.ok(t.rooms.every((r) => r.status === 'victory' && r.durationMs > 0));
  assert.ok(t.rooms.every((r) => r.rewards?.drafts.length));
  // On this loadout there are no recovered shots or free durability effects.
  for (const r of t.rooms) {
    for (const id of ['arrow', 'bolt', 'piercer'])
      assert.equal(r.net[id] ?? 0, r.shots.filter((s) => s.ammo === id).length);
    for (const id of ['bow', 'crossbow'])
      assert.equal(r.wear[id] ?? 0, r.shots.filter((s) => s.weapon === id).length);
  }
});

test('only the first offer changes, and two other real choices preserve their own opportunity costs', () => {
  const candidate = runTrial(setup, { parameter: box, value: 2 });
  const direct = runTrial({ ...setup, choice: 'direct' });
  const keep = runTrial({ ...setup, choice: 'keep' });
  assert.equal(candidate.rooms[0].rewards?.trade?.count, 2);
  assert.equal(candidate.rooms[1].rewards?.boxCount, 4);
  assert.equal(quantity(direct.rooms[0].rewards!.after, 'piercer'), 1);
  assert.equal(quantity(candidate.rooms[0].rewards!.after, 'piercer'), 2);
  assert.equal(quantity(keep.rooms[0].rewards!.after, 'piercer'), 0);
  assert.deepEqual(keep.rooms[0].rewards?.drives, ['首房奖励', '第2房路线']);
  assert.ok(keep.rooms[4].rewards!.drives.includes('首房奖励'));
  assert.ok(keep.points > direct.points);
  const second = runTrial({ ...setup, choice: 'keep', supply: 'refill' });
  assert.equal(second.rooms[1].rewards?.trade?.count, 4);
  assert.ok(second.rooms[1].rewards!.drives.includes('首房奖励'));
  assert.ok(!second.rooms[1].rewards!.drives.includes('第2房路线'));
  assert.equal(second.rooms[2].before.gear.piercer, 4);
});

test('one shot threshold is observed in battle, not predicted by nominal damage alone', () => {
  const control = runTrial(setup);
  const low = runTrial(setup, { parameter: bow, value: 35 });
  const high = runTrial(setup, { parameter: bow, value: 36 });
  const heavier = runTrial(setup, { parameter: shield, value: 171 });
  const a = low.rooms[2],
    b = high.rooms[2];
  assert.equal(a.shots[0].damage, 43);
  assert.equal(a.shots[0].shieldLost, 108);
  assert.equal(a.breakHits, 2);
  assert.equal(b.shots[0].damage, 44);
  assert.equal(b.breakHits, 1);
  assert.ok(a.breakMs! > b.breakMs!);
  assert.equal(heavier.rooms[2].breakHits, 2);
  assert.equal(SPECTRUM_RUN_WEAPONS.crossbow.damage, 56);
  assert.equal(ROGUELITE_ENEMY_SPECS.shield_guard.maxShield, 110);
  assert.deepEqual(runTrial(setup), control);
});

test('melee avoids ranged actions and an absent shield event stays absent', () => {
  const t = runTrial({ ...setup, strategy: 'melee' });
  assert.equal(t.status, 'extracted');
  assert.ok(t.rooms.every((r) => r.shots.length === 0));
  assert.equal(metrics(t).breakMs, null);
  assert.equal(metrics(t).unused, 4);
  assert.equal(metrics(t).spent, 0);
  assert.ok(metrics(t).wear! > 0);
});

test('the corridor uses action windup scale, recording each attack and reload once', () => {
  const control = runTrial(setup);
  const adjusted = runTrial(setup, {
    parameter: { kind: 'enemy', id: 'infected', field: 'windupScale' },
    value: 1.2,
  });
  const first = control.rooms[0].attacks;
  assert.equal(first.length, 1);
  assert.equal(first[0].target, 'player');
  assert.equal(first[0].windupMs, 605);
  assert.equal(adjusted.rooms[0].attacks[0].windupMs, 672);
  assert.equal(first[0].ms, adjusted.rooms[0].attacks[0].ms);
  assert.equal(control.rooms[2].reloads.length, 2);
  assert.equal(control.rooms[2].reloads[0].seconds, SPECTRUM_RUN_WEAPONS.crossbow.reloadTime);
  assert.equal(metrics(control).courtyardThreatMs, control.rooms[2].attacks[0].ms);
  assert.match(formatReplay(adjusted, control), /敌人起手/);
  assert.equal(ROGUELITE_ENEMY_SPECS.infected.windupScale, 1.08);
});

test('a death cannot contribute a zero leftover value and a time limit does not force victory', () => {
  const t = runTrial({ ...setup, choice: 'direct', supply: 'refill' });
  assert.equal(t.status, 'kia');
  assert.equal(t.rooms.length, 4);
  assert.equal(t.rooms.at(-1)?.rewards, undefined);
  assert.equal(t.rooms.at(-1)?.hp, 0);
  assert.equal(t.points, 0);
  assert.equal(t.value, 0);
  assert.deepEqual(t.stash, []);
  assert.equal(metrics(t).unused, null);
  assert.equal(metrics(t).elapsedMs, null);
  const run = new FpsRunController(17, undefined, undefined, { mode: 'extraction' });
  run.quickCraftStarterGear();
  const arena = run.startCombat();
  assert.ok(playBattle(arena, 'melee', 1, 0.05).timeout);
  assert.ok(arena.livingEnemies.length);
  assert.equal(run.completeCombat(), null);
  assert.equal(run.phase, 'combat');
});

test('first-room survival kit barter, pistol hybrid ammo accounting and ten-room deep extraction reconcile cleanly', () => {
  const directBundle = runTrial({ ...setup, choice: 'direct_bundle' });
  const tradeKit = runTrial({ ...setup, choice: 'trade_kit' });
  const r1Bundle = directBundle.rooms[0].rewards!.beforeRoute;
  const r1TradeKit = tradeKit.rooms[0].rewards!.beforeRoute;
  // Direct bundle yields sticks+string (0 scrap); trading early drive (+1 scrap) for survival kit (+1 scrap/string/sticks) yields +2 scrap.
  assert.equal(quantity(r1TradeKit, 'sticks'), quantity(r1Bundle, 'sticks'));
  assert.equal(quantity(r1TradeKit, 'string'), quantity(r1Bundle, 'string'));
  assert.equal(quantity(r1TradeKit, 'scrap') - quantity(r1Bundle, 'scrap'), 2);
  assert.deepEqual(tradeKit.rooms[0].rewards?.trade, {
    offerId: 'shop_survival_kit',
    count: 3,
    paid: 48,
    price: 48,
    forfeited: 0,
  });

  const hybrid = runTrial({ seed: 17, strategy: 'pistol_hybrid', choice: 'trade', supply: 'refill' });
  assert.equal(hybrid.status, 'extracted');
  assert.equal(hybrid.rooms.length, 5);
  // Room 4 armory route grants ammo_parts, crafted into +3 9mm rounds before Room 4 combat.
  assert.ok(hybrid.rooms[3].actions.includes('craft_pistol_ammo'));
  for (const r of hybrid.rooms) {
    assert.equal(
      r.net.pistol_round ?? 0,
      r.shots.filter((s) => s.ammo === 'pistol_round').length,
    );
  }
  assert.ok(metrics(hybrid).pistolSpent! > 0);

  const deep = runTrial({
    seed: 17,
    strategy: 'pistol_hybrid',
    choice: 'trade',
    supply: 'refill',
    depth: 10,
    meta: { packTier: 1, barterTier: 1 },
  });
  assert.equal(deep.rooms[0].rewards?.trade?.price, 32);
  assert.ok(deep.rooms.length >= 6);
  // Room 6 shield_guard scales with depthTier=1 (110 * 1.22 = 134 shield, 200 * 1.24 = 248 HP).
  const r6Guard = deep.rooms[5].enemies.find((e) => e.id === 'shield_guard');
  assert.equal(r6Guard?.shield, 134);
  assert.equal(r6Guard?.hp, 248);
  if (deep.status === 'deep_extracted') {
    assert.equal(deep.won, true);
    assert.equal(deep.rooms.length, 10);
  }

  // P0 regression: deep enemy candidate values must pass through scaleEnemyForDepth (x1.22 shield at depthTier=1)
  const deepWarden120 = runTrial(
    {
      seed: 17,
      strategy: 'pistol_hybrid',
      choice: 'trade',
      supply: 'refill',
      depth: 10,
      meta: { packTier: 1, barterTier: 1, bladeTier: 1 },
    },
    { parameter: { kind: 'enemy', id: 'warden', field: 'maxShield' }, value: 120 },
  );
  const deepWarden160 = runTrial(
    {
      seed: 17,
      strategy: 'pistol_hybrid',
      choice: 'trade',
      supply: 'refill',
      depth: 10,
      meta: { packTier: 1, barterTier: 1, bladeTier: 1 },
    },
    { parameter: { kind: 'enemy', id: 'warden', field: 'maxShield' }, value: 160 },
  );
  assert.equal(deepWarden120.rooms[4].enemies.find((e) => e.id === 'warden')?.shield, 120);
  assert.equal(deepWarden160.rooms[4].enemies.find((e) => e.id === 'warden')?.shield, 160);
  if (deepWarden120.rooms[9]) {
    assert.equal(deepWarden120.rooms[9].enemies.find((e) => e.id === 'warden')?.shield, 146);
  }
  if (deepWarden160.rooms[9]) {
    assert.equal(deepWarden160.rooms[9].enemies.find((e) => e.id === 'warden')?.shield, 195);
  }

  // Real 4-encounter prologue carryover snapshot + finite 4x4 carry bag into 5-room extraction
  const firstRun = runTrial({
    seed: 17,
    strategy: 'pistol_hybrid',
    choice: 'trade',
    supply: 'refill',
    start: 'prologue',
    finiteCarry: true,
  });
  assert.equal(firstRun.status, 'extracted');
  // Enters Room 1 already owning prologue pistol, crossbow, bow, knife, and laser sight
  for (const id of ['sls_pistol', 'crossbow', 'bow', 'simple_knife', 'laser_sight']) {
    assert.equal(quantity(firstRun.rooms[0].before, id), 1, 'missing prologue ' + id);
  }
  // Room 2 already owns pistol -> grants +4 9mm resupply without duplicating sls_pistol
  const r2After = firstRun.rooms[1].after;
  const r2PostReward = firstRun.rooms[1].rewards!.after;
  assert.equal(quantity(r2PostReward, 'sls_pistol'), 1);
  assert.equal(
    quantity(r2PostReward, 'pistol_round') - quantity(r2After, 'pistol_round'),
    4,
  );
});
