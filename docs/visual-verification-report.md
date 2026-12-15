# Ruinalike Lite 可视部分开发图文验证报告（第 38–42 批）

- 验证日期：2026-12-15
- 验证对象：可视部分闭环（Phase 0–4，第 38–42 批）——AI 美术规格、场景转场与 Ken Burns/暗角/微光动效、机关特写图、立绘情绪差分与说话者演出、对话打字机渐显与一键快进
- 验证范围：AGENTS.md 全量门禁 → `rpd-demo` 与 `rpd-prologue` 生产构建与 Playwright 真实浏览器 E2E（覆盖 `prefers-reduced-motion: reduce` 与 `no-preference` 双动效模式）→ 8 张关键界面截图与脚本断言（`docs/visual-verification-assets/`）
- 环境：Node `v22.14.0`、pnpm `10.33.2`、Playwright `1.59.0` Chromium headless（`rpd-prologue` 1280×800，`rpd-demo` 1280×720）
- 结论：**全部门禁与断言通过，无阻塞问题**；可视部分各阶段均已在真实浏览器中验证并留存截图。仅有构建侧依赖注释告警与 Node 类型剥离提示等非阻塞输出（见第七节）

---

## 一、交付清单对照（第 38–42 批）

| 批次 | 交付内容 | 关键落点 | 验证结论 |
| --- | --- | --- | --- |
| 第 38 批 | AI 美术规格文档（场景图/变体/机关特写/立绘差分/图标/档案简图/平面图底图；16:9 ±0.02、≥640×360、≤512KB；构图安全区、变体同机位、Prompt 模板与负面词、校验错误码对照） | `docs/art-spec.md`、`docs/ai-level-production-sop.md` | 文档落盘，SOP 生产前必读接入 |
| 第 39 批 | 场景切图转场（`scene-fade`）、Ken Burns 推拉、暗角 vignette、微光 flicker 动效；房间动效 Schema | `LocationDefSchema.motion/vignette`、`SceneOverlay.vue`、`base.css` | Schema 零漂移；E2E + 截图断言通过 |
| 第 40 批 | 机关预设特写图配置与弹窗渲染；`puzzle` 资源校验（16:9 或 4:3、光栅 ≥480×360、≤512KB） | `PuzzlePresetDefSchema.image/imageHint`、`PuzzleLockModal.vue`、`tools/validator/core.ts` | 有图/无图双向兼容 E2E 通过 |
| 第 41 批 | 立绘情绪差分（`# mood:`）、`portrait-swap` 过渡与说话者高亮脉冲；校验器情绪资源与标签检查 | `SpeakerDefSchema.portraits`、`LogEntrySchema.mood`、`ink-runtime.ts`、`NarrativeSidebar.vue` | 单测 + E2E 断言通过 |
| 第 42 批 | 纯表现层对话打字机渐显（22ms/字、多行排队、点击/空格一键快进，reduce 与批量注入直出） | `NarrativeSidebar.vue`、`base.css` | E2E 标准动效模式上下文通过 |

Schema 变更同步：`schemas/region.schema.json` 已同步导出，`export:schemas -- --check` 报告 6 份 Schema 零漂移。

---

## 二、全量门禁结果

执行命令：

```powershell
pnpm validate -- --all --strict && pnpm export:schemas -- --check && pnpm graph -- --all --check && pnpm typecheck && pnpm lint && pnpm test && pnpm test:walkthrough -- --all
```

