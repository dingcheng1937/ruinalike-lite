# COMBAT FOCUS 实时看板（分支 `combat-focus`）

## GOAL · 独立 2.5D 走廊战斗打磨（`D:\projects\COMBAT_FOCUS`）

- **DONE · 2026-12-26 复验**　`3bbb4d9` 通过独立分支全部五项门禁，单测 143/143，生产回归覆盖 7 套预设、10 个演练和 20 件武器。虚拟锁补测打通徒手普防、精防与反踢。见[复验与后续计划](docs/combat-focus-next.md)和本机 `artifacts/reports/combat-focus-recheck/gate.md`。
- **已定**　仅完成独立战斗项目，徒手先行，再打磨持械、敌人与空间。核心乐趣留在基础手感试玩后讨论。
- **已定**　复用 `startArena` → `FpsArenaEngine` → `CombatStageView` 与 `AttacheCaseBoard` 的弹药、配件结算。音频仅允许默认静音的程序化占位音。
- **TODO · 建议优先 / Codex 高档**　统一 F2 和暂停页的抽屉入口。已复现松键后仍移动、举防或瞄准，暂停页打开配置恢复计时并锁鼠，演练 F2 无抽屉却失锁。
- **TODO · 随后 / Codex 中档**　演练未传种子时实际为 42，调试快照为 17。修正记录来源，补测 F4 重开、失焦和徒手精防反踢，不改默认数值。
- **TODO · 真人试玩**　[赤手空拳，种子 17](http://127.0.0.1:5178/?scenario=unarmed&seed=17) 验证原生锁鼠、出拳力度、精防与反踢。建议抽屉修复后再在同一敌群中对照持械手感。

## DONE · 前期记录

- **DONE · 平行工作树建分支与纯净战斗栈裁剪**　通过 `git worktree add -b combat-focus ../COMBAT_FOCUS` 在平行目录建独立战斗分支（主仓 `D:\projects\ruinalike-lite` 保持零改动）。将 `@combat-art` 基础图迁入 `packages/modules/depth-combat/components/hud/combat-art/base/`，从 `SpectrumRunView.vue` 抽离共用纯战斗舞台 `CombatStageView.vue`，新增纯 TS 快捷配装适配器 `combat-sandbox-adapter.ts` 与独立工作台 `apps/combat-sandbox/`（端口 `5178`，含 6 套打磨场景、自由武器/星标配件/敌群与倍率编排、9+1 专项演练与演武场、`F2/F3/F4` 效率热键与实时遥测）。
- **DONE · 精防窗口时间轴统一**　`FpsArenaEngine` 暴露 `enemyPerfectWindowMs` / `attackWindupMs` 单一来源，HUD 预警条、弹反提示与武器闪光同步到实际判定，修正战术 260ms 窗口被 HUD 按 185ms 绘制导致约 75ms 晚按的问题；134 项单测、类型检查、lint、生产构建与战斗沙盒 E2E 全通过。
- **DONE · P0 徒手**　空配装、左右拳交替、挥空回收、格挡与精防反馈。工作台和反馈定向测试 14 项、类型检查、开发 E2E 通过，已复核待机与出拳画面。
- **DONE · P1 持械近战**　区分撞墙回弹、命中和挥空，修正耗尽耐久时最后一刀的显示与野外配装换近战武器。反馈及工作台定向测试 16 项、开发 E2E（断刀转拳）通过。
- **DONE · P2 枪械和弓弩**　M14 不再触发手动拉栓，弩上弦随装填进度、破甲矢用尽后可装普通矢。弹道与工作台定向测试 20 项、类型检查与开发 E2E（12 件常规武器）通过。
- **DONE · P3 特殊武器**　轨炮与弧光遵循各自穿透、温度和射速，光束与锁定同步显示，修正齐射重复扣蓝和持续冰霜回蓝。弹道测试 11 项、类型检查、开发 E2E 全 20 件武器通过。
- **DONE · P4 敌人与空间**　冻结、致盲、爆炸破势与死亡清理尚未落下的攻击，飞斧离手后独立结算。受击边缘提示接入走廊，敌人抬手与精防共用时钟。战术和移动测试 94 项、类型检查通过。
- **DONE · P2 画面复核**　调整弓弩持姿，让弩弦滑块随上弦进度移动并保持可见。检查上弦中段和举弩完成画面，覆盖 6 个上弦时间点的可见性断言，143 项单测、类型检查、lint 与生产构建通过。
- **DONE · P5 工作台**　原地补给按开局库存恢复实物弹药并同步弹匣、热量与法力。演练读取链接种子，重开清空旧遥测。已验证重复补给不增弹、空配装不生武器、暂停及失焦恢复。
- **DONE · P6 总验收**　Node 22.17.1 下类型检查、lint、143 项单测、生产构建与生产 E2E 通过。覆盖 7 套预设、10 种演练入口、徒手及 20 件武器。操作说明见 [README](README.md)，本机验收记录位于 `artifacts/reports/combat-focus/gate.md`。
