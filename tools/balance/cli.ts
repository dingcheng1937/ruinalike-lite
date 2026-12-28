import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { damageBand, readCatalog, shieldEstimate } from './catalog.ts';
import { experimentSchema } from './config.ts';
import { formatCatalog, formatReplay, formatReport } from './report.ts';
import { runExperiment } from './search.ts';
import { ALL_CHOICES, runTrial, type Choice, type Setup } from './trial.ts';
import { parseBackpack } from './backpack/config.ts';
import { readReference } from './backpack/reference.ts';
import { formatBackpack } from './backpack/report.ts';
import { runBackpack } from './backpack/study.ts';

const here = dirname(fileURLToPath(import.meta.url));
const destination = resolve(here, '../../artifacts/reports/roguelite-balance');
const HELP = [
  '封锁异域 · 五房数值试算（只写开发报告）',
  'pnpm balance                                     运行全部试点',
  'pnpm balance -- --catalog                         只导出数值目录',
  'pnpm balance -- --target shield_guard --hits 3    估算每击需实际扣血的范围',
  'pnpm balance -- --case box                        只搜索一个案例',
  'pnpm balance -- --config my-cases.json            读取自定义试验',
  'pnpm balance -- --replay 17/crossbow/trade/fixed  复跑一次现值',
  'pnpm balance -- --case box --replay 17/crossbow/trade/fixed --value 2',
  '默认案例为 box、crossbow、shield。复跑格式为 种子/打法/首房选择/补给策略。',
  'pnpm balance -- --backpack                        试算材料、朝向与占格',
  'pnpm balance -- --backpack --case aim --replay 17/crossbow/trade/fixed',
  '背包案例为 iron、aim、space、reserve，可用 --config 指定背包试验 JSON。',
].join('\n');

function replaySetup(input: string): Setup {
  const [raw, strategy, choice, supply, ...flags] = input.split('/');
  const seed = Number(raw);
  const validFlags = new Set(['d10', 'prologue']);
  if (
    !/^\d+$/.test(raw) ||
    !Number.isInteger(seed) ||
    seed < 1 ||
    seed > 0x7fffffff ||
    flags.length > 2 ||
    new Set(flags).size !== flags.length ||
    flags.some((f) => !validFlags.has(f)) ||
    (strategy !== 'crossbow' && strategy !== 'melee' && strategy !== 'pistol_hybrid') ||
    !ALL_CHOICES.includes(choice as Choice) ||
    (supply !== 'fixed' && supply !== 'refill')
  )
    throw new Error(
      '复跑参数无效。示例为 17/crossbow/trade/fixed 或 17/pistol_hybrid/trade/fixed/prologue',
    );
  return {
    seed,
    strategy,
    choice: choice as Choice,
    supply,
    ...(flags.includes('prologue') ? { start: 'prologue' as const } : {}),
    ...(flags.includes('d10') ? { depth: 10 as const } : {}),
  };
}

