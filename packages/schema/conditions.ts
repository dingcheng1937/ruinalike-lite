import { z } from 'zod';

export const FlagPrimitiveSchema = z.union([z.boolean(), z.number(), z.string(), z.null()]);
export type FlagPrimitive = z.infer<typeof FlagPrimitiveSchema>;

export type FlagTree = { [key: string]: FlagPrimitive | FlagTree };

export const FlagTreeSchema: z.ZodType<FlagTree> = z.lazy(() =>
  z.record(z.string(), z.union([FlagPrimitiveSchema, FlagTreeSchema])),
);

export type ConditionExpr =
  | { flag: string }
  | { item: string | { id: string; count?: number } }
  | { eq: [string, FlagPrimitive] }
  | { gte: [string, number] }
  | { not: ConditionExpr }
  | { all: ConditionExpr[] }
  | { any: ConditionExpr[] };

export const ConditionExprSchema: z.ZodType<ConditionExpr> = z.lazy(() =>
  z.union([
    z.object({ flag: z.string().min(1) }).strict(),
    z
      .object({
        item: z.union([
          z.string().min(1),
          z
            .object({
              id: z.string().min(1),
              count: z.number().int().positive().optional(),
            })
            .strict(),
        ]),
      })
      .strict(),
    z.object({ eq: z.tuple([z.string().min(1), FlagPrimitiveSchema]) }).strict(),
    z.object({ gte: z.tuple([z.string().min(1), z.number()]) }).strict(),
    z.object({ not: ConditionExprSchema }).strict(),
    z.object({ all: z.array(ConditionExprSchema).min(1) }).strict(),
    z.object({ any: z.array(ConditionExprSchema).min(1) }).strict(),
  ]),
);
