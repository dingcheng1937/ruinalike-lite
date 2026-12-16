# 图文攻略驱动关卡快速迭代工作流（Guide-to-Level SOP）

本文档沉淀「**先借用完整图文攻略实机截图跑通高密度互动与多拍纯视觉演出，待流程手感定稿后再按台账同名替换为正式美术**」的标准化作业流程。配套规格见 [art-spec.md](art-spec.md) 与 [rpd-modification-workflows.md](rpd-modification-workflows.md)。

---

## 一、核心原则

1. **双层视觉构图**：
   - **16:9 房间底图**只负责表达房间整体空间与主要大区域锚点；
   - **热点特写 / 多拍分镜图**承担一切小物件、线索纸条、机关正面与剧情关键瞬间（允许先使用带水印、箭头或原作 UI 的攻略实机图，只要**画面内容与文字描述严格一致**）。
2. **语义化文件名 + 同名覆盖**：
   - 所有导入的参考图均以正式语义化路径输出至 `games/<id>/public/img/...`（如 `img/closeups/elliot_pull_start.jpg`），并全程保持 `strictAssets: true` 通过；
   - 原始截图与下载缓存存放在 `.asset-gen/<id>/`（已被 `.gitignore` 忽略），不污染 Git 仓库；
   - 未来制作正式美术时，只需按台账**同名覆盖**目标文件并把清单 `status` 改为 `final`，**零 YAML/Ink 返工**。
3. **纯视觉演出红线**：严格遵守项目音频冻结红线，不引入任何音频功能，氛围与节奏通过 `# closeup:`、`# beat`、`# shake:`、`# flash:` 与立绘情绪实现。

---

## 二、标准六步作业流

### 第 1 步：拆解逐房镜头与互动台账
针对每个房间列出四栏对照表，确保“每句描述均有图可依”：
- **空间底图 / 状态变体**：进入房间看到什么全景（例如：门落前 vs 门落后）；
- **关键互动与环境点（推荐每房 5–8 点）**：热点位置、悬停提示、对应 `closeupImage`；
- **多拍演出脚本**：高潮事件拆分几个视觉节拍（每拍对应哪张特写图、哪次 `# flash` / `# shake`）；
- **档案与分支**：哪些调查点解锁补充档案（氛围档案用 `acquireMode: toast` 保持流畅）。

### 第 2 步：编写参考图清单 `.asset-gen/<game>/ref-manifest.yaml`
```yaml
game: rpd-prologue
entries:
  - target: img/scene_watchmans_room.jpg
    kind: scene          # scene -> 1280x720 (<=150KB) | closeup / puzzle -> 960x540 (<=120KB)
    status: ref          # ref（攻略参考图）| final（正式美术）
    source: https://example.com/walkthrough/watchman.jpg
    referer: https://example.com/
    crop: center         # 可选：center | top | bottom
    note: 1F 警卫室：卷帘门下艾略特实机全景
```

### 第 3 步：一键规范化导入与台账检查
```powershell
pnpm ingest:ref -- --game rpd-prologue            # 下载/读取源图 -> 裁切 16:9 -> 压缩写入 public/img/
pnpm ingest:ref -- --game rpd-prologue --status   # 查看 ref 与 final 统计及待替换清单
pnpm ingest:ref -- --game rpd-prologue --only scene_watchmans_room  # 局部重导单张
```
> 注：导出后务必直接打开或用图像工具抽检关键底图与谜题图，确认**无张冠李戴**、**无答案剧透**。

### 第 4 步：编写 YAML 与 Ink 多拍演出
- **静态热点特写**：在 `region.yaml -> locations[].hotspots[]` 配置 `closeupImage` 与 `closeupCaption`；
- **剧情分拍切换**：在 `ink/*.ink` 中配合 `# closeup:`、`# shake: light|heavy`、`# flash: white|red|blue|amber` 与 `# beat: <按钮文案>` 实现逐拍推进；
- **状态安全**：先调用 `set_flag` / `add_item` / `unlock_file`，再触发演出标签；所有 knot 以 `-> DONE` 结尾。

### 第 5 步：工作台校准 `pin` 与全量门禁
1. 运行 `pnpm verify:manual -- -Workbench` 打开工作台，拖拽校准热点 `pin` 坐标并保存；
2. 跑通全量门禁与生产闭环 E2E：
```powershell
pnpm validate -- --all --strict && pnpm export:schemas -- --check && pnpm graph -- --all --check && pnpm typecheck && pnpm lint && pnpm test && pnpm test:walkthrough -- --all
pnpm build && pnpm test:e2e -- --production
```

### 第 6 步：流程定稿后的正式美术替换
1. 执行 `pnpm ingest:ref -- --game <id> --status` 导出所有 `REF` 清单；
2. 正式美术产图后覆盖 `games/<id>/public/<target>`（或在 `ref-manifest.yaml` 将 `source` 指向高清原图、`status` 改为 `final` 后重跑 `pnpm ingest:ref -- --force`）；
3. 再次运行 `pnpm validate -- --strict --strict-assets` 与人工实机抽检即可发布。
