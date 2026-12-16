# 制作美术素材前的流程确认、编辑与验证操作手册

- 适用对象：关卡策划 / 独立开发者 / 负责生成关卡的 AI
- 适用阶段：**完成空间、状态、剧情和通关脚本闭环之后，正式制作或替换美术素材之前**
- 核心原则：**先用占位素材把流程跑通，美术最后再做**。本阶段不要开启 `strictAssets: true`，也不要执行 `--strict-assets` 校验。
- 配套规范：[AI 分步关卡生产规范](ai-level-production-sop.md)、[架构规格书](architecture-spec.md)、[美术资产规格](art-spec.md)

## 全流程总览

| 阶段 | 做什么 | 主要工具 | 完成标志 |
| --- | --- | --- | --- |
| 1 | 生成占位关卡骨架 | 脚手架命令 | 关卡能在浏览器打开 |
| 2 | 人工从头走查主线与分支 | 开发服务器 + `F9` 调试面板 | 主线正向、负面门禁、存档恢复都正常 |
| 3 | 可视化调整热点、地图、道路、谜题图 | 外置工作台 | `region.yaml` 保存成功且校验通过 |
| 4 | 编辑道具、任务、档案、Ink 剧本、通关脚本 | 代码编辑器 | 所有节点与状态引用闭环 |
| 5 | 自动化门禁预检 | 校验 / 依赖图 / 无头通关 | 三条命令全部 PASS |
| 6 | 人工验收签核 | 走查清单 | 所有检查项打勾，ID 锁定 |
| 7 | 进入美术制作与严格资产校验 | 美术规格 + 缺口清单 | 严格资产校验 0 错误 0 警告 |

## 人工验证快速通道（推荐）

> 用途：一条命令完成自动化预检，并把游戏开发服、可选工作台与浏览器一起拉起；之后严格按下方顺序做人工走查。适用于提交前签核，也适用于接手别人的关卡时第一次摸流程。
>
> 前置：Windows（PowerShell 7 或系统自带 Windows PowerShell 均可）、Node `22.14.x`、pnpm `10.33.2`，且已执行 `pnpm install`。

### 双击运行（最简单）

直接双击 `tools/manual-verify/双击运行人工验证.cmd`：

1. 窗口会先执行全量门禁，再启动 `rpd-prologue` 开发服并打开浏览器；
2. 过程中不要关闭这个黑窗口，也不要关闭另一个新开的开发服窗口；
3. 验证结束后，在黑窗口按任意键关闭即可；开发服窗口关闭时服务才真正停止；
4. 如果系统弹出安全提示，选择「仍要运行」；若文件来自压缩包，先右键属性勾选「解除锁定」。

需要换游戏、带工作台或跳过门禁时，用下面的命令行参数，不必修改批处理文件。

### 命令行启动（可带参数）

```powershell
pnpm verify:manual                          # 默认 rpd-prologue：全量门禁 -> 开发服 5173 -> 打开浏览器
pnpm verify:manual -- -Game rpd-demo        # 指定游戏包（也可先设置 $env:GAME）
pnpm verify:manual -- -Workbench            # 同时启动工作台 5174 并打开
pnpm verify:manual -- -SkipGates            # 已跑过门禁，只拉起验证环境
pnpm verify:manual -- -NoBrowser            # 只启动服务，不自动打开浏览器
pnpm verify:manual -- -DryRun               # 只预演将执行的命令，不真正启动
```

脚本默认依次执行 `AGENTS.md` 规定的全量门禁；任一项失败立即中止并指出失败命令。全部通过后检查端口占用：若 `5173`（或工作台 `5174`）已被占用，会自动向后寻找可用端口并在窗口里打印实际地址，不再因此报错。启动 `GAME=<id>` 的开发服（以及可选的 `tools/workbench`），等待 HTTP 200 后打开浏览器。新窗口会打印进程 PID，停止服务用 `Stop-Process -Id <PID>`；也可用 `-Port` / `-WorkbenchPort` 指定起始端口。若提示“服务在 60s 内未就绪”，请查看同时打开的 Vite 新窗口中的具体报错；脚本用 Node 直接拉起 Vite，不再经过 pnpm 启动壳。

