# AI 分步关卡生产规范（Level Production SOP）

本规范旨在让 AI 在极少人工干预下，一次性稳定生成符合 `ruinalike-lite` 四层架构与红线约束、可通过静态校验、谜题依赖图无死锁检查与无头全流程通关测试的独立关卡。人工只需担任“导演与视觉微调”角色。

---

## 一、生产前必读唯一事实源

在动手编写任何游戏配置文件前，AI 必须参考以下机器可读 JSON Schema（由 `packages/schema/` 通过 `pnpm export:schemas` 自动同步）：

- [schemas/game.schema.json](../schemas/game.schema.json) → `game.yaml`
- [schemas/region.schema.json](../schemas/region.schema.json) → `region.yaml`
- [schemas/items.schema.json](../schemas/items.schema.json) → `items.yaml`
- [schemas/quests.schema.json](../schemas/quests.schema.json) → `quests.yaml`
- [schemas/walkthrough.schema.json](../schemas/walkthrough.schema.json) → `walkthrough.yaml`

---

## 二、6 步确定性生产流水线

### Step 0：脚手架初始化
使用 CLI 生成完全自包含的目录骨架与占位 SVG 素材，禁止手建目录遗漏必需文件：

```powershell
pnpm create-game <game-id> --title "关卡标题" --theme <horror|noir|sci-fi|minimal> --modules item-combine --rooms 5
```

### Step 1：锁死世界清单（`game.yaml`、`items.yaml`、`quests.yaml`）
1. 在 `game.yaml` 显式声明所需模块（例如仅需组合时只写 `item-combine`，不要声明用不到的 `puzzle-lock`）。
2. 在 `items.yaml` 定义全部道具 ID、名称、描述与 `img/icons/<name>.svg` 路径，并列出全部 `combines` 配方。
3. 在 `quests.yaml` 定义主线任务及全部有序 `objectives` ID。
4. **锁死 ID**：后续所有 YAML 与 Ink 文件只能引用此步骤已定稿的 ID，严禁临时起新名。

### Step 2：设计无环谜题链与空间拓扑（`region.yaml`）
1. 列出全部需要用到的点分路径 `flags`（如 `visited.<room>`、`world.reveal_<room>`、`unlock.<gate>`、`event.<evt>`、`phase.<counter>`），**全部在 `region.yaml -> flags` 赋初值**。
2. 规划 5 房间图谱与捷径结构：确保任意锁定通道的解锁钥匙/开关都位于**解锁前已可达的房间**中，杜绝 `A 钥匙在 B 房间，通往 B 的门需要 A 钥匙` 的循环死锁。
3. 为所有热点标定合理 16:9 百分比坐标 `pin: [x, y]`（0–100），出口热点同时标注 `kind: exit` 与 `exitTo`。
4. 保证 `public/` 下所有文件都被 YAML 引用，不留孤立无用素材（满足 `--strict` 零警告）。

### Step 3：编写 Ink 叙事与状态脚本（`story.ink`）
严格遵守无头 Ink 4 条铁律：
1. **文件头完整声明全部 `EXTERNAL` 函数**（`has_flag`、`set_flag`、`add_flag`、`has_item`、`add_item`、`remove_item`、`start_quest`、`start_objective`、`complete_objective`、`complete_quest`）。
2. **全部 knot 以 `-> DONE` 结束**，严禁使用 `-> END`。
3. **先写状态后播演出**：在同一分支内先执行 `set_flag` / `add_item` / `complete_objective`，再发出 `# flash:` / `# titleCard:` / `# returnToMap:`。
4. **防重复守卫**：可拾取道具或一次性开关在 knot 开头用 `{ has_flag("event.xxx"): ... -> DONE }` 防止重复刷取；每个 `region.yaml` 中的 `action` 与 `combines[*].action` 必须在 `story.ink` 有同名 knot，且没有孤立未引用 knot。

### Step 4：编写主线与负面门禁通关脚本（`walkthrough.yaml`）
1. 用命名 `checkpoint` 串联关键里程碑（如 `start` → `mid_shortcut` → `cleared`），支持开发期 `DebugDrawer`（`F9`）1 键直达任意节点。
2. 至少包含 **2 处负面门禁验证**（例如 `expectBlocked: true` 或 `routeBlocked: [from, to]`），确认锁具在未满足条件前真正拦住玩家。
3. 若设计了单向/双向捷径，使用 `routePath: [...]` 断言捷径打通后的最短跳数。

### Step 5：三合一自动化门禁自证
全部步骤完成后，一条命令验证“结构 + 跨文件引用 + 依赖无死锁 + 主线可通关”：

```powershell
GAME=<game-id> pnpm validate -- --strict && GAME=<game-id> pnpm graph -- --check && GAME=<game-id> pnpm test:walkthrough
```

若需调整美术或热点位置，启动 `pnpm workbench` 在 16:9 画布与平面图上拖拽微调（保留注释写回 YAML），随后重跑 `GAME=<game-id> pnpm dev` 用 `F9` Debug 面板直达任意 checkpoint 人工走查。

---

## 三、常见 AI 失误与自动拦截对照表

| 常见 AI 失误 | 自动拦截工具与错误码 |
| --- | --- |
| Ink 中拼错物品/旗标/任务/发言人 ID | `pnpm validate` → `story.ink:行:列 [INK_UNKNOWN_*]` |
| Ink 忘记写 `-> DONE` 误写 `-> END` | `pnpm validate` → `story.ink:行:列 [INK_FORBIDDEN_END]` |
| 忘记在 `game.yaml` 开启对应模块却写了 `# puzzle:` 或 `combines` | `pnpm validate` → `[MODULE_REQUIRED]` |
| 钥匙放在它自己打开的门后面（死锁） | `pnpm graph -- --check` → `[DEPENDENCY_CYCLE]` / `[UNREACHABLE_ROOM_BY_LOGIC]` |
| 某房间热点条件写错导致主线卡死 | `pnpm test:walkthrough` → 精准报出卡死步骤序号与差值 |
