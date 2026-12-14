/// <reference types="vite/client" />

declare module '*.yaml' {
  const value: Record<string, unknown>;
  export default value;
}

declare module '*.yml' {
  const value: Record<string, unknown>;
  export default value;
}

declare module '*.ink' {
  const storyJson: Record<string, unknown>;
  export default storyJson;
}

declare module 'virtual:active-game' {
  import type { GameBundle } from '@core/engine/types';
  const bundle: GameBundle;
  export default bundle;
}

declare module 'virtual:active-modules' {
  import type { ExplorerModule } from '@core/modules/types';
  const modules: ExplorerModule[];
  export default modules;
}

declare const __RUINALIKE_DEV_TOOLS__: boolean;
declare const __RUINALIKE_TEST_HOOK__: boolean;

declare module 'virtual:active-theme' {
  const hasTheme: boolean;
  export default hasTheme;
}

declare module 'virtual:dev-tools' {
  import type { Component } from 'vue';
  import type { WalkthroughDef } from '@core/engine/types';
  const devTools: {
    DebugDrawer: Component | null;
    walkthrough: WalkthroughDef | null;
  };
  export default devTools;
}