### 人工走查操作流程

| 顺序 | 操作 | 通过标准 |
| --- | --- | --- |
| 1 | 浏览器打开窗口打印的实际游戏地址（默认 `http://127.0.0.1:5173/`），点击「开始探索」 | 标题页进入首个房间；浏览器控制台无报错 |
| 2 | 不使用 `F9`，按场景热点与地图门点手动走到终局；按 `M` 切平面图看迷雾 | 目标、房间显现、迷雾解锁按正确时机发生；房间“未探索 / 红色未完成 / 蓝色已清空”三态正确；`ambient` 观察点不阻塞清空 |
| 3 | 故意缺少小刀/钥匙时点目标门；保险柜输入错码；重复点一次性热点 | 全部被真实拦截；错码可重试；重复交互不重复发奖、不重复播剧情 |
| 4 | 打开 `F9` →「Ink 节点」过滤 `safe`，分别跑失败/成功节点；在「旗标/背包」改道具数量与世界旗标后回场景验证 | 扣血、治疗、合成、丢弃、任务推进与档案解锁都正确；状态先写入，再播闪屏/标题卡/退回地图 |
| 5 | 打开 `F9` →「节点/房间跳转」点击检查点 `cleared` | 出现 `已直达检查点 [cleared]` 提示；终局场景、状态栏、道具栏与任务状态一致 |
| 6 | 按 `F`、`J`、`L` 打开档案册、任务日志、对话回顾 | 条目、翻页、简图与任务状态加载正常，文案无占位符、发言人正确 |
| 7 | 手动保存后新开页面读取存档 | 位置、旗标、道具、档案数、任务状态完整恢复 |
| 8 | 浏览器窗口缩到 `900×600` | 无水平溢出、无面板遮挡 |
| 9 | 使用 `-Workbench` 时打开窗口打印的实际工作台地址（默认 `http://127.0.0.1:5174/`），校准热点/道路后保存 | 校验通过、保存成功，门道光点落在通道上 |
| 10 | 对照第 6 节签核清单逐项打勾 | 全部满足后才锁定 ID，进入美术制作 |

详细界面说明与调试面板用法见第 2、3 节；一键脚本只负责“准备好环境与前置门禁”，不会替代上述人工判断。

---

## 1. 准备占位关卡

### 1.1 新建关卡：用脚手架生成完整骨架

```powershell
pnpm create-game my-case --title "我的关卡" --theme horror --rooms 5 --modules puzzle-lock,item-combine,status-resource
```

脚手架会自动生成 `game.yaml`、`region.yaml`、`items.yaml`、`quests.yaml`、`story.ink`、`walkthrough.yaml`、占位矢量图标、16:9 占位场景图与平面图。**不要手动建目录**，避免遗漏文件。

### 1.2 已有游戏：保留占位素材即可

以默认游戏 `rpd-prologue` 为例，已有完整流程，可以直接从第 2 步开始确认。开发与校验时通过环境变量指定目标游戏：

```powershell
$env:GAME='rpd-prologue'
# Git Bash 使用：export GAME=rpd-prologue
```

> 本阶段只确认流程是否成立。图标、立绘、场景图、机关图都可以继续使用占位矢量图；热点特写、立绘情绪差分、道具获取确认等依赖成品美术的增强项可以等美术完成后再接入。

---

## 2. 启动开发服并人工确认流程

### 2.1 启动开发服务器

```powershell
$env:GAME='rpd-prologue'; pnpm dev
```

终端会输出本地访问地址（默认 `http://127.0.0.1:5173/`）。保持终端运行，用浏览器打开该地址。

> 工作台的“试玩当前房间”按钮固定打开 `5173`。若一键脚本因端口占用自动改到了其他端口，请直接用脚本打印的实际地址，手动拼接 `?debug=1&loc=<房间ID>`；或先释放 `5173` 再启动脚本。

### 2.2 开始游戏并打开 F9 调试面板

