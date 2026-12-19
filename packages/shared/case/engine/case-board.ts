import type {
  CaseItemDef,
  CaseRecipeDef,
  DepthWeaponId,
  GridCaseCatalog,
} from '../../../schema/index.ts';
import { CraftTransaction, listAvailableRecipes, type AvailableCaseRecipe } from './craft.ts';
import { computeAdjacencyTargets, LayoutHistory, Occupancy } from './grid.ts';
import { parseShape, rotateShape, shapeGeometry, type AbsShape } from './shape.ts';

export interface CaseInstance {
  uid: string;
  id: string;
  x: number;
  y: number;
  rotation: number;
}

export interface SerializedCaseState {
  version: number;
  uidCounter: number;
  unlockedCells: string[];
  placed: CaseInstance[];
  tray: CaseInstance[];
  syncedExploreCounts: Record<string, number>;
}

export interface ResolvedWeaponMod {
  focusTimeMult: number;
  spreadMult: number;
  reloadTimeMult: number;
  magBonus: number;
  dmgMult: number;
  activeLabels: string[];
}

export type WeaponModMap = Record<DepthWeaponId, ResolvedWeaponMod>;

export interface AdjacencyLinkVisual {
  sourceUid: string;
  targetUid: string;
  label: string;
}

export interface BoardOpResult {
  ok: boolean;
  reason?: string;
  uid?: string;
}

function defaultWeaponMod(): ResolvedWeaponMod {
  return {
    focusTimeMult: 1,
    spreadMult: 1,
    reloadTimeMult: 1,
    magBonus: 0,
    dmgMult: 1,
    activeLabels: [],
  };
}

export class AttacheCaseBoard {
  readonly cols: number;
  readonly rows: number;
  readonly itemsById: Record<string, CaseItemDef>;
  readonly recipes: CaseRecipeDef[];
  uidCounter: number;
  unlockedCells: Set<string>;
  placed: CaseInstance[];
  tray: CaseInstance[];
  syncedExploreCounts: Record<string, number>;
  occupancy: Occupancy;
  history: LayoutHistory<{ placed: CaseInstance[]; tray: CaseInstance[] }>;
  craftTx: CraftTransaction;

  readonly beltRows: number;
  inBelt(inst: CaseInstance): boolean {
    const def = this.getDef(inst);
    if (!def || !this.placed.some(p => p.uid === inst.uid)) return false;
    const { cells } = shapeGeometry(def.shapePattern, inst.rotation, inst.x, inst.y);
    return cells.length > 0 && cells.every(c => c.y < this.beltRows && this.unlockedCells.has(c.x+','+c.y));
  }

  beltLinks() {
    const belt = new Set(this.placed.filter(i=>this.inBelt(i)).map(i=>i.uid));
    return this.getAdjacencyLinks().filter(l=>belt.has(l.sourceUid) && belt.has(l.targetUid));
  }

  constructor(catalog?: GridCaseCatalog) {
    const cfg = catalog?.config ?? {
      cols: 7,
      rows: 5,
      initialUnlockedRect: [0, 0, 6, 4] as [number, number, number, number],
    };
    this.beltRows = catalog?.config.beltRows ?? 0;
    this.cols = cfg.cols;
    this.rows = cfg.rows;
    this.itemsById = catalog?.items ?? {};
    this.recipes = catalog?.recipes ?? [];
    this.uidCounter = 100;
    this.unlockedCells = new Set();

    const [rx, ry, rw, rh] = cfg.initialUnlockedRect;
    for (let y = ry; y < Math.min(this.rows, ry + rh); y++) {
      for (let x = rx; x < Math.min(this.cols, rx + rw); x++) {
        this.unlockedCells.add(`${x},${y}`);
      }
    }

    this.placed = [];
    this.tray = [];
    this.syncedExploreCounts = {};
    this.occupancy = new Occupancy();
    this.history = new LayoutHistory(40);
    this.craftTx = new CraftTransaction();

    if (catalog?.initialLoadout) {
      for (const p of catalog.initialLoadout.placed) {
        const def = this.itemsById[p.id];
        if (!def) continue;
        const inst: CaseInstance = {
          uid: this.nextUid('case'),
          id: p.id,
          x: p.x,
          y: p.y,
          rotation: p.rotation ?? 0,
        };
        const geom = shapeGeometry(def.shapePattern, inst.rotation, inst.x, inst.y);
        if (this.canFitGeometry(geom, inst.uid).ok) {
          this.placed.push(inst);
          this.occupancy.add(inst.uid, geom.cells);
        } else {
          this.tray.push({ ...inst, x: 0, y: 0, rotation: 0 });
        }
      }
      for (const id of catalog.initialLoadout.tray) {
        if (!this.itemsById[id]) continue;
        this.tray.push({
          uid: this.nextUid('case'),
          id,
          x: 0,
          y: 0,
          rotation: 0,
        });
      }
    }
  }

