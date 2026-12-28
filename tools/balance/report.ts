import { damageBand, type readCatalog } from './catalog.ts';
import { METRICS, describe, type Metric, type Study } from './config.ts';
import { keyOf, metrics, type Report } from './search.ts';
import { quantity, type Trial, type Setup, type Choice } from './trial.ts';

type Cell = string | number | null | undefined;
export const choices: Record<Choice, string> = {
  direct: '直接拿矢',
  direct_bundle: '直拿木绳',
  trade: '军用盘换盒',
  trade_kit: '军用盘换修补捆',
  keep: '留盘撤离',
};
export const styles = { crossbow: '弓弩优先', melee: '近战为主', pistol_hybrid: '枪弩混装' };
const supply = { fixed: '固定', refill: '补给' };
export const outcome = {
  extracted: '安全撤离',
  kia: '阵亡',
  timeout: '超时',
  classic_win: '通关',
  deep_extracted: '深层撤离',
};
export function fmt(v: Cell) {
  if (v == null) return '—';
  if (typeof v === 'number') return String(Number(v.toFixed(2)));
  return v
    .replaceAll('|', '\\|')
    .replace(/[\r\n]/g, ' ')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}
export function table(header: string[], rows: Cell[][]) {
  const line = (cells: Cell[]) => '| ' + cells.map(fmt).join(' | ') + ' |';
  return [line(header), line(header.map(() => '---')), ...rows.map(line)].join('\n');
}
export const mean = (values: (number | null)[]) => {
  const data = values.filter((x): x is number => x !== null);
  return data.length ? data.reduce((s, x) => s + x, 0) / data.length : null;
};
function average(trials: Trial[], metric: Metric) {
  return mean(trials.map((t) => metrics(t)[metric]));
}
export const ratio = (group: Trial[]) => group.filter((t) => t.won).length + '/' + group.length;
const seconds = (ms: number | null) => (ms === null ? null : ms / 1000);
const setupTitle = (s: Setup) =>
  '#' +
  s.seed +
  ' · ' +
  styles[s.strategy] +
  ' · ' +
  choices[s.choice] +
  ' · ' +
  supply[s.supply] +
  (s.start === 'prologue' ? ' · 序章继承' : '') +
  (s.depth === 10 ? ' · 十房深层' : '');

export function formatCatalog(c: ReturnType<typeof readCatalog>) {
  const names = new Map(c.items.map((i) => [i.id, i.name]));
  const item = (id: string) => names.get(id) ?? id;
  return (
    [
      '# 封锁异域 · 数值目录',
      '从当前源码读取。' +
        c.items.length +
        ' 件物品（含背包），' +
        c.weapons.length +
        ' 件武器，' +
        c.enemies.length +
        ' 类敌人，' +
        c.recipes.length +
        ' 条配方。武器也在物品表中，不能将两表数量相加。',
      '## 武器',
      '来源为 fps-weapons.ts 与 melee.ts。近战列轻击和未蓄力重击。远程列基础伤害，射速只表示参数上限。实际伤害、出手间隔还受瞄准、上弦、部位、配件和目标状态影响。',
      table(
        [
          'ID',
          '武器',
          '基础 / 轻击',
          '重击',
          '近战距离 m',
          '弹种',
          '弹匣',
          '射速 rpm',
          '装填秒',
          '拉弦秒',
        ],
        c.weapons.map((w) => [
          w.id,
          w.name,
          w.damage,
          w.heavy,
          w.reach,
          w.ammo ? item(w.ammo) : undefined,
          w.magazine,
          w.rpm,
          w.reloadSec,
          w.drawSec,
        ]),
      ),
      '## 第一轮敌人',
      '来源为 fps-arena-types.ts 中的 ROGUELITE_ENEMY_SPECS。走廊前摇由攻击动作基础时间乘表中倍率后取整。首次起手还受房型、初始距离、变异和玩家行动影响。末列为无护盾、无再生时，恰好三次等额命中击杀所需的每击实际掉血量。',
      table(
        [
          'ID',
          '敌人',
          '生命',
          '护盾',
          '架势',
          '伤害',
          '速度',
          '攻击距离',
          '前摇倍率',
          '休息 ms',
          '三击掉血量',
        ],
        c.enemies.map((e) => {
          const band = damageBand(e.maxHp, 3);
          return [
            e.id,
            e.name,
            e.maxHp,
            e.maxShield,
            e.maxStance,
            e.damage,
            e.speed,
            e.range,
            e.windupScale,
            e.restMs,
            band ? band.min + '–' + band.max : null,
          ];
        }),
      ),
      '## 物品与修理',
      '标价为定义中的基础值。拆堆、损耗和深层估值按正式结算处理。装备包和其他物品分别统计。',
      table(
        ['ID', '名称', '类型', '占格', '堆叠上限', '标价 ◆', '耐久上限', '单次修理', '来源'],
        c.items.map((i) => [
          i.id,
          i.name,
          i.type,
          i.cells,
          i.stack,
          i.value,
          i.repair?.max,
          i.repair ? i.repair.matName + ' +' + i.repair.gain : null,
          i.source,
        ]),
      ),
      '## 合成',
      '来源为 fps-run-catalog.ts、field-kit.ts 与 fps-run.ts。最早解锁房间只反映配方权限，材料和摆放条件仍需满足。',
      table(
        ['配方 ID', '最早房间', '材料', '产物', '数量'],
        c.recipes.map((r) => [
          r.id,
          r.room,
          r.ingredients.map(item).join(' + '),
          item(r.result),
          r.count,
        ]),
      ),
    ].join('\n\n') + '\n'
  );
}

