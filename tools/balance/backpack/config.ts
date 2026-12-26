import { z } from 'zod';
import { FpsRunController } from '../../../packages/modules/depth-combat/engine/fps-run.ts';
import { checkKitLayout } from '../../../packages/modules/depth-combat/engine/field-kit.ts';
import { shapeGeometry } from '../../../packages/shared/case/engine/shape.ts';
import { criteria, seeds } from '../config.ts';
import { ROUTE } from '../trial.ts';
import type { Reference } from './reference.ts';

const rotation = z.int().min(0).max(3);
const slot = z.tuple([z.int().nonnegative(), z.int().nonnegative(), rotation]);
const positions = z.strictObject({
  crossbow: slot,
  simple_knife: slot,
  piercer: slot,
  bolt: slot,
  durable_grip: slot,
  speed_loader: slot,
  offRotation: rotation,
});

export const LABELS = {
  knife: '普通矢，优先修刀',
  piercer: '制破甲矢，余铁修刀',
  crossbow: '普通矢，优先修弩',
  miss: '星标朝空格',
  courtyard: '仅中庭朝弩',
  aligned: '持续朝弩',
  herb: '优先带绿草',
  loader: '优先带装弹器',
} as const;
const identifier = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);
const unique = (a: unknown[]) => new Set(a).size === a.length;
const common = {
  id: identifier,
  label: z.string().min(1).max(100),
  references: z.array(identifier).min(1).refine(unique),
  ...criteria,
};
const experiment = z.discriminatedUnion('mode', [
  z.strictObject({
    ...common,
    mode: z.literal('material'),
    choice: z.enum(['direct', 'keep']),
    options: z
      .array(z.enum(['knife', 'piercer', 'crossbow']))
      .min(2)
      .refine(unique)
      .refine((a) => a[0] === 'knife', '材料对照需优先修刀'),
  }),
  z.strictObject({
    ...common,
    mode: z.literal('orientation'),
    choice: z.enum(['trade', 'keep']),
    stopAfterTwo: z.boolean().optional(),
    replicate: z.strictObject({ option: z.enum(['courtyard', 'aligned']), seeds }).optional(),
    options: z
      .array(z.enum(['miss', 'courtyard', 'aligned']))
      .min(2)
      .refine(unique)
      .refine((a) => a[0] === 'miss', '朝向对照需指向空格'),
  }),
  z.strictObject({
    ...common,
    mode: z.literal('capacity'),
    choice: z.enum(['trade', 'keep']),
    options: z.tuple([z.literal('herb'), z.literal('loader')]),
  }),
]);

const input = z.strictObject({
  version: z.literal(1),
  route: z.array(identifier).refine((r) => r.join('/') === ROUTE.join('/'), '只支持当前的五房路线'),
  search: seeds,
  verify: seeds,
  strategies: z
    .array(z.enum(['crossbow', 'melee']))
    .min(1)
    .refine(unique),
  layout: positions,
  cases: z.array(experiment).min(1).max(12),
});
export type BackpackConfig = z.infer<typeof input>;
export type Case = BackpackConfig['cases'][number];
export type Layout = BackpackConfig['layout'];
export type Option = keyof typeof LABELS;
export interface Plan {
  layout: Layout;
  option: Option;
  stopAfterTwo?: boolean;
}

// A detached board checks the maximum requested load before spending any materials.
// During trials all items are actually acquired and moved through the shared kit.
function checkPositions(layout: Layout) {
  const b = new FpsRunController(1, undefined, undefined, { mode: 'extraction' }).board;
  const l = b.snapshotLayout();
  const ids = [
    'crossbow',
    'simple_knife',
    'piercer',
    'bolt',
    'durable_grip',
    'speed_loader',
  ] as const;
  l.placed = ids.map((id) => {
    if (!b.getDef(id)) throw new Error('缺少试验物品 ' + id);
    const [x, y, rotation] = layout[id];
    return { id, uid: id, x, y, rotation };
  });
  const err = checkKitLayout(b, l);
  if (err) throw new Error('试验布局不合法，' + err);
  b.restoreLayout(l);
  const linked = (from: string, to: string) =>
    b.beltLinks().some((link) => link.sourceUid === from && link.targetUid === to);
  if (!linked('durable_grip', 'simple_knife') || !linked('speed_loader', 'crossbow'))
    throw new Error('装弹器必须对准简易弩，刀柄必须对准简易小刀');
  const [x, y] = layout.speed_loader;
  const star = shapeGeometry(
    b.getDef('speed_loader')!.shapePattern,
    layout.offRotation,
    x,
    y,
  ).buffPoints;
  if (
    !star.length ||
    star.some(
      (p) =>
        p.x < 0 ||
        p.y < 0 ||
        p.x >= b.cols ||
        p.y >= b.rows ||
        b.placed.some((i) => b.cells(i).some((c) => c.x === p.x && c.y === p.y)),
    )
  )
    throw new Error('错位对照必须指向网格内的空格');
}

export function parseBackpack(inputData: unknown, reference: Reference): BackpackConfig {
  const cfg = input.parse(inputData);
  if (!unique([...cfg.search, ...cfg.verify])) throw new Error('搜索与复核种子必须相互独立');
  if (!unique(cfg.cases.map((c) => c.id))) throw new Error('案例 ID 重复');
  const refs = new Set(reference.items.map((i) => i.id));
  for (const c of cfg.cases) {
    for (const id of c.references) if (!refs.has(id)) throw new Error('未知参考物品 ' + id);
    if (c.goal && c.goal.range[0] > c.goal.range[1]) throw new Error('目标上下限颠倒 ' + c.id);
    if (c.mode === 'orientation' && c.replicate) {
      if (!c.options.includes(c.replicate.option)) throw new Error('固定复测方案必须已列入案例');
      if (!unique([...cfg.search, ...cfg.verify, ...c.replicate.seeds]))
        throw new Error('固定复测种子与搜索、复核种子不能重复');
    }
  }
  checkPositions(cfg.layout);
  return cfg;
}