1. 在标题页点击「开始探索」。
2. 进入 1F 中央大厅后，按键盘 **`F9`**（或点击右上角 `DEV · F9` 悬浮按钮）打开调试抽屉。

![F9 调试面板：节点/房间跳转](manual-assets/01-debug-jump.png)

调试面板顶部显示当前游戏与所在房间；下方有三个页签：

- **节点/房间跳转**：上半部分是通关脚本里标记了 `checkpoint` 的剧情检查点，一键重放直达；下半部分是当前游戏全部房间传送列表。
- **Ink 节点（82）**：按名称过滤并直接执行任意 Ink 剧情节点。
- **旗标/背包**：查看并修改随身物品数量、布尔旗标与数值旗标。

### 2.3 用检查点一键直达关键里程碑

1. 在「节点/房间跳转」页签点击检查点 **`cleared`**。
2. 观察状态提示栏出现绿色文字：`已直达检查点 [cleared] (54 步 · 13ms)`。
3. 页面立即切换到暗房终局状态：顶部标题为「1F 暗房安全屋」，日志出现胶卷显影与「已完成」标记，状态栏体力 100%、小刀耐久 3/3、随身物包含急救喷雾、战斗小刀、快速装弹器与皮革腰包。

![检查点直达后的终局状态](manual-assets/02-debug-checkpoint-result.png)

用途：不必每次从开头重打，就能直接验证中后期目标推进、道具栏显示、任务完成状态与场景切换是否正确。

> 新增关卡时，建议在 `walkthrough.yaml` 的关键步骤上至少标记 3 个 `checkpoint`（开局、中段、终局），方便自己和评审快速跳转。

### 2.4 单独执行 Ink 节点验证分支

1. 点击 **Ink 节点（82）** 页签。
2. 在过滤框输入 `safe`，列表只剩与保险柜相关的 3 个节点：`rpd_p_act_west_safe`、`rpd_p_act_west_safe_fail`、`rpd_p_act_west_safe_ok`。

![按名称过滤并单独执行 Ink 节点](manual-assets/03-debug-knots.png)

3. 点击任意节点即直接执行：例如点击 `rpd_p_act_west_safe_fail` 验证失败对白，点击 `rpd_p_act_west_safe_ok` 验证成功后的奖励与目标推进。
4. 可以配合前面的 `loc` 房间传送，先把角色传到目标房间再执行节点。

适用场景：验证机关成功/失败分支、道具使用动作、合成动作、一次性事件守卫是否只触发一次。

### 2.5 修改旗标与背包，构造任意前置状态

1. 点击 **旗标/背包** 页签。

![调试面板：随身物品与世界旗标](manual-assets/04-debug-state.png)

2. 顶部「随身物品」区用 `-` / `+` 调整道具数量，可模拟：
   - 没有战斗小刀时去割电箱，确认门禁拦截；
   - 同时拥有绿色草药与红色草药，去证物箱验证合成按钮；
   - 道具数量清零后，确认“无道具”“已用尽”等提示正确。
3. 下方「世界旗标」区：
   - 数值型旗标（如 `status.hp`、`status.knife_uses`、`phase.puzzles_solved`）直接输入数字；
   - 布尔型旗标（如 `visited.*`、`unlock.*`、`event.*`）点击 `TRUE / false` 切换。
4. 切完旗标后回到场景或平面图点击热点/门点，观察是否按预期放行或拦截。

> 调试修改只存在当前页面内存中，刷新页面即恢复未开始状态，不会污染存档。

### 2.6 使用 URL 参数直接跳转

也可以把常用跳转写进书签或脚本：

```text
http://127.0.0.1:5173/?debug=1&checkpoint=cleared     # 打开调试面板并直达检查点
http://127.0.0.1:5173/?debug=1&loc=west_office        # 传送到西侧办公室
http://127.0.0.1:5173/?debug=1&knot=rpd_p_act_west_safe # 执行指定 Ink 节点
```

多个参数可以组合使用，参数按 `checkpoint` → `loc` → `knot` 顺序执行。

