# AGENTS.md（Ruinalike Lite 开发约定）

## 1. 核心原则

- **四格隔离**：
  - `packages/core/` 只放通用探索底座，不得写死任何特定游戏 ID 或题材逻辑。
  - `packages/modules/` 只放按需挂载的可选能力包，通过 `packages/core/modules/registry.ts` 注册。
  - `games/<id>/` 各自完全独立，禁止跨游戏引用素材或逻辑。
  - `tools/` 只做外部静态校验或开发工具，不得被运行时代码反向依赖。
- **空间归 YAML，文字归 Ink**：地图/房间/热点/道路/道具/任务用 `*.yaml`，对白/分支/剧情用 `story.ink`。不引入代码生成中间目录。
- **无头 Ink 红线**：所有会修改状态的 `EXTERNAL` 函数（`set_flag`、`add_flag`、`add_item`、`remove_item`、`start_quest`、`start_objective`、`complete_objective`、`complete_quest`）绑定时 `lookaheadSafe` 必须为 `false`；每个 Ink knot 必须以 `-> DONE` 结束（不得使用 `-> END`）。
- **先写状态后播演出**：事件执行时先更新旗标/背包/任务，再触发闪屏、标题卡或退回地图。

## 2. 验证门禁

每次修改后运行：

```powershell
pnpm validate && pnpm typecheck && pnpm lint && pnpm test
```

涉及界面交互或剧情闭环时运行 `pnpm test:e2e`（必要时加 `-- --production`）。

## 3. Git 规范

仅做本地按职责拆分的原子提交，撰写清晰中文说明（本批做什么 / 为什么单独成批 / 怎么验证没坏），未经要求不推送远程。
