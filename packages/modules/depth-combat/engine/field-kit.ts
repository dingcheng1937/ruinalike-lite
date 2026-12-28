import type { AttacheCaseBoard, CaseInstance } from '../../../shared/case/engine/case-board.ts';
import { removeUnits } from '../../../shared/case/engine/stack.ts';
import { shapeGeometry } from '../../../shared/case/engine/shape.ts';
import type { CaseItemDef } from '../../../schema/grid-case.ts';
import { SURVIVAL_CRAFT_OUTPUTS, SURVIVAL_REPAIR_SPEC } from './fps-run-catalog.ts';

export type Zone = 'gear' | 'store';
type Layout = ReturnType<AttacheCaseBoard['snapshotLayout']>;
export type Formula = { id: string; input: CaseInstance[]; result: string; zone: Zone };
export type CombinePlan =
  | { ok: false; error: string; consumed: CaseInstance[]; alternatives: string[] }
  | {
      ok: true;
      layout: Layout;
      output: CaseInstance;
      consumed: CaseInstance[];
      alternatives: string[];
      needsUid: boolean;
    };
const packs: Record<string, CaseItemDef> = {
  field_pack: {
    id: 'field_pack',
    type: 'bag',
    name: '基础包',
    value: 18,
    shapePattern: '▣▣▣\n▣▣▣',
    description: '容纳 6 格。贴着精密零件可改造成快拔包。',
  },
  wide_pack: {
    id: 'wide_pack',
    type: 'bag',
    name: '战术包',
    value: 32,
    shapePattern: '▣▣▣▣\n▣▣▣▣',
    description: '容纳 8 格。可跨包摆放大型装备。',
  },
  reload_pack: {
    id: 'reload_pack',
    type: 'bag',
    name: '快拔包',
    value: 44,
    shapePattern: '▣▣▣\n▣▣▣',
    description: '完整装入的实弹枪械换弹时间缩短 15%。',
  },
  aid_pack: {
    id: 'aid_pack',
    type: 'bag',
    name: '急救包',
    value: 38,
    shapePattern: '▣▣\n▣▣',
    description: '完整装入的治疗物品恢复量增加 20%。',
  },
};
const key = (c: { x: number; y: number }) => c.x + ',' + c.y;
function contains(board: AttacheCaseBoard, bag: CaseInstance, item: CaseInstance) {
  const area = new Set(board.cells(bag).map(key));
  return board.cells(item).every((c) => area.has(key(c)));
}
export function kitBonus(board: AttacheCaseBoard, item: CaseInstance) {
  if (!board.placed.some((i) => i.uid === item.uid)) return;
  const type = board.getDef(item)?.type;
  if (type !== 'medical' && type !== 'weapon') return;
  if (type === 'weapon' && board.placed.find((i) => i.id === item.id)?.uid !== item.uid) return;
  const bag = board.bags.find(
    (b) => (b.id === 'reload_pack' || b.id === 'aid_pack') && contains(board, b, item),
  );
  if (bag?.id === 'aid_pack' && type === 'medical') return 'heal';
  if (
    bag?.id === 'reload_pack' &&
    ['sls_pistol', 'm870_shotgun', 'm24_sniper', 'm79_launcher', 'vector_smg', 'm14_dmr'].includes(
      item.id,
    )
  )
    return 'reload';
}
export function isFieldKit(board: AttacheCaseBoard) {
  return !!board.itemsById.field_pack;
}
export const EXTRACTION_CARRY_COLS = 4;
export function isFiniteCarry(board: AttacheCaseBoard): boolean {
  return board.carryCols !== undefined && board.carryCols < board.cols;
}
export function storeColsForPage(b: AttacheCaseBoard, pageIndex: number): number {
  return isFiniteCarry(b) && pageIndex <= 0 ? b.carryCols! : b.cols;
}
export function carriedTray(b: AttacheCaseBoard): CaseInstance[] {
  return isFiniteCarry(b) ? b.tray.filter((i) => i.y < b.rows) : b.tray;
}
export function groundTray(b: AttacheCaseBoard): CaseInstance[] {
  return isFiniteCarry(b) ? b.tray.filter((i) => i.y >= b.rows) : [];
}
export function carryCellsUsed(b: AttacheCaseBoard): number {
  return carriedTray(b).reduce((sum, i) => sum + b.cells(i).length, 0);
}
export function carryCellsMax(b: AttacheCaseBoard): number {
  return (b.carryCols ?? b.cols) * b.rows;
}
function make(board: AttacheCaseBoard, id: string, x: number, y: number, count = 1): CaseInstance {
  return { id, uid: board.nextUid('kit'), x, y, rotation: 0, count };
}
// A storage page shares the equipment grid's dimensions. Only newly granted
// loot may create a new page. A failed manual drop never displaces another item.
export function storagePage(b: AttacheCaseBoard, i: CaseInstance) {
  return Math.floor(i.y / b.rows);
}
export function storagePages(b: AttacheCaseBoard) {
  return 1 + Math.max(0, ...b.tray.map((i) => storagePage(b, i)));
}
function fits(b: AttacheCaseBoard, i: CaseInstance, others: CaseInstance[], store = false) {
  const blocked = new Set(others.flatMap((j) => b.cells(j).map(key)));
  const page = store ? storagePage(b, i) : 0;
  const maxCols = store ? storeColsForPage(b, page) : b.cols;
  return b
    .cells(i)
    .every(
      (c) =>
        c.x >= 0 &&
        c.x < maxCols &&
        c.y >= 0 &&
        (store ? Math.floor(c.y / b.rows) === page : c.y < b.rows) &&
        !blocked.has(key(c)),
    );
}
function firstSpace(
  b: AttacheCaseBoard,
  others: CaseInstance[],
  i: CaseInstance,
  pages: number,
  startPage = 0,
) {
  for (let p = startPage; p < pages; p++) {
    const maxCols = storeColsForPage(b, p);
    for (let r = 0; r < 4; r++) {
      const rotation = (i.rotation + r) % 4;
      for (let y = p * b.rows; y < (p + 1) * b.rows; y++) {
        for (let x = 0; x < maxCols; x++) {
          const spot = { ...i, x, y, rotation };
          if (fits(b, spot, others, true)) return spot;
        }
      }
    }
  }
}
function repackPageZero(b: AttacheCaseBoard, items: CaseInstance[]): Map<string, CaseInstance> | undefined {
  const ordered = items
    .map((item, index) => ({ item, index, area: b.cells(item).length }))
    .sort((a, c) => c.area - a.area || a.index - c.index);
  const packed: CaseInstance[] = [];
  const result = new Map<string, CaseInstance>();
  for (const { item } of ordered) {
    const spot = firstSpace(b, packed, { ...item, y: item.y % b.rows }, 1, 0);
    if (!spot) return undefined;
    packed.push(spot);
    result.set(item.uid, spot);
  }
  return result;
}

