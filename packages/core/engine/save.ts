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

function isValidSnapshot(raw: unknown): raw is SaveSnapshot {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Partial<SaveSnapshot>;
  return (
    obj.schemaVersion === 1 &&
    typeof obj.gameId === 'string' &&
    typeof obj.slotId === 'string' &&
    typeof obj.savedAt === 'string' &&
    Boolean(obj.data) &&
    typeof obj.data?.currentLocation === 'string' &&
    typeof obj.data?.inkStateJson === 'string'
  );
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
    return isValidSnapshot(parsed) ? parsed : null;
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
