# COMBAT FOCUS 实时看板（分支 `combat-focus`）

## GOAL · 独立 2.5D 走廊战斗打磨（`D:\projects\COMBAT_FOCUS`）

- **已定**　经典 FPS 近战、射击仅作独立对照。复用灰盒场的移动和场景，武器与对手限 Demo 内，未改正式战斗和整备。
- **DONE · 独立攻防场**　[近身练习](http://127.0.0.1:5194/classic-combat.html)、[远程靶道](http://127.0.0.1:5194/classic-combat.html?zone=2)和[混合对抗](http://127.0.0.1:5194/classic-combat.html?zone=3)共用 5 种武器。类型检查、lint、172 项单测、双入口构建与开发和生产回归通过。见[案例与验收](docs/classic-combat-comparison.md)和[浏览器回归](tests/e2e/classic-combat.mjs)。
- **TODO · 真人试玩**　比较短棍与动力锯的贴身距离、手枪与霰弹的瞄准要求、爆破弹提前量。试玩后由 Codex 中档整理手感反馈，是否接入正式战斗另定。
- **DONE · 灰盒场地复用**　[场地与输入](demos/classic-fps/lab.ts)统一处理锁鼠、暂停、复位和移动。场景可单独控制人形靶，原五区动作不变。移动场开发及生产浏览器回归通过。
- **已定**　经典 FPS 只作独立移动对照。360° 转身、斜向等速和局部靶位碰撞仅在 Demo 生效，正式战斗继续使用原分区和前线。
- **DONE · 移动对照场**　[五区灰盒](http://127.0.0.1:5194/classic-fps.html)由 `corepack pnpm dev:classic-fps` 启动。类型检查、lint、156 项单测、Demo 开发与生产回归、原工作台构建与生产回归通过。见[入口与验证](README.md#经典-fps-移动对照场)、[移动单测](tests/classic-fps-motion.test.ts)和[浏览器回归](tests/e2e/classic-fps.mjs)。
- **TODO · 真人试玩**　[单靶环绕](http://127.0.0.1:5194/classic-fps.html?zone=4)按 D 并向左转头，观察轨迹能否贴近 2 米圈，判断锁鼠、起停与贴墙手感。试玩后由 Codex 中档整理差异，是否接入正式战斗另定。
- **已定**　所有近战都能对倒地目标按 F 处决。小刀刺击、短斧下劈、钢管下砸，空手踩踏。
- **DONE · 近战处决**　复用原反踢、目标筛选和处决时钟。类型检查、lint、146 项单测、构建和生产 E2E 通过。实战补测已核对四种动作及耐久结算，见本机 `artifacts/reports/melee-finish/gate.md`。
- **已定**　仅完成独立战斗项目，徒手先行，再打磨持械、敌人与空间。核心乐趣留在基础手感试玩后讨论。
- **已定**　复用 `startArena` → `FpsArenaEngine` → `CombatStageView` 与 `AttacheCaseBoard` 的弹药、配件结算。音频仅允许默认静音的程序化占位音。
- **DONE · 配置抽屉与暂停输入**　F2、工具栏和暂停页共用入口，演练忽略 F2。打开抽屉时停表、释放鼠标、清空输入，收起后等待主动恢复。类型检查与[虚拟锁定向回归](tests/e2e/sandbox-controls.mjs)通过，覆盖移动、举防、蓄力、连射和窗口失焦。
- **DONE · 演练种子与回归**　快照读取当前走廊实际种子。默认 42、显式 73、跨预设返回、F4 敌群与弹药复位、遥测清空、徒手普防与精防对照通过。类型检查、lint、147 项单测、构建和生产 E2E 全通过。见[开发计划](docs/combat-focus-next.md)与本机 `artifacts/reports/sandbox-controls/gate.md`。
- **TODO · 真人试玩**　[赤手空拳，种子 17](http://127.0.0.1:5178/?scenario=unarmed&seed=17) 验证原生锁鼠、出拳力度、精防反踢后追近再按 F 踩踏的节奏。用 F2 在同一敌群中对照持械手感。
- **TODO · 试玩后 / Codex 中档**　先复现最影响操作的一项反馈，再定向修复。若涉及共用判定，建议高档。

## DONE · 前期记录

- **DONE · 2026-12-26 复验**　`3bbb4d9` 通过独立分支全部五项门禁，单测 143/143，生产回归覆盖 7 套预设、10 个演练和 20 件武器。虚拟锁补测打通徒手普防、精防与反踢。见[复验与后续计划](docs/combat-focus-next.md)和本机 `artifacts/reports/combat-focus-recheck/gate.md`。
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
