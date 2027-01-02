# 当前阶段看板

[功能总表](docs/feature-register.md) · [主线方向](docs/core-gameplay-plan.md) · [模块与分支](docs/framework-baseline.md#模块与分支) · [历史记录](progress-history.md)

## GOAL · 冻结 3D 实验并独立备份，切回 2D 集成线继续开发

- **已定 · 3D 冻结与编号保护**：`experiment/3d-combat`（含 S10–S13、Blender 源文件与 GLB 模型）已正式冻结保留，当前不追加需求。2D 集成线保留 S07/S08 为冻结对照，显式保留 `S10–S13` 编号段不回收复用，迁入的 2D 预渲染拾荒者沿用原编号 `S14`。
- **已定 · 2D 集成线聚焦**：主线回到 `codex/tps-core-experience`，保留正式五房（F01–F08）、共用核心（C01–C06）、S01–S09 货梯与 S14 纯 2D 预渲染拾荒者（零 Three.js/GLB/Blender，生产包排除 `paper2d/` 图集）。
- **DONE · 3D 冻结与三重备份**：在 `experiment/3d-combat` 提交冻结登记 `7649e38`（S07/S08/S10–S13 标为 `冻结保留`，总表 4 项校验通过）并推送远端；创建并推送附注标签 `freeze/3d-combat-2027-01-02`；于仓库外 `D:\projects\ruinalike-lite-3d-backup-2027-01-02\` 生成并校验 `ruinalike-lite-3d-combat.bundle`（`git bundle verify` 通过）、`ruinalike-lite-3d-freeze.zip` 及 `BACKUP-MANIFEST.txt`。
- **DONE · S14 纯 2D 成果迁入（C01/C03/C04/C06/S14）**：从 `5f43df4` 切短分支 `codex/port-s14-paper2d`，迁入共用点睛异变与纸面受击钩子（`packages/modules/depth-combat/engine/enemy-revival.ts` 等 10 处，复用 `FpsArenaEngine` / `SpectrumRunView` / `ranged-hits`），并将 S14 拆离为自包含模块 `apps/spectrum-breach/sector04/paper2d/`（含 3.65 MB 预渲染图集、遭遇、动作时钟、状态 HUD 与 `NightReview` 战后复盘），零 `duel3d/` 依赖。
- **DONE · 完整本地门禁与回归**：严格校验 3 作、9 份 Schema、3 作可达图、`typecheck`、`lint`（0 错误）、**605 项全量单测**、3 作通关走查全部通过；开发服 `--sector04-only`（含冻结 S07/S08 与无 WebGL 的 S14 全流程）通过；`pnpm build:spectrum` 与不带过滤的 `--production` 全量生产回归通过（确认生产包排除 Three.js、`paper2d/` 与图集，经典种子 17 近战仍余 81 HP）。未验证边界：真人实机手感与 S14 近距/侧移观感。

## 已定边界

- 日常小改定向验证，触及共用行为、存档、跨入口或正式交付保留完整本地门禁；逐项原子提交并推送。
- 正式五房、经典三战、序章、战术目镜、原货梯与冻结的 S07/S08 继续保留，实验未拍板前不转正。

## TODO · 下一步 2D 方向（待拍板立项）

- **TODO · 真人试玩复核**：[S14 2D 拾荒者](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&sprite=paper)（对照 [S09 原版枪刀](http://127.0.0.1:5176/?drill=sector04&foe=anatomy)）与[隐藏提示盲测](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&hints=0)，确认贴近眼白、侧移轮廓、横扫左手提示及动作读招清晰度。
- **TODO · 下一项 2D 任务（待选立项）**：
  1. 沿 S09/S14 2D 货梯与预渲染方向推进（姿势/采样打磨、新 2D 敌人或枪刀配装扩展）——局部调参建议中等推理挡，机制扩展建议高推理挡；
  2. 沿《封锁异域》正式五房主线收口 P3 调优欠债（首房战利品/黑市平衡与体验打磨）——建议中等至高推理挡。
