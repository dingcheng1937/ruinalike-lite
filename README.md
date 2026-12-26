# COMBAT FOCUS（Ruinalike Lite 独立战斗打磨分支）

本目录是主仓库 `ruinalike-lite` 的平行工作树（分支 `combat-focus`），仅保留 **2.5D 走廊实时战斗全栈** 与 **独立战斗打磨工作台**，用于零干扰专注打磨枪械、弓弩、近战、防御、敌人 AI 与走廊空间体验。

原完整项目（探索、搜打撤、黑市、局外养成、外置工具链）完整保留在平行目录 `D:\projects\ruinalike-lite`（分支 `codex/tps-core-experience`）。

## 快速启动

```powershell
corepack pnpm dev        # 启动战斗打磨工作台 http://127.0.0.1:5178/
```

Windows 也可直接双击 [启动游戏.bat](启动游戏.bat)。

### 工作台快捷键

- `F2` 仅在自由打磨中展开或收起配置抽屉，可调整武器、星标配件、弹药、敌群与倍率、房型、词条、机关、`restrainedTorsoPush` 和 JSON 快照。直接打开或从暂停页打开都会停表、释放鼠标并清空按住的输入。收起后点击画面继续，选择「应用配置并立即进入战斗」会直接开新局。
- `F3`：开关实时战斗遥测浮层（FPS、举枪/收束/散布、体力/防闪锁、最近敌人 AI/前摇/精防黄窗、实时事件流）
- `F4`：同种子秒重开当前对局
- `Tab`：战术暂停 / 切武器 / 切渲染风格
- 演武场内：`Z / X` 切区、`R` 重置靶位、`T` 全部复位

### 从徒手到持械

先进入[赤手空拳对练](http://127.0.0.1:5178/?scenario=unarmed)，点击画面捕获鼠标。左键或 `V` 交替出拳，空格格挡。徒手格挡仍会掉血。精防后近身按 `F` 反踢，再按住 `W` 追上倒地的敌人，看到「F 踩踏处决」时再按一次 `F`。

按 `F2` 添加武器并应用配置，可在相同敌群下对比手感。两种刀都能刺击处决，短斧下劈，钢管下砸。武器耐久耗尽或卸下最后一把武器后，徒手用脚踩踏，不消耗武器耐久。

| 直达场景 | 试试这些操作 |
| --- | --- |
| [宽厅近战三敌](http://127.0.0.1:5178/?scenario=p1_melee_squad) | 数字键切换短斧、钢管和小刀。左键快攻，按住右键蓄力后松开，观察命中、撞墙和挥空时的回收动作。 |
| [弓刀起步（默认）](http://127.0.0.1:5178/?scenario=p2r_opening&seed=17) | 按住右键举弓，左键拉弦，松左键射箭。先松右键可取消。 |
| [弩枪切换](http://127.0.0.1:5178/?scenario=p2r_crossbow_pistol) | 右键举弩，左键射击，`R` 上弦。试试上弦中按空格格挡，观察弩弦和余弹。 |
| [四枪部位拆解](http://127.0.0.1:5178/?scenario=firearms_parts) | 按住右键瞄准，左键射击。切换霰弹枪和狙击枪，比较泵动、拉栓与再开火时机。 |
| [精英敌群](http://127.0.0.1:5178/?scenario=elite_pressure) | 用 `F3` 对照敌人抬手、精防窗口和受击方向。 |
| [科幻与元素](http://127.0.0.1:5178/?scenario=elemental_scifi) | 右键瞄准，轨炮按住左键蓄力后松开，冰霜按住左键持续施放。观察热量和法力变化。 |

“满血满弹”在原地补充生命、体力和配装资源，弹药按开局库存补足，保留当前敌人状态和计时。要从头复测，用 `F4` 恢复开局敌群和弹药、清空本局遥测事件。场景和演练链接均可追加 `&seed=17` 固定种子。未指定时，自由打磨使用所选预设的种子，专项演练使用 42。调试快照记录本局实际种子。

### 专项演练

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
