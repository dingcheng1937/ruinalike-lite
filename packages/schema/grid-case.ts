import { z } from 'zod';

export const CaseItemTypeSchema = z.enum([
  'weapon',
  'ammo',
  'medical',
  'attachment',
  'key',
  'component',
  'bag',
]);

export const CaseAdjacencyModSchema = z.object({
  targetTypes: z.array(CaseItemTypeSchema).optional(),
  targetIds: z.array(z.string().min(1)).optional(),
  focusTimeMult: z.number().positive().optional(),
  spreadMult: z.number().positive().optional(),
  reloadTimeMult: z.number().positive().optional(),
  magBonus: z.number().int().nonnegative().optional(),
  staggerMult: z.number().positive().optional(),
  partBreakBonus: z.int().nonnegative().optional(),
  guardCostMult: z.number().positive().optional(),
  dmgMult: z.number().positive().optional(),
  description: z.string().min(1).optional(),
});

export const CaseItemDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: CaseItemTypeSchema,
  description: z.string().min(1),
  shapePattern: z.string().min(1),
  icon: z.string().min(1).optional(),
  glyph: z.string().min(1).optional(),
  color: z.string().min(1).optional(),
  exploreItemId: z.string().min(1).optional(),
  grade: z.number().int().min(1).max(3).optional(),
  ammoGrade: z.number().int().min(1).max(3).optional(),
  use: z.enum(['intel','flash']).optional(),
  shieldMs: z.number().int().positive().optional(),
  grip: z.object({
    label: z.string().min(1),
    cost: z.number().int().positive(),
    cooldown: z.number().int().positive(),
    range: z.number().positive(),
    damage: z.number().int().positive(),
    stamina: z.number().int().nonnegative(),
    push: z.number().positive().optional(),
  }).optional(),
  beltEffect: z.object({
    cooldown: z.number().int().positive().optional(),
    stamina: z.number().int().positive().optional(),
    precisionBonus: z.number().positive().max(1).optional(),
    interruptDamage: z.number().int().positive().optional(),
    guardSaving: z.number().int().positive().optional(),
    regen: z.number().positive().optional(),
    restore: z.number().positive().optional(),
  }).optional(),
  weaponId: z.enum(['pistol', 'shotgun']).optional(),
  healAmount: z.number().int().positive().optional(),
  ammoWeaponId: z.enum(['pistol', 'shotgun']).optional(),
  ammoAmount: z.number().int().positive().optional(),
  adjacencyMod: CaseAdjacencyModSchema.optional(),
  stackLimit: z.number().int().min(2).max(999).optional(),
  unlockCellsOnAcquire: z.number().int().positive().optional(),
  value: z.number().int().positive().optional(),
  lootTier: z.enum(['contraband', 'relic', 'gear']).optional(),
});

export const CaseRecipeDefSchema = z.object({
  id: z.string().min(1),
  resultId: z.string().min(1),
  ingredients: z.array(z.string().min(1)).min(1),
  label: z.string().min(1).optional(),
  description: z.string().optional(),
  syncExplore: z.boolean().optional(),
});

export const CasePlacementSchema = z.object({
  id: z.string().min(1),
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
  rotation: z.number().int().min(0).max(3).optional(),
});

export const GridCaseConfigSchema = z.object({
  beltRows: z.number().int().positive().optional(),
  cols: z.number().int().min(3).max(12),
  rows: z.number().int().min(3).max(10),
  initialUnlockedRect: z.tuple([
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
    z.number().int().positive(),
    z.number().int().positive(),
  ]),
});

export const GridCaseLoadoutSchema = z.object({
  placed: z.array(CasePlacementSchema),
  tray: z.array(z.string().min(1)),
});

export const GridCaseCatalogSchema = z.object({
  config: GridCaseConfigSchema,
  items: z.record(z.string(), CaseItemDefSchema),
  recipes: z.array(CaseRecipeDefSchema).optional(),
  initialLoadout: GridCaseLoadoutSchema,
  trials: z.array(z.object({
    label: z.string().min(1), bonus: z.number().int().nonnegative(),
    layout: GridCaseLoadoutSchema,
  })).optional(),
});

export type CaseItemType = z.infer<typeof CaseItemTypeSchema>;
export type CaseAdjacencyMod = z.infer<typeof CaseAdjacencyModSchema>;
export type CaseItemDef = z.infer<typeof CaseItemDefSchema>;
export type CaseRecipeDef = z.infer<typeof CaseRecipeDefSchema>;
export type CasePlacement = z.infer<typeof CasePlacementSchema>;
export type GridCaseConfig = z.infer<typeof GridCaseConfigSchema>;
export type GridCaseLoadout = z.infer<typeof GridCaseLoadoutSchema>;
export type GridCaseCatalog = z.infer<typeof GridCaseCatalogSchema>;
