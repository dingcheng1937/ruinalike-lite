# Ruinalike Lite 图文验证报告

- 验证日期：2026-12-15
- 验证对象：当前工作树全部三个游戏包——`games/rpd-demo`（7 房间 RPD 初期流程）、`games/rpd-prologue`（1F–3F / 20 房间三徽章立体回环）、`games/amber-lighthouse`（5 房间示例）
- 验证范围：AGENTS.md 全量门禁（含场景图 16:9 与分辨率自动校验） → 两个游戏的生产构建与真实浏览器 e2e（含 `rpd-prologue` 22 场景解码断言） → 42 张关键界面截图（图文验收覆盖 `rpd-demo` 与 `rpd-prologue`；`amber-lighthouse` 仅做门禁覆盖）
- 环境：Node `v22.14.0`、pnpm `10.33.2`、Playwright `1.59.0` Chromium headless（`rpd-demo` 用 `1280×720`，`rpd-prologue` 用 `1280×800`，两者另测 `900×600`）
- 结论：**全部通过，无阻塞问题**；完成 P0–P4 闭环（逐图来源/授权清单、场景图 16:9 自动门禁、热点 pin 视觉校准、`rpd-prologue` 全 22 场景实景统一与 e2e 解码断言、P3 差异取舍留档与截图重采）；仅有依赖侧与运行时的非阻塞提示（见第八节）

## 一、全量门禁结果

执行命令：

```powershell
pnpm validate -- --all --strict && pnpm export:schemas -- --check && pnpm graph -- --all --check && pnpm typecheck && pnpm lint && pnpm test && pnpm test:walkthrough -- --all
```

| 门禁 | 结果 | 关键输出 |
| --- | --- | --- |
| `validate --all --strict` | 通过 | `amber-lighthouse`：5 房间 / 5 道路 / 17 Ink knots；`rpd-demo`：7 房间 / 6 道路 / 31 Ink knots；`rpd-prologue`：20 房间 / 23 道路 / 92 Ink knots（含全部场景图 16:9 ±0.02、≥640×360、≤512 KB 自动校验） |
| `export:schemas --check` | 通过 | 6 份 JSON Schema 与 Zod 定义零漂移 |
| `graph --all --check` | 通过 | `amber-lighthouse`：5/5 房间、5/5 道具、1/1 任务；`rpd-demo`：7/7 房间、7/7 道具、1/1 任务；`rpd-prologue`：20/20 房间、12/12 道具、1/1 任务；三包均可达、无死锁 |
| `typecheck` | 通过 | `vue-tsc` 与工具链 `tsc` 均无错误 |
| `lint` | 通过 | 0 warning、0 error；72 文件 / 96 规则 |
| `test` | 通过 | 30/30 用例通过，0 fail / 0 skipped，耗时 980.68 ms（含场景图 16:9/损坏/低分辨率校验、多楼层路由、档案册、v2 存档迁移、四类机关锁、分段通关、INCLUDE 分片校验、发布审计等） |
| `test:walkthrough --all` | 通过 | `amber-lighthouse` 18 步；`rpd-demo` 33 步；`rpd-prologue` 176 步（main 93 + 东翼 20 + 西翼 24 + 上层徽章 39） |

## 二、生产构建与浏览器回归

```powershell
# 默认游戏 rpd-demo
pnpm build && pnpm test:e2e -- --production

# 第三包 rpd-prologue
$env:GAME='rpd-prologue'; pnpm exec vite build; node --experimental-strip-types tests/e2e/rpd-prologue.mjs --production
```

| 构建 | 结果 |
| --- | --- |
| `rpd-demo` | Vite 7.3.7，161 模块，1.02 s；`index.html` 0.42 kB（gzip 0.31 kB）、CSS 23.82 kB（gzip 5.18 kB）、JS 399.77 kB（gzip 119.44 kB，map 1,760.73 kB）；按 `game.yaml` 仅打包 `puzzle-lock` |
| `rpd-prologue` | Vite 7.3.7，172 模块，1.12 s；`index.html` 0.42 kB（gzip 0.31 kB）、CSS 26.80 kB（gzip 5.67 kB）、JS 460.34 kB（gzip 132.45 kB，map 1,838.07 kB）；按 `game.yaml` 打包 `puzzle-lock`、`item-combine`、`status-resource` |

- `pnpm test:e2e -- --production`：`PASS rpd-demo (production): 7-room RPD opening, NED/safe puzzle locks, dark-room finale & reload verified`。覆盖 7 房间主线与实景加载、NED 字符锁与 9-15-7 三转盘保险柜的错误/正确输入、暗房终局、跨浏览器上下文存读档及 `900×600` 布局。
- `tests/e2e/rpd-prologue.mjs --production`：`PASS rpd-prologue (production): 3 floors / 20 rooms / 22 scenes / 4 lock modes / files & v2 save / 900x600 clean`。覆盖三层 20 房间及 2 个状态变体共 **22 张实景场景图**（校验 `data-scene-src` 后缀、`naturalWidth >= 640 && naturalHeight >= 360` 与 `16:9` 比例）、四种机关锁（字符 / 转盘 / 保险柜 / 损坏按键键盘）、档案册与简图、任务日志与对话回顾、道具组合/丢弃生命周期、状态资源与 v2 存档跨页面恢复。
- 两个 e2e 均未捕获页面错误、控制台错误或失败 HTTP 请求。
- 发布审计：`pnpm release -- --game rpd-demo --zip` 与 `--game rpd-prologue --zip` 均 `audit=CLEAN`，分别产出 21 文件（950 KB，zip 656 KB）与 45 文件（1999 KB，zip 1654 KB）的独立包；无开发工具残留、未启用模块残留或跨游戏素材泄漏。
- 根 `dist/` 已在终验末尾通过 `pnpm build` 恢复为默认包 `rpd-demo`；独立发布包位于 `dist/releases/<game>/web/` 与 `dist/releases/<game>/<game>-web.zip`。

