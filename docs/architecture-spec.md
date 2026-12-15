# Ruinalike Lite 架构规格书：数据目录契约与 Ink 极简协议

本文档定义了 `ruinalike-lite` 面向“一核多游、零黑盒、外置工具同构共享”的标准接口契约。所有运行期数据与外置工具（`tools/validator` 及远期 `tools/workbench`）均以 [packages/schema/index.ts](../packages/schema/index.ts) 作为唯一事实源（Single Source of Truth）。

---

## 一、标准化游戏目录契约（`games/<id>/`）

每款游戏必须完全自包含在 `games/<id>/` 下，不得跨游戏引用任何资源或逻辑：

```text
games/<id>/
├── game.yaml       # [必需] 游戏清单：id、标题、主题名、启用的可选模块列表 (modules)
├── region.yaml     # [必需] 空间拓扑：地图尺寸、迷雾参数、发言人、HUD、初始旗标、房间/热点、道路
├── items.yaml      # [必需] 道具目录与物品组合配方 (combines)
├── quests.yaml     # [必需] 任务与子目标定义
├── story.ink       # [必需] 全部叙事文本、分支对白与事件逻辑
├── theme.css       # [可选] 专属主题皮肤（覆写 packages/core/styles/base.css 的 Design Tokens）
└── public/         # [必需] 专属静态资源（场景图、平面图、立绘、图标），相对路径直接写 img/...
```

### 1.1 `game.yaml` 与模块按需打包

```yaml
id: rpd_demo
title: 浣熊市警局 · 5 房间视觉体验版
subtitle: 1998 年暴雨夜警局西翼精简闭环
theme: horror
modules:
  - puzzle-lock
  - item-combine
```

- `modules` 字段直接驱动 Vite 虚拟模块 `virtual:active-modules`。
- **零无关代码原则**：未写入 `modules` 的模块（例如未来纯探索游戏不启用 `rpg`）不会生成任何 `import`，Rollup 打包产物中零字节残留。
- 新增可选模块只需在 `packages/modules/<module-id>/index.ts` 默认导出符合 [ExplorerModule](../packages/core/modules/types.ts) 的对象，即可在任意游戏的 `game.yaml` 中按需声明启用。

### 1.2 `theme.css` 多风格换皮约定

底座 [packages/core/styles/base.css](../packages/core/styles/base.css) 负责布局骨架与中性默认值；游戏专属的 `games/<id>/theme.css` 通过 `virtual:active-theme` 自动后置加载，覆写以下核心 Design Tokens 即可实现跨游戏彻底换皮：

- 背景层次：`--bg-deep`、`--bg-panel`、`--bg-card`、`--bg-elevated`
- 边框与文本：`--border-subtle`、`--border-strong`、`--text-main`、`--text-muted`
- 语义强调色：`--accent-amber`、`--accent-cyan`、`--accent-danger`、`--accent-emerald`
- 字体族：`--font-sans`

---

## 二、Ink 极简通信协议（无头引擎红线）

Ink 剧本只写叙事、选项、轻量标签与外部函数调用，**严禁在剧本中混入 UI 布局或样式指令**。所有剧本节点（knot）必须以 `-> DONE` 结束（不得使用 `-> END`），并在触发闪屏/标题卡/退回地图前**先写完状态**。

### 2.1 `EXTERNAL` 函数契约

| 函数签名 | 作用 | `lookaheadSafe` | 说明 |
| --- | --- | --- | --- |
| `has_flag(path)` | 读取点分路径旗标布尔值 | `true` | 纯读，可安全参与 Ink lookahead |
| `has_item(id, count)` | 判断背包物品数量是否 `>= count` | `true` | 纯读，可安全参与 Ink lookahead |
| `set_flag(path, val)` | 写入旗标（boolean / number / string / null） | **`false`** | 写状态，严禁开启 lookahead |
| `add_flag(path, delta)` | 对数值旗标做增量加减 | **`false`** | 写状态，严禁开启 lookahead |
| `add_item(id, count)` | 向背包添加物品并弹出获得提示 | **`false`** | 写状态，严禁开启 lookahead |
| `remove_item(id, count)` | 从背包扣除物品 | **`false`** | 写状态，严禁开启 lookahead |
| `start_quest(questId)` | 启动任务 | **`false`** | 写状态，严禁开启 lookahead |
| `start_objective(questId, objId)` | 启动任务子目标 | **`false`** | 写状态，严禁开启 lookahead |
| `complete_objective(questId, objId)` | 完成任务子目标 | **`false`** | 写状态，严禁开启 lookahead |
| `complete_quest(questId)` | 完成任务 | **`false`** | 写状态，严禁开启 lookahead |

### 2.2 `# tag` 轻量演出指令

| 标签格式 | 含义与执行行为 |
| --- | --- |
| `# speaker: <speakerId>` | 指定当前行发言人（对应 `region.yaml -> speakers`，省略时默认 `narrator`） |
| `# flash: white\|red\|blue\|amber` | 触发全屏瞬时闪屏演出 |
| `# titleCard: <标题>;;<眉标>;;<副标题>` | 触发章节/事件标题卡演出 |
| `# returnToMap` 或 `# returnToMap: <locationId>` | 当前节点排空且无待选分支后退回平面迷雾地图，并高亮指定目标房间 |
| `# openSave` | 当前节点排空且无待选分支后呼出多槽位存档弹窗（无头回归中静默忽略） |
| `# puzzle: <mode>;;<answer>;;<optionsCsv>;;<title>;;<hint>;;<okKnot>;;<failKnot>` | 挂起叙事并打开 `puzzle-lock` 弹窗（`mode` 为 `symbols\|code\|safe`），依据解谜结果自动跳转至 `okKnot` 或 `failKnot` |

> 静默指令占位文本 `[PUZZLE]`、`[CMD]` 由 [ink-runtime.ts](../packages/core/engine/ink-runtime.ts) 自动过滤，不会进入玩家叙事日志流。

---

## 三、新增一款独立游戏的 3 步清单

1. 在 `games/<new-id>/` 下创建 `game.yaml`、`region.yaml`、`items.yaml`、`quests.yaml`、`story.ink`、`public/` 与可选 `theme.css`；
2. 运行 `GAME=<new-id> pnpm validate` 校验 Zod 结构、模块声明、资源路径、图连通性与 Ink 编译；
3. 运行 `GAME=<new-id> pnpm dev` 启动开发预览，或 `GAME=<new-id> pnpm build` 产出仅包含启用模块与专属素材的独立静态包。
