# AI 分步关卡生产规范（Level Production SOP）

本规范旨在让 AI 在极少人工干预下，一次性稳定生成符合 `ruinalike-lite` 四层架构与红线约束、可通过静态校验、谜题依赖图无死锁检查与无头全流程通关测试的独立关卡。人工只需担任“导演与视觉微调”角色。

---

## 一、生产前必读唯一事实源

在动手编写任何游戏配置文件前，AI 必须参考以下机器可读 JSON Schema（由 `packages/schema/` 通过 `pnpm export:schemas` 自动同步）：

- [schemas/game.schema.json](../schemas/game.schema.json) → `game.yaml`
- [schemas/region.schema.json](../schemas/region.schema.json) → `region.yaml`
- [schemas/items.schema.json](../schemas/items.schema.json) → `items.yaml`
- [schemas/quests.schema.json](../schemas/quests.schema.json) → `quests.yaml`
- [schemas/files.schema.json](../schemas/files.schema.json) → `files.yaml`（可选档案线索册，存在时受校验与图谱检查）
- [schemas/walkthrough.schema.json](../schemas/walkthrough.schema.json) → `walkthrough.yaml`
- [docs/art-spec.md](art-spec.md) → AI 生图、场景 16:9 构图安全区、机关特写图与立绘差分资产规格

---

## 二、6 步确定性生产流水线

### Step 0：脚手架初始化
使用 CLI 生成完全自包含的目录骨架与占位 SVG 素材，禁止手建目录遗漏必需文件：

```powershell
pnpm create-game <game-id> --title "关卡标题" --theme <horror|noir|sci-fi|minimal> --modules item-combine --rooms 5
```

### Step 1：锁死世界清单（`game.yaml`、`items.yaml`、`quests.yaml`、`files.yaml`）
1. 在 `game.yaml` 显式声明所需模块（`puzzle-lock`、`item-combine`、`status-resource` 按需启用，未启用的模块不会进入最终发布产物）。
2. 在 `items.yaml` 定义全部道具 ID、名称、描述、`img/icons/<name>.svg` 路径、道具生命周期字段（`kind: tool|key|consumable|component|quest`、`useAction`、`exhaustedWhen`、`discardable`），并列出全部 `combines` 配方。若启用 `status-resource`，同时在 `region.yaml -> flags` 预置 `status.hp`（默认 `100`）及可选 `status.knife_uses`。
3. 在 `quests.yaml` 定义主线任务及全部有序 `objectives` ID。
4. 若关卡包含解谜文档、备忘或插图，在 `files.yaml` 定义全部 `file_id`、分类（`clue|memo|manual|map_note`）、多页内容与简图路径（`diagram`）。
5. **锁死 ID**：后续所有 YAML 与 Ink 文件只能引用此步骤已定稿的 ID，严禁临时起新名。

### Step 2：设计无环谜题链、多楼层拓扑与机关预设（`region.yaml`）
1. 列出全部需要用到的点分路径 `flags`（如 `visited.<room>`、`world.reveal_<room>`、`unlock.<gate>`、`event.<evt>`、`phase.<counter>`），**全部在 `region.yaml -> flags` 赋初值**。
2. **多楼层地图、完成度染色与入房过渡**：中大型关卡可使用 `maps[]` 声明多层底图（`id`、`label`、`shortLabel`、`order`、`size`、`image`、`fog`），每个地点标注 `floor: <mapId>`；跨层连线在 `roads[]` 标明 `kind: stairs|ladder|drop` 与 `bidirectional`（单向跳落设 `false`）。热点按语义标定 `resolvedWhen`（未写时默认视 `when` 或一次性事件），纯重复线索标注 `repeatable: true`，纯环境过渡点标注 `kind: ambient`（既可在房间内放置可选氛围细节或小道具，又不会阻止房间变蓝 `cleared`），引擎据此自动判定房间为 `unexplored` / `incomplete`（红）/ `cleared`（蓝）。房间可配置 `onEnter: <knot>` 在抵达时自动触发入房环境过渡或惊悚演出。
3. **四类机关锁预设（`region.yaml -> puzzles`）**：推荐把需要复用的谜题抽为顶层 `puzzles.<id>` 预设（支持 `mode: symbols | code | keypad | safe`，`keypad` 可传 `options: ["disabled:2,3"]` 禁用损坏按键，`okKnot`/`failKnot` 指向 Ink 节点），确保钥匙/线索所在位置先于门锁可达，杜绝死锁。
4. 为所有热点标定合理 16:9 百分比坐标 `pin: [x, y]`（0–100），出口热点同时标注 `kind: exit` 与 `exitTo`。
5. 保证 `public/` 下所有文件都被 YAML 引用，不留孤立无用素材（满足 `--strict` 零警告）。

