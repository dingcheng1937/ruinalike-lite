import { z } from 'zod';

export const DepthWeaponIdSchema = z.enum(['pistol', 'shotgun']);

export const DepthWaveUnitSchema = z.object({
  distance: z.number().positive().optional(),
  archetypeId: z.string().min(1),
  slot: z.number().int().min(0).max(4),
  depth: z.number().min(5).max(100),
});

const positive = z.number().positive();
const count = positive.int();

export const ActionRulesSchema = z.object({
  pace: positive.default(0.72),
  draw: count.default(350),
  bladeDraw: count.default(680),
  resume: count.default(320),
  guard: count.default(520),
  perfect: count.default(185),
  recovery: count.default(720),
  guardCost: count.default(2),
  chip: positive.max(1).default(0.3),
  brokenChip: positive.max(1).default(0.65),
  stagger: count.default(1700),
  executeCost: count.default(8),
  executeDamage: count.default(105),
  contact: positive.default(1),
  near: positive.default(3),
  far: positive.default(8),
  closeDelay: positive.default(1.8),
  falloff: positive.default(0.55),
  weak: positive.default(2.4),
  shell: z.number().min(0).max(1).default(0.08),
  bladeCost: count.default(1),
  pushRange: positive.default(4),
  leapMeters: positive.default(1.6),
  grace: count.default(3000),
  decay: positive.default(1),
  exit: count.default(5000),
  penalty: count.default(650),
  backSpeed: positive.default(1.6),
  leap: count.default(950),
  chaseRest: count.default(850),
  perMeter: count.default(90),
  spacing: count.default(770),
  blind: count.default(3200),
  spare: count.default(60),
  slots: count.max(9).default(6),
  projectilePerfect: count.default(350),
  manualGrade: count.default(2),
  legDamage: positive.default(0.5),
  torsoStance: count.default(10),
  legStance: count.default(20),
  headStance: count.default(5),
});

export const TrackRulesSchema = z.object({
  action: ActionRulesSchema.partial().optional(),
  bonusFlags: z.array(z.string().min(1)).optional(),
  control: count,
  stamina: count,
  regen: positive,
  kick: z.object({
    cost: count,
    range: positive,
    cooldown: count,
    push: positive,
    damage: count,
    downDamage: count,
  }),
  parts: z.object({
    headRange: positive,
    near: positive,
    far: positive,
    legSlow: positive.max(1),
    slowMs: count,
    kneeMs: count,
    handDamage: count,
  }),
  enemies: z.record(
    z.string(),
    z.object({
      name: z.string().min(1),
      hp: count,
      stance: count,
      range: positive,
      speed: positive,
      damage: count,
      windup: count,
      rest: count,
      ranged: z.boolean(),
      interruptRest: count.optional(),
      elite: z.boolean().optional(),
      hidden: z.boolean().optional(),
      intelFile: z.string().min(1).optional(),
      anatomy: z
        .array(
          z.object({
            part: z.enum(['body', 'head', 'legs', 'hand', 'weak']),
            x: z.number().min(0).max(1),
            y: z.number().min(0).max(1),
            lesson: z.string().min(1).optional(),
          }),
        )
        .optional(),
    }),
  ),
});

export type TrackRules = z.infer<typeof TrackRulesSchema>;

export const DepthEncounterDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  subtitle: z.string().optional(),
  backdrop: z.string().min(1).optional(),
  seed: z.string().min(1).optional(),
  track: TrackRulesSchema,
  supplies: z
    .object({
      pistol: count.optional(),
      minimumPistol: count.optional(),
      minimumKnife: count.max(100).optional(),
      repair: count.optional(),
    })
    .optional(),
  canEvacuate: z.boolean().optional(),
  wave: z.array(DepthWaveUnitSchema).min(1),
  winKnot: z.string().min(1),
  fleeKnot: z.string().min(1).optional(),
  loseKnot: z.string().min(1),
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
  runDefaults: DepthCombatRunDefaultsSchema,
  encounters: z.record(z.string().min(1), DepthEncounterDefSchema),
});

export type DepthWeaponId = z.infer<typeof DepthWeaponIdSchema>;
export type DepthWaveUnit = z.infer<typeof DepthWaveUnitSchema>;
export type DepthEncounterDef = z.infer<typeof DepthEncounterDefSchema>;
export type DepthCombatRunDefaults = z.infer<typeof DepthCombatRunDefaultsSchema>;
export type DepthCombatCatalog = z.infer<typeof DepthCombatCatalogSchema>;