## 三、RE2 攻略流程核对与素材补充

### 1. 攻略来源

以公开 RE2（2019 重制版）图文攻略逐节点核对流程，并以攻略截图补充关键场景美术：

- IGN《Police Station - Leon》：https://www.ign.com/wikis/re2-remake/Police_Station_-_Leon
- 游侠网《里昂流程攻略》第 2 页：https://gl.ali213.net/html/2019-1/303141_2.html
- 游迅网《里昂篇全流程图文攻略·图书馆二层》：https://m.yxdown.com/news/442218_2.html
- A9VG《1-Shot DEMO 图文攻略》：https://a9vg.com/article/35406
- 游民星空《全收集与解谜图文攻略·初入警局》：https://www.gamersky.com/handbook/201901/1148410_4.shtml
- 游民星空《双线全剧情流程图文攻略·里昂警察局》：https://www.gamersky.com/handbook/201901/1149490_3.shtml
- VG247《Three medallions 解法》（终局女神像截图来源）：https://www.vg247.com/resident-evil-2-remake-lion-maiden-unicorn-statue-puzzle-solutions-three-medallions

### 2. 逐节点核对

| 攻略节点 | `rpd-demo` | `rpd-prologue` | 结论 |
| --- | --- | --- | --- |
| 前台电脑监控显示东侧警员呼救 | `rpd_d_act_laptop` | `p_spot_laptop` | 一致 |
| 拉 Keep Out 卷帘进入东走廊 | `unlock.rpd_d_east_shutter` | `unlock.east_shutter` | 一致 |
| 警卫室救 Elliot 得《警官笔记本》 | `rpd_d_spot_elliot` | `p_spot_elliot`（含 HP 抉择） | 一致，prologue 多一层状态资源抉择 |
| 马文给战斗小刀（有耐久） | `rpd_d_spot_marvin` | `p_spot_marvin`，耐久 3 | 一致 |
| 小刀划开黄胶带电箱进入西翼 | `rpd_d_spot_west_shutter` | `p_spot_hall_west` | 一致 |
| 指挥室黑板取 1F 地图 | `rpd_d_spot_board` | `p_spot_ops_memo` + 地图进度 | 一致，载体从黑板改为桌面文件 |
| 办公桌左锁 NED / 右锁 MRG | NED，奖励显示“扩容弹匣（马蒂尔达）” | NED + MRG，奖励 `mag_extension` | 奖励与里昂 A 线一致（内部 ID `re2_speed_loader` 为历史命名） |
| 保险柜 9-15-7 → 腰包 | `rpd_d_spot_safe` | `p_spot_west_safe` | 一致 |
| 保管室按钮机缺 2/3 键、输入 106 | 未实现 | `p_spot_sdr_keypad` | prologue 一致；demo 范围外 |
| 暗房打字机存档、结束第一章 | `rpd_d_spot_typewriter` | `p_spot_dark_rest` | demo 一致；prologue 作为上楼中继 |
| 三徽章（狮子/独角兽/少女）→ 女神像秘道 | 仅作为剧情钩子 | 三枚徽章 + 黑桃门 + C4 完整闭环 | prologue 与攻略一致；demo 范围外 |

差异记录：

#### 2.1 差异处置结论（保留现状与设计取舍）

经 P3 核对确认，以下三项差异属于**体量定位与功能演示边界的有意取舍**，本轮保持游戏逻辑与通关脚本不变，仅留档说明：

1. **`rpd-demo` 将 `9-15-7` 保险柜线索放在 1F 指挥室**：`rpd-demo` 为“1F 7 房间 · 开局 30 分钟”单层精简演示包，未包含 2F S.T.A.R.S. 办公室；将线索前置在指挥室便笺可在单层闭环内自洽完成谜题且通过 `puzzle-graph` 无死锁校验。
2. **`rpd-demo` 不启用 `files.yaml` 档案册**：`rpd-demo` 保持极简“道具 + 旗标 + 机关锁”入门架构，完整 `files.yaml` 档案线索册与 SVG 简图体验由 `rpd-prologue` 承载。
3. **`rpd-prologue` 保管室按键终端仅实现 `106`**：保管室 `keypad` 旨在集中演示“损坏禁用键（`disabled:2,3`）与有效编号校验”机制；若扩展 `102`/`208` 须新增便携式保险箱备用按键支线，偏离当前三徽章主线节奏，故维持 `106` 单主线解。

