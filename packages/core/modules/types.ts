import type { Component } from 'vue';
import type { HeadlessModuleHooks } from '@core/engine/module-hooks';
import type { FlagPrimitive, GameBundle, HotspotDef } from '@core/engine/types';

export interface ModuleContext {
  readonly gameId: string;
  readonly bundle: GameBundle;
  openInventoryModal: (itemId?: string) => void;
  openModuleInteraction: <TResult = unknown>(channel: string, payload: unknown) => Promise<TResult>;
  getModuleState: (moduleId: string) => unknown;
  setModuleState: (moduleId: string, state: unknown) => void;
  getFlagNumber: (path: string) => number;
  setFlag: (path: string, val: FlagPrimitive) => void;
  addItem: (id: string, count?: number) => void;
  removeItem: (id: string, count?: number) => void;
  appendSystemLog: (text: string) => void;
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
  settingsComponent?: Component;
  hudSlotComponent?: Component;
  sidebarSlotComponent?: Component;
  shortcuts?: ModuleShortcut[];
  setup?: (ctx: ModuleContext) => void | (() => void);
}
