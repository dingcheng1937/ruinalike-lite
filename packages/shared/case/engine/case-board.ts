import type {
  CaseItemDef,
  CaseRecipeDef,
  DepthWeaponId,
  GridCaseCatalog,
} from '../../../schema/index.ts';
import { CraftTransaction, listAvailableRecipes, type AvailableCaseRecipe } from './craft.ts';
import { computeAdjacencyTargets, LayoutHistory, Occupancy } from './grid.ts';
import { parseShape, rotateShape, shapeGeometry, type AbsShape } from './shape.ts';
import { removeUnits, type StackUnits } from './stack.ts';

export interface CaseInstance extends StackUnits {
  uid: string;
  id: string;
  x: number;
  y: number;
  rotation: number;
  durability?: number;
  upgrade?: string;
  loaded?: number;
  chamber?: string;
}

export interface SerializedCaseState {
  version: number;
  bags?: CaseInstance[];
  basePattern?: string;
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
  blocked?: string[];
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
  bags: CaseInstance[] = [];
  carryCols?: number;
  directCraft?: boolean;
  history: LayoutHistory<{ bags: CaseInstance[]; placed: CaseInstance[]; tray: CaseInstance[] }>;
  craftTx: CraftTransaction;

  readonly beltRows: number;
  inBelt(inst: CaseInstance): boolean {
    const def = this.getDef(inst);
    if (!def || !this.placed.some((p) => p.uid === inst.uid)) return false;
    const { cells } = shapeGeometry(def.shapePattern, inst.rotation, inst.x, inst.y);
    return (
      cells.length > 0 &&
      cells.every((c) => c.y < this.beltRows && this.unlockedCells.has(c.x + ',' + c.y))
    );
  }

  beltLinks() {
    const belt = new Set(this.placed.filter((i) => this.inBelt(i)).map((i) => i.uid));
    return this.getAdjacencyLinks().filter((l) => belt.has(l.sourceUid) && belt.has(l.targetUid));
  }

