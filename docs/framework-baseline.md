# Ruinalike Lite 基础框架与复用约定

**默认沿用已有系统。只有任务明确针对的部分才改变。** 适用于新模式、关卡、练习、原型、试玩、测试和协作开发。用户要求“做个 Demo”时，默认交付运行在原有框架上的可玩入口。

本约定记录项目的长期开发边界。长期开启、实验与冻结入口见[功能总表](feature-register.md)。当前阶段和人工验收状态见 [progress.md](../progress.md)。下面的文件名用于定位实际实现，日后重构可更新路径，原有行为和数据约定继续有效。

## 模块与分支

当前 2D 集成线是 `codex/tps-core-experience`。开始一个模块时从最新已验证版本切短分支，先核对调用方和测试。涉及同一接口的改动先合共用部分，再让使用方同步。按职责提交推送，基于最新集成线复测后合回。集成线前进时重新核对受影响的用例，禁止用旧分支覆盖新改动。

| 修改位置 | 负责 | 必须沿用 |
| --- | --- | --- |
| 2D 视图与命中取点 | 相机、精灵、掩体和部位坐标，原有晃动及穿透规则 | 画面与取点使用同一投影。动画和 HUD 消费结果 |
| 弹道与命中处理 | 即时射击按弹丸采样，投射物按原时钟飞行和触发，向引擎提供目标与部位 | 共用动作时钟、攻击、伤害及资源结算，单次命中只结算一次 |
| 3D 对照 | `experiment/3d-combat` 从同一基线独立演进。开发服由 `SectorDrill` 和 `AnatomyDrill` 按需装载 `duel3d/`，通过 `DuelScene` 绘制、取点和释放资源 | 集成线保留 S04、S07、S08 及原书签。共用规则先在 2D 集成线完成验证，再同步给 3D。生产图排除 Three.js |

### C04 弹道试点

- [即时射击](../packages/modules/depth-combat/components/fps/ranged-hits.ts)的 `collectHitscan` 按扣扳机时的相机逐弹调用[场景取点](../packages/modules/depth-combat/components/fps/fps-stage-helpers.ts) `hitTestWorldAll`。保持穿透顺序与部位坐标。新旧动作都由 `commitUnifiedRangedFire` 判断是否开火，成功后才处理掩体、飞斧和场景道具。
- [投射物](../packages/modules/depth-combat/engine/fps-projectiles.ts)由原动作时钟推进。`stepProjectiles` 返回落点，`resolveProjectileImpact` 调用原引擎结算。冰枪在落点取样，追踪弹沿用锁定目标。视图负责火花和反馈，实验室可继续从 `fps-ballistics.ts` 导入原推进函数。
- [独立回归](../tests/fps-shot-resolution.test.ts)用 `node --experimental-strip-types --test tests/fps-shot-resolution.test.ts`。改动共用行为时同时对照实际场景、配装、种子、时钟与输入。成长、词条、跳跃等新规则分别立项，实验合入和正式启用分别决定。

## 一、判断本次可以改什么

| 任务 | 默认做法 | 保持原样 |
| --- | --- | --- |
| 新模式、教学、连续挑战 | 在模式控制器安排初始物品、敌人组合、奖励、选路、整备和结算 | 输入、镜头、战斗判定、背包操作、存档兼容 |
| 增加物品、敌人、配方、房型或数值变体 | 使用现有目录、Schema、配置与效果。独立参数只作用于指定模式 | 其他模式数据和全局默认值 |
| 需要全新能力 | 说明现有接口缺什么，给共用实现增加最小能力。优先复用现有视图，必要时抽出可共用部分 | 未启用该能力的入口、已有操作与状态语义 |
| 明确调整底层机制或界面 | 只修改指定目标，记录修改前后的行为、受影响的入口和验证结果 | 相邻但未点名的系统 |

用户明确的改动按其指定范围执行，无需为每次复用单独请示。若用户只指定结果，先按兼容现有玩法的方式实现。只有无法兼容且必须改变已定规则时，才把具体冲突交给用户决定。

