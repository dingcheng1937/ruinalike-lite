# 功能总表

**先按入口找到要改的功能，再按共用实现找需要一起复测的入口。** 本表记录跨阶段需要保留的能力。本轮目标、进展和真人反馈见 [进度看板](../progress.md)。方向见 [主线计划](core-gameplay-plan.md)，战斗、整备与存档的复用边界见 [基础框架](framework-baseline.md)。历史报告说明当时测了什么，当前入口以本表为索引。

| 状态 | 开发时如何处理 |
| --- | --- |
| 正式启用 | 保持现有入口、默认值、操作和存档兼容。可选设置继续可选。 |
| 实验完成 | 已有可复现的独立入口。保留对照，记录待判断的问题，转正须明确拍板。 |
| 开发中 | 保留可恢复版本，在看板写明完成部分、未完成部分和下一步。 |
| 冻结保留 | 继续能启动或读取，改共用依赖时一并验证。当前不增加需求。 |
| 明确废弃 | 仅在用户明确决定后使用。原编号保留，写明决定依据、替代入口、迁移和最后可恢复版本。 |

## 使用与复测

运行 `pnpm dev:spectrum` 后可以直接点击下方试玩链接。默认地址是本机 5176 端口。第一项检查本表的编号、状态、引用和入口覆盖。《封锁异域》的完整生产回归会自动包含下面四个浏览器分支。

| 变更涉及 | 定向命令 | 至少同时检查 |
| --- | --- | --- |
| 共用能力跨入口调整 | `pnpm test:features` | 总表、首局、战斗、群战、背包、仓库、五房读数、货梯、余烬、最后防线与封锁线 |
| 功能表、入口增删或移动 | `node --experimental-strip-types --test tests/feature-register.test.ts` | 旧编号、源码、用例、链接和去向 |
| 共用视图、菜单、URL、整备或五房边界 | `pnpm test:e2e:spectrum -- --preservation-only` | 逐个打开检视台与练习，回到新档。经典整备、目镜往返、实战深入第六房、冻结的两张独立页面 |
| 货梯、手绘、受击、单挑、木桶、枪刀或预渲染 | `pnpm test:e2e:spectrum -- --sector04-only` | 旧目镜与手绘、整排与双翼、新旧反馈、S09 部位与双手、S14 2D 拾荒者（无 WebGL）。开发服同步覆盖冻结的 S07 / S08 |
| 冻结的 3D 单挑对照（仅开发服） | `pnpm test:e2e:spectrum -- --duel3d-only` | 原版、S07 和 S08 同输入对照。需要 WebGL。生产图排除 Three.js 与预渲染图集 |
| 近战、武器切换、体力和反制 | `pnpm test:e2e:spectrum -- --melee-only` | 经典三战、演武场、单挑、部位判定、群战开线和练习 V 键差异 |
| 序章、背包交接或存档 | `pnpm test:e2e:spectrum -- --prologue-only` | 新档、重试、整备中途试玩、刷新、首战核销与重温 |

改动涉及冻结入口时，按下列范围追加检查。每个浏览器测试使用独立存档。

- X01 余烬行动沿用 `pnpm dev:spectrum`，运行 `node tests/e2e/embers.mjs`。使用其他端口时把完整的 `embers.html` 地址作为第一个参数。旧版书签另由开发环境的 `--preservation-only` 检查。
- X03 封锁线用 `pnpm dev:sprint` 启动，把该服务地址设为环境变量 `SPRINT_URL` 后运行 `node tests/e2e/sprint.mjs`。离线练习测试仅用于已有的对应试玩包。
- X08 独立演示可分别运行 `node tools/standalone-demos/fps-range/duel.test.mjs` 和 `node tools/standalone-demos/fps-range/squad.test.mjs`。

## 正式行动与共用能力

