import type { ConditionExpr, EvalContext, FlagPrimitive, FlagTree } from './types.ts';

export function buildFlagTree(flatFlags?: Record<string, FlagPrimitive>): FlagTree {
  const tree: FlagTree = {};
  if (!flatFlags) return tree;
  for (const [path, value] of Object.entries(flatFlags)) {
    writeFlag(tree, path, value);
  }
  return tree;
}

export function readFlag(flags: FlagTree, path: string): FlagPrimitive | undefined {
  if (!path) return undefined;
  const parts = path.split('.');
  let cursor: unknown = flags;
  for (const part of parts) {
    if (!cursor || typeof cursor !== 'object' || Array.isArray(cursor)) return undefined;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  if (cursor === null || typeof cursor === 'boolean' || typeof cursor === 'number' || typeof cursor === 'string') {
    return cursor;
  }
  return undefined;
}

export function writeFlag(flags: FlagTree, path: string, value: FlagPrimitive): void {
  const parts = path.split('.');
  if (parts.length === 0) return;
  let cursor: FlagTree = flags;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    const next = cursor[key];
    if (!next || typeof next !== 'object') {
      cursor[key] = {};
    }
    cursor = cursor[key] as FlagTree;
  }
  cursor[parts[parts.length - 1]] = value;
}

export function addFlagNumber(flags: FlagTree, path: string, delta: number): number {
  const cur = readFlag(flags, path);
  const next = (typeof cur === 'number' ? cur : 0) + delta;
  writeFlag(flags, path, next);
  return next;
}

export function evaluateCondition(expr: ConditionExpr | undefined, ctx: EvalContext): boolean {
  if (!expr) return true;
  if ('flag' in expr) {
    return Boolean(readFlag(ctx.flags, expr.flag));
  }
  if ('item' in expr) {
    const itemId = typeof expr.item === 'string' ? expr.item : expr.item.id;
    const minCount = typeof expr.item === 'string' ? 1 : (expr.item.count ?? 1);
    return (ctx.inventory[itemId] ?? 0) >= minCount;
  }
  if ('eq' in expr) {
    return readFlag(ctx.flags, expr.eq[0]) === expr.eq[1];
  }
  if ('gte' in expr) {
    const val = readFlag(ctx.flags, expr.gte[0]);
    return typeof val === 'number' && val >= expr.gte[1];
  }
  if ('not' in expr) {
    return !evaluateCondition(expr.not, ctx);
  }
  if ('all' in expr) {
    return expr.all.every((sub) => evaluateCondition(sub, ctx));
  }
  if ('any' in expr) {
    return expr.any.some((sub) => evaluateCondition(sub, ctx));
  }
  return false;
}
