import { METRICS, sourceValue, type Experiment, type Metric, type Study } from './config.ts';
import { quantity, runTrial, type Setup, type Trial } from './trial.ts';

export type Metrics = Record<Metric, number | null>;
export type Observation = {
  setup: Setup;
  status: Trial['status'];
  metrics: Metrics;
  exposed: boolean;
};
export const keyOf = (s: Setup) => {
  const parts: (string | number)[] = [s.seed, s.strategy, s.choice, s.supply];
  if (s.start === 'prologue') parts.push('prologue');
  if (s.finiteCarry) parts.push('fc16');
  if (s.depth === 10) parts.push('d10');
  return parts.join('/');
};

export function metrics(t: Trial): Metrics {
  const mid = t.rooms[2];
  const bolts = mid?.shots.filter((s) => s.weapon === 'crossbow');
  const sum = (f: (r: Trial['rooms'][number]) => number) => t.rooms.reduce((n, r) => n + f(r), 0);
  return {
    unused: t.won ? quantity(t.end, 'piercer') : null,
    spent: sum((r) => r.net.piercer ?? 0),
    damage: sum((r) => r.damage),
    breakMs: mid?.breakMs ?? null,
    breakHits: mid?.breakHits ?? null,
    courtyardMs: mid?.status === 'victory' ? mid.durationMs : null,
    elapsedMs: t.won ? sum((r) => r.durationMs) : null,
    value: t.value,
    points: t.points,
    hp: t.won ? t.hp : null,
    wear: sum((r) => r.wear.simple_knife ?? 0),
    emergency: sum((r) => Number(!!r.emergency)),
    attacks: sum((r) => r.attacks.filter((a) => a.target === 'player').length),
    courtyardThreatMs: mid?.attacks.find((a) => a.target === 'player')?.ms ?? null,
    followupMs: bolts && bolts.length > 1 ? bolts[1].ms - bolts[0].ms : null,
    pistolSpent: sum((r) => r.net.pistol_round ?? 0),
    forfeited: sum((r) => r.rewards?.trade?.forfeited ?? 0),
  };
}

function observe(t: Trial, study: Study): Observation {
  const p = study.parameter;
  const exposed = t.rooms.some((r) => {
    if (p.kind === 'box')
      return r.room === 1 && !!r.rewards?.trade && (r.rewards.trade.offerId ?? 'shop_piercer_bolts') === 'shop_piercer_bolts';
    if (p.kind === 'shop_price')
      return !!r.rewards?.trade && (r.rewards.trade.offerId ?? 'shop_piercer_bolts') === p.offerId;
    if (p.kind === 'weapon') {
      const actions = p.field === 'reloadTime' ? r.reloads : r.shots;
      return actions.some((action) => action.weapon === p.id);
    }
    if (p.field === 'windupScale' || p.field === 'damage' || p.field === 'restMs')
      return r.attacks.some(
        (a) => a.enemy === p.id && (p.field !== 'damage' || a.target === 'player'),
      );
    return r.enemies.some((e) => e.id === p.id);
  });
  return { setup: t.setup, status: t.status, metrics: metrics(t), exposed };
}

export interface Finding {
  key: string;
  reason: string;
}
const distance = (n: number, [lo, hi]: [number, number]) => Math.max(lo - n, 0, n - hi);

/** Compare the same seeds, route and inputs before aggregating. No discarded losses or imputed zero times. */
export function compare(
  study: Pick<Study, 'goal' | 'guards'>,
  control: Observation[],
  samples: Observation[],
) {
  const reference = new Map(control.map((t) => [keyOf(t.setup), t]));
  const seen = new Set<string>();
  const seeds = new Set<number>();
  const findings: Finding[] = [];
  const byStrategy = {
    crossbow: { count: 0, gain: 0 },
    melee: { count: 0, gain: 0 },
    pistol_hybrid: { count: 0, gain: 0 },
  };
  const isWin = (st: Trial['status']) => st === 'extracted' || st === 'deep_extracted';
  let pairs = 0,
    total = 0,
    referenceTotal = 0,
    gap = 0,
    referenceGap = 0,
    exposed = 0,
    wins = 0;
  for (const sample of samples) {
    const key = keyOf(sample.setup);
    const before = reference.get(key);
    if (!before || seen.has(key)) throw new Error('对照条件缺失或重复 ' + key);
    seen.add(key);
    const flag = (reason: string) => findings.push({ key, reason });
    if (isWin(sample.status)) wins++;
    if (sample.status === 'timeout' || before.status === 'timeout') {
      flag('战斗超时，不能据此推荐');
      continue;
    }
    if (isWin(before.status) && !isWin(sample.status))
      flag('原本能撤离，本次阵亡');
    if (!before.exposed && !sample.exposed) continue;
    exposed++;
    if (before.exposed && !sample.exposed) flag('未再触发被测内容');
    for (const g of study.guards) {
      const a = before.metrics[g.metric],
        b = sample.metrics[g.metric];
      if (a === null) continue;
      if (b === null) {
        flag(METRICS[g.metric] + ' 失去有效观测');
        continue;
      }
      const loss = g.direction === 'increase' ? b - a : a - b;
      if (loss > g.tolerance + 1e-9)
        flag(METRICS[g.metric] + ' ' + a + ' → ' + b + '，超过容许变化 ' + g.tolerance);
    }
    if (!study.goal) continue;
    const { metric, range } = study.goal;
    const a = before.metrics[metric],
      b = sample.metrics[metric];
    if (a === null || b === null) {
      if (a !== null) flag('目标指标缺失');
      continue;
    }
    const d = distance(b, range);
    const ref = distance(a, range);
    seeds.add(sample.setup.seed);
    pairs++;
    total += b;
    referenceTotal += a;
    gap += d;
    referenceGap += ref;
    const group = byStrategy[sample.setup.strategy];
    group.count++;
    group.gain += ref - d;
  }
  if (seen.size !== reference.size || control.length !== seen.size)
    throw new Error('试验与对照未完整配对');
  const directions = Object.values(byStrategy).map((g) => Math.sign(g.gain));
  const conflict = directions.includes(1) && directions.includes(-1);
  const reasons = [];
  if (!study.goal) reasons.push('未设目标，只比较差异');
  if (!exposed) reasons.push('场景未触发该参数');
  if (study.goal && seeds.size < 2) reasons.push('有效配对不足两个独立种子');
  if (findings.length) reasons.push('有 ' + findings.length + ' 项约束未满足');
  if (conflict) reasons.push('不同打法的收益方向冲突');
  if (gap > 0) reasons.push('仍有样本在目标区间外');
  return {
    trials: samples.length,
    wins,
    exposed,
    pairs,
    seeds: seeds.size,
    targetMean: pairs ? total / pairs : null,
    referenceMean: pairs ? referenceTotal / pairs : null,
    gap: pairs ? gap / pairs : null,
    referenceGap: pairs ? referenceGap / pairs : null,
    byStrategy,
    findings,
    reasons,
    eligible: !reasons.length,
  };
}

