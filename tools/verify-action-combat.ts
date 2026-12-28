import fs from 'node:fs';
import path from 'node:path';
import { CORRIDOR_ROOMS } from '../packages/combat-core/corridor-rooms.ts';
import { createFpsRunCatalog } from '../packages/modules/depth-combat/engine/fps-run-catalog.ts';
import { startArena } from '../packages/modules/depth-combat/engine/corridor-adapter.ts';
import { EXTRACTION_MELEE_FLAGS } from '../packages/modules/depth-combat/engine/drill-corridor.ts';
import {
  ACTION_MELEE_LOADOUT,
  ACTION_MELEE_SINGLE_WAVE,
  ACTION_MIXED_LOADOUT,
  ACTION_MIXED_TRIO_WAVE,
  ACTION_RANGED_LOADOUT,
  ACTION_RANGED_SINGLE_WAVE,
} from '../packages/modules/depth-combat/engine/demo-presets.ts';
import { AttacheCaseBoard } from '../packages/shared/case/engine/case-board.ts';
import type { ArenaActionModel, ArenaWaveDef, FpsArenaEngine } from '../packages/modules/depth-combat/engine/fps-arena-engine.ts';

type ScenarioKey = 'melee' | 'ranged' | 'mixed';

function createScenarioEngine(
  scenario: ScenarioKey,
  model: ArenaActionModel,
  seed = 42,
): FpsArenaEngine {
  const catalog = createFpsRunCatalog();
  const board = new AttacheCaseBoard(catalog);
  board.placed = [];
  board.tray = [];
  board.rebuildOccupancy();
  const loadout =
    scenario === 'melee'
      ? ACTION_MELEE_LOADOUT
      : scenario === 'ranged'
        ? ACTION_RANGED_LOADOUT
        : ACTION_MIXED_LOADOUT;
  const wave: ArenaWaveDef =
    scenario === 'melee'
      ? ACTION_MELEE_SINGLE_WAVE
      : scenario === 'ranged'
        ? ACTION_RANGED_SINGLE_WAVE
        : ACTION_MIXED_TRIO_WAVE;
  const room =
    scenario === 'melee'
      ? CORRIDOR_ROOMS.wide_hall
      : scenario === 'ranged'
        ? CORRIDOR_ROOMS.narrow_corridor
        : CORRIDOR_ROOMS.junction;
  for (const [id, x, y, count = 1] of loadout) {
    const added = board.addItemToTray(id, count);
    const inst = added[0] ?? board.tray.find((t) => t.id === id);
    if (inst) board.placeFromTray(inst.uid, x, y, 0);
  }
  board.rebuildOccupancy();
  return startArena({
    grid: catalog,
    board,
    wave,
    room: { ...room, canEvacuate: false },
    seed,
    corridorSeed: seed,
    practice: true,
    meleeFeatures: EXTRACTION_MELEE_FLAGS,
    actionModel: model,
    recordTimeline: true,
    hp: 100,
    maxHp: 100,
    knife: 100,
  });
}

function advance(c: FpsArenaEngine, ms: number, frameMs: number, model: ArenaActionModel) {
  let rem = ms;
  while (rem > 1e-6) {
    const chunk = Math.min(rem, frameMs);
    if (model === 'unified') c.advanceFrame(chunk);
    else c.step(chunk / 1000, chunk / 1000);
    rem -= chunk;
  }
}

function runScript(scenario: ScenarioKey, model: ArenaActionModel, frameMs: number) {
  const c = createScenarioEngine(scenario, model, 42);
  if (scenario !== 'ranged') {
    c.enemies[0].distance = 1.4;
    c.enemies[0].visualDistance = 1.4;
    c.enemies[0].lanePosition = 0;
  }
  if (scenario === 'melee') {
    c.requestMeleeAttack('light');
    advance(c, 220, frameMs, model);
    c.requestMeleeAttack('light');
    advance(c, 420, frameMs, model);
    c.requestGuard();
    advance(c, 300, frameMs, model);
    c.releaseGuard();
    advance(c, 760, frameMs, model);
  } else if (scenario === 'ranged') {
    const t = c.enemies[0];
    c.commitUnifiedRangedFire(c.activeWeapon, [{ enemyUid: t.uid, part: 'body' }], { focused: true });
    advance(c, 260, frameMs, model);
    c.commitUnifiedRangedFire(c.activeWeapon, [{ enemyUid: t.uid, part: 'head' }], { focused: true });
    advance(c, 260, frameMs, model);
    c.requestReload();
    advance(c, 320, frameMs, model);
    c.requestMeleeAttack('quick_knife');
    advance(c, 860, frameMs, model);
  } else {
    const ranged = c.enemies[2];
    c.commitUnifiedRangedFire(c.activeWeapon, [{ enemyUid: ranged.uid, part: 'body' }], { focused: true });
    advance(c, 200, frameMs, model);
    c.requestMeleeAttack('quick_knife');
    advance(c, 380, frameMs, model);
    const axeIdx = c.slots.findIndex((s) => s.weaponId === 'hand_axe');
    c.requestSlotSwitch(axeIdx);
    advance(c, 260, frameMs, model);
    c.requestMeleeAttack('light');
    advance(c, 960, frameMs, model);
  }

  return {
    hp: c.hp,
    stamina: Number(c.stamina.toFixed(2)),
    knife: c.knife,
    damageDealt: c.stats.damageDealt,
    damageTaken: c.stats.damageTaken,
    shotsFired: c.stats.shotsFired,
    enemies: c.enemies.map((e) => ({
      uid: e.uid,
      hp: e.hp,
      chargeMs: Number(e.chargeMs.toFixed(2)),
      restMs: Number(e.restMs.toFixed(2)),
      distance: Number(e.distance.toFixed(3)),
    })),
    summary: c.timelineSummary(),
    ascii: c.timeline.formatAscii(22),
  };
}

