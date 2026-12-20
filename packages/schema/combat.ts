import { z } from 'zod';

export const DepthWeaponIdSchema = z.enum(['pistol', 'shotgun']);

export const DepthEnemyAnchorSchema = z.enum(['FLOOR', 'CEILING', 'LEFT_WALL', 'RIGHT_WALL']);

export const DepthRailTargetKindSchema = z.enum([
  'ammo_pistol',
  'ammo_shotgun',
  'knife_kit',
  'med_herb',
]);

export const DepthRailTargetDefSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  kind: DepthRailTargetKindSchema,
  amount: z.number().positive(),
  appearAtSec: z.number().nonnegative(),
  durationSec: z.number().positive(),
  xNorm: z.number().min(0.1).max(0.9),
  yNorm: z.number().min(0.15).max(0.85),
});

export const DepthRailIntroDefSchema = z.object({
  durationSec: z.number().positive().max(8),
  prompt: z.string().min(1).optional(),
  targets: z.array(DepthRailTargetDefSchema).default([]),
});

export const DepthCoverDefSchema = z.object({
  hp: z.number().positive(),
  label: z.string().min(1).optional(),
  peekIntervalSec: z.number().positive().optional(),
  peekDurationSec: z.number().positive().optional(),
});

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
  defaultAnchor: DepthEnemyAnchorSchema.optional(),
  canLatch: z.boolean().optional(),
  isBoss: z.boolean().optional(),
  cancelGaugeMax: z.number().positive().optional(),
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
  distance: z.number().positive().optional(),
  archetypeId: z.string().min(1),
  slot: z.number().int().min(0).max(4),
  depth: z.number().min(5).max(100),
  anchor: DepthEnemyAnchorSchema.optional(),
  cover: DepthCoverDefSchema.optional(),
});

export const DepthTuningSchema = z.object({
  enemyHpScale: z.number().positive().optional(),
  enemySpeedScale: z.number().positive().optional(),
  pistolBaseSpreadPx: z.number().positive().optional(),
  parryWindowSec: z.number().positive().optional(),
  evacDurationSec: z.number().positive().optional(),
  retreatPullSpeed: z.number().positive().optional(),
  focusTimeSec: z.number().positive().optional(),
  inputBufferSec: z.number().nonnegative().optional(),
  attackTokenCooldownSec: z.number().nonnegative().optional(),
  aimSensitivity: z.number().positive().optional(),
  aimRaiseSec: z.number().positive().optional(),
  aimLowerSec: z.number().positive().optional(),
  aimBreathAmplitude: z.number().nonnegative().optional(),
  cameraKickScale: z.number().nonnegative().optional(),
});

const DuelPartsSchema = z.object({
  hand: z.tuple([z.number().int().positive(), z.number().int().nonnegative()]),
  body: z.tuple([z.number().int().positive(), z.number().int().nonnegative()]),
  legs: z.tuple([z.number().int().positive(), z.number().int().nonnegative()]),
});

const positive = z.number().positive();
const count = positive.int();
export const ActionRulesSchema = z.object({
  pace: positive.default(0.72), draw: count.default(350), bladeDraw: count.default(680),
  resume: count.default(320), guard: count.default(520), perfect: count.default(185),
  recovery: count.default(720), guardCost: count.default(2), chip: positive.max(1).default(0.3),
  brokenChip: positive.max(1).default(0.65), stagger: count.default(1700),
  executeCost: count.default(8), executeDamage: count.default(105), contact: positive.default(1),
  near: positive.default(3), far: positive.default(8), closeDelay: positive.default(1.8),
  falloff: positive.default(0.55), weak: positive.default(2.4), shell: z.number().min(0).max(1).default(0.08),
  bladeCost: count.default(1), pushRange: positive.default(4), leapMeters: positive.default(1.6),
  grace: count.default(3000), decay: positive.default(1), exit: count.default(5000), penalty: count.default(650), backSpeed: positive.default(1.6),
  leap: count.default(950), chaseRest: count.default(850), perMeter: count.default(90),
  spacing: count.default(770), blind: count.default(3200), spare: count.default(60),
  slots: count.max(9).default(6),
  projectilePerfect: count.default(350), manualGrade: count.default(2), legDamage: positive.default(0.5),
  torsoStance: count.default(10), legStance: count.default(20), headStance: count.default(5),
});
export const TrackRulesSchema = z.object({
  action: ActionRulesSchema.partial().optional(),
  bonusFlags: z.array(z.string().min(1)).optional(),
  control: count, stamina: count, regen: positive,
  kick: z.object({ cost: count, range: positive, cooldown: count, push: positive, damage: count, downDamage: count }),
  parts: z.object({ headRange: positive, near: positive, far: positive, legSlow: positive.max(1),
    slowMs: count, kneeMs: count, handDamage: count }),
  enemies: z.record(z.string(), z.object({
    name: z.string().min(1), hp: count, stance: count, range: positive, speed: positive,
    damage: count, windup: count, rest: count, ranged: z.boolean(), interruptRest: count.optional(),
    elite: z.boolean().optional(), hidden: z.boolean().optional(), intelFile: z.string().min(1).optional(),
    anatomy: z.array(z.object({
      part:z.enum(['body','head','legs','hand','weak']),
      x:z.number().min(0).max(1), y:z.number().min(0).max(1),
      lesson:z.string().min(1).optional(),
    })).optional(),
  })),
});
export type TrackRules = z.infer<typeof TrackRulesSchema>;