## 二、共用能力和接入位置

| 基础部分 | 既有实现 | 默认继承的行为 |
| --- | --- | --- |
| 战斗创建与结算 | [startArena](../packages/modules/depth-combat/engine/corridor-adapter.ts) → [FpsArenaEngine](../packages/modules/depth-combat/engine/fps-arena-engine.ts) | 同一块装备盘、生命、刀耐久、弹匣、种子、波次和房型进入战斗。由战斗引擎结算，模式只消费结果 |
| 输入、镜头、战斗界面 | [SpectrumRunView](../packages/modules/depth-combat/components/fps/SpectrumRunView.vue)、[舞台绘制](../packages/modules/depth-combat/components/fps/fps-stage-helpers.ts)、[枪械运动](../packages/modules/depth-combat/engine/firearm-motion.ts) | 举枪、收束、开火、换弹、切枪、暂停、镜头反馈、预警与 HUD 共用。全项目走廊 FPS 统一使用锁定鼠标、中央准星和 45° 分区移动，详见下方约定 |
| 攻击、防御与敌人 | [弹道](../packages/modules/depth-combat/engine/fps-ballistics.ts)、[武器目录](../packages/modules/depth-combat/engine/fps-weapons.ts)、[战斗引擎](../packages/modules/depth-combat/engine/fps-arena-engine.ts) | 命中部位、遮挡、伤害、破势、刀拳、格挡、精防、踢击、处决、飞斧、抓抱、敌人行为与死亡判定 |
| 空间与移动 | [移动碰撞](../packages/combat-core/corridor-movement.ts)、[房型](../packages/combat-core/corridor-rooms.ts)、[走廊战斗](../packages/modules/depth-combat/engine/drill-corridor.ts)、[投影](../packages/combat-space/tactical-projection.ts)、[显示](../packages/combat-view/) | WASD、闪避、蹲避、掩体、前排限制、追击、撤退和通过线使用已有空间与时钟 |
| 背包与整备 | [AttacheCaseBoard](../packages/shared/case/engine/case-board.ts)、[FieldKit](../packages/modules/depth-combat/components/fps/FieldKit.vue)、[装备操作](../packages/modules/depth-combat/engine/field-kit.ts)、[换位](../packages/modules/depth-combat/engine/kit-swap.ts) | 物品实例、装备栏、主背包、旋转、拖放、拆堆、换位、锁定、撤销、合成、配件星标和包内加成。独立入口需要解耦时从现有界面抽取 |
| 物品和资源状态 | [网格契约](../packages/schema/grid-case.ts)、[网格模块](../packages/modules/grid-case/hooks.ts)、[资源模块](../packages/modules/status-resource/) | 物品实例和数量由共用网格管理。战斗仅使用已装备资源。探索旗标、物品与模块状态沿原接口读写 |
| 局内流程 | [FpsRunController](../packages/modules/depth-combat/engine/fps-run.ts)、[三战目录](../packages/modules/depth-combat/engine/fps-run-catalog.ts) | 先复用现有整备、种子、战报、奖励和重开能力。不同流程可有自己的控制器，但不另算命中、伤害或库存 |
| 探索、剧情与存档 | [无头内核](../packages/core/engine/)、[Ink](../packages/core/engine/ink-runtime.ts)、[存档](../packages/core/engine/save.ts)、[走廊接入](../packages/modules/corridor-fps/hooks.ts) | 探索在纯 TS 内核运行，地图与数据用 YAML，剧情用 Ink。通过模块挂载战斗，统一回写胜利、撤离、死亡和残敌 |
| 内容与工具 | [共享 Schema](../packages/schema/)、[架构规格](architecture-spec.md)、[模块规格](module-spec.md)、[开发约定](../AGENTS.md) | Zod 为配置契约来源，JSON Schema 同步导出。游戏内容隔离，模块按需打包，校验、路径分析和通关脚本沿用现有工具链 |

