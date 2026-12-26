# COMBAT FOCUS 实时看板（分支 `combat-focus`）

## GOAL · 独立 2.5D 走廊战斗打磨（`D:\projects\COMBAT_FOCUS`）

- **DONE · 平行工作树建分支与纯净战斗栈裁剪**　通过 `git worktree add -b combat-focus ../COMBAT_FOCUS` 在平行目录建独立战斗分支（主仓 `D:\projects\ruinalike-lite` 保持零改动）。将 `@combat-art` 基础图迁入 `packages/modules/depth-combat/components/hud/combat-art/base/`，从 `SpectrumRunView.vue` 抽离共用纯战斗舞台 `CombatStageView.vue`，新增纯 TS 快捷配装适配器 `combat-sandbox-adapter.ts` 与独立工作台 `apps/combat-sandbox/`（端口 `5178`，含 6 套打磨场景、自由武器/星标配件/敌群与倍率编排、9+1 专项演练与演武场、`F2/F3/F4` 效率热键与实时遥测）。
- **已定**　本分支仅保留战斗全栈，严守共用 `startArena` → `FpsArenaEngine` → `CombatStageView` 与单源 `AttacheCaseBoard` 弹药/配件计算，严守零音频红线（仅默认静音程序化占位音）。
- **DONE · 精防窗口时间轴统一**　`FpsArenaEngine` 暴露 `enemyPerfectWindowMs` / `attackWindupMs` 单一来源，HUD 预警条、弹反提示与武器闪光同步到实际判定，修正战术 260ms 窗口被 HUD 按 185ms 绘制导致约 75ms 晚按的问题；134 项单测、类型检查、lint、生产构建与战斗沙盒 E2E 全通过。
- **TODO · 真人体验与首轮战斗打磨选点**　运行 `corepack pnpm dev` 打开 [http://127.0.0.1:5178/](http://127.0.0.1:5178/)，结合 6 套场景、`restrainedTorsoPush` 开关与 `F3` 实时遥测确认下一项重点打磨的战斗机制/手感目标。