### 3. 美术素材与全量逐图来源清单（29 张实景图）

`rpd-demo`（7 房间 / 7 张）与 `rpd-prologue`（20 房间 + 2 状态变体 / 22 张）已**全部统一为 `1280×720`（`16:9`）去水印 RE2 实景 JPG**（`33–115 KB`），`rpd-prologue` 已无任何残留 SVG 场景标题卡；全部 29 张图均通过 `validate --all --strict` 尺寸/比例/体积校验及浏览器 E2E 加载解码校验。

| 游戏 | 文件路径 | 分辨率/比例 | 画面内容 | 攻略页 URL | 原图直链 URL / 核验状态 | 授权边界 |
| --- | --- | --- | --- | --- | --- | --- |
| `rpd-demo` | `games/rpd-demo/public/img/scene_main_hall.jpg` | `1280×720` (16:9) | 1F 中央大厅（克莱尔视角） | 历史既有素材（第 4/29 批提交） | 历史既有裁剪图；原直链待核补 | 仅限个人学习与内部测试；公开发布前须替换为已授权素材 |
| `rpd-demo` | `games/rpd-demo/public/img/scene_east_hall.jpg` | `1280×720` (16:9) | 1F 东侧走廊（手电照明与 Keep Out 胶带） | 历史既有素材（第 29 批提交） | 历史既有裁剪图；原直链待核补 | 同上 |
| `rpd-demo` | `games/rpd-demo/public/img/scene_reception.jpg` | `1280×720` (16:9) | 1F 西侧接待区与走廊 | 历史既有素材（第 29 批提交） | 历史既有裁剪图；原直链待核补 | 同上 |
| `rpd-demo` | `games/rpd-demo/public/img/scene_west_office.jpg` | `1280×720` (16:9) | 1F 西侧办公室保险柜开柜瞬间 | 历史既有素材（第 29 批提交） | 历史既有裁剪图；原直链待核补 | 同上 |
| `rpd-demo` | `games/rpd-demo/public/img/scene_watchman.jpg` | `1280×720` (16:9) | 警卫室受伤警员特写（已裁去字幕与水印） | https://www.gamersky.com/handbook/201901/1148410_4.shtml | http://img1.gamersky.com/image2019/01/20190125_syj_380_13/image077.jpg | 同上 |
| `rpd-demo` | `games/rpd-demo/public/img/scene_operations.jpg` | `1280×720` (16:9) | 西翼办公区 Welcome Leon 标牌与桌柜（已裁去 HUD/水印） | https://www.gamersky.com/handbook/201901/1148410_7.shtml | http://img1.gamersky.com/image2019/01/20190125_syj_380_13/image149.jpg | 同上 |
| `rpd-demo` | `games/rpd-demo/public/img/scene_dark_room.jpg` | `1280×720` (16:9) | 暗房红灯与冲洗区（已裁去水印） | https://www.gamersky.com/handbook/201901/1148410_8.shtml | http://img1.gamersky.com/image2019/01/20190125_syj_380_13/image199.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_main_hall_1f.jpg` | `1280×720` (16:9) | 1F 中央大厅全景（已裁去水印） | https://www.gamersky.com/handbook/201901/1148410_4.shtml | http://img1.gamersky.com/image2019/01/20190125_syj_380_13/image039.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_main_hall_1f_open.jpg` | `1280×720` (16:9) | 三枚徽章嵌入后的女神像底座 | https://www.vg247.com/resident-evil-2-remake-lion-maiden-unicorn-statue-puzzle-solutions-three-medallions | 攻略页已核验（客户端渲染媒体，原 CDN 直链待核补） | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_east_corridor_1f.jpg` | `1280×720` (16:9) | 1F 东侧走廊倒柜挡路实景（裁去底部 12% 水印） | https://www.gamersky.com/handbook/201901/1148410_4.shtml | http://img1.gamersky.com/image2019/01/20190125_syj_380_13/image057.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_watchmans_room.jpg` | `1280×720` (16:9) | 马文与卷帘门剧情（已裁去字幕与水印） | https://www.gamersky.com/handbook/201901/1149490_3.shtml | http://img1.gamersky.com/image2019/01/20190129_syj_380_1/image046.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_east_office_1f.jpg` | `1280×720` (16:9) | 1F 东侧办公室沙发与桌台实景（裁去底部 12% 水印） | https://www.gamersky.com/handbook/201901/1148410_13.shtml | http://img1.gamersky.com/image2019/01/20190125_syj_380_13/image324.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_east_fire_escape.jpg` | `1280×720` (16:9) | 1F 东侧防火梯雨夜场景（裁去底部 12% 水印） | https://www.gamersky.com/handbook/201901/1148410_12.shtml | http://img1.gamersky.com/image2019/01/20190125_syj_380_13/image314.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_reception_1f.jpg` | `1280×720` (16:9) | 1F 西侧卷帘门电箱与接待处入口（裁去底部 12% 水印） | https://www.gamersky.com/handbook/201901/1148410_5.shtml | http://img1.gamersky.com/image2019/01/20190125_syj_380_13/image085.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_operations_room.jpg` | `1280×720` (16:9) | 1F 作战室黑板与地图全景（裁去底部 12% 水印） | https://www.gamersky.com/handbook/201901/1148410_5.shtml | http://img1.gamersky.com/image2019/01/20190125_syj_380_13/image109.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_west_hallway_1f.jpg` | `1280×720` (16:9) | 1F 西侧走廊雷雨高窗（裁去底部 12% 水印） | https://www.gamersky.com/handbook/201901/1148410_8.shtml | http://img1.gamersky.com/image2019/01/20190125_syj_380_13/image179.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_west_office.jpg` | `1280×720` (16:9) | 办公桌 Leon S. Kennedy 铭牌与弹匣（已裁去水印） | https://www.gamersky.com/handbook/201901/1148410_7.shtml | http://img1.gamersky.com/image2019/01/20190125_syj_380_13/image173.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_safety_deposit_room.jpg` | `1280×720` (16:9) | 1F 保管室按键终端与台面巡检表（已裁去水印） | https://www.gamersky.com/handbook/201901/1148410_6.shtml | http://img1.gamersky.com/image2019/01/20190125_syj_380_13/image123.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_dark_room_1f.jpg` | `1280×720` (16:9) | 暗房安全屋打字机与存档台（已裁去水印） | https://www.gamersky.com/handbook/201901/1148410_8.shtml | http://img1.gamersky.com/image2019/01/20190125_syj_380_13/image187.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_main_hall_2f.jpg` | `1280×720` (16:9) | 2F 大厅二层狮子雕像底座（4K 原图无水印缩放） | https://www.vg247.com/resident-evil-2-remake-lion-maiden-unicorn-statue-puzzle-solutions-three-medallions | https://assetsio.gnwcdn.com/resident-evil-2_20190116095801.png | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_waiting_room_2f.jpg` | `1280×720` (16:9) | 2F 候客室茶几与皮沙发（裁去底部 12% 水印） | https://www.gamersky.com/handbook/201901/1148410_12.shtml | http://img1.gamersky.com/image2019/01/20190125_syj_380_13/image280.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_shower_room_2f.jpg` | `1280×720` (16:9) | 2F 淋浴间更衣柜走廊（裁去底部 12% 水印） | https://www.gamersky.com/handbook/201901/1148410_14.shtml | http://img1.gamersky.com/image2019/01/20190126_syj_380_14/image009.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_stars_office_2f.jpg` | `1280×720` (16:9) | 2F S.T.A.R.S. 队长办公室与电池盒（裁去底部 12% 水印） | https://www.gamersky.com/handbook/201901/1148410_14.shtml | http://img1.gamersky.com/image2019/01/20190126_syj_380_14/image015.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_lounge_2f.jpg` | `1280×720` (16:9) | 2F 休息室独角兽雕像（替换原带 Eurogamer 水印错图，裁去底部 12% 水印） | https://www.gamersky.com/handbook/201901/1148410_11.shtml | http://img1.gamersky.com/image2019/01/20190125_syj_380_13/image259.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_library_2f.jpg` | `1280×720` (16:9) | 2F 图书室阅览长桌（裁去底部 12% 水印） | https://www.gamersky.com/handbook/201901/1148410_11.shtml | http://img1.gamersky.com/image2019/01/20190125_syj_380_13/image251.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_west_stairs_3f.jpg` | `1280×720` (16:9) | 3F 西侧楼梯走廊与通道（裁去底部 12% 水印） | https://www.gamersky.com/handbook/201901/1148410_9.shtml | http://img1.gamersky.com/image2019/01/20190125_syj_380_13/image225.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_west_storage_3f.jpg` | `1280×720` (16:9) | 3F 西侧储藏室（C4 爆破前，裁去底部 12% 水印） | https://www.gamersky.com/handbook/201901/1148410_10.shtml | http://img1.gamersky.com/image2019/01/20190125_syj_380_13/image235.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_west_storage_3f_blasted.jpg` | `1280×720` (16:9) | 3F 西侧储藏室（C4 爆破后倒柜缺口，裁去底部 12% 水印） | https://www.gamersky.com/handbook/201901/1148410_15.shtml | http://img1.gamersky.com/image2019/01/20190126_syj_380_14/image037.jpg | 同上 |
| `rpd-prologue` | `games/rpd-prologue/public/img/scene_maiden_chamber_3f.jpg` | `1280×720` (16:9) | 3F 少女雕像密室全景（重采并裁去底部 12% 水印） | https://www.gamersky.com/handbook/201901/1148410_15.shtml | http://img1.gamersky.com/image2019/01/20190126_syj_380_14/image039.jpg | 同上 |