  constructor(catalog?: GridCaseCatalog) {
    const cfg = catalog?.config ?? {
      cols: 7,
      rows: 5,
      initialUnlockedRect: [0, 0, 6, 4] as [number, number, number, number],
    };
    this.beltRows = catalog?.config.beltRows ?? cfg.rows;
    this.cols = cfg.cols;
    this.rows = cfg.rows;
    this.itemsById = { ...catalog?.items };
    this.recipes = catalog?.recipes ?? [];
    this.uidCounter = 100;
    this.unlockedCells = new Set();

    const [rx, ry, rw, rh] = cfg.initialUnlockedRect;
    for (let y = ry; y < Math.min(this.rows, ry + rh); y++) {
      for (let x = rx; x < Math.min(this.cols, rx + rw); x++) {
        this.unlockedCells.add(`${x},${y}`);
      }
    }

    this.makeBase();
    this.placed = [];
    this.tray = [];
    this.syncedExploreCounts = {};
    this.occupancy = new Occupancy();
    this.history = new LayoutHistory(40);
    this.craftTx = new CraftTransaction();

    if (catalog?.initialLoadout) {
      const initial = [...catalog.initialLoadout.placed].sort(
        (a, b) => Number(this.getDef(b)?.type === 'bag') - Number(this.getDef(a)?.type === 'bag'),
      );
      for (const p of initial) {
        const def = this.itemsById[p.id];
        if (!def) continue;
        const inst: CaseInstance = {
          uid: this.nextUid('case'),
          id: p.id,
          x: p.x,
          y: p.y,
          rotation: p.rotation ?? 0,
        };
        if (def.type === 'bag') {
          this.tray.push(inst);
          this.moveBag(inst.uid, inst.x, inst.y, inst.rotation);
          this.history.clear();
          continue;
        }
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
        const stack = this.tray.find((i) => i.id === id && (i.count ?? 1) < this.limit(id));
        if (stack) {
          stack.count = (stack.count ?? 1) + 1;
          continue;
        }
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

  private makeBase() {
    const extras = this.bags.filter((b) => b.id !== '__base');
    const keys = new Set(this.unlockedCells);
    for (const b of extras) for (const c of this.cells(b)) keys.delete(c.x + ',' + c.y);
    const coords = [...keys].map((k) => k.split(',').map(Number));
    const x = Math.min(...coords.map((c) => c[0])),
      y = Math.min(...coords.map((c) => c[1]));
    const shapePattern = Array.from({ length: this.rows }, (_, j) =>
      Array.from({ length: this.cols }, (_, i) => (keys.has(i + ',' + j) ? '▣' : '.')).join(''),
    ).join('\n');
    this.itemsById.__base = {
      id: '__base',
      type: 'bag',
      name: '主包',
      shapePattern,
      description: '拖动包袋可携带内部物品，方向键整体平移。',
    };
    this.bags = [{ id: '__base', uid: 'base', x, y, rotation: 0 }, ...extras];
  }

  cells(item: CaseInstance) {
    return shapeGeometry(this.getDef(item)?.shapePattern ?? '', item.rotation, item.x, item.y)
      .cells;
  }

  contents(bag: CaseInstance) {
    const keys = new Set(this.cells(bag).map((c) => c.x + ',' + c.y));
    return this.placed.filter((i) => this.cells(i).some((c) => keys.has(c.x + ',' + c.y)));
  }

  moveBag(uid: string, x: number, y: number, rotation: number): BoardOpResult {
    const bag = [...this.bags, ...this.tray].find((b) => b.uid === uid);
    if (!bag || this.getDef(bag)?.type !== 'bag') return { ok: false, reason: '没有该包袋' };
    const inside = this.bags.includes(bag) ? this.contents(bag) : [];
    const keys = new Set(this.cells(bag).map((c) => c.x + ',' + c.y));
    const blocked = inside.filter(
      (i) => rotation !== bag.rotation || this.cells(i).some((c) => !keys.has(c.x + ',' + c.y)),
    );
    if (blocked.length)
      return {
        ok: false,
        blocked: blocked.map((i) => i.uid),
        reason: '请先移开' + blocked.map((i) => this.getDef(i)?.name).join('、'),
      };
    const occupied = new Set(
      this.bags
        .filter((b) => b.uid !== uid)
        .flatMap((b) => this.cells(b).map((c) => c.x + ',' + c.y)),
    );
    const cells = this.cells({ ...bag, x, y, rotation });
    if (
      !cells.length ||
      cells.some(
        (c) =>
          c.x < 0 ||
          c.y < 0 ||
          c.x >= this.cols ||
          c.y >= this.rows ||
          occupied.has(c.x + ',' + c.y),
      )
    )
      return { ok: false, reason: '包袋越界或重叠' };
    this.history.push(this.snapshotLayout());
    for (const i of inside) {
      i.x += x - bag.x;
      i.y += y - bag.y;
    }
    if (!this.bags.includes(bag)) {
      this.tray.splice(this.tray.indexOf(bag), 1);
      this.bags.push(bag);
    }
    Object.assign(bag, { x, y, rotation });
    this.rebuildOccupancy();
    return { ok: true, uid };
  }

  shiftAll(dx: number, dy: number) {
    if (
      this.bags.some((b) =>
        this.cells(b).some(
          (c) => c.x + dx < 0 || c.x + dx >= this.cols || c.y + dy < 0 || c.y + dy >= this.rows,
        ),
      )
    )
      return false;
    this.history.push(this.snapshotLayout());
    for (const i of [...this.bags, ...this.placed]) {
      i.x += dx;
      i.y += dy;
    }
    this.rebuildOccupancy();
    return true;
  }

  limit(id: string) {
    const d = this.getDef(id);
    return d?.type === 'component' && !d.adjacencyMod && !d.beltEffect && !d.grip
      ? (d.stackLimit ?? 1)
      : 1;
  }

  // Prefer empty sockets. A loose supply can move, but never displace a weapon or a live link.
  fitAttachment(uid: string, targetUid: string): boolean {
    if (this.craftTx.pending) return false;
    const item = [...this.placed, ...this.tray].find(i => i.uid === uid);
    const target = this.placed.find(i => i.uid === targetUid);
    const def = item && this.getDef(item);
    if (!item || !target || !def?.adjacencyMod || this.cells(item).length !== 1) return false;
    const links = this.beltLinks();
    for (const relocate of [false, true]) {
      for (let rotation = 0; rotation < 4; rotation++) {
        const shape = shapeGeometry(def.shapePattern, rotation, 0, 0);
        for (const star of shape.buffPoints) for (const cell of this.cells(target)) {
          const x = cell.x - star.x, y = cell.y - star.y;
          if (!this.unlockedCells.has(x + ',' + y)) continue;
          const owner = this.occupancy.ownerOf(x, y);
          const other = this.placed.find(i => i.uid === owner && i.uid !== uid);
          if (!!other !== relocate) continue;
          const trial = this.fork();
          if (other) {
            if (this.getDef(other)?.grip || this.cells(other).length !== 1 ||
                links.some(l => l.sourceUid === other.uid || l.targetUid === other.uid)) continue;
            trial.moveToTray(other.uid);
          }
          if (!trial.drop(uid, x, y, rotation).ok) continue;
          if (other) {
            const slot = [...trial.unlockedCells].map(k => k.split(',').map(Number))
              .find(([cx, cy]) => trial.canPlaceDefAt(other.id, cx, cy, other.rotation).ok);
            if (!slot || !trial.drop(other.uid, slot[0], slot[1], other.rotation).ok) continue;
          }
          if (!trial.beltLinks().some(l => l.sourceUid === uid && l.targetUid === targetUid)) continue;
          this.history.push(this.snapshotLayout());
          this.restoreLayout(trial.snapshotLayout());
          return true;
        }
      }
    }
    return false;
  }

  stowTray() {
    const before = this.snapshotLayout();
    if (this.craftTx.pending) return false;
    const trial = this.fork();
    for (const item of [...trial.tray].sort(
      (a, b) => Number(trial.getDef(b)?.type === 'bag') - Number(trial.getDef(a)?.type === 'bag'),
    )) {
      for (const target of trial.placed.filter(
        (t) => t.id === item.id && (t.count ?? 1) < trial.limit(t.id),
      )) {
        trial.drop(item.uid, target.x, target.y, item.rotation);
        if (!trial.tray.includes(item)) break;
      }
      if (!trial.tray.includes(item)) continue;
      outer: for (let r = 0; r < 4; r++)
        for (let y = 0; y < trial.rows; y++)
          for (let x = 0; x < trial.cols; x++) {
            if (trial.drop(item.uid, x, y, r).ok) break outer;
          }
      if (trial.tray.includes(item)) return false;
    }
    this.history.push(before);
    this.restoreLayout(trial.snapshotLayout());
    return true;
  }

  split(uid: string) {
    const i = [...this.placed, ...this.tray].find((t) => t.uid === uid);
    if (!i?.count || i.count < 2) return false;
    this.history.push(this.snapshotLayout());
    const single = { ...i, count: 0, x: 0, y: 0, uid: this.nextUid() };
    delete single.origins;
    removeUnits(i, 1, single);
    this.tray.push(single);
    return true;
  }

  /** Detached preview with the same recipes and UID sequence, but its own history. */
  fork(layout = this.snapshotLayout()) {
    const copy = new AttacheCaseBoard({
      config: {
        cols: this.cols,
        rows: this.rows,
        beltRows: this.beltRows,
        initialUnlockedRect: [0, 0, 1, 1],
      },
      items: this.itemsById,
      recipes: [...this.recipes],
      initialLoadout: { placed: [], tray: [] },
    });
    copy.itemsById.__base = this.itemsById.__base;
    copy.carryCols = this.carryCols;
    copy.directCraft = this.directCraft;
    copy.uidCounter = this.uidCounter;
    copy.restoreLayout(layout);
    return copy;
  }

  preview(uid: string, x: number, y: number, rotation: number, emptyOnly = false) {
    const copy = this.fork();
    const result = !emptyOnly ? copy.drop(uid, x, y, rotation)
      : copy.tray.some(item => item.uid === uid)
        ? copy.placeFromTray(uid, x, y, rotation)
        : copy.moveOnBoard(uid, x, y, rotation);
    return { result, board: copy };
  }

  drop(uid: string, x: number, y: number, rotation: number): BoardOpResult {
    const item = [...this.placed, ...this.tray, ...this.bags].find((i) => i.uid === uid);
    if (!item) return { ok: false, reason: '找不到物品' };
    if (this.getDef(item)?.type === 'bag') return this.moveBag(uid, x, y, rotation);
    const fromTray = this.tray.includes(item);
    const cells = this.cells({ ...item, x, y, rotation });
    const hits = new Set(
      cells.map((c) => this.occupancy.ownerOf(c.x, c.y)).filter((h) => h && h !== uid),
    );
    const other = this.placed.find((t) => hits.has(t.uid));
    if (hits.size === 1 && other && cells.every((c) => this.unlockedCells.has(c.x + ',' + c.y))) {
      if (other.id === item.id && this.limit(item.id) > 1) {
        const amount = Math.min(this.limit(item.id) - (other.count ?? 1), item.count ?? 1);
        if (amount <= 0) return { ok: false, reason: '该堆已满' };
        this.history.push(this.snapshotLayout());
        removeUnits(item, amount, other);
        const list = fromTray ? this.tray : this.placed;
        if (!item.count) list.splice(list.indexOf(item), 1);
        this.rebuildOccupancy();
        return { ok: true, uid: other.uid, reason: '合并 ×' + amount };
      }
      if (!fromTray) {
        const fits = this.cells({ ...other, x: item.x, y: item.y }).every((c) => {
          const owner = this.occupancy.ownerOf(c.x, c.y);
          return (
            this.unlockedCells.has(c.x + ',' + c.y) &&
            (!owner || owner === uid || owner === other.uid) &&
            !cells.some((p) => p.x === c.x && p.y === c.y)
          );
        });
        if (fits) {
          this.history.push(this.snapshotLayout());
          Object.assign(other, { x: item.x, y: item.y });
          Object.assign(item, { x, y, rotation });
          this.rebuildOccupancy();
          return { ok: true, uid, reason: '互换 · ' + this.getDef(other)?.name };
        }
      }
    }
    return fromTray
      ? this.placeFromTray(uid, x, y, rotation)
      : this.moveOnBoard(uid, x, y, rotation);
  }

  resolveGrip(item: CaseInstance, links = this.beltLinks()) {
    const grip = this.getDef(item)?.grip;
    if (!grip) return;
    // Resolve once per instance. Duplicate bonuses never multiply across links.
    const result = { ...grip, linked: false, precisionBonus: 0, interruptDamage: 0, guardSaving: 0 };
    for (const link of links) {
      if (link.targetUid !== item.uid) continue;
      const src = this.placed.find((i) => i.uid === link.sourceUid);
      const effect = src && this.getDef(src)?.beltEffect;
      if (!effect) continue;
      if (effect.cooldown) result.cooldown = Math.min(result.cooldown, effect.cooldown);
      if (effect.stamina) result.stamina = Math.min(result.stamina, effect.stamina);
      result.precisionBonus = Math.max(result.precisionBonus, effect.precisionBonus ?? 0);
      result.interruptDamage = Math.max(result.interruptDamage, effect.interruptDamage ?? 0);
      result.guardSaving = Math.max(result.guardSaving, effect.guardSaving ?? 0);
      result.linked = true;
    }
    return result;
  }

  nextUid(prefix = 'case'): string {
    this.uidCounter += 1;
    return `${prefix}_${this.uidCounter}`;
  }

  getDef(idOrInst: string | { id: string }): CaseItemDef | undefined {
    const id = typeof idOrInst === 'string' ? idOrInst : idOrInst.id;
    return this.itemsById[id];
  }

  snapshotLayout() {
    return {
      bags: this.bags.map((x) => ({ ...x })),
      placed: this.placed.map((x) => ({ ...x })),
      tray: this.tray.map((x) => ({ ...x })),
    };
  }

  restoreLayout(snap: {
    bags?: CaseInstance[];
    placed: CaseInstance[];
    tray: CaseInstance[];
  }): void {
    if (snap.bags) this.bags = snap.bags.map((x) => ({ ...x }));
    this.placed = snap.placed.map((x) => ({ ...x }));
    this.tray = snap.tray.map((x) => ({ ...x }));
    this.rebuildOccupancy();
  }

  rebuildOccupancy(): void {
    this.unlockedCells = new Set(
      this.bags.flatMap((b) => this.cells(b).map((c) => c.x + ',' + c.y)),
    );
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

  canPlaceDefAt(
    itemId: string,
    x: number,
    y: number,
    rotation = 0,
    ignoreUid?: string,
  ): BoardOpResult {
    const def = this.itemsById[itemId];
    if (!def) return { ok: false, reason: `未知物品 ${itemId}` };
    if (def.type === 'bag') return { ok: false, reason: '请在包袋层拼装' };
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
    const placedInst = Object.assign(inst, { x, y, rotation: ((rotation % 4) + 4) % 4 });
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

  moveToTray(uid: string, preserveRotation = false): BoardOpResult {
    const bag = this.bags.find((b) => b.uid === uid);
    if (bag) {
      if (bag.id === '__base' || this.contents(bag).length)
        return { ok: false, reason: '主包不可移除，扩展包需先清空' };
      this.history.push(this.snapshotLayout());
      this.bags.splice(this.bags.indexOf(bag), 1);
      this.tray.push(bag);
      this.rebuildOccupancy();
      return { ok: true, uid };
    }
    const idx = this.placed.findIndex((p) => p.uid === uid);
    if (idx === -1) return { ok: false, reason: '手提箱内未找到该物品' };
    this.history.push(this.snapshotLayout());
    const [inst] = this.placed.splice(idx, 1);
    this.tray.push({ ...inst, x: 0, y: 0, rotation: preserveRotation ? inst.rotation : 0 });
    this.rebuildOccupancy();
    return { ok: true, uid };
  }

  autoPlaceInBoard(itemId: string): BoardOpResult {
    const def = this.itemsById[itemId];
    if (!def || itemId === '__base' || this.craftTx.pending)
      return { ok: false, reason: '当前无法放入该物品' };
    const stack = this.placed.find((t) => t.id === itemId && (t.count ?? 1) < this.limit(itemId));
    if (stack) {
      this.history.push(this.snapshotLayout());
      stack.count = (stack.count ?? 1) + 1;
      return { ok: true, uid: stack.uid };
    }
    if (def.type === 'bag') {
      const [bag] = this.addItemToTray(itemId);
      return { ok: this.bags.includes(bag), uid: bag?.uid };
    }
    for (let rot = 0; rot < 4; rot++) {
      for (let y = 0; y < this.rows; y++) {
        for (let x = 0; x < this.cols; x++) {
          if (this.canPlaceDefAt(itemId, x, y, rot).ok) {
            this.history.push(this.snapshotLayout());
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
    this.history.clear();
    this.tray.push(trayInst);
    return { ok: false, reason: '手提箱暂无空位，已放入待整理区', uid: trayInst.uid };
  }

  addItemToTray(itemId: string, count = 1): CaseInstance[] {
    const def = this.itemsById[itemId];
    if (!def || count <= 0 || this.craftTx.pending || itemId === '__base') return [];
    this.history.clear();
    const added: CaseInstance[] = [];
    const limit = this.limit(itemId);
    for (let i = 0; i < count; i++) {
      const stack = [...this.placed, ...this.tray].find(
        (t) => t.id === itemId && (t.count ?? 1) < limit,
      );
      if (stack) {
        stack.count = (stack.count ?? 1) + 1;
        added.push(stack);
        continue;
      }
      const inst: CaseInstance = {
        uid: this.nextUid('case'),
        id: itemId,
        x: 0,
        y: 0,
        rotation: 0,
      };
      this.tray.push(inst);
      if (def.type === 'bag') {
        outer: for (let r = 0; r < 4; r++)
          for (let y = 0; y < this.rows; y++)
            for (let x = 0; x < this.cols; x++) {
              if (this.moveBag(inst.uid, x, y, r).ok) break outer;
            }
        this.history.clear();
      }
      added.push(inst);
    }
    if (def.unlockCellsOnAcquire) {
      this.unlockAdditionalCells(def.unlockCellsOnAcquire * count);
    }
    return added;
  }

  consumeOne(uid: string) {
    if (this.craftTx.pending) return false;
    for (const list of [this.tray, this.placed]) {
      const i = list.findIndex((t) => t.uid === uid);
      if (i < 0) continue;
      const item = list[i];
      if ((item.count ?? 1) > 1) removeUnits(item, 1);
      else list.splice(i, 1);
      this.history.clear();
      this.rebuildOccupancy();
      return true;
    }
    return false;
  }

  removeItemById(itemId: string, count = 1): number {
    if (this.craftTx.pending || itemId === '__base') return 0;
    let remaining = Math.max(0, count);
    while (remaining > 0) {
      const target =
        this.tray.find((t) => t.id === itemId) ?? this.placed.find((t) => t.id === itemId);
      if (target && this.consumeOne(target.uid)) {
        remaining--;
        continue;
      }
      const bag = this.bags.find((b) => b.id === itemId);
      if (!bag) break;
      for (const item of this.contents(bag)) this.moveToTray(item.uid);
      this.bags.splice(this.bags.indexOf(bag), 1);
      remaining--;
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
    if (added) {
      this.history.clear();
      this.makeBase();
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
    // With a belt configured, only attachments fully inside the belt may buff weapons;
    // items stored in the lower rows are inert, matching the UI's "belt only" promise.
    const links = this.beltRows > 0 ? this.beltLinks() : this.getAdjacencyLinks();
    for (const link of links) {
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
      if (def.exploreItemId)
        this.syncedExploreCounts[def.exploreItemId] = exploreInv[def.exploreItemId] ?? 0;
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
      version: 2,
      bags: this.bags.map((x) => ({ ...x })),
      basePattern: this.itemsById.__base.shapePattern,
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
    if (data.bags && data.basePattern) {
      board.itemsById.__base.shapePattern = data.basePattern;
      board.bags = data.bags.map((x) => ({ ...x }));
    } else {
      // Legacy expansion was granted on pickup. Recover the exact supported cells once.
      for (const list of [board.placed, board.tray]) {
        for (const item of list.filter((i) => board.getDef(i)?.type === 'bag')) {
          list.splice(list.indexOf(item), 1);
          const initial = new Set(board.cells(board.bags[0]).map((c) => c.x + ',' + c.y));
          const extra = [...board.unlockedCells].filter((k) => !initial.has(k));
          const match = extra.find((k) => {
            const [x, y] = k.split(',').map(Number);
            return board
              .cells({ ...item, x, y, rotation: 0 })
              .every((c) => extra.includes(c.x + ',' + c.y));
          });
          if (match) {
            const [x, y] = match.split(',').map(Number);
            board.bags.push({ ...item, x, y, rotation: 0 });
            for (const c of board.cells(board.bags.at(-1)!))
              board.unlockedCells.delete(c.x + ',' + c.y);
          } else {
            // Irregular historical unlocks stay with the base. Never discard the physical bag.
            board.tray.push({ ...item, x: 0, y: 0, rotation: 0 });
          }
        }
      }
      board.makeBase();
    }
    board.rebuildOccupancy();
    return board;
  }
}
