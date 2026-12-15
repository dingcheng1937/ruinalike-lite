import { z } from 'zod';

export const FilePageDefSchema = z.object({
  heading: z.string().min(1).optional(),
  body: z.string().min(1),
  diagram: z.string().min(1).optional(),
});

export const FileDefSchema = z.object({
  title: z.string().min(1),
  subtitle: z.string().min(1).optional(),
  category: z.enum(['clue', 'memo', 'manual', 'map_note']).optional(),
  acquireMode: z.enum(['modal', 'toast']).optional(),
  locationHint: z.string().min(1).optional(),
  pages: z.array(FilePageDefSchema).min(1),
});

export const FilesCatalogSchema = z.object({
  files: z.record(z.string(), FileDefSchema),
});

export type FilePageDef = z.infer<typeof FilePageDefSchema>;
export type FileDef = z.infer<typeof FileDefSchema>;
export type FilesCatalog = z.infer<typeof FilesCatalogSchema>;
