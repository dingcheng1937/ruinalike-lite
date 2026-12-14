import { markRaw } from 'vue';
import type { ExplorerModule } from '@core/engine/types';
import puzzleLockModule from '@modules/puzzle-lock';
import itemCombineModule from '@modules/item-combine';

const ALL_MODULES: Record<string, ExplorerModule> = {
  [puzzleLockModule.id]: {
    ...puzzleLockModule,
    modalComponent: puzzleLockModule.modalComponent ? markRaw(puzzleLockModule.modalComponent) : undefined,
  },
  [itemCombineModule.id]: {
    ...itemCombineModule,
    modalComponent: itemCombineModule.modalComponent ? markRaw(itemCombineModule.modalComponent) : undefined,
  },
};

export function resolveActiveModules(enabledIds: string[] = []): ExplorerModule[] {
  return enabledIds
    .map((id) => ALL_MODULES[id])
    .filter((mod): mod is ExplorerModule => Boolean(mod));
}
