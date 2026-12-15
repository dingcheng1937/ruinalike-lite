# AI 美术资产规格与构图规范（Art Spec）

本文档为 `ruinalike-lite` 的视觉资产唯一制作标准，直接对齐静态校验器（[tools/validator/core.ts](../tools/validator/core.ts) 与 [tools/validator/image-dimensions.ts](../tools/validator/image-dimensions.ts)）的机器校验规则。AI 生图、人工修图或占位素材生成前必须对照本规范执行，以避免返工。

---

## 一、资产规格总表

| 资产类别 | YAML 引用路径 | 命名约定 | 格式 | 尺寸 / 比例要求 | 体积上限 |
| --- | --- | --- | --- | --- | --- |
| **房间场景图** | `region.yaml -> locations[].sceneImage` | `img/scene_<room>.jpg` | JPEG / WebP / PNG / SVG | **16:9（允许误差 ±0.02）**；光栅图 **≥ 640×360**（推荐 `1280×720`） | **≤ 512 KB**（光栅图） |
| **场景状态变体** | `region.yaml -> locations[].variants[].sceneImage` | `img/scene_<room>_<state>.jpg`（如 `_open`、`_lit`、`_blasted`） | JPEG / WebP / PNG / SVG | **16:9（允许误差 ±0.02）**；光栅图 **≥ 640×360**；需保持与基准图一致的相机机位与焦距 | **≤ 512 KB**（光栅图） |
| **机关特写图** | `region.yaml -> puzzles.<id>.image` | `img/puzzles/<id>.jpg` 或 `img/scene_<room>_puzzle.jpg` | JPEG / WebP / PNG（严格模式禁止 SVG） | **16:9（±0.02）或 4:3（±0.02）**二选一；光栅图 **≥ 480×360**（推荐 `960×540`） | **≤ 512 KB**（推荐 ≤ 150 KB） |
| **互动特写层** | `ink/*.ink -> # closeup:` / `hotspots[].closeupImage` | `img/closeups/<id>.jpg` | JPEG / WebP / PNG | **16:9（±0.02）或 4:3（±0.02）**；光栅图 **≥ 480×360**（推荐 `960×540`） | **≤ 512 KB**（推荐 ≤ 150 KB） |
| **角色立绘 & 情绪差分** | `region.yaml -> speakers.<id>.portrait` / `speakers.<id>.portraits.<mood>` | `img/portraits/<name>_<mood>.webp` | WebP / PNG（严格模式禁止 `< 1 KB` 极简 SVG） | **1:1 头像裁切**（推荐 `256×256`，最小 `128×128`） | **≤ 256 KB**（推荐 ≤ 80 KB） |
| **道具图标** | `items.yaml -> items.<id>.icon` | `img/icons/<id>.webp` | WebP / PNG（严格模式禁止 `< 1 KB` 极简 SVG） | **1:1**（推荐 `256×256`，最小 `64×64`） | **≤ 128 KB**（推荐 ≤ 64 KB） |
| **档案插图 / 简图** | `files.yaml -> files.<id>.pages[].diagram` | `img/diagrams/<id>.svg` | SVG / 轻量光栅 | 弹窗内按 `object-fit: contain` 自适应展示（最大高度 `240px`） | — |
| **楼层平面图底图** | `region.yaml -> map.image` / `maps[].image` | `img/map_<floor>.svg` | SVG | `viewBox` 与 `maps[].size`（如 `[1152, 864]`）严格一致 | — |

> **说明**：所有资产路径均相对于 `games/<game-id>/public/`，禁止放置未被 YAML 引用的孤立文件（`pnpm validate -- --strict` 会将未引用文件报告为 `UNUSED_ASSET`）。

---

## 二、16:9 场景构图安全区与热点对齐规范

表现层（[SceneOverlay.vue](../packages/core/components/SceneOverlay.vue)）以不裁切的 `aspect-ratio: 16 / 9` 画框完整呈现场景图，并将热点的 `pin: [x, y]`（0–100 百分比坐标）直接叠加于画面之上：

1. **核心可交互物件安全区**：
   - 水平方向建议落在 **`x: 15% – 85%`**，垂直方向建议落在 **`y: 22% – 80%`**。
   - 避开最边缘 `0%–10%` 区域，以免受边缘暗角（vignette）或微幅 Ken Burns 推拉（最大放大 `1.05`–`1.06`）影响，也避免热点提示气泡（tooltip）贴边溢出。
2. **门道 / 出口构图**：
   - 左右两侧门道建议落在 `x: 10%–22%` 或 `x: 78%–90%`；
   - 纵深尽头通道或上下楼梯建议落在画面中上部纵深消失点附近（`y: 22%–48%`），便于玩家直觉区分 `◈ 物件线索` 与 `↪ 门道出口`。
3. **变体图机位一致性**：
   - 同一房间的状态变体（例如暗门开启 `_open`、墙体爆破 `_blasted`）**必须保持相同的相机机位、地平线高度与视场角（FOV）**，仅改变局部机关/门洞状态，防止切换变体后既有 `pin` 坐标漂移。
