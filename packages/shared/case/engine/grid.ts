import type { ShapeBuffPoint, ShapeCell } from './shape.ts';

const cellKey = (x: number, y: number): string => `${x},${y}`;

export interface OccupancyAddResult {
  ok: boolean;
  reason?: string;
  at?: string;
}

export class Occupancy {
  map: Map<string, string>;

  constructor() {
    this.map = new Map();
  }

  add(uid: string, cells: ShapeCell[]): OccupancyAddResult {
    for (const c of cells) {
      const k = cellKey(c.x, c.y);
      const existing = this.map.get(k);
      if (existing && existing !== uid) {
        return { ok: false, reason: `格位已被 ${existing} 占用`, at: k };
      }
    }
    for (const c of cells) {
      this.map.set(cellKey(c.x, c.y), uid);
    }
    return { ok: true };
  }

  remove(uid: string, cells?: ShapeCell[]): void {
    if (cells) {
      for (const c of cells) {
        const k = cellKey(c.x, c.y);
        if (this.map.get(k) === uid) this.map.delete(k);
      }
      return;
    }
    const toDelete: string[] = [];
    for (const [k, owner] of this.map.entries()) {
      if (owner === uid) toDelete.push(k);
    }
    for (const k of toDelete) {
      this.map.delete(k);
    }
  }

  cellsOf(uid: string): ShapeCell[] {
    const out: ShapeCell[] = [];
    for (const [k, owner] of this.map.entries()) {
      if (owner === uid) {
        const [x, y] = k.split(',').map(Number);
        out.push({ x, y });
      }
    }
    return out;
  }

  ownerOf(x: number, y: number): string | undefined {
    return this.map.get(cellKey(x, y));
  }

  has(x: number, y: number): boolean {
    return this.map.has(cellKey(x, y));
  }

  snapshot(): Map<string, string> {
    return new Map(this.map);
  }

  restore(snap: Map<string, string>): void {
    this.map = new Map(snap);
  }
}

export class LayoutHistory<TSnap> {
  private readonly maxSteps: number;
  private undoStack: TSnap[];
  private redoStack: TSnap[];

  constructor(maxSteps = 40) {
    this.maxSteps = Math.max(1, maxSteps);
    this.undoStack = [];
    this.redoStack = [];
  }

  push(snapshot: TSnap): void {
    this.undoStack.push(JSON.parse(JSON.stringify(snapshot)) as TSnap);
    if (this.undoStack.length > this.maxSteps) {
      this.undoStack.shift();
    }
    this.redoStack.length = 0;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(currentSnapshot: TSnap): TSnap | null {
    const prev = this.undoStack.pop();
    if (!prev) return null;
    this.redoStack.push(JSON.parse(JSON.stringify(currentSnapshot)) as TSnap);
    return prev;
  }

  redo(currentSnapshot: TSnap): TSnap | null {
    const next = this.redoStack.pop();
    if (!next) return null;
    this.undoStack.push(JSON.parse(JSON.stringify(currentSnapshot)) as TSnap);
    return next;
  }

  clear(): void {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }
}

export interface AdjacencyPlacedEntry {
  uid: string;
  cells: ShapeCell[];
  buffPoints: ShapeBuffPoint[];
}

/**
 * Finds unique target UIDs linked from a source item's explicit buff points (`☆/◇/○`)
 * or, if no buff points are defined on the source, 4-orthogonally adjacent cells.
 */
export function computeAdjacencyTargets(
  source: AdjacencyPlacedEntry,
  occupancy: Occupancy,
): string[] {
  const targets = new Set<string>();
  if (source.buffPoints.length > 0) {
    for (const bp of source.buffPoints) {
      const owner = occupancy.ownerOf(bp.x, bp.y);
      if (owner && owner !== source.uid) {
        targets.add(owner);
      }
    }
    return [...targets];
  }

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const c of source.cells) {
    for (const [dx, dy] of dirs) {
      const owner = occupancy.ownerOf(c.x + dx, c.y + dy);
      if (owner && owner !== source.uid) {
        targets.add(owner);
      }
    }
  }
  return [...targets];
}
