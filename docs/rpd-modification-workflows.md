# RPD 关卡修改工作流程案例集

面向 `games/rpd-prologue`（浣熊市警局 1F · 12 房间 / 11 道路 / 82 Ink 节点 / 5 机关预设 / `strictAssets: true`）。
目标：按案例逐步操作即可完成常见修改，每步都带**可对照的验证结果**。按改动风险从低到高排列，建议从案例 A 练起。

---

## 通用约定（先看，案例里不再重复）

### 1. 每次操作前设定目标游戏

```powershell
$env:GAME='rpd-prologue'      # PowerShell；Git Bash 用 export GAME=rpd-prologue
```

### 2. 三步验证闭环（每个案例最后都跑）

```powershell
# 第一步：单游戏快测（改完立刻跑）
pnpm validate -- --strict          # 结构 / 跨文件引用 / Ink 编译
pnpm graph -- --check              # 可达性与死锁
pnpm test:walkthrough              # 无头通关

# 第二步：分段快测（只跑受影响段落，省时间）
pnpm test:walkthrough -- --segment seg_east_wing_1f   # 东翼
pnpm test:walkthrough -- --segment seg_west_wing_1f   # 西翼（含暗房）

# 第三步：提交前全量门禁（AGENTS.md 硬性要求）
pnpm validate -- --all --strict && pnpm export:schemas -- --check && pnpm graph -- --all --check && pnpm typecheck && pnpm lint && pnpm test && pnpm test:walkthrough -- --all

# 涉及界面 / 主题 / 剧情闭环时，补跑：
pnpm build && pnpm test:e2e -- --production
```

> 只有改了 `packages/schema/` 才把 `export:schemas -- --check` 换成 `pnpm export:schemas`（更新导出）。RPD 常规内容修改不动 schema。

### 3. 验证结果基准（人工对照用）

| 命令 | 未修改时的 PASS 输出 |
| --- | --- |
| `validate -- --strict` | `PASS validate [rpd-prologue]: 12 locations, 11 roads, 82 Ink knots` |
| `graph -- --check` | `PASS graph [rpd-prologue]: 12/12 rooms reachable, 9/9 items obtainable, 1/1 quests completable` |
| `test:walkthrough` | `PASS walkthrough [rpd-prologue]: 83 steps completed (main:54, seg_east_wing_1f:11, seg_west_wing_1f:18)` |

**数字变化预期**：加道具 → `items` 分母 +1；加通关步骤 → `steps` 数 +1；加房间/道路/knot → 对应计数 +1。数字不变却改了内容，说明改动没生效；数字异常跳动，说明漏改或误删。

### 4. 三条红线（任何修改都不得破）

- Ink knot 一律 `-> DONE`，禁 `-> END`；写状态先于演出标签。
- 一次性热点开头写 `{ has_flag("event.xxx"): ... -> DONE }` 防重复。
- 音频冻结：氛围/惊悚/节奏只用视觉、光影、文本，不新增任何音频功能。

---

## 案例 A：校准热点位置（低风险）

**场景**：暗房"显影水槽"光点偏离水槽，需校准。
**涉及文件**：仅 `region.yaml`（由工作台写回，保留注释）。

**步骤**
1. 保持开发服运行，另开终端执行 `pnpm workbench`，浏览器打开 `http://127.0.0.1:5174/`。
2. 顶部下拉选 `rpd-prologue`，左侧房间列表点「1F 暗房安全屋」。
3. 舞台中拖动 `p_spot_dark_sink` 光点到水槽位置（按住 `Shift` 吸附整数坐标）。
4. 右侧确认 `text / hint / pin` 无误，`Ctrl+S` 保存。
5. 点顶部「试玩当前房间」跳回游戏，肉眼确认落点。

**验证结果与通过标准**

| 验证 | 预期 |
| --- | --- |
| 保存提示 | `已保存 region.yaml（保留注释 & Zod 校验通过）`，顶部 `● 未保存` 消失 |
| `pnpm validate -- --strict` | `PASS validate [rpd-prologue]: 12 locations, 11 roads, 82 Ink knots`（计数不变） |
| 人工 | 光点落在水槽上；房间完成度（未探索/红/蓝）不受影响 |

**避坑**：工作台只写 `region.yaml`；"试玩"固定打开 5173，若端口被自动改，手动拼 `?debug=1&loc=dark_room_1f`。

---

## 案例 B：改保险柜密码（跨 4 文件一致性）

**场景**：西办公室转盘保险柜密码 `9-15-7` 改为 `7-21-3`。
**涉及文件**：`region.yaml`、`files.yaml`、`ink/west_1f.ink`、`walkthrough.yaml`。

