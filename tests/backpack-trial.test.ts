import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseBackpack, type BackpackConfig } from '../tools/balance/backpack/config.ts';
import { readReference } from '../tools/balance/backpack/reference.ts';
import { formatBackpack } from '../tools/balance/backpack/report.ts';
import { auditTrials } from '../tools/balance/backpack/audit.ts';
import { courtyard, runBackpack } from '../tools/balance/backpack/study.ts';
import { metrics } from '../tools/balance/search.ts';
import { quantity, runTrial, type Setup } from '../tools/balance/trial.ts';

const ref = readReference();
const input = JSON.parse(
  readFileSync(new URL('../tools/balance/backpack/pilot.json', import.meta.url), 'utf8'),
);
const cfg = parseBackpack(input, ref);
const shot: Setup = { seed: 17, choice: 'trade', strategy: 'crossbow', supply: 'fixed' };

function fixture(
  id: string,
  changes: Record<string, unknown> = {},
  root: Record<string, unknown> = {},
): BackpackConfig {
  const study = cfg.cases.find((c) => c.id === id)!;
  return parseBackpack(
    {
      ...cfg,
      search: [17, 8],
      verify: [9, 31],
      strategies: ['crossbow'],
      cases: [
        { ...study, ...(study.mode === 'orientation' ? { replicate: undefined } : {}), ...changes },
      ],
      ...root,
    },
    ref,
  );
}

test('backpack cases reject invalid controls, layout, references, routes, seed leakage and ambiguous replay', () => {
  assert.deepEqual(
    cfg.cases.map((x) => x.id),
    ['iron', 'aim', 'space', 'reserve'],
  );
  assert.throws(() => fixture('aim', { references: ['typo'] }), /未知参考物品/);
  assert.throws(() => fixture('iron', { options: ['piercer', 'knife'] }), /修刀/);
  assert.throws(() => fixture('aim', { options: ['aligned', 'miss'] }), /空格/);
  assert.throws(() => fixture('aim', { choice: 'direct' }));
  assert.throws(() => fixture('aim', { goal: { metric: 'damage', range: [3, 1] } }), /颠倒/);
  assert.throws(() => fixture('aim', { replicate: { option: 'aligned', seeds: [9, 41] } }), /复测/);
  assert.throws(() => fixture('space', {}, { verify: [8, 17] }), /独立/);
  assert.throws(() => fixture('iron', {}, { route: [] }), /路线/);
  for (const layout of [
    { bolt: [1, 3, 0] },
    { crossbow: [9, 9, 0] },
    { offRotation: 3 },
    { speed_loader: [2, 2, 0] },
    { durable_grip: [1, 2, 3] },
    { simple_knife: [0, 2, 4] },
    { not_an_item: [1, 2, 2] },
  ]) {
    assert.throws(() => fixture('aim', {}, { layout: { ...cfg.layout, ...layout } }));
  }
  assert.throws(() => runBackpack(cfg, shot), /复跑/);
  assert.throws(() => runBackpack(fixture('iron'), shot), /复跑/);
  assert.throws(() => runBackpack(fixture('aim'), { ...shot, supply: 'refill' }), /复跑/);
  assert.throws(
    () =>
      runTrial(
        shot,
        { parameter: { kind: 'box' }, value: 2 },
        { option: 'miss', layout: cfg.layout },
      ),
    /叠加/,
  );
});

test('real second-room recipes debit the same sticks but different scrap, track partial repairs and retain losses', () => {
  const setup: Setup = { ...shot, choice: 'direct' };
  const result = runBackpack(fixture('iron'), setup);
  const [ordinary, piercer, bow] = result.studies[0].search.map((g) => g.trials[0]);
  assert.deepEqual(ordinary.rooms[0], piercer.rooms[0]);
  const before = ordinary.rooms[0].rewards!.after;
  const base = ordinary.rooms[1].before;
  const extra = piercer.rooms[1].before;
  for (const inv of [base, extra])
    assert.equal(quantity(before, 'sticks') - quantity(inv, 'sticks'), 1);
  assert.equal(quantity(base, 'scrap') - quantity(extra, 'scrap'), 1);
  assert.deepEqual(
    [base.gear.bolt, base.gear.piercer, extra.gear.bolt ?? 0, extra.gear.piercer],
    [3, 1, 0, 3],
  );
  assert.deepEqual(bow.rooms[3].pack!.repairs, [
    { id: 'crossbow', material: 'scrap', gain: 1, capacity: 4 },
  ]);
  assert.equal(piercer.status, 'kia');
  assert.equal(piercer.points, 0);
  assert.deepEqual(piercer.stash, []);
  assert.equal(metrics(piercer).unused, null);
  assert.equal(courtyard(ordinary).reason, '当前弹种耗尽');
  assert.equal(metrics(ordinary).followupMs, null);
  const plain = runTrial(setup);
  const stripped = structuredClone(ordinary);
  for (const room of stripped.rooms) delete room.pack;
  assert.deepEqual(stripped, plain);
  assert.equal(plain.rooms[2].pack, undefined);
});