### 2.7 人工层面的快捷操作

| 按键 | 作用 | 按键 | 作用 |
| --- | --- | --- | --- |
| `F9` | 开关调试面板 | `M` | 场景视图 / 平面图切换 |
| `H` | 显示/隐藏热点文字标签 | `Esc` | 关闭弹窗或互动特写 |
| `F` | 打开档案线索册 | `J` | 打开任务日志 |
| `L` | 打开对话回顾 | `,` | 打开偏好设置 |

### 2.8 人工走查要确认的内容

按“正向主线 → 负面门禁 → 分支与资源 → 演出顺序 → 存读档”的顺序完整走一遍：

1. **正向主线**
   - 从标题页开始，不使用 F9，手动从开局通关到结束；
   - 每个任务目标、房间显现、地图迷雾解锁都在正确时机发生；
   - 房间状态按预期在“未探索 / 红色未完成 / 蓝色已清空”之间变化；
   - 环境观察点（`ambient`）不会阻止房间变成蓝色已清空；
   - 出口与楼梯能正确切换房间、楼层与返回平面图。
2. **负面门禁**
   - 未看监控电脑、未拿战斗小刀、未拿对应钥匙时，目标门与机关都被真实拦住；
   - 错误密码/编号走失败分支，并且可以重新输入；
   - 重复点击一次性热点不会重复发放道具或重复触发剧情（防重复守卫）；
   - 用尽道具显示“已用尽”，可丢弃道具能正常移除。
3. **分支与资源**
   - 每个对话选项都点一次，确认扣血、治疗、道具增减、任务推进与档案解锁正确；
   - 道具组合、使用、消耗完整闭环；
   - 档案册条目、翻页、简图加载正常。
4. **演出顺序与文本**
   - 状态先写入，再触发闪屏、标题卡、互动特写或退回地图；
   - 每个 Ink 节点以 `-> DONE` 结束，不使用 `-> END`；
   - 没有占位文案、错别字，发言人归属正确。
5. **存读档与布局**
   - 手动保存后新开页面读取，位置、旗标、道具、档案数、任务状态完整恢复；
   - 浏览器窗口缩到 `900×600` 时无水平溢出、无面板遮挡；
   - 浏览器控制台无报错。

---

## 3. 用工作台可视化编辑空间与热点

工作台用于编辑 `region.yaml` 中的热点坐标、房间节点、道路、楼层与谜题依赖；它是外置开发工具，不会进入发布产物。

### 3.1 启动工作台并选择游戏

保持开发服务器运行，另开一个终端：

```powershell
pnpm workbench
```

浏览器打开 `http://127.0.0.1:5174/`。在顶部左侧下拉框选择要编辑的游戏（例如 `rpd-prologue — 浣熊市警局 · 克莱尔表关 1F`）。

### 3.2 16:9 场景热点标定

![工作台：16:9 场景热点标定](manual-assets/05-workbench-hotspots.png)

操作步骤：

1. 在左侧「房间列表」点击目标房间（例如 1F 中央大厅，右侧数字表示热点数量）。
2. 中间舞台显示该房间 16:9 场景图与全部热点光点；不同颜色表示不同热点类型（关键物件、环境观察、门道出口等）。
3. **拖拽光点**调整坐标：鼠标移动时显示百分比读数；按住 `Shift` 吸附到整数坐标；在画布空白处**双击**可新增热点。
4. 左侧「当前房间热点」列表可快速选中热点；左下角「+ 新增」也可新增。
5. 右侧属性面板依次编辑：显示名称、悬停提示、类型（`kind`）、出口目标（`exitTo`）、触发 Ink 节点（`action`）、Pin X / Pin Y 百分比；底部红色按钮可删除当前热点。
6. 房间存在场景状态差分图时，舞台工具条会出现「默认场景图 / 变体」下拉框，可切换变体预览并分别校准热点位置。
7. 每次修改后顶部出现 `● 未保存`，右上角「保存 (Ctrl+S)」按钮可用；按 `Ctrl+S` 或点击保存，成功提示「已保存 region.yaml（保留注释 & Zod 校验通过）」。