用途声明：这些图片来自公开攻略，按用户决定仅用于个人学习与测试；若项目日后公开发布，须替换为已授权素材并保留来源署名。

### 4. 热点坐标视觉校准说明

已对 `rpd-demo`（3 处新实景图）与 `rpd-prologue`（全部 20 房间 + 2 变体）生成 10% 坐标系网格叠加图逐张核查并校准 `region.yaml` 中的 `pin: [x, y]` 百分比坐标（使物件光点落于对应实体、门道光点落于对应通道且相互拉开间距）；如需结合个人偏好进一步微调，运行 `pnpm workbench` 拖拽光点并保存即可（保留 YAML 注释写回）。

## 四、图文验收 · `rpd-demo`（7 房间 RPD 初期流程）

截图目录：`docs/verification-report-assets/`。场景素材策略：7 个房间全部使用 RE2 攻略截图并统一裁为 16:9（其中警卫室、指挥室、暗房为本次按攻略替换）；来源与用途声明见第三节。

### 1. 标题页与中央大厅

![标题页](verification-report-assets/01-title.png)

标题页提供开始/读档入口；右侧 HUD 顶部显示「1F · 浣熊市警局（7 房间 · 开局 30 分钟）」与三个进度胶囊：警官笔记本 0/1、一楼地图 0/1、章节进度 0/3。