| 编号 | 功能与入口 | 状态 | 必须保留的行为、关联范围与去向 | 共用实现或接入点 | 回归依据 |
| --- | --- | --- | --- | --- | --- |
| F01 | [标题与开始行动](http://127.0.0.1:5176/)、[指定种子](http://127.0.0.1:5176/?seed=17) | 正式启用 | 首次行动与继续整备直达。高级选项保留种子、画风、练习及检视台。启动器复用本项目服务。 | [主菜单](../apps/spectrum-breach/App.vue) | [启动器](../tests/spectrum-launcher.test.ts)、[标题与设置](../tests/e2e/spectrum-breach.mjs) |
| F02 | 固定序章「失守的装卸区」、首战交接与重温 | 正式启用 | 空手起步，按真实物资制作、重试。剩余物资只在首战出发核销，重温不带出。返回 D01、S02 后仍能继续整备。 | [序章](../packages/modules/depth-combat/engine/fps-prologue.ts)、[交接](../packages/modules/depth-combat/components/fps/prologue-save.ts) | [旧档](../tests/prologue-save.test.ts)、[跨入口与重温](../tests/e2e/spectrum-prologue.mjs) |
| F03 | 正式第 1–5 房、生存起步与首撤 | 正式启用 | 白手合成弓刀，第二房手枪里程碑，第五房守关后可撤离。种子 17 的弩支线和撤离支线分档验证。 | [主控](../packages/modules/depth-combat/engine/fps-run.ts)、[遭遇](../packages/modules/depth-combat/engine/extraction-waves.ts) | [五房、弩、战报与入仓](../tests/e2e/spectrum-victory.mjs) |
| F04 | 放弃首撤、深层第 6–10 房 | 正式启用 | 先黑市、选路、整备，再入第六房。保留腕表及深层估值，深入不能提前入仓。与 F03、F05 成对验。 | [主控](../packages/modules/depth-combat/engine/fps-run.ts)、[结算](../packages/modules/depth-combat/engine/extraction-settlement.ts) | [真实 5→6](../tests/e2e/spectrum-victory.mjs)、[深层结算](../tests/fps-run.test.ts) |
| F05 | 首轮双翼、侧向预警与逐目标命中反馈 | 正式启用 | 仅首轮默认视图继承货梯表现。一次扫击按各目标实扣显示，挥空与撞箱无虚假伤害。序章、经典、深层、练习、F4 保留各自界面。 | [共用视图](../packages/modules/depth-combat/components/fps/SpectrumRunView.vue)、[受击](../packages/modules/depth-combat/components/fps/duel-impact.ts)、[投影](../packages/modules/depth-combat/components/fps/contact-points.ts) | [真实扣血与时钟](../tests/extraction-feedback.test.ts)、[切换与实战](../tests/e2e/spectrum-victory.mjs) |
| F06 | 战后奖励、黑市、路线与风险事件 | 正式启用 | 整堆以物易物、不找零，已购和净收支一致。保留种子变体、风险事件与安全路线，连同 D06 验证。 | [商店](../packages/modules/depth-combat/engine/extraction-shop.ts)、[事件](../packages/modules/depth-combat/engine/extraction-replay.ts) | [事件与契约](../tests/extraction-replay.test.ts)、[预览](../tests/extraction-preview.test.ts)、[实付](../tests/e2e/spectrum-victory.mjs) |
| F07 | 首撤解锁、局外仓、养成、封锁等级与契约 | 正式启用 | 24 格仓、取回与撤销、出售升级、旧档迁移、等级 0–3 与四种契约。演练、重温、未出发的临时取用不得改写正式进度。 | [档案](../packages/modules/depth-combat/components/fps/spectrum-profile.ts)、[主菜单](../apps/spectrum-breach/App.vue) | [档案与迁移](../tests/spectrum-profile.test.ts)、[仓库回存](../tests/stash-return.test.ts)、[跨局](../tests/e2e/spectrum-profile.mjs)、[演示与旧档](../tests/e2e/spectrum-entries.mjs) |
| F08 | [经典三战](http://127.0.0.1:5176/?classic=1)、[原版整备](http://127.0.0.1:5176/?kit)、[近战整备](http://127.0.0.1:5176/?kit=melee) | 正式启用 | 保留全谱系对照、7×4 多页与贴边合成。种子 17 纯近战三战剩 81 HP。快捷入口仍进经典整备。从检视台返回并刷新后保留已选经典模式。练习里的 `kit=melee` 只选配装。 | [入口判定](../packages/modules/depth-combat/components/fps/SpectrumRunView.vue)、[预设](../packages/modules/depth-combat/engine/fps-run-catalog.ts) | [两类携行](../tests/finite-pack-and-craft.test.ts)、[快捷入口](../tests/e2e/spectrum-entries.mjs)、[三战](../tests/e2e/spectrum-melee.mjs) |
| C01 | 战斗创建、动作时钟、受击与敌人判定 | 正式启用 | 模式仅提供配置和消费结果。正式行动与动作场沿用 100 Hz 统一动作，旧练习按原配置。打断后的旧攻击不复活，命中只结算一次。 | [startArena](../packages/modules/depth-combat/engine/corridor-adapter.ts) → [FpsArenaEngine](../packages/modules/depth-combat/engine/fps-arena-engine.ts) → [SpectrumRunView](../packages/modules/depth-combat/components/fps/SpectrumRunView.vue) | [时钟与打断](../tests/action-combat-unified.test.ts)、[攻防](../tests/tactical-combat.test.ts) |
| C02 | 锁鼠、拖动回退、中央准星和 45° 分区移动 | 正式启用 | 同一空间与碰撞判定。原地转向、闪避、蹲避、掩体、失锁暂停和恢复跨 F03、D02、S01 校验。 | [相对输入](../packages/modules/depth-combat/components/fps/use-relative-mouse.ts)、[移动](../packages/combat-core/corridor-movement.ts) | [空间](../tests/corridor-movement.test.ts)、[准星](../tests/e2e/spectrum-center-aim.mjs)、[判定线](../tests/e2e/spectrum-lines.mjs) |
| C03 | 拳刀斧管、蓄力、格挡、精防、踢击和处决 | 正式启用 | 正式版 V 切换空手与持械，左键出拳。保留体力、耐久、遮挡、人数上限和出手窗口。统一动作中松键或失锁撤回待执行防御，按住可等解锁，短按精防仍有效。旧练习按原开关，货梯额外反制仅 S04。S09 与 S14 的 V 为准星短刺，左键仍开枪。 | [近战](../packages/modules/depth-combat/engine/melee.ts)、[攻防](../packages/modules/depth-combat/engine/fps-arena-engine.ts)、[模式开关](../packages/modules/depth-combat/engine/drill-corridor.ts) | [防御缓冲](../tests/action-combat-unified.test.ts)、[松键与失锁](../tests/e2e/sector04-3d.mjs)、[刀拳与开线](../tests/melee-trial.test.ts)、[两种 V 键](../tests/e2e/spectrum-melee-trial.mjs)、[经典](../tests/e2e/spectrum-melee.mjs)、[正式](../tests/e2e/spectrum-victory.mjs) |
| C04 | 弓弩、枪械、瞄准、弹药和部位 | 正式启用 | 正式弩射后自动上弦。瞄准收束、装填打断、弹匣与装备区真实守恒，保留经典武器与部位靶。 | [弹道](../packages/modules/depth-combat/engine/fps-ballistics.ts)、[即时取点](../packages/modules/depth-combat/components/fps/ranged-hits.ts)、[投射物](../packages/modules/depth-combat/engine/fps-projectiles.ts)、[武器](../packages/modules/depth-combat/engine/fps-weapons.ts) | [射击与落点](../tests/fps-shot-resolution.test.ts)、[弹道](../tests/fps-ballistics.test.ts)、[实射与换弹](../tests/e2e/spectrum-breach.mjs)、[弩](../tests/e2e/spectrum-victory.mjs) |
| C05 | 背包、整备、合成、修械与配件 | 正式启用 | 正式和序章 4×4 单页、地面暂存、跨区直合。经典 7×4。保留旋转、拆堆、换位、锁定、撤销和星标，战斗只用已装备资源。 | [AttacheCaseBoard](../packages/shared/case/engine/case-board.ts) → [FieldKit](../packages/modules/depth-combat/components/fps/FieldKit.vue) → [装备操作](../packages/modules/depth-combat/engine/field-kit.ts) | [换位](../tests/kit-swap.test.ts)、[整备](../tests/field-kit.test.ts)、[地面与直合](../tests/finite-pack-and-craft.test.ts)、[拖放](../tests/e2e/spectrum-case.mjs) |
| C06 | [战术目镜](http://127.0.0.1:5176/?visor=1)、F4 与 X 专注 | 实验完成 | 保留可选 RPG 节奏和 0.30× 专注。退出实验恢复进入前的选择。经典与 S01–S08 沿用各自限制，双翼独立启用。实时货梯中仅 S09 与 S14 可按住 X 专注。 | [专注](../packages/modules/depth-combat/engine/fps-rpg-focus.ts)、[目镜切换](../packages/modules/depth-combat/components/fps/SpectrumRunView.vue) | [倍率](../tests/fps-rpg-focus.test.ts)、[往返](../tests/e2e/spectrum-entries.mjs)、[五房](../tests/e2e/spectrum-victory.mjs) |

## 检视台、常规练习与实验去向

**入口不会因移出首页而退役。** [检视台](http://127.0.0.1:5176/?demos=1)有 18 个按钮，另有暂停菜单的常规练习。两组有交集。[独立入口预期](../tests/fixtures/spectrum-entries.ts)与[浏览器检查](../tests/e2e/spectrum-entries.mjs)核对每个按钮、直达参数与实际落点，防止错误链接静默回到第一项。

| 编号 | 功能与入口 | 状态 | 必须保留的行为、关联范围与去向 | 共用实现或接入点 | 回归依据 |
| --- | --- | --- | --- | --- | --- |
| D01 | [分项检视台](http://127.0.0.1:5176/?demos=1)、[基础练习](http://127.0.0.1:5176/?drill) | 正式启用 | 从标题高级选项到分项，退出返回原菜单。保留种子、经典模式与原目镜偏好，练习开关和临时库存不带出。 | [菜单](../apps/spectrum-breach/DemoHub.vue)、[路由](../apps/spectrum-breach/App.vue) | [逐项往返](../tests/e2e/spectrum-entries.mjs)、[待整备存档](../tests/e2e/spectrum-prologue.mjs) |
| D02 | [无敌移动场](http://127.0.0.1:5176/?drill=movement)、[宽厅三敌](http://127.0.0.1:5176/?drill=squad&kit=melee&room=wide_hall) | 实验完成 | 保留移动、视野、绕箱对照和原鼠标回退。沿用 C02。 | [移动演练](../apps/spectrum-breach/MovementDrill.vue) | [移动与判定线](../tests/e2e/spectrum-breach.mjs)、[中央准星](../tests/e2e/spectrum-center-aim.mjs) |
| D03 | [快慢劈](http://127.0.0.1:5176/?drill=melee)、[扑抓](http://127.0.0.1:5176/?drill=grab)、[飞斧](http://127.0.0.1:5176/?drill=axe)、[三敌](http://127.0.0.1:5176/?drill=squad)、[最后一挡](http://127.0.0.1:5176/?drill=last-guard)、[双敌](http://127.0.0.1:5176/?drill=loading) | 冻结保留 | 保留旧练习的武器、V 轻击、脱困、精防、装卸区与退出。与 D04、D08 的 V 切换分开验。 | [练习入口](../packages/modules/depth-combat/components/fps/SpectrumRunView.vue) | [旧练习实战](../tests/e2e/spectrum-breach.mjs)、[新旧 V](../tests/e2e/spectrum-melee-trial.mjs) |
| D04 | [单挑](http://127.0.0.1:5176/?drill=duel)、[三敌](http://127.0.0.1:5176/?drill=combo)、[四人](http://127.0.0.1:5176/?drill=crowd)、[六人](http://127.0.0.1:5176/?drill=crowd&enemies=6)、[全配装](http://127.0.0.1:5176/?drill=crowd&loadout=full) | 实验完成 | 只用真实刀具命中开线，V 收放，左键出拳。区分普通练习、正式五房与 S04 斧手单挑。 | [试验配装](../packages/modules/depth-combat/engine/melee-trial.ts)、[开关](../packages/modules/depth-combat/engine/drill-corridor.ts) | [单挑、群战](../tests/e2e/spectrum-melee-trial.mjs)、[侧移](../tests/melee-trial.test.ts) |
| D05 | [背包溢出](http://127.0.0.1:5176/?demo=pack&scenario=overflow)、[首房](http://127.0.0.1:5176/?demo=pack&scenario=starter)、[星标](http://127.0.0.1:5176/?demo=pack&scenario=links) | 实验完成 | 仅切换 C05 的测试物品。不得污染正式携行、地面或待继承物资。 | [背包沙盒](../apps/spectrum-breach/DemoPackSandbox.vue) | [真实装备盘](../tests/demo-slices.test.ts)、[交接](../tests/e2e/spectrum-prologue.mjs)、[真实仓库往返](../tests/e2e/spectrum-victory.mjs) |
| D06 | [黑市](http://127.0.0.1:5176/?demo=economy&stage=shop)、[选路](http://127.0.0.1:5176/?demo=economy&stage=route)、[升降梯](http://127.0.0.1:5176/?demo=economy&stage=extract) | 实验完成 | 可直接进入对应决策阶段。撤离和升级仅写本次演示副本，重置或退出后丢弃。正式结算仍验 F03、F04。 | [场景预设](../packages/modules/depth-combat/engine/demo-presets.ts) | [阶段与选项](../tests/demo-slices.test.ts)、[撤离与重置](../tests/e2e/spectrum-entries.mjs) |
| D07 | [五区演武场](http://127.0.0.1:5176/?drill=yard)、战斗实验室 `/melee-range` | 实验完成 | Z/X 切区，R 重置靶位，T 恢复资源。保持练习专属静止敌人及判定边界。 | [演武场](../packages/modules/depth-combat/engine/melee-yard.ts) | [靶位](../tests/melee-yard.test.ts)、[真实按键](../tests/e2e/spectrum-yard.mjs) |
| D08 | [动作近战](http://127.0.0.1:5176/?drill=action-melee)、[远程](http://127.0.0.1:5176/?drill=action-ranged)、[三敌](http://127.0.0.1:5176/?drill=action-mixed)、[旧时钟](http://127.0.0.1:5176/?drill=action-mixed&model=legacy) | 实验完成 | 统一动作与旧模型保留同场对照，F3 时间线、F4 目镜、V 收放按各模式开关生效。 | [动作机](../packages/modules/depth-combat/engine/action-state-machine.ts)、[场景预设](../packages/modules/depth-combat/engine/demo-presets.ts) | [帧率与打断](../tests/action-combat-unified.test.ts)、[跨入口](../tests/e2e/spectrum-entries.mjs) |
| D09 | [弓弩枪械](http://127.0.0.1:5176/?drill=ranged)、[四枪](http://127.0.0.1:5176/?drill=firearms)、[部位](http://127.0.0.1:5176/?drill=parts) | 实验完成 | 保留 Z/X 切靶、原枪械节奏、部位和障碍遮挡。回改 C04 时同测。 | [靶场](../packages/modules/depth-combat/engine/demo-presets.ts) | [实射](../tests/e2e/spectrum-breach.mjs)、[部位准星](../tests/e2e/spectrum-center-aim.mjs) |
| D10 | [画面检视](http://127.0.0.1:5176/?drill=visual)、[水文站](http://127.0.0.1:5176/?drill=ink) | 实验完成 | 画风偏好与分辨率切换保留，水文站独立，不覆盖默认工业写实设置。 | [后处理](../packages/modules/depth-combat/components/hud/corridor-postfx.ts)、[水文站](../apps/spectrum-breach/ink/InkDrill.vue) | [画风](../tests/corridor-postfx.test.ts)、[水文站](../tests/e2e/spectrum-ink.mjs) |

## 04 号货梯

保留旧对照，S09 与 S14 分别验证第一人称实时 RPG 与 2D 预渲染精灵方案。3D 方向已正式冻结并独立备份于分支 `experiment/3d-combat`、远端标签 `freeze/3d-combat-2027-01-02` 及仓库外离线备份（**S10–S13 编号保留给冻结的 3D 分支，2D 集成线不回收复用**）。下表的「实验完成」表示可独立验证，保留手感与美术的真人判断。**已进入正式五房的部分只有 F05 所列表现**。手绘、反制和占位音不随之转正。

| 编号 | 功能与入口 | 状态 | 必须保留的行为、关联范围与去向 | 共用实现或接入点 | 回归依据 |
| --- | --- | --- | --- | --- | --- |
| S01 | [原版三人伏击](http://127.0.0.1:5176/?drill=sector04)、[持斧者](http://127.0.0.1:5176/?drill=sector04&foe=infected)、[猎杀者](http://127.0.0.1:5176/?drill=sector04&foe=hunter)、[投掷手](http://127.0.0.1:5176/?drill=sector04&foe=thrower) | 实验完成 | 默认整排、无手绘。保持慢接近、原速挥击与飞斧、轮流进攻。本组实时场禁用专注减速和战中配装。 | [遭遇](../apps/spectrum-breach/sector04/encounters.ts)、[货梯](../apps/spectrum-breach/sector04/SectorDrill.vue) | [时钟](../tests/sector04.test.ts)、[四场对照](../tests/e2e/spectrum-sector04.mjs) |
| S02 | [手绘持械](http://127.0.0.1:5176/?drill=sector04&hands=1) | 实验完成 | 旧入口仅 `hands=1` 动态加载。S09 另用同套图集绘制双手。保留原版互切、钢管、枪械、弓弩、空手手背和格挡。图集随仓库保存。默认是否启用待真人决定。 | [前景](../apps/spectrum-breach/sector04/hands.ts)、[图集索引](../apps/spectrum-breach/sector04/hand-cels.ts)、[动作](../apps/spectrum-breach/sector04/hand-motion.ts)、[近战](../apps/spectrum-breach/sector04/hand-melee.ts)、[手枪](../apps/spectrum-breach/sector04/pistol-ink.ts) | [同输入、切枪、姿势](../tests/e2e/spectrum-sector04.mjs)、[空手](../tests/e2e/sector04-barrel.mjs) |
| S03 | [双翼 HUD](http://127.0.0.1:5176/?drill=sector04&hud=split) | 实验完成 | 整排、双翼、双翼加手绘均保留，比较距离、预警、槽位、格挡与伤害读数。共用表现变动复测 F05。 | [双翼](../apps/spectrum-breach/sector04/split-hud.ts)、[读数](../apps/spectrum-breach/sector04/hud-state.ts) | [状态](../tests/sector04-hud.test.ts)、[布局对照](../tests/e2e/sector04-hud.mjs) |
| S04 | [近战 v2](http://127.0.0.1:5176/?drill=sector04&foe=duel)、[老练斧手](http://127.0.0.1:5176/?drill=sector04&foe=veteran) | 实验完成 | 保留控距、挥空反击、架防、冲抓、敌方精防和反劈。普通与老练各自配置，禁止套给所有敌人。 | [单挑规则](../packages/modules/depth-combat/engine/melee-duel.ts) | [反制窗口](../tests/sector04-duel.test.ts)、[实战](../tests/e2e/sector04-duel.mjs) |
| S05 | [普通斧手新反馈](http://127.0.0.1:5176/?drill=sector04&foe=duel&hud=split&hands=1)、[原反馈](http://127.0.0.1:5176/?drill=sector04&foe=duel&hud=split&hands=1&impact=0) | 实验完成 | 只切 `impact` 对照，不改实扣、动作和 AI。返菜单清理临时参数。M 占位音默认关闭，听感单独验。 | [受击](../packages/modules/depth-combat/components/fps/duel-impact.ts)、[前景](../packages/modules/depth-combat/components/fps/duel-ink.ts) | [新旧反馈与手绘组合](../tests/e2e/sector04-duel.mjs) |
| S06 | [木桶十档](http://127.0.0.1:5176/?drill=sector04&foe=barrel&hud=split) | 实验完成 | 0 档基准、1–10 档逐项叠加。H 单项、M 静音、T 重练，动作时钟和耐久一致。与 D07 分开保留。 | [木桶](../packages/modules/depth-combat/components/fps/barrel-lab.ts) | [状态](../tests/sector04-barrel.test.ts)、[十一组输入](../tests/e2e/sector04-barrel.mjs) |
| S07 | [3D 单挑](http://127.0.0.1:5176/?drill=sector04&foe=duel&hud=split&duel3d=1)、[原版同场](http://127.0.0.1:5176/?drill=sector04&foe=duel&hud=split) | 冻结保留 | 3D 方向已冻结归档（分支 `experiment/3d-combat`、标签 `freeze/3d-combat-2027-01-02`），当前不追加新需求。集成线保留两版对照，仅开发服普通斧手按参数加载 Three.js，立体模型取点，保留 S04 的移动、攻击时钟、距离、格挡和结算。 | [入口](../apps/spectrum-breach/sector04/SectorDrill.vue)、[场景](../apps/spectrum-breach/sector04/duel3d/scene.ts) | [对照、部位与退出](../tests/e2e/sector04-3d.mjs) |
| S08 | [3D 交锋 P0](http://127.0.0.1:5176/?drill=sector04&foe=duel&hud=split&duel3d=p0) | 冻结保留 | 3D 方向已冻结归档（分支 `experiment/3d-combat`、标签 `freeze/3d-combat-2027-01-02`），当前不追加新需求。开发服普通斧手与钢管共用 S07 场景和 S04 攻防。原版与上版 3D 均可直达或切换重开，未改攻防时钟、伤害及存档。 | [交锋](../apps/spectrum-breach/sector04/duel3d/engagement.ts)、[钢管](../apps/spectrum-breach/sector04/duel3d/pipe-pose.ts)、[步法](../apps/spectrum-breach/sector04/duel3d/footwork.ts)、[关节求解](../apps/spectrum-breach/sector04/duel3d/kinematics.ts) | [关节和握持](../tests/sector04-kinematics.test.ts)、[三版与接触](../tests/e2e/sector04-3d.mjs) |
| S09 | [枪刀交锋](http://127.0.0.1:5176/?drill=sector04&foe=anatomy)、[伤腿斧手](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&stance=24)、[双敌截击](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&pressure=1&rig=disrupt_core) | 实验完成 | 本遭遇及 S14 对照启用左枪右刀、V 准星短刺、按住 X 0.30 倍选部位和 F 追踢扣体。保留常速与低动态对照。追踢与补刀时后排仍可推进和命中。同室接敌不回满，重开还原临时配装。共用 C01–C06，S01–S08 保持原节奏与限制，正式五房不切换。 | [入口](../apps/spectrum-breach/sector04/AnatomyDrill.vue)、[配装](../apps/spectrum-breach/sector04/anatomy.ts)、[双手](../apps/spectrum-breach/sector04/paired-hands.ts)、[界面](../apps/spectrum-breach/sector04/anatomy-hud.ts)、[部位选择](../packages/modules/depth-combat/components/fps/part-focus.ts) | [判定与资源](../tests/sector04-anatomy.test.ts)、[同输入实机](../tests/e2e/sector04-anatomy.mjs)、[录制](../tools/experiments/record-sector04-anatomy.mjs)、[验收单](../artifacts/reports/sector04-anatomy/gate.md) |
| S14 | [2D 拾荒者](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&sprite=paper)、[八成异变](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&sprite=paper&mutation=chance)、[黑眼不变](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&sprite=paper&mutation=never) | 实验完成 | 仅开发服。已从冻结的 3D 分支剥离并迁入 2D 集成线（零 Three.js/GLB/Blender，S10–S13 保留于 `freeze/3d-combat-2027-01-02`）。预渲染 15 段 206 帧图集与逐帧部位蒙版，复用 S09 走廊与双手、共用点睛异变机制与战后复盘，可无 WebGL 试玩，生产包排除图集且不改正式档。 | [画面](../apps/spectrum-breach/sector04/paper2d/index.ts)、[瞄准](../apps/spectrum-breach/sector04/paper2d/projection.ts)、[遭遇](../apps/spectrum-breach/sector04/paper2d/scavenger.ts)、[复盘](../apps/spectrum-breach/sector04/paper2d/review.ts)、[死亡分支](../packages/modules/depth-combat/engine/enemy-revival.ts) | [图集](../tests/sector04-paper-sprites.test.ts)、[规则](../tests/sector04-paper-combat.test.ts)、[复盘](../tests/sector04-night-review.test.ts)、[2D 实战](../tests/e2e/sector04-paper.mjs)、[说明](sector04-paper-sprites.md) |

## 其他入口、探索与开发工具

[主线计划的保留范围](core-gameplay-plan.md)继续生效。冻结项目保留原路径、独立存档和复测办法。涉及共用底座才扩大验证，专项改动不要求逐个重玩历史项目。

| 编号 | 功能与入口 | 状态 | 必须保留的行为、关联范围与去向 | 共用实现或接入点 | 回归依据 |
| --- | --- | --- | --- | --- | --- |
| X01 | [余烬行动](http://127.0.0.1:5176/embers.html)、[开发期旧版](http://127.0.0.1:5176/embers.html?legacy) | 冻结保留 | 两房教学、三波、单独存档。现版共用整备和战斗，历史 JS 版仅开发环境对照。抓住时暂停撤退，挣脱再撤，读档保留物资与残敌。 | [入口](../apps/spectrum-breach/embers.html)、[版本选择](../apps/spectrum-breach/embers/entry.ts)、[远征](../apps/spectrum-breach/embers/expedition.ts) | [共用版](../tests/embers-shared.test.ts)、[旧版](../tests/embers.test.ts)、[新旧入口](../tests/e2e/spectrum-entries.mjs)、[五段通关与撤退读档](../tests/e2e/embers.mjs) |
| X02 | [最后防线](http://127.0.0.1:5176/survival.html) | 冻结保留 | 五波、波间强化、生命与装备资源延续，存档独立。禁撤退只限本玩法。 | [入口](../apps/spectrum-breach/survival.html)、[模式](../apps/spectrum-breach/survival/run.ts) | [五波资源](../tests/survival.test.ts)、[开战退出](../tests/e2e/spectrum-entries.mjs) |
| X03 | 封锁线 `pnpm dev:sprint` | 冻结保留 | 保持三战短局、练习和原有合成/防御流程。 | [入口](../games/rpd-last-roll/sprint/index.html)、[短局](../games/rpd-last-roll/sprint/Sprint.vue) | [短局](../tests/sprint.test.ts)、[三战](../tests/e2e/sprint.mjs)、[已有离线包练习](../tests/e2e/sprint-practice.mjs) |
| X04 | 探索 `pnpm dev`，按 `GAME` 选游戏 | 冻结保留 | 保留三作的 YAML、Ink、主题、存档与独立通关脚本。探索合流与独立主线解耦。 | [警局序章](../games/rpd-prologue/game.yaml)、[最后一卷胶卷](../games/rpd-last-roll/game.yaml)、[琥珀灯塔](../games/amber-lighthouse/game.yaml) | [序章](../tests/e2e/rpd-prologue.mjs)、[胶卷](../tests/e2e/rpd-last-roll.mjs)、[灯塔](../games/amber-lighthouse/walkthrough.yaml) |
| X05 | 探索内核、存读档和可选模块 | 正式启用 | 无头 TS、Ink 副作用只执行一次、先写状态后演出。模块由各自游戏挂载，旧档可读。 | [内核](../packages/core/engine/index.ts)、[Ink](../packages/core/engine/ink-runtime.ts)、[存档](../packages/core/engine/save.ts)、[锁](../packages/modules/puzzle-lock/index.ts)、[合成](../packages/modules/item-combine/index.ts)、[资源](../packages/modules/status-resource/index.ts)、[网格](../packages/modules/grid-case/index.ts)、[旧战斗](../packages/modules/depth-combat/index.ts) | [引擎](../tests/engine.test.ts)、[按需模块](../tests/optional-modules.test.ts)、[网格](../tests/grid-case.test.ts)、[旧战斗](../tests/depth-combat.test.ts) |
| X06 | 走廊模块、线索及测试夹具 | 冻结保留 | 保持战斗接入、撤离、死亡与残敌回写。G2 人工闸门未放行。 | [走廊模块](../packages/modules/corridor-fps/index.ts)、[走廊夹具](../games/_corridor-fixture/corridor-fps.yaml)、[探索夹具](../tests/fixtures/rpd-demo/game.yaml) | [回写](../tests/corridor-fps-module.test.ts)、[线索](../tests/corridor-clues.test.ts)、[联调](../tests/e2e/corridor-fps.mjs) |
| X07 | 五份早期房型、射击与双视角原型 | 冻结保留 | 仅供参考。维持原文件与可达性，禁止从中复制第二套战斗。 | [房型](../demos/1.4-room-templates.html)、[二维靶场](../demos/2d_fps_v2.html)、[单敌](../demos/re4r_3d_fps_vs.html)、[自由移动](../demos/re4r_3d_fps_vs_FREE.html)、[双视角](../demos/tps_demo.html) | [文件在位](../tests/feature-register.test.ts)，交互需手动打开各页核对 |
| X08 | 四份独立演示 | 冻结保留 | 保留原路径和独立测试，不能替代正式链路验收。 | [靶场](../tools/standalone-demos/fps-range/index.html)、[单挑](../tools/standalone-demos/fps-range/duel.html)、[小队](../tools/standalone-demos/fps-range/squad.html)、[第三人称](../tools/standalone-demos/tps-core/index.html) | [文件在位](../tests/feature-register.test.ts)、[单挑](../tools/standalone-demos/fps-range/duel.test.mjs)、[小队](../tools/standalone-demos/fps-range/squad.test.mjs) |
| T01 | 战斗实验室、编辑工作台 | 正式启用 | `pnpm combat:lab`、`pnpm workbench` 各自启动，保持和主线运行时隔离。 | [实验室](../tools/combat-lab/index.html)、[工作台](../tools/workbench/index.html) | [实验室](../tests/e2e/combat-lab.mjs)、[工作台](../tests/workbench.test.ts) |
| T02 | 关卡生产、Schema、可达图与通关 | 正式启用 | Zod 为事实源，导出、严格校验、图与通关脚本保持一致。 | [Schema](../packages/schema/index.ts)、[脚手架](../tools/create-game/create-game.ts)、[校验](../tools/validator/validate-game.ts)、[图](../tools/puzzle-graph/analyze-graph.ts)、[通关](../tools/walkthrough/run-walkthrough.ts) | [Schema](../tests/schema-export.test.ts)、[校验](../tests/validator.test.ts)、[可达性](../tests/puzzle-graph.test.ts)、[通关](../tests/walkthrough.test.ts) |
| T03 | 数值目录、平衡和背包试算 | 正式启用 | `pnpm balance` 读取真实配置，只在独立试算中应用候选。 | [试算](../tools/balance/cli.ts)、[初值](../tools/balance/catalog.ts) | [目录](../tests/balance-catalog.test.ts)、[战斗](../tests/balance-trial.test.ts)、[背包](../tests/backpack-trial.test.ts) |
| T04 | 美术导入、出图与构建工具 | 正式启用 | 本地配置不入库，生产构建不自动制作试玩包。 | [参考图](../tools/asset-ingest/ingest-ref.ts)、[生成](../tools/comfy-gen/generate.ts)、[构建](../tools/release/build-game.ts)、[主线多页](../apps/spectrum-breach/vite.config.ts)、[正式页](../apps/spectrum-breach/index.html) | [导入](../tests/asset-ingest.test.ts)、[出图配置](../tests/comfy-gen.test.ts)、[发布检查](../tests/release.test.ts) |

## 登记和变更

- 用同一编号维护同一能力。入口、默认行为、依赖、证据或去向发生变化时，在对应行同步更新。新增能力按组顺延编号，并更新[编号校验](../tests/feature-register.test.ts)中的 `registeredThrough`。废弃不删行、不回收编号。美术帧和数值归入所属功能。
- 每行按「编号、入口、状态、保护范围与去向、实现、回归」六列填写。试玩链接放入口列，后两列用仓库相对链接。没有自动用例时写清“人工验证”及操作和判断标准，未验证的结论继续留在看板。
- 一项实验只有在明确决定后才合入正式、独立保留或废弃。部分回迁需记录来源、接收范围、仍保留的对照与退役条件。当前等待五房盲测和手绘独立对照，未新增废弃项。