export function goalText(study: Pick<Study, 'goal' | 'guards'>) {
  const { goal } = study;
  if (!goal) return '未设置目标，只展示对照结果。';
  const [lo, hi] = goal.range;
  const guards = study.guards.map((g) => {
    const change = g.direction === 'increase' ? '增加' : '减少';
    return (
      METRICS[g.metric] +
      (g.tolerance === 0 ? '不得' + change : '最多' + change + ' ' + g.tolerance)
    );
  });
  return (
    [
      '试算目标为' + METRICS[goal.metric] + ' ' + (lo === hi ? lo : lo + '–' + hi),
      '原本能撤离的样本仍须撤离',
      ...guards,
    ].join('。') + '。'
  );
}

function groupRow(t: Trial[], choice: Choice) {
  const won = t.filter((x) => x.won);
  return [
    choices[choice],
    ratio(t),
    average(t, 'damage'),
    average(t, 'spent'),
    average(won, 'unused'),
    seconds(average(won, 'elapsedMs')),
    average(won, 'value'),
    average(won, 'points'),
    mean(won.map((x) => x.stash.length)),
  ];
}
function baselineTables(r: Report) {
  const sections = [
    '## 现行数值下的三种选择',
    '每行汇总所有种子。受伤和耗矢包括未撤离样本。余矢、耗时、估值、配给和入仓只统计成功撤离的样本。耗矢按破甲弩矢净耗计，入仓按物品记录数计。',
  ];
  for (const strategy of r.cfg.strategies)
    for (const mode of r.cfg.supplies) {
      const group = r.baseline.filter(
        (t) => t.setup.strategy === strategy && t.setup.supply === mode,
      );
      sections.push(
        '### ' + styles[strategy] + ' · ' + supply[mode] + '组',
        table(
          [
            '首房选择',
            '撤离 / 局数',
            '受伤',
            '耗矢',
            '余矢',
            '战斗秒',
            '估值 ◆',
            '配给 +◆',
            '入仓',
          ],
          r.cfg.choices.map((choice) =>
            groupRow(
              group.filter((t) => t.setup.choice === choice),
              choice,
            ),
          ),
        ),
      );
    }
  return sections;
}

function firstRoom(r: Report) {
  const first = r.baseline.find((t) => t.rooms[0].rewards);
  if (!first) return [];
  const rows = r.baseline.filter(
    (t) =>
      t.setup.seed === first.setup.seed &&
      t.setup.strategy === first.setup.strategy &&
      t.setup.supply === first.setup.supply,
  );
  return [
    '## 首房离店时的库存',
    '种子 ' +
      first.setup.seed +
      '，' +
      styles[first.setup.strategy] +
      '。以下是现行值，尚未计入机工整备间的第二张军用盘。行情按本次真实交易记录。',
    table(
      ['首房选择', '铁片', '破甲矢', '军用盘', '黑市要价 ◆', '抵扣 ◆', '未找零 ◆'],
      rows.map((t) => {
        const log = t.rooms[0].rewards!;
        const stock = log.beforeRoute;
        return [
          choices[t.setup.choice],
          quantity(stock, 'scrap'),
          quantity(stock, 'piercer'),
          quantity(stock, 'encrypted_drive'),
          log.trade?.price,
          log.trade?.paid,
          log.trade?.forfeited,
        ];
      }),
    ),
  ];
}

