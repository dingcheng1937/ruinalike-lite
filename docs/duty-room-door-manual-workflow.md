# 《值班室的门》手动复现操作文档

本文指导你从零手动复现一个最小可验证小游戏：《值班室的门》。它只使用 YAML + Ink，使用脚手架占位图，不加入战斗、资源或音频功能，用来验证本仓库“内容编写 → 静态校验 → 依赖图 → 无头通关 → 全量门禁”的完整工作流。

> 本文档是操作手册，不是 `walkthrough.md` 交付报告。文中的命令与配置只用于开发复现；若另需交付截图报告，请按项目约定单独制作，遵守该报告的书写限制。

---

## 0. 目标与验收标准

手动完成后应满足：

- 3 个房间：值班室、档案间、走廊。
- 1 份档案：值班档案，里面写有一条门闩线索。
- 1 道门：值班室 → 档案间，初始锁闭；读到档案后才能打开。
- 1 条回程捷径：档案间 → 值班室，开门后可从档案间掀开检修板打通。
- 没线索时门打不开；找到线索后能开门并走捷径返回。
- 重复阅读档案不重复发奖励；重复走捷径不重复计数。
- 全部使用脚手架生成的占位 SVG，未启用任何模块，无音频、无战斗、无资源系统。
- 通过单游戏三合一门禁、全量门禁和生产构建。

---

## 1. 准备工作

在仓库根目录打开 PowerShell，确认环境：

```powershell
git status --short
pnpm --version
node --version
```

本仓库要求 Node `>=22.14.0 <23`、pnpm `10.33.2`。工作区应是干净的，或至少没有 `games/duty-room-door/` 目录。

后续所有命令默认都在仓库根目录执行。

---

## 2. 第一步：用脚手架生成骨架

运行：

```powershell
pnpm create-game duty-room-door --title "值班室的门" --theme noir --rooms 3
```

预期输出类似：

```text
PASS create-game [duty-room-door]: 13 files, 3 locations, 2 roads, 7 Ink knots
```

说明：

- 目录名用连字符：`duty-room-door`。
- 文件内 manifest id 用下划线：`duty_room_door`，脚手架会自动处理。
- 没有传 `--modules`，所以 `game.yaml` 里会是 `modules: []`。
- 此时生成的是通用示例，还不是我们要的“档案线索开门”玩法，接下来要替换内容。

脚手架生成的结构大致是：

```text
games/duty-room-door/
├── game.yaml
├── items.yaml
├── quests.yaml
├── region.yaml
├── story.ink
├── walkthrough.yaml
├── theme.css
└── public/img/
    ├── map.svg
    ├── portrait_hero.svg
    ├── scene_room_1.svg
    ├── scene_room_2.svg
    ├── scene_room_3.svg
    └── icons/key_brass.svg   # 后面会删除，因为不再有钥匙道具
```

---

## 3. 第二步：改写清单与新增档案

### 3.1 `games/duty-room-door/game.yaml`

替换为：

```yaml
id: duty_room_door
title: 值班室的门
subtitle: 3 房间 · 1 档案 · 1 门 · 1 捷径
theme: noir
modules: []
```

`modules: []` 很关键：本项目不需要道具合成、机关面板或 HP 资源，未启用的模块不会进入产物。

### 3.2 `games/duty-room-door/items.yaml`

置空道具表：

```yaml
items: {}
```

### 3.3 `games/duty-room-door/quests.yaml`

保留一个最小任务，用于让无头通关脚本有明确的完成断言：

```yaml
quests:
  duty_escape:
    title: 离开值班室
    description: 读懂门闩线索，打开门，并用近道返回值班室。
    succeededDescription: 门已打开，近道也畅通，夜班巡行闭环完成。
    objectives:
      duty_obj_return:
        description: 打开档案间的近道并返回值班室
        succeededDescription: 近道已打开，值班室与档案间重新连通。
```

### 3.4 新建 `games/duty-room-door/files.yaml`

脚手架不会生成这个文件，需要手动新建。档案属于空间/内容数据，按项目约定放在 `files.yaml`，文字归 Ink 指的是对白与分支，档案正文属于文件数据。

初始线索先写成“红色标签”，后面再演示改线索：

```yaml
files:
  file_duty_log:
    title: 值班档案
    subtitle: 门闩旁的封条备忘
    category: clue
    acquireMode: modal
    locationHint: 值班室桌面
    pages:
      - heading: 门闩说明
        body: 封条上写着：红色标签朝上时，拨开门闩即可开门。
```

## 4. 第三步：写地图 `region.yaml`

