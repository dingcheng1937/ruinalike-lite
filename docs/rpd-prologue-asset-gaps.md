# 资产缺口与严格校验清单：`games/rpd-prologue`

- 严格错误（Errors）：**0**
- 严格警告（Warnings）：**0**
- 房间总数：12 | 道路总数：11 | Ink 节点数：82

## 1. 物品图标与分级（`items.yaml`）

| 物品 ID | 名称 | 图标路径 | 大小 / 格式 | `acquireMode` | 状态 |
| --- | --- | --- | --- | --- | --- |
| `combat_knife` | 战斗小刀 | `img/icons/combat_knife.webp` | 256×256 (webp, 2620 B) | modal | ✅ 就绪 |
| `first_aid_spray` | 急救喷雾 | `img/icons/first_aid_spray.webp` | 256×256 (webp, 4576 B) | toast | ✅ 就绪 |
| `green_herb` | 绿色草药 | `img/icons/green_herb.webp` | 256×256 (webp, 6078 B) | toast | ✅ 就绪 |
| `red_herb` | 红色草药 | `img/icons/red_herb.webp` | 256×256 (webp, 7054 B) | toast | ✅ 就绪 |
| `mixed_herb` | 红绿混合草药 | `img/icons/mixed_herb.webp` | 256×256 (webp, 13034 B) | toast | ✅ 就绪 |
| `wooden_boards` | 封窗木板 | `img/icons/wooden_boards.webp` | 256×256 (webp, 7830 B) | modal | ✅ 就绪 |
| `speed_loader` | SLS 60 快速装弹器 | `img/icons/speed_loader.webp` | 256×256 (webp, 14282 B) | modal | ✅ 就绪 |
| `hip_pouch` | 皮革腰包 | `img/icons/hip_pouch.webp` | 256×256 (webp, 9562 B) | modal | ✅ 就绪 |
| `roll_film` | 未冲洗胶卷（纪念雕像） | `img/icons/roll_film.webp` | 256×256 (webp, 3130 B) | modal | ✅ 就绪 |

## 2. 房间场景图与状态差分（`region.yaml -> locations`）