export function organizeLoot(b: AttacheCaseBoard) {
  const placed: CaseInstance[] = [];
  const finite = isFiniteCarry(b);
  for (const i of b.tray) {
    const wasGround = finite && storagePage(b, i) >= 1;
    if (!fits(b, i, placed, true)) {
      let spot = firstSpace(
        b,
        placed,
        i,
        Math.max(2, storagePages(b) + 2),
        wasGround ? 1 : 0,
      );
      if (finite && !wasGround && spot && storagePage(b, spot) >= 1) {
        const carryPlaced = placed.filter((p) => storagePage(b, p) === 0);
        const repacked = repackPageZero(b, [...carryPlaced, i]);
        if (repacked) {
          for (const p of carryPlaced) Object.assign(p, repacked.get(p.uid)!);
          spot = repacked.get(i.uid)!;
        }
      }
      if (!spot) throw new Error('物品超出主背包尺寸 ' + i.id);
      Object.assign(i, spot);
    }
    placed.push(i);
  }
  b.history.clear();
}

export function equipSurvivalStarterKit(
  b: AttacheCaseBoard,
  packTier = 0,
  finiteCarry = true,
  directCraft = true,
) {
  Object.assign(b.itemsById, packs);
  b.carryCols = finiteCarry ? EXTRACTION_CARRY_COLS : undefined;
  b.directCraft = directCraft;
  if (b.itemsById.precision_parts) {
    b.itemsById.precision_parts = {
      ...b.itemsById.precision_parts,
      description: '共享稀缺原料：可合成「破势枪口」「耐用刀柄」，或贴着基础包改造成「快拔包」。',
    };
  }
  const put = (id: string, x: number, y: number, count = 1) => make(b, id, x, y, count);
  b.bags = [
    put(packTier >= 1 ? 'wide_pack' : 'field_pack', 0, 0),
    put(packTier >= 2 ? 'wide_pack' : 'field_pack', 0, 2),
  ];
  b.placed = [];
  // Keep Room 1 clean: 6 raw items placed in natural recipe pairs (scrap+cloth, plank+string, sticks, green_herb).
  b.tray = [
    put('scrap', 0, 0, 1),
    put('cloth', 1, 0, 1),
    put('plank', 0, 1, 1),
    put('string', 1, 1, 1),
    put('sticks', 0, 2, 1),
    put('green_herb', 2, 0, 1),
  ];
  b.rebuildOccupancy();
  organizeLoot(b);
}