function studySection(r: Report, row: Report['studies'][number], configArg: string) {
  const { study, original, decision, candidates, verify } = row;
  const group = r.baseline.filter((t) => study.choices.includes(t.setup.choice));
  const train = group.filter((t) => r.cfg.search.includes(t.setup.seed));
  const test = group.filter((t) => r.cfg.verify.includes(t.setup.seed));
  const other = r.details.filter((d) => d.study === study.id);
  function compared(value: number, phase: 'search' | 'verify') {
    return value === original
      ? phase === 'search'
        ? train
        : test
      : other
          .filter((d) => d.phase === phase && d.trial.variant?.value === value)
          .map((d) => d.trial);
  }
  const rows: Cell[][] = [];
  const strategies: Cell[][] = [];
  function score(phase: 'search' | 'verify', c: (typeof candidates)[number]) {
    const trials = compared(c.value, phase);
    const label = phase === 'search' ? '搜索' : '复核';
    const e = c.check;
    rows.push([
      label,
      c.value + (c.value === original ? '（现）' : ''),
      ratio(trials),
      e.pairs,
      e.targetMean,
      e.gap,
      average(trials, 'damage'),
      seconds(average(trials, 'breakMs')),
      e.reasons.join('，') || '通过',
    ]);
    if (c.value === original) return;
    const controls = phase === 'search' ? train : test;
    for (const strategy of r.cfg.strategies) {
      const { count, gain } = e.byStrategy[strategy];
      const originalRuns = controls.filter((t) => t.setup.strategy === strategy);
      const next = trials.filter((t) => t.setup.strategy === strategy);
      const delta = (metric: 'damage' | 'spent' | 'wear' | 'attacks') =>
        average(next, metric)! - average(originalRuns, metric)!;
      strategies.push([
        label,
        c.value,
        styles[strategy],
        ratio(next),
        count,
        count ? gain / count : null,
        delta('damage'),
        delta('spent'),
        delta('wear'),
        delta('attacks'),
      ]);
    }
  }
  for (const c of candidates) score('search', c);
  if (verify) {
    if (verify.value !== original)
      rows.push([
        '复核',
        original + '（现）',
        ratio(test),
        verify.check.pairs,
        verify.check.referenceMean,
        verify.check.referenceGap,
        average(test, 'damage'),
        seconds(average(test, 'breakMs')),
        '对照',
      ]);
    score('verify', verify);
  }
  const parts = [
    '### ' + fmt(study.label) + ' · ' + study.id,
    '**' +
      decision.note +
      '。** ' +
      describe(study.parameter) +
      '。对照选择为' +
      study.choices.map((x) => choices[x]).join('、') +
      '。',
    goalText(study),
    table(
      [
        '阶段',
        '数值',
        '撤离 / 局数',
        '有效配对',
        '目标指标均值',
        '平均偏差',
        '全组受伤均值',
        '破盾秒',
        '条件检查',
      ],
      rows,
    ),
  ];
  if (strategies.length) {
    parts.push(
      table(
        [
          '阶段',
          '候选',
          '打法',
          '撤离 / 局数',
          '有效配对',
          '目标改善',
          '受伤变化',
          '耗矢变化',
          '刀耗变化',
          '起手变化',
        ],
        strategies,
      ),
    );
  }
  const example = verify?.check.findings.length
    ? verify
    : candidates.find((c) => c.value !== original && c.check.findings.length);
  if (example) {
    const f = example.check.findings[0];
    parts.push(
      '未通过的例子为 ' +
        f.key +
        '，数值 ' +
        example.value +
        '，' +
        f.reason +
        '。可复跑 `pnpm balance -- ' +
        configArg +
        '--case ' +
        study.id +
        ' --replay ' +
        f.key +
        ' --value ' +
        example.value +
        '`。',
    );
  }
  if (verify && verify.value !== original) {
    const checked = compared(verify.value, 'verify');
    const refs = new Map(test.map((t) => [keyOf(t.setup), t]));
    const lines = checked.map((t) => {
      const a = refs.get(keyOf(t.setup))!,
        b = t;
      return [
        setupTitle(t.setup),
        metrics(a).breakHits,
        metrics(b).breakHits,
        metrics(a).damage,
        metrics(b).damage,
        a.hp,
        b.hp,
        a.value,
        b.value,
      ];
    });
    parts.push(
      '复核明细按同一条件配对。',
      table(
        [
          '样本',
          '原破盾箭数',
          '候选箭数',
          '原受伤',
          '候选受伤',
          '原余血',
          '候选余血',
          '原估值',
          '候选估值',
        ],
        lines,
      ),
    );
  }
  return parts;
}

