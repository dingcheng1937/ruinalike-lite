# AGENTS.md（Ruinalike Lite 开发约定）

## 规划与提问

- **先全盘分析，再提问。** 提问前必须通读需求，检查相关架构、代码、数据、配置、界面与测试，梳理依赖、冲突和风险，先用已有信息解决能自行判断的问题。
- **每份计划累计最多问 3 个问题。** 按对目标、范围和实现方案的影响排序，只问最重要且确需用户决定的问题。跨轮追问也计入总数，不得拆轮或合并多个独立问题规避上限。其余未决事项在方案中注明建议和假设，不得视为用户已确认。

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

按职责拆分为原子提交，撰写清晰中文说明（本批做什么 / 为什么单独成批 / 怎么验证没坏）；每次任务完成并通过验证门禁完成本地提交后，自动推送当前分支到远程 `origin`（除非用户在当次指令中明确要求暂不提交或暂不推送）。

## 5. Walkthrough 交付报告规范

- 会话交付产物 `walkthrough.md` **仅允许包含游戏运行截图与验证文字报告**（玩家视角功能核验、画面表现、各门禁/自动化验证与打包验收结论、待补事项说明）。
- **禁止**在 `walkthrough.md` 中写入任何具体代码信息，包括但不限于代码块或代码片段、源码或组件路径与文件名、函数/变量/类名、配置字段名、命令行指令及 Git 提交哈希。
- 向 `walkthrough.md` 嵌入本地截图前，须先将截图文件复制到当前会话的 Artifact 目录后再使用绝对路径嵌入。

## 6. 一页总结与 Codex 答复

- 每份面向用户的详细报告、计划和交付文档，必须在文档标题之后、正文之前放置独立的「一页总结」，让用户打开文档即可阅读。以一页或一屏可快速阅读为目标，用简明易懂的中文概括核心结论、实际成果、关键阶段或验收结果，以及必要的风险、待确认事项和下一步。
- Codex 的最终答复采用同样的简洁风格，较长答复在开头放置总结，优先给出用户关心的结论、结果和待办事项。详细内容通过文档链接提供，源码细节、技术参数和实现过程仅在用户明确要求或解决实际问题确有必要时展开。
- 日常简短问答直接回答。避免在报告或答复中重复长篇说明。`walkthrough.md` 的一页总结仍须遵循第 5 节的交付报告规范。