export function equipKit(b: AttacheCaseBoard, starter: boolean, packTier = 0, tightAmmo = false) {
  Object.assign(b.itemsById, packs);
  if (b.itemsById.precision_parts) {
    b.itemsById.precision_parts = {
      ...b.itemsById.precision_parts,
      description: '共享稀缺原料：可合成「破势枪口」「耐用刀柄」，或贴着基础包改造成「快拔包」。',
    };
  }
  const put = (id: string, x: number, y: number, count = 1) => make(b, id, x, y, count);
  const stackCount = tightAmmo ? 6 : 10;
  b.bags = [
    put(starter && packTier >= 1 ? 'wide_pack' : 'field_pack', 0, 0),
    put(starter && packTier >= 2 ? 'wide_pack' : 'field_pack', 0, 2),
  ];
  if (starter) {
    b.placed = [
      put('sls_pistol', 0, 0),
      put('pistol_round', 2, 0, stackCount),
      put('pistol_round', 2, 1, stackCount),
      put('combat_knife', 0, 2),
      put('flare', 1, 2),
      put('green_herb', 1, 3),
      put('shell_round', 2, 2, 4),
    ];
    b.tray = [
      put('m870_shotgun', 0, 0),
      put('laser_sight', 3, 0),
      put('precision_parts', 4, 0),
      put('flux_core', 4, 1),
      put('frost_mag', 3, 1),
      put('red_herb', 5, 3),
    ];
  } else {
    b.bags.push(put('wide_pack', 3, 0), put('wide_pack', 3, 2));
    if (b.itemsById.gunsmith_kit && !b.tray.some((i) => i.id === 'gunsmith_kit')) {
      b.tray.push(put('gunsmith_kit', 0, 1));
    }
    if (b.itemsById.encrypted_drive && !b.tray.some((i) => i.id === 'encrypted_drive')) {
      b.tray.push(put('encrypted_drive', 6, 2));
    }
  }
  b.tray.push(put('reload_pack', 0, 2), put('aid_pack', 5, 0));
  b.rebuildOccupancy();
  organizeLoot(b);
}
export function kitEntries(b: AttacheCaseBoard, zone: Zone) {
  return zone === 'gear' ? [...b.bags, ...b.placed] : b.tray;
}
export function checkKitLayout(b: AttacheCaseBoard, l: Layout) {
  const covered = new Set(l.bags.flatMap((i) => b.cells(i).map(key)));
  for (const list of [l.bags, l.placed, l.tray]) {
    const occupied = new Set<string>();
    for (const i of list) {
      const page = list === l.tray ? storagePage(b, i) : 0;
      const maxCols = list === l.tray ? storeColsForPage(b, page) : b.cols;
      for (const c of b.cells(i)) {
        const k = key(c);
        if (
          c.x < 0 ||
          c.x >= maxCols ||
          c.y < 0 ||
          (list === l.tray ? Math.floor(c.y / b.rows) !== page : c.y >= b.rows)
        )
          return '超出网格边界';
        if (occupied.has(k)) return '位置已占用';
        if (list === l.placed && !covered.has(k)) return '需要先在这里铺设装备包';
        occupied.add(k);
      }
    }
  }
  return '';
}
export function moveKit(
  b: AttacheCaseBoard,
  uid: string,
  zone: Zone,
  x: number,
  y: number,
  rotation: number,
  preview = false,
) {
  if (![x, y, rotation].every(Number.isInteger) || rotation < 0 || rotation > 3) return '无效位置';
  const l = b.snapshotLayout();
  const src = [l.bags, l.placed, l.tray].find((a) => a.some((i) => i.uid === uid));
  if (!src) return '物品已移动';
  const item = src.find((i) => i.uid === uid)!;
  const bag = b.getDef(item)?.type === 'bag';
  const dst = zone === 'store' ? l.tray : bag ? l.bags : l.placed;
  const carried = src === l.bags ? b.contents(item) : [];
  if (carried.some((i) => !contains(b, item, i))) return '请先移开横跨两个包的物品';
  const next = { ...item, x, y, rotation };
  const capacity = storagePages(b);
  if (zone === 'store' && storagePage(b, next) >= capacity) return '超出主背包范围';
  if (src === dst) Object.assign(src[src.indexOf(item)], next);
  else {
    src.splice(src.indexOf(item), 1);
    dst.push(next);
  }
  for (const inside of carried) {
    const child = l.placed.find((i) => i.uid === inside.uid)!;
    if (zone === 'store') {
      l.placed.splice(l.placed.indexOf(child), 1);
      const spot = firstSpace(b, l.tray, child, capacity);
      if (!spot) return '主背包放不下包内物品';
      l.tray.push(spot);
    } else {
      const old = b.bags.find((i) => i.uid === uid)!;
      let dx = inside.x - old.x,
        dy = inside.y - old.y;
      for (let r = old.rotation; r !== rotation; r = (r + 1) % 4) {
        const bagH = b.getPreviewSize(old.id, r).height;
        const itemH = b.getPreviewSize(child.id, child.rotation).height;
        [dx, dy] = [bagH - dy - itemH, dx];
        child.rotation = (child.rotation + 1) % 4;
      }
      child.x = x + dx;
      child.y = y + dy;
    }
  }
  const error = checkKitLayout(b, l);
  if (!error && !preview) {
    b.history.push(b.snapshotLayout());
    b.restoreLayout(l);
  }
  return error;
}
export function discardToGround(
  b: AttacheCaseBoard,
  uid: string,
  locked?: ReadonlySet<string>,
): string {
  if (!isFiniteCarry(b)) return '当前模式不支持丢到地面';
  if (locked?.has(uid)) return '已锁定保护，请先解除锁定';
  const l = b.snapshotLayout();
  const src = [l.bags, l.placed, l.tray].find((a) => a.some((i) => i.uid === uid));
  const item = src?.find((i) => i.uid === uid);
  if (!src || !item) return '请选择随身物品';
  if (src === l.bags && b.contents(item).length > 0) return '请先取出包内装备';
  if (src === l.tray && storagePage(b, item) >= 1) return '物品已在地面暂存区';
  src.splice(src.indexOf(item), 1);
  const spot = firstSpace(b, l.tray, item, Math.max(2, storagePages(b) + 1), 1);
  if (!spot) return '地面暂存区空间不足';
  l.tray.push(spot);
  const error = checkKitLayout(b, l);
  if (error) return error;
  b.history.push(b.snapshotLayout());
  b.restoreLayout(l);
  return '';
}

