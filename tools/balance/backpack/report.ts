import { choices, fmt, goalText, mean, outcome, ratio, styles, table } from '../report.ts';
import { keyOf, metrics } from '../search.ts';
import { quantity, type Trial } from '../trial.ts';
import { LABELS } from './config.ts';
import { recipeCosts, type Reference } from './reference.ts';
import { courtyard, type Group, type PackReport, type StudyResult } from './study.ts';

const sum = (nums: number[]) => nums.reduce((a, b) => a + b, 0);
const count = (values: unknown[]) => values.filter(Boolean).length;
const yes = (b?: boolean | null) => (b == null ? null : b ? '是' : '否');
type Room = Trial['rooms'][number];
const shots = (r: Room) => r.shots.filter((s) => s.weapon === 'crossbow');
const starts = (r: Room) => r.reloads.filter((s) => s.weapon === 'crossbow');
const both = (a: number, b: number) => fmt(a) + ' / ' + fmt(b);
const wear = (r: Room) => both(r.wear.simple_knife ?? 0, r.wear.crossbow ?? 0);
const ammo = (r: Room) => both(r.before.gear.bolt ?? 0, r.before.gear.piercer ?? 0);
function durability(r: Room) {
  const get = (id: string) => r.after.condition.find((i) => i.id === id)?.durability;
  return fmt(get('simple_knife')) + ' / ' + fmt(get('crossbow'));
}
function space(r: Room) {
  const l = r.pack?.layout;
  if (!l) return null;
  return [
    l.herb ? '带草' : l.herbAvailable ? '草在储存区' : '无草',
    l.conflict ? '争格' : '可用空格 ' + l.freeCells,
  ].join('，');
}
function actions(r: Room) {
  const events = r.pack!.repairs.map(
    (x) => (x.id === 'simple_knife' ? '刀' : '弩') + ' +' + x.gain + '/' + x.capacity,
  );
  if (r.actions.includes('craft_piercer')) events.push('制破甲矢');
  if (r.actions.includes('craft_bolt')) events.push('制短弩矢');
  if (r.rewards?.trade) events.push('换 ' + r.rewards.trade.count + ' 支');
  if (r.emergency) events.push(r.emergency);
  if (r.pack!.trace.healed) events.push('治疗 +' + r.pack!.trace.healed);
  return events.join('，') || null;
}

function example(groups: Group[], key: string, command: string) {
  const samples = groups.map((g) => ({
    option: LABELS[g.option],
    t: g.trials.find((t) => keyOf(t.setup) === key)!,
  }));
  return [
    '### 逐房对照 · ' + key,
    '`' + command + ' --replay ' + key + '`',
    table(
      ['方案', '结局', '累计受伤', '末房余血', '估值', '实得配给', '入仓条数', '损失'],
      samples.map(({ option, t }) => [
        option,
        outcome[t.status],
        metrics(t).damage,
        t.hp,
        t.value,
        t.points,
        t.stash.length,
        t.lost,
      ]),
    ),
    table(
      [
        '方案',
        '房',
        '入场→离场 HP',
        '受伤',
        '装备普通 / 破甲',
        '刀 / 弩磨损',
        '战后刀 / 弩耐久',
        '铁片余量¹',
        '补给与修理',
      ],
      samples.flatMap(({ option, t }) =>
        t.rooms.map((r) => [
          option,
          r.room,
          r.startHp + ' → ' + r.hp,
          r.damage,
          ammo(r),
          wear(r),
          durability(r),
          quantity(r.before, 'scrap'),
          actions(r),
        ]),
      ),
    ),
    '¹ 铁片按整备完成、开战前的总库存统计。修理列为实补耐久 / 配方上限。战后休整和治疗可能使受伤与生命净变化不同。',
    table(
      [
        '方案',
        '房',
        '装弹器生效',
        '草药与空位',
        '上弦参数 s',
        '射击 ms',
        '开始上弦 ms',
        '完成 ms',
        '取消 ms',
        '首次对人起手 ms',
        '中庭缺箭原因或切刀原因',
      ],
      samples.flatMap(({ option, t }) =>
        t.rooms.slice(2).map((r) => {
          const l = r.pack!.layout;
          const log = r.pack!.trace;
          return [
            option,
            r.room,
            yes(l?.loader),
            space(r),
            l?.reloadSec.toFixed(3),
            shots(r)
              .map((s) => s.ms)
              .join(' / ') || null,
            starts(r)
              .map((s) => s.ms)
              .join(' / ') || null,
            log.reloaded.join(' / ') || null,
            log.canceled.join(' / ') || null,
            r.attacks.find((a) => a.target === 'player')?.ms,
            (r.room === 3 ? courtyard(t).reason : undefined) ?? log.switchReason,
          ];
        }),
      ),
    ),
  ];
}