**步骤**
1. 改数据：`region.yaml` 第 80 行 `puzzles.west_safe.answer: 9|15|7` → `7|21|3`。
2. 改玩家线索：`files.yaml` 第 22 行正文「左转至 9 → 右转至 15 → 左转至 7」→ 新密码（**漏改会导致玩家看线索解不开锁**）。
3. 改对白：在 `ink/west_1f.ink` 检查 `rpd_p_act_west_safe_ok` / `_fail` 的正文，若念出密码数字则同步改。
4. 改回归：`walkthrough.yaml` 第 322 行 `puzzleAnswer: 9|15|7` → `7|21|3`（该步 `assert.phase.puzzles_solved: 3` 不动）。

**验证结果与通过标准**

| 验证 | 预期 |
| --- | --- |
| `pnpm validate -- --strict` | `PASS validate ... 82 Ink knots`（无 `INK_UNKNOWN_*`） |
| `pnpm test:walkthrough -- --segment seg_west_wing_1f` | `PASS walkthrough ... seg_west_wing_1f:18`，密码步骤不再失败 |
| 人工（F9） | 新密码开保险柜得皮革腰包；旧密码走失败分支且可重试 |

**避坑**：这是最典型的"改一处漏三处"。**线索文本与回归脚本永远跟着数据一起改**。

---

## 案例 C：新增一次性拾取道具（内容扩展模板）

**场景**：暗房新增道具"显影夹"，拾取一次后入包，不可重复。
**涉及文件**：`items.yaml`、`region.yaml`（flags + 热点）、`ink/west_1f.ink`、`walkthrough.yaml`，另加一张图标。

**步骤**
1. 定 ID：`darkroom_tweezers`（下划线命名，全程引用不改名）。
2. 加道具：`items.yaml` 增条目 `name / description / icon: img/icons/darkroom_tweezers.webp / category: tools / kind: tool / acquireMode: modal`。
3. 放图标：`public/img/icons/` 下放 ≥64×64、≤128KB 的 WebP/PNG（strictAssets 下极简 SVG 会被拒）。
4. 赋初值：`region.yaml` 的 `flags` 段（约第 108 行起，已有 `status.hp: 100`、`event.marvin_knife: false`）加 `event.tweezers_taken: false`。**漏赋初值会报未知旗标**。
5. 加热点：`locations[dark_room_1f].hotspots[]`（约第 886 行起）增加一条：
```yaml
      - id: p_spot_tweezers
        text: 显影夹
        hint: 暗房工作台上夹取相纸的镊子
        kind: inspect
        action: rpd_p_act_tweezers
        when:
          not:
            flag: event.tweezers_taken
        pin: [72, 70]
```
6. 写 knot（追加到 `ink/west_1f.ink`，文件头已声明全部 `EXTERNAL`，无需再加）：
```ink
=== rpd_p_act_tweezers ===
{ has_flag("event.tweezers_taken"):
    # speaker: claire
    显影夹已经拿过了。
    -> DONE
}
~ set_flag("event.tweezers_taken", true)
~ add_item("darkroom_tweezers", 1)
# flash: amber
# speaker: claire
找到了显影夹。
-> DONE
```
7. 补回归：`walkthrough.yaml` 暗房阶段加一步 `hotspot: p_spot_tweezers`，`assert` 写 `items.darkroom_tweezers: 1`、`flags.event.tweezers_taken: true`。

**验证结果与通过标准**

| 验证 | 预期 |
| --- | --- |
| `pnpm validate -- --strict --strict-assets` | `PASS validate ... 12 locations, 11 roads, 83 Ink knots`（knot +1，图标无 `STRICT_ICON_PLACEHOLDER`） |
| `pnpm graph -- --check` | `... 10/10 items obtainable ...`（道具分母 +1） |
| `pnpm test:walkthrough -- --segment seg_west_wing_1f` | 分段步数 +1，`PASS` |
| 人工 | 拾取一次入包，重复点只播"已拿过"不发奖 |

**避坑**：先写状态后播演出；`flags` 初值和 `walkthrough` 断言缺一不可。

---

## 案例 D：加"入房演出"并新增检查点（剧情闭环）

**场景**：给作战室加首次进入的环境演出，并加 checkpoint 便于 F9 直达。
**涉及文件**：`region.yaml`（`onEnter`）、`ink/*.ink`（knot）、`walkthrough.yaml`（checkpoint）。