export function pickupFromGround(b: AttacheCaseBoard, uid: string): string {
  const item = b.tray.find((i) => i.uid === uid && storagePage(b, i) >= 1);
  if (!item) return '请选择地面物品';
  const limit = b.getDef(item)?.stackLimit ?? 1;
  if (limit > 1) {
    const l = b.snapshotLayout();
    const src = l.tray.find((i) => i.uid === uid)!;
    let left = src.count ?? 1;
    for (const dst of [...l.tray.filter((i) => i.uid !== uid && storagePage(b, i) === 0), ...l.placed]) {
      if (dst.id !== src.id) continue;
      const room = limit - (dst.count ?? 1);
      if (room <= 0) continue;
      const take = Math.min(room, left);
      removeUnits(src, take, dst);
      left -= take;
      if (left <= 0) break;
    }
    if (left <= 0) {
      l.tray.splice(l.tray.indexOf(src), 1);
      if (!checkKitLayout(b, l)) {
        b.history.push(b.snapshotLayout());
        b.restoreLayout(l);
        return '';
      }
    }
  }
  // Try placing into Carry Bag Page 0 (4x4) first, compacting Page 0 if fragmented, then equipped gear bags.
  for (let r = 0; r < 4; r++) {
    const rot = (item.rotation + r) % 4;
    for (let y = 0; y < b.rows; y++) {
      for (let x = 0; x < storeColsForPage(b, 0); x++) {
        if (!moveKit(b, uid, 'store', x, y, rot, true)) {
          return moveKit(b, uid, 'store', x, y, rot);
        }
      }
    }
  }
  if (isFiniteCarry(b)) {
    const l = b.snapshotLayout();
    const carry = l.tray.filter((i) => i.uid !== uid && storagePage(b, i) === 0);
    const target = l.tray.find((i) => i.uid === uid)!;
    const repacked = repackPageZero(b, [...carry, target]);
    if (repacked) {
      for (const entry of [...carry, target]) Object.assign(entry, repacked.get(entry.uid)!);
      if (!checkKitLayout(b, l)) {
        b.history.push(b.snapshotLayout());
        b.restoreLayout(l);
        return '';
      }
    }
  }
  for (let r = 0; r < 4; r++) {
    const rot = (item.rotation + r) % 4;
    for (let y = 0; y < b.rows; y++) {
      for (let x = 0; x < b.cols; x++) {
        if (!moveKit(b, uid, 'gear', x, y, rot, true)) {
          return moveKit(b, uid, 'gear', x, y, rot);
        }
      }
    }
  }
  return '携行背包已满，请先丢弃或消耗其他物品';
}

