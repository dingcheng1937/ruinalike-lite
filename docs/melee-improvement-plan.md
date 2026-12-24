# 近战系统与机制改进计划

依据：[伪3D第一人称近战研究.pdf](伪3D第一人称近战研究.pdf)（34 页文本层；第 3、10、11、15、21 页公式/图示为位图，未做 OCR 猜测）、[走廊 FPS 合流与内容压测路线图](corridor-fps-roadmap.md)、[Spectrum 战斗开发计划](spectrum-combat-plan.md) 与当前实现。

> [!IMPORTANT]
> 人工只在**可玩版本**上拍板，不阅读本计划、Schema 实现或验收单。每次闸门提供直达试玩链接与 2–3 个只需玩就能回答的观察问题；Schema 是否冻结由试玩结果倒推，不单设文档审阅闸门。

---

## 已批准的范围调整与当前进度

原计划的 M1–M4 继续适用。用户已明确放行首批武器扩展，并确认近战与枪械并列主战。下文关于武器冻结、仅改小刀和早期文件路径的描述保留作历史依据，以本节和[框架基线](framework-baseline.md)为准。

- 在 M2 和 M3 之间加入近战配装。拳头用于脱困，小刀用于抓破绽，短斧擅长重劈，钢管擅长横扫与削势。允许使用常规补给、踢击和处决，目标是无远程攻击打通 Spectrum 三战。没有要求徒手单独通关。
- 玩家与敌人共用近战武器动作配置。敌人按原时钟预警和接触，飞斧仍可被击落或弹反。原版默认配装不变。首版没有玩家投斧、战场拾取、新体力条、新练习页面或音效。
- 镜头反馈落在实际使用的 SpectrumRunView 及其绘制层，统一旋转已合成画面。输入、移动和弹道不读取视觉偏转。近战精防默认 260 毫秒。
- [M1–M4 验收记录](../artifacts/reports/melee/gate.md)保留了实测入口与待真人核对内容。G2 仍待审，M5 等 G4 复核。

## 一、GOAL

只改四件事：**砍得到、砍得响、镜头不晃、参数能调**。其余规则保持现状，先由真人试玩确认手感，再谈扩展。

- **砍得到**：把单目标直线判定升级为小扇形扫掠，墙与敌人的容错半径分离，消除贴脸挥空。
- **砍得响**：开启分级、非对称顿帧与输入缓冲，让轻挥、突刺、弹反的打击确认清晰可辨。
- **镜头不晃**：把平移式正弦抖动改为旋转 trauma + 平滑噪声，并把 FOV / 抖动 / 弹反宽容度收进配置。
- **参数能调**：把近战关键数值写进 `corridor-fps` Schema，使 G4 定标优先只改 YAML。

## 二、改什么 / 不改什么

### 改

| # | 改动 | 一句话理由 |
| --- | --- | --- |
| M1 | 近战参数进 Schema | 否则 Phase 3 禁止改 `packages/`、Phase 4.1 又要求优先改 YAML，手感无法定标 |
| M2 | 扇形扫掠判定 + 双半径 + 命中去重池 | 当前是"一条直线只砍最近一个"，与 PDF 的 Hexen 铁拳/Doom 距离补偿结论相反 |
| M3 | 分级非对称顿帧 + 输入缓冲 | 主战术视图当前 `hitstop: false`，轻挥无停顿，弹反只卡敌人不卡自己的规则也缺失 |
| M4 | 旋转 trauma 镜头 + 无障碍配置 | 当前固定频率正弦且含位置平移，正是 PDF 要求避免的抖动方式 |
| M5 | 前排外环等待池与窄廊间距约束（暂缓到 G4 复核后） | 对应 `progress.md` 积压的"前排节奏 / 抓抱负担"待办 |

### 不改（红线）