### 单局数值试算

`FpsRunOptions.weaponBases` 只为本局已有武器提供基础参数，经 `startCombat`、`startArena` 传给 `FpsArenaEngine`。装备同步时从基础参数重新结算配件与弹种，重开恢复原值。未传入时沿用各入口原来的武器目录和操作。破甲矢伤害与直接命中削盾分别沿用 [fps-weapons.ts](../packages/modules/depth-combat/engine/fps-weapons.ts) 中的两次取整。

[数值目录与初值估算](../tools/balance/catalog.ts)只读正式定义。外部开发工具可以为独立试验生成候选，禁止自动写回游戏、改动共享表或存档。覆盖范围与隔离验证见[目录和单局回归](../tests/balance-catalog.test.ts)。

### 固定剧情序章与首局

《封锁异域》由 [FpsPrologue](../packages/modules/depth-combat/engine/fps-prologue.ts) 安排固定遭遇、物资和段落重试，沿用同一个 `FpsRunController`、战斗链和整备操作。空手遭遇直接开战，普通整备仍要求装备武器。教学提示根据真实配方、摆位、弹匣、敌人和战斗结果更新。战斗入口可把已有弹匣交给 `startArena` 校正，装填数量已包含在网格总量内。

[首局交接](../packages/modules/depth-combat/components/fps/prologue-save.ts)只保存序章结束时的背包和锁定状态。正式第 1 房按玩家所选种子重新生成，用交接物资替换起步物资，出发时核销。首次正式撤离才开仓，教学失败与重温不写战绩或仓库。见[序章流程](../tests/fps-prologue.test.ts)、[交接与旧档](../tests/prologue-save.test.ts)和[浏览器操作](../tests/e2e/spectrum-prologue.mjs)。

### 局外仓与整备

《封锁异域》搜打撤沿用 `FpsRunController`、`FieldKit` 与 `AttacheCaseBoard`。正式搜打撤与固定序章默认开启 **`4×4`（16 格）单页有限携行主背包**（`carryCols = 4`，连同初始双基础包 12 格装备栏共 28 格随身容量）与**跨区直接合成**（`directCraft = true`，材料齐备且未锁定时可跨装备栏、主背包与地面一键合成，无需手动挪动贴边；配件星标加成与包具增幅仍走装备栏空间摆放）。超出 16 格的战利品或手动「丢到地面」的物品进入**地面暂存区**（`groundTray`），整备期可随时装回、参与合成或 `Ctrl+Z` 撤销，但**不计入黑市抵扣与撤离折算，且按下出发进入战斗/升降梯时永久舍弃**。经典三战（`?classic=1`）与独立整备练习（`?kit`）保持 `7×4` 多页储存与贴边合成不变，回归见[有限携行与直合单测](../tests/finite-pack-and-craft.test.ts)。

首次安全或深层撤离后解锁局外仓与养成。旧档已有撤离、升级、配给或库存变动时保留权限。仅阵亡且资产仍为初始状态的档案继续等待首次撤离。

首房取出物资时，整备界面先从可用库存扣除，正式出发时再写入档案。返回标题、换种子或刷新会取消未出发的取用，已完成的变现和升级仍然保留。回存仅限本轮取出的原物，修理过的装备需撤离带出。经典预设与免费物资不参与回存。

共用背包仅在物品有来源记录时，随拆堆、合并、消耗和撤销保留每份原值。混堆优先消耗无来源的普通份额，整备回存只取走仓库份额。回存后清除布局历史，避免撤销复制。回归见 [取存与拆并堆](../tests/stash-return.test.ts)、[档案与结算](../tests/spectrum-profile.test.ts)和[浏览器取存](../tests/e2e/spectrum-profile.mjs)。

### 走廊 FPS 唯一操作方案

