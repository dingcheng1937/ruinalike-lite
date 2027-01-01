# 夜班货梯的 Blender 场景

用 Blender 4.2 LTS 打开 [night-shift.blend](night-shift.blend)。场景内已打包图集，模型使用 UV 和 `Patina` 顶点色。预览灯和相机只在 Blender 中使用。游戏根据战斗状态驱动刚性关节、灯光与地面反射。

保存修改后，在 Scripting 工作区选中内置的 `Export Night Shift.py`，将鼠标移至文本编辑器，按 `Alt + P`。也可以在仓库根目录执行下列命令。

```powershell
blender --background --factory-startup --disable-autoexec tools/experiments/sector04-blender/night-shift.blend --python-exit-code 1 --python tools/experiments/sector04-blender/export.py
```

导出会校验部件名称、图集、UV 和顶点色。校验通过后更新 [night-shift.glb](../../../apps/spectrum-breach/sector04/duel3d/night/night-shift.glb)，在开发服刷新[夜班货梯](http://127.0.0.1:5176/?drill=sector04&foe=anatomy&duel3d=ps2)即可试玩。修改导出逻辑时同步更新内置脚本。

保留 `Breaker` 和 `Operator` 下的关节层级、原点与左右手命名，尤其是持斧手、斧柄、套筒和弹匣。地板及两只箱子的尺寸与 [sectorRoom](../../../apps/spectrum-breach/sector04/encounters.ts) 对齐。单独复测可运行 `node --experimental-strip-types --test tests/sector04-night.test.ts` 和 `pnpm test:e2e:spectrum -- --duel3d-only`。