1. **弹反 260ms 窗口、普通格挡后必须松手重举**：数值与规则已在 PDF 参考区间，不动。
2. **踢击不耗刀耐久、精防后踢开群敌**：已符合 PDF 的 Quick Kick 思路，保留。
3. **前排最多 3 人 + 轮流出手的接触间隔**：方向正确，只在 G4 复核节奏，不重写。
4. **刀耐久、抓抱连按 F、按 E 蹲躲、敌人预警动作**：已成形，无盲测结论前不动。
5. **音效与四层拟音、新武器范式、新特效、新练习页、新模块**：按 `AGENTS.md` 音频红线与路线图冻结范围，一律不做。

---

## 三、现状基线

| 维度 | 当前实现 | 目标 |
| --- | --- | --- |
| 挥刀判定 | `triggerQuickKnife`（`packages/modules/depth-combat/engine/fps-arena-engine.ts:988-1101`）：单目标、距离 2.75/2.95m、横向 ±1.2/0.75m、单条前方射线查箱 | 敌人命中半径 / 撞墙半径分离；±45° 多次扫掠、当次攻击 `HitTargets` 去重；第 2/3 目标伤害递减；刀尖甜蜜点 |
| 顿帧与输入 | `SpectrumRunView.vue:126` 设 `hitstop: false`；`fps-stage-helpers.ts:527-533` 仅强击触发 36–52ms；全局冻结仅发生在 `interaction`（`SpectrumRunView.vue:927-928`） | 轻挥 ~50ms、突刺/打断 ~100ms、弹反只冻结攻击方；只冻结武器动画与受击首帧，粒子/闪白/输入缓冲常速；后摇可取消进格挡 |
| 镜头反馈 | `corridor3d.ts:585-605` 与 `HudView.vue:373-385`：`hitShake²` 但固定频率正弦、含平移 | `trauma` 累积（轻击 +0.2 / 重击 +0.5，1.5/s 衰减，`shake=trauma²`）+ 平滑噪声驱动 Yaw/Pitch/Roll（maxRoll 4.5°），去掉平移分量 |
| 群体调度 | `drill-corridor.ts:219-253`：前排 3 人、接触间隔 850–2050ms + 黄金比节拍 | 增加外环等待池与窄廊间距约束，保留既有轮攻节奏基准 |
| 数据契约 | `packages/schema/corridor-fps.ts:70-123` 只有 `paradigm/range/damage/resType` | 增补 `reach`、`wallReach`、`coneHalfAngleDeg`、`sweepSteps`、`hitstopMs`、`parryWindowMs`、`hitCost`/`missCost`、`pierceFalloff` |

---

## 四、任务卡

沿用路线图格式：**C = Codex（主开发/集成）**，**B = CodeBuddy（测试/数据迁移）**。每张卡独立成批，同一时间同一文件只允许一个执行者修改。

| ID | 任务 | 执行者 | 唯一可写范围 | 验收标准 |
| --- | --- | --- | --- | --- |
| M1 | 近战契约入 Schema | C | `packages/schema/corridor-fps.ts`、`schemas/`、`games/_corridor-fixture/`（仅近战字段） | Zod 编译通过；`pnpm export:schemas -- --check` 通过；夹具字段与现行 TS 数值一致；`packages/schema/combat.ts` 不变 |
| M2 | 扇形扫掠判定 | C | `packages/modules/depth-combat/engine/fps-arena-engine.ts`、`tests/tactical-combat.test.ts`、`tests/fps-run.test.ts` | 覆盖单目标、扇形多目标、伤害递减、掩体遮挡、命中去重、刀耐久归零；原有 310 项单测与三游戏走查不退化 |
| M3 | 分级非对称顿帧 + 输入缓冲 | C | `components/fps/SpectrumRunView.vue`、`components/fps/fps-stage-helpers.ts`、定向测试 | 轻挥/突刺/弹反各自产生分级停顿；停顿中按键在解冻首帧生效；弹反不冻结玩家后续输入；`prefers-reduced-motion` 下自动降级 |
| M4 | 旋转 trauma 镜头与配置 | C | `components/hud/corridor3d.ts`、`components/hud/HudView.vue`、配置对象 | 位移分量归零、Roll ≤4.5°；FOV / 抖动强度 / 弹反宽容度集中可调；`test:e2e:spectrum` 与禁用 WebGL 代表帧通过 |
| M5 | 外环等待池与间距约束（G4 后） | C | `packages/modules/depth-combat/engine/drill-corridor.ts`、`tests/corridor-movement.test.ts` | 不穿墙、不穿箱、前排上限与既有接触间隔不退化；窄廊不再出现纸片重叠同步出刀 |

