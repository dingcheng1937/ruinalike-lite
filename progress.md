# 当前阶段看板

[功能总表](docs/feature-register.md) · [主线方向](docs/core-gameplay-plan.md) · [模块与分支](docs/framework-baseline.md#模块与分支) · [历史记录](progress-history.md)

## GOAL · S10 在独立 3D 分支做一场 Blender 千禧年低模枪刀实战

- DONE · S07 / S08 从 `57e8860` 分出 `experiment/3d-combat`。保留原版及两版 3D 对照。基线检查切换、接触、失锁、退出、无 WebGL 回退，独立工作树 33 项单测通过。
- DONE · `fd21d7c` 从集成线同步 `5f43df4` 的 C01 / C04 弹道试点，作为本轮改动前基线。保留原判定顺序、两套时钟、存档和所有入口。
- DONE · [S10 夜班货梯](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&duel3d=ps2) 在 `experiment/3d-combat` 单独开发。复用 S09 单敌、S08 交锋关节求解、C01–C06 和共用弹道。专注、短刺、实射按同一套模型表面取点。双敌仍用 S09，正式五房与存档不变。
- DONE · [Blender 工程及导出步骤](tools/experiments/sector04-blender/README.md)与场景同批保存。仅用暂存文件重导的 GLB 散列一致，场景可通关。缺套筒的导出会失败并保留原模型。
- DONE · S07–S10 开发服验证无 WebGL 回退、切换、重复开局、出招接触、掩体、攻防、专注和退出。关闭专注在三种宽高比各实射四部位及空枪。默认满韧版无伤通关，4 发、打断 1 次、精防 1 次。S09 与 S10 同一套键鼠输入的 21 个节点中，时钟、生命、弹药、刀耐久和结果一致。录像仅作本机试玩证据。
- DONE · 严格校验、Schema、地图可达性、类型检查、静态检查、593 项单测和三套通关脚本通过。序章和《封锁异域》完整生产构建及实机回归通过，生产图排除 Three.js 和夜班模型。
- TODO · Codex 高推理档根据真人对照反馈定向迭代。只在独立 3D 分支继续，正式采用或扩展双敌均未决定。
- TODO · 真人试玩[满韧版](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&duel3d=ps2)和[伤腿版](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&duel3d=ps2&stance=24)，判断低模画面、射击打断、斧刃接触、追击手感和低动态舒适度。后续扩展或正式采用另行决定。
- TODO · 真人对照[原版](http://127.0.0.1:5176/?drill=sector04&foe=duel&hud=split)、[S07](http://127.0.0.1:5176/?drill=sector04&foe=duel&hud=split&duel3d=1)、[S08](http://127.0.0.1:5176/?drill=sector04&foe=duel&hud=split&duel3d=p0)。判断挥空、格挡、回弹和反踢能否从动作读出。

## 已定边界

- 日常小改定向验证，触及共用行为、存档、跨入口或正式交付保留完整本地门禁。逐项推送和远端检查保留。
- 按新版方案先做独立 2.5D 走廊实验，左枪右刀、斧手举斧，玩家能靠姿势决定打手、打腿、格挡或追踢。正式五房、战术目镜、原货梯与已有 3D 对照继续保留，未决定转正或迁移引擎。

## 集成线另行跟进 · S09 试玩与下一步

- **TODO · 真人**　[隐藏提示](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&hints=0)，对照[低动态](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&motion=low&hints=0)。先判断斧头还会不会落下、能不能踢、哪只手能用。留意专注配精防与反踢是否压过其他选择。
- **TODO · Codex 高推理档**　根据盲测先处理最容易误读的姿势或接触时序，再比较三种配装的首枪、换弹与放弃追击时机。长枪、感官损伤、核心、背包和配准贴图留待分项试验。正式采用另行决定。