![中央大厅](verification-report-assets/02-main-hall.png)

默认位于「1F 中央大厅」，加载 `scene_main_hall.jpg`。左侧 16:9 房间视觉窗显示热点，右侧为说话人卡、对白、当前目标、道具横条与随身物栏，初始目标为调查前台电脑。

![前台电脑监控](verification-report-assets/03-laptop-camera.png)

点击前台电脑热点后，监控画面中东侧警员呼救的对白写入日志，目标推进为「进入东侧走廊救下艾略特」，并出现蓝色闪光演出。

![东侧走廊揭示](verification-report-assets/04-east-hall-revealed.png)

拉下 Keep Out 卷帘门开关后退回平面图，东侧走廊节点由未知转为可达，虚线道路与前沿标记出现，验证了「先写状态后播演出」与地图迷雾解锁链路。

### 2. 东侧走廊与警官笔记本

![东侧走廊](verification-report-assets/05-east-hall.png)

进入东侧走廊，加载 `scene_east_hall.jpg`；倒柜、记者室、女厕与警卫室防火门热点均在 16:9 画布内正确落点。

![警卫室救援前](verification-report-assets/06-watchman-before.png)

警卫室防火门下传来呼救，本次已替换为 RE2 警卫室实景截图，热点标记与说话人卡正常渲染。

![救下艾略特获得笔记本](verification-report-assets/07-elliot-notebook.png)

救下艾略特后「警官笔记本」进度变为 1/1，随身物栏新增该道具，章节进度推进；日志写明笔记本中画着狮子、独角兽、少女三座雕像的线索。

### 3. 战斗小刀与西侧通路

![马文交付战斗小刀](verification-report-assets/08-knife-item-banner.png)

带笔记本回大厅与马文对话后，右下出现「获得道具：战斗小刀 ×1」横幅，随身物栏同步更新；一次性拾取守卫确保重复点击不会再次发放。

![西侧接待区揭示](verification-report-assets/09-map-reveals-reception.png)

用战斗小刀划开电箱黄胶带后退回平面图，西侧接待区与指挥室节点显现，验证第二道门禁（需战斗小刀）确实拦截并解锁。

![西侧接待区](verification-report-assets/10-reception.png)

进入接待区加载 `scene_reception.jpg`，长椅补给热点可见；日志记录了补给拾取与吊尸氛围。

### 4. 一楼地图与办公室谜题

![黑板取下一楼地图](verification-report-assets/11-one-floor-map.png)

指挥室黑板交互后「一楼地图」进度变为 1/1，随身物栏新增该道具，目标推进为进入西侧办公室解两道锁。

![西侧办公室](verification-report-assets/12-west-office.png)

办公室加载 `scene_west_office.jpg`，办公桌（NED 字锁）与角落保险柜（9-15-7）两个热点落点正确，HUD 当前目标写明两道锁的提示。

![NED 密码锁错误反馈](verification-report-assets/13-ned-lock-error.png)

办公桌字符锁弹窗输入 `BAD` 后给出错误提示，`event.rpd_d_desk_open` 保持 false；谜题失败分支不会推进状态。

![NED 正确解锁获得装弹器](verification-report-assets/14-speed-loader.png)

改输 `NED` 后抽屉弹开，获得「快速装弹器」，道具横幅与随身物栏同步刷新。

![保险柜三转盘](verification-report-assets/15-safe-dials.png)

保险柜弹窗为 `safe` 模式：三个转盘标注「左转 1 / 右转 2 / 左转 3」，范围 1–15，提示「左 9 · 右 15 · 左 7」。

![保险柜错误反馈](verification-report-assets/16-safe-error.png)

输入 `1-1-1` 后显示错误提示，保险柜保持锁闭，验证负面门禁分支。

![保险柜正确开启获得腰包](verification-report-assets/17-hip-pouch.png)

输入 `9-15-7` 后柜门弹开，获得「腰包」；NED 桌锁与保险柜双条件满足后「办公室」目标完成，目标推进为前往暗房。

### 5. 暗房终局与存读档

![暗房](verification-report-assets/18-dark-room.png)

进入暗房加载 RE2 暗房实景截图，红灯 Safe Light 氛围、打字机热点与完整道具栏可见。

![第一章完成](verification-report-assets/19-chapter-one-complete.png)