把 `games/duty-room-door/region.yaml` 完整替换为：

```yaml
startLocation: duty_room
onStart: duty_init
map:
  size: [1152, 864]
  image: img/map.svg
  initialZoom: 0.72
  minZoom: 0.55
  maxZoom: 1.4
speakers:
  hero:
    name: 探索者
    portrait: img/portrait_hero.svg
hud:
  areaLabel: 值班室的门
  badge:
    default: 值班中
    alertFlag: unlock.duty_gate
    alertLabel: 门已开启
flags:
  visited.duty_room: true
  visited.duty_archive: false
  visited.duty_corridor: false
  event.duty_file_read: false
  phase.duty_file_reads: 0
  unlock.duty_gate: false
  world.reveal_archive: false
  unlock.duty_shortcut: false
  phase.duty_shortcuts: 0
locations:
  - id: duty_room
    name: 值班室
    sceneImage: img/scene_room_1.svg
    pos: [180, 430]
    visitedFlag: visited.duty_room
    digest:
      default: 桌上压着一份值班档案，门闩旁贴着封条。
      revisit: 档案还在原处，门后的世界已经不必再猜。
    hotspots:
      - id: duty_spot_file
        text: 桌上的值班档案
        hint: 反复阅读也不会重复收录
        kind: inspect
        action: duty_act_read_file
        repeatable: true
        pin: [32, 58]
      - id: duty_spot_gate
        text: 通往档案间的门
        hint: 先读档案找门闩线索
        kind: exit
        exitTo: duty_archive
        action: duty_act_gate
        pin: [78, 50]
  - id: duty_archive
    name: 档案间
    sceneImage: img/scene_room_2.svg
    pos: [576, 320]
    visitedFlag: visited.duty_archive
    mapVisibleWhen:
      flag: world.reveal_archive
    digest:
      default: 档案架后有一块检修板，另一侧通往走廊。
    hotspots:
      - id: duty_spot_shortcut
        text: 回值班室的近道
        hint: 开门后可掀起检修板
        kind: exit
        exitTo: duty_room
        action: duty_act_shortcut
        repeatable: true
        pin: [16, 52]
      - id: duty_spot_to_corridor
        text: 通往走廊
        hint: 档案间另一侧的出口
        kind: exit
        exitTo: duty_corridor
        action: duty_act_to_corridor
        pin: [78, 50]
  - id: duty_corridor
    name: 走廊
    sceneImage: img/scene_room_3.svg
    pos: [972, 430]
    visitedFlag: visited.duty_corridor
    mapVisibleWhen:
      flag: world.reveal_archive
    digest:
      default: 空走廊里只有应急灯在闪，尽头是夜色。
    hotspots:
      - id: duty_spot_back_archive
        text: 返回档案间
        hint: 沿走廊原路退回
        kind: exit
        exitTo: duty_archive
        action: duty_act_back_archive
        pin: [16, 52]
roads:
  - id: duty_road_gate
    from: duty_room
    to: duty_archive
    bidirectional: false
    default: locked
    when:
      flag: unlock.duty_gate
    lockBadge:
      kind: key
      label: 需门闩线索
    message: 门闩卡死了，先读桌上的值班档案。
  - id: duty_road_archive_corridor
    from: duty_archive
    to: duty_corridor
    bidirectional: true
    default: open
  - id: duty_road_shortcut
    from: duty_archive
    to: duty_room
    bidirectional: false
    shortcut: true
    default: locked
    when:
      flag: unlock.duty_shortcut
    lockBadge:
      kind: ladder
      label: 检修板近道
    message: 检修板还被螺丝固定着。
```

要点：

- 所有点分路径旗标都在 `flags` 中赋了初值，漏一个会被校验器报 `INK_UNKNOWN_FLAG`。
- 门和捷径都建成 `roads[]`。门是 `duty_room -> duty_archive` 的单向锁门；捷径是 `duty_archive -> duty_room` 的单向 `shortcut: true`。这样“回程捷径”才真正减少跳数，而不是被双向门替代。
- 档案热点故意不写 `when`，并标 `repeatable: true`，否则读完后热点消失，脚本里就无法点击同一热点验证“重复阅读不重复发奖”。
- `mapVisibleWhen` 只影响地图可见性，不影响路线断言。

## 5. 第四步：写剧情 `story.ink`

把 `games/duty-room-door/story.ink` 完整替换为：

