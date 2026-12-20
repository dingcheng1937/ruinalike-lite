import type { HeadlessModuleContext, HeadlessModuleHooks } from '../../core/engine/module-hooks.ts';
import type { GameBundle } from '../../core/engine/types.ts';
import { AttacheCaseBoard, type WeaponModMap } from '../../shared/case/engine/case-board.ts';

import { GRID_CASE_MODULE_ID } from '../../shared/case/id.ts';
export { GRID_CASE_MODULE_ID };

export function loadCaseBoardFromContext(
  ctx: Pick<HeadlessModuleContext, 'getBundle' | 'getModuleState'>,
): AttacheCaseBoard {
  const bundle = ctx.getBundle?.();
  const raw = ctx.getModuleState?.(GRID_CASE_MODULE_ID);
  return AttacheCaseBoard.deserialize(raw, bundle?.gridCase);
}

export function readCaseWeaponModsFromState(
  rawState: unknown,
  bundle?: GameBundle,
): WeaponModMap {
  const board = AttacheCaseBoard.deserialize(rawState, bundle?.gridCase);
  return board.computeWeaponMods();
}

export const gridCaseHooks: HeadlessModuleHooks = {
  id: GRID_CASE_MODULE_ID,
  version: '1.0.0',
  initModuleState: (bundle) => {
    const board = new AttacheCaseBoard(bundle.gridCase);
    return board.serialize();
  },
  onItemAdded: (id, _count, ctx) => {
    const bundle = ctx.getBundle?.();
    if (!bundle?.gridCase) return;
    const board = loadCaseBoardFromContext(ctx);
    const inv = ctx.getInventory?.() ?? {};
    board.syncExploreItemDelta(id, inv[id] ?? 0);
    ctx.setModuleState?.(GRID_CASE_MODULE_ID, board.serialize());
  },
  onItemRemoved: (id, _count, ctx) => {
    const bundle = ctx.getBundle?.();
    if (!bundle?.gridCase) return;
    const board = loadCaseBoardFromContext(ctx);
    const inv = ctx.getInventory?.() ?? {};
    board.syncExploreItemDelta(id, inv[id] ?? 0);
    ctx.setModuleState?.(GRID_CASE_MODULE_ID, board.serialize());
  },
  externalFunctions: {
    has_case_item: {
      lookaheadSafe: true,
      handler: (ctx, itemId) => {
        const board = loadCaseBoardFromContext(ctx);
        const target = String(itemId ?? '');
        return (
          board.bags.some((p) => p.id === target) ||
          board.placed.some((p) => p.id === target) ||
          board.tray.some((t) => t.id === target)
        );
      },
    },
    grant_case_item: {
      lookaheadSafe: false,
      handler: (ctx, itemId, count) => {
        const board = loadCaseBoardFromContext(ctx);
        const qty = Math.max(1, Number(count ?? 1));
        board.addItemToTray(String(itemId ?? ''), qty);
        ctx.setModuleState?.(GRID_CASE_MODULE_ID, board.serialize());
        return true;
      },
    },
    unlock_case_cells: {
      lookaheadSafe: false,
      handler: (ctx, count) => {
        const board = loadCaseBoardFromContext(ctx);
        const unlocked = board.unlockAdditionalCells(Math.max(1, Number(count ?? 1)));
        ctx.setModuleState?.(GRID_CASE_MODULE_ID, board.serialize());
        return unlocked;
      },
    },
  },
};
