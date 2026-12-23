# AGENTS.md（Ruinalike Lite 开发约定）

## 规划与提问

- **先全盘分析，再提问。** 提问前必须通读需求，检查相关架构、代码、数据、配置、界面与测试，梳理依赖、冲突和风险，先用已有信息解决能自行判断的问题。
- **每份计划累计最多问 3 个问题。** 按对目标、范围和实现方案的影响排序，只问最重要且确需用户决定的问题。跨轮追问也计入总数，不得拆轮或合并多个独立问题规避上限。其余未决事项在方案中注明建议和假设，不得视为用户已确认。

## 开发分工与任务管理

- **默认由 Codex 单独开发。** Codex 负责方案、实现、集成、测试和验收，使用 GOAL / TODO / DONE 维护目标、待办和带验证依据的完成项。需要真人试玩的结论单独保留在 TODO。
- **Gemini 按需制作独立 Demo。** 仅在独立原型能更快验证某个体验时，由 Codex 提供可直接复制的 Prompt，写清验证目标、控制变量、操作、交付路径和反馈方式。用户试玩后，Codex 根据反馈决定如何接入正式项目。
- **协作成果直接写入项目。** 给 AGY、CODEBUDDY、Gemini 派任务时，在 Prompt 中指定唯一的项目相对路径和可写范围，要求直接创建目标文件或报告。审查任务只允许写指定报告，默认放在 `artifacts/reports/<任务名>/<协作者>.md`，独立 Demo 放在 `demos/<任务名>.html`。Codex 主动查找、读取、核验并汇总交付物，不要求用户转贴报告、搬运文件或逐项提供路径。协作者没有项目写入权限时，优先由 Codex 从可访问的交付位置导入。
- **AGY 和 CODEBUDDY 按需启用。** 仅在用户指定，或任务可独立验收且收益明显高于协调成本时使用。明确任务边界、可修改文件和验收标准，避免多人同时修改同一处。Codex 负责审查、整合和复测。
- 与 AGY 和 CODEBUDDY 协作时，仅分享任务所需的本项目设计文档、玩法机制、数值参数、相关源码和测试数据。禁止发送账号、密码、密钥或无关个人资料。协作者同样遵守下方 Git 规范。

## AI 执行效率与 Token 控制

- 开发前集中梳理本次涉及的架构、直接依赖、配置、运行入口和测试，保留简要索引。无关模块只查目录。
- 优先精准搜索、局部读取和差异检查。已读且未变化的内容复用已有结论，避免反复输出整份文件。
- 需求明确时直接实施，避免额外规划流程。确需提问时按上限筛选，集中一次询问。
- 避免重复调查。大型任务可在内部按阶段实施和验证，统一交付。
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
- **音频投入优先级**：开发期不投入音效资源制作与音频工作流，氛围、惊悚与节奏表现优先通过纯视觉、光影与文本实现；如需验证打击感，允许用低成本程序化占位音（默认静音、可关闭），不单独开音频任务，正式音频待玩法定型后再评估。
- **空间归 YAML，文字归 Ink**：地图/房间/热点/道路/道具/任务用 `*.yaml`（受 `packages/schema` Zod 校验），对白/分支/剧情用 `story.ink`。不引入代码生成中间目录。
- **无头 Ink 红线**：所有会修改状态的 `EXTERNAL` 函数（`set_flag`、`add_flag`、`add_item`、`remove_item`、`start_quest`、`start_objective`、`complete_objective`、`complete_quest`）绑定时 `lookaheadSafe` 必须为 `false`；每个 Ink knot 必须以 `-> DONE` 结束（不得使用 `-> END`）。
- **先写状态后播演出**：事件执行时先更新旗标/背包/任务，再触发闪屏、标题卡或退回地图。

## 本地试玩与打包

- 用户要求试玩时，只启动或复用对应的本地开发服务，确认入口可访问后提供直达链接，保持服务运行，等待用户人工验证。
- 仅在用户明确要求生成试玩包时打包。不得因试玩、开发完成或常规验收自动生成离线版、发布包或压缩包。
- 单纯启动试玩无需运行生产构建。开发验证所需的构建按下方门禁执行，不额外制作试玩包。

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
- 本地出图优先使用 `pnpm gen:image` 接入本地 ComfyUI（本机路径通过 `.comfy-gen.local.json` 或环境变量 `COMFYUI_URL` / `COMFYUI_ROOT` / `COMFYUI_PYTHON` 配置，不入库；默认 `z-image-turbo`，支持 `z-image-turbo` / `krea-horror` / `krea-turbo` / `flux-kontext` / `qwen` / `qwen-edit` / `flux-klein` / `sdxl` / `asset-sam` / `hq-flux2dev-turbo` 预设；`qwen` / `qwen-edit` 默认走 Lightning 加速，加 `--no-lightning` 回退原版 24 步；后处理支持 `--ps2` 像素抖动与 `--postprocess none|ps2|ps2-crt`；`asset-sam` 走 SAM2 自动抠图输出透明 WebP，配 `--kind sprite`；`hq-flux2dev-turbo` 为高写实精修，勿与 33GB bf16 同时加载；批量出图用 `pnpm gen:batch --manifest <path.json>`，按 preset 聚类并在切底模边界自动 `/free`；`.comfy-gen.local.json` 的 `launchArgs` 建议仅配 `["--disable-pinned-memory"]`，勿加 `--disable-dynamic-vram`）。参考图导入与规格压图使用 `pnpm ingest:ref`，统一遵循 [docs/art-spec.md](docs/art-spec.md)。

## 4. Git 规范

每完成一项任务即提交并推送到远端，无需等待用户再次确认。提交时按职责拆分为原子提交，撰写清晰中文说明（本批做什么 / 为什么单独成批 / 怎么验证没坏）；提交后立即 `git push` 到当前跟踪分支。
