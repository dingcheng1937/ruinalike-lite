# 一页验收单：独立评审三项定向修正与序章继承对照（p2r-review-fixes）

## 1. 目标与边界

针对 `83ebbd0` 独立评审结论，在**不扩充关卡、不新增教程、不修改任何正式武器/敌人/掉落/黑市价格数值**的前提下，一次完成三项核心修正并合流为单一可玩版本：

1. **P0 深层护盾试算错误修复 + 真实序章继承快照对照**（暂缓进入 P3 正式调参）；
2. **P1 近战阶段 1 群战对照（`?drill=crowd`）与正式五房主线合流**（保留正式版持枪 `V` 快击，零收刀/切刀额外负担）；
3. **P1 有限携行空间（`4×4 = 16` 格）与合成去繁琐**（溢出/丢弃入地面暂存，出发永久舍弃；材料齐备跨区直接合成，消除挪动贴边负担）。

---

## 2. 复用链与关键改动

| 模块 | 复用入口与改动点 | 隔离与不变项 |
| --- | --- | --- |
| **P0 平衡试算器** | `packages/modules/depth-combat/engine/fps-run.ts` 导出正式 `scaleEnemyForDepth`；`tools/balance/trial.ts` 先对未缩放基础模板注入候选属性再调用 `scaleEnemyForDepth`（第 5 房 `depthTier=0` 铁幕盾 `120 / 160`，第 10 房 `depthTier=1` 乘 `×1.22` 得 **`146 / 195`**）；新增 `simulatePrologueCarryover` 跑完四场真实 `FpsPrologue` 战斗带入第 1 房（`start: 'prologue'` + `finiteCarry: true`，配置见 `tools/balance/p2r-prologue-compare.json`）。 | 原 336 局五房基线（`pnpm balance`）与 168 局背包试点（`pnpm balance -- --backpack`）输出零漂移；正式表未改一字。 |
| **P1 近战阶段 1 & 主线合流** | `drill-corridor.ts` 将布尔 `meleeTrial` 解耦为 `MeleeFeatureFlags`；新增 `?drill=crowd`（`&enemies=6`、`&loadout=full`）4/6 人群战与初期 36 耐久小刀 + 4 发手枪稀缺配装，验证纯小刀耐久断裂 vs **持枪按 `V` 快击开线 → 侧移爆头后排**；修正双排群敌仅在侧移开线期保持后排纵深，避免挤占已打开射界；正式五房 `extraction` 默认启用 `EXTRACTION_MELEE_FLAGS`（`manualHolsterOnly: false`）。 | `?drill=duel` 与 `?drill=combo` 保持 `V` 收刀出拳试验；`?classic=1` P1 纯近战三战保持 `NO_MELEE_FLAGS`（种子 17 实测仍为 **`100 / 100 / 81 HP`**）。 |
| **P1 有限携行 & 直接合成** | `equipSurvivalStarterKit` 开启单页 `4×4`（16 格）主背包上限（连同 12 格装备栏共 28 格）与 `directCraft = true`；序章四场继承物资（手枪、弩、弓、小刀、激光瞄具及剩余弹药/草药）100% 装入第 0 页（0 溢出）；第 2–5 房超出 16 格的战利品或点击「丢到地面」进入 `kit-ground-tray`，**不参与黑市抵扣与撤离估值，出发时永久清空**；材料未锁定时可跨装备栏/主背包/地面一键合成，保留铁片修刀 vs 制破甲矢等机会成本提示。 | `?classic=1` 与 `?kit` 独立整备保留 `7×4` 多页储存与贴边合成；装备栏配件星标连线与包内加成摆放玩法完整保留。 |

---

## 3. 验证依据（全门禁实跑结果）

- **静态校验 / Schema / 谜题图 / 类型 / Lint**：
  `pnpm validate -- --all --strict && pnpm export:schemas -- --check && pnpm graph -- --all --check && pnpm typecheck && pnpm lint` → **全部通过**（`0 errors`，维持基线 `4 warnings`、0 新增警告，9 份 Schema 同步）。
- **全量单测与无头走查**：
  `node --experimental-strip-types --test --test-concurrency=1 "tests/*.test.ts" && pnpm test:walkthrough -- --all` → **488 / 488 单测通过（0 失败）**，3 游戏 **168 步走查通过**。
- **自动平衡试算矩阵**：
  - `pnpm balance`（168 局五房基线）+ `pnpm balance -- --backpack`（168 局背包对账）：**全部通过，历史结果零漂移**；
  - `pnpm balance -- --config tools/balance/p2r-prologue-compare.json`（序章继承 + `4×4` 有限背包）：**270 局完成**（验证首局第 1 房已持枪弩弓刀、第 2 房里程碑仅补 `+4` 发 9mm 弹药并在有限空间下触发取舍）；
  - `pnpm balance -- --config tools/balance/p3-deep.json`（修复 `scaleEnemyForDepth` 后的十房深层）：**216 局完成**。
- **双生产构建与浏览器 E2E 回归**：
  - `pnpm build:spectrum && pnpm build`：**通过**；
  - `pnpm test:e2e:spectrum -- --production`（含序章四战交接、五房造弩/有限背包撤离、局外仓取存、经典箱体拖放、中心瞄准、水墨练习）：**通过**；
  - `node --experimental-strip-types tests/e2e/spectrum-melee.mjs`（含单挑、三敌、`?drill=crowd` 持枪 `V` 快击开线点杀投斧手、演武场及种子 17 纯近战三战 **`100 / 100 / 81 HP`**）：**通过**；
  - `pnpm test:e2e -- --production`（`rpd-prologue` 12 房 16 幕跨游戏回归）：**通过**。

---

## 4. 真人试玩入口与三项核心判断（人工闸门 A）

1. **新档序章 → 正式五房搜打撤（含近战开线、`4×4` 有限背包与免贴边直合）**：`http://127.0.0.1:5176/?seed=17`
2. **四敌 / 六敌群战压力与初期 36 耐久小刀对照（持枪按 `V` 快击开线）**：`http://127.0.0.1:5176/?drill=crowd`（六敌：`http://127.0.0.1:5176/?drill=crowd&enemies=6`）

**待真人试玩确认的三项判断**：
- **战斗中是否主动改变打法**：群敌逼近时，是否自然使用持枪 `V` 轻刺开线或空格精防反踢来争取侧移射击后排的窗口，而非纯站桩拼刀或盲射；
- **整备时是否真舍不得放弃某件物品**：在 `4×4`（16 格）携行上限下，面对地面溢出的高标价战利品与保命草药/弹药/修刀铁片，是否产生真实的取舍纠结；
- **失败或撤离后是否想再玩一局**：序章继承与五房节奏是否紧凑顺畅，确认放行后再进入阶段 2B（P3 正式数值调优）。
