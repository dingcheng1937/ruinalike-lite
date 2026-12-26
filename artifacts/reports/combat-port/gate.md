# 《封锁异域》正式战斗回迁验收

**GOAL**　从 `codex/tps-core-experience@587cf3f` 接回 `combat-focus@bd82cde` 的正式战斗改动。保留主线整备、探索、五房、经济与存档。独立工作台、配置抽屉、原地补给、遥测与两个经典 FPS 对照场留在原分支。

## DONE · 回迁与验证

复用 `startArena → FpsArenaEngine → SpectrumRunView` 以及 `AttacheCaseBoard`、`FieldKit` 和 `FpsRunController`。保留中央准星、45° 分区移动、旧模式时窗与减少动态效果选项。[CI 基线](https://github.com/dingcheng1937/ruinalike-lite/actions/runs/51923477743)固定 Ubuntu 24.04 并补装图像测试需要的 FFmpeg。

| 批次与推送检查 | 正式入口验收 |
| --- | --- |
| [ad680a0](https://github.com/dingcheng1937/ruinalike-lite/actions/runs/51923615191) 精防与敌人反应 | 战术预警与 260 毫秒精防同钟。冻结、致盲、破势、死亡取消未出手的攻击，离手飞斧继续飞行。 |
| [d6185ac](https://github.com/dingcheng1937/ruinalike-lite/actions/runs/51923922845) 徒手与持械 | 左右拳交替，命中、挥空、碰墙分别反馈。最后一刀完成后转拳，切换装备按实例保留耐久。 |
| [0933586](https://github.com/dingcheng1937/ruinalike-lite/actions/runs/51924368322) 倒地处决 | F 优先挣脱或反踢。刀刺、斧劈、管砸按起手武器结算，耐久不足提示费用，耗尽或空手踩踏。410 毫秒接触只结算一次。 |
| [0d367cd](https://github.com/dingcheng1937/ruinalike-lite/actions/runs/51924711857) 枪械与弓弩 | 区分 M14 和手动拉栓，核对弩上弦画面与实物弹药。破甲矢耗尽后按 R 才装普通矢。保留单局参数和盾伤计算。 |
| [9b2718f](https://github.com/dingcheng1937/ruinalike-lite/actions/runs/51924988671) 特殊武器 | 验证轨炮与弧光的射速、穿透、障碍与过热，光束与锁定反馈，齐射、冰霜、冰矛与陨石的资源和冷却。 |

## DONE · 合入门禁

- 严格校验与可达性检查覆盖 3 个游戏，9 份 Schema 同步。类型检查、格式检查、444 项单测和 168 步走查通过。lint 零错误，保留 4 条原有警告。生产构建有超过 500 kB 的分块提示。
- [候选 CI](https://github.com/dingcheng1937/ruinalike-lite/actions/runs/51928058855/job/160550509285)完整跑通序章及[封锁异域](../../../tests/e2e/spectrum-breach.mjs)生产回归。[五房](../../../tests/e2e/spectrum-victory.mjs)种子 17 完成 A 级撤离，总估值 ◆156，配给增加 ◆18，新增入仓 11 件，刷新后档案一致。[经典近战三战](../../../tests/e2e/spectrum-melee.mjs)零开火通关，三战剩余生命依次为 100、100、81。
- 走廊撤退、存读档与再战通过，余烬五段、上弦中断和阵亡通过。[实验室](../../../tests/e2e/combat-lab.mjs)验证 10 个入口，分别覆盖默认五房和 `?classic`。Windows 使用 Playwright 完整 Chromium 验证 WebGL。《Last Roll》生产版默认启动和显式禁用 WebGL 的回归均通过。
- 本机内存不足时浏览器未能截取飞斧受击画面。释放测试浏览器后，从飞斧场景单独复测，受击方向与 81 点剩余生命、掩体遮挡、枪械、群战和移动均通过。完整串联结果见上方候选 CI。
- [输入回归](../../../tests/e2e/spectrum-center-aim.mjs)覆盖演练种子 42、重开、连射与蓄力中暂停、移动和防御中失焦。自动化只用页面内虚拟锁鼠。
- 用相同档案、种子和路线执行 `pnpm balance` 与 `pnpm balance -- --backpack`，各 168 局，两份 `details.json` 分别与回迁前逐字节一致。背包组 822 房，864 次射击消耗 864 发，345 次装填中 310 次完成、35 次取消。试算沿用[起始弹种耗尽即切刀](../../../docs/roguelite-balance.md)的策略。玩家仍可自行按 R 换普通矢。
- 对比 `587cf3f` 无文件删除，无独立 Demo、战斗工作台、关卡、价格或掉落配置改动。未生成试玩包或发布包。

## TODO · 真人试玩

真人确认原生锁鼠、左右拳节奏、格挡与处决手感，以及第二房最后一份材料的取舍。保留 [P2R 真人放行要求](../../../docs/core-gameplay-plan.md)，P3 尚未启动。
