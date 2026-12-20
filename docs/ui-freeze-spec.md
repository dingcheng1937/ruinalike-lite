# 战斗 HUD v0.1 · MVP 交接

## AGY 从这里开始

在独立工作树 ruinalike-lite-ui 的 codex/ui-combat-mvp 分支运行
`pnpm install --frozen-lockfile`（首次）和 `pnpm combat:lab --port 5176`。
使用终端实际端口，打开 [HUD 沙盒](http://127.0.0.1:5176/hud-sandbox)。
正式训练场对照入口为 `/?track`。

- AGY 负责 tools/combat-lab 下的 HudView.vue、HudSandbox.vue、hudFixtures.ts 及独立样式和本地视觉素材。HudView 是可替换的展示样例，保留 state 输入和 intent 输出。不要引入战斗实例、跨游戏素材或音频。
- 机制侧负责 packages/modules/depth-combat 下的 hud.ts、引擎、BeltPanel 和 TrackField，以及正式接入。当前正式界面保留原演出。合流时由机制侧将展示组件移入模块，禁止从运行时反向引用 tools。
- 模拟页无战斗时钟，操作仅回显事件。真实页用同一组件，分别打开 `?live`、`?live=mixed`、`?live=elite`，由训练场驱动。重新打开链接重置。不要在视图里模拟扣弹或判断伤害。

## 冻结交互与容量

| 区域 | MVP 边界 |
| --- | --- |
| 走廊 | 同屏最多 3 敌，每敌最多 5 部位。连续米数投影，分档只提示。身体热区与随敌按钮发同一事件，重叠时保证每个按钮可达。敌侧最多 3 条前摇。 |
| 武器 | 最多 1 把，基础控制 2 点，保留双手武器。不提供点数分配、自动或双持入口。枪边显示余弹、举枪和冷却。点部位单发，举枪预选可右键取消。换枪清预选，收起冻结冷却。 |
| 腰带与刀栏 | 6 槽，点击或数字键。道具沿用选择后点目标。独立刀栏支持空格格挡、F 处决。主动持刀占唯一持位。 |
| 暂停 | Tab 或 Esc。7×5 网格锁定布局，可改绑腰带、换刀和解锁情报。 |
| 生存 | 生命、体力连续条。允许撤离时按住 S 或按钮，松开或丢失捕获结束，按引擎进度显示衰减。 |

容量按本游戏内容验收，不缩减共享 Schema。超出先协调升级，不截掉敌人或按钮。
颜色、字体、动效、布局、数值和 AI 可分别调整。保持判定与反馈一致，禁止通过动画延迟操作。

## 数据边界

[HudSnapshot、HudIntent 和投影函数](../packages/modules/depth-combat/hud.ts) 是字段定义。
快照深只读，每帧独立。实体使用 uid，腰带 index 和背包格坐标从 0 开始。
时间为模拟毫秒，distance 为米，部位 x/y 为敌人局部归一化坐标，屏幕投影和热区避让由 UI 负责。
只绘制 parts 返回的部位，未知时只显示 shell。charge / windup、retreat / exit 表示进度。
按本场 strikes 的 seq 去重，用 time 对齐演出。重开重置事件缓存。
交互遵循 paused、outcome、canGuard、canWithdraw、executable 与 disabled，最终由引擎裁决。
新增必填字段或改变单位、事件语义和容量前双方同步更新契约、模拟数据与测试。

## 合流检查

在 1280×800 和 900×720 检查交叉来袭、未知精英、满背包、举枪预选、空弹撤离、处决和胜利。
验证真实混合战换枪后只有一把活跃，霰弹预选腿部 5→4 后停火，暂停不走时，撤离松手生效。
保留 hud-敌人ID-部位 和 hud-weapon 测试标识。运行 `pnpm typecheck`、`pnpm test`、`pnpm test:e2e:combat-lab`。