function costNote(r: Report, s: Report['studies'][number]) {
  if (s.decision.state !== 'review') return '—';
  const checked = r.details.filter((d) => d.phase === 'verify' && d.study === s.study.id);
  const refs = new Map(r.baseline.map((t) => [keyOf(t.setup), t]));
  const deltas = checked
    .map(({ trial }) => {
      const before = metrics(refs.get(keyOf(trial.setup))!).damage!;
      const after = metrics(trial).damage!;
      return { trial, before, after, growth: after - before };
    })
    .sort((a, b) => b.growth - a.growth);
  const worst = deltas[0];
  return worst?.growth > 0
    ? '种子 ' + worst.trial.setup.seed + ' 受伤 ' + worst.before + ' → ' + worst.after
    : '复核未见受伤增加';
}

function failureTable(runs: Trial[], failed: Trial[]) {
  const parameter = (t: Trial) =>
    t.variant ? describe(t.variant.parameter) + ' = ' + t.variant.value : '现值';
  const blade = (room?: Trial['rooms'][number]) =>
    room?.before.condition.find((item) => item.id === 'simple_knife')?.durability;
  const paired = failed.slice(0, 8).map((t) => {
    const room = t.rooms.at(-1)!;
    const otherKey = keyOf({ ...t.setup, supply: t.setup.supply === 'fixed' ? 'refill' : 'fixed' });
    const other = runs.find((x) => keyOf(x.setup) === otherKey && parameter(x) === parameter(t));
    return [
      setupTitle(t.setup),
      parameter(t),
      outcome[t.status],
      room.room,
      seconds(room.durationMs),
      t.hp,
      blade(room),
      other && supply[other.setup.supply] + ' · ' + outcome[other.status],
      blade(other?.rooms[room.room - 1]),
    ];
  });
  return table(
    [
      '失败样例（最多 8 条）',
      '被测参数',
      '结果',
      '房间',
      '本房秒',
      '余血',
      '入场刀耐久',
      '另一补给方案与结局',
      '对照同房刀耐久',
    ],
    paired,
  );
}

export function formatReport(r: Report, configArg = '') {
  const runs = [...r.baseline, ...r.details.map((d) => d.trial)];
  const fail = runs.filter((t) => !t.won);
  const notes = [
    '# 封锁异域 · 数值试算',
    '**正式数值未变。** ' +
      runs.length +
      ' 局固定打法试验，含 ' +
      r.baseline.length +
      ' 局现值对照和 ' +
      r.details.length +
      ' 局候选。当前目标用于验证工具，候选须经人工确认。',
    table(
      ['案例', '现值', '搜索入选', '结论', '复核代价'],
      r.studies.map((s) => [
        s.study.label,
        s.original,
        s.selected,
        s.decision.note,
        costNote(r, s),
      ]),
    ),
    '搜索种子为 ' +
      r.cfg.search.join('、') +
      '。复核种子为 ' +
      r.cfg.verify.join('、') +
      '。先锁定候选，再复核。复核失败时不改选下一名。每个阶段至少需要两个不同种子的有效配对。同种子切换打法或补给策略不增加独立种子数。',
    ...firstRoom(r),
    '## 参数对照',
    '目标均值和平均偏差只计有效配对。偏差是各样本到目标区间的距离，必须全部达标。现值达标优先保留，否则选合格值中改动最小的一档。缺失的破盾事件显示为 —，不会记为零秒。两组均未触发被测参数时，只作旁观对照。',
    '按打法与同期现值比较时，目标改善为平均偏差的减少量，正数表示更接近目标。后四列是该打法全部试验的均值变化，正数表示增加。起手计敌人已开始的对人攻击，含被打断的动作。',
    ...r.studies.flatMap((s) => studySection(r, s, configArg)),
    ...baselineTables(r),
    '## 失败和边界',
    '所有试验共 ' +
      fail.filter((t) => t.status === 'kia').length +
      ' 局阵亡、' +
      fail.filter((t) => t.status === 'timeout').length +
      ' 局超时。每个样本的房间、输入条件、敌人、扣账、交易和入仓记录见 [试算明细](details.json)。',
  ];
  if (fail.length)
    notes.push(
      failureTable(runs, fail),
      '对照保持参数、种子、打法和首房选择相同，只换第 2 房补给方案。两列刀耐久取自同一房间开战前。补给同时影响弹种与可用的修理材料，不能只凭耐久差断定失败原因。未运行另一方案或未到该房时对应数据留空。',
    );
  notes.push(
    '新档无升级。路线依次为首房、机工整备间、封锁中庭、高压突围廊、维修旁道进入撤离战。固定组在第 2 房只做普通弩矢。补给组剩 1 支时补做破甲矢，缺矢时用新拿的盘补买。其余战后选择休整。',
    '弓弩组首房先用木弓，第 2 房造弩并用刀过渡，第 3 房起用弩，近身切刀。近战组优先刀、格挡与踢击。远程输入假设已对准无遮挡躯干，未模拟真人瞄准、反应误差或画面遮挡。脚本结果不能代替玩家胜率、选择偏好和压迫感判断。',
    '真人试玩仍需判断缺箭与刀快坏时最后一份材料如何分配，以及留盘撤离是否值得。详见[数值目录](catalog.md)。',
  );
  return notes.join('\n\n') + '\n';
}

