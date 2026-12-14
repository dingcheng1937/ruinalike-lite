import { markRaw } from 'vue';
import rawActiveModules from 'virtual:active-modules';
import type { ExplorerModule } from './types';

let cachedModules: ExplorerModule[] | null = null;

export function getActiveModules(): ExplorerModule[] {
  if (cachedModules) return cachedModules;
  const seen = new Set<string>();
  const normalized: ExplorerModule[] = [];
  for (const mod of rawActiveModules) {
    if (!mod || seen.has(mod.id)) continue;
    seen.add(mod.id);
    normalized.push({
      ...mod,
      modalComponent: mod.modalComponent ? markRaw(mod.modalComponent) : undefined,
      hudSlotComponent: mod.hudSlotComponent ? markRaw(mod.hudSlotComponent) : undefined,
      sidebarSlotComponent: mod.sidebarSlotComponent ? markRaw(mod.sidebarSlotComponent) : undefined,
    });
  }
  cachedModules = normalized;
  return normalized;
}