  nextUid(prefix = 'case'): string {
    this.uidCounter += 1;
    return `${prefix}_${this.uidCounter}`;
  }

  getDef(idOrInst: string | { id: string }): CaseItemDef | undefined {
    const id = typeof idOrInst === 'string' ? idOrInst : idOrInst.id;
    return this.itemsById[id];
  }

  snapshotLayout(): { placed: CaseInstance[]; tray: CaseInstance[] } {
    return {
      placed: this.placed.map((x) => ({ ...x })),
      tray: this.tray.map((x) => ({ ...x })),
    };
  }

  restoreLayout(snap: { placed: CaseInstance[]; tray: CaseInstance[] }): void {
    this.placed = snap.placed.map((x) => ({ ...x }));
    this.tray = snap.tray.map((x) => ({ ...x }));
    this.rebuildOccupancy();
  }

  rebuildOccupancy(): void {
    this.occupancy = new Occupancy();
    for (const inst of this.placed) {
      const def = this.itemsById[inst.id];
      if (!def) continue;
      const geom = shapeGeometry(def.shapePattern, inst.rotation, inst.x, inst.y);
      this.occupancy.add(inst.uid, geom.cells);
    }
  }

  canFitGeometry(geom: AbsShape, ignoreUid?: string): BoardOpResult {
    if (geom.cells.length === 0) {
      return { ok: false, reason: '无效物品形状' };
    }
    for (const c of geom.cells) {
      if (c.x < 0 || c.y < 0 || c.x >= this.cols || c.y >= this.rows) {
        return { ok: false, reason: '超出手提箱边界' };
      }
      if (!this.unlockedCells.has(`${c.x},${c.y}`)) {
        return { ok: false, reason: '包含未解锁格位' };
      }
      const owner = this.occupancy.ownerOf(c.x, c.y);
      if (owner && owner !== ignoreUid) {
        return { ok: false, reason: '与已有物品重叠' };
      }
    }
    return { ok: true };
  }

  canPlaceDefAt(itemId: string, x: number, y: number, rotation = 0, ignoreUid?: string): BoardOpResult {
    const def = this.itemsById[itemId];
    if (!def) return { ok: false, reason: `未知物品 ${itemId}` };
    const geom = shapeGeometry(def.shapePattern, rotation, x, y);
    return this.canFitGeometry(geom, ignoreUid);
  }

  placeFromTray(uid: string, x: number, y: number, rotation = 0): BoardOpResult {
    const idx = this.tray.findIndex((t) => t.uid === uid);
    if (idx === -1) return { ok: false, reason: '暂存区未找到该物品' };
    const inst = this.tray[idx];
    const check = this.canPlaceDefAt(inst.id, x, y, rotation);
    if (!check.ok) return check;

    this.history.push(this.snapshotLayout());
    this.tray.splice(idx, 1);
    const placedInst: CaseInstance = { ...inst, x, y, rotation: ((rotation % 4) + 4) % 4 };
    this.placed.push(placedInst);
    this.rebuildOccupancy();
    return { ok: true, uid: placedInst.uid };
  }

