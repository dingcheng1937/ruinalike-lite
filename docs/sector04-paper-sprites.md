# S14 拾荒者 · 2D 预渲染精灵对照

## 试玩与边界

用 `pnpm dev:spectrum` 启动开发服。在 [2D 拾荒者](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&sprite=paper) 与 [S09 原版枪刀](http://127.0.0.1:5176/?drill=sector04&foe=anatomy) 的准备页可互切。切换会重开战斗，带上配装、初始韧性、专注、动态和提示设定。也可直接试玩 [常速手瞄](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&sprite=paper&focus=0)、[八成异变](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&sprite=paper&mutation=chance) 或 [不异变](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&sprite=paper&mutation=never)。

1. 按 **R** 先换弹，右键举枪，按住 **X** 按 **4** 瞄腿，左键开火。打出追踢提示后 **W** 贴近按 **F**，再跟进按 **F** 补刀。按同样节奏打三轮，刀耐久依次为 42、24、6，补刀保留敌人最后 1 血。
2. 按住 **X** 按 **1**，等准星出现眼侧名称再开火。也可以第一枪先点睛，再换弹打三轮。射中眼白后两眼都黑，只有被击中的那侧翻纸边。普通头伤撕开下颌，眼睛仍白。
3. 点睛并击杀后，等滑坐、裂头和撑地起身。盯左手离地，在横扫最后 260 毫秒内按 **空格** 精防，刀剩 4 耐久。重试时提前按 **S** 后撤，再试一轮只按 **E** 蹲下。前者可以躲开，后者会损失 20 生命。
4. **T** 重开，**Esc** 暂停看复盘。八成模式每次新开页面重抽种子，单局按 T 保留种子。跨入口核对数值建议用必定异变。

3D 源资产（S12）、实时 3D 对照（S10、S11、S13）及离线烘焙脚本已随 `experiment/3d-combat` 分支冻结归档于远端标签 `freeze/3d-combat-2027-01-02` 与仓库外离线备份。本 2D 集成线仅保留无 WebGL、零 Three.js 依赖的 `paper2d/` 运行时图集与遭遇。各场独立初始化，实验不写正式档。

## 复用与实现

| 部分 | 共用内容与实现 |
| --- | --- |
| 数值 | 遭遇配置见 [scavenger.ts](../apps/spectrum-breach/sector04/paper2d/scavenger.ts)。两阶段实际生命为 1000 和 104，开局膛内 1 发、备弹 39 发，刀耐久 60。三轮练习沿用 28 米前门。 |
| 战斗 | 共用 `FpsArenaEngine`、`SpectrumRunView`、[异变规则](../packages/modules/depth-combat/engine/enemy-revival.ts)、[动作时钟](../apps/spectrum-breach/sector04/paper2d/paper-motion.ts)和[复盘](../apps/spectrum-breach/sector04/paper2d/review.ts)。含 1500 毫秒滑坐、1220 毫秒裂头、880 毫秒起身、800 毫秒低扫前摇。 |
| 2D 绘制与取点 | 复用 S09 货梯、双手和木箱。用[同帧蒙版](../apps/spectrum-breach/sector04/paper2d/atlas.ts)分开衣身、腿、头、持械手和双眼。专注、枪击和短刺共用[投影](../apps/spectrum-breach/sector04/paper2d/projection.ts)。绘制和取点同时跟随脚下原点，贴地动作单独调整取景。关闭 WebGL 可用，无需加载 GLB 或 Three.js。 |

## 资源与图集规格

- 两张透明 WebP 分别为 2,063,928 和 1,064,844 字节；坐标表 [poses.json](../apps/spectrum-breach/sector04/paper2d/atlas/poses.json) 143,835 字节，压缩蒙版 `zones.bin` 376,604 字节，总计 **3.65 MB**（15 段动作、206 帧、每帧 5 图层共 1,030 个裁切块，`ppm = 240`）。
- 仅开发服按需加载；生产构建 `pnpm build:spectrum` 通过 `import.meta.env.DEV` 与回归断言确保排除 `paper2d/` 代码与全部图集文件。
- 历史制作耗时与 3D 同场对照记录见冻结标签 `freeze/3d-combat-2027-01-02` 下的原版 `docs/sector04-paper-sprites.md`（如需重烘图集，可从该标签或离线备份恢复 `tools/experiments/sector04-blender/paper-scavenger/`）。

## 复测命令

```powershell
node --experimental-strip-types --test tests/sector04-paper-sprites.test.ts tests/sector04-paper-combat.test.ts tests/sector04-night-review.test.ts
pnpm test:e2e:spectrum -- --sector04-only
```

[图集检查](../tests/sector04-paper-sprites.test.ts)覆盖源摘要、15 段时长、所有裁切区域、逐帧部位和裂头空隙。[规则单测](../tests/sector04-paper-combat.test.ts)覆盖点睛、三轮打膝、异变与贴地横扫。[浏览器用例](../tests/e2e/sector04-paper.mjs)在关闭 WebGL 的情况下验证完整战斗、常速手瞄、短刺、箱体遮挡与存档隔离，截图保存在 `artifacts/spectrum-breach/e2e/<运行时间>/`（前缀 `sprite-`）。