### 3.3 查看实时校验与诊断

点击顶部右侧的校验状态胶囊（例如 `✓ 校验通过`）打开诊断抽屉：

![工作台：实时静态校验报告](manual-assets/06-workbench-diagnostics.png)

- 抽屉标题显示当前规模：`12 房间 · 11 道路 · 82 Ink 节点`；
- 全部通过时显示「全部 Zod Schema、Ink↔YAML 交叉引用、资源路径与图连通性检查通过」；
- 存在错误时逐条列出严重级别、文件行号、错误码与说明，点击诊断项会自动跳到对应房间、热点或道路；
- 拖动热点期间会在草稿状态实时校验（约 300ms 防抖），保存前若 Schema 不通过会被拦截并自动弹出诊断面板。

### 3.4 平面地图与道路编辑

切换到「平面地图与道路」页签：

![工作台：平面地图与道路编辑](manual-assets/07-workbench-map.png)

操作步骤：

1. 左侧面板列出房间与道路，点击可选中对应元素。
2. 中间为平面图画布：
   - 拖拽房间节点更新坐标；按住 `Shift` 吸附 10px 网格；
   - 按住画布空白处拖动可平移地图，鼠标滚轮缩放，工具条提供 `-` / `+` / `适配` 与缩放比例；
   - 多楼层关卡用工具条上的楼层按钮切换 1F / 2F / 3F，跨层道路以徽标显示；
   - 「显示迷雾圈 / 隐藏迷雾圈」用于预览迷雾半径覆盖。
3. 右侧属性面板编辑选中房间或道路的字段；道路面板支持新增道路、调整起点/终点/默认解锁方式，以及删除选中道路。
4. 修改后同样按 `Ctrl+S` 保存写回 `region.yaml`。

### 3.5 谜题依赖图与死锁检查

切换到「谜题依赖图」页签，工作台会自动分析并展示全图：

![工作台：谜题依赖图](manual-assets/08-workbench-graph.png)

- 顶部左侧汇总：`房间可达 12/12 · 物品可取 9/9 · 任务可完成 1/1`；
- 绿色提示条表示「静态依赖可达性分析通过：全图无死锁、无循环依赖，所有必需道具与关键任务均可正常达成」；
- 红色提示条会列出具体问题代码与说明（如循环依赖、不可达房间）；
- 工具条可按节点类型筛选（仅房间 / 仅热点 / 仅物品 / 仅旗标 / 仅通道 / 仅任务），点击「重新分析」刷新。

点击「查看 Mermaid」可在底部展开流程图文本，点击「复制 Mermaid」复制到剪贴板，便于贴入文档或评审材料：

![工作台：Mermaid 导出](manual-assets/09-workbench-graph-mermaid.png)

### 3.6 一键试玩当前房间

在任意页签点击顶部「试玩当前房间」，会打开 `http://127.0.0.1:5173/?debug=1&loc=<当前房间ID>`，直接进入该房间并打开调试面板，配合 `F9` 修改旗标即可验证刚调整的热点与门禁。

> 工作台只负责写回 `region.yaml`；`items.yaml`、`quests.yaml`、`files.yaml`、`story.ink` 与 `walkthrough.yaml` 请继续在代码编辑器中修改。

---

## 4. 编辑其余流程数据

各文件职责与编辑要点：

