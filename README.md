# Ruinalike Lite

去 Narrat、零代码生成的模块化视觉优先箱庭探索框架。

## 四格架构

- `packages/core/`：探索底座（双栏界面、Canvas 三态迷雾平面图、16:9 房间视觉覆盖窗、`inkjs` 无头叙事运行时、JSON 多槽位存读档、可选模块注册口）。
- `packages/modules/`：按游戏按需启用的可选功能模块（第一阶段包含 `puzzle-lock` 机关锁与 `item-combine` 随身证物组合；未来按需挂载 `rpg` 等模块）。
- `games/<id>/`：完全独立的游戏内容包（YAML 管空间/道具/任务，`.ink` 管剧情与大量文字，`public/` 放专属素材），默认加载 `games/rpd-demo`。
- `tools/validator/`：纯 Node 秒级静态校验工具。

## 常用命令

```powershell
pnpm install       # 安装依赖
pnpm validate      # 纯 Node 秒级校验 YAML、Ink 编译、资源路径与图连通性
pnpm typecheck     # TypeScript 与 Vue 类型检查
pnpm lint          # oxlint 静态检查
pnpm test          # 引擎内核单元测试
pnpm dev           # 启动开发服务器 (支持 GAME=<id> pnpm dev 切换游戏)
pnpm build         # 校验并构建生产包
pnpm test:e2e      # Playwright 真实浏览器闭环回归 (追加 -- --production 测生产构建)
```
