# Ruinalike Lite

去 Narrat、零代码生成的模块化视觉优先箱庭探索框架（Vue 3 + Pinia + inkjs + YAML + Zod）。

## 模块化隔离架构

- `packages/schema/`：共享 Zod 数据契约（YAML 配置与多槽位存档快照的唯一事实源，运行时与校验器/未来工作台共用）。
- `packages/core/`：探索底座（`engine/` 为 100% 纯 TS 无头内核；`components/` + `stores/` + `styles/base.css` 提供双栏界面、Canvas 三态迷雾平面图、16:9 房间视觉覆盖窗与 JSON 多槽位存读档）。
- `packages/modules/`：通过 `virtual:active-modules` 按 `game.yaml` 声明按需打包的可选功能模块（未启用模块零字节进包；当前包含 `puzzle-lock` 机关锁与 `item-combine` 随身证物组合，未来按需挂载 `rpg` 等模块）。
- `games/<id>/`：完全独立的游戏内容包（YAML 管空间/道具/任务，`.ink` 管剧情与大量文字，可选 `theme.css` 实现游戏独立换皮，`public/` 放专属素材），默认加载 `games/rpd-demo`。
- `tools/validator/`：复用 `packages/schema` 的纯 Node 秒级静态校验工具。
- `tools/workbench/`：外置可视化热点与地图编辑器（`pnpm workbench`，端口 `5174`，支持 16:9 热点拖拽标定、平面图节点与道路折点编辑、Ink Knot 自动补全与保留注释的 YAML 写回；绝不进入游戏构建产物）。

详细目录规范与 Ink 极简通信协议见 [docs/architecture-spec.md](docs/architecture-spec.md)。

## 常用命令

```powershell
pnpm install       # 安装依赖
pnpm validate      # 纯 Node 秒级校验 Zod Schema、模块声明、Ink 编译、资源路径与图连通性
pnpm typecheck     # TypeScript 与 Vue 类型检查
pnpm lint          # oxlint 静态检查
pnpm test          # 无头引擎与 Schema 单元测试
pnpm dev           # 启动开发服务器 (支持 GAME=<id> pnpm dev 切换游戏)
pnpm workbench     # 启动外置可视化热点与地图工作台 (http://127.0.0.1:5174)
pnpm build         # 校验并构建生产包
pnpm test:e2e      # Playwright 真实浏览器闭环回归 (追加 -- --production 测生产构建)
```
