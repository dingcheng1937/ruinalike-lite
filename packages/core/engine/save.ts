import { SaveSnapshotSchema } from '../../schema/index.ts';
import type { SaveSnapshot, SaveSlotSummary } from './types.ts';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const SAVE_SLOTS = ['auto', 'slot-1', 'slot-2', 'slot-3'] as const;
export type SaveSlotId = (typeof SAVE_SLOTS)[number];

export function saveKey(gameId: string, slotId: string): string {
  return `ruinalike-lite:${gameId}:saves:v1:${slotId}`;
}

function getDefaultStorage(): StorageLike {
  return window.localStorage;
}

export function writeSave(
  gameId: string,
  slotId: string,
  snapshot: SaveSnapshot,
  storage: StorageLike = getDefaultStorage(),
): void {
  storage.setItem(saveKey(gameId, slotId), JSON.stringify(snapshot));
}

export function readSave(
  gameId: string,
  slotId: string,
  storage: StorageLike = getDefaultStorage(),
): SaveSnapshot | null {
  const raw = storage.getItem(saveKey(gameId, slotId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    const result = SaveSnapshotSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function deleteSave(
  gameId: string,
  slotId: string,
  storage: StorageLike = getDefaultStorage(),
): void {
  storage.removeItem(saveKey(gameId, slotId));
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
          summary: snap.summary,
        }
      : null;
  }
  return result;
}
