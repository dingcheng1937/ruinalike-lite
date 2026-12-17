import { SaveSnapshotSchema } from '../../schema/index.ts';
import { buildFlagTree } from './conditions.ts';
import type { FlagTree, GameBundle, SaveSlotSummary, SaveSnapshot, SaveStateData } from './types.ts';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const SAVE_SLOTS = ['auto', 'slot-1', 'slot-2', 'slot-3'] as const;
export type SaveSlotId = (typeof SAVE_SLOTS)[number];

export function saveKey(gameId: string, slotId: string, version: 1 | 2 = 2): string {
  return `ruinalike-lite:${gameId}:saves:v${version}:${slotId}`;
}

function getDefaultStorage(): StorageLike {
  return window.localStorage;
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function mergeFlagTrees(defaults: FlagTree, saved: FlagTree): FlagTree {
  const out: FlagTree = JSON.parse(JSON.stringify(defaults)) as FlagTree;
  for (const [k, v] of Object.entries(saved)) {
    const existing = out[k];
    if (isPlainObject(v) && isPlainObject(existing)) {
      out[k] = mergeFlagTrees(existing as FlagTree, v as FlagTree);
    } else {
      out[k] = JSON.parse(JSON.stringify(v)) as FlagTree[string];
    }
  }
  return out;
}

/**
 * Hydrate legacy or version-drifted save data with current game defaults
 * (new flags declared in region.yaml, fallback startLocation, and unlockedFiles).
 */
export function hydrateSaveData(data: SaveStateData, bundle: GameBundle): SaveStateData {
  const defaultFlags = buildFlagTree(bundle.region.flags);
  const mergedFlags = mergeFlagTrees(defaultFlags, data.flags ?? {});
  const locExists = bundle.region.locations.some((l) => l.id === data.currentLocation);
  const currentLocation = locExists ? data.currentLocation : bundle.region.startLocation;
  const visited = { ...data.visited, [currentLocation]: true };

  return {
    currentLocation,
    visited,
    flags: mergedFlags,
    inventory: JSON.parse(JSON.stringify(data.inventory ?? {})) as Record<string, number>,
    quests: JSON.parse(JSON.stringify(data.quests ?? {})) as SaveStateData['quests'],
    unlockedFiles: Array.isArray(data.unlockedFiles) ? [...data.unlockedFiles] : [],
    log: JSON.parse(JSON.stringify(data.log ?? [])) as SaveStateData['log'],
    nextLogId: Number.isFinite(data.nextLogId) ? data.nextLogId : 1,
    inkStateJson: data.inkStateJson ?? '',
    ...(data.moduleState
      ? { moduleState: JSON.parse(JSON.stringify(data.moduleState)) as Record<string, unknown> }
      : {}),
  };
}

export function writeSave(
  gameId: string,
  slotId: string,
  snapshot: SaveSnapshot,
  storage: StorageLike = getDefaultStorage(),
): void {
  const version = snapshot.schemaVersion === 1 ? 1 : 2;
  storage.setItem(saveKey(gameId, slotId, version), JSON.stringify(snapshot));
}

export function readSave(
  gameId: string,
  slotId: string,
  storage: StorageLike = getDefaultStorage(),
): SaveSnapshot | null {
  for (const version of [2, 1] as const) {
    const raw = storage.getItem(saveKey(gameId, slotId, version));
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as unknown;
      const result = SaveSnapshotSchema.safeParse(parsed);
      if (result.success) return result.data;
    } catch {
      /* ignore corrupted slot */
    }
  }
  return null;
}

export function deleteSave(
  gameId: string,
  slotId: string,
  storage: StorageLike = getDefaultStorage(),
): void {
  storage.removeItem(saveKey(gameId, slotId, 2));
  storage.removeItem(saveKey(gameId, slotId, 1));
}

export function listSaves(
  gameId: string,
  storage: StorageLike = getDefaultStorage(),
): Record<string, SaveSlotSummary | null> {
  const result: Record<string, SaveSlotSummary | null> = {};
  for (const slotId of SAVE_SLOTS) {
    const snap = readSave(gameId, slotId, storage);
    result[slotId] = snap
      ? {
          slotId: snap.slotId,
          savedAt: snap.savedAt,
          locationName: snap.locationName,
          floorLabel: snap.floorLabel,
          questSummary: snap.questSummary,
          schemaVersion: snap.schemaVersion,
          summary: snap.summary,
          ...(snap.progressSummary ? { progressSummary: snap.progressSummary } : {}),
          ...(snap.statusSummary ? { statusSummary: snap.statusSummary } : {}),
          ...(snap.playTimeSec !== undefined ? { playTimeSec: snap.playTimeSec } : {}),
        }
      : null;
  }
  return result;
}
