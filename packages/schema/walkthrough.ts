import { z } from 'zod';
import { FlagPrimitiveSchema } from './conditions.ts';
import { QuestProgressSchema } from './save.ts';

export const WalkthroughAssertSchema = z.object({
  location: z.string().min(1).optional(),
  flags: z.record(z.string(), FlagPrimitiveSchema).optional(),
  items: z.record(z.string(), z.number().int().nonnegative()).optional(),
  files: z.array(z.string().min(1)).optional(),
  roomStatus: z.record(z.string(), z.enum(['unexplored', 'incomplete', 'cleared'])).optional(),
  questCompleted: z.string().min(1).optional(),
  objectiveCompleted: z.tuple([z.string().min(1), z.string().min(1)]).optional(),
  visibleHotspots: z.array(z.string().min(1)).optional(),
  hiddenHotspots: z.array(z.string().min(1)).optional(),
  routeBlocked: z.tuple([z.string().min(1), z.string().min(1)]).optional(),
  routePath: z.array(z.string().min(1)).min(2).optional(),
  hpRange: z.tuple([z.number(), z.number()]).optional(),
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
  useItem: z.string().min(1).optional(),
  discardItem: z.string().min(1).optional(),
  combatOutcome: z.enum(['victory', 'evacuated', 'defeated']).optional(),
  combatDamage: z.number().int().nonnegative().optional(),
  combatAmmoUsed: z.record(z.string(), z.number().int().nonnegative()).optional(),
  combatEnemyHpLeft: z.number().int().nonnegative().optional(),
  assert: WalkthroughAssertSchema.optional(),
});

export const WalkthroughInitialStateSchema = z.object({
  location: z.string().min(1),
  visited: z.array(z.string().min(1)).optional(),
  flags: z.record(z.string(), FlagPrimitiveSchema).optional(),
  items: z.record(z.string(), z.number().int().positive()).optional(),
  files: z.array(z.string().min(1)).optional(),
  quests: z.record(z.string(), QuestProgressSchema).optional(),
});

export const WalkthroughSegmentSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  initialState: WalkthroughInitialStateSchema.optional(),
  steps: z.array(WalkthroughStepSchema).min(1),
});

export const WalkthroughDefSchema = z
  .object({
    title: z.string().min(1),
    steps: z.array(WalkthroughStepSchema).optional(),
    segments: z.array(WalkthroughSegmentSchema).optional(),
  })
  .refine(
    (w) => (w.steps?.length ?? 0) > 0 || (w.segments?.length ?? 0) > 0,
    { message: 'walkthrough.yaml 至少需要定义 steps 或一个 segments 分段' },
  );

export type WalkthroughAssert = z.infer<typeof WalkthroughAssertSchema>;
export type WalkthroughStep = z.infer<typeof WalkthroughStepSchema>;
export type WalkthroughInitialState = z.infer<typeof WalkthroughInitialStateSchema>;
export type WalkthroughSegment = z.infer<typeof WalkthroughSegmentSchema>;
export type WalkthroughDef = z.infer<typeof WalkthroughDefSchema>;