- 正式三战、战斗练习、生存模式、《余烬行动》、探索遭遇和战斗实验室的走廊模式共用 [SpectrumRunView](../packages/modules/depth-combat/components/fps/SpectrumRunView.vue)。移动训练共用 [鼠标锁定](../packages/modules/depth-combat/components/fps/use-relative-mouse.ts)、[方向与锁定提示](../packages/modules/depth-combat/components/fps/CorridorLookHud.vue) 和 CorridorMovement。旧链接中的 camera、wasd、aim 参数不再切换方案。
- 玩家点击进入后，在当前窗口请求 Pointer Lock。鼠标相对位移控制左右各 90° 的视角，停鼠保持朝向，Q 水平回正。举枪降低灵敏度，准星固定在画面中央，晃动和后坐由镜头表现。武器散布、伤害和命中判定继续走原弹道。
- 当前窗口不支持或拒绝锁定时，直接显示系统光标，按住右键拖动瞄准或中键拖动转头，松开可重新摆放鼠标。继续使用同一中央准星、相对位移和分区规则。无须复制链接或切换浏览器。
- 水平转角绝对值不超过 45° 时，W 沿走廊推进。超过 45° 时 WASD 随视角转向 90°，面向左侧时 D 推进，面向右侧时 A 推进。按住的方向键立即生效，闪避保持起步方向。箭头始终指向走廊前方。
- 暂停、失焦和可操作的结算界面释放鼠标。失锁清空输入并暂停，主动恢复后继续。练习自动重开时保留锁定。整备、探索和菜单沿用可见光标。
- 自动化验证不得锁定用户的系统鼠标。在隔离的无头浏览器中使用[虚拟鼠标锁定](../tests/e2e/corridor-controls.mjs)，未注入模拟器时走拖动输入。原生锁定手感仅由玩家手动验证。
- 《封锁异域》将近战试验能力解耦为细粒度 `MeleeFeatureFlags`：`?drill=duel` 和 `?drill=combo` 开启完整 `FULL_MELEE_TRIAL_FLAGS`（试验配装、V 切换空手与持械、左键出拳）；`?drill=crowd`（4 / 6 人群战与 36 耐久初期小刀 + 4 发手枪稀缺配装）与正式五房搜打撤（`mode: 'extraction'`）开启 `EXTRACTION_MELEE_FLAGS`（双刃准星、匕首部位刺击、低体力压腕握姿、受击方向反馈与前排受击延迟补位开线），**正式版 `V` 切换空手与持械，左键出拳**（`manualHolsterOnly: true`，弩射后自动上弦）；经典三战（`?classic=1`）与原练习保持 `NO_MELEE_FLAGS` 零改动隔离（种子 17 纯近战三战剩 81 HP）。回归见[群战与合流单测](../tests/melee-trial.test.ts)及[近战实射与群战](../tests/e2e/spectrum-melee-trial.mjs)。
- 回归覆盖[统一瞄准与失锁恢复](../tests/e2e/spectrum-center-aim.mjs)、[分区移动与闪避](../tests/corridor-movement.test.ts)和[正式三战](../tests/e2e/spectrum-victory.mjs)。

### 《封锁异域》走廊画风

- 正式行动与演练共用工业写实手绘风格。写实档在墙地、人物和第一人称装备上统一冷色顶光，仅用局部美漫笔触强化轮廓与接触。美漫描边档继续独立选择，保留已存偏好。其他入口和自定义演练主题沿用各自外观。
- 由[正式入口](../apps/spectrum-breach/App.vue)启用。[走廊表面](../packages/combat-view/movement-surfaces.ts)在生成缩小层之前烘焙磨损与反光。敌人光照只改显示帧的颜色，沿用原图透明度、部位遮罩、远近顺序和掩体裁切。
- 刃光服从引擎的精防窗口。接触笔触跟随真实命中、局部停顿和反踢或处决接触时刻，减弱动态时关闭新增笔触，保留方向弧与操作提示。见[光照和接触测试](../tests/industrial-combat.test.ts)与[正式入口回归](../tests/e2e/spectrum-breach.mjs)。

