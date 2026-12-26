import type { AttacheCaseBoard } from '../../../../shared/case/engine/case-board.ts';
import { checkKitLayout } from '../../engine/field-kit.ts';
import { loadMetaProfile, loadRecord } from './spectrum-profile.ts';

export type PrologueMode = 'first' | 'replay' | 'pending';
type Kit = ReturnType<AttacheCaseBoard['snapshotLayout']> & { uidCounter: number; locked?: string[] };

// One key replaces the pending kit with its receipt on departure. No tutorial
// items pass through the warehouse, including when local storage is blocked.
const KEY = 'ruinalike_spectrum_prologue_v1';
const DONE = 'done';
let fallback: string | undefined;

function write(value: string) {
  try {
    localStorage.setItem(KEY, value);
    fallback = undefined;
  } catch {
    fallback = value;
  }
}

function read(): Kit | 'done' | 'first' | undefined {
  let raw: string | null;
  try {
    raw = fallback ?? localStorage.getItem(KEY);
  } catch {
    return;
  }
  if (raw === null) return;
  if (raw === DONE || raw === 'first') return raw;
  try {
    const kit: Kit = JSON.parse(raw);
    if (
      kit && Array.isArray(kit.bags) && Array.isArray(kit.placed) && Array.isArray(kit.tray) &&
      Number.isSafeInteger(kit.uidCounter) && kit.uidCounter >= 0
    ) return kit;
  } catch {
    // Corrupt data must not reset the one-time grant.
  }
  return DONE;
}

export function prologueEntry(): 'first' | 'pending' | undefined {
  const saved = read();
  if (saved === DONE) return;
  if (saved === 'first') return 'first';
  if (saved) return 'pending';
  const record = loadRecord();
  if (record.runs > 0 || record.wins > 0 || loadMetaProfile().unlocked) return;
  return 'first';
}

// Classic scores share the historical record. Keep them from turning a new
// player into a legacy extraction player before their first real run.
export function rememberUnplayedPrologue() {
  if (read() === undefined && prologueEntry() === 'first') write('first');
}

export function savePrologueKit(board: AttacheCaseBoard, locked?: ReadonlySet<string>): void {
  if (prologueEntry() !== 'first') return;
  write(JSON.stringify({ ...board.snapshotLayout(), uidCounter: board.uidCounter, locked: locked && [...locked] }));
}

export function consumePrologueKit(): boolean {
  if (typeof read() !== 'object') return false;
  write(DONE);
  return true;
}

// Validate against the fresh extraction kit's own definitions, including its
// bag types. Never replace the catalog, recipes or the initial kit on error.
function validatedCounter(board: AttacheCaseBoard, kit: Kit): number | undefined {
  const seen = new Set<string>();
  let counter = Math.max(board.uidCounter, kit.uidCounter);
  let hasBag = false;
  for (const items of [kit.bags, kit.placed, kit.tray]) {
    for (const item of items) {
      if (!item || typeof item.uid !== 'string' || !item.uid || seen.has(item.uid)) return;
      if (typeof item.id !== 'string' || item.id === '__base' || !Object.hasOwn(board.itemsById, item.id)) return;
      const def = board.getDef(item)!;
      const bag = def.type === 'bag';
      if (items !== kit.tray && bag !== (items === kit.bags)) return;
      hasBag ||= bag;
      const { x, y, rotation, count = 1, durability = 0, loaded = 0, chamber, upgrade } = item;
      if (![x, y, rotation].every(Number.isSafeInteger) || rotation < 0 || rotation > 3) return;
      if (!Number.isSafeInteger(count) || count < 1 || count > (def.stackLimit ?? 1)) return;
      if (!Number.isFinite(durability) || durability < 0 || !Number.isSafeInteger(loaded) || loaded < 0) return;
      if (chamber !== undefined && typeof chamber !== 'string') return;
      if (upgrade !== undefined && typeof upgrade !== 'string') return;
      // Only a real warehouse withdrawal can originate returnable stock.
      if (item.origins !== undefined) return;
      seen.add(item.uid);
      counter = Math.max(counter, Number(/_(\d+)$/.exec(item.uid)?.[1] ?? 0));
    }
  }
  if (hasBag && Number.isSafeInteger(counter + 1) && !checkKitLayout(board, kit)) return counter;
}

export function restorePrologueKit(board: AttacheCaseBoard, locked?: Set<string>): boolean {
  const kit = read();
  if (typeof kit !== 'object' || board.craftTx.pending) return false;
  const counter = validatedCounter(board, kit);
  if (counter === undefined) {
    consumePrologueKit();
    return false;
  }
  board.restoreLayout(kit);
  board.uidCounter = counter;
  board.history.clear();
  locked?.clear();
  if (locked && Array.isArray(kit.locked)) {
    for (const item of [...board.bags, ...board.placed, ...board.tray]) {
      if (kit.locked.includes(item.uid)) locked.add(item.uid);
    }
  }
  return true;
}
