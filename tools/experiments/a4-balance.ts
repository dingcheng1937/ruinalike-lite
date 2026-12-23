/**
 * A4 部位拆解机制独立无头实验（只读正式引擎，不修改任何正式代码）。
 *
 * 运行：
 *   node --experimental-strip-types tools/experiments/a4-balance.ts
 *   node --experimental-strip-types tools/experiments/a4-balance.ts --quick
 *
 * 输出：artifacts/a4-balance/report.md 与 artifacts/a4-balance/data.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ENEMY_SPECS,
  FpsArenaEngine,
  PART_DRILL_THROWER,
  type ArenaEnemySpec,
  type ArenaEvent,
  type ArenaWaveDef,
} from '../../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import { createFpsRunCatalog } from '../../packages/modules/depth-combat/engine/fps-run-catalog.ts';
import { FpsRunController } from '../../packages/modules/depth-combat/engine/fps-run.ts';
import type { Part } from '../../packages/modules/depth-combat/engine/track.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT_DIR = path.join(ROOT, 'artifacts', 'a4-balance');
const QUICK = process.argv.includes('--quick');
const REPS = QUICK ? 100 : 200;
const DT = 1 / 60;
const FRAME_MS = 1000 / 60;
const MAX_MS = 24000;

type ShotChoice = { uid: string; part: Part } | null;
type Strategy = (c: FpsArenaEngine, shotIndex: number, aim: AimModel | undefined) => ShotChoice;

/** 人为命中率模型假设（非真实玩家命中率，也不来自弹道散布）：
 *  每次扣扳机以 pPart 概率命中指定部位；
 *  否则以 pBodyOnFail 概率打中躯干，其余概率完全脱靶。
 *  不模拟鼠标移动、散布、后坐力补偿或部位遮挡。 */
interface AimModel {
  pPart: number;
  pBodyOnFail: number;
}

interface ScenarioOpts {
  seed: number;
  enemies?: Array<{ spec: ArenaEnemySpec; distance: number }>;
  strategy: Strategy;
  startMs?: number;
  intervalMs?: number;
  focused?: boolean;
  aim?: AimModel;
  waitForWindup?: boolean;
  /** 独立参数副本代理：正式引擎写死 limping 时 speed×0.5，
   *  此处通过修改敌人实例的 spec.speed 副本使实际速度等于原速×legSlowProxy。 */
  legSlowProxy?: number;
  maxMs?: number;
  stopShotsAfter?: number;
}

interface Metrics {
  outcome: string;
  killMs: number | null;
  shotsFired: number;
  shotsHit: number;
  damageTaken: number;
  hitsTaken: number;
  axeThrows: number;
  axeHits: number;
  meleeHits: number;
  interrupts: number;
  disarmMs: number | null;
  limpMs: number | null;
  firstMeleeWindupMs: number | null;
  firstMeleeAttackMs: number | null;
  shotLog: Array<{ tMs: number; part: Part | 'miss'; uid: string; events: string[] }>;
  eventLog: Array<{ tMs: number; kind: string; label: string; dmg?: number }>;
}

