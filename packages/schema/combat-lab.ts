import { z } from 'zod';
import {
  DepthEnemyArchetypeDefSchema,
  DepthRailIntroDefSchema,
  DepthTuningSchema,
  DepthWaveUnitSchema,
  DepthWeaponIdSchema,
} from './combat.ts';

export const CombatLabBodyPartSchema = z.enum(['HEAD', 'TORSO', 'WEAPON_ARM', 'LEGS']);

export const CombatLabTuningSchema = DepthTuningSchema.extend({
  alwaysAimTrackpad: z.boolean().optional(),
  showHitboxes: z.boolean().optional(),
});

export const CombatLabTacticalSchema = z.object({
  terrain: z.enum(['normal', 'open', 'volatile', 'fortified']).optional(),
  startingCover: z.boolean().optional(),
  portable: z.boolean().optional(),
});

export const CombatLabAmmoSchema = z.object({
  mag: z.number().int().nonnegative(),
  reserve: z.number().int().nonnegative(),
});

export const CombatLabRunStateSchema = z.object({
  availableWeapons: z.array(DepthWeaponIdSchema).min(1).optional(),
  maxHp: z.number().int().positive().optional(),
  hp: z.number().int().positive().optional(),
  knifeDurability: z.number().int().positive().optional(),
  ammo: z
    .object({
      pistol: CombatLabAmmoSchema.optional(),
      shotgun: CombatLabAmmoSchema.optional(),
    })
    .optional(),
});

export const CombatLabMedicalItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  healAmount: z.number().positive(),
  count: z.number().int().positive(),
});

export const CombatLabMeleeReachSchema = z.object({
  depth: z.number().positive(),
  lateral: z.number().nonnegative(),
});

export const CombatLabPresetSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  seed: z.string().min(1),
  wave: z.array(DepthWaveUnitSchema).min(1),
  tactical: CombatLabTacticalSchema.optional(),
  guaranteeFirstLegStagger: z.boolean().optional(),
  temporaryLegStagger: z.boolean().optional(),
  primaryMeleeKnockback: z.number().positive().optional(),
  shoulderAim: z.boolean().optional(),
  meleeReach: CombatLabMeleeReachSchema.optional(),
  canEvacuate: z.boolean().optional(),
  runState: CombatLabRunStateSchema.optional(),
  archetypes: z.record(z.string(), DepthEnemyArchetypeDefSchema.partial()).optional(),
  tuning: CombatLabTuningSchema.optional(),
  railIntro: DepthRailIntroDefSchema.optional(),
  medicalItems: z.array(CombatLabMedicalItemSchema).optional(),
});

export const CombatLabCatalogSchema = z
  .object({
    schemaVersion: z.literal(1),
    defaultPreset: z.string().min(1),
    presets: z.record(z.string(), CombatLabPresetSchema),
  })
  .superRefine((catalog, ctx) => {
    if (!catalog.presets[catalog.defaultPreset]) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['defaultPreset'],
        message: `默认预设 ${catalog.defaultPreset} 不存在`,
      });
    }
    for (const [key, preset] of Object.entries(catalog.presets)) {
      if (key !== preset.id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['presets', key, 'id'],
          message: `预设键 ${key} 与 id ${preset.id} 不一致`,
        });
      }
    }
  });

export const CombatLabSceneSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  presetId: z.string().min(1),
  tacticalVariable: z.enum(['none', 'cover', 'rail']).default('none'),
});

export const CombatLabScenesCatalogSchema = z
  .object({
    schemaVersion: z.literal(1),
    defaultScene: z.string().min(1),
    scenes: z.array(CombatLabSceneSchema).min(1),
  })
  .superRefine((catalog, ctx) => {
    if (!catalog.scenes.some((scene) => scene.id === catalog.defaultScene)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['defaultScene'],
        message: `默认场景 ${catalog.defaultScene} 不存在`,
      });
    }
  });

export const CombatLabDebugRangeSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
  depth: z.number(),
  lateral: z.number(),
});

export const CombatLabDebugEventSchema = z.object({
  time: z.number().nonnegative(),
  type: z.enum(['SHOT', 'HIT', 'STAGGER', 'RELOAD', 'MELEE', 'PARRY']),
  text: z.string().min(1),
  targetUid: z.string().optional(),
  part: CombatLabBodyPartSchema.optional(),
  weapon: DepthWeaponIdSchema.optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  depth: z.number().optional(),
  lateral: z.number().optional(),
  u: z.number().optional(),
  v: z.number().optional(),
  collisionSource: z.enum(['frame', 'aabb']).optional(),
  range: CombatLabDebugRangeSchema.optional(),
});

export type CombatLabBodyPart = z.infer<typeof CombatLabBodyPartSchema>;
export type CombatLabTuning = z.infer<typeof CombatLabTuningSchema>;
export type CombatLabTactical = z.infer<typeof CombatLabTacticalSchema>;
export type CombatLabRunState = z.infer<typeof CombatLabRunStateSchema>;
export type CombatLabMedicalItem = z.infer<typeof CombatLabMedicalItemSchema>;
export type CombatLabPreset = z.infer<typeof CombatLabPresetSchema>;
export type CombatLabCatalog = z.infer<typeof CombatLabCatalogSchema>;
export type CombatLabScene = z.infer<typeof CombatLabSceneSchema>;
export type CombatLabScenesCatalog = z.infer<typeof CombatLabScenesCatalogSchema>;
export type CombatLabDebugEvent = z.infer<typeof CombatLabDebugEventSchema>;