export function formatReplay(t: Trial, baseline?: Trial) {
  const paired: string[] = [];
  if (baseline) {
    if (keyOf(t.setup) !== keyOf(baseline.setup)) throw new Error('复跑对照条件不同');
    paired.push(
      '## 同条件逐房对照',
      '现值结果为' +
        outcome[baseline.status] +
        '，累计受伤 ' +
        metrics(baseline).damage +
        ' → ' +
        metrics(t).damage +
        '。没有到达的房间标为 —。',
      table(
        [
          '房间',
          '原用时秒',
          '候选用时秒',
          '原受伤',
          '候选受伤',
          '原耗矢',
          '候选耗矢',
          '原破盾秒',
          '候选破盾秒',
        ],
        Array.from({ length: Math.max(t.rooms.length, baseline.rooms.length) }, (_, i) => {
          const a = baseline.rooms[i],
            b = t.rooms[i];
          return [
            i + 1,
            seconds(a?.durationMs ?? null),
            seconds(b?.durationMs ?? null),
            a?.damage,
            b?.damage,
            a ? (a.net.piercer ?? 0) : null,
            b ? (b.net.piercer ?? 0) : null,
            seconds(a?.breakMs ?? null),
            seconds(b?.breakMs ?? null),
          ];
        }),
      ),
      '## 候选记录',
    );
  }
  return (
    [
      '# 五房复跑 · ' + setupTitle(t.setup),
      (t.variant ? describe(t.variant.parameter) + ' = ' + t.variant.value : '现行值') +
        '。' +
        outcome[t.status] +
        '，带出估值 ◆' +
        t.value +
        '，配给增加 ◆' +
        t.points +
        '，入仓 ' +
        t.stash.length +
        ' 条。',
      ...paired,
      table(
        [
          '房间',
          '战斗秒',
          '入场血',
          '离场血',
          '受伤',
          '射击',
          '破甲矢净耗',
          '刀耗',
          '破盾秒',
          '补给或交易',
        ],
        t.rooms.map((r) => [
          r.room,
          seconds(r.durationMs),
          r.startHp,
          r.hp,
          r.damage,
          r.shots.length,
          r.net.piercer ?? 0,
          r.wear.simple_knife,
          seconds(r.breakMs),
          [
            ...r.actions.map(
              (a) =>
                (
                  ({
                    craft_bolt: '制短弩矢',
                    craft_crossbow: '造弩',
                    craft_piercer: '制破甲矢',
                  }) as Record<string, string>
                )[a] ?? a,
            ),
            r.emergency,
            r.rewards?.trade ? '交换 ' + r.rewards.trade.count + ' 支' : '',
          ]
            .filter(Boolean)
            .join('，'),
        ]),
      ),
      '## 敌人起手',
      '从每房开战到敌人首次对玩家发起攻击，包含接近、等待和受控时间。单列打箱次数。已开始但被打断的动作也计入起手。',
      table(
        [
          '房间',
          '敌人',
          '入场距离 m',
          '首次起手秒',
          '首次动作',
          '动作前摇 ms',
          '对人次数',
          '打箱次数',
        ],
        t.rooms.flatMap((r) =>
          r.enemies.map((enemy) => {
            const starts = r.attacks.filter((a) => a.uid === enemy.uid);
            const attacks = starts.filter((a) => a.target === 'player');
            const first = attacks[0];
            return [
              r.room,
              enemy.id + ' · ' + enemy.uid,
              enemy.distance,
              seconds(first?.ms ?? null),
              first?.move,
              first?.windupMs,
              attacks.length,
              starts.length - attacks.length,
            ];
          }),
        ),
      ),
      '## 受伤来源',
      table(
        ['房间', '战斗秒', '来源', '损失生命', '原因'],
        t.rooms.flatMap((r) => r.injuries.map((i) => [r.room, i.timeSec, i.source, i.dmg, i.note])),
      ),
    ].join('\n\n') + '\n'
  );
}
