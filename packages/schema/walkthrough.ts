import { z } from 'zod';
import { FlagPrimitiveSchema } from './conditions.ts';

export const WalkthroughAssertSchema = z.object({
  location: z.string().min(1).optional(),
  flags: z.record(z.string(), FlagPrimitiveSchema).optional(),
  items: z.record(z.string(), z.number().int().nonnegative()).optional(),
  questCompleted: z.string().min(1).optional(),
  objectiveCompleted: z.tuple([z.string().min(1), z.string().min(1)]).optional(),
  visibleHotspots: z.array(z.string().min(1)).optional(),
  hiddenHotspots: z.array(z.string().min(1)).optional(),
  routeBlocked: z.tuple([z.string().min(1), z.string().min(1)]).optional(),
  routePath: z.array(z.string().min(1)).min(2).optional(),
});

export const WalkthroughStepSchema = z.object({
  label: z.string().min(1).optional(),
  checkpoint: z.string().min(1).optional(),
  hotspot: z.string().min(1).optional(),
  puzzleAnswer: z.string().optional(),
  puzzleFail: z.boolean().optional(),
  choices: z.array(z.number().int().nonnegative()).optional(),
  travel: z.string().min(1).optional(),
  expectBlocked: z.boolean().optional(),
  combine: z.string().min(1).optional(),
  assert: WalkthroughAssertSchema.optional(),
});

export const WalkthroughDefSchema = z.object({
  title: z.string().min(1),
  steps: z.array(WalkthroughStepSchema).min(1),
});

export type WalkthroughAssert = z.infer<typeof WalkthroughAssertSchema>;
export type WalkthroughStep = z.infer<typeof WalkthroughStepSchema>;
export type WalkthroughDef = z.infer<typeof WalkthroughDefSchema>;
