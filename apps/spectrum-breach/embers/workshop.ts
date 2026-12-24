import { z } from 'zod';
import { load } from 'js-yaml';
import { GridCaseCatalogSchema, CaseItemTypeSchema } from '../../../packages/schema/grid-case.ts';
import {
  AttacheCaseBoard,
  type CaseInstance,
} from '../../../packages/shared/case/engine/case-board.ts';
import {
  tradeKit,
  combineKit,
  storagePage,
  type Formula,
  formulas,
} from '../../../packages/modules/depth-combat/engine/field-kit.ts';

const n = z.number().int().positive(),
  id = z.string().min(1);
const grant = z.record(id, n);
export const contentSchema = z.object({
  items: z.record(id, z.tuple([id, CaseItemTypeSchema, n, n, n.optional()])),
  waves: z
    .array(
      z.tuple(
        [id, z.enum(['wide_hall', 'narrow_corridor'])],
        z.enum(['infected', 'thrower', 'latcher', 'brute', 'regenerator', 'shield_guard']),
      ),
    )
    .length(5),
  hpScale: z.array(z.number().positive()).length(5),
  drops: z.array(id).length(10),
  fixed: z.array(id).length(3),
  supply: z.record(id, grant),
  modifications: z.record(id, z.tuple([id, id, id])),
  accessories: z.record(id, z.tuple([id, id, id])),
  healing: grant,
  tools: z.record(id, z.tuple([n, id, n, id])),
  recipes: z.record(id, z.tuple([n, id, id.optional()])),
  grants: z.array(grant),
});
export function parseMode(source: string) {
  return contentSchema.parse(load(source));
}
export type Content = ReturnType<typeof parseMode>;
export function catalogFor(c: Content) {
  const items: Record<string, import('../../../packages/schema/grid-case.ts').CaseItemDef> =
    Object.fromEntries(
      Object.entries(c.items).map(([id, [name, type, w, h, stackLimit]]) => {
        const recipe = c.recipes[id];
        const description = recipe
          ? '制作 ' +
            recipe[0] +
            ' 份 · ' +
            recipe
              .slice(1)
              .map((k) => c.items[String(k)][0])
              .join(' + ')
          : name;
        return [
          id,
          {
            id,
            name,
            type,
            stackLimit,
            description,
            shapePattern: Array(h).fill('▣'.repeat(w)).join('\n'),
            healAmount: c.healing[id],
          },
        ];
      }),
    );
  for (const [id, [target, name, effect]] of Object.entries(c.accessories)) {
    items[id] = {
      id,
      name,
      type: 'attachment',
      description: c.items[target][0] + ' · ' + effect,
      shapePattern: '▣☆',
      adjacencyMod: { targetIds: [target] },
    };
  }
  const recipes = Object.entries(c.recipes).map(([resultId, r]) => ({
    id: resultId,
    resultId,
    ingredients: r.slice(1),
  }));
  return GridCaseCatalogSchema.parse({
    items,
    recipes,
    initialLoadout: { placed: [], tray: [] },
    config: { cols: 7, rows: 4, initialUnlockedRect: [0, 0, 7, 4] },
  });
}
export function newPrep() {
  return {
    hp: 100,
    pending: {} as Record<string, number>,
    picked: '',
    drop: '',
    modified: false,
    firstGuard: false,
    firstAim: false,
    accessory: '',
    swapped: false,
    aid: '',
    alternate: false,
    blockedAid: false,
  };
}
type Layout = ReturnType<AttacheCaseBoard['snapshotLayout']>;
export class FieldBoard extends AttacheCaseBoard {
  prep = newPrep();
  // The same history that rolls back a drag also restores the mode's spend limits.
  override snapshotLayout() {
    return { ...super.snapshotLayout(), prep: structuredClone(this.prep) };
  }
  override undo() {
    const prev = this.history.undo(this.snapshotLayout()) as
      | (Layout & { prep?: ReturnType<typeof newPrep> })
      | undefined;
    if (!prev) return false;
    if (prev.prep) this.prep = prev.prep;
    this.restoreLayout(prev);
    return true;
  }
}
export class Workshop {
  content: Content;
  catalog: ReturnType<typeof catalogFor>;
  board: FieldBoard;
  lockedIngredients = new Set<string>();
  stageIndex = 0;
  get state() {
    return this.board.prep;
  }
  get hp() {
    return this.state.hp;
  }
  set hp(n: number) {
    this.state.hp = n;
  }
  get gear() {
    return this.board.placed;
  }
  get all() {
    return [...this.gear, ...this.board.tray];
  }
  get knife() {
    return this.gear.find((i) => i.id === 'combat_knife')?.durability ?? 0;
  }
  count(id: string, items = this.all) {
    return items.reduce((s, i) => s + (i.id === id ? (i.count ?? 1) : 0), 0);
  }
  name(id: string) {
    return this.catalog.items[id]?.name ?? id;
  }
  constructor(c: Content) {
    this.content = c;
    this.catalog = catalogFor(c);
    this.board = new FieldBoard(this.catalog);
    this.board.bags = ['field_pack', 'side_pack'].map((id, i) => ({
      id,
      uid: 'pack' + i,
      x: 3 * i,
      y: 0,
      rotation: 0,
    }));
    this.board.rebuildOccupancy();
    this.unlock();
    this.grant(c.grants[0]);
    this.board.history.clear();
  }
  unlock() {
    this.board.recipes.splice(
      0,
      this.board.recipes.length,
      ...(catalogFor(this.content).recipes ?? []).filter(
        (r) =>
          this.stageIndex >=
          (['crossbow', 'piercer', 'bolt'].includes(r.id) ? 1 : r.id === 'pistol_round' ? 2 : 0),
      ),
    );
  }
  grant(items: Record<string, number>) {
    for (const [id, n] of Object.entries(items)) {
      this.state.pending[id] = (this.state.pending[id] ?? 0) + n;
      this.claim(id);
    }
  }
  claim(id: string) {
    const count = this.state.pending[id];
    if (!count) return '已领取';
    const err = tradeKit(this.board, this.lockedIngredients, [], {
      id,
      count,
      zone: 'store',
      page: 0,
      durability: this.content.tools[id]?.[0],
    });
    if (!err) delete this.state.pending[id];
    return err;
  }
  craft(f: Formula, preview?: (layout: Layout) => void) {
    const r = this.content.recipes[f.result];
    if (!r) return '图纸未解锁';
    return combineKit(this.board, f, this.lockedIngredients, {
      count: r[0],
      durability: this.content.tools[f.result]?.[0],
      preview,
    });
  }
  make(id: string) {
    const f = formulas(this.board, this.lockedIngredients).find((f) => f.result === id);
    return f ? this.craft(f) : '同页材料需贴边并解锁';
  }
  max(i: CaseInstance) {
    return (
      (this.content.tools[i.id]?.[0] ?? 0) +
      (i.upgrade === 'reinforce' || i.upgrade === 'strengthen' ? 4 : 0)
    );
  }
  use(uid: string, verb: 'heal' | 'repair' | 'scrap', substitute = false) {
    const i = this.all.find((i) => i.uid === uid);
    if (!i || this.lockedIngredients.has(uid)) return '物品已锁定或移走';
    const b = this.board,
      locks = this.lockedIngredients;
    if (verb === 'heal') {
      const amount = this.content.healing[i.id];
      if (!amount || this.hp >= 100) return '当前无法治疗';
      const err = tradeKit(b, locks, [uid]);
      if (!err) this.hp = Math.min(100, this.hp + amount);
      return err;
    }
    const t = this.content.tools[i.id];
    if (!t) return '不能修拆';
    if (verb === 'scrap') {
      const err = tradeKit(b, locks, [uid], {
        id: t[3],
        count: 1,
        zone: b.tray.includes(i) ? 'store' : 'gear',
        page: storagePage(b, i),
      });
      if (!err) this.state.blockedAid = true;
      return err;
    }
    if (i.durability! >= this.max(i)) return '耐久已满';
    if (
      substitute &&
      (this.stageIndex !== 4 || !i.upgrade || this.state.alternate || this.count(t[1]))
    )
      return '不能替代维修';
    const mat = substitute ? (t[1] === 'string' ? 'scrap' : 'string') : t[1];
    const cost = this.all.find((j) => j.id === mat && !locks.has(j.uid));
    if (!cost) return '缺少未锁定的' + this.name(mat);
    const err = tradeKit(b, locks, [cost.uid], undefined, (items) => {
      items.find((j) => j.uid === uid)!.durability = Math.min(this.max(i), i.durability! + t[2]);
    });
    if (!err && substitute) this.state.alternate = true;
    return err;
  }
}
