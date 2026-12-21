import type { GridCaseCatalog } from '../../../packages/schema/grid-case.ts';
import { AttacheCaseBoard } from '../../../packages/shared/case/engine/case-board.ts';

export class Kit {
  catalog: GridCaseCatalog;
  board: AttacheCaseBoard;
  preview?: AttacheCaseBoard;
  made: string[] = [];
  constructor(catalog: GridCaseCatalog) {
    this.catalog = catalog;
    this.board = new AttacheCaseBoard(catalog);
  }
  get stock() {
    return [...this.board.placed, ...this.board.tray];
  }
  count(id: string) {
    return this.stock.filter((i) => i.id === id).length;
  }
  begin(id: string) {
    this.cancel();
    const draft = AttacheCaseBoard.deserialize(this.board.serialize(), this.catalog);
    const tray = draft.tray;
    draft.tray = [];
    const result = draft.beginCraft(id);
    draft.tray = tray;
    if (!result.ok || !result.recipe) return '箱内材料不足';
    for (let r = 0; r < 4; r++)
      for (let y = 0; y < draft.rows; y++)
        for (let x = 0; x < draft.cols; x++) {
          if (draft.canPlaceDefAt(result.recipe.resultId, x, y, r).ok) {
            this.preview = draft;
            return '';
          }
        }
    return '空间不足，未扣材料。先把物品移到托盘。';
  }
  cancel() {
    this.preview = undefined;
  }
  commit(x: number, y: number, r = 0) {
    const draft = this.preview;
    if (!draft) return false;
    const result = draft.commitCraftToBoard(x, y, r);
    if (!result.ok) return false;
    this.board = draft;
    this.made.push(draft.getDef(draft.placed.find((i) => i.uid === result.uid)!)!.name);
    this.cancel();
    return true;
  }
  spend(ids: string[]) {
    const b = this.board;
    b.placed = b.placed.filter((i) => !ids.includes(i.uid));
    b.rebuildOccupancy();
  }
}