function brokenRules(groups: Group[], row: StudyResult, phase: string, command: string) {
  const rows = groups.flatMap((g) => {
    const findings = new Map<string, string[]>();
    for (const { key, reason } of g.check.findings) {
      findings.set(key, [...(findings.get(key) ?? []), reason]);
    }
    const goal = row.study.goal;
    if (goal)
      for (const sample of g.observations) {
        const val = sample.metrics[goal.metric];
        if (!sample.exposed || val === null || (val >= goal.range[0] && val <= goal.range[1]))
          continue;
        const key = keyOf(sample.setup);
        findings.set(key, [...(findings.get(key) ?? []), '目标区间外，实测 ' + fmt(val)]);
      }
    return [...findings].map(([key, reasons]) => [
      phase,
      LABELS[g.option],
      key,
      reasons.join('，'),
    ]);
  });
  if (!rows.length) return [];
  const first = rows[0][2];
  return [
    '反例可按末尾四段条件复跑，例如 `' + command + ' --replay ' + first + '`。',
    table(['阶段', '方案', '复跑条件', '未通过原因'], rows),
  ];
}

function comparison(groups: Group[], phase: string) {
  const control = new Map(groups[0].observations.map((o) => [keyOf(o.setup), o]));
  const rows = groups.map((g) => {
    const e = g.check;
    return [
      phase,
      LABELS[g.option],
      ratio(g.trials),
      e.exposed,
      e.pairs,
      e.seeds,
      e.targetMean,
      e.reasons.join('，') || '通过',
    ];
  });
  const byStyle = groups.flatMap((g) => {
    const strategies = [...new Set(g.trials.map((t) => t.setup.strategy))];
    return strategies.map((strategy) => {
      const group = g.trials.filter((t) => t.setup.strategy === strategy);
      const obs = g.observations.filter((o) => o.setup.strategy === strategy);
      const delta = obs.map(
        (o) => o.metrics.damage! - control.get(keyOf(o.setup))!.metrics.damage!,
      );
      const rooms = group.flatMap((t) => t.rooms);
      const mid = group.flatMap((t) => t.rooms.slice(2, 3));
      const next = group.flatMap((t) => t.rooms.slice(3, 4));
      const trace = obs.map((o) => o.courtyard);
      const repairs = rooms.flatMap((r) => r.pack!.repairs);
      const restore = (id: string) => sum(repairs.filter((r) => r.id === id).map((r) => r.gain));
      const header = [LABELS[g.option], styles[strategy]];
      const missing = new Map<string, number>();
      for (const { reason } of trace)
        if (reason) missing.set(reason, (missing.get(reason) ?? 0) + 1);
      return {
        outcome: [
          ...header,
          ratio(group),
          count(group.map((t) => t.status === 'timeout')),
          mean(obs.map((o) => o.metrics.damage)),
          [-1, 0, 1].map((n) => delta.filter((d) => Math.sign(d) === n).length).join(' / '),
          mean(mid.map((r) => r.damage)),
          mean(
            group
              .filter((t) => t.rooms.length >= 4)
              .map((t) => sum(t.rooms.slice(3).map((r) => r.damage))),
          ),
          mean(group.map((t) => t.value)),
          mean(group.map((t) => t.points)),
          mean(group.map((t) => t.stash.length)),
        ],
        layout: [
          ...header,
          mid.length,
          count(mid.map((r) => r.pack!.layout?.loader)),
          count(mid.map((r) => r.pack!.layout?.grip)),
          count(mid.map((r) => r.pack!.layout?.conflict)),
          count(mid.map((r) => r.before.gear.green_herb)),
          next.length,
          mean(next.map((r) => r.before.gear.piercer ?? 0)),
          mean(
            next.map(
              (r) => r.before.condition.find((i) => i.id === 'simple_knife')?.durability ?? null,
            ),
          ),
        ],
        action: [
          ...header,
          both(mid.flatMap(starts).length, mid.flatMap((r) => r.pack!.trace.reloaded).length),
          count(trace.map((m) => m.secondHit)),
          count(trace.map((m) => m.thirdHit)),
          mean(trace.map((m) => m.followupMs)),
          both(count(trace.map((m) => m.ahead)), trace.filter((m) => m.ahead !== null).length),
          [...missing].map(([reason, n]) => reason + ' ×' + n).join('，') || null,
        ],
        cost: [
          ...header,
          both(sum(rooms.map((r) => r.net.bolt ?? 0)), sum(rooms.map((r) => r.net.piercer ?? 0))),
          both(
            sum(rooms.map((r) => r.wear.simple_knife ?? 0)),
            sum(rooms.map((r) => r.wear.crossbow ?? 0)),
          ),
          both(count(rooms.map((r) => r.actions.includes('craft_piercer'))), repairs.length),
          both(restore('simple_knife'), restore('crossbow')),
          sum(rooms.map((r) => r.net.green_herb ?? 0)),
          sum(rooms.map((r) => r.pack!.trace.healed)),
          count(rooms.map((r) => r.emergency)),
          count(group.map((t) => t.status === 'kia')),
        ],
      };
    });
  });
  return [
    table(
      ['阶段', '方案', '撤离 / 局数', '触发局', '有效配对', '有效种子', '目标均值', '同条件检查'],
      rows,
    ),
    table(
      [
        '方案',
        '打法',
        '撤离 / 局数',
        '超时',
        '累计受伤均值',
        '受伤少 / 平 / 多',
        '中庭受伤',
        '后两房受伤',
        '估值',
        '配给',
        '入仓条数',
      ],
      byStyle.map((r) => r.outcome),
    ),
    table(
      [
        '方案',
        '打法',
        '到中庭',
        '装弹器生效',
        '刀柄生效',
        '争格',
        '带草',
        '到第 4 房',
        '入场破甲矢均量',
        '入场刀耐久均值',
      ],
      byStyle.map((r) => r.layout),
    ),
    table(
      [
        '方案',
        '打法',
        '上弦开始 / 完成',
        '第二箭有效',
        '第三箭有效',
        '间隔 ms',
        '抢先 / 可比',
        '未射第二箭',
      ],
      byStyle.map((r) => r.action),
    ),
    table(
      [
        '方案',
        '打法',
        '净耗短矢 / 破甲',
        '磨损刀 / 弩',
        '制破甲 / 修理次数',
        '实补刀 / 弩',
        '耗草',
        '治疗 HP',
        '应急',
        '阵亡',
      ],
      byStyle.map((r) => r.cost),
    ),
  ];
}

