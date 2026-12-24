# Ruinalike Lite

去 Narrat、零代码生成的模块化视觉优先箱庭探索框架（Vue 3 + Pinia + inkjs + YAML + Zod）。

## 模块化隔离架构

- `packages/schema/`：共享 Zod v4 数据契约（YAML 配置、通关脚本与存档快照的唯一事实源），支持 `pnpm export:schemas` 同步导出 `schemas/*.schema.json`。
- `packages/core/`：探索底座（`engine/` 为 100% 纯 TS 无头内核；`components/` + `stores/` + `styles/base.css` 提供双栏界面、Canvas 三态迷雾平面图、16:9 房间视觉覆盖窗与 JSON 多槽位存读档；`dev/DebugDrawer.vue` 仅在开发服加载）。
- `packages/shared/case/`：手提箱网格背包与合成共享内核。
- `packages/modules/`：遵循 [标准模块接口规范 v1](docs/module-spec.md)，通过 `virtual:active-modules` 按 `game.yaml` 声明按需打包（未启用模块零字节进包）：
  - `puzzle-lock`：机关锁弹窗模块。
  - `item-combine`：证据袋物品合成模块。
  - `status-resource`：生命状态 HUD 模块。
  - `grid-case`：战术手提箱多格拼装与配件联动模块。
  - `depth-combat`：旧版 3D 走廊半即时腰带战斗已冻结，只保回归。新 FPS 模块按[合流路线图](docs/corridor-fps-roadmap.md)独立接入。
- `games/<id>/`：完全独立的游戏内容包（各自配备独立 `theme.css` 与 `public/` 素材）：
  - `games/rpd-prologue/`：默认入口，1F 12 房间探索基线。
  - `games/rpd-last-roll/`：西翼行动短局，集成手提箱、半即时战斗与 `sprint/` 三战短局。
  - `games/amber-lighthouse/`：5 房间最小单模块隔离样例（仅启用 `item-combine`）。
  - 早期七室原型保存在 `tests/fixtures/rpd-demo/`，仅供回归测试。
- `apps/spectrum-breach/`：独立战斗沙盒《封锁异域 / SPECTRUM BREACH》，默认 720p 原版写实，可切换美漫描边。正式三战和九项走廊练习共用[战斗规则](docs/spectrum-combat-plan.md)及战斗界面。通过 `@combat-art` 使用 `rpd-last-roll` 的战斗素材，保留该素材目录。
- `tools/`：纯外置工具链（零残留于发布产物）：
  - `validator/`：跨文件精确行号静态校验器（Ink ↔ YAML ↔ 资源）。
  - `create-game/`：自包含新游戏脚手架。
  - `walkthrough/`：纯 Node 秒级无头全主线通关回归器。
  - `puzzle-graph/`：静态谜题依赖图与死锁检测（支持 Mermaid 导出）。
  - `schema-export/`：Zod → JSON Schema 导出与漂移检查。
  - `combat-lab/`：半即时战斗训练场与 HUD 沙盒（`pnpm combat:lab`，端口 `5175`）。
  - `workbench/`：外置可视化工作台（`pnpm workbench`，端口 `5174`）。
  - `release/`：单游戏独立 Web 构建、离线单文件版、`.zip` 封装与零残留洁净度审计。

现行核心规范：
- [架构规格书](docs/architecture-spec.md)
- [标准模块接口规范 v1](docs/module-spec.md)
- [美术资产规格与构图规范](docs/art-spec.md)
- [AI 分步关卡生产规范](docs/ai-level-production-sop.md)

## 常用命令

```powershell
pnpm install                      # 安装依赖
pnpm create-game <id> --rooms 5   # 脚手架生成自包含新游戏
pnpm validate -- --all --strict   # 跨文件精确行号校验（Ink ↔ YAML ↔ 资源）
pnpm export:schemas -- --check    # 同步/校验 Zod -> JSON Schema 零漂移
pnpm graph -- --all --check       # 静态谜题依赖图可达性与死锁检测
pnpm test:walkthrough -- --all    # 纯 Node 秒级无头全主线通关回归
pnpm typecheck                    # TypeScript 与 Vue 类型检查
pnpm lint                         # oxlint 与格式检查
pnpm test                         # 全量单元测试
pnpm dev                          # 启动开发服务器（支持 GAME=<id> pnpm dev，F9 打开 Debug 抽屉）
pnpm dev:sprint                   # 启动三战短局开发服
pnpm dev:spectrum                 # 《封锁异域》正式行动与练习 (http://127.0.0.1:5176，直达练习加 /?drill)
pnpm build:spectrum               # 构建独立入口产物至 artifacts/spectrum-breach/web
pnpm combat:lab                   # 启动半即时战斗训练场与 HUD 沙盒 (http://127.0.0.1:5175)
pnpm workbench                    # 启动外置可视化工作台 (http://127.0.0.1:5174)
pnpm build                        # 校验并构建默认预览包
pnpm test:e2e -- --production     # Playwright 浏览器闭环回归（另有 :last-roll / :combat-lab / :spectrum / :release）
pnpm release -- --game <id> --zip # 单游戏独立 Web 构建 + 零残留产物审计 + zip 分发包
```
