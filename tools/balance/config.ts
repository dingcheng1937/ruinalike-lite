import { z } from 'zod';
import { ROGUELITE_ENEMY_SPECS } from '../../packages/modules/depth-combat/engine/fps-arena-types.ts';
import { SPECTRUM_RUN_WEAPONS } from '../../packages/modules/depth-combat/engine/fps-weapons.ts';
import { createFpsRunCatalog } from '../../packages/modules/depth-combat/engine/fps-run-catalog.ts';
import { shieldEstimate } from './catalog.ts';

const SHOP_OFFER_IDS = ['shop_survival_kit', 'shop_piercer_bolts', 'shop_pistol_ammo'] as const;
const SHOP_BASE_PRICES: Record<(typeof SHOP_OFFER_IDS)[number], number> = {
  shop_survival_kit: 44,
  shop_piercer_bolts: 36,
  shop_pistol_ammo: 32,
};

// This schema belongs to the external tool only. It accepts scalar inputs, never runtime patches.
const parameter = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('box') }),
  z.strictObject({
    kind: z.literal('shop_price'),
    offerId: z.enum(SHOP_OFFER_IDS),
  }),
  z.strictObject({
    kind: z.literal('weapon'),
    id: z.enum(['bow', 'crossbow', 'sls_pistol']),
    field: z.enum(['damage', 'reloadTime']),
  }),
  z.strictObject({
    kind: z.literal('enemy'),
    id: z.string().min(1),
    field: z.enum(['maxShield', 'maxHp', 'speed', 'damage', 'windupScale', 'restMs']),
  }),
]);
export type Parameter = z.infer<typeof parameter>;
export interface Variant {
  parameter: Parameter;
  value: number;
}
export const METRICS = {
  unused: '撤离剩余破甲矢（支）',
  spent: '破甲矢净耗（支）',
  damage: '累计受伤',
  breakMs: '首次破盾（毫秒）',
  breakHits: '破盾命中数',
  courtyardMs: '中庭清场（毫秒）',
  elapsedMs: '累计战斗（毫秒）',
  value: '带出估值',
  points: '配给增量',
  hp: '撤离生命',
  wear: '刀耐久净耗',
  emergency: '应急补给次数',
  attacks: '敌人对玩家起手次数',
  courtyardThreatMs: '中庭首次对玩家起手（毫秒）',
  followupMs: '中庭简易弩首两箭间隔（毫秒）',
  pistolSpent: '9mm 弹药净耗（发）',
  forfeited: '黑市未找零差额（◆）',
} as const;
export type Metric = keyof typeof METRICS;
const metric = z.enum(Object.keys(METRICS) as [Metric, ...Metric[]]);
const positive = z.number().positive();
const unique = <T>(a: T[]) => new Set(a).size === a.length;
const stackLimit = createFpsRunCatalog().items.piercer.stackLimit ?? 1;
const grid = z
  .strictObject({ from: positive, to: positive, step: positive })
  .transform((g, ctx) => {
    const n = Math.floor((g.to - g.from) / g.step + 1e-9) + 1;
    if (!Number.isSafeInteger(n) || n < 1 || n > 32) {
      ctx.addIssue({ code: 'custom', message: '试算区间应产生 1–32 个候选值' });
      return z.NEVER;
    }
    return Array.from({ length: n }, (_, i) => Number((g.from + i * g.step).toFixed(6)));
  });
export const seeds = z
  .array(z.int().min(1).max(0x7fffffff))
  .min(1)
  .max(64)
  .refine(unique, '种子重复');