function section(row: StudyResult, ref: Reference, command: string, replay?: string) {
  const { study, search, verify, replicate, decision, selected } = row;
  const cmd = command + ' --case ' + study.id;
  const refs = study.references
    .map((id) => ref.items.find((i) => i.id === id)!)
    .map((i) => '[' + i.label + '](' + i.source + ')')
    .join('、');
  const plan =
    study.mode === 'material'
      ? '第 2 房均造弩。制破甲矢要多用一份铁片。每房最多修一次，修刀要缺满一次修理量，优先修弩时只要弩已磨损就先修弩。'
      : study.mode === 'capacity'
        ? '中庭前双方都合成刀柄和装弹器。只有草药和装弹器不能兼带时才二选一，下一房有空位即兼带。没有争格的中庭不为该目标提供证据。'
        : '中庭前均合成装弹器，装备、弹种和坐标相同。仅中庭朝弩的方案从第 4 房起转回空格。' +
          (study.stopAfterTwo
            ? '双方弩手在中庭射出第二箭后主动切刀，未射出的弩矢保留到下一房。'
            : '');
  const lines = [
    '## ' + study.id + ' · ' + fmt(study.label),
    '**' + decision.note + '。** 首房' + choices[study.choice] + '。' + plan,
    '参考案例为' + refs + '。' + goalText(study),
    '`' + cmd + '`',
  ];
  if (!replay)
    lines.push('### 搜索', ...comparison(search, '搜索'), ...brokenRules(search, row, '搜索', cmd));
  if (verify.length)
    lines.push(
      '### 独立复核 · ' + LABELS[selected!],
      ...comparison(verify, '复核'),
      ...brokenRules(verify, row, '复核', cmd),
    );
  else if (!replay) lines.push('本组没有锁定方案，未使用候选复核种子。');
  if (replicate.length && study.mode === 'orientation')
    lines.push(
      '### 固定复测 · 不参与推荐',
      '只复测配置预先指定的一组朝向。另用种子 ' +
        study.replicate!.seeds.join('、') +
        '，沿用同一目标和约束。结果不参与筛选或复核。',
      ...comparison(replicate, '固定复测'),
      ...brokenRules(replicate, row, '固定复测', cmd),
    );
  const key = replay ?? keyOf(search[0].trials[0].setup);
  lines.push(...example(search, key, cmd));
  if (!replay && verify.length)
    lines.push(...example(verify, keyOf(verify[0].trials[0].setup), cmd));
  return lines;
}

