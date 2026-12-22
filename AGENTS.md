# AGENTS.md（Ruinalike Lite 开发约定）

## AI 执行效率与 Token 控制

- 开发前集中梳理本次涉及的架构、直接依赖、配置、运行入口和测试，保留简要索引。无关模块只查目录。
- 优先精准搜索、局部读取和差异检查。已读且未变化的内容复用已有结论，避免反复输出整份文件。
- 需求明确时直接实施，避免额外规划流程。确需提问时按上限筛选，集中一次询问。
- 默认单代理执行，避免重复调查。大型任务可在内部按阶段实施和验证，统一交付。
- 测试成功只回报摘要，失败只提取相关错误和必要上下文。界面验证优先覆盖关键交互与代表性截图。
- **限制长日志与多模态回灌**：跑单测、构建或检索时优先在命令侧过滤只输出摘要与失败片段，避免把大段通过日志灌入上下文；截图验收集中到构图与逻辑定稿后一次性批量复核代表帧，避免每次微调反复读图。
- 进度更新简短，只说明新发现、决策或阻碍。避免重复复述需求，不主动扩展无关功能或交付物。

## 1. 核心原则

- **分层物理隔离**：
  - `packages/schema/` 放运行时与外置工具共享的 Zod Schema 与推导类型（唯一事实源，零 UI 依赖）。
  - `packages/core/engine/` 必须是 100% 纯 TS 无头探索内核，不得引入 Vue/DOM 依赖，也不得写死任何特定游戏 ID 或题材逻辑。
  - `packages/core/styles/base.css` 只放底座骨架与中性默认值；各游戏专属皮肤写在 `games/<id>/theme.css`。
  - `packages/modules/` 只放按需挂载的可选能力包，通过 Vite 虚拟模块 `virtual:active-modules` 按 `game.yaml -> modules` 动态按需打包（未启用模块不得进入产物）。
  - `games/<id>/` 各自完全独立，禁止跨游戏引用素材或逻辑。
  - `tools/` 只做外部静态校验或开发工具，不得被运行时代码反向依赖。
- **音频开发冻结红线**：在用户明确通知解禁之前，严禁新增、接入或规划任何音频相关功能（包括但不限于 BGM、SFX、WebAudio、音频资源、音量设置控件及音频模块）。所有氛围、惊悚与节奏表现仅通过纯视觉、光影与文本演出实现。
- **空间归 YAML，文字归 Ink**：地图/房间/热点/道路/道具/任务用 `*.yaml`（受 `packages/schema` Zod 校验），对白/分支/剧情用 `story.ink`。不引入代码生成中间目录。
- **无头 Ink 红线**：所有会修改状态的 `EXTERNAL` 函数（`set_flag`、`add_flag`、`add_item`、`remove_item`、`start_quest`、`start_objective`、`complete_objective`、`complete_quest`）绑定时 `lookaheadSafe` 必须为 `false`；每个 Ink knot 必须以 `-> DONE` 结束（不得使用 `-> END`）。
- **先写状态后播演出**：事件执行时先更新旗标/背包/任务，再触发闪屏、标题卡或退回地图。

## 2. 验证门禁

探索与迭代期默认定向验证：玩法、手感或界面未定型前，仅跑改动相关的单文件单测、类型检查与目标入口本地试玩；修复问题后先复测失败场景，不提前串联全量单测、跨项目 E2E 或长篇验收报告。

整体交付前统一运行以下完整门禁。已通过且相关代码、配置与环境未变的验证可沿用结果，避免因拆分提交重复运行。

```powershell
pnpm validate -- --all --strict && pnpm export:schemas -- --check && pnpm graph -- --all --check && pnpm typecheck && pnpm lint && pnpm test && pnpm test:walkthrough -- --all
```

仅在最终交付或正式提交前，针对涉及界面交互、样式主题或剧情闭环的改动运行生产构建与对应 E2E（如 `pnpm build && pnpm test:e2e -- --production`），跨游戏回归 E2E 只在收口阶段跑一次。

## 3. AI 关卡量产与 Schema 规范

- AI 编写关卡数据前必须对照 [schemas/](schemas/region.schema.json) 下的导出 JSON Schema，并严格遵循 [AI 分步关卡生产规范](docs/ai-level-production-sop.md)（脚手架 → 世界清单 → 无环拓扑 → Ink 脚本 → 通关脚本 → 三合一门禁）。
- 修改 `packages/schema/` 后必须同步执行 `pnpm export:schemas` 更新 JSON Schema。

## 4. Git 规范

仅做本地按职责拆分的原子提交，撰写清晰中文说明（本批做什么 / 为什么单独成批 / 怎么验证没坏），未经要求不推送远程。

## 5. Walkthrough 交付报告规范

- 会话交付产物 `walkthrough.md` **仅允许包含游戏运行截图与验证文字报告**（玩家视角功能核验、画面表现、各门禁/自动化验证与打包验收结论、待补事项说明）。
- **禁止**在 `walkthrough.md` 中写入任何具体代码信息，包括但不限于代码块或代码片段、源码或组件路径与文件名、函数/变量/类名、配置字段名、命令行指令及 Git 提交哈希。
- 向 `walkthrough.md` 嵌入本地截图前，须先将截图文件复制到当前会话的 Artifact 目录后再使用绝对路径嵌入。
