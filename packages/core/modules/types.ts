import type { Component } from 'vue';
import type { HeadlessModuleHooks } from '@core/engine/module-hooks';
import type { GameBundle, HotspotDef } from '@core/engine/types';

export interface ModuleContext {
  readonly gameId: string;
  readonly bundle: GameBundle;
  openInventoryModal: (itemId?: string) => void;
  triggerHotspot: (spot: HotspotDef) => Promise<void>;
  travelTo: (targetId: string) => Promise<void>;
  isModalOpen: () => boolean;
}

export interface ModuleShortcut {
  key: string;
  description: string;
  handler: (ctx: ModuleContext) => void;
}

export interface ExplorerModule extends HeadlessModuleHooks {
  label: string;
  description?: string;
  modalComponent?: Component;
  hudSlotComponent?: Component;
  sidebarSlotComponent?: Component;
  shortcuts?: ModuleShortcut[];
  setup?: (ctx: ModuleContext) => void | (() => void);
}
