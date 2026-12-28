# 《封锁异域》数值设计与自动平衡

给定一个目标、一个可调参数和几条不能变差的指标，工具会读取正式参数、试算候选值，再用另一批种子复核。结论分为保留现值、建议人工复核、暂不改值和仅对照。**正式数值需要另行确认。** 工具没有写回游戏或玩家档案的入口。

## 最短路径

在仓库根目录使用项目指定的 Node 22 和 pnpm 10。无需启动开发服务器。

| 目的 | 命令 |
| --- | --- |
| 看物品、配方、武器和敌人 | `pnpm balance -- --catalog` |
| 估算两击击杀与两箭破盾的不同条件 | `pnpm balance -- --target shield_guard --hits 2` |
| 运行原有数值试点 | `pnpm balance` |
| [比较制矢、修理、配件朝向和补给占格](backpack-trial.md) | `pnpm balance -- --backpack` |
| 单独比较首房破甲盒 | `pnpm balance -- --case box` |
| 单独观察简易弩或盾卫 | `pnpm balance -- --case crossbow` 或 `pnpm balance -- --case shield` |
| P3 五房三打法与首房五路对账 | `pnpm balance -- --config tools/balance/p3-matrix.json` |
| 序章真实继承 + 4×4 有限背包五房对照 | `pnpm balance -- --config tools/balance/p2r-prologue-compare.json` |
| P3 十房深层与一阶养成压测 | `pnpm balance -- --config tools/balance/p3-deep.json` |
| 复跑一局现值（五房 / 序章 / 十房） | `pnpm balance -- --replay 17/crossbow/trade/fixed`、`17/pistol_hybrid/trade/refill/prologue` 或 `17/pistol_hybrid/trade/refill/d10` |
| 对照原盒与 3 支装 | `pnpm balance -- --case box --replay 9/crossbow/trade/fixed --value 3` |

[试算报告](../artifacts/reports/roguelite-balance/report.md)先列出结论与代价，再按首房选择、打法和补给策略拆开。旁边的 [数值目录](../artifacts/reports/roguelite-balance/catalog.md)标明来源。[明细](../artifacts/reports/roguelite-balance/details.json)包含本次参数、种子、现值试验和候选试验。生成文件在本机保存。初次拉取后执行上表命令即可生成。

单案例写入 `case-<id>/`，自定义配置写入 `custom/`，带候选值复跑时 [逐房记录](../artifacts/reports/roguelite-balance/replay/report.md)和 `replay/trial.json` 同时保留原值与候选。重复执行会更新相同目录的报告。

## 先估初值，再看实战

简易弩基础伤害为 56。装破甲矢后，按引擎取整为 68，正面护盾生效时一次最多削盾 170。若目标是假设的“两箭破盾”，同一把弩对应的满盾区间是 171–340。若保留盾卫的 110 点盾，反推简易弩基础伤害范围是 18–35。

这些范围假设连续命中躯干，期间没有回盾、倒地、配件或其他状态干扰。工具调用引擎的两次取整，另算等额扣血的整数区间。护盾吸收量、对生命的伤害和面板伤害分开记录。改变弩伤害还会影响其他敌人，每个候选都要回到五房路线检查。

## 加一个同类案例

复制 [pilot.json](../tools/balance/pilot.json)，或把下例保存为 `my-cases.json`，运行 `pnpm balance -- --config my-cases.json`。目标和允许变化量都是试验假设。下例给盾卫增加一条“任何配对样本都不能多受伤”的限制，便于观察复核否决。

```json
{
  "search": [17, 8, 9],
  "verify": [42, 91, 106],
  "strategies": ["crossbow", "melee"],
  "supplies": ["fixed", "refill"],
  "studies": [{
    "id": "strict-shield",
    "label": "两箭破盾且累计受伤不增加",
    "parameter": { "kind": "enemy", "id": "shield_guard", "field": "maxShield" },
    "choices": ["trade"],
    "values": "breakpoint",
    "goal": { "metric": "breakHits", "range": [2, 2] },
    "guards": [{ "metric": "damage", "direction": "increase", "tolerance": 0 }]
  }]
}
```

每个案例只改一个参数。多个案例都和正式值比较，互相不叠加。配置由[外部工具](../tools/balance/config.ts)校验。

