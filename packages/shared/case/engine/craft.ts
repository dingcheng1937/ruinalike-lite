import type { CaseRecipeDef } from '../../../schema/grid-case.ts';
import { removeUnits, type StackUnits } from './stack.ts';

export interface CraftItemInstance extends StackUnits {
  uid: string;
  id: string;
  x?: number;
  y?: number;
  rotation?: number;
}

export type CraftContainerMap = Record<string, CraftItemInstance[]>;

export interface AvailableCaseRecipe extends CaseRecipeDef {
  canCraft: boolean;
}

const DEFAULT_PRIORITY: Record<string, number> = {
  tray: 0,
  placed: 1,
};

function countById(items: Array<string | { id: string; count?: number }>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const it of items) {
    const id = typeof it === 'string' ? it : it.id;
    counts.set(id, (counts.get(id) ?? 0) + (typeof it === 'string' ? 1 : (it.count ?? 1)));
  }
  return counts;
}

export function checkCanCraft(ingredients: string[], ownedCounts: Map<string, number>): boolean {
  const req = new Map<string, number>();
  for (const id of ingredients) {
    req.set(id, (req.get(id) ?? 0) + 1);
  }
  for (const [id, need] of req.entries()) {
    if ((ownedCounts.get(id) ?? 0) < need) return false;
  }
  return true;
}

export function listAvailableRecipes(
  recipes: CaseRecipeDef[],
  ownedItems: Array<string | { id: string }>,
  opts?: { showAll?: boolean },
): AvailableCaseRecipe[] {
  const ownedCounts = countById(ownedItems);
  const out: AvailableCaseRecipe[] = [];
  for (const r of recipes) {
    if (!r.ingredients.length) continue;
    const hasAny = r.ingredients.some((id) => (ownedCounts.get(id) ?? 0) > 0);
    if (opts?.showAll || hasAny) {
      out.push({
        ...r,
        canCraft: checkCanCraft(r.ingredients, ownedCounts),
      });
    }
  }
  out.sort((a, b) => (a.canCraft === b.canCraft ? 0 : a.canCraft ? -1 : 1));
  return out;
}

export interface CraftMaterialCandidate {
  item: CraftItemInstance;
  source: string;
}

export interface ConsumeMaterialsResult {
  ok: boolean;
  errorCode?: string;
  reason?: string;
  missingId?: string;
  containers: CraftContainerMap;
  removed: CraftMaterialCandidate[];
}

export function resolveMaterials(
  recipe: CaseRecipeDef,
  containers: CraftContainerMap,
  priority: Record<string, number> = DEFAULT_PRIORITY,
): CraftMaterialCandidate[] {
  const needSet = new Set(recipe.ingredients);
  const pool: CraftMaterialCandidate[] = [];
  for (const [source, arr] of Object.entries(containers)) {
    for (const item of arr ?? []) {
      if (needSet.has(item.id)) {
        pool.push({ item, source });
      }
    }
  }
  pool.sort((a, b) => {
    const pa = priority[a.source] ?? 99;
    const pb = priority[b.source] ?? 99;
    if (pa !== pb) return pa - pb;
    const ax = a.item.x ?? 0;
    const bx = b.item.x ?? 0;
    if (ax !== bx) return ax - bx;
    return (a.item.y ?? 0) - (b.item.y ?? 0);
  });

  const selected: CraftMaterialCandidate[] = [];
  for (const ing of recipe.ingredients) {
    const idx = pool.findIndex((m) => m.item.id === ing);
    if (idx === -1) continue;
    selected.push(pool[idx]);
    const remaining = (pool[idx].item.count ?? 1) - 1;
    if (!remaining) pool.splice(idx, 1);
    else pool[idx] = { source: pool[idx].source, item: { ...pool[idx].item, count: remaining } };
  }
  return selected;
}

export function consumeMaterials(
  recipe: CaseRecipeDef,
  containers: CraftContainerMap,
  priority: Record<string, number> = DEFAULT_PRIORITY,
): ConsumeMaterialsResult {
  const selected = resolveMaterials(recipe, containers, priority);
  if (selected.length !== recipe.ingredients.length) {
    const missingId = recipe.ingredients[selected.length] ?? recipe.ingredients[0];
    return {
      ok: false,
      errorCode: 'INSUFFICIENT_MATERIALS',
      reason: `材料不足：缺少 ${missingId}`,
      missingId,
      containers,
      removed: [],
    };
  }

  const next: CraftContainerMap = {};
  for (const [k, arr] of Object.entries(containers)) {
    next[k] = arr.map((x) => ({ ...x }));
  }
  for (const m of selected) {
    const arr = next[m.source];
    if (!arr) continue;
    const idx = arr.findIndex((x) => x.uid === m.item.uid);
    if (idx < 0) continue;
    if ((arr[idx].count ?? 1) > 1) removeUnits(arr[idx], 1);
    else arr.splice(idx, 1);
  }
  return {
    ok: true,
    containers: next,
    removed: selected,
  };
}

export interface PendingCraftTx {
  recipe: CaseRecipeDef;
  snapshotBefore: CraftContainerMap;
  removed: CraftMaterialCandidate[];
}

export class CraftTransaction {
  pending: PendingCraftTx | null;

  constructor() {
    this.pending = null;
  }

  get isActive(): boolean {
    return this.pending !== null;
  }

  begin(recipe: CaseRecipeDef, containers: CraftContainerMap): ConsumeMaterialsResult {
    if (this.pending) {
      return {
        ok: false,
        errorCode: 'TX_ACTIVE',
        reason: '已有进行中的合成事务',
        containers,
        removed: [],
      };
    }
    const snapshotBefore: CraftContainerMap = JSON.parse(
      JSON.stringify(containers),
    ) as CraftContainerMap;
    const res = consumeMaterials(recipe, containers);
    if (!res.ok) return res;
    this.pending = {
      recipe,
      snapshotBefore,
      removed: res.removed,
    };
    return res;
  }

  commit(): PendingCraftTx | null {
    const cur = this.pending;
    this.pending = null;
    return cur;
  }

  rollback(): CraftContainerMap | null {
    const cur = this.pending;
    this.pending = null;
    return cur ? cur.snapshotBefore : null;
  }
}