点击打字机后触发通关演出：章节进度 3/3，目标区显示「已完成 暗房红灯亮起……」，随身物栏保留全部关键道具，任务 `rpd_demo_escape` 完成。

![存读档槽位](verification-report-assets/20-save-slots.png)

存档弹窗列出自动存档与多个手动槽位；保存槽位 1 后在新浏览器上下文读取，房间位置（暗房）、旗标（笔记本/NED/保险柜均为 true）与 7 件道具完整恢复。

### 6. 紧凑布局

![900×600 紧凑布局](verification-report-assets/21-compact-900x600.png)

视口缩至 `900×600` 后，左侧平面图/房间舞台与右侧 HUD 仍不重叠，场景窗保持可读尺寸，进度胶囊、目标与随身物栏完整显示。

### 7. `rpd-demo` 还原度对照

| 攻略节点 | 实现 | 截图 |
| --- | --- | --- |
| 大厅前台电脑监控显示东侧警员呼救 | `rpd_d_act_laptop` + 蓝色闪光 + 目标推进 | 03 |
| 拉 Keep Out 卷帘门进入东侧走廊 | 道路 `unlock.rpd_d_east_shutter` 门禁 + 地图揭示 | 04、05 |
| 推倒柜、记者室弹药、女厕急救喷雾 | 三个一次性拾取/调查热点 | 05 |
| 警卫室救艾略特得 Officer's Notebook | `rpd_d_act_elliot` + 道具与进度胶囊 | 07 |
| 回大厅马文给 Combat Knife | `rpd_d_act_marvin`（需笔记本，防重复守卫） | 08 |
| 战斗小刀划开西侧电箱黄胶带 | `rpd_d_act_west_shutter` + 道路门禁 | 09 |
| 接待区补给与指挥室黑板取 1F 地图 | `rpd_d_act_rec_aid` + `rpd_d_act_board` | 10、11 |
| 办公桌左锁 NED → Speed Loader | `puzzle-lock` code 模式 + 错误/正确分支 | 13、14 |
| 保险柜 9 左 -15 右 -7 左 → Hip Pouch | `puzzle-lock` safe 模式 + 错误/正确分支 | 15、16、17 |
| 暗房打字机存档结束第一章 | `rpd_d_act_typewriter` + 任务完成演出 | 19 |

## 五、图文验收 · `rpd-prologue`（三层 20 房间）

截图目录：`docs/verification-report-assets/prologue/`。本包已将全部 20 个房间与 2 个状态变体（共 22 张场景图）统一替换为 `1280×720` 去水印 RE2 实景 JPG，并删除全部旧 SVG 场景标题卡。启用 `puzzle-lock`、`item-combine`、`status-resource` 三个模块。

### 1. 初始状态与三层地图

![标题页](verification-report-assets/prologue/01-title.png)

标题页显示「浣熊市警局 · 三徽章立体回环」副标题，已进入 1F–3F 立体箱庭。

![大厅初始状态栏](verification-report-assets/prologue/02-hall-initial-hud.png)

HUD 顶部显示「R.P.D. 1F–3F · 三徽章闭环」与徽章 0/3、黑桃门 0/3 胶囊；`BIOMETRIC STATUS` 为 FINE 100%，并显示战斗小刀耐久 3。

![三层地图标签](verification-report-assets/prologue/03-three-floor-map.png)

平面图模式提供 `1F / 2F / 3F` 三个楼层标签；切到 3F 时仅显示已探索节点与未知迷雾节点，跨层道路用独立连线表达。

![前台监控](verification-report-assets/prologue/04-laptop-camera.png)

点击前台电脑触发东侧警员呼救，目标推进并出现监控画面演出。

### 2. 档案线索册与地图完成度

![档案解锁横幅](verification-report-assets/prologue/05-file-banner.png)

警卫室救下艾略特时提供「硬扛」选项（扣 30 HP → 70% FINE），解锁《警官笔记本》并显示档案横幅。

![档案册简图](verification-report-assets/prologue/06-files-modal-diagram.png)

按 `F` 打开档案册，列出已解锁档案与狮子/独角兽/少女三徽章线索卡，SVG 简图正确加载，支持翻页。

![地图完成度着色](verification-report-assets/prologue/07-map-status-cleared.png)

警卫室节点显示为蓝色「已清空」，中央大厅仍为红色「未完成」，多楼层房间完成度与状态着色链路生效。

![战斗小刀耐久](verification-report-assets/prologue/08-knife-durability.png)

回大厅向马文领到战斗小刀，HUD 显示耐久 3；后续脱身与丢弃关键道具前耐久递减。

### 3. 任务日志、对话回顾与四类机关

![任务日志](verification-report-assets/prologue/09-quest-log.png)

按 `J` 打开任务日志，当前目标与已完成进度分栏显示。

![对话回顾搜索](verification-report-assets/prologue/10-backlog-search.png)

按 `L` 打开对话回顾，搜索「艾略特」可过滤并定位历史对白。

![保险柜转盘](verification-report-assets/prologue/11-safe-dials.png)

西侧办公室保险柜为 `safe` 模式：三个转盘按「左 9 · 右 15 · 左 7」提示输入，错误组合不推进状态。