**顺序**：M1 → M2 → M3 → M4 全部在 Phase 3 压测前完成（Phase 3 期间 `packages/` 零改动）；M5 等 G4 试玩反馈后再决定是否实施。

---

## 五、人工闸门（仅试玩，不读文档）

| 闸门 | 时机 | 直达入口 | 只需靠玩回答的问题（≤3） |
| --- | --- | --- | --- |
| A · 近战手感 | M1–M3 完成后、Phase 3 前 | Spectrum 战斗沙盒 + 四房型 | 1. 贴脸挥空是否明显减少？<br>2. 不靠提示框，能否分辨轻挥、突刺、弹反各自是否打中？<br>3. 三敌围攻时，有没有哪一次出刀让你完全来不及反应？ |
| B · 镜头与节奏 | M4 完成后（M5 视情况） | 同一入口，连打三战 + 扑抓脱困 | 1. 贴身连打是否比上一版更不晕？<br>2. 抓抱连按 F 的负担是否可接受？<br>3. 前排敌人出手节奏是否还像"轮流出招"而不是一起扑上来？ |

由闸门 A 的试玩结果决定是否冻结 Schema 与是否进入 Phase 3，不要求用户阅读 Schema 字段或门禁数字。若 A 未通过，只回退调整 M2/M3，不扩改武器、特效或练习页。

---

## 六、验证与风险

**任务期**：只跑改动相关单测与 `pnpm typecheck`。
**阶段收口**：

```powershell
pnpm validate -- --all --strict && pnpm export:schemas -- --check && pnpm graph -- --all --check && pnpm typecheck && pnpm lint && pnpm test && pnpm test:walkthrough -- --all
```

涉及界面时再加 `pnpm build && pnpm test:e2e -- --production` 与 `pnpm test:e2e:spectrum`。

| 风险 | 征兆 | 应对 |
| --- | --- | --- |
| 扇形扫掠过强 | 一刀清掉前排、刀耐久失去约束 | 第 2/3 目标伤害递减；一次挥砍只扣一次耐久；回归现有刀耐久与断刀用例 |
| 顿帧过量 | 连锁命中把画面卡成幻灯片 | 只分层冻结武器动画与受击首帧；轻击上限 50ms；`reduced-motion` 下归零 |
| FOV / 补偿联动破坏准星 | 举枪落点与近战容差互相矛盾 | 补偿射程仅作用于近战判定，不介入 `fps-ballistics.ts` 的单弹逆投影 |
| 人工闸门不通过 | 试玩仍觉得挥空或眩晕 | 同任务失败两轮即停止扩改，记录问题交由人工在闸门上定夺，不放宽断言换通过 |

---

## 七、参考依据

- PDF 核心论点：距离补偿与双半径（Hexen / Doom）、非对称顿帧与旋转 trauma（SSBU / ULTRAKILL / Sekiro）、弹反窗口绑定接触帧、AI 令牌/槽位与窄廊防重叠、精灵正交/PPM/锚点 QA、无障碍参数前置、战斗沙盒盲测纪律。
- 项目红线：`AGENTS.md`（音频投入优先级、分层隔离、门禁、Git 规范）、`docs/corridor-fps-roadmap.md`（Phase 3 禁止改 `packages/`、G1–G4 人工闸门）、`docs/spectrum-combat-plan.md`（一假设一控制变量的真人验证协议）。