| 门禁 | 结果 | 关键输出 |
| --- | --- | --- |
| `validate --all --strict` | 通过 | `amber-lighthouse`：5 locations / 5 roads / 17 Ink knots（72ms）；`rpd-demo`：7 / 6 / 31（110ms）；`rpd-prologue`：20 / 23 / 92（195ms）；0 错误 0 警告 |
| `export:schemas --check` | 通过 | `PASS export:schemas --check: 6 schemas synced` |
| `graph --all --check` | 通过 | `amber-lighthouse` 5/5 房间、5/5 道具、1/1 任务；`rpd-demo` 7/7、7/7、1/1；`rpd-prologue` 20/20、12/12、1/1 |
| `typecheck` | 通过 | `vue-tsc --noEmit` 与工具链 `tsc --noEmit -p tools/tsconfig.json` 均无错误 |
| `lint` | 通过 | `Found 0 warnings and 0 errors.`（72 文件 / 96 规则） |
| `test` | 通过 | 35/35 通过，0 fail / 0 skipped，耗时 2169.15 ms；含第 12 条 `LocationDefSchema` motion/vignette、第 13 条 `resolvePuzzlePreset` 特写图透传、第 14 条 `# mood` 解析、第 29 条机关特写校验、第 30 条立绘情绪与 `# mood` 校验 |
| `test:walkthrough --all` | 通过 | `amber-lighthouse` 18 步；`rpd-demo` 33 步；`rpd-prologue` 176 步（main 93 + `seg_m1_east_1f` 20 + `seg_m2_west_1f` 24 + `seg_m3_upper_medallions` 39） |

---

## 三、生产构建与浏览器 E2E

```powershell
# 默认包 rpd-demo
pnpm build && pnpm test:e2e -- --production

# 第三包 rpd-prologue
$env:GAME='rpd-prologue'; pnpm exec vite build; node --experimental-strip-types tests/e2e/rpd-prologue.mjs --production; Remove-Item Env:GAME
```

| 构建 | 结果 |
| --- | --- |
| `rpd-demo` | Vite 7.3.7，161 模块，2.35 s；`index.html` 0.42 kB（gzip 0.31 kB）、CSS `index-MRFMeUQn.css` 28.10 kB（gzip 6.10 kB）、JS `index-CmZcqRPZ.js` 409.93 kB（gzip 123.14 kB，map 1,787.15 kB）；按 `game.yaml` 仅打包 `puzzle-lock` |
| `rpd-prologue` | Vite 7.3.7，172 模块，1.73 s；`index.html` 0.42 kB（gzip 0.32 kB）、CSS `index-DEA7BPoG.css` 31.08 kB（gzip 6.59 kB）、JS `index-BufNWNX5.js` 470.72 kB（gzip 136.56 kB，map 1,864.77 kB）；打包 `puzzle-lock`、`item-combine`、`status-resource` |

- `pnpm test:e2e -- --production`：`PASS rpd-demo (production): 7-room RPD opening, NED/safe puzzle locks, dark-room finale & reload verified`
- `tests/e2e/rpd-prologue.mjs --production`：`PASS rpd-prologue (production): 3 floors / 20 rooms / 22 scenes / 4 lock modes / files & v2 save / 900x600 clean`
- 两次 E2E 均未捕获 `console error`、`pageerror` 或 ≥400 的失败请求；覆盖：22 张场景图解码、四类机关锁、立绘情绪切换与 `portrait_leon_alert.svg` 解码、机关特写图与无图兼容、`reducedMotion: 'reduce'` 与 `no-preference` 双动效模式、900×600 紧凑布局无溢出。
- 构建产物 `dist/` 已恢复为默认包 `rpd-demo`。

---

## 四、图文验收（8 张截图）

> 采集方式：生产预览服务 + Playwright headless（`rpd-prologue` 1280×800 / `rpd-demo` 1280×720，`reducedMotion: 'no-preference'`），图片位于 `docs/visual-verification-assets/`。

### 1. 场景动效：Ken Burns + 暗角 + 微光（`rpd-prologue` 1F 中央大厅）

![01 场景动效](visual-verification-assets/01-scene-kenburns-vignette.png)

断言证据：`.iso-scene-bg-img` 具备 `motion-zoom` 类、`data-motion="zoom"`，计算样式 `animationName=sceneKenBurnsZoom`；`.iso-scene-flicker` 计算样式 `animationName=sceneAmbientFlicker`；`.iso-scene-canvas-frame::after` 的 `opacity=0.55`；样式表中存在 `.scene-fade-enter-active` 规则。

### 2. 立绘情绪差分 + 蓝色闪屏 + 打字机渐显中