export function clearGroundLoot(b: AttacheCaseBoard): number {
  if (!isFiniteCarry(b)) return 0;
  const before = b.tray.length;
  const kept = b.tray.filter((i) => i.y < b.rows);
  if (kept.length === before) return 0;
  b.tray = kept;
  b.history.clear();
  return before - kept.length;
}

export function transferKit(b: AttacheCaseBoard, uid: string) {
  const item = [...b.bags, ...b.placed, ...b.tray].find((i) => i.uid === uid);
  if (!item) return '请选择物品';
  if (isFiniteCarry(b) && b.tray.includes(item) && storagePage(b, item) >= 1) {
    return pickupFromGround(b, uid);
  }
  const dest = b.tray.includes(item) ? 'gear' : 'store';
  const pages = dest === 'gear' ? 1 : isFiniteCarry(b) ? 1 : storagePages(b);
  let fallback: number[] | undefined;
  for (let r = 0; r < 4; r++)
    for (let y = 0; y < b.rows * pages; y++) {
      const maxCols = dest === 'store' ? storeColsForPage(b, Math.floor(y / b.rows)) : b.cols;
      for (let x = 0; x < maxCols; x++) {
        const rot = (item.rotation + r) % 4;
        if (moveKit(b, uid, dest, x, y, rot, true)) continue;
        if (
          dest === 'gear' &&
          b.getDef(item)?.adjacencyMod &&
          !b
            .preview(uid, x, y, rot)
            .board.beltLinks()
            .some((l) => l.sourceUid === uid)
        ) {
          fallback ??= [x, y, rot];
          continue;
        }
        return moveKit(b, uid, dest, x, y, rot);
      }
    }
  if (fallback) return moveKit(b, uid, dest, fallback[0], fallback[1], fallback[2]);
  if (dest === 'store' && isFiniteCarry(b)) {
    const isBagItem = b.getDef(item)?.type === 'bag';
    if (!isBagItem || b.contents(item).length === 0) {
      const l = b.snapshotLayout();
      const src = isBagItem ? l.bags : l.placed;
      const target = src.find((i) => i.uid === uid);
      if (target) {
        src.splice(src.indexOf(target), 1);
        const carry = l.tray.filter((i) => storagePage(b, i) === 0);
        const repacked = repackPageZero(b, [...carry, target]);
        if (repacked) {
          l.tray.push(target);
          for (const entry of [...carry, target]) Object.assign(entry, repacked.get(entry.uid)!);
          if (!checkKitLayout(b, l)) {
            b.history.push(b.snapshotLayout());
            b.restoreLayout(l);
            return '';
          }
        }
      }
      const spilled = discardToGround(b, uid);
      if (!spilled) return '';
    }
  }
  return '没有合适的连续空格，请先调整摆放';
}
export function kitRecipes(b: AttacheCaseBoard) {
  if (!b.itemsById.reload_pack) return b.recipes;
  return [
    {
      id: 'craft_reload_pack',
      ingredients: ['field_pack', 'precision_parts'],
      resultId: 'reload_pack',
    },
    ...b.recipes,
  ];
}
/** Repairs take the first unlocked unit, even on a different page. */
export function planKitRepair(b: AttacheCaseBoard, target: CaseInstance, locked: ReadonlySet<string>) {
  const spec = SURVIVAL_REPAIR_SPEC[target.id];
  if (!spec) return;
  const cur = target.durability ?? spec.max;
  const after = Math.min(spec.max, cur + spec.gain);
  const material = [...b.placed, ...b.tray].find((i) => i.id === spec.mat && !locked.has(i.uid));
  return { ...spec, cur, after, material };
}

