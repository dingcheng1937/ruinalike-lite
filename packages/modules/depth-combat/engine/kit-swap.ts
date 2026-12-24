import type { AttacheCaseBoard, CaseInstance } from '../../../shared/case/engine/case-board.ts';
import { checkKitLayout, storagePage, storagePages, type Zone } from './field-kit.ts';

type Layout = ReturnType<AttacheCaseBoard['snapshotLayout']>;
type Pickup = { item: CaseInstance; zone: Zone };
export interface KitDrop {
  layout: Layout;
  queue: Pickup[];
  source: Zone;
  returned: CaseInstance[];
  hits: CaseInstance[];
}

const cellKey = (cell: { x: number; y: number }) => cell.x + ',' + cell.y;
const readingOrder = (a: CaseInstance, b: CaseInstance) => a.y - b.y || a.x - b.x;
const list = (l: Layout, z: Zone) => (z === 'gear' ? l.placed : l.tray);

// A single swap may use free neighbouring cells. A group can only use the
// vacated footprint, never push a third party or spill onto another page.
function refill(
  b: AttacheCaseBoard,
  source: Pickup,
  spot: CaseInstance,
  hits: CaseInstance[],
  layout: Layout,
) {
  const { item, zone } = source;
  const occupants = list(layout, zone);
  if (hits.length === 1) {
    const back = { ...hits[0], x: item.x, y: item.y };
    occupants.push(back);
    const error = checkKitLayout(b, layout);
    occupants.pop();
    if (!error) return [back];
  }
  const blocked = new Set(occupants.flatMap((i) => b.cells(i).map(cellKey)));
  const cells = b
    .cells(item)
    .filter((c) => !blocked.has(cellKey(c)))
    .sort((a, b) => a.y - b.y || a.x - b.x);
  if (!cells.length) return [];
  const bits = new Map(cells.map((c, k) => [cellKey(c), 1 << k]));
  function mask(i: CaseInstance) {
    let result = 0;
    for (const c of b.cells(i)) {
      const bit = bits.get(cellKey(c));
      if (!bit) return 0;
      result |= bit;
    }
    return result;
  }
  const translated = hits.map((i) => ({ ...i, x: i.x + item.x - spot.x, y: i.y + item.y - spot.y }));
  if (translated.every((i) => mask(i))) return translated;

  // The largest movable item in this catalog occupies six cells. Keep the
  // best packing for each used-cell mask, with stable top-left tie breaking.
  type Fit = { items: CaseInstance[]; area: number };
  const better = (a: Fit, b: Fit) =>
    a.items.length > b.items.length || (a.items.length === b.items.length && a.area > b.area);
  const empty: Fit = { items: [], area: 0 };
  let best = empty;
  const fits = new Map<number, Fit>([[0, empty]]);
  for (const i of hits) {
    const shape = b.cells(i);
    const anchor = shape[0];
    const previous = [...fits];
    for (const c of cells) {
      const back = { ...i, x: i.x + c.x - anchor.x, y: i.y + c.y - anchor.y };
      const occupied = mask(back);
      if (!occupied) continue;
      for (const [used, plan] of previous) {
        if (used & occupied) continue;
        const combined = used | occupied;
        const candidate = { items: [...plan.items, back], area: plan.area + shape.length };
        const old = fits.get(combined);
        if (!old || better(candidate, old)) fits.set(combined, candidate);
        if (better(candidate, best)) best = candidate;
      }
    }
  }
  return best.items;
}

// During a chain only this proposed layout changes. The live board remains
// available for cancellation, and is never missing a held item.
export function planKitDrop(
  b: AttacheCaseBoard,
  spot: CaseInstance,
  zone: Zone,
  previous?: KitDrop,
): KitDrop | string {
  const { uid, x, y, rotation } = spot;
  if (![x, y, rotation].every(Number.isInteger) || rotation < 0 || rotation > 3) return '无效位置';
  if (zone === 'store' && (y < 0 || storagePage(b, spot) >= storagePages(b))) return '超出主背包范围';
  const base = previous?.layout ?? b.snapshotLayout();
  const layout = { bags: base.bags, placed: [...base.placed], tray: [...base.tray] };
  const source = previous?.queue[0] ?? findSource(layout, uid);
  if (!source || source.item.uid !== uid) return '物品已移动';
  const next = { ...source.item, x, y, rotation };
  if (b.getDef(next)?.type === 'bag') return '请单独移动装备包';
  const src = list(layout, source.zone);
  const dst = list(layout, zone);
  const footprint = new Set(b.cells(next).map(cellKey));
  const hits = dst
    .filter((i) => i.uid !== uid && b.cells(i).some((c) => footprint.has(cellKey(c))))
    .sort(readingOrder);
  if (hits.some((i) => b.getDef(i)?.type === 'bag')) return '请先移开装备包';
  const displaced = new Set(hits.map((i) => i.uid));
  const from = src.findIndex((i) => i.uid === uid);
  if (src === dst && from !== -1) dst[from] = next;
  else {
    if (from !== -1) src.splice(from, 1);
    dst.push(next);
  }
  for (let k = dst.length - 1; k >= 0; k--) if (displaced.has(dst[k].uid)) dst.splice(k, 1);
  const error = checkKitLayout(b, layout);
  if (error) return error;

  const returned = hits.length ? refill(b, source, next, hits, layout) : [];
  src.push(...returned);
  const queue = previous?.queue.slice(1) ?? [];
  for (const item of hits) {
    if (!returned.some((i) => i.uid === item.uid)) queue.push({ item, zone });
  }
  return { layout, source: source.zone, returned, hits, queue };
}
function findSource(l: Layout, uid: string): Pickup | undefined {
  for (const zone of ['gear', 'store'] as const) {
    const item = list(l, zone).find((i) => i.uid === uid);
    if (item) return { item, zone };
  }
}
export function commitKitDrop(b: AttacheCaseBoard, drop: KitDrop) {
  if (drop.queue.length || checkKitLayout(b, drop.layout)) return false;
  b.history.push(b.snapshotLayout());
  b.restoreLayout(drop.layout);
  return true;
}