![02 立绘情绪差分与闪屏/打字机](visual-verification-assets/02-mood-alert-flash-typing.png)

断言证据：点击 `p_spot_laptop` 后，说话者卡片 `data-speaker-mood="alert"`、`data-speaker-id="leon"`，立绘 `src` 为 `/img/portrait_leon_alert.svg` 且已解码；`.is-speaking` 高亮类为真；日志出现渐显光标（`.hud-typing-caret`）与「点击或按空格显示全文 ▸」快进按钮；画面叠加蓝色 `# flash: blue` 闪屏演出。

### 3. 一键快进后完整台词（打字机收尾）

![03 快进后完整文本](visual-verification-assets/03-typewriter-full-text.png)

断言证据：点击快进按钮后 `hud-typewriter-skip` 消失（count=0），日志文本包含完整台词「雪花屏中传出求救信号……东侧警卫室里有一名受伤警员被困！」；说话者卡片保持 `alert` 情绪差分立绘。

### 4. 切换第二房间后的动效状态（`rpd-prologue` 1F 东侧走廊）

![04 第二房间动效](visual-verification-assets/04-second-room-motion.png)

断言证据：移动后场景图切换为 `scene_east_corridor_1f.jpg` 并解码完成，`data-motion="zoom"`，计算样式仍为 `sceneKenBurnsZoom`；场景视图与右侧 HUD/对话/任务条布局正常。

### 5. 机关特写图接入（`rpd-prologue` `desk_left` 三字母锁）

![05 机关特写图](visual-verification-assets/05-puzzle-closeup-desk-left.png)

断言证据：机关弹窗顶部渲染 `puzzle-closeup-frame` 与 `puzzle-closeup-img`，图片 `src=/img/puzzles/desk_left.svg` 且 `naturalWidth>0`；说明文字读取为「办公桌左侧抽屉铜锁 · 刻有三枚英文字母滚轮」；下方机关交互区（三枚字母轮 + 直接输入框）工作正常。

### 6. 未配置特写图的机关保持兼容（`desk_right`）

![06 无特写图机关兼容](visual-verification-assets/06-puzzle-no-image-desk-right.png)

断言证据：`puzzle-closeup-frame` 计数为 0，弹窗退化为原版布局（标题 + 提示 + 三轮字母锁 + 输入框），无报错。

### 7. `rpd-demo` 场景动效验证

![07 rpd-demo 场景动效](visual-verification-assets/07-rpd-demo-scene-motion.png)

断言证据：`rpd-demo` 场景图 `data-motion="zoom"`，计算样式 `animationName=sceneKenBurnsZoom`，暗角与微光层同时生效。

### 8. `rpd-demo` 打字机渐显与闪屏

![08 rpd-demo 打字机](visual-verification-assets/08-rpd-demo-typewriter.png)

断言证据：点击前台笔记本热点后，`hud-typewriter-skip` 可见（`typewriterTyping=true`），日志逐字渐显（截图中可见部分文本与光标），并叠加闪屏演出；点击快进后跳过按钮消失。

---

## 五、动效与无障碍断言汇总

采集脚本（一次性 Playwright 采集，生产预览）输出的结构化断言：

| 项目 | 断言值 | 结论 |
| --- | --- | --- |
| 场景动效（`rpd-prologue`） | `motion=zoom`、`className=iso-scene-bg-img motion-zoom`、`imgAnimation=sceneKenBurnsZoom`、`flickerAnimation=sceneAmbientFlicker`、`vignetteOpacity=0.55`、`fadeRule=true` | 通过 |
| 情绪差分与说话者（`rpd-prologue`） | `mood=alert`、`speakerId=leon`、`portraitSrc=/img/portrait_leon_alert.svg`、`portraitComplete=true`、`isSpeaking=true`、`hasCaret=true` | 通过 |
| 机关特写图（`rpd-prologue`） | `caption=办公桌左侧抽屉铜锁 · 刻有三枚英文字母滚轮`、`imgSrc=/img/puzzles/desk_left.svg`、`puzzle-closeup-frame=0`（`desk_right`） | 通过 |
| 无障碍降级（`reducedMotion: 'reduce'`） | `imgAnimation=none`、`flickerAnimation=none`、`typewriterInstant=true`（无光标/无跳过按钮，文本直出） | 通过 |
| `rpd-demo` | `motion=zoom`、`animation=sceneKenBurnsZoom`、`typewriterTyping=true` | 通过 |

