# 资产缺口与严格校验清单：`games/rpd-prologue`

- 严格错误（Errors）：**15**
- 严格警告（Warnings）：**0**
- 房间总数：12 | 道路总数：11 | Ink 节点数：82

## 1. 物品图标与分级（`items.yaml`）

| 物品 ID | 名称 | 图标路径 | 大小 / 格式 | `acquireMode` | 状态 |
| --- | --- | --- | --- | --- | --- |
| `combat_knife` | 战斗小刀 | `img/icons/combat_knife.webp` | 256×256 (webp, 2620 B) | modal | ✅ 就绪 |
| `first_aid_spray` | 急救喷雾 | `img/icons/first_aid.svg` | 64×64 (svg, 319 B) | toast | ❌ 占位SVG |
| `green_herb` | 绿色草药 | `img/icons/green_herb.webp` | 256×256 (webp, 6078 B) | toast | ✅ 就绪 |
| `red_herb` | 红色草药 | `img/icons/red_herb.svg` | 64×64 (svg, 386 B) | toast | ❌ 占位SVG |
| `mixed_herb` | 红绿混合草药 | `img/icons/mixed_herb.svg` | 64×64 (svg, 439 B) | toast | ❌ 占位SVG |
| `wooden_boards` | 封窗木板 | `img/icons/wooden_boards.svg` | 64×64 (svg, 578 B) | modal | ❌ 占位SVG |
| `speed_loader` | SLS 60 快速装弹器 | `img/icons/speed_loader.svg` | 64×64 (svg, 496 B) | modal | ❌ 占位SVG |
| `hip_pouch` | 皮革腰包 | `img/icons/hip_pouch.svg` | 64×64 (svg, 321 B) | modal | ❌ 占位SVG |
| `roll_film` | 未冲洗胶卷（纪念雕像） | `img/icons/roll_film.webp` | 256×256 (webp, 3130 B) | modal | ✅ 就绪 |

## 2. 房间场景图与状态差分（`region.yaml -> locations`）