| 文件 | 编辑内容 | 编辑要点 |
| --- | --- | --- |
| `game.yaml` | 游戏 ID、标题、主题、启用的可选模块 | 用到机关锁/合成/状态资源时，必须在此声明对应模块，否则校验报 `MODULE_REQUIRED` |
| `region.yaml` | 地图楼层、初始旗标、发言人、房间、热点、道路、机关预设 | 所有用到的旗标都必须在 `flags` 中赋初值；热点分为普通、`ambient` 环境点、`exit` 出口；`onEnter` 指向入房演出节点 |
| `items.yaml` | 道具名称、描述、占位图标、使用动作、耗尽条件、可丢弃、合成配方 | 配方 ID、动作节点名必须与 Ink 和任务保持一致 |
| `quests.yaml` | 主线任务与有序子目标 | 子目标 ID 固定后不要在 Ink 中拼错 |
| `files.yaml` | 可选档案线索册：条目、分类、分页内容、简图 | Ink 中通过档案函数解锁；简图占位矢量图即可 |
| `story.ink` 及 `ink/*.ink` | 对白、分支、选项、状态变更、演出标签 | 所有节点以 `-> DONE` 结束；先写状态后播演出；一次性事件写防重复守卫 |
| `walkthrough.yaml` | 主线步骤、检查点、负面断言、分段快测 | 与关卡同步维护，作为自动通关回归依据 |

### 4.1 修改 `region.yaml` 的热点与状态

- 在 `locations[].hotspots[]` 增加或调整热点：`id`、`text`、`hint`、`kind`（省略为普通热点，`ambient` 为环境观察点，`exit` 为出口）、`action`（Ink 节点名）、`when`（可见条件）、`exitTo`（出口目标房间）、`pin: [x, y]`（百分比坐标）。
- 需要某个房间在状态变化后切换场景图时，在 `locations[].variants[]` 中配置 `id`、`sceneImage`、`when`；本阶段可以继续复用占位图，但不要把占位图路径写错。
- 需要抵达房间自动演出时，配置 `locations[].onEnter: <inkKnot>`；Ink 节点内用 `has_flag("enter.xxx")` 区分首次与重访。

### 4.2 修改 `story.ink` 的硬性规则

1. 文件头用 `EXTERNAL` 声明所有会调用的状态与任务函数；拆分为多个 `INCLUDE` 分片时，`EXTERNAL` 声明放在入口文件。
2. 每个 knot 以 `-> DONE` 结尾，禁止 `-> END`。
3. 状态修改必须写在演出标签之前，例如：

```ink
=== rpd_p_act_example ===
{ has_flag("event.example_done"):
    # speaker: claire
    这里已经检查过了。
    -> DONE
}
~ set_flag("event.example_done", true)
~ add_item("green_herb", 1)
~ complete_objective("rpd_p_claire_1f", "obj_example")
# flash: amber
# speaker: claire
拿到绿色草药了，继续前进。
-> DONE
```

4. 演出标签：`# speaker: <id>`、`# flash: white|red|blue|amber`、`# titleCard: 标题;;眉标;;副标题`、`# returnToMap`、`# puzzle: ...` 等；本阶段先不接入 `# closeup:` 与情绪差分图片。

### 4.3 同步维护 `walkthrough.yaml`

1. 每完成一段主线，就补充对应的步骤与断言；关键里程碑加 `checkpoint`：

```yaml
  - label: 进入暗房并完成第一章
    checkpoint: cleared
    hotspot: p_spot_dark_typewriter
    assert:
      flags:
        event.chapter_one_done: true
      roomStatus:
        dark_room_1f: cleared
```

2. 至少加入两处负面门禁步骤，例如：

```yaml
  - label: 负向检查：未取战斗小刀前西侧门封锁
    travel: reception_1f
    expectBlocked: true

  - label: 负向检查：未看监控前拉东侧开关不生效
    hotspot: p_spot_hall_east
    assert:
      flags:
        unlock.east_shutter: false
```

3. 可用断言字段：`location`、`flags`、`items`、`files`、`roomStatus`、`questCompleted`、`objectiveCompleted`、`visibleHotspots`、`hiddenHotspots`、`routeBlocked`、`routePath`。
4. 大型关卡按区域拆 `segments`，每段用 `initialState` 指定起始房间、旗标、道具、档案、任务，便于单独测试某一段，无需每次从开局重放。

---

## 5. 运行自动化门禁

### 5.1 快速循环（每改完一处就运行）

```powershell
$env:GAME='rpd-prologue'
pnpm validate -- --strict
pnpm graph -- --check
pnpm test:walkthrough
```

预期输出示例（以当前仓库为准）：