  moveOnBoard(uid: string, x: number, y: number, rotation?: number): BoardOpResult {
    const inst = this.placed.find((p) => p.uid === uid);
    if (!inst) return { ok: false, reason: '手提箱内未找到该物品' };
    const nextRot = rotation !== undefined ? ((rotation % 4) + 4) % 4 : inst.rotation;
    const check = this.canPlaceDefAt(inst.id, x, y, nextRot, uid);
    if (!check.ok) return check;

    this.history.push(this.snapshotLayout());
    inst.x = x;
    inst.y = y;
    inst.rotation = nextRot;
    this.rebuildOccupancy();
    return { ok: true, uid };
  }

  rotateOnBoard(uid: string): BoardOpResult {
    const inst = this.placed.find((p) => p.uid === uid);
    if (!inst) return { ok: false, reason: '手提箱内未找到该物品' };
    return this.moveOnBoard(uid, inst.x, inst.y, (inst.rotation + 1) % 4);
  }

  moveToTray(uid: string): BoardOpResult {
    const idx = this.placed.findIndex((p) => p.uid === uid);
    if (idx === -1) return { ok: false, reason: '手提箱内未找到该物品' };
    this.history.push(this.snapshotLayout());
    const [inst] = this.placed.splice(idx, 1);
    this.tray.push({ ...inst, x: 0, y: 0, rotation: 0 });
    this.rebuildOccupancy();
    return { ok: true, uid };
  }

  autoPlaceInBoard(itemId: string): BoardOpResult {
    const def = this.itemsById[itemId];
    if (!def) return { ok: false, reason: `未知物品 ${itemId}` };
    for (let rot = 0; rot < 4; rot++) {
      for (let y = 0; y < this.rows; y++) {
        for (let x = 0; x < this.cols; x++) {
          if (this.canPlaceDefAt(itemId, x, y, rot).ok) {
            const inst: CaseInstance = {
              uid: this.nextUid('case'),
              id: itemId,
              x,
              y,
              rotation: rot,
            };
            this.placed.push(inst);
            this.rebuildOccupancy();
            return { ok: true, uid: inst.uid };
          }
        }
      }
    }
    const trayInst: CaseInstance = {
      uid: this.nextUid('case'),
      id: itemId,
      x: 0,
      y: 0,
      rotation: 0,
    };
    this.tray.push(trayInst);
    return { ok: false, reason: '手提箱暂无空位，已放入待整理区', uid: trayInst.uid };
  }

  addItemToTray(itemId: string, count = 1): CaseInstance[] {
    const def = this.itemsById[itemId];
    if (!def || count <= 0) return [];
    this.history.clear();
    const added: CaseInstance[] = [];
    for (let i = 0; i < count; i++) {
      const inst: CaseInstance = {
        uid: this.nextUid('case'),
        id: itemId,
        x: 0,
        y: 0,
        rotation: 0,
      };
      this.tray.push(inst);
      added.push(inst);
    }
    if (def.unlockCellsOnAcquire) {
      this.unlockAdditionalCells(def.unlockCellsOnAcquire * count);
    }
    return added;
  }

  removeItemById(itemId: string, count = 1): number {
    let remaining = Math.max(0, count);
    while (remaining > 0) {
      const trayIdx = this.tray.findIndex((t) => t.id === itemId);
      if (trayIdx !== -1) {
        this.tray.splice(trayIdx, 1);
        remaining--;
        continue;
      }
      const placedIdx = this.placed.findIndex((p) => p.id === itemId);
      if (placedIdx !== -1) {
        this.placed.splice(placedIdx, 1);
        remaining--;
        continue;
      }
      break;
    }
    if (count - remaining > 0) {
      this.history.clear();
      this.rebuildOccupancy();
    }
    return count - remaining;
  }

  unlockAdditionalCells(count: number): number {
    let added = 0;
    for (let x = 0; x < this.cols && added < count; x++) {
      for (let y = 0; y < this.rows && added < count; y++) {
        const k = `${x},${y}`;
        if (!this.unlockedCells.has(k)) {
          this.unlockedCells.add(k);
          added++;
        }
      }
    }
    return added;
  }

  undo(): boolean {
    if (this.craftTx.pending) return false;
    const prev = this.history.undo(this.snapshotLayout());
    if (!prev) return false;
    this.restoreLayout(prev);
    return true;
  }

