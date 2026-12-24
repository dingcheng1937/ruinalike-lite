# Spectrum 近战主战路线 · M1–M4

## 真人试玩待确认

在本机运行 `pnpm dev:spectrum` 时可用以下入口。配装顺序为 1 短斧、2 钢管、3 小刀。左键轻击，V 轻按快攻、按住约 220 毫秒松开重击，空格格挡或精防，F 踢开或持刀处决。损坏后可换武器或出拳。

- **A · 命中与反馈**　[单敌](http://127.0.0.1:5176/?drill=melee&kit=melee) · 三敌[窄廊](http://127.0.0.1:5176/?drill=squad&kit=melee&room=narrow_corridor) / [宽厅](http://127.0.0.1:5176/?drill=squad&kit=melee&room=wide_hall) / [交叉口](http://127.0.0.1:5176/?drill=squad&kit=melee&room=junction) / [封闭房](http://127.0.0.1:5176/?drill=squad&kit=melee&room=sealed_room)。贴脸或靠箱时是否有不合理的挥空？能否凭动作分辨轻击、重击和弹反？三敌近身时是否仍要格挡、走位？
- **B · 镜头与节奏**　[近战三战](http://127.0.0.1:5176/?kit=melee) · [扑抓脱困](http://127.0.0.1:5176/?drill=grab&room=narrow_corridor)。连续出手是否晕眩？抓抱按键负担能否接受？前排轮攻是否有反应时间？

## 验证证据

- 全部门禁通过。3 款游戏严格校验、9 份 Schema 同步、可达性、类型检查、lint（4 条既有警告）、341 项单测、168 步走查。
- 主游戏和 Spectrum 生产构建及浏览器回归。另用 `node --experimental-strip-types tests/e2e/corridor-fps.mjs` 复测探索、撤退与回写。
- `pnpm build:spectrum` 后运行 `node tests/e2e/spectrum-melee.mjs`。禁用 WebGL，核对轻击 50 毫秒、钢管重击 100 毫秒、一次输入缓冲、立即举防、减弱动态效果及纯近战三战。种子 17 走魔导室，两次休整，三战均零射击。

| 战斗 | 最后选用 | 剩余生命 | 当前武器耐久 |
| --- | --- | ---: | ---: |
| 装卸大厅 | 短斧 | 100 | 36 |
| 魔导隔间 | 短斧 | 85 | 0 |
| 核心封锁线 | 钢管 | 74 | 18 |

- `tests/fps-run.test.ts` 用种子 17 和 9 覆盖第二战三条分支。没有额外补给或调低敌人属性。固定打法靠持续前进和重复轻击即可取胜，需真人判断是否过强。自动通过只证明路线可行，不能推断玩家胜率。
- M5、G2 和正式 Schema 冻结未放行。