export const criteria = {
  goal: z.strictObject({ metric, range: z.tuple([z.number(), z.number()]) }).optional(),
  guards: z
    .array(
      z.strictObject({
        metric,
        direction: z.enum(['increase', 'decrease']),
        tolerance: z.number().nonnegative(),
      }),
    )
    .default([]),
};
const study = z
  .strictObject({
    id: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/),
    label: z.string().min(1).max(80),
    parameter,
    values: z.union([
      z
        .union([z.array(positive), grid])
        .pipe(z.array(positive).min(1).max(32).refine(unique, '候选值重复')),
      z.literal('breakpoint'),
    ]),
    choices: z
      .array(z.enum(['direct', 'direct_bundle', 'trade', 'trade_kit', 'keep']))
      .min(1)
      .refine(unique)
      .default(['trade']),
    ...criteria,
  })
  .transform((s, ctx) => {
    if (s.values !== 'breakpoint') return { ...s, values: s.values };
    const p = s.parameter;
    const goal = s.goal;
    if (
      goal?.metric === 'breakHits' &&
      goal.range[0] === goal.range[1] &&
      Number.isSafeInteger(goal.range[0]) &&
      goal.range[0] > 0 &&
      goal.range[0] <= stackLimit
    ) {
      const estimate = shieldEstimate(ROGUELITE_ENEMY_SPECS.shield_guard.maxShield!, goal.range[0]);
      const weapon = p.kind === 'weapon' && p.id === 'crossbow' && p.field === 'damage';
      const shield = p.kind === 'enemy' && p.id === 'shield_guard' && p.field === 'maxShield';
      const band = weapon ? estimate.weaponBand : shield ? estimate.shieldBand : null;
      if (band && p.kind !== 'box' && p.kind !== 'shop_price') {
        // When lowering damage, the upper breakpoint is closer to the current weapon.
        const current = sourceValue(p)!;
        const upper =
          band.max !== null && Math.abs(current - band.max) < Math.abs(current - band.min);
        const edge = upper ? band.max! : band.min;
        const adjacent = weapon ? [edge, edge + (upper ? 1 : -1)] : [edge - 1, edge, edge + 1];
        return {
          ...s,
          values: adjacent.filter((v) => v > 0).sort((a, b) => a - b),
        };
      }
    }
    ctx.addIssue({
      code: 'custom',
      message: '临界点试算需要简易弩伤害或盾卫护盾，以及单堆数量内可行的破盾箭数目标',
    });
    return z.NEVER;
  })
  .superRefine((s, ctx) => {
    const p = s.parameter;
    const error = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (s.goal && s.goal.range[0] > s.goal.range[1]) error('目标区间上下限颠倒');
    if (p.kind === 'enemy') {
      if (!Object.hasOwn(ROGUELITE_ENEMY_SPECS, p.id) || sourceValue(p) == null)
        error('敌人或属性不存在');
    }
    if (p.kind === 'weapon' && p.id === 'bow' && p.field === 'reloadTime')
      error('木弓使用拉弦时间');
    if (
      p.kind === 'box' ||
      p.kind === 'shop_price' ||
      !['reloadTime', 'speed', 'windupScale'].includes(p.field)
    ) {
      if (!s.values.every(Number.isSafeInteger)) error('该参数必须为整数');
    }
    if (p.kind === 'box' && s.values.some((v) => v > stackLimit)) error('试点只允许单堆破甲矢');
    if (p.kind === 'box' && s.choices.some((v) => v !== 'trade')) error('首房商品数量只影响易物组');
    if (p.kind === 'shop_price') {
      if (s.values.some((v) => v < 16)) error('黑市要价不得低于保底 16');
      if (p.offerId === 'shop_survival_kit' && s.choices.some((v) => v !== 'trade_kit'))
        error('首房修补捆要价只影响换修补捆组');
      if (p.offerId === 'shop_piercer_bolts' && s.choices.some((v) => v !== 'trade'))
        error('破甲矢盒要价只影响换盒组');
    }
    if (s.values.some((v) => v > 100000)) error('候选值过大');
  });
export const metaSchema = z.strictObject({
  packTier: z.int().min(0).max(2).default(0),
  safePocketTier: z.int().min(0).max(2).default(0),
  barterTier: z.int().min(0).max(3).default(0),
  bladeTier: z.int().min(0).max(2).default(0),
});
export const experimentSchema = z
  .strictObject({
    search: seeds,
    verify: seeds,
    strategies: z
      .array(z.enum(['crossbow', 'melee', 'pistol_hybrid']))
      .min(1)
      .refine(unique),
    supplies: z
      .array(z.enum(['fixed', 'refill']))
      .min(1)
      .refine(unique),
    choices: z
      .array(z.enum(['direct', 'direct_bundle', 'trade', 'trade_kit', 'keep']))
      .min(1)
      .refine(unique)
      .default(['direct', 'trade', 'keep']),
    start: z.enum(['standard', 'prologue']).default('standard'),
    finiteCarry: z.boolean().default(false),
    depth: z.union([z.literal(5), z.literal(10)]).default(5),
    meta: metaSchema.optional(),
    studies: z.array(study).min(1).max(16),
  })
  .superRefine((cfg, ctx) => {
    if (cfg.search.some((seed) => cfg.verify.includes(seed)))
      ctx.addIssue({ code: 'custom', message: '搜索和复核种子必须分开' });
    if (!unique(cfg.studies.map((s) => s.id)))
      ctx.addIssue({ code: 'custom', message: '案例 ID 重复' });
    for (const s of cfg.studies) {
      if (s.choices.some((c) => !cfg.choices.includes(c)))
        ctx.addIssue({ code: 'custom', message: '案例选择必须包含在试验 choices 中：' + s.id });
    }
  });
export type Experiment = z.infer<typeof experimentSchema>;
export type Study = Experiment['studies'][number];

export function sourceValue(p: Exclude<Parameter, { kind: 'box' }>) {
  if (p.kind === 'shop_price') return SHOP_BASE_PRICES[p.offerId];
  if (p.kind === 'weapon') return SPECTRUM_RUN_WEAPONS[p.id][p.field];
  const spec = ROGUELITE_ENEMY_SPECS[p.id as keyof typeof ROGUELITE_ENEMY_SPECS];
  return spec?.[p.field];
}

export function describe(p: Parameter) {
  if (p.kind === 'box') return 'fps-run.ts · shop_piercer_bolts · 首房数量';
  if (p.kind === 'shop_price') return 'fps-run.ts · ' + p.offerId + ' · 黑市要价';
  if (p.kind === 'weapon') return 'fps-weapons.ts · ' + p.id + '.' + p.field;
  return 'fps-arena-types.ts · ' + p.id + '.' + p.field;
}
