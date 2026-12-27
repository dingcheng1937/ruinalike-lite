import test from 'node:test';
import assert from 'node:assert/strict';
import { experimentSchema, type Study } from '../tools/balance/config.ts';
import {
  compare,
  select,
  runExperiment,
  type Observation,
  type Metrics,
} from '../tools/balance/search.ts';
import { formatReport } from '../tools/balance/report.ts';

const box: Study = {
  id: 'box',
  label: '测试破甲盒',
  parameter: { kind: 'box' },
  values: [3, 2],
  choices: ['trade'],
  goal: { metric: 'unused', range: [0, 2] },
  guards: [{ metric: 'damage', direction: 'increase', tolerance: 0 }],
};
const base = {
  search: [17, 8],
  verify: [42, 91],
  strategies: ['crossbow'],
  supplies: ['fixed'],
  studies: [box],
};
const measurements: Metrics = {
  unused: 4,
  spent: 0,
  damage: 10,
  breakMs: 250,
  breakHits: 1,
  courtyardMs: 12000,
  elapsedMs: 80000,
  value: 300,
  points: 100,
  hp: 90,
  wear: 32,
  emergency: 0,
  attacks: 10,
  courtyardThreatMs: 2000,
  followupMs: 2150,
  pistolSpent: 0,
  forfeited: 0,
};
function obs(
  seed: number,
  changes: Partial<Metrics> = {},
  strategy: 'crossbow' | 'melee' = 'crossbow',
): Observation {
  return {
    setup: { seed, strategy, choice: 'trade', supply: 'fixed' },
    status: 'extracted',
    exposed: true,
    metrics: { ...measurements, ...changes },
  };
}

test('experiment configs bound the grid, separate seeds and reject unrelated / unknown properties', () => {
  const valid = experimentSchema.parse({
    ...base,
    studies: [{ ...box, values: { from: 1, to: 3, step: 1 } }],
  });
  assert.deepEqual(valid.studies[0].values, [1, 2, 3]);
  const auto = experimentSchema.parse({
    ...base,
    studies: [
      {
        ...box,
        parameter: { kind: 'weapon', id: 'crossbow', field: 'damage' },
        values: 'breakpoint',
        goal: { metric: 'breakHits', range: [1, 1] },
      },
      {
        ...box,
        id: 'shield',
        parameter: { kind: 'enemy', id: 'shield_guard', field: 'maxShield' },
        values: 'breakpoint',
        goal: { metric: 'breakHits', range: [2, 2] },
      },
      {
        ...box,
        id: 'lower',
        parameter: { kind: 'weapon', id: 'crossbow', field: 'damage' },
        values: 'breakpoint',
        goal: { metric: 'breakHits', range: [2, 2] },
      },
      {
        ...box,
        id: 'approach',
        parameter: { kind: 'enemy', id: 'infected', field: 'windupScale' },
        values: { from: 1, to: 1.2, step: 0.1 },
      },
    ],
  });
  assert.deepEqual(
    auto.studies.map((s) => s.values),
    [
      [35, 36],
      [170, 171, 172],
      [35, 36],
      [1, 1.1, 1.2],
    ],
  );
  for (const invalid of [
    { ...base, search: [17, 17] },
    { ...base, verify: [8, 9] },
    { ...base, studies: [box, box] },
    { ...base, apply: true },
    { ...base, strategies: [] },
    { ...base, search: [0] },
    ...[
      { values: [0, 1] },
      { values: [1.5] },
      { values: [5] },
      { values: 'breakpoint' },
      { values: { from: 1, to: 100, step: 1 } },
      { values: { from: 1, to: 3, step: 0 } },
      { values: [2, 2] },
      { choices: ['direct'] },
      { goal: { metric: 'value', range: [2, 1] } },
      { parameter: { kind: 'enemy', id: 'unknown', field: 'maxHp' } },
      { parameter: { kind: 'enemy', id: 'infected', field: 'maxShield' } },
      { parameter: { kind: 'enemy', id: 'infected', field: 'windupMs' } },
      { parameter: { kind: 'weapon', id: 'bow', field: 'reloadTime' } },
      { parameter: { kind: 'weapon', id: 'crossbow', field: 'unknown' } },
    ].map((change) => ({ ...base, studies: [{ ...box, ...change }] })),
  ])
    assert.equal(experimentSchema.safeParse(invalid).success, false, JSON.stringify(invalid));

  const p3 = experimentSchema.parse({
    ...base,
    strategies: ['crossbow', 'pistol_hybrid', 'melee'],
    choices: ['direct', 'direct_bundle', 'trade', 'trade_kit', 'keep'],
    depth: 10,
    meta: { packTier: 1, barterTier: 1 },
    studies: [
      {
        id: 'kit-price',
        label: '首房修补捆要价复核',
        parameter: { kind: 'shop_price', offerId: 'shop_survival_kit' },
        values: [44, 48],
        choices: ['trade_kit'],
      },
      {
        id: 'pistol-dmg',
        label: '银鹰手枪伤害对照',
        parameter: { kind: 'weapon', id: 'sls_pistol', field: 'damage' },
        values: [26, 28],
        choices: ['trade', 'keep'],
      },
    ],
  });
  assert.equal(p3.depth, 10);
  assert.equal(p3.meta?.packTier, 1);
  assert.equal(
    experimentSchema.safeParse({
      ...base,
      studies: [
        {
          id: 'unlisted-choice',
          label: '未声明选择',
          parameter: { kind: 'shop_price', offerId: 'shop_survival_kit' },
          values: [48],
          choices: ['trade_kit'],
        },
      ],
    }).success,
    false,
  );
});

