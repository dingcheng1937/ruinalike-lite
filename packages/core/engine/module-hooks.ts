import type { FlagPrimitive, PuzzleRequest } from './types.ts';

export interface HeadlessModuleContext {
  hasFlag: (path: string) => boolean;
  setFlag: (path: string, val: FlagPrimitive) => void;
  addFlag: (path: string, delta: number) => void;
  hasItem: (id: string, count?: number) => boolean;
  addItem: (id: string, count?: number) => void;
  removeItem: (id: string, count?: number) => void;
  openPuzzle: (req: Omit<PuzzleRequest, 'resolve'>) => Promise<boolean>;
  jumpToKnot: (knotName: string) => void;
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
}
