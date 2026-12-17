import { z } from 'zod';
import { FlagTreeSchema } from './conditions.ts';

export const QuestObjectiveProgressSchema = z.object({
  started: z.boolean(),
  completed: z.boolean(),
});

export const QuestProgressSchema = z.object({
  started: z.boolean(),
  completed: z.boolean(),
  objectives: z.record(z.string(), QuestObjectiveProgressSchema),
});

export const LogEntrySchema = z.object({
  id: z.number().int(),
  speakerId: z.string(),
  speakerName: z.string(),
  mood: z.string().min(1).optional(),
  text: z.string(),
  locationId: z.string(),
  locationName: z.string(),
});

export const ChoiceOptionSchema = z.object({
  index: z.number().int().nonnegative(),
  text: z.string(),
});

export const SaveStateDataSchema = z.object({
  currentLocation: z.string().min(1),
  visited: z.record(z.string(), z.boolean()),
  flags: FlagTreeSchema,
  inventory: z.record(z.string(), z.number()),
  quests: z.record(z.string(), QuestProgressSchema),
  unlockedFiles: z.array(z.string().min(1)).optional(),
  log: z.array(LogEntrySchema),
  nextLogId: z.number().int().nonnegative(),
  inkStateJson: z.string(),
  moduleState: z.record(z.string(), z.unknown()).optional(),
});

export const SaveSnapshotSchema = z.object({
  schemaVersion: z.union([z.literal(1), z.literal(2)]),
  gameId: z.string().min(1),
  slotId: z.string().min(1),
  savedAt: z.string().min(1),
  locationName: z.string(),
  floorLabel: z.string().optional(),
  questSummary: z.string().optional(),
  summary: z.string(),
  progressSummary: z.string().optional(),
  statusSummary: z.string().optional(),
  playTimeSec: z.number().int().nonnegative().optional(),
  data: SaveStateDataSchema,
});

export const SaveSlotSummarySchema = z.object({
  slotId: z.string().min(1),
  savedAt: z.string().min(1),
  locationName: z.string(),
  floorLabel: z.string().optional(),
  questSummary: z.string().optional(),
  schemaVersion: z.union([z.literal(1), z.literal(2)]).optional(),
  summary: z.string(),
  progressSummary: z.string().optional(),
  statusSummary: z.string().optional(),
  playTimeSec: z.number().int().nonnegative().optional(),
});

export type QuestProgress = z.infer<typeof QuestProgressSchema>;
export type LogEntry = z.infer<typeof LogEntrySchema>;
export type ChoiceOption = z.infer<typeof ChoiceOptionSchema>;
export type SaveStateData = z.infer<typeof SaveStateDataSchema>;
export type SaveSnapshot = z.infer<typeof SaveSnapshotSchema>;
export type SaveSlotSummary = z.infer<typeof SaveSlotSummarySchema>;
