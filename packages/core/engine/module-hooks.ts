import type { FlagPrimitive, GameBundle, PuzzleRequest } from './types.ts';

export interface HeadlessModuleContext {
  hasFlag: (path: string) => boolean;
  getFlagNumber: (path: string) => number;
  setFlag: (path: string, val: FlagPrimitive) => void;
  addFlag: (path: string, delta: number) => void;
  hasFile?: (id: string) => boolean;
  hasItem: (id: string, count?: number) => boolean;
  addItem: (id: string, count?: number) => void;
  removeItem: (id: string, count?: number) => void;
  openPuzzle: (req: Omit<PuzzleRequest, 'resolve'>) => Promise<boolean>;
  getPuzzlePreset?: (id: string) => Omit<PuzzleRequest, 'resolve'> | undefined;
  flash?: (tone: 'white' | 'red' | 'blue' | 'amber') => void;
  shake?: (intensity: 'light' | 'heavy') => void;
  jumpToKnot: (knotName: string) => void;
  getBundle?: () => GameBundle;
  getInventory?: () => Record<string, number>;
  openInteraction?: <TResult = unknown>(channel: string, payload: unknown) => Promise<TResult>;
  getModuleState?: (moduleId: string) => unknown;
  setModuleState?: (moduleId: string, state: unknown) => void;
  appendSystemLog?: (text: string) => void;
}

export interface ModuleExternalFnDef {
  lookaheadSafe: boolean;
  handler: (ctx: HeadlessModuleContext, ...args: unknown[]) => unknown;
}

export interface HeadlessModuleHooks {
  id: string;
  version: string;
  dependencies?: string[];
  inkTags?: Record<string, (value: string, ctx: HeadlessModuleContext) => Promise<void> | void>;
  externalFunctions?: Record<string, ModuleExternalFnDef>;
  initModuleState?: (bundle: GameBundle) => unknown;
  onItemAdded?: (id: string, count: number, ctx: HeadlessModuleContext) => void;
  onItemRemoved?: (id: string, count: number, ctx: HeadlessModuleContext) => void;
}