export function formulas(b: AttacheCaseBoard, locked: ReadonlySet<string>) {
  const out: Formula[] = [];
  const recipes = kitRecipes(b);
  if (b.directCraft) {
    const gearPool = kitEntries(b, 'gear').filter((i) => !locked.has(i.uid));
    const storePool = [...carriedTray(b), ...groundTray(b)].filter((i) => !locked.has(i.uid));
    const allPool = [...gearPool, ...storePool];
    const pickPair = (
      pool: CaseInstance[],
      first: string,
      second?: string,
    ): CaseInstance[] | undefined => {
      const a = pool.find((i) => i.id === first);
      if (!a) return;
      if (!second) return [a];
      const c = pool.find((i) => i.id === second && i.uid !== a.uid);
      if (c) return [a, c];
      if (first === second && (a.count ?? 1) >= 2) return [a, a];
    };
    for (const r of recipes) {
      if (r.ingredients.length < 1 || r.ingredients.length > 2) continue;
      const [first, second] = r.ingredients;
      const inGear = pickPair(gearPool, first, second);
      const inStore = pickPair(storePool, first, second);
      if (inGear) out.push({ id: r.id, input: inGear, result: r.resultId, zone: 'gear' });
      if (inStore) out.push({ id: r.id, input: inStore, result: r.resultId, zone: 'store' });
      if (!inGear && !inStore) {
        const across = pickPair(allPool, first, second);
        if (across) {
          const zone: Zone = gearPool.includes(across[0]) ? 'gear' : 'store';
          out.push({ id: r.id, input: across, result: r.resultId, zone });
        }
      }
    }
    return out;
  }
  for (const zone of ['gear', 'store'] as const) {
    const pool = kitEntries(b, zone).filter((i) => !locked.has(i.uid));
    for (const r of recipes) {
      if (r.ingredients.length < 1 || r.ingredients.length > 2) continue;
      const [first, second] = r.ingredients;
      for (const a of pool.filter((i) => i.id === first)) {
        if (!second) {
          out.push({ id: r.id, input: [a], result: r.resultId, zone });
          continue;
        }
        for (const c of pool.filter((i) => i.id === second && i.uid !== a.uid)) {
          if (zone === 'store' && storagePage(b, a) !== storagePage(b, c)) continue;
          if (
            b
              .cells(a)
              .some((p) => b.cells(c).some((q) => Math.abs(p.x - q.x) + Math.abs(p.y - q.y) === 1))
          ) {
            out.push({ id: r.id, input: [a, c], result: r.resultId, zone });
          }
        }
      }
    }
  }
  return out;
}
// Plan the entire exchange on a detached layout. Existing stacks, locks and page
// boundaries are checked before a single history entry is written.
export function tradeKit(
  b: AttacheCaseBoard,
  locked: ReadonlySet<string>,
  inputs: string[],
  product?: { id: string; count: number; zone: Zone; page: number; durability?: number },
  change?: (items: CaseInstance[]) => void,
  preview?: (layout: Layout, output?: CaseInstance) => void,
) {
  const l = b.snapshotLayout();
  let output: CaseInstance | undefined;
  for (const uid of inputs) {
    const list = [l.placed, l.tray].find((a) => a.some((i) => i.uid === uid));
    const i = list?.find((i) => i.uid === uid);
    if (!i || !list || locked.has(uid)) return '材料不足或已锁定';
    if ((i.count ?? 1) > 1) removeUnits(i, 1);
    else list.splice(list.indexOf(i), 1);
  }
  if (product) {
    const { id, zone, page, durability } = product;
    const limit = b.getDef(id)?.stackLimit ?? 1;
    const dest = zone === 'store' ? l.tray : l.placed;
    let left = product.count;
    for (const i of dest) {
      if (i.id !== id || locked.has(i.uid) || storagePage(b, i) !== page) continue;
      const n = Math.min(left, limit - (i.count ?? 1));
      if (n > 0) {
        output ??= i;
        i.count = (i.count ?? 1) + n;
        left -= n;
      }
    }
    while (left > 0) {
      const item: CaseInstance = {
        id,
        count: Math.min(left, limit),
        uid: 'pending',
        x: 0,
        y: 0,
        rotation: 0,
      };
      if (durability !== undefined) item.durability = durability;
      dest.push(item);
      const maxCols = zone === 'store' ? storeColsForPage(b, page) : b.cols;
      let fits = false;
      find: for (let r = 0; r < 4; r++)
        for (let y = page * b.rows; y < (page + 1) * b.rows; y++)
          for (let x = 0; x < maxCols; x++) {
            Object.assign(item, { x, y, rotation: r });
            if (!checkKitLayout(b, l)) {
              fits = true;
              break find;
            }
          }
      if (!fits) return '成品放不下，请先腾出空间';
      output = item;
      left -= item.count!;
    }
  }
  change?.([...l.placed, ...l.tray]);
  const error = checkKitLayout(b, l);
  if (error) return error;
  if (preview) {
    preview(l, output);
    return '';
  }
  b.history.push(b.snapshotLayout());
  for (const i of [...l.placed, ...l.tray]) if (i.uid === 'pending') i.uid = b.nextUid('kit');
  b.restoreLayout(l);
  return '';
}
function hasLayoutStarLink(b: AttacheCaseBoard, l: Layout, item: CaseInstance): boolean {
  const def = b.getDef(item);
  const mod = def?.adjacencyMod;
  if (!def || !mod) return false;
  const geom = shapeGeometry(def.shapePattern, item.rotation, item.x, item.y);
  for (const bp of geom.buffPoints) {
    const target = l.placed.find(
      (p) => p !== item && b.cells(p).some((c) => c.x === bp.x && c.y === bp.y),
    );
    const tDef = target && b.getDef(target);
    if (!tDef) continue;
    const typeOk = !mod.targetTypes || mod.targetTypes.includes(tDef.type);
    const idOk = !mod.targetIds || mod.targetIds.includes(tDef.id);
    if (typeOk && idOk) return true;
  }
  return false;
}

