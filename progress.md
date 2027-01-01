# 当前阶段看板

[功能总表](docs/feature-register.md) · [主线方向](docs/core-gameplay-plan.md) · [模块与分支](docs/framework-baseline.md#模块与分支) · [历史记录](progress-history.md)

## GOAL · 3D 对照独立演进

- DONE · S07 / S08 从 `57e8860` 分出 `experiment/3d-combat`。保留 2D 原版和两版 3D。基线开发服 `--duel3d-only` 检查了切换、接触、失锁、退出和无 WebGL 回退。
- DONE · 独立工作树通过总表、运动学与单挑 33 项单测。2D 弹道试点归 `refactor/ballistics`，通过后合回 `codex/tps-core-experience`，3D 分支按需同步共用规则。
- TODO · 真人对照[原版](http://127.0.0.1:5176/?drill=sector04&foe=duel&hud=split)、[S07](http://127.0.0.1:5176/?drill=sector04&foe=duel&hud=split&duel3d=1)、[S08](http://127.0.0.1:5176/?drill=sector04&foe=duel&hud=split&duel3d=p0)。判断挥空、格挡、回弹和反踢能否从动作读出。
- TODO · Codex 高推理档按反馈修改 `apps/spectrum-breach/sector04/duel3d/`，沿用 `DuelScene` 与共用攻防时钟，保持生产构建不引入 Three.js。

## 已定边界

- 日常小改定向验证，触及共用行为、存档、跨入口或正式交付保留完整本地门禁。逐项推送和远端检查保留。
- 按新版方案先做独立 2.5D 走廊实验，左枪右刀、斧手举斧，玩家能靠姿势决定打手、打腿、格挡或追踢。正式五房、战术目镜、原货梯与两版 3D 继续保留，未决定转正或迁移引擎。

## 集成线另行跟进 · S09 试玩与下一步

- **TODO · 真人**　[隐藏提示](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&hints=0)，对照[低动态](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&motion=low&hints=0)。先判断斧头还会不会落下、能不能踢、哪只手能用。留意专注配精防与反踢是否压过其他选择。
- **TODO · Codex 高推理档**　根据盲测先处理最容易误读的姿势或接触时序，再比较三种配装的首枪、换弹与放弃追击时机。长枪、感官损伤、核心、背包和配准贴图留待分项试验。正式采用另行决定。