test('one star changes actual reload and shot timestamps, missing orientation is legal and the old trial is isolated', () => {
  const aim = fixture('aim');
  const original = runTrial(shot);
  const result = runBackpack(aim, shot);
  const [miss, once, on] = result.studies[0].search.map((g) => g.trials[0]);
  const mid = miss.rooms[2],
    active = on.rooms[2];
  assert.deepEqual(miss.rooms.slice(0, 2), on.rooms.slice(0, 2));
  assert.deepEqual(mid.before, active.before);
  assert.deepEqual(mid.enemies, active.enemies);
  const layouts = [mid, active].map((r) => r.pack!.layout!);
  assert.deepEqual(
    layouts.map((l) => l.positions.filter((p) => p.id !== 'speed_loader'))[0],
    layouts[1].positions.filter((p) => p.id !== 'speed_loader'),
  );
  assert.deepEqual(
    layouts.map((l) => [l.loader, l.reloadSec, l.herb, l.conflict]),
    [
      [false, 1.8, true, false],
      [true, 1.296, true, false],
    ],
  );
  assert.deepEqual(
    once.rooms.slice(2).map((r) => r.pack!.layout!.loader),
    [true, false, false],
  );
  assert.deepEqual(
    on.rooms.slice(2).map((r) => r.pack!.layout!.loader),
    [true, true, true],
  );
  assert.deepEqual([mid.pack!.trace.reloaded[0], active.pack!.trace.reloaded[0]], [2150, 1633]);
  assert.deepEqual(mid.pack!.trace.canceled, [3300]);
  assert.deepEqual(
    [courtyard(miss).shots, courtyard(on).shots],
    [
      [250, 2450],
      [250, 1900],
    ],
  );
  assert.deepEqual([courtyard(miss).followupMs, courtyard(on).followupMs], [2200, 1650]);
  assert.ok(courtyard(on).secondHit && courtyard(on).ahead && courtyard(miss).ahead);
  assert.equal(mid.damage, active.damage);
  assert.ok(metrics(on).damage! > metrics(miss).damage!);
  assert.deepEqual(runTrial(shot), original);
  assert.deepEqual(runBackpack(aim, shot), result);
  const md = formatBackpack(result, ref);
  assert.match(md, /单局复跑/);
  assert.match(md, /取消 ms/);
  assert.match(md, /1\.296/);
  assert.doesNotMatch(md, /undefined|NaN/);
});

test('receipt checks detect mismatched ammo, crafting output, repairs and consumption from storage', () => {
  const sample = runTrial(shot, undefined, { layout: cfg.layout, option: 'loader' });
  const totals = auditTrials([sample]);
  assert.equal(totals.ammo, totals.shots);
  assert.equal(totals.rooms, 5);
  assert.equal(totals.crafts, 4);
  const invalid = () => structuredClone(sample);
  const ammo = invalid();
  ammo.rooms[2].after.gear.piercer++;
  assert.throws(() => auditTrials([ammo]), /弹药/);
  const craft = invalid();
  craft.rooms[2].before.gear.speed_loader++;
  assert.throws(() => auditTrials([craft]), /产物/);
  const repair = invalid();
  repair.rooms[2].pack!.repairs[0].gain--;
  assert.throws(() => auditTrials([repair]), /修理/);
  const herb = invalid();
  delete herb.rooms[2].after.store.green_herb;
  herb.rooms[2].pack!.trace.healed = 35;
  assert.throws(() => auditTrials([herb]), /绿草/);
});