| 字段 | 填法 |
| --- | --- |
| `parameter` | `box` 只改首房破甲盒数量。`shop_price` 可改 `shop_survival_kit`、`shop_piercer_bolts` 或 `shop_pistol_ammo` 的黑市要价。武器用 `weapon`，可试木弓、简易弩和银鹰手枪（`sls_pistol`）的 `damage`、弩与手枪的 `reloadTime`（秒）。敌人用 `enemy`，可试当前路线已有敌人的 `maxHp`、`maxShield`、`speed`、`damage`、`windupScale` 或 `restMs`（候选值先写入未缩放基础模板，再经正式 `scaleEnemyForDepth` 按深层倍率缩放，如第 10 房铁幕基础盾 `120 / 160` 实算为 `146 / 195`） |
| `values` | 数组如 `[2,3]`，或等距范围如 `{"from":30,"to":40,"step":2}`。自动带上现值。每个案例最多 32 个输入值，破甲盒限制在一堆以内 |
| `breakpoint` | 仅用于简易弩基础伤害或盾卫护盾，配合 `breakHits` 和单一整数目标。在可行区间里找离现值最近的边界，连同相邻值试算。目标箭数不超过单堆上限 |
| `choices` | 案例默认只比较 `trade`，试验顶层默认运行 `direct`、`trade`、`keep`，也可显式加入 `direct_bundle`（直拿木条束+弦绳）和 `trade_kit`（军用盘换求生修补捆） |
| `start`、`finiteCarry`、`depth`、`meta` | 顶层可选 `start`（默认 `standard` 白手起步，设 `prologue` 时先跑完四场真实 `FpsPrologue` 战斗继承剩余武器弹药进第 1 房）、`finiteCarry`（设 `true` 时启用正式 `4×4` 16 格携行主背包与价值优先级取舍）、`depth`（默认 `5`，设 `10` 时第 5 房自动 `continueDeeper()` 进入第 6–10 房深层结算）与 `meta`（注入 `packTier` / `barterTier` / `bladeTier` / `safePocketTier` 局外养成档位） |
| `goal` | 一个主指标和闭区间。省略时只展示差异 |
| `guards` | `increase` 限制增加量，`decrease` 限制减少量。相对同一条件下的现值逐局检查，单位与指标一致 |

指标包括剩余破甲矢 `unused`、破甲矢净耗 `spent`、9mm 枪弹净耗 `pistolSpent`、黑市未找零差额 `forfeited`、累计受伤 `damage`、第三房首次破盾时间 `breakMs` 与命中数 `breakHits`、中庭简易弩前两箭间隔 `followupMs`、第三房清场时间 `courtyardMs`、累计战斗时间 `elapsedMs`、带出估值 `value`、配给增量 `points`、撤离生命 `hp`、简易小刀战斗耐久消耗 `wear` 和应急补给次数 `emergency`。时间指标单位为毫秒。未射出第二箭时间隔留空。

敌人压力可看全程对玩家起手次数 `attacks` 和第 3 房首次对玩家起手时间 `courtyardThreatMs`。复跑按每个敌人记录首次起手时间、动作前摇和次数。起手前的等待、接近和受控时间都计算在内，打箱另记。走廊动作的实际前摇使用 `windupScale`。例如种子 17 的固定补给弓弩换盒组，感染者首次攻击的倍率从 1.08 试到 1.2，前摇由 605 毫秒变为 672 毫秒。

### 怎样判定

- 每个阶段至少要有两个不同种子产生有效配对。搜索和复核种子不能重复。更换打法或补给策略不会增加独立种子数。
- 未触发被测内容的样本保留作对照。例如全程近战时，弩从未上弦，这一局不参与上弦时间目标的计算。未发生的破盾、未撤离时的剩余资源等记为缺失。超时、原能撤离改为阵亡、丢失原有观测，都会阻止推荐。
- 对每个有效样本取目标值与目标区间的距离。全部达标且通过所有约束后，优先保留现值，否则选择改动最小的合格候选。不同打法收益方向冲突时展示取舍。
- 搜索结束才用复核种子测试入选值。复核不通过或看不到相对优势时暂不改值。若根据复核结果修改了目标，下一轮应另留未参与筛选的种子。
- 一轮搜索只覆盖配置内的候选。若要取消换盒相比直接拿 1 支的数量优势，只试 2、3、4 支一定无法做到。此时要重新审视目标或参数范围。

## 复现条件与边界

复跑键依次为种子、打法、首房选择和第二房补给，例如 `9/crossbow/trade/fixed`。使用无升级新档的副本，保留初始占用仓位。固定走机工整备间、封锁中庭、高压突围廊、维修旁道和第 5 房安全撤离。

- 首房直拿破甲矢和铁片（`direct`）、拿盘和铁片后用盘易物（`trade`）、留盘撤离（`keep`）。实际扣盘、溢价、未找零和第二张盘来源都可查。
- 第二房都造弩。`fixed` 制普通弩矢，不追加破甲矢。`refill` 有 1 支时用木条束和铁片补制破甲矢，缺矢时制普通矢并在清场后用第二张盘买盒。其余房后固定休整。持有物会改变后续选项，明细保留当时的奖励和商店。
- `crossbow` 首房用木弓，第二房用刀，第三房起先用弩，贴身或本房起始弹种耗尽时切刀。玩家射完破甲矢后可以按 R 换装普通矢，固定试算保留原有切刀策略。`melee` 全程近战。两组都走共用格挡、踢击、消耗和修理。远程采用朝向正确且箱体无遮挡时的固定躯干命中输入，未模拟玩家鼠标精度和屏幕像素级遮挡。引擎以 60 Hz 运行，策略以 20 Hz 决策，单房上限 150 秒模拟步长。
- 战斗由 `FpsRunController.startCombat → startArena → FpsArenaEngine.step → completeCombat` 结算。库存用 `AttacheCaseBoard` 和 `FieldKit` 的共用操作。战斗前后分别记录装备盘和储存区，已装弹药只计一次，战后奖励另算。撤离调用 `planExtractionSettlement`，不写存档。
- 脚本只检验指定打法。P2R 的最后一份材料、压迫感和留盘价值仍由真人判断。P3 全面平衡压测及第 6–10 房扩展等真人放行。首版覆盖的试算参数见上表，目录能查到的其他内容不代表已经有对应打法。
