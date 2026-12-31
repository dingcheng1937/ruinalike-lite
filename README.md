# Ruinalike Lite

**当前只开发《封锁异域》（SPECTRUM BREACH）。** 正式主线从自制弓刀起步，逐房搜集物资、战斗和易物。第五房可安全撤离，或继续深入至第十房。[功能总表](docs/feature-register.md)列出正式、实验与冻结入口及对应回归。[当前任务](progress.md)记录进度和待试玩项，方向见[阶段计划与冻结清单](docs/core-gameplay-plan.md)。

## 启动封锁异域

首次使用安装 Node.js 22.14+（22.x）和 pnpm 10，运行 `pnpm install`。Windows 双击根目录的 [启动游戏.bat](启动游戏.bat)，从[标题页](http://127.0.0.1:5176/)选择「开始行动」。命令行仍可用 `pnpm dev:spectrum`。

- 启动器只使用 127.0.0.1 的 5176 端口。重复双击会复用已有开发服。新启动的窗口按 Ctrl+C 停止服务，复用时不接管原进程。若端口被其他应用占用，启动器会提示并退出。
- [原版整备](http://127.0.0.1:5176/?kit)和[近战整备](http://127.0.0.1:5176/?kit=melee)用于快速测试。完整流程从标题页开始。
- 同一服务可直达[演武场](http://127.0.0.1:5176/?drill=yard)、[四枪](http://127.0.0.1:5176/?drill=firearms)、[宽厅三敌](http://127.0.0.1:5176/?drill=squad&kit=melee&room=wide_hall)、[移动](http://127.0.0.1:5176/?drill=movement)和[部位练习](http://127.0.0.1:5176/?drill=parts)。无需启动实验室、工作台或历史游戏。

### 第一次行动

1. 打开[五房主线](http://127.0.0.1:5176/?seed=17)，点「开始行动」。新档先进入固定序章「失守的装卸区」。空手时靠近敌人，左键出拳，空格格挡。持械后用 V 切换空手与持械。徒手格挡仍会扣血。Tab 暂停可查按键或重试当前段。
2. 在维修间按提示制作刀、弓和木箭。双击物品可在主背包与装备栏间转移。按住右键瞄准，再按住左键拉弓，满弓时松开左键。弩射击后自动上弦，手枪用 R 装弹。
3. 在升降梯前选好首战装备。序章剩下的物资全部随身带入第一房，只有装备栏内的武器和弹药能直接使用。首局出发前退出可继续整备。老档或完成序章后可以从标题页「重温序章」，练习物资不会再带出。
4. 为第二房选择机工整备间。木条束可做 4 支木箭或 3 支短弩矢，加铁片还能做 2 支破甲弩矢。铁片也能修刀。第二房清场时已有手枪就补 4 发子弹，缺枪时一并发枪。
5. 阵亡后点「同种子弓刀再战」可直接回到第一房选起手武器，点「同种子重新整备」则从原材料开始，也可「一键制成并装备弓刀」。首次成功撤离后，下一局首房可从局外仓取物，出发时扣仓。

## 开发与回归

每次修改从[功能总表](docs/feature-register.md)按入口、实现和回归用例确认影响范围。改共用能力时用 `pnpm test:features` 快速检查新旧行为。定向实机命令见总表，完整交付门禁见 [AGENTS.md](AGENTS.md)。

## 数值设计与自动平衡

运行 `pnpm balance` 对照五房资源、武器和敌人，生成本地报告。用 `pnpm balance -- --target shield_guard --hits 2` 快速估算初值。候选只在独立试验中生效，正式数值需另行确认。见[试算方法、配置与复跑](docs/roguelite-balance.md)。

## 模块化隔离架构

- `packages/schema/`：共享 Zod v4 数据契约（YAML 配置、通关脚本与存档快照的唯一事实源），支持 `pnpm export:schemas` 同步导出 `schemas/*.schema.json`。
- `packages/core/`：探索底座（`engine/` 为 100% 纯 TS 无头内核；`components/` + `stores/` + `styles/base.css` 提供双栏界面、Canvas 三态迷雾平面图、16:9 房间视觉覆盖窗与 JSON 多槽位存读档；`dev/DebugDrawer.vue` 仅在开发服加载）。
- `packages/shared/case/`：手提箱网格背包与合成共享内核。
- `packages/modules/`：遵循 [标准模块接口规范 v1](docs/module-spec.md)，通过 `virtual:active-modules` 按 `game.yaml` 声明按需打包（未启用模块零字节进包）：
  - `puzzle-lock`：机关锁弹窗模块。
  - `item-combine`：证据袋物品合成模块。
  - `status-resource`：生命状态 HUD 模块。
  - `grid-case`：战术手提箱多格拼装与配件联动模块。
- `depth-combat`：《封锁异域》的五房主线和经典三战共用这里的 FPS 战斗与整备实现。旧版半即时腰带战斗冻结，仅保留回归。
- `games/<id>/`：完全独立的游戏内容包（各自配备独立 `theme.css` 与 `public/` 素材）：
  - `games/rpd-prologue/`：探索命令 `pnpm dev` 的默认入口，1F 12 房间探索基线。
  - `games/rpd-last-roll/`：西翼行动短局，集成手提箱、半即时战斗与 `sprint/` 三战短局。
  - `games/amber-lighthouse/`：5 房间最小单模块隔离样例（仅启用 `item-combine`）。
  - 早期七室原型保存在 `tests/fixtures/rpd-demo/`，仅供回归测试。
- `apps/spectrum-breach/`：当前主项目《封锁异域 / SPECTRUM BREACH》，默认 720p 原版写实，可切换美漫描边。五房主线、经典三战和走廊练习共用[战斗规则](docs/spectrum-combat-plan.md)及战斗界面。通过 `@combat-art` 使用 `rpd-last-roll` 的战斗素材，保留该素材目录。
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
pnpm dev                          # 历史探索游戏（支持 GAME=<id> pnpm dev，F9 打开 Debug 抽屉）
pnpm dev:sprint                   # 历史项目《封锁线》三战短局
pnpm dev:spectrum                 # 《封锁异域》正式行动与练习 (http://127.0.0.1:5176，直达练习加 /?drill)
pnpm build:spectrum               # 构建独立入口产物至 artifacts/spectrum-breach/web
pnpm combat:lab                   # 启动半即时战斗训练场与 HUD 沙盒 (http://127.0.0.1:5175)
pnpm workbench                    # 启动外置可视化工作台 (http://127.0.0.1:5174)
pnpm build                        # 校验并构建默认预览包
pnpm test:e2e -- --production     # Playwright 浏览器闭环回归（另有 :last-roll / :combat-lab / :spectrum / :release）
pnpm release -- --game <id> --zip # 单游戏独立 Web 构建 + 零残留产物审计 + zip 分发包
```