test('real gear and storage remain separate, a spent stack frees a slot and no conflict supplies no evidence', () => {
  const [herb, loader] = runBackpack(fixture('space'), shot).studies[0].search.map(
    (g) => g.trials[0],
  );
  const [a, b] = [herb, loader].map((t) => t.rooms[2]);
  assert.deepEqual(a.actions, b.actions);
  for (const r of [a, b]) {
    assert.equal(r.pack!.layout!.freeCells, 0);
    assert.ok(r.pack!.layout!.conflict && r.pack!.layout!.grip);
    assert.equal(quantity(r.before, 'speed_loader'), 1);
    assert.equal(quantity(r.before, 'green_herb'), 1);
    assert.equal(quantity(r.before, 'gunsmith_kit'), 0);
    assert.equal(quantity(r.before, 'durable_grip'), 1);
  }
  assert.equal(a.before.gear.green_herb, 1);
  assert.equal(a.before.store.speed_loader, 1);
  assert.equal(b.before.gear.speed_loader, 1);
  assert.equal(b.before.store.green_herb, 1);
  const last = loader.rooms[4].pack!.layout!;
  assert.ok(last.herb && last.loader && !last.conflict);
  const free = runBackpack(fixture('space', { choice: 'keep' })).studies[0];
  assert.equal(free.decision.state, 'abstain');
  for (const g of free.search) {
    assert.equal(g.check.exposed, 0);
    assert.equal(g.check.pairs, 0);
    assert.ok(
      g.trials.every((t) => t.rooms[2].pack!.layout!.herb && t.rooms[2].pack!.layout!.loader),
    );
  }
});

test('a paired pilot locks only the first qualifying option, rejects a holdout regression and never reselects', () => {
  const veto = runBackpack(fixture('aim'));
  const s = veto.studies[0];
  assert.equal(s.selected, 'courtyard');
  assert.deepEqual(
    s.verify.map((g) => g.option),
    ['miss', 'courtyard'],
  );
  assert.equal(s.decision.state, 'abstain');
  assert.ok(s.verify[1].check.findings.some((f) => f.key === '9/crossbow/trade/fixed'));
  assert.match(formatBackpack(veto, ref), /复核未通过/);
  const passed = runBackpack(fixture('aim', {}, { verify: [31, 57] })).studies[0];
  assert.equal(passed.decision.state, 'review');
  assert.match(passed.decision.note, /待人工确认/);
  const keep = runBackpack(fixture('aim', { goal: { metric: 'followupMs', range: [0, 2300] } }))
    .studies[0];
  assert.equal(keep.decision.state, 'keep');
  assert.deepEqual(
    keep.verify.map((g) => g.option),
    ['miss'],
  );
});

test('a two-shot policy preserves real bolts without inventing a second shot or dropping its survival constraint', () => {
  const row = runBackpack(fixture('reserve', {}, { search: [9, 17], verify: [42, 91, 106] }))
    .studies[0];
  assert.equal(row.selected, 'courtyard');
  const regular = runBackpack(fixture('aim'), { ...shot, seed: 9 }).studies[0].search[1].trials[0];
  const stopped = row.search[1].trials[0];
  assert.ok(courtyard(regular).thirdHit);
  assert.equal(courtyard(stopped).thirdHit, null);
  assert.deepEqual(stopped.rooms[2].shots, regular.rooms[2].shots.slice(0, 2));
  assert.deepEqual(
    [stopped.rooms[3].before.gear.piercer, regular.rooms[3].before.gear.piercer],
    [2, 1],
  );
  assert.deepEqual(
    [stopped, regular].map(
      (t) => t.rooms[3].before.condition.find((i) => i.id === 'simple_knife')?.durability,
    ),
    [36, 22],
  );
  const [control, candidate] = row.verify;
  assert.equal(courtyard(control.trials[0]).followupMs, null);
  assert.equal(courtyard(candidate.trials[0]).followupMs, 1650);
  assert.equal(candidate.check.pairs, 2);
  assert.ok(candidate.check.findings.some((f) => f.key === '42/crossbow/trade/fixed'));
  assert.equal(row.decision.state, 'abstain');
});

test('melee has no second arrow, a fixed repeat cannot enter screening, and replay is diagnostic only', () => {
  const config = fixture(
    'aim',
    { replicate: { option: 'aligned', seeds: [57, 73] } },
    { strategies: ['melee'] },
  );
  const result = runBackpack(config);
  const row = result.studies[0];
  assert.equal(result.total, 10);
  assert.equal(row.selected, undefined);
  assert.equal(row.verify.length, 0);
  assert.equal(row.search[0].check.pairs, 0);
  assert.equal(row.search[1].check.targetMean, null);
  assert.equal(row.replicate[1].check.exposed, 2);
  const md = formatBackpack(result, ref, '--config sample.json');
  assert.match(md, /近战策略未用弩/);
  assert.match(md, /固定复测/);
  assert.match(md, /--config sample.json --case aim/);
  assert.doesNotMatch(md, /undefined|NaN/);
  const replay = runBackpack(config, { ...shot, strategy: 'melee' });
  assert.equal(replay.total, 3);
  assert.equal(replay.studies[0].replicate.length, 0);
  assert.equal(replay.studies[0].decision.state, 'diagnostic');
});
