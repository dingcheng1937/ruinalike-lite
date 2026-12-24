# 走廊 FPS 合流与内容压测：任务、验收与分工计划

已确认决策：**1A** 新建独立模块 `packages/modules/corridor-fps/`，冻结 `depth-combat` 老战斗；**2A** 首轮 Schema 只覆盖现代枪械、刀拳体术、网格配件、消耗品与合成；**3A** 先完成合流，再集中做真人试玩。

> [!IMPORTANT]
> **人工只参与 4 个闸门（G1–G4）**，每次约 15–30 分钟。其余工作由 Agent 完成，Codex 负责整合与复测。人工不转贴报告、不搬文件，只看 Codex 汇总的一页验收单。

---

## 一、角色分工

我对三个模型特性的判断如下。如果与你的实际体验不符，只需调整下表，任务拆分不受影响。

| 角色 | 判断依据 | 负责 | 不负责 |
| --- | --- | --- | --- |
| **Codex Astra 6.3**（主开发 / 集成者） | 擅长长链路工程实现、跨文件重构，按 `AGENTS.md` 为默认开发者 | 所有内核与 Schema 改动、模块接入、门禁、合并、提交推送、维护 `progress.md` 的 GOAL / TODO / DONE | 批量填写内容数据、美术 |
| **Gemini Neon**（架构审查 / 视觉 / 原型） | 长上下文、多模态读图、方案对比，适合独立 Demo | Schema 设计审查、代表帧截图审查、房型视觉 Demo、压测关卡的策划稿（含 Ink 文本）、ComfyUI 出图 Prompt | 改内核代码 |
| **CodeBuddy HY4 Flash**（批量 / 测试 / 数据迁移） | 速度快、成本低，适合边界清楚的机械任务 | 把硬编码 TS 目录迁移为 YAML、补单测用例、压测游戏 YAML 填充、跑门禁并汇总失败摘要 | 架构决策、内核逻辑 |
| **人工（你）** | 时间有限，只做不可替代的判断 | G1–G4 四个闸门：拍板、真人试玩、放行 | 读代码、跑命令 |

**协作规则**（沿用 `AGENTS.md`）
- 每个任务在 Prompt 中写明**唯一可写路径**。审查只写 `artifacts/reports/<任务ID>/<协作者>.md`，Demo 只写 `demos/<任务ID>.html`。
- 同一时间同一文件只允许一个 Agent 修改。并行任务的可写路径不得重叠。
- Gemini 和 CodeBuddy 的产出都由 Codex 审查、整合和复测后才能提交。
- 每批原子提交，三段式中文说明（本批做什么 / 为什么单独成批 / 怎么验证没坏），提交后推送。

---

## 二、迭代流程

每个任务按同一条流程推进：

```mermaid
flowchart LR
    A["Codex 拆任务卡\n目标/可写路径/验收"] --> B["执行者实现\n定向单测与类型检查"]
    B --> C["交叉审查\nGemini 审设计与截图\nCodeBuddy 补测试"]
    C --> D{"Codex 整合复测\n定向验证"}
    D -- 失败 --> B
    D -- 通过 --> E["原子提交并推送\n更新 progress.md"]
    E --> F{"阶段末尾?"}
    F -- 是 --> G["完整门禁 + 生产 E2E\n一页验收单"]
    G --> H["人工闸门 G1-G4"]
    F -- 否 --> A
```

- **任务期**：只跑改动相关的单测和 `pnpm typecheck`。
- **阶段收口**：运行完整门禁一次。
  ```powershell
  pnpm validate -- --all --strict && pnpm export:schemas -- --check && pnpm graph -- --all --check && pnpm typecheck && pnpm lint && pnpm test && pnpm test:walkthrough -- --all
  ```
  涉及界面时再加 `pnpm build && pnpm test:e2e -- --production` 和 `pnpm test:e2e:spectrum`。