**步骤**
1. 确认 `region.yaml -> locations[operations_room].onEnter` 指向 `rpd_p_enter_operations`（已有则复用）。
2. 在对应分片写 knot：开头用 `{ has_flag("enter.operations_seen"): ... -> DONE }` 守卫，正文写演出，先 `set_flag("enter.operations_seen", true)` 再 `# speaker/# flash`，末尾 `-> DONE`。
3. 若用了新旗标 `enter.operations_seen`，在 `region.yaml -> flags` 赋初值 `false`。
4. 在 `walkthrough.yaml` 进入作战室那一步加 `checkpoint: ops_done`。
5. 跑 `pnpm verify:manual` 拉起环境，按 `F9` →「节点/房间跳转」查看新 checkpoint。

**验证结果与通过标准**

| 验证 | 预期 |
| --- | --- |
| `pnpm validate -- --strict` | `PASS`，无 `INK_UNKNOWN_*`、无 `INK_FORBIDDEN_END` |
| `pnpm test:walkthrough` | `PASS walkthrough ... steps completed (+1 若有新步骤)` |
| `pnpm build && pnpm test:e2e -- --production` | E2E 通过（剧情闭环必补） |
| 人工 | 首次进房播演出、重访不播；F9 能直达 `ops_done` |

**避坑**：`onEnter` 节点同样要防重复；新增 checkpoint 后主线步数变化属正常。

---

## 案例 E：替换机关特写图为正式美术（strictAssets）

**场景**：把 `west_safe` 机关特写占位换成正式写实图。
**涉及文件**：`public/img/puzzles/west_safe.jpg`（保持文件名则无需改 YAML）。

**步骤**
1. 导出缺口报告看规格：`$env:GAME='rpd-prologue'; pnpm validate -- --asset-report docs/rpd-prologue-asset-gaps.md`。
2. 按 `docs/art-spec.md` 出图：机关特写 16:9 或 4:3（±0.02）、光栅 ≥480×360（推荐 960×540）、≤512KB（推荐 ≤150KB）、主体居中偏上、底部留暗边放字幕。
3. 覆盖 `public/img/puzzles/west_safe.jpg`（**保持文件名**以免动 `region.yaml -> puzzles.west_safe.image`）。
4. 若换了文件名，同步改该 `image` 字段。

**验证结果与通过标准**

| 验证 | 预期 |
| --- | --- |
| `pnpm validate -- --strict --strict-assets` | `PASS`，无 `ASSET_*` / `STRICT_PUZZLE_PLACEHOLDER` |
| 人工 | 机关弹窗显示正常、字幕条不遮挡主体 |

**避坑**：`strictAssets: true` 常开，别为图省事关掉；机关特写禁 SVG 占位；场景变体图必须与基准图同机位，否则热点 `pin` 漂移。

---

## 案例 F：补一处负面门禁（回归增强）

**场景**：确保"未拿战斗小刀前西侧电箱"真实拦人。
**涉及文件**：`walkthrough.yaml`（加步骤），必要时 `region.yaml -> roads`（补锁）。

**步骤**
1. 在 `walkthrough.yaml` 主线前段（阶段 1 附近）插入：
```yaml
  - label: 负向检查：未取战斗小刀前西侧电箱封锁
    travel: reception_1f
    expectBlocked: true
    assert:
      flags:
        event.marvin_rescued: false
      routeBlocked: [main_hall_1f, reception_1f]
```
2. 该路（`region.yaml -> roads`，第 980 行 `road_hall_west`）已配置 `default: locked` + `when: unlock.west_shutter` + `lockBadge` + `message`；若目标锁未配，照此补齐。
3. 跑 `test:walkthrough` 确认"期望被拦"成立。

**验证结果与通过标准**

| 验证 | 预期 |
| --- | --- |
| `pnpm graph -- --check` | `PASS ... 12/12 rooms reachable ...`（补锁后仍无不可达） |
| `pnpm test:walkthrough` | `PASS ... steps completed (+1)`，`expectBlocked` 步骤通过 |
| 人工 | 缺小刀时点西侧电箱被拦并给出提示 |

**避坑**：负面断言失败通常不是脚本错，而是数据侧锁没真正生效；`graph -- --check` 是防止"补锁又造成不可达"的安全网。

---

## 收尾：本地原子提交

按职责拆分，一次改动一个提交，中文说明写清三件事：

```text
本批做什么：<例如 将西办公室保险柜密码改为 7-21-3 并同步线索与通关脚本>
为什么单独成批：<例如 与热点校准无关，独立成批便于回溯>
怎么验证没坏：<例如 validate/graph/test:walkthrough 三合一 PASS，F9 人工验证新旧密码分支>
```

未经要求不推送远程。
