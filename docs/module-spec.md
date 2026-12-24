# Ruinalike Lite 标准模块接口规范 v1

`packages/modules/` 用于存放按需挂载的可选能力包（如 `puzzle-lock`、`item-combine`、未来的 `rpg` / `audio`）。模块接口 v1 严格遵循**无头内核与表现层物理分离**及**未启用模块零字节进包**两大原则。

---

### 走廊战斗边界

按[合流路线图](corridor-fps-roadmap.md)，`depth-combat` 的旧战斗、腰带、Ink 接口与存档契约冻结，只保回归。暂存于该目录的 FPS 走廊引擎与视图由 `apps/spectrum-breach/` 沙盒验证。新探索接入留给独立的 `packages/modules/corridor-fps/`，沿用按需加载和无头钩子约定。Phase 1 不注册新模块。

## 一、目录结构规范

每个模块独立存放在 `packages/modules/<module-id>/` 下：

```text
packages/modules/<module-id>/
├── hooks.ts          # [可选，纯 TS] 无头钩子：inkTags 与 externalFunctions（零 Vue/DOM 依赖）
├── index.ts          # [必需] 默认导出 ExplorerModule 对象，仅在浏览器/Vite 打包时加载
└── *.vue             # [可选] 弹窗、HUD 插槽或侧栏插槽 Vue 组件
```

> 将纯逻辑钩子抽离到 `hooks.ts`，可让纯 Node 无头通关器（`pnpm test:walkthrough`）与 Vitest/Node 单测直接复用模块行为，无需任何 DOM 环境。

---

## 二、标准接口定义

### 2.1 无头契约（[packages/core/engine/module-hooks.ts](../packages/core/engine/module-hooks.ts)）

```ts
export interface HeadlessModuleHooks {
  id: string;
  version: string;
  dependencies?: string[];
  inkTags?: Record<string, (value: string, ctx: HeadlessModuleContext) => Promise<void> | void>;
  externalFunctions?: Record<string, {
    lookaheadSafe: boolean;
    handler: (ctx: HeadlessModuleContext, ...args: unknown[]) => unknown;
  }>;
}
```

- **Ink 红线**：任何会修改游戏状态（Flag、物品、任务、属性）的 `externalFunctions` 必须显式设置 `lookaheadSafe: false`。
- **`inkTags` 异步挂起**：标签处理函数返回 `Promise<void>` 时，`ink-runtime` 会自动等待其完成（例如 `puzzle-lock` 挂起等待玩家解谜并调用 `ctx.jumpToKnot(okKnot | failKnot)`）后再继续排空剧本。

### 2.2 表现层扩展契约（[packages/core/modules/types.ts](../packages/core/modules/types.ts)）

```ts
export interface ExplorerModule extends HeadlessModuleHooks {
  label: string;
  description?: string;
  modalComponent?: Component;
  hudSlotComponent?: Component;
  sidebarSlotComponent?: Component;
  shortcuts?: ModuleShortcut[];
  setup?: (ctx: ModuleContext) => void | (() => void);
}
```

- `shortcuts`：注册在游玩界面生效的全局快捷键（如 `item-combine` 注册 `'i'` 打开证物箱），仅当游戏在 `game.yaml -> modules` 启用该模块时生效。
- `setup(ctx)`：组件挂载时执行初始化并可返回清理函数，在卸载时自动销毁。

---

## 三、按需打包与零残留机制

1. `vite.config.ts` 读取当前目标游戏的 `game.yaml -> modules`。
2. 虚拟模块 `virtual:active-modules` **仅为已声明的模块生成 `import`**。
3. 未启用的模块（例如 `amber-lighthouse` 未启用 `puzzle-lock`）既不会挂载 UI 组件，也不会加载 `hooks.ts` 的标签解析逻辑，Rollup 产物中**零字节残留**（由 P3 `tools/release/audit-bundle.ts` 强制审计）。
