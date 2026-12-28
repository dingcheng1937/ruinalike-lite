import { compare, keyOf, metrics, verdict, type Observation } from '../search.ts';
import { runTrial, type Setup, type Trial } from '../trial.ts';
import { LABELS, type BackpackConfig, type Case, type Option } from './config.ts';
import { auditTrials } from './audit.ts';

export function courtyard(t: Trial) {
  const room = t.rooms[2];
  const bolts = room?.shots.filter((s) => s.weapon === 'crossbow') ?? [];
  const trace = room?.pack?.trace;
  const threat = room?.attacks.find((a) => a.target === 'player');
  const second = bolts[1];
  let reason: string | undefined;
  if (!second) {
    if (!room) reason = '未到中庭';
    else if (t.setup.strategy === 'melee') reason = '近战策略未用弩';
    else if (trace?.switchReason) reason = trace.switchReason;
    else if (room.timeout) reason = '超时';
    else if (room.status !== 'victory') reason = '阵亡';
    else reason = '战斗结束前未再射击';
  }
  return {
    shots: bolts.map((s) => s.ms),
    followupMs: metrics(t).followupMs,
    secondHit: second ? second.healthLost + second.shieldLost > 0 : null,
    thirdHit: bolts[2] ? bolts[2].healthLost + bolts[2].shieldLost > 0 : null,
    firstThreatMs: threat?.ms ?? null,
    ahead: second && threat ? second.ms < threat.ms : null,
    reason,
  };
}

// A valid layout is still a control when its star misses. Keep both combat
// policies in the safety checks, even if only one of them ever shoots.
function observe(study: Case, t: Trial): Observation {
  const mid = t.rooms[2];
  const exposed =
    study.mode === 'material'
      ? !!t.rooms[1]?.actions.some((a) => a === 'craft_bolt' || a === 'craft_piercer')
      : study.mode === 'capacity'
        ? !!mid?.pack?.layout?.conflict
        : !!mid?.pack?.layout && !!mid.ammo && (mid.before.gear[mid.ammo] ?? 0) >= 2;
  return { setup: t.setup, status: t.status, metrics: metrics(t), exposed };
}

function cohort(
  cfg: BackpackConfig,
  study: Case,
  seeds: number[],
  options: Option[],
  replay?: Setup,
) {
  const setups: Setup[] = replay
    ? [replay]
    : seeds.flatMap((seed) =>
        cfg.strategies.map((strategy) => ({
          seed,
          strategy,
          choice: study.choice,
          supply: 'fixed' as const,
        })),
      );
  let controls: Observation[] | undefined;
  return options.map((option) => {
    const trials = setups.map((setup) =>
      runTrial(setup, undefined, {
        option,
        layout: cfg.layout,
        stopAfterTwo: study.mode === 'orientation' && study.stopAfterTwo,
      }),
    );
    const observations = trials.map((t) => observe(study, t));
    controls ??= observations;
    const check = compare(study, controls, observations);
    return {
      option,
      trials,
      check,
      observations: observations.map((o, i) => ({ ...o, courtyard: courtyard(trials[i]) })),
    };
  });
}

export function runBackpack(cfg: BackpackConfig, replay?: Setup) {
  if (replay) {
    const c = cfg.cases[0];
    if (
      cfg.cases.length !== 1 ||
      !(cfg.strategies as readonly string[]).includes(replay.strategy) ||
      replay.depth !== undefined ||
      replay.start !== undefined ||
      replay.supply !== 'fixed' ||
      replay.choice !== c.choice
    )
      throw new Error('复跑须指定一个案例，使用该案例的打法、首房选择和固定补给');
  }
  // Options are ordered by preference in the JSON, with the control first.
  // Lock every choice before using any holdout. A failed check never picks a runner-up.
  const locked = cfg.cases.map((study) => {
    const search = cohort(cfg, study, cfg.search, study.options, replay);
    const selected = replay ? undefined : search.find((g) => g.check.eligible)?.option;
    return { study, search, selected };
  });
  const studies = locked.map((row) => {
    const { study, selected } = row;
    const original = study.options[0];
    const verify = selected
      ? cohort(cfg, study, cfg.verify, selected === original ? [original] : [original, selected])
      : [];
    const decision = replay
      ? { state: 'diagnostic' as const, note: '单局复跑，仅供比较' }
      : verdict(
          LABELS[original],
          selected ? LABELS[selected] : undefined,
          verify.at(-1)?.check,
          !!study.goal,
        );
    // An optional fixed pair on a third, separate seed list measures repeatability.
    // Its results cannot select a candidate or change a verdict.
    const fixed = study.mode === 'orientation' ? study.replicate : undefined;
    const replicate =
      !replay && fixed ? cohort(cfg, study, fixed.seeds, [original, fixed.option]) : [];
    return { ...row, verify, replicate, decision };
  });
  const trials = studies
    .flatMap((s) => [...s.search, ...s.verify, ...s.replicate])
    .flatMap((g) => g.trials);
  const audit = auditTrials(trials);
  return { cfg, replay: replay ? keyOf(replay) : undefined, total: trials.length, audit, studies };
}
export type PackReport = ReturnType<typeof runBackpack>;
export type StudyResult = PackReport['studies'][number];
export type Group = StudyResult['search'][number];
