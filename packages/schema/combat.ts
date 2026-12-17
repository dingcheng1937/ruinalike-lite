import { z } from 'zod';

export const DepthWeaponIdSchema = z.enum(['pistol', 'shotgun']);

export const DepthWeaponDefSchema = z.object({
  id: DepthWeaponIdSchema,
  name: z.string().min(1),
  shortName: z.string().min(1),
  dmg: z.number().positive(),
  stag: z.number().nonnegative(),
  magSize: z.number().int().positive(),
  startReserve: z.number().int().nonnegative(),
  fireRecovery: z.number().positive(),
  reloadTime: z.number().positive(),
  baseSpreadPx: z.number().positive(),
  focusedSpreadPx: z.number().positive(),
  recoilY: z.number().nonnegative(),
  pellets: z.number().int().positive(),
  distMult: z.object({
    CLOSE: z.number().nonnegative(),
    MID: z.number().nonnegative(),
    FAR: z.number().nonnegative(),
  }),
  splashAdjDmg: z.number().nonnegative(),
  guaranteedCloseKnockdown: z.boolean(),
});

export const DepthHitboxRectSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().positive().max(1),
  h: z.number().positive().max(1),
});

export const DepthEnemyArchetypeDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  maxHp: z.number().positive(),
  poiseMax: z.object({
    HEAD: z.number().positive(),
    LEGS: z.number().positive(),
    WEAPON_ARM: z.number().positive(),
  }),
  moveSpeed: z.number().positive(),
  attackRangeDepth: z.number().positive(),
  attackDamage: z.number().nonnegative(),
  windupDuration: z.number().positive(),
  activeDuration: z.number().positive(),
  recoveryDuration: z.number().positive(),
  isRanged: z.boolean(),
  bodyColor: z.string().min(1),
  accentColor: z.string().min(1),
  widthBase: z.number().positive(),
  heightBase: z.number().positive(),
  hitboxes: z
    .object({
      HEAD: DepthHitboxRectSchema,
      TORSO: DepthHitboxRectSchema,
      WEAPON_ARM: DepthHitboxRectSchema,
      LEGS: DepthHitboxRectSchema,
    })
    .optional(),
});

export const DepthWaveUnitSchema = z.object({
  archetypeId: z.string().min(1),
  slot: z.number().int().min(0).max(4),
  depth: z.number().min(5).max(100),
});

export const DepthEncounterDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  subtitle: z.string().optional(),
  backdrop: z.string().min(1).optional(),
  seed: z.string().min(1).optional(),
  canEvacuate: z.boolean().optional(),
  wave: z.array(DepthWaveUnitSchema).min(1),
  winKnot: z.string().min(1),
  fleeKnot: z.string().min(1).optional(),
  loseKnot: z.string().min(1),
});

export const DepthTuningSchema = z.object({
  enemySpeedScale: z.number().positive().optional(),
  pistolBaseSpreadPx: z.number().positive().optional(),
  parryWindowSec: z.number().positive().optional(),
  evacDurationSec: z.number().positive().optional(),
  retreatPullSpeed: z.number().positive().optional(),
  focusTimeSec: z.number().positive().optional(),
  inputBufferSec: z.number().nonnegative().optional(),
  attackTokenCooldownSec: z.number().nonnegative().optional(),
});

export const DepthCombatRunDefaultsSchema = z.object({
  maxHp: z.number().int().positive(),
  knifeDurability: z.number().int().positive(),
  startAmmo: z.record(
    z.string().min(1),
    z.object({
      mag: z.number().int().nonnegative(),
      reserve: z.number().int().nonnegative(),
    }),
  ),
});

export const DepthCombatCatalogSchema = z.object({
  tuning: DepthTuningSchema.optional(),
  runDefaults: DepthCombatRunDefaultsSchema,
  weapons: z.record(z.string().min(1), DepthWeaponDefSchema).optional(),
  archetypes: z.record(z.string().min(1), DepthEnemyArchetypeDefSchema).optional(),
  encounters: z.record(z.string().min(1), DepthEncounterDefSchema),
});

export type DepthWeaponId = z.infer<typeof DepthWeaponIdSchema>;
export type DepthWeaponDef = z.infer<typeof DepthWeaponDefSchema>;
export type DepthHitboxRect = z.infer<typeof DepthHitboxRectSchema>;
export type DepthEnemyArchetypeDef = z.infer<typeof DepthEnemyArchetypeDefSchema>;
export type DepthWaveUnit = z.infer<typeof DepthWaveUnitSchema>;
export type DepthEncounterDef = z.infer<typeof DepthEncounterDefSchema>;
export type DepthTuning = z.infer<typeof DepthTuningSchema>;
export type DepthCombatRunDefaults = z.infer<typeof DepthCombatRunDefaultsSchema>;
export type DepthCombatCatalog = z.infer<typeof DepthCombatCatalogSchema>;