```text
PASS validate [rpd-prologue]: 12 locations, 11 roads, 82 Ink knots
PASS graph [rpd-prologue]: 12/12 rooms reachable, 9/9 items obtainable, 1/1 quests completable
PASS walkthrough [rpd-prologue]: 83 steps completed (main:54, seg_east_wing_1f:11, seg_west_wing_1f:18)
```

单独测试某个分段：

```powershell
$env:GAME='rpd-prologue'; pnpm test:walkthrough -- --segment seg_west_wing_1f
```

### 5.2 提交前全量门禁

```powershell
pnpm validate -- --all --strict && pnpm export:schemas -- --check && pnpm graph -- --all --check && pnpm typecheck && pnpm lint && pnpm test && pnpm test:walkthrough -- --all
```

如果修改了共享数据契约（`packages/schema/`），先执行导出而不是检查：

```powershell
pnpm export:schemas
```

### 5.3 出错时怎么查

| 现象 | 原因与处理 |
| --- | --- |
| `[INK_UNKNOWN_*]` | Ink 中拼错了道具/旗标/任务/发言人/档案 ID，按行号修正 |
| `[INK_FORBIDDEN_END]` | 节点用了 `-> END`，改成 `-> DONE` |
| `[MODULE_REQUIRED]` | 使用了机关锁/合成/状态资源，但 `game.yaml` 没声明对应模块 |
| `[DEPENDENCY_CYCLE]` / `[UNREACHABLE_ROOM_BY_LOGIC]` | 钥匙被放在它打开的门后面或条件不可达，调整谜题链顺序 |
| 无头通关失败 | 报错会精确指出失败分段、步骤序号、标签与期望/实际差值，回到对应步骤修复 |
| 工作台校验报错 | 点击诊断项跳转到对应房间/热点/道路修正，Schema 错误修复前无法保存 |

---

## 6. 进入美术制作前的验收签核

逐项确认全部打勾后，才算“流程已锁定”：

- [ ] `validate -- --all --strict`：0 错误 / 0 警告；
- [ ] `graph -- --all --check`：全部房间可达、道具可获取、任务可完成且无死锁；
- [ ] `test:walkthrough -- --all`：主线与所有分段通过，负面门禁步骤真实拦截；
- [ ] 人工从头手动通关一遍，不使用 F9 跳关；
- [ ] 每个检查点都用 F9 复测过分支、重复交互与重访场景；
- [ ] 存读档跨页面恢复、900×600 紧凑布局、控制台无报错；
- [ ] 热点坐标已用工作台校准到合理位置，门道光点落在通道上；
- [ ] 所有 ID（房间、热点、道路、道具、旗标、任务、档案、Ink 节点）已冻结，后续美术阶段不再改名；
- [ ] 已按玩法列出待制作美术清单，准备进入美术制作。

---

## 7. 衔接美术制作与严格资产阶段

流程冻结后开始制作美术素材，按 [美术资产规格](art-spec.md) 的尺寸与比例要求输出文件：

1. 先导出待补资产清单，逐项核对：

```powershell
$env:GAME='rpd-prologue'; pnpm validate -- --asset-report docs/rpd-prologue-asset-gaps.md
```

2. 按清单在 `public/img/` 下补齐道具图标、角色立绘与情绪差分、机关特写、互动特写与房间状态差分场景图，并在 `items.yaml`、`region.yaml`、Ink 剧本中接入对应路径、`acquireMode`、`# closeup:` 标签与情绪标签。
3. 在 `game.yaml` 开启 `strictAssets: true`，然后运行严格资产校验，确认 0 错误 / 0 警告：

```powershell
$env:GAME='rpd-prologue'; pnpm validate -- --strict --strict-assets
```

4. 最后回到全量门禁，并在涉及界面、样式或剧情闭环时补跑真实浏览器回归：

```powershell
pnpm validate -- --all --strict && pnpm export:schemas -- --check && pnpm graph -- --all --check && pnpm typecheck && pnpm lint && pnpm test && pnpm test:walkthrough -- --all
pnpm build && pnpm test:e2e -- --production
```