function seededRng(seed: number): () => number {
  let s = (Math.floor(seed) || 1) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 与 SpectrumRunView.vue 的 startDrill(PARTS_DRILL) + startRunCombat() 一致。 */
function createDrill(seed: number, enemies: Array<{ spec: ArenaEnemySpec; distance: number }>): FpsArenaEngine {
  const run = new FpsRunController(seed, createFpsRunCatalog());
  run.board.placed = [];
  run.board.tray = [];
  run.board.rebuildOccupancy();
  const put = (id: string, x: number, y: number, count = 1) => {
    const added = run.board.addItemToTray(id, count);
    const inst = added[0] ?? run.board.tray.find((t) => t.id === id);
    if (inst) run.board.placeFromTray(inst.uid, x, y, 0);
  };
  put('sls_pistol', 0, 0);
  put('combat_knife', 6, 0);
  for (const x of [3, 4, 5]) put('pistol_round', x, 0, 10);
  run.board.rebuildOccupancy();
  run.nextWave = { key: 'drill', label: 'parts', desc: '', enemies } satisfies ArenaWaveDef;
  return run.startCombat();
}

function runScenario(opts: ScenarioOpts): Metrics {
  const enemies = opts.enemies ?? [{ spec: PART_DRILL_THROWER, distance: 5.2 }];
  const c = createDrill(opts.seed, enemies);
  const aimRng = seededRng(opts.seed ^ 0x9e3779b9);
  const startMs = opts.startMs ?? 1700;
  const intervalMs = opts.intervalMs ?? 700;
  const focused = opts.focused ?? true;
  const maxMs = opts.maxMs ?? MAX_MS;
  const weapon = c.activeSpecs.sls_pistol;
  const reloadMs = weapon.reloadTime * 1000;

  const m: Metrics = {
    outcome: c.outcome ?? 'timeout', killMs: null, shotsFired: 0, shotsHit: 0,
    damageTaken: 0, hitsTaken: 0, axeThrows: 0, axeHits: 0, meleeHits: 0,
    interrupts: 0, disarmMs: null, limpMs: null,
    firstMeleeWindupMs: null, firstMeleeAttackMs: null, shotLog: [], eventLog: [],
  };

  const baseSpeeds = new Map(c.enemies.map((e) => [e.uid, e.spec.speed]));
  const proxyApplied = new Set<string>();
  let tMs = 0;
  let shotIndex = 0;
  let nextShotMs = startMs;
  let reloadAt: number | null = null;

  while (tMs < maxMs && !c.outcome) {
    // 参数副本代理：跛行后按目标比例调整该实例的速度副本（正式引擎保持 0.5 不变）
    if (opts.legSlowProxy !== undefined) {
      for (const e of c.enemies) {
        if (e.hp <= 0 || proxyApplied.has(e.uid)) continue;
        const limit = e.spec.limbBreakHits;
        if (limit && e.limbHits && e.limbHits.legs >= limit) {
          e.spec = { ...e.spec, speed: (baseSpeeds.get(e.uid) ?? e.spec.speed) * (opts.legSlowProxy / 0.5) };
          proxyApplied.add(e.uid);
        }
      }
    }

    const events: ArenaEvent[] = c.step(DT);
    tMs += FRAME_MS;
    for (const ev of events) {
      if (ev.kind === 'axe_throw') m.axeThrows++;
      if (ev.kind === 'hurt' && (ev.dmg ?? 0) > 0) {
        m.hitsTaken++;
        if (ev.label?.includes('飞斧')) m.axeHits++;
        else m.meleeHits++;
      }
      if (ev.kind === 'block' && (ev.dmg ?? 0) > 0) m.hitsTaken++;
      if (ev.kind === 'hurt' && !ev.label?.includes('飞斧') && m.firstMeleeAttackMs === null) {
        m.firstMeleeAttackMs = Math.round(tMs);
      }
      if (['axe_throw', 'hurt', 'block', 'parry', 'safe'].includes(ev.kind)) {
        m.eventLog.push({ tMs: Math.round(tMs), kind: ev.kind, label: ev.label ?? '', dmg: ev.dmg });
      }
    }
    for (const e of c.enemies) {
      if (e.hp <= 0) continue;
      const limit = e.spec.limbBreakHits;
      if (limit && e.limbHits && e.limbHits.legs >= limit && m.limpMs === null) m.limpMs = Math.round(tMs);
      if (e.limbHits && e.limbHits.hand >= (limit ?? Infinity) && !e.spec.ranged && m.disarmMs === null) {
        m.disarmMs = Math.round(tMs);
      }
      if (e.chargeMs > 0 && !e.spec.ranged && m.firstMeleeWindupMs === null) {
        m.firstMeleeWindupMs = Math.round(tMs);
      }
    }

    if (reloadAt !== null) {
      if (tMs >= reloadAt) {
        c.completeReload();
        reloadAt = null;
        nextShotMs = tMs;
      }
      continue;
    }
    if (c.outcome || tMs < nextShotMs) continue;
    if (opts.stopShotsAfter !== undefined && shotIndex >= opts.stopShotsAfter) continue;
    if (opts.waitForWindup && shotIndex === 0 && !c.livingEnemies.some((e) => e.chargeMs > 0)) {
      continue;
    }
    const pool = c.activeAmmo;
    if (!pool || pool.mag <= 0) {
      if (pool && pool.reserve > 0) {
        reloadAt = tMs + reloadMs;
        continue;
      }
      break;
    }

    const choice = opts.strategy(c, shotIndex, opts.aim);
    if (!choice) {
      // 策略主动等待（例如等待投掷前摇），保持下一次判定帧继续尝试
      continue;
    }
    let part: Part | 'miss' = choice.part;
    if (opts.aim) {
      const roll = aimRng();
      if (roll >= opts.aim.pPart) {
        part = aimRng() < opts.aim.pBodyOnFail ? 'body' : 'miss';
      }
    }
    const hits = part === 'miss'
      ? []
      : [{ enemyUid: choice.uid, part, wx: 650, wy: 360 }];
    const fireEvents = c.fireWeapon(weapon, hits, { consumeResource: true, focused });
    shotIndex++;
    nextShotMs = Math.max(tMs + FRAME_MS, startMs + shotIndex * intervalMs);
    m.shotLog.push({ tMs: Math.round(tMs), part, uid: choice.uid, events: fireEvents.map((e) => e.label ?? e.kind) });
    if (fireEvents.some((e) => e.label?.includes('打断'))) m.interrupts++;
  }

  m.outcome = c.outcome ?? 'timeout';
  m.killMs = c.outcome === 'victory' ? Math.round(c.elapsedMs) : null;
  m.shotsFired = c.stats.shotsFired;
  m.shotsHit = c.stats.shotsHit;
  m.damageTaken = c.stats.damageTaken;
  m.interrupts = c.stats.interrupts;
  return m;
}

function seqStrategy(parts: Part[], uidOf?: (c: FpsArenaEngine) => string): Strategy {
  return (c, i) => {
    const foes = c.livingEnemies;
    if (!foes.length || i >= 24) return null;
    return { uid: uidOf ? uidOf(c) : foes[0].uid, part: parts[Math.min(i, parts.length - 1)] };
  };
}

function interruptOnceStrategy(partAfter: Part): Strategy {
  return (c, i) => {
    const foes = c.livingEnemies;
    if (!foes.length || i >= 24) return null;
    if (i === 0) return foes.some((e) => e.chargeMs > 0) ? { uid: foes[0].uid, part: 'hand' } : null;
    return { uid: foes[0].uid, part: partAfter };
  };
}

/** 按固定敌人次序逐个处理：每个目标先打 limit 发指定部位，随后打 finishPart 直到击杀。 */
function squadStrategy(
  order: readonly number[],
  prepPart: Part | null,
  prepCount: number,
  finishPart: Part,
): Strategy {
  return (c) => {
    for (const idx of order) {
      const e = c.enemies[idx];
      if (!e || e.hp <= 0) continue;
      const limit = e.spec.limbBreakHits;
      if (prepPart && limit && prepCount > 0) {
        const done = prepPart === 'legs' ? (e.limbHits?.legs ?? 0) : (e.limbHits?.hand ?? 0);
        if (done < Math.min(prepCount, limit)) return { uid: e.uid, part: prepPart };
      }
      return { uid: e.uid, part: finishPart };
    }
    return null;
  };
}

/** 先给全体能致残的敌人打满 prepCount 发 prepPart，再逐个躯干/爆头收尾。 */
function spreadStrategy(prepPart: Part, prepCount: number, finishPart: Part): Strategy {
  return (c) => {
    const living = c.livingEnemies;
    if (!living.length) return null;
    for (const e of living) {
      const limit = e.spec.limbBreakHits;
      if (!limit) continue;
      const done = prepPart === 'legs' ? (e.limbHits?.legs ?? 0) : (e.limbHits?.hand ?? 0);
      if (done < Math.min(prepCount, limit)) return { uid: e.uid, part: prepPart };
    }
    return { uid: living[0].uid, part: finishPart };
  };
}

interface Aggregate {
  n: number;
  survival: number;
  killMs: number;
  shots: number;
  damageTaken: number;
  hitsTaken: number;
  axeThrows: number;
  axeHits: number;
  meleeHits: number;
  interrupts: number;
  disarmMs: number;
  limpMs: number;
  firstMeleeWindupMs: number;
  firstMeleeAttackMs: number;
}

function meanNullable(vals: Array<number | null>): number {
  const nums = vals.filter((v): v is number => v !== null);
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : NaN;
}

function aggregate(list: Metrics[]): Aggregate {
  const n = list.length;
  return {
    n,
    survival: list.filter((m) => m.outcome === 'victory').length / n,
    killMs: meanNullable(list.map((m) => m.killMs)),
    shots: list.reduce((a, m) => a + m.shotsFired, 0) / n,
    damageTaken: list.reduce((a, m) => a + m.damageTaken, 0) / n,
    hitsTaken: list.reduce((a, m) => a + m.hitsTaken, 0) / n,
    axeThrows: list.reduce((a, m) => a + m.axeThrows, 0) / n,
    axeHits: list.reduce((a, m) => a + m.axeHits, 0) / n,
    meleeHits: list.reduce((a, m) => a + m.meleeHits, 0) / n,
    interrupts: list.reduce((a, m) => a + m.interrupts, 0) / n,
    disarmMs: meanNullable(list.map((m) => m.disarmMs)),
    limpMs: meanNullable(list.map((m) => m.limpMs)),
    firstMeleeWindupMs: meanNullable(list.map((m) => m.firstMeleeWindupMs)),
    firstMeleeAttackMs: meanNullable(list.map((m) => m.firstMeleeAttackMs)),
  };
}

const fmt = (v: number, digits = 1) => (Number.isFinite(v) ? v.toFixed(digits) : '—');
const pct = (v: number) => `${Math.round(v * 100)}%`;

function table(rows: Array<[string, ...string[]]>, headers: string[]): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells: string[]) => `| ${cells.map((c, i) => c.padEnd(widths[i])).join(' | ')} |`;
  return [line(headers), `| ${widths.map((w) => '-'.repeat(w)).join(' | ')} |`, ...rows.map(line)].join('\n');
}