![按键终端损坏键](verification-report-assets/prologue/12-keypad-disabled-keys.png)

保管室按键终端为 `keypad` 模式，`2`、`3` 键标记「缺失」并禁用，正确编号 `106` 可开柜——四种机关锁中的最后一类独立生效。

### 4. 道具生命周期与上层回环

![证物箱组合前](verification-report-assets/prologue/13-inventory-combine.png)

按 `I` 打开证物箱，电子装置与 9V 电池同时存在时组合按钮点亮。

![合成 C4 引爆器](verification-report-assets/prologue/14-c4-combined.png)

组合后抽屉自动关闭，道具横幅显示 C4 引爆器，侧栏出现对应图标；用于炸开 3F 路障。

![三层地图](verification-report-assets/prologue/15-third-floor-map.png)

从 2F 楼梯抵达 3F 后，地图标签切换到三层，房间节点与跨层连线按当前楼层渲染。

![黑桃钥匙耗尽丢弃](verification-report-assets/prologue/16-exhausted-key-discard.png)

三道黑桃门全部开启后，证物箱把黑桃钥匙标记为「已用尽」，点击丢弃后从随身物栏移除——验证道具使用/丢弃生命周期。

### 5. 终局、存档与紧凑布局

![三徽章终局](verification-report-assets/prologue/17-three-medallions-finale.png)

嵌入狮子/独角兽/少女三枚徽章后，中央大厅切换为「秘道开启」场景；徽章 3/3、黑桃门 3/3，任务显示「已完成」，状态恢复 FINE 100%。

![终局地图清空](verification-report-assets/prologue/18-final-map-cleared.png)

回到平面图，中央大厅节点变为蓝色「已清空」，三层回环全部走通。

![存读档槽位](verification-report-assets/prologue/19-save-slots.png)

手动存档至 `slot-1`，弹窗列出自动存档与多个手动槽位。

![v2 存档跨页面恢复](verification-report-assets/prologue/20-reloaded-v2-save.png)

新页面读档后房间、旗标、5 份已解锁档案与道具完整恢复；e2e 同时断言 `schemaVersion: 2` 与 `secret_opened: true`。

![900×600 紧凑布局](verification-report-assets/prologue/21-compact-900x600.png)

视口缩至 `900×600` 后无水平溢出，地图舞台与右侧 HUD 不重叠，楼层标签与状态胶囊仍可见。

### 6. `rpd-prologue` 机制覆盖对照

| 机制 | 验证点 | 截图 |
| --- | --- | --- |
| 三层地图与跨层路由 | 1F/2F/3F 标签、楼梯直降、房间状态着色 | 03、07、15、18 |
| 四类机关锁 | code / safe / keypad（含损坏键）/ symbols 的错误与正确分支 | 11、12（另见 e2e） |
| 档案线索册 | 解锁档案、SVG 简图、翻页 | 05、06 |
| 任务日志与对话回顾 | `J` / `L` 快捷键、搜索过滤 | 09、10 |
| 状态资源 | FINE 100% → 70% → 35% → 90% → 100% 的选择与治疗链路 | 02、05、17（另见 e2e） |
| 道具生命周期 | 组合、耐久递减、用尽丢弃 | 08、13、14、16 |
| v2 存档 | 跨页面恢复、`schemaVersion: 2`、5 份档案 | 19、20 |

## 六、跨游戏覆盖矩阵

| 游戏 | 静态校验 | 谜题图 | 单测 | 无头通关 | 生产构建 | 浏览器 e2e | 图文截图 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `amber-lighthouse` | 通过 | 通过 | 通过 | 18 步 | — | — | — |
| `rpd-demo` | 通过 | 通过 | 通过 | 33 步 | 通过 | 通过 | 21 张 |
| `rpd-prologue` | 通过 | 通过 | 通过 | 176 步 | 通过 | 通过 | 21 张 |

## 七、复现命令

```powershell
# 全量门禁
pnpm validate -- --all --strict
pnpm export:schemas -- --check
pnpm graph -- --all --check
pnpm typecheck
pnpm lint
pnpm test
pnpm test:walkthrough -- --all

# 默认包 rpd-demo：生产构建 + e2e
pnpm build
pnpm test:e2e -- --production

# 第三包 rpd-prologue：生产构建 + e2e（构建脚本未内置该包，需手动指定 GAME）
$env:GAME='rpd-prologue'
pnpm exec vite build
node --experimental-strip-types tests/e2e/rpd-prologue.mjs --production
Remove-Item Env:GAME

# 单游戏独立发布包与洁净度审计
pnpm release -- --game rpd-demo --zip
pnpm release -- --game rpd-prologue --zip
```

截图为一次性采集产物，不参与门禁；如需重采，可在生产预览服务启动后按第三至第五节的交互路径用 Playwright 覆盖 `docs/verification-report-assets/` 与 `docs/verification-report-assets/prologue/` 内同名文件。

## 八、已知非阻塞提示