  redo(): boolean {
    if (this.craftTx.pending) return false;
    const next = this.history.redo(this.snapshotLayout());
    if (!next) return false;
    this.restoreLayout(next);
    return true;
  }

  listRecipes(showAll = false): AvailableCaseRecipe[] {
    return listAvailableRecipes(this.recipes, [...this.tray, ...this.placed], { showAll });
  }

  beginCraft(recipeId: string): { ok: boolean; reason?: string; recipe?: CaseRecipeDef } {
    const recipe = this.recipes.find((r) => r.id === recipeId);
    if (!recipe) return { ok: false, reason: `未知配方 ${recipeId}` };
    const res = this.craftTx.begin(recipe, { tray: this.tray, placed: this.placed });
    if (!res.ok) return { ok: false, reason: res.reason };
    this.tray = (res.containers.tray ?? []) as CaseInstance[];
    this.placed = (res.containers.placed ?? []) as CaseInstance[];
    this.rebuildOccupancy();
    return { ok: true, recipe };
  }

  commitCraftToBoard(x: number, y: number, rotation = 0): BoardOpResult {
    const tx = this.craftTx.pending;
    if (!tx) return { ok: false, reason: '无进行中的合成事务' };
    const check = this.canPlaceDefAt(tx.recipe.resultId, x, y, rotation);
    if (!check.ok) return check;
    this.history.clear();
    this.craftTx.commit();
    const inst: CaseInstance = {
      uid: this.nextUid('case'),
      id: tx.recipe.resultId,
      x,
      y,
      rotation: ((rotation % 4) + 4) % 4,
    };
    this.placed.push(inst);
    this.rebuildOccupancy();
    return { ok: true, uid: inst.uid };
  }

  commitCraftToTray(): BoardOpResult {
    const tx = this.craftTx.pending;
    if (!tx) return { ok: false, reason: '无进行中的合成事务' };
    this.history.clear();
    this.craftTx.commit();
    const inst: CaseInstance = {
      uid: this.nextUid('case'),
      id: tx.recipe.resultId,
      x: 0,
      y: 0,
      rotation: 0,
    };
    this.tray.push(inst);
    return { ok: true, uid: inst.uid };
  }

  rollbackCraft(): boolean {
    const restored = this.craftTx.rollback();
    if (!restored) return false;
    this.restoreLayout({
      placed: (restored.placed ?? []) as CaseInstance[],
      tray: (restored.tray ?? []) as CaseInstance[],
    });
    return true;
  }

  getAdjacencyLinks(): AdjacencyLinkVisual[] {
    const links: AdjacencyLinkVisual[] = [];
    for (const src of this.placed) {
      const srcDef = this.itemsById[src.id];
      if (!srcDef?.adjacencyMod) continue;
      const geom = shapeGeometry(srcDef.shapePattern, src.rotation, src.x, src.y);
      const targetUids = computeAdjacencyTargets(
        { uid: src.uid, cells: geom.cells, buffPoints: geom.buffPoints },
        this.occupancy,
      );
      for (const targetUid of targetUids) {
        const targetInst = this.placed.find((p) => p.uid === targetUid);
        const targetDef = targetInst && this.itemsById[targetInst.id];
        if (!targetDef) continue;
        const mod = srcDef.adjacencyMod;
        const typeMatch = !mod.targetTypes || mod.targetTypes.includes(targetDef.type);
        const idMatch = !mod.targetIds || mod.targetIds.includes(targetDef.id);
        if (!typeMatch || !idMatch) continue;
        links.push({
          sourceUid: src.uid,
          targetUid,
          label: mod.description ?? srcDef.name,
        });
      }
    }
    return links;
  }