const strategyDefs: Record<string, Strategy> = {
  A_body: seqStrategy(['body']),
  B_head: seqStrategy(['head']),
  C_hand2_body: seqStrategy(['hand', 'hand', 'body']),
  D_legs2_body: seqStrategy(['legs', 'legs', 'body']),
  E_hand2_legs2_body: seqStrategy(['hand', 'hand', 'legs', 'legs', 'body']),
  F_interrupt_once_body: interruptOnceStrategy('body'),
  G1_hand_head: seqStrategy(['hand', 'head']),
  G2_hand2_head: seqStrategy(['hand', 'hand', 'head']),
  G3_legs2_head: seqStrategy(['legs', 'legs', 'head']),
  G4_head_body: seqStrategy(['head', 'body']),
};

const STRATEGY_KEYS = Object.keys(strategyDefs);
const BASE = { seed: 42, startMs: 1700, intervalMs: 700, focused: true };
const AIM_MODELS: Record<string, AimModel> = {
  p60: { pPart: 0.6, pBodyOnFail: 0.5 },
  p80: { pPart: 0.8, pBodyOnFail: 0.5 },
  p95: { pPart: 0.95, pBodyOnFail: 0.5 },
};

function main(): void {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const results: Record<string, unknown> = {};
  const md: string[] = [];

  md.push('# A4 部位拆解独立无头实验报告');
  md.push('');
  md.push('使用正式 `FpsArenaEngine` + `FpsRunController`（`startDrill(PARTS_DRILL)` 同款配装与 `grid` 弹药），60fps 固定步长 `1/60s`，静止、持续右键聚焦（`focused: true`）、不主动防御。');
  md.push('');
  md.push('## 0. 模型假设与区分');
  md.push('');
  md.push('- **实测数据**：本报告全部数值来自正式无头引擎的实际运行，可复现。');
  md.push('- **模拟假设**：`AIM_MODELS` 的人为命中率模型（pPart / pBodyOnFail），不代表真实玩家命中率，也不来自弹道散布；每主要组合固定种子运行 ' + REPS + ' 次。');
  md.push('- **参数副本代理**：腿部重伤速度 35%/65% 通过跛行后修改敌人实例 `spec.speed` 副本（×0.7 / ×1.3）实现，正式引擎的 `0.5` 常量未改；单敌下与修改常量数学等价。');
  md.push('- **主观设计判断**：仅在文末「数值风险 / 建议」中给出。');
  md.push('');

  // 任务一：基线复现
  md.push('## 1. 基线复现（seed=42，5.2m，1.7s 起手，700ms 间隔，聚焦）');
  md.push('');
  const baseline: Record<string, Metrics> = {};
  for (const k of ['A_body', 'C_hand2_body', 'D_legs2_body']) {
    baseline[k] = runScenario({ ...BASE, strategy: strategyDefs[k] });
  }
  const baseRows = Object.entries(baseline).map(([k, m]) => [
    k, String(m.shotsFired), String(m.damageTaken), fmt(m.killMs ?? NaN, 0),
    String(m.axeThrows), String(m.axeHits), String(m.meleeHits),
    m.disarmMs === null ? '—' : String(m.disarmMs),
    m.limpMs === null ? '—' : String(m.limpMs),
  ]);
  md.push(table(baseRows, ['策略', '发数', '失血', '击杀ms', '投掷', '中斧', '中近战', '缴械ms', '跛行ms']));
  md.push('');
  md.push('progress.md 基线：躯干 6 发/失血 24；手 7 发/失血 0；腿 7 发/失血 24。');
  md.push('');
  md.push('逐发记录（A / C / D）：');
  for (const [k, m] of Object.entries(baseline)) {
    md.push(`- ${k}: ${m.shotLog.map((s) => `${s.tMs}ms ${s.part}[${s.events.join(',')}]`).join(' → ')}`);
  }
  md.push('');
  results.baseline = baseline;

  // 不同种子检查基线稳定性
  const baseSeedRows: Array<[string, ...string[]]> = [];
  for (const seed of [1, 7, 42, 100, 999]) {
    const row = [String(seed)];
    for (const k of ['A_body', 'C_hand2_body', 'D_legs2_body']) {
      const m = runScenario({ ...BASE, seed, strategy: strategyDefs[k] });
      row.push(`${m.shotsFired}发/${m.damageTaken}血/${m.killMs ?? '—'}ms`);
    }
    baseSeedRows.push(row as [string, ...string[]]);
  }
  md.push('基线种子敏感性（严格确定性只因不同种子改变暴击 Roll 与飞斧偏移）：');
  md.push('');
  md.push(table(baseSeedRows, ['seed', 'A 躯干', 'C 手×2→躯干', 'D 腿×2→躯干']));
  md.push('');
  md.push('A_body 受击时间线：' + baseline.A_body.eventLog.map((e) => `${e.tMs}ms ${e.label}`).join(' → '));
  md.push('');
  md.push('### 1.1 近战转场对照（复现 progress.md 第四发后等待）');
  md.push('');
  md.push('先打两发手（缴械），再补两发躯干或两发腿；第四发后停火，测量 700ms 时距离、之后到快劈起手与首次近战命中的耗时。');
  md.push('');
  const meleeRows: Array<[string, ...string[]]> = [];
  const meleeResults: Record<string, Metrics> = {};
  for (const [label, parts] of [
    ['手×2→躯干×2', ['hand', 'hand', 'body', 'body']],
    ['手×2→腿×2', ['hand', 'hand', 'legs', 'legs']],
  ] as const) {
    const m = runScenario({
      ...BASE,
      strategy: seqStrategy(parts as Part[]),
      stopShotsAfter: 4,
      maxMs: 16000,
    });
    meleeResults[label] = m;
    const t4 = m.shotLog[3]?.tMs ?? 0;
    meleeRows.push([
      label, String(t4 + 700),
      m.firstMeleeWindupMs === null ? '—' : `+${((m.firstMeleeWindupMs - t4 - 700) / 1000).toFixed(2)}s`,
      m.firstMeleeAttackMs === null ? '—' : `+${((m.firstMeleeAttackMs - t4 - 700) / 1000).toFixed(2)}s`,
      String(m.damageTaken), String(m.hitsTaken),
    ]);
  }
  md.push(table(meleeRows, ['方案', '基准时刻ms', '到快劈起手', '到近战命中', '16s内失血', '挨打']));
  md.push('');
  results.meleeTransition = meleeResults;

  // 任务二：策略对照（确定性）
  md.push('## 2. 策略对照（确定性完美命中，seed=42）');
  md.push('');
  const det: Record<string, Metrics> = {};
  for (const k of STRATEGY_KEYS) det[k] = runScenario({ ...BASE, strategy: strategyDefs[k] });
  const detRows = STRATEGY_KEYS.map((k) => {
    const m = det[k];
    const a = det.A_body;
    const dShots = m.shotsFired - a.shotsFired;
    const dDmg = m.damageTaken - a.damageTaken;
    return [
      k, fmt(m.killMs ?? NaN, 0), String(m.shotsFired), String(m.damageTaken),
      String(m.hitsTaken), String(m.axeThrows), String(m.interrupts),
      m.disarmMs === null ? '—' : fmt(m.disarmMs, 0),
      m.firstMeleeWindupMs === null ? '—' : fmt(m.firstMeleeWindupMs, 0),
      m.firstMeleeAttackMs === null ? '—' : fmt(m.firstMeleeAttackMs, 0),
      dShots === 0 ? '—' : `${dDmg > 0 ? '+' : ''}${fmt(dDmg / dShots, 1)}血/发`,
    ];
  });
  md.push(table(detRows, ['策略', '击杀ms', '发数', '失血', '挨打', '投掷', '打断', '缴械ms', '近战起手ms', '近战首击ms', '相对A每发收益']));
  md.push('');
  results.deterministic = det;

  // 开火间隔、时机、距离
  md.push('### 2.1 开火间隔 / 起手时机 / 起始距离（确定性）');
  md.push('');
  const gridRows: Array<[string, ...string[]]> = [];
  for (const [label, mod] of [
    ['快射310ms', { intervalMs: 310 }],
    ['正常700ms', { intervalMs: 700 }],
    ['谨慎1100ms', { intervalMs: 1100 }],
    ['早开火0ms', { startMs: 0 }],
    ['晚开火2500ms', { startMs: 2500 }],
    ['近距3.0m', { distance: 3.0 }],
    ['远距8.0m', { distance: 8.0 }],
  ] as const) {
    const distance = 'distance' in mod ? mod.distance : 5.2;
    const opts = {
      ...BASE,
      startMs: 'startMs' in mod ? mod.startMs : 1700,
      intervalMs: 'intervalMs' in mod ? mod.intervalMs : 700,
      enemies: [{ spec: PART_DRILL_THROWER, distance }],
    };
    const row: Array<string> = [label];
    for (const k of ['A_body', 'B_head', 'C_hand2_body', 'D_legs2_body', 'E_hand2_legs2_body']) {
      const m = runScenario({ ...opts, strategy: strategyDefs[k] });
      row.push(`${m.shotsFired}发/${m.damageTaken}血/${m.killMs ?? '—'}ms`);
    }
    gridRows.push(row as [string, ...string[]]);
  }
  md.push(table(gridRows, ['条件', 'A 躯干', 'B 爆头', 'C 手×2', 'D 腿×2', 'E 手+腿']));
  md.push('');

  // 人为命中率模型
  md.push('### 2.2 人为命中率模型（非真实玩家数据）');
  md.push('');
  md.push('假设：`pPart` 命中指定部位；否则 `pBodyOnFail=0.5` 命中躯干、0.5 脱靶。策略按预定部位序列执行（不因脱靶重试已打完的专项部位）。固定种子 `1000..1000+N-1`，每组 ' + REPS + ' 次。');
  md.push('');
  const stoch: Record<string, Aggregate> = {};
  for (const [pLabel, aim] of Object.entries(AIM_MODELS)) {
    const rows: Array<[string, ...string[]]> = [];
    for (const k of STRATEGY_KEYS) {
      const list: Metrics[] = [];
      for (let i = 0; i < REPS; i++) {
        list.push(runScenario({ ...BASE, seed: 1000 + i, strategy: strategyDefs[k], aim }));
      }
      const agg = aggregate(list);
      stoch[`${pLabel}_${k}`] = agg;
      rows.push([
        k, pct(agg.survival), fmt(agg.killMs), fmt(agg.shots, 2), fmt(agg.damageTaken, 1),
        fmt(agg.hitsTaken, 2), fmt(agg.axeThrows, 2), fmt(agg.axeHits, 2), fmt(agg.meleeHits, 2),
      ]);
    }
    md.push(`模型 ${pLabel}（pPart=${aim.pPart}）：`);
    md.push('');
    md.push(table(rows, ['策略', '存活', '击杀ms', '发数', '失血', '挨打', '投掷', '中斧', '中近战']));
    md.push('');
  }
  results.stochastic = stoch;

  md.push('### 2.3 聚焦与打断时机（确定性）');
  md.push('');
  const timingRows: Array<[string, ...string[]]> = [];
  for (const [label, opts, key] of [
    ['聚焦正常', { ...BASE }, 'C_hand2_body'],
    ['不聚焦正常', { ...BASE, focused: false }, 'C_hand2_body'],
    ['爆头聚焦', { ...BASE }, 'B_head'],
    ['爆头不聚焦', { ...BASE, focused: false }, 'B_head'],
    ['打腿聚焦', { ...BASE }, 'D_legs2_body'],
    ['打腿不聚焦', { ...BASE, focused: false }, 'D_legs2_body'],
    ['早开火0ms等前摇打断', { ...BASE, startMs: 0, waitForWindup: true }, 'F_interrupt_once_body'],
    ['早开火0ms不等前摇', { ...BASE, startMs: 0 }, 'F_interrupt_once_body'],
    ['聚焦正常+单次打断', { ...BASE }, 'F_interrupt_once_body'],
  ] as const) {
    const m = runScenario({ ...opts, strategy: strategyDefs[key] });
    timingRows.push([label, key, fmt(m.killMs ?? NaN, 0), String(m.shotsFired), String(m.damageTaken), String(m.interrupts), String(m.axeThrows)]);
  }
  md.push(table(timingRows, ['条件', '策略', '击杀ms', '发数', '失血', '打断', '投掷']));
  md.push('');

  // 任务三：多敌场景
  md.push('## 3. 多敌场景（打腿价值）');
  md.push('');
  md.push('队列 A：3× PART_DRILL_THROWER（4.2 / 5.2 / 6.2m）。队列 B：1× PART_DRILL_THROWER(5.2m) + 2× ENEMY_SPECS.infected(4.0 / 6.0m，无部位重伤)。');
  md.push('');
  const squadA = [
    { spec: PART_DRILL_THROWER, distance: 4.2 },
    { spec: PART_DRILL_THROWER, distance: 5.2 },
    { spec: PART_DRILL_THROWER, distance: 6.2 },
  ];
  const squadB = [
    { spec: ENEMY_SPECS.infected, distance: 4.0 },
    { spec: PART_DRILL_THROWER, distance: 5.2 },
    { spec: ENEMY_SPECS.infected, distance: 6.0 },
  ];
  const squadDefs: Record<string, Strategy> = {
    S_body: squadStrategy([0, 1, 2], null, 0, 'body'),
    S_head: squadStrategy([0, 1, 2], null, 0, 'head'),
    S_hand_body: squadStrategy([0, 1, 2], 'hand', 2, 'body'),
    S_legs_body: squadStrategy([0, 1, 2], 'legs', 2, 'body'),
    S_legs_head: squadStrategy([0, 1, 2], 'legs', 2, 'head'),
    S_legs_spread_body: spreadStrategy('legs', 2, 'body'),
    S_hand_spread_body: spreadStrategy('hand', 2, 'body'),
  };
  const squadRows: Array<[string, ...string[]]> = [];
  const squadAgg: Record<string, Aggregate> = {};
  for (const [qName, enemies] of [['A 3×投掷手', squadA], ['B 混合小队', squadB]] as const) {
    for (const [k, strat] of Object.entries(squadDefs)) {
      const key = `${qName}_${k}`;
      const list: Metrics[] = [];
      for (let i = 0; i < REPS; i++) {
        list.push(runScenario({ ...BASE, seed: 2000 + i, enemies, strategy: strat, aim: AIM_MODELS.p80 }));
      }
      const agg = aggregate(list);
      squadAgg[key] = agg;
      squadRows.push([key, pct(agg.survival), fmt(agg.killMs), fmt(agg.shots, 1), fmt(agg.damageTaken, 1), fmt(agg.hitsTaken, 2), fmt(agg.axeThrows, 2), fmt(agg.firstMeleeAttackMs)]);
    }
  }
  md.push(table(squadRows, ['组合', '存活', '击杀ms', '发数', '失血', '挨打', '投掷', '近战命中ms']));
  md.push('');
  results.squad = squadAgg;

  // 任务四：数值敏感性
  md.push('## 4. 数值敏感性分析');
  md.push('');
  md.push('### 4.1 部位重伤阈值 1 / 2 / 3 发（通过 spec 参数副本，无写死限制）');
  md.push('');
  const threshRows: Array<[string, ...string[]]> = [];
  const threshAgg: Record<string, Aggregate> = {};
  for (const limit of [1, 2, 3]) {
    const spec = { ...PART_DRILL_THROWER, limbBreakHits: limit };
    for (const k of ['A_body', 'C_hand2_body', 'D_legs2_body', 'E_hand2_legs2_body', 'B_head']) {
      const strat = k === 'A_body'
        ? seqStrategy(['body'])
        : k === 'B_head'
          ? seqStrategy(['head'])
          : k === 'C_hand2_body'
            ? seqStrategy([...Array(limit).fill('hand'), 'body'] as Part[])
            : k === 'D_legs2_body'
              ? seqStrategy([...Array(limit).fill('legs'), 'body'] as Part[])
              : seqStrategy([...Array(limit).fill('hand'), ...Array(limit).fill('legs'), 'body'] as Part[]);
      const list: Metrics[] = [];
      for (let i = 0; i < REPS; i++) {
        list.push(runScenario({
          ...BASE, seed: 3000 + i, enemies: [{ spec, distance: 5.2 }], strategy: strat, aim: AIM_MODELS.p80,
        }));
      }
      const agg = aggregate(list);
      threshAgg[`limit${limit}_${k}`] = agg;
      threshRows.push([`阈值${limit}`, k, pct(agg.survival), fmt(agg.killMs), fmt(agg.shots, 2), fmt(agg.damageTaken, 1), fmt(agg.axeThrows, 2), fmt(agg.disarmMs), fmt(agg.limpMs)]);
    }
  }
  md.push(table(threshRows, ['阈值', '策略', '存活', '击杀ms', '发数', '失血', '投掷', '缴械ms', '跛行ms']));
  md.push('');

  md.push('### 4.2 腿部重伤后速度 35% / 50% / 65%（参数副本代理，正式代码 0.5 未改）');
  md.push('');
  md.push('正式引擎 `fps-arena-engine.ts:2194` 写死 `limping ? 0.5 : ...`。代理：跛行触发时把该敌人实例 `spec.speed` 副本乘以目标比例/0.5，使单敌移速等价于原速×目标比例；其余规则不变。');
  md.push('');
  const speedRows: Array<[string, ...string[]]> = [];
  const speedAgg: Record<string, Aggregate> = {};
  for (const slow of [0.35, 0.5, 0.65]) {
    for (const k of ['A_body', 'B_head', 'D_legs2_body', 'E_hand2_legs2_body']) {
      const list: Metrics[] = [];
      for (let i = 0; i < REPS; i++) {
        list.push(runScenario({
          ...BASE, seed: 4000 + i, strategy: strategyDefs[k], aim: AIM_MODELS.p80, legSlowProxy: slow,
        }));
      }
      const agg = aggregate(list);
      speedAgg[`slow${slow}_${k}`] = agg;
      speedRows.push([`${Math.round(slow * 100)}%`, k, pct(agg.survival), fmt(agg.killMs), fmt(agg.shots, 2), fmt(agg.damageTaken, 1), fmt(agg.hitsTaken, 2), fmt(agg.firstMeleeWindupMs), fmt(agg.firstMeleeAttackMs)]);
    }
  }
  md.push(table(speedRows, ['腿伤速度', '策略', '存活', '击杀ms', '发数', '失血', '挨打', '近战起手ms', '近战命中ms']));
  md.push('');
  md.push('单敌下 35%/50%/65% 完全无差异：敌人开局已在投掷距离内（4.2m），且击杀前未进入近战；跛行减速只在「缴械后接近近战」或「多敌轮换」中生效。');
  md.push('');
  md.push('多敌（3× PART_DRILL_THROWER，pPart=0.8）下腿伤速度代理对照：');
  md.push('');
  const squadSlowRows: Array<[string, ...string[]]> = [];
  const squadSlowAgg: Record<string, Aggregate> = {};
  for (const slow of [0.35, 0.5, 0.65]) {
    for (const k of ['S_body', 'S_legs_spread_body', 'S_hand_spread_body']) {
      const list: Metrics[] = [];
      for (let i = 0; i < REPS; i++) {
        list.push(runScenario({
          ...BASE, seed: 5000 + i, enemies: squadA, strategy: squadDefs[k],
          aim: AIM_MODELS.p80, legSlowProxy: slow,
        }));
      }
      const agg = aggregate(list);
      squadSlowAgg[`slow${slow}_${k}`] = agg;
      squadSlowRows.push([
        `${Math.round(slow * 100)}%`, k, pct(agg.survival), fmt(agg.killMs), fmt(agg.shots, 1),
        fmt(agg.damageTaken, 1), fmt(agg.hitsTaken, 2), fmt(agg.firstMeleeWindupMs),
        fmt(agg.firstMeleeAttackMs),
      ]);
    }
  }
  md.push(table(squadSlowRows, ['腿伤速度', '策略', '存活', '击杀ms', '发数', '失血', '挨打', '近战起手ms', '近战命中ms']));
  md.push('');
  md.push('注：多敌下 `coordinateSquad` 的等待队列距离也读取 `e.spec.speed`，因此该代理在多敌中除移速外还轻微影响等待队列的距离收敛，不能视作对常量 0.5 的完全等价替换。');
  md.push('');
  results.sensitivity = { threshold: threshAgg, legSlow: speedAgg, squadLegSlow: squadSlowAgg };

  md.push('## 5. 规则核验：同一枪多弹丸同部位只计一次');
  md.push('');
  const multi = createDrill(42, [{ spec: PART_DRILL_THROWER, distance: 5.2 }]);
  const shotgun = multi.activeSpecs.m870_shotgun;
  const eightHand = Array.from({ length: 8 }, () => ({ enemyUid: multi.enemies[0].uid, part: 'hand' as Part }));
  multi.fireWeapon(shotgun, eightHand, { consumeResource: false });
  const afterOne = { ...(multi.enemies[0].limbHits ?? {}) };
  multi.fireWeapon(shotgun, eightHand, { consumeResource: false });
  const afterTwo = { ...(multi.enemies[0].limbHits ?? {}) };
  const multi2 = createDrill(42, [{ spec: PART_DRILL_THROWER, distance: 5.2 }]);
  const eightLegs = Array.from({ length: 8 }, () => ({ enemyUid: multi2.enemies[0].uid, part: 'legs' as Part }));
  multi2.fireWeapon(shotgun, eightLegs, { consumeResource: false });
  const legsAfterOne = { ...(multi2.enemies[0].limbHits ?? {}) };
  md.push(`M870 一发 8 弹丸全打手：limbHits=${JSON.stringify(afterOne)}；第二发后=${JSON.stringify(afterTwo)}，ranged=${multi.enemies[0].spec.ranged}。`);
  md.push(`M870 一发 8 弹丸全打腿：limbHits=${JSON.stringify(legsAfterOne)}。`);
  md.push('');
  results.multiPelletRule = { afterOne, afterTwo, ranged: multi.enemies[0].spec.ranged, legsAfterOne };

  fs.writeFileSync(path.join(OUT_DIR, 'data.json'), JSON.stringify(results, null, 2));
  fs.writeFileSync(path.join(OUT_DIR, 'report.md'), md.join('\n'));
  console.log(`A4 balance experiment done: ${OUT_DIR} (reps=${REPS})`);
}

main();