### 三条最容易被重复实现的规则

1. **同一场战斗只算一次。** 模式提供遭遇和玩家状态，交给 `startArena` 创建战斗，再交给 `SpectrumRunView` 操作。模式接收结束结果，不在自己的输入事件或绘图循环里再做一次攻击、防御或敌人决策。
2. **同一件物品只记一份。** 正式 FPS 整备用 `AttacheCaseBoard.placed` 和 `tray` 表示装备与储存。跨场景可按模块协议序列化再还原。界面可以显示摘要，不维护第二套可扣减的库存。网格弹药总数包含已装弹药。例：装备区 8 发、弹匣 3 发，备弹 5 发。再装 2 发后总数仍为 8，开一枪后才变 7。储存区不供弹。
3. **独立入口只改变入口和玩法流程。** 新模式可自定目标、补给和奖励。手枪、匕首、背包的操作和参数默认从原版继承。若任务明确要十格布局，就配置可用区。若任务要批量制箭，就扩展合成产量。两者都不授权另写背包。

## 三、哪些已验收，哪些仍有边界

- **S09 枪刀交锋**只由 [anatomyEncounter](../apps/spectrum-breach/sector04/anatomy.ts) 在原货梯上配置 `realtime.paired`。同一份整备网格、弹匣、刀耐久和战斗时钟决定左右手能做什么。只有启用该配置的实时货梯可按住 X 专注，V 用已有精确短刺，F 通过原走廊距离、遮挡与前排判定后才扣追踢体力。部位吸附只转动视线，射击仍取真实弹道。双手与镜头只读结算，普通货梯和正式五房不启用该配置。见[判定回归](../tests/sector04-anatomy.test.ts)和[操作回归](../tests/e2e/sector04-anatomy.mjs)。
- **S10 夜班货梯**在 S09 单敌下以 `duel3d=ps2` 加载 [Blender 场景](../tools/experiments/sector04-blender/README.md)。专注、射击与短刺用同一相机和模型表面，命中交回 `collectHitscan` 或原近战结算。S08 的关节求解继续驱动斧刃接触。原双敌书签留在 S09，S11 另用 `duel3d=ps2-pair`。生产构建不引入 Three.js 或夜班模型。见[开发服实测](../tests/e2e/sector04-night.mjs)。
- **S13 持斧拾荒者**只在 `duel3d=ps2-paper` 按需加载 S12 蒙皮模型。真实射线命中可见眼白才携带眼侧。共用引擎按[遭遇配置](../apps/spectrum-breach/sector04/duel3d/night/scavenger.ts)在伤害结算后记录点睛、延后清场、原地异变一次并发起低扫。镜头、骨骼和复盘读取同一时钟，普通敌人不启用。见[玩法与对照](sector04-night-combat.md)及[实测](../tests/e2e/sector04-paper.mjs)。
- **S14 拾荒者 2D 对照**在开发服 `sprite=paper` 入口按需加载[预渲染图集](../apps/spectrum-breach/sector04/paper2d/atlas.ts)。沿用 S09 的走廊、掩体、双手和短刺，S13 的遭遇配置、动作时钟和复盘。画面、部位吸附与射击取同一张裁切帧的同一蒙版，命中交回共用结算。离线工具读取 S12，试玩无需 Three.js 或 WebGL。见[生成、成本与验收](sector04-paper-sprites.md)。