export const DepthEncounterDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  subtitle: z.string().optional(),
  backdrop: z.string().min(1).optional(),
  seed: z.string().min(1).optional(),
  track: TrackRulesSchema.optional(),
  supplies: z.object({
    pistol: count.optional(),
    minimumPistol: count.optional(),
    minimumKnife: count.max(100).optional(),
    repair: count.optional(),
  }).optional(),
  duel: z.object({
    enemy: z.string().min(1),
    hp: z.number().int().positive(),
    stance: z.number().int().positive(),
    windup: z.number().int().positive(),
    rest: z.number().int().positive(),
    damage: z.number().int().positive(),
    cooldown: z.number().int().positive(),
    fast: z.number().int().positive(),
    kick: z.number().int().positive(),
    shotgun: z.object({
      cooldown: z.number().int().positive(),
      fast: z.number().int().positive(),
      parts: DuelPartsSchema,
    }).optional(),
    parts: DuelPartsSchema,
  }).optional(),
  startingCover: z.boolean().optional(),
  layoutFlag: z.string().min(1).optional(),
  canEvacuate: z.boolean().optional(),
  railIntro: DepthRailIntroDefSchema.optional(),
  runtimeProfile: z.enum(['classic', 'v2']).optional(),
  runtimeTuning: DepthTuningSchema.optional(),
  wave: z.array(DepthWaveUnitSchema).min(1),
  winKnot: z.string().min(1),
  fleeKnot: z.string().min(1).optional(),
  loseKnot: z.string().min(1),
}).refine(enc => {
  if (!enc.track && enc.supplies) return false;
  if (!enc.track && !enc.duel) return true;
  return !(enc.track && enc.duel) && !enc.runtimeProfile && !enc.runtimeTuning &&
    !enc.railIntro && enc.startingCover === undefined &&
    enc.wave.every(unit => !unit.anchor && !unit.cover);
}, { message: '一次遭遇只能配置一种战斗模式' });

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
export type DepthEnemyAnchor = z.infer<typeof DepthEnemyAnchorSchema>;
export type DepthRailTargetKind = z.infer<typeof DepthRailTargetKindSchema>;
export type DepthRailTargetDef = z.infer<typeof DepthRailTargetDefSchema>;
export type DepthRailIntroDef = z.infer<typeof DepthRailIntroDefSchema>;
export type DepthCoverDef = z.infer<typeof DepthCoverDefSchema>;
export type DepthWeaponDef = z.infer<typeof DepthWeaponDefSchema>;
export type DepthHitboxRect = z.infer<typeof DepthHitboxRectSchema>;
export type DepthEnemyArchetypeDef = z.infer<typeof DepthEnemyArchetypeDefSchema>;
export type DepthWaveUnit = z.infer<typeof DepthWaveUnitSchema>;
export type DepthEncounterDef = z.infer<typeof DepthEncounterDefSchema>;
export type DepthTuning = z.infer<typeof DepthTuningSchema>;
export type DepthCombatRunDefaults = z.infer<typeof DepthCombatRunDefaultsSchema>;
export type DepthCombatCatalog = z.infer<typeof DepthCombatCatalogSchema>;