```ink
EXTERNAL has_flag(path)
EXTERNAL set_flag(path, val)
EXTERNAL add_flag(path, delta)
EXTERNAL unlock_file(id)
EXTERNAL start_quest(id)
EXTERNAL start_objective(questId, objId)
EXTERNAL complete_objective(questId, objId)
EXTERNAL complete_quest(id)

=== duty_init ===
~ start_quest("duty_escape")
~ start_objective("duty_escape", "duty_obj_return")
# speaker: hero
夜班刚开始，值班室的门就反锁了。桌上有一份档案，也许写着门闩的用法。
-> DONE

=== duty_act_read_file ===
{ has_flag("event.duty_file_read"):
    # speaker: hero
    这份档案已经收录过了，线索没有变化。
    -> DONE
}
~ set_flag("event.duty_file_read", true)
~ add_flag("phase.duty_file_reads", 1)
~ unlock_file("file_duty_log")
# flash: amber
# speaker: hero
档案写着：封条的标签朝上时，拨开门闩即可开门。线索已收录。
-> DONE

=== duty_act_gate ===
{ has_flag("unlock.duty_gate"):
    # speaker: hero
    门已经开了，档案间就在门后。
    # returnToMap: duty_archive
    -> DONE
}
{ has_flag("event.duty_file_read"):
    ~ set_flag("unlock.duty_gate", true)
    ~ set_flag("world.reveal_archive", true)
    # flash: amber
    # speaker: hero
    按档案里的标签提示拨开门闩，门开了，档案间出现在地图上。
    # returnToMap: duty_archive
    -> DONE
}
# speaker: hero
门闩卡得很死，先读桌上的值班档案找线索。
-> DONE

=== duty_act_to_corridor ===
# speaker: hero
穿过档案间，走廊里只有应急灯在闪。
# returnToMap: duty_corridor
-> DONE

=== duty_act_shortcut ===
{ has_flag("unlock.duty_shortcut"):
    # speaker: hero
    近道已经敞开，直接回值班室。
    # returnToMap: duty_room
    -> DONE
}
{ has_flag("unlock.duty_gate"):
    ~ set_flag("unlock.duty_shortcut", true)
    ~ add_flag("phase.duty_shortcuts", 1)
    ~ complete_objective("duty_escape", "duty_obj_return")
    ~ complete_quest("duty_escape")
    # flash: blue
    # speaker: hero
    掀起档案架后的检修板，一条回值班室的近道露了出来。
    # returnToMap: duty_room
    -> DONE
}
# speaker: hero
档案间里暂时看不出近道，先把正门打开再说。
-> DONE

=== duty_act_back_archive ===
# speaker: hero
沿走廊返回档案间。
# returnToMap: duty_archive
-> DONE
```

要点：

- 文件头只声明实际用到的 `EXTERNAL`。`has_flag` 是纯读；`set_flag`、`add_flag`、`unlock_file`、任务函数是状态写入，由引擎现有绑定保证 `lookaheadSafe = false`，不需要自己加绑定。
- 每个一次性/幂等分支开头先用 `has_flag` 守卫，命中后直接 `-> DONE`，不重复发奖。
- 先 `set_flag` / `add_flag` / `unlock_file`，再写 `# flash`、`# returnToMap` 等演出标签。
- 所有 knot 以 `-> DONE` 结束，禁止 `-> END`。
- 对白故意不写具体颜色，颜色线索只在 `files.yaml` 里出现一处，后面改线索时不会漏改对白。
- 不加入任何音频相关标签或资源。

## 6. 第五步：写通关脚本 `walkthrough.yaml`

把 `games/duty-room-door/walkthrough.yaml` 完整替换为（此时标签仍是“红色标签”）：

```yaml
title: 值班室的门 · 3 房间 / 1 档案 / 1 门 / 1 捷径
steps:
  - checkpoint: start
    label: 开局值班室，档案未读、门与捷径都封锁
    assert:
      location: duty_room
      flags:
        event.duty_file_read: false
        unlock.duty_gate: false
        unlock.duty_shortcut: false
      routeBlocked: [duty_room, duty_archive]

  - label: 没线索时强行去档案间应被门拦下
    travel: duty_archive
    expectBlocked: true

  - label: 阅读桌上的值班档案（红色标签线索）
    hotspot: duty_spot_file
    assert:
      flags:
        event.duty_file_read: true
        phase.duty_file_reads: 1
      files: [file_duty_log]
      visibleHotspots: [duty_spot_file]

  - label: 重复阅读同一份档案不应重复发奖
    hotspot: duty_spot_file
    assert:
      flags:
        event.duty_file_read: true
        phase.duty_file_reads: 1
      files: [file_duty_log]

  - checkpoint: clue_found
    label: 有线索后拨开门闩
    hotspot: duty_spot_gate
    assert:
      flags:
        unlock.duty_gate: true
        world.reveal_archive: true
      routePath: [duty_room, duty_archive]

  - label: 穿过门进入档案间，捷径尚未发现
    travel: duty_archive
    assert:
      location: duty_archive
      routeBlocked: [duty_archive, duty_room]

  - label: 掀起检修板打开回程捷径
    hotspot: duty_spot_shortcut
    assert:
      flags:
        unlock.duty_shortcut: true
        phase.duty_shortcuts: 1
      routePath: [duty_archive, duty_room]

  - label: 走捷径返回值班室
    travel: duty_room
    assert:
      location: duty_room

  - label: 再走一次捷径不应重复计数
    travel: duty_archive
  - hotspot: duty_spot_shortcut
    assert:
      flags:
        phase.duty_shortcuts: 1
  - travel: duty_room
    assert:
      location: duty_room

  - checkpoint: cleared
    label: 第三个房间走廊可达，主线闭环完成
    travel: duty_corridor
    assert:
      location: duty_corridor
      questCompleted: duty_escape
```