| 房间 ID | 名称 | 场景图 | 变体数 | 状态 |
| --- | --- | --- | --- | --- |
| `main_hall_1f` | 1F 中央大厅 | `img/scene_main_hall_1f.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `east_corridor_1f` | 1F 东侧走廊 | `img/scene_east_corridor_1f.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `press_room_1f` | 1F 记者室 | `img/scene_press_room_1f.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `restroom_1f` | 1F 洗手间 | `img/scene_restroom_1f.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `watchmans_room` | 1F 警卫室 | `img/scene_watchmans_room.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `reception_1f` | 1F 西侧接待处 | `img/scene_reception_1f.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `west_hallway_south` | 1F 西侧长廊南段 | `img/scene_west_hallway_south_1f.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `operations_room` | 1F 作战室 | `img/scene_operations_room.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `west_hallway_north` | 1F 西侧走廊北段 | `img/scene_west_hallway_1f.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `west_office` | 1F 西侧办公室 | `img/scene_west_office.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `safety_deposit_room` | 1F 保管室 | `img/scene_safety_deposit_room.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `dark_room_1f` | 1F 暗房安全屋 | `img/scene_dark_room_1f.jpg` (1280×720) | 0 | ✅ 基础图就绪 |

## 3. 机关特写图（`region.yaml -> puzzles`）

| 机关 ID | 标题 | 特写图 | 状态 |
| --- | --- | --- | --- |
| `desk_left` | 里昂办公桌 · 左侧字母锁 | `img/puzzles/desk_left.svg` (640×480 svg) | ❌ 占位SVG |
| `desk_right` | 里昂办公桌 · 右侧字母锁 | — | ❌ 缺图 |
| `west_safe` | 西侧办公室 · 转盘保险柜 | — | ❌ 缺图 |
| `sdr_keypad` | 1F 保管室 · 编号按键终端 | — | ❌ 缺图 |

## 4. 角色立绘与情绪差分（`region.yaml -> speakers`）

| 发言人 ID | 名称 | 默认立绘 | 已声明情绪差分 | 状态 |
| --- | --- | --- | --- | --- |
| `claire` | 克莱尔 · 雷德菲尔德 | `img/portrait_claire.svg` (589 B) | normal, alert | ❌ 占位SVG |
| `marvin` | 马文 · 布拉纳警长 | `img/portrait_marvin.svg` (357 B) | 无 | ❌ 占位SVG |
| `elliot` | 艾略特 · 爱德华警员 | `img/portrait_elliot.svg` (357 B) | 无 | ❌ 占位SVG |

## 5. 严格校验诊断明细

- [ERROR] region.yaml:18:15 [STRICT_PORTRAIT_PLACEHOLDER] speakers.claire.portrait 严格资产模式禁止使用极简占位 SVG（589 B < 1024 B）: public/img/portrait_claire.svg
- [ERROR] region.yaml:20:15 [STRICT_PORTRAIT_PLACEHOLDER] speakers.claire.portraits.normal 严格资产模式禁止使用极简占位 SVG（589 B < 1024 B）: public/img/portrait_claire.svg
- [ERROR] region.yaml:21:14 [STRICT_PORTRAIT_PLACEHOLDER] speakers.claire.portraits.alert 严格资产模式禁止使用极简占位 SVG（846 B < 1024 B）: public/img/portrait_claire_alert.svg
- [ERROR] region.yaml:24:15 [STRICT_PORTRAIT_PLACEHOLDER] speakers.marvin.portrait 严格资产模式禁止使用极简占位 SVG（357 B < 1024 B）: public/img/portrait_marvin.svg
- [ERROR] region.yaml:27:15 [STRICT_PORTRAIT_PLACEHOLDER] speakers.elliot.portrait 严格资产模式禁止使用极简占位 SVG（357 B < 1024 B）: public/img/portrait_elliot.svg
- [ERROR] items.yaml:12:11 [STRICT_ICON_PLACEHOLDER] items.first_aid_spray.icon 严格资产模式禁止使用极简占位 SVG（319 B < 1024 B）: public/img/icons/first_aid.svg
- [ERROR] items.yaml:28:11 [STRICT_ICON_PLACEHOLDER] items.red_herb.icon 严格资产模式禁止使用极简占位 SVG（386 B < 1024 B）: public/img/icons/red_herb.svg
- [ERROR] items.yaml:35:11 [STRICT_ICON_PLACEHOLDER] items.mixed_herb.icon 严格资产模式禁止使用极简占位 SVG（439 B < 1024 B）: public/img/icons/mixed_herb.svg
- [ERROR] items.yaml:43:11 [STRICT_ICON_PLACEHOLDER] items.wooden_boards.icon 严格资产模式禁止使用极简占位 SVG（578 B < 1024 B）: public/img/icons/wooden_boards.svg
- [ERROR] items.yaml:50:11 [STRICT_ICON_PLACEHOLDER] items.speed_loader.icon 严格资产模式禁止使用极简占位 SVG（496 B < 1024 B）: public/img/icons/speed_loader.svg
- [ERROR] items.yaml:57:11 [STRICT_ICON_PLACEHOLDER] items.hip_pouch.icon 严格资产模式禁止使用极简占位 SVG（321 B < 1024 B）: public/img/icons/hip_pouch.svg
- [ERROR] region.yaml:58:12 [STRICT_PUZZLE_PLACEHOLDER] puzzles.desk_left.image 严格资产模式要求机关特写图使用光栅写实图片，禁止使用 SVG 占位: public/img/puzzles/desk_left.svg
- [ERROR] region.yaml:63:5 [STRICT_PUZZLE_IMAGE_MISSING] puzzles.desk_right 在严格资产模式下必须配置机关特写图 image
- [ERROR] region.yaml:70:5 [STRICT_PUZZLE_IMAGE_MISSING] puzzles.west_safe 在严格资产模式下必须配置机关特写图 image
- [ERROR] region.yaml:78:5 [STRICT_PUZZLE_IMAGE_MISSING] puzzles.sdr_keypad 在严格资产模式下必须配置机关特写图 image

## 6. 阶段 3b 待补齐扩展资产（互动特写层、房间状态变体与额外立绘差分）

> 注：受生图模型 5 小时配额限制（第 52 批时 `combat_knife` / `green_herb` / `roll_film` 已落盘），以下扩展资产待配额重置或外部写实素材到位后补齐，并在 `games/rpd-prologue/game.yaml` 开启 `strictAssets: true`。

### 6.1 互动特写层（`img/closeups/*.jpg`，960×540 16:9，≤ 150 KB）
| 目标文件 | 对应 Ink 节点 | 画面描述 |
| --- | --- | --- |
| `img/closeups/laptop_cctv.jpg` | `rpd_p_act_laptop` | 前台监控雪花屏：东翼警卫室卷帘门下求救警员影像 |
| `img/closeups/goddess_base.jpg` | `rpd_p_act_goddess` | 中央大厅女神像石质底座三枚空置徽章凹槽特写 |
| `img/closeups/elliot_shutter.jpg` | `rpd_p_act_elliot` | 半落染血卷帘门缝下沾血的《警官笔记本》 |
| `img/closeups/claw_marks.jpg` | `rpd_p_act_wh_claw_marks` | 西侧走廊北段水泥墙面三道深邃非人利爪抓痕 |
| `img/closeups/gm79_case.jpg` | `rpd_p_act_sdr_gm79` | 1F 保管室防弹玻璃武器柜内封存的 GM 79 榴弹发射器 |
| `img/closeups/developed_photo.jpg` | `rpd_p_act_dark_sink` | 暗房显影槽中浮现出 2F S.T.A.R.S. 办公室与雕像影像的黑白相纸 |

### 6.2 房间状态差分图（`img/scene_*_*.jpg`，1280×720 16:9，与基准图同机位，≤ 150 KB）
| 目标文件 | 对应房间 | 触发条件 `when` |
| --- | --- | --- |
| `img/scene_east_corridor_1f_cleared.jpg` | `east_corridor_1f` | `event.east_cabinet_moved: true` |
| `img/scene_watchmans_room_closed.jpg` | `watchmans_room` | `event.notebook_taken: true` |
| `img/scene_west_hallway_1f_boarded.jpg` | `west_hallway_north` | `event.west_ambush_cleared: true` |
| `img/scene_dark_room_1f_developed.jpg` | `dark_room_1f` | `event.film_developed: true` |

### 6.3 角色立绘额外差分（`img/portraits/*.webp`，256×256 1:1，≤ 80 KB）
- `claire`: `normal` / `alert` / `injured`
- `marvin`: `normal` / `injured`
- `elliot`: `normal` / `alert`