4. **机关特写图留白**：
   - 机关特写图在弹窗顶部以固定宽幅容器展示（支持 `imageHint` 底部暗化字幕条）。主体锁具/转盘应位于画面纵向中上部（`y: 15%–75%`），底部 `20%` 保持较暗或低信息密度以容纳字幕提示。

---

## 三、AI 生图 Prompt 模板与负面词清单

### 1. 房间场景图 Prompt 模板

```text
First-person environmental exploration scene, 16:9 widescreen composition,
<地点描述与年代风格，如 1998 dark moody police station main hall, rainy night>,
<核心可交互物件置于画面中景安全区，如 wooden reception desk on the right, stone statue at center-left>,
<出口门道清晰可见，如 double doors on far left wall>,
cinematic moody lighting, subtle volumetric fog, clean uncluttered foreground,
no characters blocking the focal props, high contrast readable silhouettes
```

### 2. 机关特写图 Prompt 模板

```text
Close-up macro photograph of a mechanical puzzle lock / dial mechanism,
<4:3 或 16:9 横构图>, <材质与锁具结构，如 tarnished brass three-letter combination padlock on oak drawer>,
centered subject in upper-middle frame, darker uncluttered bottom edge for UI caption,
dramatic directional flashlight lighting, realistic metallic texture
```

### 3. 必带负面词清单（Negative Prompt）

```text
watermark, signature, logo, text, UI overlay, HUD, border, letterbox, black bars,
split screen, collage, multi-panel grid, speech bubble, blurry, lowres, fisheye distortion
```

---

## 四、静态校验器错误码对照表

运行 `pnpm validate -- --strict`（或 `pnpm validate -- --all --strict`）时，图片资源会触发以下诊断码：

| 错误码 | 级别 | 触发条件 | 修复方式 |
| --- | --- | --- | --- |
| `ASSET_MISSING` | Error | YAML 中引用路径为空，或 `public/<path>` 文件不存在 | 检查拼写或补全对应资产文件 |
| `ASSET_IMAGE_INVALID` | Error | 场景图/机关图无法解析有效宽高（文件损坏、非图片或 SVG 缺少 `viewBox`/`width`+`height`） | 重新导出标准 JPEG/PNG/WebP 或为 SVG 补充 `viewBox` |
| `ASSET_ASPECT_RATIO_INVALID` | Error | 场景图（含变体）偏离 `16:9 ± 0.02`；或机关特写图既不满足 `16:9 ± 0.02` 也不满足 `4:3 ± 0.02` | 按标准比例裁切或重绘 |
| `ASSET_RESOLUTION_TOO_LOW` | Warning | 场景光栅图低于 `640×360`，或机关特写光栅图低于 `480×360`（`--strict` 下阻断） | 提升导出分辨率（场景推荐 `1280×720`） |
| `ASSET_FILE_TOO_LARGE` | Warning | 场景/机关/特写超过 `512 KB`、立绘超过 `256 KB` 或图标超过 `128 KB`（`--strict` 下阻断） | 使用 JPEG 质量 82–88 或 WebP 压缩 |
| `UNUSED_ASSET` | Warning | `public/` 下存在未被任何 YAML 或 Ink 引用的文件（`--strict` 下阻断） | 在对应 YAML/Ink 中引用或清理冗余文件 |
| `STRICT_ICON_PLACEHOLDER` | Error | `--strict-assets` 下道具图标为 `< 1 KB` 极简占位 SVG | 替换为写实 `256×256` WebP/PNG 图标 |
| `STRICT_PORTRAIT_PLACEHOLDER` | Error | `--strict-assets` 下角色立绘为 `< 1 KB` 极简占位 SVG | 替换为写实 `256×256` WebP/PNG 立绘与差分 |
| `STRICT_PUZZLE_IMAGE_MISSING` | Error | `--strict-assets` 下 `region.puzzles` 预设缺少 `image` | 为每个机关补全写实特写图 |
| `STRICT_PUZZLE_PLACEHOLDER` | Error | `--strict-assets` 下机关特写图使用了 SVG 占位 | 替换为写实光栅 `960×540` JPG/WebP |
| `STRICT_SCENE_IMAGE_REUSED` | Error | `--strict-assets` 下多个房间复用同一 `sceneImage` 且未声明 `allowReuseImage: true` | 为每个房间补齐独立场景图或显式声明 `allowReuseImage: true` |
| `STRICT_ACQUIRE_MODE_MISSING` | Error | `--strict-assets` 下 `items.yaml` 未显式声明 `acquireMode` | 显式标注 `modal`（关键道具）或 `toast`（普通补给） |
| `INK_UNKNOWN_CLOSEUP` | Error | Ink `# closeup:` 引用了不存在的 `public/` 资源路径 | 补齐对应 `img/closeups/` 特写图或修正路径 |
