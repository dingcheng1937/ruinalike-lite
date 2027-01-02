# 当前阶段看板

[功能总表](docs/feature-register.md) · [主线方向](docs/core-gameplay-plan.md) · [模块与分支](docs/framework-baseline.md#模块与分支) · [历史记录](progress-history.md)

## GOAL · 2D 第一人称双手系统（2D Viewmodel Rig）标准化落地

- **已定 · 2D 双手标准架构**：采用「三明治锚点分层 + 双通道 5 态握持状态机 + 6 组临界阻尼弹簧」标准方案，沉淀在共用模块 `packages/modules/depth-combat/components/fps/viewmodel/`，逐步收拢正式五房与 04 号货梯的手部与武器前景逻辑。
- **DONE · S15 空手 1v1 实战 DEMO（`?drill=sector04&foe=unarmed`）**：复用 `FpsArenaEngine`、`SpectrumRunView`、`viewmodel/` 涂装双拳与双翼 HUD，通过 `wave.realtime.unarmed` 实现空手出拳 4 伤（不硬打断挥斧）、追踢 8 伤、踩踏处决 17 伤（8 轮击败 200 HP 初始持斧者）、普挡 -22 / 精防 -2 / 挨打 -27；完成首轮真人试玩 4 项修复（空手右键禁止蓄力/出刀、`unarmedFistCel` 重做正架向上拳击双拳与高位护脸格挡、补齐有手模模式下的第一人称踢腿/踩踏腿部演出并隐藏旧腕表、踢击接触 70ms 后允许方向键取消后摇且保留按住的 `W` 直接前冲处决）。`typecheck`、`lint`（0 错）、616 项全量单测（含 `tests/sector04-unarmed.test.ts` 6/6）、`build:spectrum`、生产 `--sector04-only` E2E 与实机 Chromium 截图复核均通过。二次真人反馈后按 S15 专属配置放慢接近（1.65→0.95）与抓投前摇（734→1200ms，固定种子 42 首次贴脸 1460→2060ms），仅对显式启用 `realtime.unarmed.grabWindupMs` 的演练生效，`typecheck`、`lint`（0 错）、`test:features` 325/325、S15 单测 7/7 通过。第三次真人反馈落地轻重拳与全局喘息：S15 左键轻拳放慢至 510ms、消耗 22 体力、左右随机且不削韧，60% 概率牵制敌人取消起手转架防；右键改为蓄力重拳（6 伤、34–48 体力、32 削韧，累计击空 55 架势触发既有破防硬直，不另造破防状态）。全局新增镜头喘息（平时轻微、体力 ≤25% 放大、低动态收敛，仅作用于渲染相机，命中/准星/调试相机不受影响）与低体力走廊减速（最低 85%，保留种子 17 五房试算 394/11 与背包试算全部既有基线）。`validate --all --strict`、`export:schemas --check`、`graph --all --check`、`typecheck`、`lint`（0 错）、622 项全量单测（S15 10/10、喘息 2/2）、`test:walkthrough --all`、生产构建与全量 `--production` E2E 均通过。未验证边界：真人三次手感复核与是否将拳击双拳转正至 S05 木桶场。
- **DONE · Phase 1 共用底座与 S02/S09/S14 迁入（S02/S09/S14）**：新增 `viewmodel/` 7 个纯 TS/Canvas 模块（`types`、`springs`、`state`、`rig-catalog`、`pose-solver`、`renderer`、`index`）与 5 项单测 `tests/viewmodel-rig.test.ts`（覆盖跨帧率弹簧收敛、6 通道动力学与低动态静默、7 级动作优先级、多纵横比底部出血、双通道姿态求解）；`hand-motion.ts`、`paired-hands.ts`、`hands.ts` 全部改为复用该底座。
- **DONE · Phase 1 完整门禁与生产回归**：严格校验 3 作、9 份 Schema、3 作可达图、`typecheck`、`lint`（0 错误，无新增警告）、**610 项全量单测**、3 作通关全部通过；开发服 `--sector04-only`（S01–S09、冻结 S07/S08、无 WebGL 的 S14）通过；`pnpm build:spectrum` 与不带过滤的 `--production` 全量生产回归通过（经典种子 17 近战仍余 81 HP，生产包排除 Three.js 与 `paper2d/`）。未验证边界：真人实机手感与 Phase 2 正式五房全武器接入。
- **DONE · 3D 冻结与 S14 2D 迁入（归档基线）**：`experiment/3d-combat` 已冻结于 `7649e38`、标签 `freeze/3d-combat-2027-01-02` 与 `D:\projects\ruinalike-lite-3d-backup-2027-01-02\`；S14 纯 2D 已并入 2D 集成线 `11da6a5`。

## 已定边界

- 3D 方向（S07/S08/S10–S13）维持冻结保留，`S10–S13` 编号段不回收；正式五房、经典三战、序章、战术目镜与原货梯保留兼容。
- 日常小改定向验证，触及共用行为、存档、跨入口或正式交付保留完整本地门禁；逐项原子提交并推送。

## TODO · 下一步（Phase 2 & 3）

- **TODO · Phase 2 正式五房全武器接入（建议高推理挡定接口、中挡实施）**：将正式五房的简易/战术小刀、短斧、钢管、木弓、简易弩、手枪与中后期枪械接入 `viewmodel/`（单手枪+小刀自动 `dual` 态、弓/弩/长枪/重近战自动 `two_handed`/`single` 态，保留 `F4`/`?visor=1` 去手模开关，枪焰与精防火花消费真实锚点）。
- **TODO · Phase 3 皮肤统一与真人复核**：统一工业写实/手绘皮肤调色，实机确认 6 动作衔接、精防落点与 `motion=low` 低动态表现。