- **G1 已通过。** [路线图的 G1 试玩修订](corridor-fps-roadmap.md)限定四种指定房型（历史验收单路径为 `artifacts/reports/1/gate.md`）。开放房越后线累计 5 秒撤退，退回线内每秒回落 0.5 秒，受伤不清零，死亡优先。后退蓄力 2 秒或越线触发追击，抓抱暂停撤退，E 蹲避、连按 F 挣脱。普通格挡后松键重举，近战精防窗口 260 毫秒。封闭房战时不能撤。清场后从任一端越线连续 3 秒离开。未指定房型的正式三战与练习沿用各自现有规则。
- **现有正式实现默认复用。** [Spectrum](../apps/spectrum-breach/) 的主线是五房搜打撤。经典三战、练习、原版整备与独立实验保留对照。旧版 `depth-combat` 半即时腰带战斗、旧 Ink 接口和旧存档只保回归。同目录下的 FPS 引擎、装备逻辑和视图仍是共用实现。
- **G2 仍待审。** [走廊模块](../packages/modules/corridor-fps/)已有探索接入、四种线索效果与状态回写，见[验收单](../artifacts/reports/2/gate.md)。沿用这条接入路径，不据此宣布 Schema 冻结、关卡好玩或 G2 放行。
- **《最后防线》是接入示例。** [模式控制器](../apps/spectrum-breach/survival/run.ts)与[战斗挂载](../apps/spectrum-breach/survival/Survival.vue)展示了独立入口如何复用引擎和战斗视图。禁止撤退和清场立即结算是该模式特例，不传播到 G1 房型。
- **《余烬行动》是玩法参考。** [原型](../apps/spectrum-breach/embers/)可参考两房教学、三波、物品与奖励设计。其 `fight.js` 命中、防御和撤退、`run.ts` 库存及独立整备界面没有成为项目基础。原型的十格、弓弩、独立耐久、配方产量、改装和掉落数值不得自动覆盖原版。
- **近战是可独立出战的路线。** [近战改进计划](melee-improvement-plan.md) 的 M1–M4 及首批武器已接入，共用 [动作参数与扫掠](../packages/modules/depth-combat/engine/melee.ts)、战斗引擎和整备。玩家可带短斧、钢管和小刀。V 的行为看各入口的近战开关，空格用于防御。新武器按物品实例记耐久，原版小刀沿用旧存档计数，《余烬行动》仍按实例管理。敌人可通过 meleeWeapon 引用近战武器，举斧预警、接触节奏与投掷行为仍由原敌人系统决定。参见[试玩与验收](../artifacts/reports/melee/gate.md)，真人手感待确认。
- **近战体力与重击。** 每战 100 点体力，每秒恢复 10 点。匕首、钢管、短斧轻击分别扣 14、18、24，拳击扣 12。持近战武器时右键按住 220–800 毫秒，松开重击分别扣 24–36、30–45、36–54，体力限制可蓄强度。满蓄基础伤害为原重击的 1.5 倍，推距为轻重击较大值的 1.5 倍，沿用遮挡和碰撞。挥空也扣体力，单次扫击不重复扣。举防、换武器、暂停、失锁或抓抱取消蓄力。空格接招才扣费，格挡需 20，精防需 5，体力不够时按未防御结算。精防保留反击窗口，完美闪避仍返还 25 点。验证见[武器与体力](../tests/fps-run.test.ts)、[战术攻防](../tests/tactical-combat.test.ts)和[近战浏览器回归](../tests/e2e/spectrum-melee.mjs)。

- **P1 出招与反馈。** [初版参数与对照](../artifacts/reports/p1-melee/gate.md)记录各武器的攻击间隔和防闪锁定。前段不能发起防御或闪避，按住不补发，后段可重新输入，切换武器不重置。命中与准星共用 `sweepMelee`，轻重击均为匕首一人、钢管两人、短斧三人。普通目标匕首轻重击最远 1.65 / 1.85 米。护腕显示生命和体力，武器按可修复上限显示耐久百分比。金色刻度表示目标，橙色挡线表示环境接触，断线表示暂不可出手。每击按释放时的空间快照局部阻挡，遮挡物不占人数，碎箱后下一击才可命中其后方目标。
- **演武场。** [练习内容](../packages/modules/depth-combat/engine/melee-yard.ts)挂到共用走廊战斗。战斗实验室 `/melee-range` 和独立版 `?drill=yard` 共用五区。Z / X 切区，R 重置靶位，T 连同体力与耐久复位。只在练习战停用敌方进攻、追击、清场与离开结算。参见[本轮对照](../artifacts/reports/melee-yard/gate.md)与[实机回归](../tests/e2e/spectrum-yard.mjs)。
- **走廊踢击。** F 踢击保留 2 米、左右各 35° 的波及，接触时按被踢者的击退路径检查后排和首个完好箱子。撞击使双方受伤，旁敌同时被波及时只结算较高的一次。撞箱摧毁该箱并截断路径，普通击退不碎箱。