1. 构建输出来自 `zod@4.6.7` 的 Rollup 注释告警（`v4/core/util.js:400`、`v4/core/regexes.js:74`），Rollup 会自动移除该注释，不影响产物与运行。
2. 多条 `ExperimentalWarning: Type Stripping is an experimental feature` 来自 Node 22 直接执行 `.ts` 工具脚本，属于环境提示，所有命令退出码均为 0。
3. 本次入库的全部 29 张 RE2 实景场景图均来自公开图文攻略，按用户决定仅用于个人学习与内部测试；报告保留逐图来源链接与授权边界声明，若项目日后公开发布须替换为已授权素材并保留来源署名。`rpd-prologue` 全 20 房间 / 22 张场景图已无 SVG 标题卡残留，均受 `validate --all --strict` 与 `tests/e2e/rpd-prologue.mjs` 双重校验守护。

---

## 九、MVP 收口迭代验证增补（第 48–53 批 · 克莱尔表关 1F 12 房间）

- **补充验证范围**：
  - **阶段 1（第 48 批）**：Schema 新增 `strictAssets`、`acquireMode`、`hotspot.closeupImage/closeupCaption`、`location.allowReuseImage`，同步 `schemas/*.schema.json`；校验器新增 `--strict-assets` 与 `--asset-report` 缺口清单导出及 `# closeup:` 静态校验。
  - **阶段 2（第 49–50 批）**：新增 `AcquireModal.vue`（关键道具/档案确认弹窗队列）、`ToastStack.vue`（可悬停暂停、点击跳转的提示栈）、未读道具红点、系统获取记录写入 `BacklogModal`、三层画面特写同步（`# closeup:` + 切房/切地图/读档清零）、`SettingsModal.vue`（语速/减弱动效与闪屏/Toast 时长，不含音频）及 `InventoryModal` `✦ 可合成` 徽标与 `StatusHudSlot` 3 格小刀耐久条。
  - **阶段 3a（第 51–52 批）**：更新 [docs/art-spec.md](art-spec.md)，落盘首批 3 张 256×256 写实 WebP 图标（`combat_knife.webp`、`green_herb.webp`、`roll_film.webp`），为 `rpd-prologue` 全部 9 件道具与 5 份档案配置 `acquireMode`，并导出精确待补清单 [docs/rpd-prologue-asset-gaps.md](rpd-prologue-asset-gaps.md)（其余 27 张写实资产待生图配额恢复或外部素材到位后补齐并开启 `strictAssets: true`）。

### 1. 本轮新增 MVP 验收截图（`docs/verification-report-assets/prologue-mvp/`）

| 编号 | 文件 | 验证点 |
| --- | --- | --- |
| 01 | [01-title-settings.png](verification-report-assets/prologue-mvp/01-title-settings.png) | 标题页打开偏好设置弹窗（语速 / 减弱动效 / Toast 时长） |
| 02 | [02-acquire-file-modal.png](verification-report-assets/prologue-mvp/02-acquire-file-modal.png) | `AcquireModal` 关键档案确认弹窗（含简图缩略图与“立即阅读”按钮） |
| 03 | [03-acquire-item-modal.png](verification-report-assets/prologue-mvp/03-acquire-item-modal.png) | `AcquireModal` 关键道具确认弹窗（256×256 写实 `combat_knife.webp` 与耐久 `3/3`） |
| 04 | [04-toast-supply.png](verification-report-assets/prologue-mvp/04-toast-supply.png) | `ToastStack` 普通补给悬停暂停卡片（点击跳转证物箱并消除未读红点） |
| 05 | [05-inventory-combinable.png](verification-report-assets/prologue-mvp/05-inventory-combinable.png) | `InventoryModal` 绿草+红草 `✦ 可合成` 徽标与新 WebP 图标加载 |
| 06 | [06-settings-hud.png](verification-report-assets/prologue-mvp/06-settings-hud.png) | 局内偏好设置弹窗开启瞬间显示/减弱动效/7 秒 Toast 并写入 `localStorage` |
| 07 | [07-compact-900x600.png](verification-report-assets/prologue-mvp/07-compact-900x600.png) | `900×600` 紧凑屏右侧系统按钮自动换行不裁切、无水平溢出 |

### 2. 本轮最终门禁与发布审计结果

- `pnpm validate -- --all --strict`：三包 0 error / 0 warning（`amber-lighthouse` 5 房、`rpd-demo` 7 房、`rpd-prologue` 12 房 82 Ink knots）。
- `pnpm export:schemas -- --check`：6 schemas synced；`pnpm graph -- --all --check`：三包可达无死锁。
- `pnpm typecheck && pnpm lint`：0 error / 0 warning（76 文件）。
- `pnpm test`：41/41 单元测试全部通过（含 `--strict-assets`、`# closeup:` 与三层同步单测）。
- `pnpm test:walkthrough -- --all`：`amber-lighthouse` 18 步、`rpd-demo` 33 步、`rpd-prologue` 83 步全部通过。
- `pnpm test:e2e -- --production` & `pnpm test:e2e:demo`：均无控制台/页面/请求错误通过。
- `pnpm release -- --game rpd-prologue --zip` & `pnpm release -- --game amber-lighthouse`：均 `audit=CLEAN`（`rpd-prologue` 32 文件 1271 KB / zip 910 KB；`amber-lighthouse` 17 文件 435 KB，零禁用模块残留）。
