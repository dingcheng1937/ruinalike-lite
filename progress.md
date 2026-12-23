Original prompt: 用 TODO / DONE / GOAL 清单管理任务。继续开发，使用 AGY 和 CODEBUDDY 协作。

## GOAL

修正 Spectrum 敌人透视与远处箱底露脚。被抓后连按 F 四次挣脱，未满条每半秒扣 5 点生命直到死亡。

本轮先用 [枪械靶场](http://127.0.0.1:5175/gun-range) 验证 demos/2d_fps_v2.html 的机瞄、镜头跟随、开火节奏和靶面反应。维持独立实验，暂不改正式短局。

先让 Spectrum 的举枪、准星与单弹命中一致，清除遮挡动作的辅助层。按[战斗参考与验收计划](docs/spectrum-combat-plan.md)依次验证射击、防守、体术、群战和构筑。

## TODO

- [ ] 真人在 Spectrum「三敌控场」「后排飞斧」「扑抓脱困」复核移动透视、远处箱底与连按四次的节奏。

- [ ] 真人先用 G19 点射三个倒靶，再用 Vector 短连发。保持同一把枪，依次用 X 切换镜头跟随、V 切换额外射击反馈，M 停住横移靶。记录哪次切换对瞄准和开火节奏影响最大，再决定正式版取舍。
- [ ] 优先真人复测 [部位拆解](http://127.0.0.1:5176/?drill=parts)。放下枪抢按左键、举枪即打、等稳再打、移动追手。观察准星出现时机和摆幅能否解释每次失手。未确认前暂缓扩关及恢复特效。

- [ ] A1 真人复测走廊压迫感、近身腿部和投掷手的手部瞄准。
- [ ] A2 保持前摇时长，换成挥下时提前按键，和首轮误差对照。
- [ ] A3 试玩最后一挡，评估耐久用尽后闪避与柄击的节奏。
- [ ] A4 真人试玩 http://127.0.0.1:5176/?drill=parts 。对比三种打法，观察敌人蓄力能否看清、转近战是否自然、延缓追击是否值得多花弹药。点「再练一次」可保留上轮结果。

## DONE

### Spectrum 敌人透视、掩体与抓抱

- [x] 敌人、地面与箱体使用统一透视，取消蓄力、贴脸和抓抱的额外缩放。蹲伏时双脚留在地面，画面与命中检测同步。生产回归验证约 8 米处下蹲、探头脚底高度一致，箱底下方无可命中的部位，近战头、胸、腿可瞄准。
- [x] 连按 F 四次挣脱，停手保留进度，抓稳后每 0.5 秒扣 5 点生命。取消超时松手、拔刀秒解、额外生命消耗和低血量限制。验证按住不重复、暂停冻结、1 点生命挣脱和 100 点生命 10 秒死亡。
- [x] 严格校验、Schema、地图图检、类型、lint、240 项单测、三份通关脚本、主项目与 Spectrum 生产构建及 E2E、战斗实验室回归通过。截图见 artifacts/spectrum-breach/e2e/2026-12-23T16-58-40-566Z 下的 thrower-hidden-far.png 和 grab-half.png。


### 独立枪械靶场

- [x] 新增 tools/combat-lab 的 /gun-range，使用 V2 四把现代枪械及程序化照门。保留举枪门槛和可见单弹落点。靶面弹孔跟随运动，三个倒靶全部击倒后复位，射击反馈仅在靶场切换。
- [x] gun-range.test.ts 四项通过，覆盖举枪门槛、连发跨刷新率、开火前投影、靶面旋转与倒靶拒绝重复命中。浏览器测试实测举枪打中 10 米倒靶、换弹、连发停火、霰弹八弹丸、狙击屏息和复位。

### 本轮真人反馈修复

- [x] 独立入口与 /fps-run 采用统一举枪规则。练习选择、装备栏和说明移入 Tab 暂停，部位统计移到结算。战斗保留必要读数、动态准星与攻击预警。
- [x] 点击时单弹取可见中心，霰弹按锥形取样。独立入口生产版 E2E 读回准星中心像素并比对射线、手腿躯干命中及弹量，覆盖放枪、提前点击、暂停、轨炮取消与光束中断。甩枪转打腿后等 220 毫秒再核实聚焦收益。
- [x] 本机 5176 额外用 Playwright 验证冰矛和陨石仅在举起后主动触发，换弹期间按住左键不补射，失焦收枪。未发现页面运行时错误。
- [x] 严格关卡校验、Schema 同步、拓扑、类型、lint、全量单测、三款游戏通关脚本、主入口及 Spectrum 生产构建与 E2E、战斗实验室 E2E 通过。Spectrum 验收帧见 artifacts/spectrum-breach/e2e/2026-12-23T08-40-16-633Z/。

### A4 前期记录

- [x] A4 部位拆解。仅练习投掷手启用累计损伤，暂定同一部位命中两发即重伤。同一枪多颗弹丸只计一次。手伤取消后续投掷，空中飞斧仍有效。腿伤让本场移速减半。
- [x] 修正 Spectrum 射击结算顺序。用开火前的聚焦与散布判定这一发，再施加后坐力。16 项定向测试、完整静态检查和单测、三个游戏通关脚本、主入口及 Spectrum 生产构建和 E2E 通过，A4 浏览器用例另连续通过三次。
- [x] 停步持续右键聚焦，开局 1.7 秒后开始，每 700 ms 一发，不主动防御。前两发指定部位，之后打躯干。单次对照中，直接打躯干用 6 发、失血 24，先打手用 7 发、失血 0，先打腿用 7 发、失血 24。
- [x] 另做近战对照。先打两次手，再补两发躯干或腿。第四发后等 700 ms，两组敌人都在 6 米处。从这一刻到快劈起手，补躯干约 4.3 秒，补腿约 8.0 秒。以上是脚本样本，尚待真人验证。

### A1～A3 前期记录

- 增加“最后一挡”独立练习。弱攻暂定 6 伤害、500 ms 冷却。刀柄将弹反刀耗从 2 降至 1。
- 统一快慢攻击位移与实际前摇时钟，平滑限制近身投影。定向战术测试 13 项通过。
- 生产版浏览器检查覆盖接触帧腿部热区、最后一次弹反、键鼠柄击和暂停冷却。194 项单测、三个游戏通关脚本、完整静态门禁及主入口与 Spectrum 生产构建和 E2E 通过。
- 运行 pnpm dev:spectrum 后访问 http://127.0.0.1:5176/?drill=last-guard 。本轮沿用短局原有战间补给，仅验证单场耐久规则。

- A2 首轮真人计时共 12 次有效输入，10 次晚于接触。有效输入不代表弹反成功。
- 入口为 apps/spectrum-breach 的 ?drill，逻辑在 fps-arena-engine.ts，布局在 fps-stage-helpers.ts 和 tactical-projection.ts。回归入口为 tactical-combat.test.ts 和 spectrum-breach.mjs。

## GOAL 独立靶场横移与举枪
- 在 /gun-range 验证枪口延长线、举枪收稳和不同距离的视差。
## DONE
- GunRange.vue 接入 A/D，gun-range.ts 统一准星、枪姿、投影和命中，gun-range-scene.ts 绘制分层地面与偏转枪身。
- 6 项靶场单测、全量单测、类型检查、lint、战斗实验室构建和 E2E 通过。浏览器核对左右站位截图，失焦后停止横移并放下枪。
## TODO
- 真人试玩确认初始两倍晃动、0.8 秒收稳和两侧枪身偏转幅度，之后再决定是否移植到实战。

## GOAL 靶场全宽横移、疲劳和有限备弹
- 在 /gun-range 验证横移投影、射击窗口和枪身读数。
## DONE
- gun-range.ts 增加分枪疲劳曲线、放低恢复和换弹结算。gun-range-scene.ts 统一地面透视，绘制空心准星、双弧、弹量和换弹环。GunRange.vue 移除固定弹药栏。fps-viewmodel.ts 支持靶场关闭镜内红点。
- 8 项靶场单测、全量单测、类型检查、lint、实验室构建与 E2E 通过。核对边缘、换弹、开镜和散射截图，回归记录 artifacts/combat-lab/2026-12-23T10-02-52-226Z。
## TODO
- 真人试玩评估全宽移动耗时、手枪 1.2–4 秒稳定窗口、疲劳恢复速度、四把武器的弹药读数。

## GOAL 靶场横移减半、疲劳延后与 M870 调校
- 独立 /gun-range 以 10 米中牌为参照，收稳后一枪三牌目标 70%–80%。
## DONE
- gun-range.ts 调整横移、分枪疲劳、椭圆散射与伤害衰减。gun-range-scene.ts 绘制双弧并按目标汇总伤害。
- tests/gun-range.test.ts 11 项通过，三牌 4569/6000，向右偏移 45 像素时 0/2000。浏览器核对普通与举枪横穿 1.25 / 2.08 秒，确认三靶独立飘字。全量单测、类型、lint、实验室构建和 E2E 通过，记录 artifacts/combat-lab/2026-12-23T10-56-36-920Z。
## TODO
- 真人试玩判断横移距离、各枪疲劳时间和 M870 偶尔漏靶的手感。

## GOAL Spectrum 正式战斗接入四枪
- 靶场手感已通过真人试玩。正式版采用有限镜头跟随，保留正式伤害基准、配件、弹药与部位攻防。
## DONE
- firearm-motion.ts 和 firearm-view.ts 供靶场、Spectrum 共用。SpectrumRunView.vue 与 fps-stage-helpers.ts 连接瞄准、视角、换枪、架刀和战术提示。tactical.ts 调整举枪横移速度。fps-arena-engine.ts 分枪记录弹匣，按目标距离处理 M870 伤害。新增 ?drill=firearms 四枪三敌练习。
- 30/60/120 帧模拟的中心逆投影误差低于 1 像素，60 帧普通横穿 1.27 秒、举枪 2.08 秒。定向测试覆盖逐目标衰减、独立弹匣和共享备弹。全量门禁、主入口和 Spectrum 生产构建与 E2E、实验室构建与 E2E 均通过。Spectrum 记录 artifacts/spectrum-breach/e2e/2026-12-23T11-21-18-874Z，包含四枪、部位、刀防、战报与下一战。
## TODO
- 真人先试 http://127.0.0.1:5176/?drill=firearms 与 ?drill=parts，再试正式短局。确认近身攻击可读性、开镜追踪、枪身读数、霰弹解围、弹药与体术收益。正式数值为首轮基准，保留原敌人强度。

## GOAL Spectrum 实战命中、攻击节奏与场景交替
- 保留四枪参数、构筑、弹药和横移基准。让玩家从敌人动作分辨打中、短暂停顿、打断和击杀。
## DONE
- fps-run.ts、tactical-projection.ts、tactical-corridor.ts 连接装卸大厅、窄廊、封锁线。首战基准 8/10 米，?drill=loading 固定双敌和四枪。fps-arena-engine.ts 分开开场与接战后的侧翼位置。
- enemy-motion.ts、fps-stage-helpers.ts、SpectrumRunView.vue 共用姿势与命中变换，加入部位受力、局部命中短闪、命中叉、出手与收招、攻防方向反馈。普通躯干命中在早期起手可暂缓 150 毫秒，最后 260 毫秒保持计时。死亡移除碰撞，动作留 0.58 秒。
- 216 项单测、三游戏严格校验、Schema、图检查、类型、lint、通关脚本均通过。两侧与中心模拟均可交战。主入口和 Spectrum 生产构建与 E2E、战斗实验室构建与 E2E 通过。浏览器核对落点、投掷打断、弹反、倒地、三敌射界。
- 验证目录 artifacts/spectrum-breach/e2e/2026-12-23T11-56-52-182Z、artifacts/combat-lab/2026-12-23T11-57-12-306Z。
## TODO
- 真人先试 http://127.0.0.1:5176/?drill=loading ，再试 ?drill=firearms、?drill=parts 与正式短局。确认每枪反馈力度、能否预判举斧后继续攻击、横移转火和宽窄场换枪收益。现有五姿素材的动作衔接是否自然仍需试玩判断。

## GOAL Spectrum 靶场细节移植、近身压迫与抓抱反制
- 四枪复用靶场的绘制、运动、抛壳和弹着逻辑。自由准星带动有限俯仰。近战持续施压，横移有被抓风险。
## DONE
- firearm-motion.ts、firearm-view.ts、fps-vfx.ts 和枪场共用。SpectrumRunView.vue 逐弹丸记录弹着，每次成功射击抛一枚壳。实战低瞄让开准星，抓抱时不绘制备用枪。
- tactical-projection.ts 以胸口为近战取景中心。enemy-motion.ts 与 fps-sprite-collider.ts 同步拖步和命中遮罩。fps-arena-engine.ts 取消出手后的自动退让，选招时实际横移有 70% 概率转扑抓。刀反耗 20 耐久，固定 25 伤害。1.4 秒内独立按 F 四次耗 8 生命，超时扣 26。
- 221 项单测、三游戏严格校验、Schema、图检查、类型、lint、通关脚本、主入口与 Spectrum 生产构建和浏览器回归、战斗实验室构建和回归全部通过。额外模拟 49 个横向站位的轮换，实测 V 反击、蹲伏、不同尺寸的抬枪和贴身命中区域。
- 复查图见 artifacts/spectrum-breach/e2e/2026-12-23T12-40-16-633Z 的 contact-chest、contact-head、contact-legs、grabbed 和 loading-hit。靶场回归见 artifacts/combat-lab/2026-12-23T12-40-52-794Z。
## TODO
- 真人试玩 ?drill=loading、?drill=melee、?drill=grab 和 ?drill=firearms，判断俯仰幅度、近战压迫、原有五姿素材的拖步与扑抓辨识度，以及挣脱代价和时限。

## GOAL Spectrum 无限走廊四向行走与镜头
- 第一人称有限观察，沿走廊固定四向行走，Shift 组合单次闪避。隔离原战斗控制。
## DONE
- apps/spectrum-breach/App.vue 按 ?drill=movement 延迟加载 MovementDrill.vue。packages/combat-core/corridor-movement.ts 管理按键、闪避、按区段生成和碰撞。packages/combat-view/movement-corridor.ts、movement-surfaces.ts 用 Canvas 2D 绘制同一组坐标。
- tests/corridor-movement.test.ts 五项通过，覆盖四向换键、闪避锁向与冷却、撞箱绕行、正负区段布局和连续 100 段往返。
- 三游戏严格校验、Schema、图检查、类型、lint、226 项单测和全部通关脚本通过。Spectrum 开发版、生产构建及生产 E2E 通过，禁用 WebGL 验证了贴箱、侧闪、跨段回退、失焦、退出、战斗后撤和 Shift 激光。截图在 artifacts/spectrum-breach/e2e/2026-12-23T13-56-18-407Z/movement*.png。
## TODO
- 真人试玩 http://127.0.0.1:5176/?drill=movement 检查快速横移时的空间感、贴箱视野和冷却节奏。可附加 &seed=52 复现截图布局。

## GOAL Spectrum 走廊小地图、单次闪避反馈与半速绕行
- 在独立移动训练中显示附近箱子和静止敌人。撞箱结束闪避，持续按方向时贴箱绕行。
## DONE
- corridor-movement.ts 按实际接触时间分段结算 1.05 米闪避和 1.125 米/秒的半速贴箱移动，排除过窄通道。MovementDrill.vue、MovementRadar.vue 与 movement-corridor.ts 共用箱子和目标坐标，显示前 12 米、后 4 米的标记，配方向速度线、视野及冷却条反馈。
- 9 项移动单测通过。额外模拟 200 个种子、每个 100 次输入，大小步长落点一致，无穿箱穿墙。三游戏严格校验、Schema、图检查、类型、lint、230 项单测、全部通关脚本、Spectrum 生产构建和生产 E2E 通过。
- 实机复核见 artifacts/spectrum-breach/e2e/2026-12-23T14-25-00-210Z/movement*.png。静止敌人使用现有站姿，只作观察目标，不攻击、不挡路。
## TODO
- 真人试玩 http://127.0.0.1:5176/?drill=movement&seed=52 ，检查贴箱选边、闪避反馈强度、地图范围和视野舒适度。