- **倒地处决。** F 优先挣脱或反踢。目标倒地后靠近并面向它，再按 F 处决。战术小刀扣 18 耐久，简易小刀扣 4，短斧和钢管扣本配装的一次重击耐久。剩余耐久不足时显示所需费用，耗尽或空手时改为踩踏。动作起手锁定工具，410 毫秒接触时只结算一次，850 毫秒结束。踩踏不触发武器的鲜血契约。见[处决单测](../tests/fps-run.test.ts)及[正式入口回归](../tests/e2e/spectrum-breach.mjs)。

- **计划与历史稿按状态使用。** 原版战斗之外的原型、未提交实验与历史设计稿不能自行取代通过验收的实现。

### 正式与实验的切换边界

- 首轮五房的双翼和逐目标命中只读真实战斗状态。F4 切换目镜会改变 RPG 节奏。回到第一轮默认视图恢复双翼，第六房保留腕表。货梯手绘、架防、冲抓和反击仍是独立对照。见[五房两条路线](../tests/e2e/spectrum-victory.mjs)。
- [标题与检视台](../apps/spectrum-breach/App.vue)保留进入演练前的目镜选择，退出清理实验参数。单独 `?kit` 和 `?kit=melee` 进入经典整备，练习链接的 `kit=melee` 仅指定配装。见[入口回归](../tests/e2e/spectrum-entries.mjs)。
- 练习、经济演示和背包沙盒使用[同一档案接口](../packages/modules/depth-combat/components/fps/spectrum-profile.ts)的内存副本。真实整备和撤离仍按原流程结算。模拟出售、取用、升级、撤离或重置均不得更改正式档案、仓库、战绩和序章凭据。见[档案隔离](../tests/spectrum-profile.test.ts)和[序章交接](../tests/e2e/spectrum-prologue.mjs)。

## 四、后续开发如何核对

- **开工时**写清本次改动、复用入口、确实缺少的能力、必须保持的行为。能用现有配置完成就直接配置。已有能力与模式耦合时，先解耦所需部分。
- **验证时**先用相同房型、装备、种子和输入做原版对照，再测新增差异。挑选相关用例，按 [AGENTS.md](../AGENTS.md) 的分阶段门禁执行。
- **交付时**说明共用实现、特例、回归结果和待真人验证项。若修改了基础行为，同步更新本页对应条目、验收依据和看板。仅原型自己的通关记录不能证明共用系统一致。

| 变更 | 可用证据 |
| --- | --- |
| 枪械、刀拳、防御、空间 | [弹道](../tests/fps-ballistics.test.ts)、[战术战斗](../tests/tactical-combat.test.ts)、[走廊移动](../tests/corridor-movement.test.ts)、[判定线浏览器回归](../tests/e2e/spectrum-lines.mjs) |
| 背包、换位、弹药、配件 | [整备](../tests/field-kit.test.ts)、[换位](../tests/kit-swap.test.ts)、[三战资源守恒](../tests/fps-run.test.ts)、[背包浏览器回归](../tests/e2e/spectrum-case.mjs) |
| 模式和探索接入 | [正式三战](../tests/e2e/spectrum-victory.mjs)、[五波示例](../tests/survival.test.ts)、[战斗接入](../tests/corridor-fps-module.test.ts)、[走廊联调](../tests/e2e/corridor-fps.mjs) |