### Step 3：编写 Ink 叙事与状态脚本（`story.ink` + `INCLUDE` 分片）
严格遵守无头 Ink 规范：
1. **文件头完整声明全部 `EXTERNAL` 函数**：基础状态与任务函数（`has_flag`、`set_flag`、`add_flag`、`has_item`、`add_item`、`remove_item`、`start_quest`、`start_objective`、`complete_objective`、`complete_quest`），若使用档案册补全 `has_file`、`unlock_file`，若启用 `status-resource` 补全 `get_hp`、`damage_hp`、`heal_hp`。
2. **中型剧本按区域拆分 `INCLUDE`**：可在 `story.ink` 声明 `EXTERNAL` 后通过 `INCLUDE ink/<area>.ink` 拆分各楼层/区域对白；`tools/shared/ink-loader.ts` 会自动拼接编译，校验报错会精确定位到子文件与行号。
3. **全部 knot 以 `-> DONE` 结束**，严禁使用 `-> END`。
4. **先写状态后播演出**：在同一分支内先执行 `set_flag` / `add_item` / `unlock_file` / `complete_objective`，再发出 `# flash:` / `# titleCard:` / `# returnToMap:`。触发机关可使用 `# puzzle: preset:<id>` 后跟 `[PUZZLE]`。
5. **防重复守卫**：可拾取道具或一次性开关在 knot 开头用 `{ has_flag("event.xxx"): ... -> DONE }` 防止重复刷取；`onEnter` 节点同样需通过 `{ has_flag("enter.xxx"): ... }` 区分首次入房演出与重访；每个 `region.yaml` 中的 `action`、`onEnter`、`useAction`、`combines[*].action` 及 `puzzles[*].okKnot/failKnot` 必须在 Ink 中有同名 knot，且没有孤立未引用 knot。

### Step 4：编写主线、负面门禁与分段通关脚本（`walkthrough.yaml`）
1. 用命名 `checkpoint` 串联关键里程碑（如 `start` → `mid_shortcut` → `cleared`），支持开发期 `DebugDrawer`（`F9`）1 键直达任意节点。
2. 中大型关卡可追加 `segments` 分段回归（每段可选 `initialState` 指定起始 `location`、`visited`、`items`、`files`、`flags`），配合 `pnpm test:walkthrough -- --segment <id>` 独立快测某一段里程碑，无需改开局后重录全流程。
3. 至少包含 **2 处负面门禁验证**（例如 `expectBlocked: true`、`puzzleFail: true` 或 `routeBlocked: [from, to]`），确认锁具在未满足条件前真正拦住玩家。
4. 善用 `routePath: [...]`、`useItem`、`discardItem`、`files` 与 `roomStatus: { <locId>: cleared|incomplete }` 验证捷径跳数、道具消耗/丢弃与红蓝完成度状态。

### Step 5：三合一自动化门禁自证
全部步骤完成后，一条命令验证“结构 + 跨文件引用 + 依赖无死锁 + 主线与分段可通关”：

```powershell
$env:GAME='<game-id>'; pnpm validate -- --strict; pnpm graph -- --check; pnpm test:walkthrough
```

若需调整美术或热点位置，启动 `pnpm workbench`（支持楼层切换与跨层连线拖拽）微调（保留注释写回 YAML），随后重跑 `$env:GAME='<game-id>'; pnpm dev` 用 `F9` Debug 面板直达任意 checkpoint 人工走查。

---

## 三、常见 AI 失误与自动拦截对照表

| 常见 AI 失误 | 自动拦截工具与错误码 |
| --- | --- |
| Ink 中拼错物品/旗标/任务/发言人/档案 ID | `pnpm validate` → `<file>.ink:行:列 [INK_UNKNOWN_*]`（含 `INK_UNKNOWN_FILE`） |
| Ink `INCLUDE` 循环引用或目标文件缺失 | `pnpm validate` → `[INK_INCLUDE_CYCLE]` / `[INK_INCLUDE_MISSING]` |
| Ink 忘记写 `-> DONE` 误写 `-> END` | `pnpm validate` → `<file>.ink:行:列 [INK_FORBIDDEN_END]` |
| 地点引用了未在 `maps[]` 声明的楼层 ID | `pnpm validate` → `[UNKNOWN_FLOOR]` |
| 忘记在 `game.yaml` 开启对应模块却写了 `# puzzle:` / `combines` / `damage_hp` | `pnpm validate` → `[MODULE_REQUIRED]` |
| 钥匙放在它自己打开的门后面（含跨层死锁） | `pnpm graph -- --check` → `[DEPENDENCY_CYCLE]` / `[UNREACHABLE_ROOM_BY_LOGIC]` |
| 某房间热点条件写错导致主线或分段卡死 | `pnpm test:walkthrough` → 精准报出分段、步骤序号与差值 |
| 场景图损坏或非 16:9 比例 / 分辨率过低 / 体积过大 | `pnpm validate -- --strict` → `[ASSET_IMAGE_INVALID]` / `[ASSET_ASPECT_RATIO_INVALID]` / `[ASSET_RESOLUTION_TOO_LOW]` / `[ASSET_FILE_TOO_LARGE]` |