- **一页验收单**（Codex 产出，路径 `artifacts/reports/<阶段>/gate.md`）：本阶段完成项、门禁真实数字、3–6 张代表帧、需人工判断的问题（最多 3 个，附推荐选项）、试玩直达链接。
- **回退规则**：同一任务失败两轮后，Codex 停止扩改，在验收单中写明原因并提请人工决策。不允许为了通过测试而放宽断言。

---

## 三、阶段与任务卡

ID 格式为 `阶段.序号`。**执行者**一栏中，C = Codex，G = Gemini，B = CodeBuddy。

### Phase 0：基线冻结与边界登记（约 0.5 天）

| ID | 任务 | 执行者 | 可写范围 | 验收标准 |
| --- | --- | --- | --- | --- |
| 0.1 | 把本计划写入 `docs/corridor-fps-roadmap.md`，更新 `progress.md` 的 GOAL | C | `docs/`、`progress.md` | 文档入库；GOAL 写明决策 1A/2A/3A |
| 0.2 | 冻结声明：`depth-combat` 只保回归；记录 `spectrum-breach` 为战斗沙盒 | C | `README.md`、`docs/module-spec.md` | 文档写明冻结范围；无代码改动 |
| 0.3 | 基线快照：跑完整门禁和 Spectrum E2E，记录数字 | B | `artifacts/reports/0.3/codebuddy.md` | 报告含单测数（当前 263）、lint 警告数（当前 4）、E2E 通过项，作为后续"不得退化"的基线 |

### Phase 1：走廊判定线与 4 种房型（约 3–4 天）

**G1 试玩修订（2026-12-24）**　首轮只应用于 Spectrum 带 `room` 参数的四种房型。未指定房型的练习和正式三战保留原规则。横向墙体、掩体和前排红线继续生效。

- 有活敌时，窄走廊、宽大厅、交叉口向前后延伸。原后墙位置是横跨全宽的撤退线。越线自动累计 5 秒，退回线内每秒回落 0.5 秒，再越线从剩余进度继续。受伤不扣进度，致死优先。封闭房间战斗中保留实体后墙。
- 实际向后移动时，可见敌人额头上方显示「想逃？」和共享蓄力条。线内停止后退，未满的蓄力半速消退。蓄力满 2 秒或越过撤退线立即狂暴，回线后停退再追 2 秒。精英半血狂暴独立结算。
- 撤退时屏幕中央显示「撤退」和剩余时间，全屏边缘泛青。被抓后变为橙色「撤退暂停」，连按 F 挣脱后续计。回到线内或清场后撤去特效。
- 撤退线外近战敌人每次对玩家起手时有 60% 概率抓抱，其余为重劈。抓抱有 680 毫秒预警，无法格挡。按 E 蹲躲或已蹲下时避开有效抓抱，使敌人原地恍惚 1 秒，仍可受伤，不能被踢飞。超距或隔箱挥空不触发。
- 普通格挡命中立即落防并踉跄 0.8 秒，适用于短刀、徒手和飞斧。长按不会自动举防，必须松开空格并在踉跄结束后重新按下。精防成功免踉跄。
- 交叉口用交错的三只箱子检验横移与折返路线。两侧联络门只作标识，没有侧路或侧面增援。
- 清场后结束追击，丢弃撤退进度，封闭房间打开后墙。两端都变为离开线。在任一端线外连续停留 3 秒判定通过，回到线内重新计时。清场时已经在线外则直接开始这 3 秒。暂停冻结计时。