test('evaluate every paired constraint, prefer unchanged or closest feasible value', () => {
  const ref = [obs(8), obs(17)];
  const good = compare(box, ref, [obs(17, { unused: 2 }), obs(8, { unused: 1 })]);
  const bad = compare(box, ref, [
    obs(8, { unused: 1, damage: 9 }),
    obs(17, { unused: 1, damage: 11 }),
  ]);
  assert.equal(good.eligible, true);
  assert.equal(good.referenceGap, 2);
  const spectator = { ...obs(9, { unused: 17 }), exposed: false };
  const paired = compare(
    box,
    [...ref, spectator],
    [spectator, obs(17, { unused: 2 }), obs(8, { unused: 1 })],
  );
  assert.equal(paired.pairs, 2);
  assert.equal(paired.targetMean, 1.5);
  assert.equal(paired.referenceMean, 4);
  assert.equal(bad.gap, 0);
  assert.equal(bad.eligible, false, 'opposite changes must not cancel out in a mean');
  assert.equal(bad.findings[0].key, '17/crossbow/trade/fixed');
  assert.equal(
    select(4, [
      { value: 4, check: bad },
      { value: 2, check: good },
      { value: 3, check: good },
    ]),
    3,
  );
  assert.equal(
    select(4, [
      { value: 2, check: good },
      { value: 4, check: good },
    ]),
    4,
  );
  assert.equal(select(4, [{ value: 3, check: bad }]), undefined);
  assert.throws(() => compare(box, ref, [obs(8), obs(8)]), /重复/);
  assert.throws(() => compare(box, ref, [obs(8)]), /配对/);
  assert.throws(() => compare(box, ref, [obs(8), obs(9)]), /缺失/);
});

test('missing goals, lost events, unavailable exposures, timeouts, deaths and duplicate seed evidence fail closed', () => {
  const ref = [obs(8), obs(17), obs(42)];
  const ok = ref.map((x) => obs(x.setup.seed, { unused: 1 }));
  const verify = (change: Partial<Observation>) =>
    compare(box, ref, [ok[0], ok[1], { ...ok[2], ...change }]);
  assert.equal(verify({ status: 'kia' }).eligible, false);
  assert.equal(verify({ status: 'timeout' }).eligible, false);
  assert.equal(verify({ metrics: { ...measurements, unused: null } }).eligible, false);
  assert.equal(verify({ exposed: false }).eligible, false);
  const hidden = ref.map((x) => ({ ...x, exposed: false }));
  assert.equal(compare(box, hidden, hidden).eligible, false);
  assert.equal(compare({ ...box, goal: undefined }, ref, ok).eligible, false);
  assert.equal(
    compare(
      box,
      [obs(8), obs(8, {}, 'melee')],
      [obs(8, { unused: 1 }), obs(8, { unused: 1 }, 'melee')],
    ).eligible,
    false,
  );
});

test('a regression in one strategy remains visible when another improves', () => {
  const ref = [obs(8, { unused: 4 }), obs(17, { unused: 2 }, 'melee')];
  const next = [obs(8, { unused: 1 }), obs(17, { unused: 3 }, 'melee')];
  const score = compare(box, ref, next);
  assert.equal(score.eligible, false);
  assert.ok(score.reasons.some((r) => r.includes('冲突')));
});

test('actual search locks one shield candidate before holdout, a changed constraint can veto it', () => {
  const study: Study = {
    ...box,
    id: 'shield',
    label: '两箭破盾',
    parameter: { kind: 'enemy', id: 'shield_guard', field: 'maxShield' },
    values: [171, 180],
    goal: { metric: 'breakHits', range: [2, 2] },
    guards: [],
  };
  const run = runExperiment(
    experimentSchema.parse({
      ...base,
      supplies: ['fixed', 'refill'],
      studies: [study, { ...study, id: 'strict', guards: box.guards }],
    }),
  );
  const [loose, strict] = run.studies;
  assert.equal(loose.selected, 171);
  assert.equal(loose.decision.state, 'review');
  assert.equal(strict.selected, 171);
  assert.equal(strict.decision.state, 'abstain');
  assert.ok(strict.verify?.check.findings.some((f) => f.key.includes('42/')));
  const checked = run.details.filter((d) => d.phase === 'verify');
  assert.ok(
    checked.every(
      (d) => d.trial.variant?.value === 171 && base.verify.includes(d.trial.setup.seed),
    ),
  );
  assert.ok(
    run.details
      .filter((d) => d.phase === 'search')
      .every((d) => base.search.includes(d.trial.setup.seed)),
  );
  const report = formatReport(run);
  assert.match(report, /复核未通过/);
  assert.match(report, /正式数值未变/);
  assert.match(report, /42\/crossbow\/trade\/fixed/);
  assert.match(report, /入场刀耐久/);
  assert.match(report, /目标改善 .* 受伤变化 .* 耗矢变化 .* 刀耗变化 .* 起手变化/);
  assert.match(report, /#17 · 弓弩优先 · 直接拿矢 · 补给 .* 阵亡 .* 18 \| 固定 · 安全撤离 \| 36 /);
});
