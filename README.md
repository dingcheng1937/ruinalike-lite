# Ruinalike Lite

去 Narrat、零代码生成的模块化视觉优先箱庭探索框架（Vue 3 + Pinia + inkjs + YAML + Zod）。

## 模块化隔离架构

- `packages/schema/`：共享 Zod v4 数据契约（YAML 配置、通关脚本与存档快照的唯一事实源），支持 `pnpm export:schemas` 同步导出 `schemas/*.schema.json`。
- `packages/core/`：探索底座（`engine/` 为 100% 纯 TS 无头内核，含 `session.ts` 无头会话与 `module-hooks.ts` 模块钩子；`components/` + `stores/` + `styles/base.css` 提供双栏界面、Canvas 三态迷雾平面图、16:9 房间视觉覆盖窗与 JSON 多槽位存读档；`dev/DebugDrawer.vue` 仅在开发服加载）。
- `packages/modules/`：遵循 [标准模块接口规范 v1](docs/module-spec.md)，通过 `virtual:active-modules` 按 `game.yaml` 声明按需打包（未启用模块零字节进包；当前包含 `puzzle-lock` 与 `item-combine`）。
- `games/<id>/`：完全独立的游戏内容包（默认 `games/rpd-prologue`，原型已移至 `tests/fixtures/rpd-demo` 供回归测试，另附按 SOP 生成的第二个 5 房间示例 `games/amber-lighthouse`），各自配备独立 `theme.css` 与 `public/` 素材。
- `tools/`：纯外置工具链（零残留于发布产物）：
  - `validator/`：跨文件精确行号静态校验器（Ink ↔ YAML ↔ 资源）。
  - `create-game/`：自包含新游戏脚手架。
  - `walkthrough/`：纯 Node 秒级无头全主线通关回归器。
  - `puzzle-graph/`：静态谜题依赖图与死锁检测（支持 Mermaid 导出）。
  - `workbench/`：外置可视化工作台（`pnpm workbench`，端口 `5174`，支持 16:9 热点拖拽标定、平面图道路编辑、SSE 实时校验、谜题依赖图面板与一键试玩跳转）。
  - `release/`：单游戏独立 Web 构建、`.zip` 封装与零残留洁净度审计。

详细契约见 [架构规格书](docs/architecture-spec.md)、[标准模块接口规范 v1](docs/module-spec.md) 与 [AI 分步关卡生产规范](docs/ai-level-production-sop.md)。

## 常用命令

```powershell
pnpm install                      # 安装依赖
pnpm create-game <id> --rooms 5   # 脚手架生成自包含新游戏（自带占位 SVG 与 walkthrough）
pnpm validate -- --all --strict   # 跨文件精确行号校验（Ink ↔ YAML ↔ 资源）
pnpm export:schemas -- --check    # 同步/校验 Zod -> JSON Schema 零漂移
pnpm graph -- --all --check       # 静态谜题依赖图可达性与死锁检测
pnpm test:walkthrough -- --all    # 纯 Node 秒级无头全主线通关回归
pnpm typecheck                    # TypeScript 与 Vue 类型检查
pnpm lint                         # oxlint 静态检查
pnpm test                         # 全量单元测试
pnpm dev                          # 启动开发服务器（支持 GAME=<id> pnpm dev，按 F9 打开 Debug 跳转抽屉）
pnpm workbench                    # 启动外置可视化工作台 (http://127.0.0.1:5174)
pnpm build                        # 校验并构建预览包
pnpm test:e2e -- --production     # Playwright 真实浏览器闭环回归
pnpm verify:manual                # 一键人工验证：全量门禁 + 开发服 + 浏览器（详见 docs/pre-art-flow-manual.md）
pnpm demo:3d                      # 一键启动 3D 战斗演示：rpd-last-roll 全量门禁 + 开发服 + 浏览器
pnpm release -- --game <id> --zip # 单游戏独立 Web 构建 + 零残留产物审计 + zip 分发包
```

Windows 用户可直接双击 `tools/manual-verify/双击运行人工验证.cmd`，无需输入命令；详细走查清单见 [人工验证快速通道](docs/pre-art-flow-manual.md#人工验证快速通道推荐)。

想直接体验 3D 走廊与纸片敌人战斗，可双击 `tools/launch/双击启动3D战斗演示.cmd`（默认 `rpd-last-roll`）；也可运行 `pnpm demo:3d`，附加参数写成 `pnpm demo:3d -- -SkipGates`，支持 `-SkipGates`、`-NoBrowser`、`-DryRun`、`-Port <端口>` 与 `-Game <id>`。验证结论与评价建议见 [3D 战斗融合验证报告](docs/verification-report-3d-combat.md)。
