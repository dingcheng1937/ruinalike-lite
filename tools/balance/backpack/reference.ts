import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { readCatalog } from '../catalog.ts';

const id = z.string().regex(/^[a-z][a-z0-9_-]*$/);
const url = z.string().url().startsWith('https://');
const positive = z.int().positive();
const required = z.string().min(1);
const sample = z.strictObject({
  id,
  name: required,
  label: required,
  kind: z.enum(['weapon', 'component', 'defense', 'support', 'consumable', 'bag', 'economy']),
  rarity: z.enum(['Common', 'Rare', 'Epic', 'Legendary', 'Godly', 'Unique']),
  priceGold: positive,
  slots: positive,
  bounds: z.tuple([positive, positive]),
  trigger: id,
  effect: z.record(required, z.union([z.number(), z.boolean()])),
  weapon: z
    .strictObject({
      min: z.number().nonnegative(),
      max: z.number().nonnegative(),
      cooldownSec: z.number().positive(),
      accuracyPct: z.number().min(0).max(100),
      stamina: z.number().nonnegative().nullable(),
    })
    .optional(),
  recipe: z.array(id).min(1).optional(),
  source: url,
  gridSource: url,
  mapping: z.strictObject({ itemIds: z.array(id).min(1), principle: required }),
});
const snapshot = z.strictObject({
  schemaVersion: z.literal(1),
  game: z.literal('Backpack Battles'),
  version: required,
  checkedOn: z.iso.date(),
  scope: required,
  units: z.record(required, required),
  sources: z.record(required, url),
  items: z.array(sample).min(1),
});
export type Reference = z.infer<typeof snapshot>;

export function validateReference(input: unknown) {
  const data = snapshot.parse(input);
  const items = new Map(data.items.map((i) => [i.id, i]));
  const ids = new Set(readCatalog().items.map((i) => i.id));
  if (items.size !== data.items.length) throw new Error('参考物品 ID 重复');
  for (const item of data.items) {
    const [w, h] = item.bounds;
    if (item.slots > w * h || item.slots < Math.max(w, h))
      throw new Error('占格与外框矛盾 ' + item.id);
    if (item.kind === 'bag' && item.effect.grantedCells !== item.slots)
      throw new Error('包容量不符 ' + item.id);
    if (
      (item.kind === 'weapon') !== !!item.weapon ||
      (item.weapon && item.weapon.max < item.weapon.min)
    )
      throw new Error('武器数据不符 ' + item.id);
    for (const mat of item.recipe ?? [])
      if (!items.has(mat)) throw new Error('未知参考材料 ' + mat);
    for (const target of item.mapping.itemIds)
      if (!ids.has(target)) throw new Error('未知项目物品 ' + target);
  }
  return data;
}

export function readReference() {
  const path = new URL('../../../docs/data/backpack-battles-1.1.10.json', import.meta.url);
  return validateReference(JSON.parse(readFileSync(path, 'utf8')));
}

/** A recipe can use the same ingredient twice. Slot gain does not guarantee a legal layout. */
export function recipeCosts(data: Reference) {
  const byId = new Map(data.items.map((i) => [i.id, i]));
  return data.items.flatMap((item) => {
    if (!item.recipe) return [];
    const inputs = item.recipe.map((id) => byId.get(id)!);
    const cost = inputs.reduce((n, i) => n + i.priceGold, 0);
    const cells = inputs.reduce((n, i) => n + i.slots, 0);
    return [
      {
        id: item.id,
        label: item.label,
        source: item.source,
        cost,
        price: item.priceGold,
        cells,
        freed: cells - item.slots,
      },
    ];
  });
}