export type Evaluation = ReturnType<typeof compare>;
export interface Candidate {
  value: number;
  check: Evaluation;
}

/** Prefer the original if it passes, otherwise the closest tested feasible change. No tuning on holdout. */
export function select(original: number, candidates: Candidate[]) {
  return candidates
    .filter((c) => c.check.eligible)
    .sort(
      (a, b) => Math.abs(a.value - original) - Math.abs(b.value - original) || a.value - b.value,
    )[0]?.value;
}

export function verdict(
  original: number | string,
  selected: number | string | undefined,
  check: Evaluation | undefined,
  hasGoal: boolean,
) {
  if (!hasGoal) return { state: 'diagnostic', note: '未设目标，仅供比较' } as const;
  const layout = typeof original === 'string';
  if (selected === undefined)
    return {
      state: 'abstain',
      note: layout ? '没有方案通过全部条件，暂不推荐' : '没有通过全部条件的候选，暂不改值',
    } as const;
  if (!check?.eligible)
    return {
      state: 'abstain',
      note: layout ? '复核未通过，暂不推荐' : '复核未通过，暂不改值',
    } as const;
  if (selected === original)
    return {
      state: 'keep',
      note: layout ? '对照已满足目标，保留对照' : '现值已满足目标，保留原值',
    } as const;
  if (!check.referenceGap)
    return {
      state: 'abstain',
      note: layout ? '复核未显示相对对照的优势，暂不推荐' : '复核未显示相对现值的优势，暂不改值',
    } as const;
  return { state: 'review', note: '候选 ' + selected + ' 通过复核，待人工确认' } as const;
}

function plan(set: Experiment, seeds: number[]) {
  const setups: Setup[] = [];
  for (const seed of seeds)
    for (const strategy of set.strategies)
      for (const supply of set.supplies)
        for (const choice of set.choices)
          setups.push({
            seed,
            strategy,
            supply,
            choice,
            ...(set.start === 'prologue' ? { start: 'prologue' as const } : {}),
            ...(set.finiteCarry ? { finiteCarry: true } : {}),
            ...(set.depth === 10 ? { depth: 10 as const } : {}),
            ...(set.meta ? { meta: set.meta } : {}),
          });
  return setups;
}

function baseValue(study: Study, controls: Trial[]) {
  const p = study.parameter;
  const current =
    p.kind === 'box'
      ? controls.find((t) => t.rooms[0].rewards?.boxCount)?.rooms[0].rewards?.boxCount
      : p.kind === 'shop_price'
        ? (controls
            .flatMap((t) => t.rooms)
            .find((r) => r.rewards?.trade && (r.rewards.trade.offerId ?? 'shop_piercer_bolts') === p.offerId)
            ?.rewards?.trade?.price ?? sourceValue(p))
        : sourceValue(p);
  if (current === undefined) throw new Error('未能读取现值 ' + study.id);
  return current;
}

export function runExperiment(cfg: Experiment) {
  const controls = plan(cfg, cfg.search).map((s) => runTrial(s));
  const details: { study: string; phase: 'search' | 'verify'; trial: Trial }[] = [];
  function evaluate(
    study: Study,
    phase: 'search' | 'verify',
    group: Trial[],
    original: number,
    value: number,
  ) {
    const cohort = group.filter((t) => study.choices.includes(t.setup.choice));
    const before = cohort.map((t) => observe(t, study));
    const after =
      original === value
        ? before
        : cohort.map((row) => {
            const trial = runTrial(row.setup, { parameter: study.parameter, value });
            details.push({ study: study.id, phase, trial });
            return observe(trial, study);
          });
    return { value, check: compare(study, before, after) };
  }
  const screening = cfg.studies.map((study) => {
    const original = baseValue(study, controls);
    const candidates = [...new Set([original, ...study.values])].map((value) =>
      evaluate(study, 'search', controls, original, value),
    );
    return { study, original, candidates, selected: select(original, candidates) };
  });
  const holdout = plan(cfg, cfg.verify).map((s) => runTrial(s));
  const studies = screening.map((row) => {
    const { study, original, selected } = row;
    const verify =
      selected === undefined ? undefined : evaluate(study, 'verify', holdout, original, selected);
    return { ...row, verify, decision: verdict(original, selected, verify?.check, !!study.goal) };
  });
  return { cfg, studies, baseline: [...controls, ...holdout], details };
}
export type Report = ReturnType<typeof runExperiment>;