这里有两个负面门禁和两处幂等验证：

- `expectBlocked: true`：没线索时门确实拦住玩家。
- `routeBlocked: [duty_archive, duty_room]`：开门后、掀检修板前，回程捷径仍未打通。
- 两次点击 `duty_spot_file`，`phase.duty_file_reads` 始终为 1。
- 两次点击 `duty_spot_shortcut`，`phase.duty_shortcuts` 始终为 1。

## 7. 第六步：清理未引用资源并注册测试

脚手架生成的 `img/icons/key_brass.svg` 已经没有道具引用它。严格校验会把未引用资源当 warning，`--strict` 下会失败，因此删掉：

```powershell
Remove-Item -Force "D:\Projects\GameDev\ruinalike-lite\games\duty-room-door\public\img\icons\key_brass.svg"
```

然后在 `tests/validator.test.ts` 找到：

```ts
for (const gameId of ['amber-lighthouse', 'rpd-demo', 'rpd-prologue']) {
```

改成：

```ts
for (const gameId of ['amber-lighthouse', 'rpd-demo', 'rpd-prologue', 'duty-room-door']) {
```

这是现有 `pnpm test` 中唯一需要为新游戏修改的代码测试。其他测试固定用 `rpd-demo` 作夹具，不用动。

## 8. 第七步：单游戏快测

在项目根目录、PowerShell 中执行：

```powershell
$env:GAME='duty-room-door'
pnpm validate -- --strict
pnpm graph -- --check
pnpm test:walkthrough
```

预期输出：

```text
PASS validate [duty-room-door]: 3 locations, 3 roads, 6 Ink knots
PASS graph [duty-room-door]: 3/3 rooms reachable, 0/0 items obtainable, 1/1 quests completable
PASS walkthrough [duty-room-door]: 12 steps completed
```

如果这三条都过了，说明结构、跨文件引用、可达性、剧情状态与无头通关都成立。

## 9. 第八步：实际改一条线索，并同步对应测试

这是本次工作流验证的重点：改一处玩家线索，找出哪条测试必须跟着改。

### 9.1 改线索正文

把 `games/duty-room-door/files.yaml` 第 10 行：

```yaml
body: 封条上写着：红色标签朝上时，拨开门闩即可开门。
```

改成：

```yaml
body: 封条上写着：蓝色标签朝上时，拨开门闩即可开门。
```

### 9.2 跟着改的测试

把 `games/duty-room-door/walkthrough.yaml` 第 17 行：

```yaml
label: 阅读桌上的值班档案（红色标签线索）
```

改成：

```yaml
label: 阅读桌上的值班档案（蓝色标签线索）
```

### 9.3 为什么是这条

- 这条线索是玩家阅读文本，不是机关答案，所以 `assert` 里的旗标、档案 ID、路线断言都不需要变。
- 但通关脚本的步骤描述直接引用了线索内容，若不改，测试仍能通过，却会让后来读测试的人误以为档案里还是红色标签。这就是“改线索要同步回归描述”的最小例子。
- 真正需要改 `tests/*.test.ts` 的只有新增游戏时的 `tests/validator.test.ts` 清单；改这一条线索不需要动它。
- 如果以后把线索改成密码型，例如“密码是 731”，那就必须同时改 `walkthrough.yaml` 里对应步骤的 `puzzleAnswer: 731`，否则无头通关会在机关处失败。

### 9.4 复验

```powershell
$env:GAME='duty-room-door'
pnpm validate -- --strict
pnpm graph -- --check
pnpm test:walkthrough
```