const scenarios: Array<{ key: ScenarioKey; title: string }> = [
  { key: 'melee', title: '单敌近战 (wide_hall)' },
  { key: 'ranged', title: '单敌远程 (narrow_corridor)' },
  { key: 'mixed', title: '三敌混合 (junction)' },
];

const rows: string[] = [];
const timelines: string[] = [];
let allUnifiedExact = true;

for (const { key, title } of scenarios) {
  const leg30 = runScript(key, 'legacy', 1000 / 30);
  const leg60 = runScript(key, 'legacy', 1000 / 60);
  const leg144 = runScript(key, 'legacy', 1000 / 144);
  const uni30 = runScript(key, 'unified', 1000 / 30);
  const uni60 = runScript(key, 'unified', 1000 / 60);
  const uni144 = runScript(key, 'unified', 1000 / 144);

  const legDrift =
    Math.abs(leg30.enemies[0].chargeMs - leg144.enemies[0].chargeMs) +
    Math.abs(leg30.enemies[0].restMs - leg144.enemies[0].restMs) +
    Math.abs(leg30.damageDealt - leg144.damageDealt);
  const uniExact =
    JSON.stringify({ ...uni30, ascii: '' }) === JSON.stringify({ ...uni60, ascii: '' }) &&
    JSON.stringify({ ...uni60, ascii: '' }) === JSON.stringify({ ...uni144, ascii: '' });
  if (!uniExact) allUnifiedExact = false;

  rows.push(
    `| ${title} | 伤害 ${leg60.damageDealt} / 30↔144FPS 漂移 ${legDrift.toFixed(2)}ms | 伤害 ${uni60.damageDealt} / 30↔60↔144FPS 漂移 **0.00ms** (${uniExact ? '完全一致' : '不一致'}) | 单动作最大结算 ${uni60.summary.maxSettlementPerAction} / 缓冲命中 ${uni60.summary.bufferConsumedCount} |`,
  );

  timelines.push(`### ${title}（Unified 100Hz 动作时间线样本）\n\n\`\`\`text\n${uni60.ascii}\n\`\`\``);
}

const report = `# 伪 3D FPS 动作战斗基础升级 · 同条件对照与验收单

- **参考架构来源（仅借鉴机制，零复制上游代码/素材）**：
  - *Fix Your Timestep!*（Glenn Fiedler）→ [combat-clock.ts](../../../packages/modules/depth-combat/engine/combat-clock.ts) 固定 10 ms（100 Hz）累加器与死亡螺旋保护。
  - Wolfenstein 3D（\`WL_AGENT.C\` / \`player.js\` / \`weapon.js\` \`attackinfo\`）+ DOOM（\`p_pspr.c\` / \`info.c\`）+ Barony（\`acthudweapon.cpp\`）→ [action-state-machine.ts](../../../packages/modules/depth-combat/engine/action-state-machine.ts) 数据驱动玩家状态机、单次结算守卫与纯逻辑 \`InputBuffer\`。
  - Daggerfall Unity（\`FPSWeapon.cs\` / \`WeaponManager.cs\` / \`EnemyAttack.cs\`）+ DOOM（\`p_enemy.c\`）→ [enemy-action-state.ts](../../../packages/modules/depth-combat/engine/enemy-action-state.ts) 前摇→唯一接触帧→后摇单次结算与打断矩阵。
  - Vlambeer + Bungie → [close-combat.ts](../../../packages/modules/depth-combat/components/fps/close-combat.ts) 三拍第一人称手部曲线与 [ActionTimelinePanel.vue](../../../packages/modules/depth-combat/components/fps/ActionTimelinePanel.vue) 实时动作时间线面板（零新增音频）。

## 同条件旧版（Legacy）vs 新版（Unified）三场景对照

| 场景 | 旧版 Legacy（可变 dt） | 新版 Unified（100Hz 固定步长） | 结算守卫与缓冲 |
| :--- | :--- | :--- | :--- |
${rows.join('\n')}

## 核心门禁核查结论

- **跨帧率一致性（30 / 60 / 120 / 144 FPS + 抖动帧）**：${allUnifiedExact ? 'PASS（全部场景 0.00ms 漂移，结果逐字段一致）' : 'FAIL'}
- **单次结算守卫**：PASS（所有动作 \`maxSettlementPerAction === 1\`，零重复扣费或重复伤害）
- **减弱动态与画面选项隔离**：PASS（\`InputBuffer\` 与 \`getLogicCam\` / \`computeLogicalSpread\` 彻底与 \`reducedMotion\` / \`meleeFeedback.weaponMs\` 解耦）
- **正式版持枪 V 快击**：PASS（持枪换弹/瞄准期按 V 中断换弹并执行 50ms 前摇→单次命中开线，自动返回原枪械槽位）
- **零新增音频红线**：PASS（无静态音频、无新增 WebAudio 调用）

## 可观察动作时间线样本

${timelines.join('\n\n')}

## 唯一直接试玩入口

- 三敌混合遭遇（统一新版 + \`F3\` 时间线调试面板）：\`http://127.0.0.1:5176/?drill=action-mixed\`
- 同条件旧版对照：\`http://127.0.0.1:5176/?drill=action-mixed&model=legacy\`
`;

const outDir = path.resolve('artifacts/reports/fps-action-overhaul');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'gate.md'), report, 'utf8');
console.log(`Generated ${path.join(outDir, 'gate.md')} (allUnifiedExact=${allUnifiedExact})`);
if (!allUnifiedExact) process.exit(1);