---

## 六、涉及文件清单（本轮验证确认）

- 文档：`docs/art-spec.md`（新增）、`docs/ai-level-production-sop.md`（更新链接）
- Schema：`packages/schema/game.ts`（`LocationDef.motion/vignette`、`PuzzlePresetDef.image/imageHint`、`SpeakerDef.portraits`）、`packages/schema/save.ts`（`LogEntry.mood`）、`schemas/region.schema.json`（同步导出）
- 引擎内核：`packages/core/engine/types.ts`（`PuzzleRequest.image/imageHint`）、`packages/core/engine/session.ts`（`resolvePuzzlePreset` 透传）、`packages/core/engine/ink-runtime.ts`（`# mood` 解析与 `onLine` 透传）
- 表现层：`packages/core/components/SceneOverlay.vue`（转场/Ken Burns/暗角/微光）、`packages/core/components/NarrativeSidebar.vue`（情绪立绘/说话者高亮/打字机/快进）、`packages/core/stores/game.ts`（`latestSpeaker.mood/portrait`、日志 `mood`）、`packages/core/styles/base.css`（动效 tokens 与 keyframes）
- 模块：`packages/modules/puzzle-lock/PuzzleLockModal.vue`（特写图容器与暗化渐变/进场缩放）
- 校验与测试：`tools/validator/core.ts`（puzzle 特写图校验、`speakers.*.portraits`、`# mood` 标签校验）、`tests/engine.test.ts`、`tests/validator.test.ts`、`tests/e2e/rpd-prologue.mjs`
- 示例内容：`games/rpd-prologue/region.yaml`（`leon.portraits`、`desk_left.image/imageHint`）、`games/rpd-prologue/ink/main_hall.ink`（`# mood: alert`）、`games/rpd-prologue/public/img/portrait_leon_alert.svg`、`games/rpd-prologue/public/img/puzzles/desk_left.svg`

---

## 七、已知观察与后续可选

1. **场景淡入淡出（`scene-fade`）的生效范围**：`SceneOverlay.vue` 中用 `<Transition name="scene-fade" mode="out-in">` 包裹场景层，其过渡类规则已确认存在且被样式表加载。但 `SceneOverlay` 的根节点由 `viewMode === 'scene'` 控制，经地图 pin 切换房间时会先卸载再重挂（`TravelTo` 将 `viewMode` 切回 `scene`），此时 `<Transition>` 未带 `appear` 不会播放 enter 过渡；淡入淡出实际生效于**同一挂载期间**场景图 key 变化（例如房间状态变体 `main_hall_1f_open` / `west_storage_3f_blasted` 切换）。属非阻塞现状；若希望每次进入/切换房间都播放淡入，可在根节点或 `<Transition>` 补充 `appear` / 保持常驻挂载后作为后续可选项打磨。
2. 构建输出来自 `zod@4.6.7` 的 Rollup 注释告警（`v4/core/util.js:400`、`v4/core/regexes.js:74`），Rollup 自动处理，不影响产物与运行。
3. 多条 `ExperimentalWarning: Type Stripping is an experimental feature` 来自 Node 22 直接执行 `.ts` 工具脚本，属环境提示，所有命令退出码均为 0。
4. 本轮可视验收截图为一次性采集产物，不参与门禁；如需重采，可在生产预览服务启动后按第四节交互路径使用 Playwright 覆盖 `docs/visual-verification-assets/` 同名文件。

---

## 八、复现命令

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

# 第三包 rpd-prologue：生产构建 + e2e
$env:GAME='rpd-prologue'
pnpm exec vite build
node --experimental-strip-types tests/e2e/rpd-prologue.mjs --production
Remove-Item Env:GAME
```