数字不应变化：仍是 3 locations / 3 roads / 6 Ink knots / 12 steps。数字没变但内容变了，正说明你只改了文本与描述，没有误删结构。

## 10. 第九步：全量门禁与构建

跑完整门禁：

```powershell
pnpm validate -- --all --strict `
  && pnpm export:schemas -- --check `
  && pnpm graph -- --all --check `
  && pnpm typecheck `
  && pnpm lint `
  && pnpm test `
  && pnpm test:walkthrough -- --all
```

预期关键点：

- `validate --all --strict` 列出 4 个游戏，每个零 error、零 warning。
- `export:schemas --check` 显示 6 个 schema 已同步。
- `graph --all --check` 显示新游戏 `3/3 rooms reachable, 0/0 items obtainable, 1/1 quests completable`。
- `test` 共 48 个用例全部通过。
- `test:walkthrough --all` 显示 `duty-room-door: 12 steps completed`。

构建新游戏：

```powershell
$env:GAME='duty-room-door'
pnpm build
```

预期：

```text
PASS validate [duty-room-door]: 3 locations, 3 roads, 6 Ink knots
✓ built in 2.xs
```

## 11. 关于 E2E 的注意事项

项目规则要求涉及剧情闭环时跑：

```powershell
pnpm build
pnpm test:e2e -- --production
```

但 `test:e2e` 脚本硬编码测试 `rpd-prologue`，不会自动发现新游戏，并且它会强制用 `GAME=rpd-prologue` 启动预览服务。因此：

- 如果你刚用 `GAME=duty-room-door pnpm build` 覆盖了 `dist/`，直接跑 E2E 会因为预览服务拿到的是本游戏产物而等待 RPD 地图图片超时。
- 要跑这个 E2E，先恢复 prologue 产物：

```powershell
$env:GAME='rpd-prologue'
pnpm build
pnpm test:e2e -- --production
```

- 本次实际执行时还遇到沙箱对 `wmic.exe` 的拦截；这种情况下不要绕过拦截，按环境规则处理即可。
- `dist/` 是 Git 忽略目录，构建产物不会进入提交。

## 12. 常见失败对照

| 现象 | 常见原因 | 处理 |
| --- | --- | --- |
| `UNUSED_ASSET: public/img/icons/key_brass.svg` | 清空 `items.yaml` 后没删脚手架钥匙图标 | 删除该文件 |
| `INK_UNKNOWN_FLAG` | Ink 里用了旗标但 `region.yaml -> flags` 没赋初值 | 在 `flags` 增加对应点分路径 |
| `INK_UNKNOWN_FILE` | `unlock_file()` 的 ID 与 `files.yaml` 不一致 | 统一为 `file_duty_log` |
| `UNREFERENCED_KNOT` | 写了 knot 但没有热点/`onStart`/其他 knot 引用它 | 删除或在 `region.yaml` 接上对应 `action` |
| `INK_FORBIDDEN_END` | 误写 `-> END` | 全部改成 `-> DONE` |
| `expectBlocked` 失败 | 门开局就是 `open`，或 `unlock.duty_gate` 初值写成 `true` | 改回 `default: locked` 且初值 `false` |
| 重复阅读步骤报“热点不可见” | 给档案热点写了 `when: not flag: event.duty_file_read`，读完后热点消失 | 去掉该 `when`，保留 `repeatable: true` 与 Ink 守卫 |
| 捷径 `routePath` 断言失败 | 把门写成 `bidirectional: true`，档案间可经门直接返回 | 门保持 `bidirectional: false`，捷径单独成路 |
| E2E 等待 `map_rpd_1f.png` 超时 | `dist/` 当前是别的游戏产物 | 先 `GAME=rpd-prologue pnpm build` 再跑 E2E |

## 13. 最终交付检查清单

- [ ] `games/duty-room-door/` 含 3 房间、1 档案、1 门、1 捷径。
- [ ] 没有战斗、资源、HP、音频相关配置或资产。
- [ ] 图片全部是脚手架占位 SVG，且没有未引用资源。
- [ ] 无线索时 `travel: duty_archive` 被拦。
- [ ] 读档案后能开门，进入档案间，再走捷径一跳返回值班室。
- [ ] 重复读档案和重复走捷径都不增加计数。
- [ ] 线索从红色改成蓝色后，`walkthrough.yaml` 的步骤描述同步更新。
- [ ] 单游戏三合一、全量门禁、新游戏构建全部通过。

> 这份是手动操作文档，不是交付报告；如果后续要写 `walkthrough.md`，请另行遵守项目中关于截图与禁止代码信息的专项规则。
