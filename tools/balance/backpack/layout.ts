import type { FpsRunController } from '../../../packages/modules/depth-combat/engine/fps-run.ts';
import type { FpsArenaEngine } from '../../../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import { moveKit, transferKit } from '../../../packages/modules/depth-combat/engine/field-kit.ts';
import type { Plan } from './config.ts';

type Board = FpsRunController['board'];
type Position = [number, number, number];

function transfer(b: Board, uid: string) {
  const error = transferKit(b, uid);
  if (error)
    throw new Error('试验转移失败 ' + b.placed.find((i) => i.uid === uid)?.id + ' ' + error);
}
function place(b: Board, id: string, [x, y, r]: Position) {
  const item = b.tray.find((i) => i.id === id);
  if (!item) throw new Error('实际背包缺少 ' + id);
  const error = moveKit(b, item.uid, 'gear', x, y, r);
  if (error) throw new Error(id + ' 摆放失败 ' + error);
}
function free(b: Board) {
  return b.bags.flatMap((i) => b.cells(i)).length - b.placed.flatMap((i) => b.cells(i)).length;
}
export function usesLoader(p: Plan) {
  return ['aligned', 'courtyard', 'miss', 'herb', 'loader'].includes(p.option);
}

// Both arms consume identical ingredients. The only intervention is what to put where.
// If the real herb is gone or fits alongside the loader, do not force a substitution.
export function stageLayout(run: FpsRunController, p: Plan, room: number, actions: string[]) {
  const { layout, option } = p;
  const b = run.board;
  const crowded = option === 'herb' || option === 'loader';
  if (room === 3) {
    const recipes = ['craft_speed_loader'];
    if (crowded) recipes.push('craft_durable_grip');
    for (const recipe of recipes) {
      const result = run.craftRecipe(recipe);
      if (!result.ok) throw new Error(recipe + ' 合成失败 ' + result.reason);
      actions.push(recipe);
    }
  }
  const all = [...b.placed, ...b.tray];
  const has = (id: string) => all.some((i) => i.id === id);
  const targets = new Map<string, Position>([
    ['crossbow', layout.crossbow],
    ['simple_knife', layout.simple_knife],
  ]);
  if (crowded) targets.set('durable_grip', layout.durable_grip);
  for (const id of ['piercer', 'bolt'] as const) if (has(id)) targets.set(id, layout[id]);
  const [x, y, r] = layout.speed_loader;
  const herbAvailable = has('green_herb');
  const vacancy = (['durable_grip', 'piercer', 'bolt'] as const).find((id) => !targets.has(id));
  const conflict = herbAvailable && !vacancy;
  if (conflict && !crowded) throw new Error('单独旋转试验中补给不能被挤出');
  const off = option === 'miss' || (option === 'courtyard' && room > 3);
  if (conflict && option === 'herb') targets.set('green_herb', [x, y, 0]);
  else targets.set('speed_loader', [x, y, off ? layout.offRotation : r]);
  if (herbAvailable && vacancy) {
    const [hx, hy] = layout[vacancy];
    targets.set('green_herb', [hx, hy, 0]);
  }
  // Keep already positioned items in place. The storage page may have no 3×2 hole.
  for (const item of b.placed) {
    const pos = targets.get(item.id);
    if (pos && item.x === pos[0] && item.y === pos[1]) {
      if (item.rotation === pos[2] || !moveKit(b, item.uid, 'gear', ...pos)) continue;
    }
    transfer(b, item.uid);
  }
  for (const [id, pos] of targets) if (!b.placed.some((i) => i.id === id)) place(b, id, pos);
  if (conflict && free(b) !== 0) throw new Error('装备盘仍有空格，不能判为冲突');
  return { conflict, herbAvailable, off };
}

export function inspectLayout(
  arena: FpsArenaEngine,
  p: Plan,
  space: ReturnType<typeof stageLayout>,
) {
  const b = arena.board;
  const loader = arena.activeMods.crossbow.hasSpeedLoader;
  const grip = arena.activeMods.simple_knife.hasDurableGrip;
  const expectedLoader = !space.off && !(space.conflict && p.option === 'herb');
  const expectedGrip = p.option === 'herb' || p.option === 'loader';
  const herb = b.placed.some((i) => i.id === 'green_herb');
  if (
    loader !== expectedLoader ||
    grip !== expectedGrip ||
    herb !== (space.herbAvailable && !(space.conflict && p.option === 'loader'))
  )
    throw new Error('开战后实际配件或补给与预期不符 ' + p.option);
  return {
    ...space,
    loader,
    grip,
    herb,
    freeCells: free(b),
    reloadSec: arena.activeSpecs.crossbow.reloadTime,
    positions: b.placed.map(({ id, x, y, rotation }) => ({ id, x, y, rotation })),
    links: [...arena.activeModLinks],
  };
}