export function planCombineKit(
  b: AttacheCaseBoard,
  f: Formula,
  locked: ReadonlySet<string>,
): CombinePlan {
  const all = formulas(b, locked);
  const fresh = all.find(
    (r) => r.id === f.id && r.zone === f.zone && r.input.every((i, k) => i.uid === f.input[k]?.uid),
  );
  if (!fresh || fresh.result !== f.result) {
    return { ok: false, error: '配方条件已改变', consumed: [], alternatives: [] };
  }
  const consumed = new Set(fresh.input.map((i) => i.uid));
  const alternatives = [
    ...new Set(
      all
        .filter((other) => other !== fresh && other.input.some((i) => consumed.has(i.uid)))
        .map((other) => {
          const base = b.getDef(other.result)?.name ?? other.result;
          if (other.result === fresh.result) {
            return `${base}（${(other.input[0].y % b.rows) + 1}行）`;
          }
          return base;
        }),
    ),
  ];

  // Batch crafts can fill an existing stack before looking for an empty cell.
  // Use the exact same exchange as combineKit, stopping before history/UID writes.
  const batch = SURVIVAL_CRAFT_OUTPUTS[f.id];
  if (batch) {
    let plan: CombinePlan | undefined;
    const targetPage = f.zone === 'gear' || isFiniteCarry(b) ? 0 : storagePage(b, fresh.input[0]);
    const error = tradeKit(
      b, locked, fresh.input.map((i) => i.uid),
      { id: f.result, ...batch, zone: f.zone, page: targetPage },
      undefined,
      (layout, output) => {
        if (output) plan = {
          ok: true, layout, output, consumed: fresh.input, alternatives, needsUid: output.uid === 'pending',
        };
      },
    );
    return plan ?? { ok: false, error, consumed: fresh.input, alternatives };
  }

  const l = b.snapshotLayout();
  for (const inputItem of fresh.input) {
    const uid = inputItem.uid;
    const list = [l.bags, l.placed, l.tray].find((a) => a.some((i) => i.uid === uid));
    const inst = list?.find((i) => i.uid === uid);
    if (!list || !inst) {
      return { ok: false, error: '配方条件已改变', consumed: fresh.input, alternatives };
    }
    if ((inst.count ?? 1) > 1) removeUnits(inst, 1);
    else list.splice(list.indexOf(inst), 1);
  }

  const origin = fresh.input[0];
  const needsUid = [l.bags, l.placed, l.tray].some((a) => a.some((i) => i.uid === origin.uid));
  const isResultBag = b.getDef(f.result)?.type === 'bag';
  const targetStorePage = isFiniteCarry(b) ? 0 : storagePage(b, origin);
  const dst = f.zone === 'store' ? l.tray : isResultBag ? l.bags : l.placed;
  const startY = f.zone === 'gear' ? 0 : targetStorePage * b.rows;
  const maxZoneCols = f.zone === 'gear' ? b.cols : storeColsForPage(b, targetStorePage);
  const next: CaseInstance = {
    id: f.result,
    uid: needsUid ? 'pending' : origin.uid,
    x: Math.min(origin.x, maxZoneCols - 1),
    y: f.zone === 'gear' ? origin.y % b.rows : startY + (origin.y % b.rows),
    rotation: origin.rotation,
    count: 1,
  };
  dst.push(next);

  const aimStar = f.zone === 'gear' && !!b.getDef(f.result)?.adjacencyMod;
  if (aimStar) {
    let originFits = false;
    for (let r = 0; r < 4; r++) {
      const rot = (origin.rotation + r) % 4;
      Object.assign(next, { x: origin.x, y: origin.y, rotation: rot });
      if (checkKitLayout(b, l)) continue;
      if (r === 0) originFits = true;
      if (hasLayoutStarLink(b, l, next)) {
        return { ok: true, layout: l, output: next, consumed: fresh.input, alternatives, needsUid };
      }
    }
    if (originFits) {
      Object.assign(next, { x: origin.x, y: origin.y, rotation: origin.rotation });
      return { ok: true, layout: l, output: next, consumed: fresh.input, alternatives, needsUid };
    }
  } else if (!checkKitLayout(b, l)) {
    return { ok: true, layout: l, output: next, consumed: fresh.input, alternatives, needsUid };
  }

  let fallback: [number, number, number] | undefined;
  for (let r = 0; r < 4; r++)
    for (let y = startY; y < startY + b.rows; y++)
      for (let x = 0; x < maxZoneCols; x++) {
        Object.assign(next, { x, y, rotation: r });
        if (checkKitLayout(b, l)) continue;
        if (aimStar && !hasLayoutStarLink(b, l, next)) {
          fallback ??= [x, y, r];
          continue;
        }
        return { ok: true, layout: l, output: next, consumed: fresh.input, alternatives, needsUid };
      }
  if (fallback) {
    Object.assign(next, { x: fallback[0], y: fallback[1], rotation: fallback[2] });
    return { ok: true, layout: l, output: next, consumed: fresh.input, alternatives, needsUid };
  }
  // In directCraft mode, if the preferred zone had no room (e.g., 3x2 crossbow while bow is equipped),
  // automatically try the other carry zone (Carry Bag Page 0 <-> Gear) before reporting full.
  if (b.directCraft && !isResultBag) {
    dst.pop();
    const altDst = f.zone === 'store' ? l.placed : l.tray;
    const altCols = f.zone === 'store' ? b.cols : storeColsForPage(b, 0);
    altDst.push(next);
    for (let r = 0; r < 4; r++)
      for (let y = 0; y < b.rows; y++)
        for (let x = 0; x < altCols; x++) {
          Object.assign(next, { x, y, rotation: r });
          if (!checkKitLayout(b, l)) {
            return { ok: true, layout: l, output: next, consumed: fresh.input, alternatives, needsUid };
          }
        }
  }
  return { ok: false, error: '成品放不下，请先腾出空间', consumed: fresh.input, alternatives };
}

