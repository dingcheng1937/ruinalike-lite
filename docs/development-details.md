# 开发专项约定

日常入口见 [AGENTS.md](../AGENTS.md)。按任务查对应章节，路径和命令以仓库根目录为准。

## 完整门禁

仅对共用系统、存档、跨入口行为、影响不清的改动及正式交付执行。先跑失败场景或定向用例，定型后再跑全套。完整 `pnpm test` 包含 `pnpm test:features` 的用例，不重复串联两者。仅需定向验证时按[总表索引](feature-register.md#使用与复测)选取。

```powershell
pnpm validate -- --all --strict && pnpm export:schemas -- --check && pnpm graph -- --all --check && pnpm typecheck && pnpm lint && pnpm test && pnpm test:walkthrough -- --all
```

- 涉及界面交互、表现、主题或剧情闭环时，正式提交或整体交付前运行对应生产构建及 E2E。《封锁异域》用 `pnpm build:spectrum` 和 `pnpm test:e2e:spectrum -- --production`，完整回归不带单项过滤。序章用 `pnpm build` 和 `pnpm test:e2e -- --production`。跨游戏回归只在收口时做一次。
- 检视台或常规练习变化时同步[独立入口预期](../tests/fixtures/spectrum-entries.ts)及操作断言。开发服 `--sector04-only` 包含 `--duel3d-only`。旧书签与 3D 不可用生产结果替代。冻结入口按总表补测。
- 本地定向通过后即可提供试玩入口。可试玩、已推送、远端通过分别记录。评估提速时按可比任务分别计时，远端运行与本地开发重叠时不相加。

## 本地试玩与打包

- 用户要求试玩时，只启动或复用对应的本地开发服务，确认入口可访问后提供直达链接，保持服务运行，等待用户人工验证。
- 仅在用户明确要求生成试玩包时打包。不得因试玩、开发完成或常规验收自动生成离线版、发布包或压缩包。

## 开发分工与任务管理

- **默认由 Codex 单独开发。** Codex 负责方案、实现、集成、测试和验收，使用 GOAL / TODO / DONE 维护目标、待办和带验证依据的完成项。需要真人试玩的结论单独保留在 TODO。
- **Gemini 按需制作独立 Demo。** 仅在独立原型能更快验证某个体验时，由 Codex 提供可直接复制的 Prompt，写清验证目标、控制变量、操作、交付路径和反馈方式。用户试玩后，Codex 根据反馈决定如何接入正式项目。
- **协作成果直接写入项目。** 给 AGY、CODEBUDDY、Gemini 派任务时，在 Prompt 中指定唯一的项目相对路径和可写范围，要求直接创建目标文件或报告。审查任务只允许写指定报告，默认放在 `artifacts/reports/<任务名>/<协作者>.md`，独立 Demo 放在 `demos/<任务名>.html`。Codex 主动查找、读取、核验并汇总交付物，不要求用户转贴报告、搬运文件或逐项提供路径。协作者没有项目写入权限时，优先由 Codex 从可访问的交付位置导入。
- **AGY 和 CODEBUDDY 按需启用。** 仅在用户指定，或任务可独立验收且收益明显高于协调成本时使用。明确任务边界、可修改文件和验收标准，避免多人同时修改同一处。Codex 负责审查、整合和复测。
- 与 AGY 和 CODEBUDDY 协作时，仅分享任务所需的本项目设计文档、玩法机制、数值参数、相关源码和测试数据。禁止发送账号、密码、密钥或无关个人资料。协作者同样遵守[提交与交付约定](../AGENTS.md#登记分支与交付)。

## 跨会话记忆与流水线监控

- **以仓库文件为唯一长期记忆（不依赖聊天记录）**：
  - **方向与红线**：已拍板的技术路线、阶段任务卡与验收线固化在 `docs/`（如路线图文档），仅人工拍板变更，新会话不得自行推翻。
  - **功能现状**：以[功能总表](feature-register.md)关联实现和证据。历史记录与现状冲突时核对最新人工决定、基线、代码及回归。已定约束被破坏按回归处理，未决取舍不自行拍板。接管流水线时按下方校准要求先只读，确认后再实施。
  - **实时看板**：`progress.md` 顶部控制在 **80 行以内**，只保留当前阶段/任务卡状态、**已锁定与已否决决策（一行一条）**、下一步待派发任务（含推荐模型与挡位）及待人工处理的闸门/阻塞；旧记录转入[历史归档](../progress-history.md)。Codex 每次提交时顺手同步更新。
  - **过程证据**：审查报告、审计与阶段一页验收单（`gate.md`）统一落 `artifacts/reports/<任务或阶段>/`，新会话仅按索引按需读取，不通读历史长报告。
- **阶段边界切换对话**：优先在阶段收口或人工闸门通过后开启新对话；阶段中途上下文接近上限时先压缩续命，避免在任务半成品状态硬切。
- **交接与接管校准**：
  - **旧会话收尾**：切对话前先核对 `progress.md` 顶部已同步最新进度与决策，输出 ≤10 行接管摘要。
  - **新会话启动**：接管流水线监控或派发的新对话须先只读 `AGENTS.md`、当前路线图文档、`progress.md`（前 100 行）以及 `git log -n 8 --oneline` / `git status`，用 ≤10 行复述已锁定决策与红线、当前任务卡、下一步待派发任务及挡位，经确认后再执行。

## 架构、音频与内容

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

## 关卡量产与 Schema

- AI 编写关卡数据前必须对照 [schemas/](../schemas/region.schema.json) 下的导出 JSON Schema，并严格遵循 [AI 分步关卡生产规范](ai-level-production-sop.md)（脚手架 → 世界清单 → 无环拓扑 → Ink 脚本 → 通关脚本 → 三合一门禁）。
- 修改 `packages/schema/` 后必须同步执行 `pnpm export:schemas` 更新 JSON Schema。
- 本地出图优先使用 `pnpm gen:image` 接入本地 ComfyUI（本机路径通过 `.comfy-gen.local.json` 或环境变量 `COMFYUI_URL` / `COMFYUI_ROOT` / `COMFYUI_PYTHON` 配置，不入库；默认 `z-image-turbo`，支持 `z-image-turbo` / `krea-horror` / `krea-turbo` / `flux-kontext` / `qwen` / `qwen-edit` / `flux-klein` / `sdxl` / `asset-sam` / `hq-flux2dev-turbo` 预设；`qwen` / `qwen-edit` 默认走 Lightning 加速，加 `--no-lightning` 回退原版 24 步；后处理支持 `--ps2` 像素抖动与 `--postprocess none|ps2|ps2-crt`；`asset-sam` 走 SAM2 自动抠图输出透明 WebP，配 `--kind sprite`；`hq-flux2dev-turbo` 为高写实精修，勿与 33GB bf16 同时加载；批量出图用 `pnpm gen:batch --manifest <path.json>`，按 preset 聚类并在切底模边界自动 `/free`；`.comfy-gen.local.json` 的 `launchArgs` 建议仅配 `["--disable-pinned-memory"]`，勿加 `--disable-dynamic-vram`）。参考图导入与规格压图使用 `pnpm ingest:ref`，统一遵循 [docs/art-spec.md](art-spec.md)。
