# 《封锁异域》背包构筑与生存试算验收单

## GOAL

把[物品设计研究](../../../docs/backpack-battles-design.md)转为可复跑的五房对照，衡量材料去向、配件朝向、补给占格和下一房可用资源。沿用正式物品、整备、战斗与结算。只生成研究资料和本地报告，未改游戏、正式数值或玩家档案。

## DONE

- [参考 JSON](../../../docs/data/backpack-battles-1.1.10.json)覆盖 25 件代表物品、5 条配方。用版本页核对参数，另列格形与规则出处。参考 ID 仅用于解释设计问题。
- [场景 JSON](../../../tools/balance/backpack/pilot.json)经 `pnpm balance -- --backpack` 两轮复跑。每轮 168 局，149 局撤离、19 局阵亡、0 超时。搜索 120 局、入选方案复核 24 局、指定朝向固定复测 24 局。共用种子和操作脚本，不据此估算真人胜率。
- [对账](../../../tools/balance/backpack/audit.ts)覆盖 822 个房间，864 次射击与 864 支弹药净耗一致。首房后合成 492 次、修理 466 次。绿草使用 86 份，实补 3010 HP。345 次上弦中完成 310 次、取消 35 次。
- [逐房分析与界面步骤](../../../docs/backpack-trial.md)记录种子 9、42 的反例。持续朝弩相比错位，搜索和固定复测共 12 对弩手的中庭第二箭均提前 550 毫秒，7 对多射出有效第三箭。争格在中庭 12 对中均发生。没有通过全部条件的通用搭配。
- 留弹案例在搜索中锁定仅中庭朝弩。复核种子 42、123、301 的弩手对照只射出一箭，转正后射出两箭，五房累计受伤分别从 4 增至 27、30、30。缺测不填零，约束照常检查，候选被否决，未递补。
- 单独复跑材料 17、朝向 9、争格 17、留弹 42，共 10 条五房记录逐项匹配批量结果。自定义快照重放与默认配置一致。拒绝未声明案例、错误首房、未指定案例的复跑、混用目录和数值候选。
- 现有 `pnpm balance` 另跑 168 局，原明细、报告、目录的 SHA-256 均与接入前相同。使用 [AttacheCaseBoard](../../../packages/shared/case/engine/case-board.ts)、[FieldKit](../../../packages/modules/depth-combat/engine/field-kit.ts)、[FpsRunController](../../../packages/modules/depth-combat/engine/fps-run.ts)、`startArena`、[FpsArenaEngine](../../../packages/modules/depth-combat/engine/fps-arena-engine.ts) 和[撤离结算](../../../packages/modules/depth-combat/components/fps/spectrum-profile.ts)，没有平行实现。
- 项目 Node 22.17.1、pnpm 10.33.2。严格数据校验、9 份 Schema 同步、全地图检查、类型、Lint、432 项单测、3 条走查共 168 步通过。数值相关单测 25 项。Lint 原有 4 条警告位于 `tools/combat-lab/gun-range-scene.ts` 与 `tools/experiments/a4-balance.ts`。本批无界面、样式和剧情改动，未运行生产构建或 E2E。

运行命令会在本目录生成以下本地文件。两轮 SHA-256 均相同。

| 本地产物 | SHA-256 |
| --- | --- |
| `details.json` | `9954010FB3DC1F56244126AAC7413BC2B60095152345CD9CC1DAB94490C01473` |
| `report.md` | `F19EBB3733BFE2E22D1156D6B54166214BADED211801791483DC00A07679EDEE` |
| `experiment.json` | `66A678B8665324F994F398BC15EE29FC40551E18B23B95E9F047C0521BE74E24` |

## TODO

真人检查配件指向、切刀时机、争格与留弹的可读性。脚本只测有限方案和理想瞄准条件。正式调整需另行确认。P2R 待真人放行，P3 和第 6–10 房未启动。