| ID | 任务 | 执行者 | 可写范围 | 验收标准 |
| --- | --- | --- | --- | --- |
| 1.1 | 用 `CorridorRoomConfig` 定义半宽、撤退线、前方通过线、层高和固定掩体 | C | `packages/combat-core/`、`packages/combat-space/` | 未传配置时原 9 项移动测试通过；覆盖封闭房间撞墙、开放房型越线和宽度限制 |
| 1.2 | 边界单测扩充：200 个种子 × 100 次随机输入 | B | `tests/corridor-movement.test.ts` | 不穿封闭后墙、不穿箱、不越过前排红线，耗时小于 5 秒 |
| 1.3 | 渲染四种房型、判定线、封闭后墙和计时提示 | C | `packages/combat-view/`、`components/fps/SpectrumRunView.vue`、`components/fps/drill-view.ts` | 四房型各一张代表帧；禁用 WebGL 仍可绘制 |
| 1.4 | 同尺度对照房型与清场前后的判定线 | G | `demos/1.4-room-templates.html`、`artifacts/reports/1.4/gemini.md` | 可直接打开并切换清场状态 |
| 1.5 | 自动撤退、狂暴追击、清场后双向离开，保留残敌快照 | C | `packages/modules/depth-combat/engine/`（仅走廊相关文件）、定向单测和 Spectrum E2E | 验证回落续计、受击与死亡、狂暴预警和追扑、清场切换、前后出口；九项练习与正式三战不退化 |
| 1.6 | 复核判定线、狂暴提示、计时和敌人透视 | G | `artifacts/reports/1.6/gemini.md` | 记录代表帧位置和处理结果 |

**→ 人工闸门 G1（约 20 分钟）**：四房型各玩一局。复核额头预警、越线特效、被抓暂停与挣脱续计、蹲躲硬直、松键重防、折返回落及清场后双向通关。**放行后才进入 Phase 2。**

### Phase 2：Schema 契约与 `corridor-fps` 模块合流（约 5–7 天）

| ID | 任务 | 执行者 | 可写范围 | 验收标准 |
| --- | --- | --- | --- | --- |
| 2.1 | Schema 草案：`packages/schema/corridor-fps.ts`（房型、敌人原型与行为标签、环境物件、波次、`clueRules`、补给、knot 跳转）；扩展 `grid-case.ts` 通用词条（`staggerMult`、`partBreakBonus`、`guardCostMult` 等） | C | `packages/schema/` | Zod 编译通过；`pnpm export:schemas` 产出新 JSON Schema；旧 `combat.ts` 不变 |
| 2.2 | Schema 审查：对照 4 种房型、6–8 种敌人原型、10 把武器上限，检查字段是否足够、是否过度设计、AI 能否照着写 | G | `artifacts/reports/2.2/gemini.md` | 报告列出：缺失字段、可删字段、易写错字段；Codex 处理后才冻结 Schema |
| 2.3 | 数据迁移：把 `fps-run-catalog.ts`、`fps-weapons.ts`（仅现代枪械和刀拳）、`ENEMY_SPECS`、`CORRIDOR_MUTATORS` 转写为 YAML 样例；不删原 TS | B | `games/_corridor-fixture/*.yaml`（新建测试夹具） | YAML 通过 Schema 校验；字段值与原 TS 一致（附对照脚本输出） |
| 2.4 | 引擎读取数据：`fps-arena-engine` 改为由解析后的遭遇定义驱动，`spectrum-breach` 继续用 TS 目录经同一适配器输入 | C | `packages/modules/depth-combat/engine/`、新建适配层 | 用 2.3 的 YAML 与原 TS 跑同种子模拟，战斗报告完全一致；Spectrum 回归不退化 |
| 2.5 | `packages/modules/corridor-fps/`：`hooks.ts`（无头，`# fpsCombat: <id>` 标签，注入并写回 HP/弹药/刀耐久/手提箱/残敌，按结果跳 knot）、`index.ts`、`CorridorFpsModal.vue`（与 `SpectrumRunView.vue` 共用视图，不复制） | C | `packages/modules/corridor-fps/`、必要的视图抽离 | 写状态函数 `lookaheadSafe: false`；未启用该模块的游戏产物零字节残留（`pnpm release` 审计） |
| 2.6 | `clueRules` 实现：`requireFlag` / `requireFile` / `requireItem` → `reveal_weakpoint` / `disable_shield` / `damage_mult` / `enable_part_break` | C | `packages/modules/corridor-fps/`、引擎部位与护盾结算处 | 每种效果一项单测；无任何特定敌人 ID 判断 |
| 2.7 | 模块测试：状态写回、残敌读档、撤离后重战、`clueRules` 触发与不触发、无头通关 | B | `tests/corridor-fps-module.test.ts` | 用例全部通过；覆盖胜利/撤离/阵亡三条出口 |
| 2.8 | 存档与校验器：存档包含模块状态；validator 校验遭遇存在、knot 存在、`clueRules` 引用可达；puzzle-graph 纳入战斗阻挡与撤离回路 | C | `packages/core/engine/save.ts`、`tools/validator/`、`tools/puzzle-graph/` | 故意写错的夹具能报出精确行号；旧存档能正常读取 |