export function combineKit(
  b: AttacheCaseBoard,
  f: Formula,
  locked: ReadonlySet<string>,
  batch?: { count: number; durability?: number; preview?: (layout: Layout) => void },
) {
  const effectiveBatch = batch ?? SURVIVAL_CRAFT_OUTPUTS[f.id];
  if (effectiveBatch) {
    const fresh = formulas(b, locked).find(
      (r) => r.id === f.id && r.zone === f.zone && r.input.every((i, k) => i.uid === f.input[k]?.uid),
    );
    if (!fresh || fresh.result !== f.result) return '配方条件已改变';
    const targetPage = f.zone === 'gear' || isFiniteCarry(b) ? 0 : storagePage(b, fresh.input[0]);
    return tradeKit(
      b,
      locked,
      fresh.input.map((i) => i.uid),
      {
        id: f.result,
        count: effectiveBatch.count,
        durability: effectiveBatch.durability,
        zone: f.zone,
        page: targetPage,
      },
      undefined,
      batch?.preview,
    );
  }
  const plan = planCombineKit(b, f, locked);
  if (!plan.ok) return plan.error;
  b.history.push(b.snapshotLayout());
  if (plan.needsUid) plan.output.uid = b.nextUid('kit');
  b.restoreLayout(plan.layout);
  return '';
}