  computeWeaponMods(): WeaponModMap {
    const mods: WeaponModMap = {
      pistol: defaultWeaponMod(),
      shotgun: defaultWeaponMod(),
    };
    for (const link of this.getAdjacencyLinks()) {
      const src = this.placed.find((p) => p.uid === link.sourceUid);
      const dst = this.placed.find((p) => p.uid === link.targetUid);
      if (!src || !dst) continue;
      const srcDef = this.itemsById[src.id];
      const dstDef = this.itemsById[dst.id];
      const adj = srcDef?.adjacencyMod;
      const weaponId = dstDef?.weaponId;
      if (!adj || !weaponId) continue;

      const targetMod = mods[weaponId];
      if (adj.focusTimeMult) targetMod.focusTimeMult *= adj.focusTimeMult;
      if (adj.spreadMult) targetMod.spreadMult *= adj.spreadMult;
      if (adj.reloadTimeMult) targetMod.reloadTimeMult *= adj.reloadTimeMult;
      if (adj.magBonus) targetMod.magBonus += adj.magBonus;
      if (adj.dmgMult) targetMod.dmgMult *= adj.dmgMult;
      targetMod.activeLabels.push(`${srcDef.name} → ${dstDef.name}`);
    }
    return mods;
  }

  getPlacedWeapons(): DepthWeaponId[] {
    const out = new Set<DepthWeaponId>();
    for (const inst of this.placed) {
      const wId = this.itemsById[inst.id]?.weaponId;
      if (wId) out.add(wId);
    }
    return [...out];
  }

  getOccupiedCount(): number {
    return this.occupancy.map.size;
  }

  getUnlockedCount(): number {
    return this.unlockedCells.size;
  }

  syncExploreItemDelta(exploreItemId: string, newTotal: number): void {
    const prev = this.syncedExploreCounts[exploreItemId] ?? 0;
    const diff = newTotal - prev;
    if (diff === 0) return;
    const caseDef = Object.values(this.itemsById).find((d) => d.exploreItemId === exploreItemId);
    if (!caseDef) return;
    if (diff > 0) {
      this.addItemToTray(caseDef.id, diff);
    } else {
      this.removeItemById(caseDef.id, -diff);
    }
    this.syncedExploreCounts[exploreItemId] = Math.max(0, newTotal);
  }

  // Crafting already changed these instances. Acknowledge the matching exploration
  // quantities without applying a second delta on the next open.
  acknowledgeInventory(exploreInv: Record<string, number>) {
    for (const def of Object.values(this.itemsById)) {
      if (def.exploreItemId) this.syncedExploreCounts[def.exploreItemId] = exploreInv[def.exploreItemId] ?? 0;
    }
  }

  syncFromExploreInventory(exploreInv: Record<string, number>): void {
    for (const def of Object.values(this.itemsById)) {
      if (!def.exploreItemId) continue;
      this.syncExploreItemDelta(def.exploreItemId, exploreInv[def.exploreItemId] ?? 0);
    }
  }

  getPreviewSize(itemId: string, rotation = 0): { width: number; height: number } {
    const def = this.itemsById[itemId];
    if (!def) return { width: 1, height: 1 };
    const rot = rotateShape(parseShape(def.shapePattern), rotation);
    return { width: Math.max(1, rot.width), height: Math.max(1, rot.height) };
  }

  serialize(): SerializedCaseState {
    return {
      version: 1,
      uidCounter: this.uidCounter,
      unlockedCells: [...this.unlockedCells],
      placed: this.placed.map((x) => ({ ...x })),
      tray: this.tray.map((x) => ({ ...x })),
      syncedExploreCounts: { ...this.syncedExploreCounts },
    };
  }

  static deserialize(raw: unknown, catalog?: GridCaseCatalog): AttacheCaseBoard {
    const board = new AttacheCaseBoard(catalog);
    if (!raw || typeof raw !== 'object') return board;
    const data = raw as Partial<SerializedCaseState>;
    if (typeof data.uidCounter === 'number') board.uidCounter = data.uidCounter;
    if (Array.isArray(data.unlockedCells) && data.unlockedCells.length > 0) {
      board.unlockedCells = new Set(data.unlockedCells);
    }
    if (Array.isArray(data.placed)) {
      board.placed = data.placed.map((x) => ({ ...x }));
    }
    if (Array.isArray(data.tray)) {
      board.tray = data.tray.map((x) => ({ ...x }));
    }
    if (data.syncedExploreCounts && typeof data.syncedExploreCounts === 'object') {
      board.syncedExploreCounts = { ...data.syncedExploreCounts };
    }
    board.rebuildOccupancy();
    return board;
  }
}
