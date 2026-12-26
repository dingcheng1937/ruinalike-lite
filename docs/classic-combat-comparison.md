# 经典 FPS 近战与远程对照

[独立攻防场](http://127.0.0.1:5194/classic-combat.html)用同一套自由移动和一组可反复击破的靶，比较近战接触时机、持续贴身、准星点射、弹丸散布与飞行预判。启动命令为 `corepack pnpm dev:classic-fps`。原移动场仍在[独立入口](http://127.0.0.1:5194/classic-fps.html)。

## 五个参考案例

下面的链接指向开发者公开的原始实现。Demo 使用原创几何模型、独立判定和实验参数。表中数值均属于本次对照场。

| 案例与观察 | 演示武器 | 在相同条件下怎样比较 |
| --- | --- | --- |
| [《半衰期》撬棍](https://github.com/ValveSoftware/halflife/blob/master/dlls/crowbar.cpp#L157-L191)先沿准星检测，落空时再尝试带宽度的接触判定。 | [1 短棍](http://127.0.0.1:5194/classic-combat.html?zone=1&weapon=1)每次挥击造成 52 点伤害，约 0.15 秒后接触。 | 先正对人形靶点按，再把准星稍微移到肩外。最后退一步试同样的挥击。 |
| [《DOOM》电锯接触](https://github.com/id-Software/DOOM/blob/master/linuxdoom-1.10/p_pspr.c#L471-L516)与[持续攻击状态](https://github.com/id-Software/DOOM/blob/master/linuxdoom-1.10/info.c#L196-L202)把贴身和持续输入结合起来。 | [2 动力锯](http://127.0.0.1:5194/classic-combat.html?zone=1&weapon=2)在接触范围内每次切割造成 17 点伤害。 | 按住左键，横移或后退离开接触范围，再向前贴回去。观察命中次数和出手次数的差别。 |
| [《DOOM》手枪](https://github.com/id-Software/DOOM/blob/master/linuxdoom-1.10/p_pspr.c#L585-L623)的逐发线路判定区分首发精度与连续射击。 | [3 手枪](http://127.0.0.1:5194/classic-combat.html?zone=2&weapon=3)只取精确点射，命中身体 40 点，头部 80 点。 | 对照胸部和头部各点一次。移动靶进入准星时即可开枪。 |
| [《DOOM》霰弹枪](https://github.com/id-Software/DOOM/blob/master/linuxdoom-1.10/p_pspr.c#L627-L648)一次开火进行多次带散布的命中检测。 | [4 霰弹枪](http://127.0.0.1:5194/classic-combat.html?zone=2&weapon=4)每发 9 颗弹丸，每颗 14 点。使用固定散布，减少随机误差。 | 在 7 米处瞄准中央靶，再走近至 1.5 米，重新瞄准相同部位。看反馈中的命中颗数。 |
| [《雷神之锤 III》火箭](https://github.com/id-Software/Quake-III-Arena/blob/master/code/game/g_missile.c#L599-L630)具有飞行速度和范围伤害。 | [5 爆破器](http://127.0.0.1:5194/classic-combat.html?zone=2&weapon=5)弹速 11 米/秒，直击 125 点，周围 3 米内按距离衰减，箱子可遮挡。 | 对移动靶先瞄当前位置，再瞄前方空位。试着射击两靶之间的地面，观察一次能否波及多个靶。 |

## 试玩顺序与读数

1. 在近身练习和远程靶道用数字键换武器。各靶有 100 点生命，击破 1.6 秒后尝试复位。若有人占位，靶会等待位置腾空。按 R 可恢复原靶位、清空记录并保留当前武器。
2. 右上角显示准星所指目标中心的水平距离。左下角的命中分数按命中的攻击次数与总出手次数计算，一发霰弹只算一次。伤害显示命中总量，包括超过目标剩余生命的部分。
3. 按 Z / X 切至[混合对抗](http://127.0.0.1:5194/classic-combat.html?zone=3)。两名近战靶追近后发红预警，向后退开可躲避。另两名远程靶在预警时瞄准，横移可躲红弹。击破四靶获胜，生命归零失败。
4. 记录哪种攻击最容易判断有效距离、挥空时能否理解原因，以及面对同样的移动目标，点射和飞行弹是否需要明显不同的提前量。真人手感待试玩判断。

**一次可复现的对照。** 用远程靶道中央静靶做数值测试，保持正对靶位，每次都把准星对准 1.315 米高的胸前中心。霰弹枪在 7 米处命中 3/9 颗，造成 42 点伤害。在 1.5 米处命中 9/9 颗，记录 126 点伤害并击破靶子。两次均从满血靶开始，未更改武器数值。

## 实验边界与回归

攻防场复用[移动控制与输入](../demos/classic-fps/lab.ts)、[碰撞](../demos/classic-fps/motion.ts)、[三维场地](../demos/classic-fps/scene.ts)及俯视图。所有武器和靶位逻辑仅在 `demos/classic-combat/` 内生效。无限弹药，无换弹、背包、音频或正式战斗状态写回。

[空间判定](../tests/classic-combat-strikes.test.ts)覆盖方向、接触、遮挡与爆炸。[武器与对抗](../tests/classic-combat-trial.test.ts)覆盖出手、击破、避让和胜负。浏览器回归使用虚拟锁鼠，保留真人对原生锁鼠的判断。

```powershell
corepack pnpm test:classic-combat
corepack pnpm exec vite build demos
corepack pnpm test:classic-combat -- --production
corepack pnpm test:classic-fps -- --production
```