**→ 人工闸门 G2（约 15 分钟，只看不玩）**：阅读 Codex 的验收单和 Gemini 的 Schema 审查结论，决定两件事：Schema 是否冻结？`clueRules` 的 4 种效果是否够用？**冻结后 Phase 3 不得再改 Schema。**

### Phase 3：内容生产压力测试（约 3–4 天）

> [!CAUTION]
> 红线：本阶段**禁止修改** `packages/` 下任何文件。只允许写 `games/ward-stress-test/`。遇到确实是框架缺陷的问题，记录到 `artifacts/reports/3.x/blockers.md`，由 Codex 在压测结束后另开修复批次，并如实计入压测结果。

| ID | 任务 | 执行者 | 可写范围 | 验收标准 |
| --- | --- | --- | --- | --- |
| 3.1 | 策划稿：3 个探索节点（隔离病房走廊、护士站、配电间）、3 场遭遇（窄走廊可撤离 / 宽大厅近远混合 / 封闭房间精英）、5 件联动装备、2 个配方、1 个线索破敌机制；附 Ink 对白初稿和底图出图 Prompt | G | `artifacts/reports/3.1/gemini.md` | 只用已冻结 Schema 中存在的字段；每场遭遇写明期望的玩家解法和资源消耗 |
| 3.2 | 脚手架与数据填充：`pnpm create-game ward-stress-test`，按策划稿写 `region.yaml`、`items.yaml`、`quests.yaml`、`corridor-fps.yaml`、`grid-case.yaml`、`files.yaml` | B | `games/ward-stress-test/`（除 `story.ink`、`walkthrough.yaml`） | `pnpm validate -- --game ward-stress-test --strict` 通过 |
| 3.3 | `story.ink` 与 `walkthrough.yaml`：两条路线（未拿线索硬打后撤离 → 取得线索重战通关；直接取得线索通关） | B | `games/ward-stress-test/story.ink`、`walkthrough.yaml` | 每个 knot 以 `-> DONE` 结束；两条路线无头通关通过 |
| 3.4 | 底图：用 `pnpm gen:batch` 生成 3 张节点底图和必要的战斗底图，按 `docs/art-spec.md` 压图 | G 写清单，C 执行 | `games/ward-stress-test/public/img/` | 资源校验无缺失、无超规格 |
| 3.5 | 压测审计：统计 `packages/` 改动行数、各 Agent 耗时与额度、blocker 列表、无效配置的返工次数 | C | `artifacts/reports/3.5/audit.md` | `git diff --stat` 证明 `packages/` 零改动；数字真实可查 |
| 3.6 | SOP 回写：把本次生产步骤与踩坑写进 `docs/ai-level-production-sop.md` | G 起草，C 审定 | `docs/ai-level-production-sop.md` | 新 Agent 只读 SOP 和 JSON Schema 就能复制流程 |

**压测通过标准**（全部满足才算通过）
1. `packages/` 改动 0 行（blocker 修复单独记录，超过 2 个则判定为不通过，回到 Phase 2 补框架）。
2. 完整门禁与 `ward-stress-test` 生产 E2E 一次通过。
3. 线索破敌机制可测出差异：同种子模拟下，有线索时的弹药消耗或用时比无线索时至少低 30%。
4. 没有任何针对 `ward-stress-test` 的专用代码分支。