export function formatBackpack(report: PackReport, ref: Reference, configArg = '') {
  const { cfg, studies, replay, total, audit } = report;
  const trials = studies
    .flatMap((s) => [...s.search, ...s.verify, ...s.replicate])
    .flatMap((g) => g.trials);
  const command = 'pnpm balance -- --backpack' + (configArg ? ' ' + configArg : '');
  const lines = [
    '# 封锁异域 · 五房背包' + (replay ? '复跑' : '试算'),
    '共 ' +
      total +
      ' 局。撤离 ' +
      count(trials.map((t) => t.won)) +
      ' 局，阵亡 ' +
      count(trials.map((t) => t.status === 'kia')) +
      ' 局，超时 ' +
      count(trials.map((t) => t.status === 'timeout')) +
      ' 局。每个方案分别计局，同种子会多次使用。正式参数与档案保持原样。',
    table(
      ['案例', '对照', '搜索锁定', '结论'],
      studies.map((s) => [
        s.study.id,
        LABELS[s.study.options[0]],
        s.selected ? LABELS[s.selected] : null,
        s.decision.note,
      ]),
    ),
    '[配置快照](experiment.json) · [逐房库存、战斗、结算与约束明细](details.json)',
    '已对账 ' +
      audit.rooms +
      ' 个房间。射击 ' +
      audit.shots +
      ' 次，净耗 ' +
      audit.ammo +
      ' 支，首房后合成 ' +
      audit.crafts +
      ' 次，修理 ' +
      audit.repairs +
      ' 次，使用绿草 ' +
      audit.herbs +
      ' 份，实补 ' +
      audit.healed +
      ' HP。上弦 ' +
      audit.reloads +
      ' 次，完成 ' +
      audit.completed +
      ' 次，取消 ' +
      audit.canceled +
      ' 次。',
    '新档无升级，路线 ' +
      cfg.route.join(' → ') +
      '。固定 20 Hz 输入、60 Hz 引擎，远程在朝向正确、无遮挡时假设命中躯干。结果用于比较方案，不能推算真人胜率。',
  ];
  if (!replay)
    lines.push(
      '搜索种子 ' +
        cfg.search.join('、') +
        '。预留复核种子 ' +
        cfg.verify.join('、') +
        '。全部目标和容差仅为试算假设。先检查对照，再按配置顺序选第一个合格方案。每个目标至少要有两个独立种子的有效配对，所有有效观测都需落入目标区间，逐对检查退步。锁定后只复核对照及入选方案，失败即止。',
      '### 读表方法',
      '- 撤离、累计受伤、估值、配给及入仓包括所有局。分段受伤取实际到达该段的局均值。少、平、多按同种子同打法与对照比较。阵亡无带出，累计受伤仍计入。\n' +
        '- 摆放与动作看第 3 房，另列第 4 房整备后装备盘上的破甲矢和刀耐久。触发局按制矢、装弹器摆放并备足同种弩矢、真实争格分别判断。近战仍检查约束。有效箭需造成扣血或削盾。抢先要求第二箭早于首次对玩家起手，只统计两件事都发生的局。目标均值仅含有效配对，动作表按各自实际出手计。缺测不作零，0 / 0 表示没有可比记录。\n' +
        '- 消耗表是本组五房累计量。制破甲矢、修理各耗一份铁片。治疗按实际回血计。完整细节与单局命令在各案例下。',
    );
  for (const row of studies) lines.push(...section(row, ref, command, replay));
  if (!replay)
    lines.push(
      '## 参考数据与本地估算',
      '《背包乱斗》' +
        ref.version +
        '，' +
        ref.checkedOn +
        ' 整理，共 ' +
        ref.items.length +
        ' 件样本。下表按直接材料逐件相加。省格不保证能摆下，参考价格不会写入本项目。',
      table(
        ['合成品', '原料金币', '成品金币', '材料总格', '节省格数'],
        recipeCosts(ref).map((x) => [
          '[' + x.label + '](' + x.source + ')',
          x.cost,
          x.price,
          x.cells,
          x.freed,
        ]),
      ),
    );
  return lines.join('\n\n') + '\n';
}
