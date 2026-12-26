# COMBAT FOCUS（Ruinalike Lite 独立战斗打磨分支）

本目录是主仓库 `ruinalike-lite` 的平行工作树（分支 `combat-focus`），仅保留 **2.5D 走廊实时战斗全栈** 与 **独立战斗打磨工作台**，用于零干扰专注打磨枪械、弓弩、近战、防御、敌人 AI 与走廊空间体验。

原完整项目（探索、搜打撤、黑市、局外养成、外置工具链）完整保留在平行目录 `D:\projects\ruinalike-lite`（分支 `codex/tps-core-experience`）。

## 快速启动

```powershell
corepack pnpm dev        # 启动战斗打磨工作台 http://127.0.0.1:5178/
```

Windows 也可直接双击 [启动游戏.bat](启动游戏.bat)。

### 工作台快捷键

- `F2`：展开 / 收起左侧战斗配置抽屉（武器、星标配件自动绑定、弹药、敌群与倍率、房型、词条、机关、`restrainedTorsoPush`、JSON 快照）
- `F3`：开关实时战斗遥测浮层（FPS、举枪/收束/散布、体力/防闪锁、最近敌人 AI/前摇/精防黄窗、实时事件流）
- `F4`：同种子秒重开当前对局
- `Tab`：战术暂停 / 切武器 / 切渲染风格
- 演武场内：`Z / X` 切区、`R` 重置靶位、`T` 全部复位

### URL 直达参数

- [赤手空拳对练](http://127.0.0.1:5178/?scenario=unarmed)　左键或 V 交替出拳，空格格挡或精防，精防后近身按 F 反踢。徒手防御仍会掉血。F2 可卸下最后一把武器，或选取武器继续对比。
- `http://127.0.0.1:5178/?scenario=p2r_opening&seed=17`（其余 6 套预设：`p2r_opening`、`p2r_crossbow_pistol`、`p1_melee_squad`、`firearms_parts`、`elite_pressure`、`elemental_scifi`）
- `http://127.0.0.1:5178/?drill=yard`（5 区近战演武场）
- `http://127.0.0.1:5178/?drill=parts` / `?drill=firearms` / `?drill=squad&kit=melee&room=wide_hall`

## 目录结构

- `packages/combat-core/`：走廊移动、房型配置与战术攻击时钟
- `packages/combat-space/`：2.5D 透视投影
- `packages/combat-view/`：走廊表面与空间绘制
- `packages/shared/case/engine/`：纯 TS `AttacheCaseBoard`（统一武器/弹药/星标配件计算）
- `packages/schema/`：战斗与装备最小 Zod 契约
- `packages/modules/depth-combat/`：
  - `engine/`：`FpsArenaEngine`、`startArena`、`fps-ballistics`、`fps-weapons`、`firearm-motion`、`melee`、`drill-corridor`、`melee-yard`、`combat-sandbox-adapter`
  - `components/fps/`：`CombatStageView.vue`（纯战斗舞台）、`combat-art-loader.ts`、HUD 与反馈模块
  - `components/hud/`：2.5D 精灵碰撞、VFX、后处理与内迁基础战斗素材 `combat-art/base/`
- `apps/combat-sandbox/`：独立战斗打磨工作台

## 验证门禁

```powershell
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm test
corepack pnpm build
corepack pnpm test:e2e -- --production
```