function backpack(config?: string, id?: string, replay?: string) {
  if (replay && !id) throw new Error('背包复跑需用 --case 选择一个案例');
  const ref = readReference();
  const path = config ? resolve(config) : join(here, 'backpack', 'pilot.json');
  const cfg = parseBackpack(JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')), ref);
  if (id) {
    cfg.cases = cfg.cases.filter((c) => c.id === id);
    if (!cfg.cases.length) throw new Error('未找到背包案例 ' + id);
  }
  const result = runBackpack(cfg, replay ? replaySetup(replay) : undefined);
  const folder = resolve(
    here,
    '../../artifacts/reports/backpack-design',
    config ? 'custom' : '',
    id ? 'case-' + id : '',
    replay ? 'replay' : '',
  );
  const snapshot = join(folder, 'experiment.json');
  const arg = config ? '--config ' + relative(process.cwd(), snapshot).replaceAll('\\', '/') : '';
  const report = formatBackpack(result, ref, arg);
  mkdirSync(folder, { recursive: true });
  writeFileSync(snapshot, JSON.stringify(cfg, null, 2) + '\n');
  writeFileSync(
    join(folder, 'details.json'),
    JSON.stringify({ format: 1, reference: ref.version, ...result }) + '\n',
  );
  writeFileSync(join(folder, 'report.md'), report);
  console.log('已完成背包试算 ' + result.total + ' 局。正式数值未变。');
  for (const s of result.studies) console.log(s.study.id + ' · ' + s.decision.note);
  console.log('报告 ' + relative(process.cwd(), join(folder, 'report.md')));
}

function main(args: string[]) {
  const { values: v } = parseArgs({
    args: args[0] === '--' ? args.slice(1) : args,
    options: {
      help: { type: 'boolean', short: 'h' },
      catalog: { type: 'boolean' },
      backpack: { type: 'boolean' },
      config: { type: 'string' },
      case: { type: 'string' },
      replay: { type: 'string' },
      value: { type: 'string' },
      target: { type: 'string' },
      hits: { type: 'string' },
    },
  });
  if (v.help) {
    console.log(HELP);
    return;
  }
  if (Object.values(v).some((val) => val === '')) throw new Error('参数不能为空');
  if (v.backpack) {
    if (v.catalog || v.target || v.hits || v.value)
      throw new Error('背包方案不能叠加目录查询或数值候选');
    return backpack(v.config, v.case, v.replay);
  }
  const catalog = readCatalog();
  if (v.catalog || v.target || v.hits) {
    if (v.config || v.case || v.replay || v.value) throw new Error('请分开使用目录查询与试算参数');
    if (v.target || v.hits) {
      const enemy = catalog.enemies.find((e) => e.id === v.target);
      if (!enemy || !v.hits)
        throw new Error('请同时指定有效的 --target 敌人 ID 和 --hits 命中次数');
      const band = damageBand(enemy.maxHp, Number(v.hits));
      console.log(
        enemy.name +
          '，生命 ' +
          enemy.maxHp +
          '，护盾 ' +
          enemy.maxShield +
          '。仅计算生命，每次实际扣血需相等。',
      );
      console.log(
        band
          ? '恰好 ' +
              v.hits +
              ' 击所需的每击掉血量为 ' +
              band.min +
              (band.max === null ? ' 以上' : '–' + band.max) +
              '。'
          : '不存在恰好满足条件的整数伤害。',
      );
      if (enemy.maxShield) {
        const { perShot, shieldBand, weaponBand } = shieldEstimate(enemy.maxShield, Number(v.hits));
        console.log('假定破甲矢连续正面命中躯干，无配件、倒地或回盾。');
        console.log(
          '现有简易弩每箭可削盾 ' +
            perShot +
            '，恰好 ' +
            v.hits +
            ' 箭破盾对应护盾 ' +
            shieldBand.min +
            '–' +
            shieldBand.max +
            '。',
        );
        console.log(
          weaponBand
            ? '保留当前护盾，简易弩基础伤害应为 ' +
                weaponBand.min +
                (weaponBand.max === null ? ' 以上' : '–' + weaponBand.max) +
                '。'
            : '现有取整规则下无可行的弩伤害整数值。',
        );
      }
      if (!v.catalog) return;
    }
    mkdirSync(destination, { recursive: true });
    writeFileSync(join(destination, 'catalog.md'), formatCatalog(catalog));
    console.log('数值目录已生成 ' + join(destination, 'catalog.md'));
    return;
  }
  const path = v.config ? resolve(v.config) : join(here, 'pilot.json');
  const parsed = experimentSchema.safeParse(
    JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')),
  );
  if (!parsed.success)
    throw new Error(parsed.error.issues.map((i) => i.path.join('.') + ' ' + i.message).join('\n'));
  const cfg = parsed.data;
  if (v.case) {
    cfg.studies = cfg.studies.filter((s) => s.id === v.case);
    if (!cfg.studies.length) throw new Error('未找到案例 ' + v.case);
  }
  if (v.value && (!v.case || !v.replay)) throw new Error('--value 只用于带 --case 的单局复跑');
  if (v.replay) {
    const setup = replaySetup(v.replay);
    const study = cfg.studies[0];
    const value = Number(v.value);
    if (v.value && (!study.values.includes(value) || !study.choices.includes(setup.choice)))
      throw new Error('复跑仅允许案例中声明的候选值与首房选择');
    const trial = runTrial(setup, v.value ? { parameter: study.parameter, value } : undefined);
    const baseline = v.value ? runTrial(setup) : undefined;
    const report = formatReplay(trial, baseline);
    const folder = join(destination, 'replay');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'trial.json'), JSON.stringify({ trial, baseline }, null, 2) + '\n');
    writeFileSync(join(folder, 'report.md'), report);
    console.log(report + '明细已生成 ' + join(folder, 'trial.json'));
    return;
  }
  const folder = join(destination, v.config ? 'custom' : '', v.case ? 'case-' + v.case : '');
  const result = runExperiment(cfg);
  const configPath = join(folder, 'experiment.json');
  const report = formatReport(
    result,
    v.config ? '--config ' + relative(process.cwd(), configPath).replaceAll('\\', '/') + ' ' : '',
  );
  mkdirSync(folder, { recursive: true });
  if (v.config) writeFileSync(configPath, JSON.stringify(cfg, null, 2) + '\n');
  writeFileSync(join(folder, 'catalog.md'), formatCatalog(catalog));
  writeFileSync(
    join(folder, 'details.json'),
    JSON.stringify({ format: 1, catalog, ...result }) + '\n',
  );
  writeFileSync(join(folder, 'report.md'), report);
  console.log('已完成 ' + (result.baseline.length + result.details.length) + ' 局。正式数值未变。');
  for (const s of result.studies)
    console.log(s.study.id + ' · 现值 ' + s.original + ' · ' + s.decision.note);
  console.log('报告 ' + relative(process.cwd(), join(folder, 'report.md')));
}
try {
  main(process.argv.slice(2));
} catch (error) {
  console.error('试算失败 · ' + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
}