**→ 人工闸门 G3（约 30 分钟，最重要的一次）**：完整玩一遍 `ward-stress-test`，先不拿线索去打精英，再拿线索重战。回答：探索是否改变了战斗决策？资源是否紧张但不卡死？最想改的 1–3 点是什么？

### Phase 4：一体化定标与定型（约 2–3 天）

| ID | 任务 | 执行者 | 可写范围 | 验收标准 |
| --- | --- | --- | --- | --- |
| 4.1 | 根据 G3 反馈调参：优先只改 YAML；公共手感常量的修改需单独成批并说明原因 | C | `games/ward-stress-test/`、必要时 `packages/combat-core/` 常量 | 每条反馈对应一处改动和一项复测 |
| 4.2 | 关闭 `progress.md` 中积压的走廊手感待办：抓抱负担、弹药松紧、前排节奏，在压测游戏中统一复核 | C 整理，人工在 G4 确认 | `progress.md` | 每项标注"已确认 / 已调整 / 放弃"，不留悬空 |
| 4.3 | 回归与收口：完整门禁、全部 E2E、`release` 零残留审计 | B 执行，C 复核 | `artifacts/reports/4.3/codebuddy.md` | 单测数 ≥ 基线；lint 警告不增加；E2E 全通过 |

**→ 人工闸门 G4（约 15 分钟）**：复玩调整后的版本，宣布底座冻结，进入正式内容期。

---

## 四、人工时间预算

| 闸门 | 时机 | 形式 | 时长 | 你只需要给出 |
| --- | --- | --- | --- | --- |
| G1 | Phase 1 末 | 试玩 4 房型 | 约 20 分钟 | 放行 / 指出需重调的房型 |
| G2 | Phase 2 末 | 阅读一页验收单 | 约 15 分钟 | 是否冻结 Schema |
| G3 | Phase 3 末 | 完整试玩压测游戏 | 约 30 分钟 | 1–3 条最重要的反馈 |
| G4 | Phase 4 末 | 复玩确认 | 约 15 分钟 | 宣布冻结底座 |

合计约 1.5 小时。除这四次之外，只有 Agent 在同一任务连续失败两轮，或需要越过可写范围时，才会请你决策。

---

## 五、可直接复制的任务派发模板

Codex 给 Gemini / CodeBuddy 派任务时统一使用：

```text
任务ID：<如 2.3>
目标：<一句话>
背景文件（只读）：docs/corridor-fps-roadmap.md、AGENTS.md、<相关源码与 schema 路径>
唯一可写范围：<路径>，越界修改一律作废
验收标准：<从任务卡复制>
禁止：修改 packages/（审查与压测任务）、发送任何密钥或账号、使用 -> END
交付：完成后在 <报告路径> 写明改动清单、实际运行的命令与真实通过数字、未解决问题
```

---

## 六、风险与应对

| 风险 | 征兆 | 应对 |
| --- | --- | --- |
| 2.4 引擎数据化牵动面过大 | 同种子对照报告出现差异，或 Spectrum 回归失败 | 先加适配层让 TS 目录与 YAML 走同一入口，不一次性删除 TS；差异逐项二分定位 |
| 视图共用导致 `SpectrumRunView.vue` 变形 | 2.5 中需要大量条件分支 | 抽离纯渲染组件，模块和 Spectrum 各自持有外壳；不允许用 `if (spectrum)` 分支 |
| 压测中 blocker 过多 | blocker 超过 2 个 | 判定压测不通过，回到 Phase 2 补框架后重测，不靠硬写内容绕过 |
| Agent 继续扩张武器与特效 | 提交中出现新的发射范式、新特效或新练习页 | Codex 在审查时直接拒绝；压测通过前冻结这三类改动 |