| 房间 ID | 名称 | 场景图 | 变体数 | 状态 |
| --- | --- | --- | --- | --- |
| `main_hall_1f` | 1F 中央大厅 | `img/scene_main_hall_1f.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `east_corridor_1f` | 1F 东侧走廊 | `img/scene_east_corridor_1f.jpg` (1280×720) | 1 | ✅ 基础图就绪 |
| `press_room_1f` | 1F 记者室 | `img/scene_press_room_1f.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `restroom_1f` | 1F 洗手间 | `img/scene_restroom_1f.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `watchmans_room` | 1F 警卫室 | `img/scene_watchmans_room.jpg` (1280×720) | 1 | ✅ 基础图就绪 |
| `reception_1f` | 1F 西侧接待处 | `img/scene_reception_1f.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `west_hallway_south` | 1F 西侧长廊南段 | `img/scene_west_hallway_south_1f.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `operations_room` | 1F 作战室 | `img/scene_operations_room.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `west_hallway_north` | 1F 西侧走廊北段 | `img/scene_west_hallway_1f.jpg` (1280×720) | 1 | ✅ 基础图就绪 |
| `west_office` | 1F 西侧办公室 | `img/scene_west_office.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `safety_deposit_room` | 1F 保管室 | `img/scene_safety_deposit_room.jpg` (1280×720) | 0 | ✅ 基础图就绪 |
| `dark_room_1f` | 1F 暗房安全屋 | `img/scene_dark_room_1f.jpg` (1280×720) | 1 | ✅ 基础图就绪 |

## 3. 机关特写图（`region.yaml -> puzzles`）

| 机关 ID | 标题 | 特写图 | 状态 |
| --- | --- | --- | --- |
| `desk_left` | 里昂办公桌 · 左侧字母锁 | `img/puzzles/desk_left.jpg` (960×540 jpeg) | ✅ 就绪 |
| `desk_right` | 里昂办公桌 · 右侧字母锁 | `img/puzzles/desk_right.jpg` (960×540 jpeg) | ✅ 就绪 |
| `west_safe` | 西侧办公室 · 转盘保险柜 | `img/puzzles/west_safe.jpg` (960×540 jpeg) | ✅ 就绪 |
| `sdr_keypad` | 1F 保管室 · 编号按键终端 | `img/puzzles/sdr_keypad.jpg` (960×540 jpeg) | ✅ 就绪 |

## 4. 角色立绘与情绪差分（`region.yaml -> speakers`）

| 发言人 ID | 名称 | 默认立绘 | 已声明情绪差分 | 状态 |
| --- | --- | --- | --- | --- |
| `claire` | 克莱尔 · 雷德菲尔德 | `img/portraits/claire_normal.webp` (19534 B) | normal, alert, injured | ✅ 就绪 |
| `marvin` | 马文 · 布拉纳警长 | `img/portraits/marvin_normal.webp` (12484 B) | normal, injured | ✅ 就绪 |
| `elliot` | 艾略特 · 爱德华警员 | `img/portraits/elliot_normal.webp` (12112 B) | normal, alert | ✅ 就绪 |

## 5. 严格校验诊断明细

- ✅ 无严格校验错误或警告。

## 6. 阶段 3b 扩展资产补齐结果

> 状态：全部补齐并接入（`games/rpd-prologue/game.yaml` 已开启 `strictAssets: true`）。

### 6.1 互动特写层（`img/closeups/*.jpg`，960×540 16:9，≤ 150 KB）
| 目标文件 | 对应 Ink 节点 | 接入方式 | 大小 | 状态 |
| --- | --- | --- | --- | --- |
| `img/closeups/laptop_cctv.jpg` | `rpd_p_act_laptop` | `# closeup:` | 102 KB | ✅ 就绪 |
| `img/closeups/goddess_base.jpg` | `rpd_p_act_goddess` | `# closeup:` | 101 KB | ✅ 就绪 |
| `img/closeups/elliot_shutter.jpg` | `rpd_p_act_elliot` | `# closeup:` | 119 KB | ✅ 就绪 |
| `img/closeups/claw_marks.jpg` | `rpd_p_act_wh_claw_marks` | `# closeup:` | 109 KB | ✅ 就绪 |
| `img/closeups/gm79_case.jpg` | `rpd_p_act_sdr_gm79` | `# closeup:` | 96 KB | ✅ 就绪 |
| `img/closeups/developed_photo.jpg` | `rpd_p_act_dark_sink` | `# closeup:` | 107 KB | ✅ 就绪 |

### 6.2 房间状态差分图（`img/scene_*_*.jpg`，1280×720 16:9，≤ 150 KB）
| 目标文件 | 对应房间 | 触发条件 `when` | 大小 | 状态 |
| --- | --- | --- | --- | --- |
| `img/scene_east_corridor_1f_cleared.jpg` | `east_corridor_1f` | `event.east_cabinet_moved: true` | 42 KB | ✅ 就绪 |
| `img/scene_watchmans_room_closed.jpg` | `watchmans_room` | `event.notebook_taken: true` | 95 KB | ✅ 就绪 |
| `img/scene_west_hallway_1f_boarded.jpg` | `west_hallway_north` | `event.west_ambush_cleared: true` | 46 KB | ✅ 就绪 |
| `img/scene_dark_room_1f_developed.jpg` | `dark_room_1f` | `event.film_developed: true` | 70 KB | ✅ 就绪 |

### 6.3 角色立绘与额外情绪差分（`img/portraits/*.webp`，256×256 1:1，≤ 80 KB）
| 发言人 ID | 立绘差分 | 文件大小 | 状态 |
| --- | --- | --- | --- |
| `claire` | `normal` / `alert` / `injured` | 19 KB / 16 KB / 16 KB | ✅ 就绪 |
| `marvin` | `normal` / `injured` | 12 KB / 10 KB | ✅ 就绪 |
| `elliot` | `normal` / `alert` | 12 KB / 10 KB | ✅ 就绪 |
