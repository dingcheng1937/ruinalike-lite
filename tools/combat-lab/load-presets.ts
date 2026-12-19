import yaml from 'yaml';
import { CombatCollisionCatalogSchema, type CombatCollisionCatalog } from '../../packages/schema/combat-frame.ts';
import {
  CombatLabCatalogSchema,
  CombatLabScenesCatalogSchema,
  type CombatLabCatalog,
  type CombatLabPreset,
  type CombatLabRunState,
  type CombatLabScenesCatalog,
} from '../../packages/schema/combat-lab.ts';
import type { DepthEnemyArchetypeDef, DepthWeaponId } from '../../packages/schema/combat.ts';
import type { DepthCombatInitOptions } from '../../packages/modules/depth-combat/engine/combat-engine.ts';
import type { WeaponAmmoState } from '../../packages/modules/depth-combat/engine/combat-types.ts';
import {
  DEFAULT_ENEMY_ARCHETYPES,
  DEFAULT_WEAPONS,
  type ResolvedDepthTuning,
} from '../../packages/modules/depth-combat/engine/config.ts';
import type { WeaponModMap } from '../../packages/modules/grid-case/engine/case-board.ts';

export interface CombatLabOverrides {
  seed?: string;
  tuning?: Partial<ResolvedDepthTuning>;
  weaponMods?: Partial<WeaponModMap>;
  collisionCatalog?: CombatCollisionCatalog;
}

export function parseCombatLabCatalog(raw: string): CombatLabCatalog {
  return CombatLabCatalogSchema.parse(yaml.parse(raw));
}

export function parseCombatCollisionCatalog(raw: string): CombatCollisionCatalog {
  return CombatCollisionCatalogSchema.parse(yaml.parse(raw));
}

export function parseCombatLabScenes(raw: string): CombatLabScenesCatalog {
  return CombatLabScenesCatalogSchema.parse(yaml.parse(raw));
}

export function resolveCombatLabPreset(catalog: CombatLabCatalog, id: string): CombatLabPreset {
  const preset = catalog.presets[id];
  if (!preset) throw new Error(`未知的战斗沙盒预设: ${id}`);
  return preset;
}

function mergeArchetypes(preset: CombatLabPreset): Record<string, DepthEnemyArchetypeDef> | undefined {
  if (!preset.archetypes) return undefined;
  const merged: Record<string, DepthEnemyArchetypeDef> = {};
  for (const [id, override] of Object.entries(preset.archetypes)) {
    merged[id] = { ...(DEFAULT_ENEMY_ARCHETYPES[id] ?? DEFAULT_ENEMY_ARCHETYPES.infected), ...override };
  }
  return merged;
}

function toAmmo(
  raw: NonNullable<CombatLabRunState['ammo']> | undefined,
): Record<DepthWeaponId, WeaponAmmoState> | undefined {
  if (!raw) return undefined;
  return {
    pistol: raw.pistol
      ? { ...raw.pistol }
      : { mag: DEFAULT_WEAPONS.pistol.magSize, reserve: DEFAULT_WEAPONS.pistol.startReserve },
    shotgun: raw.shotgun
      ? { ...raw.shotgun }
      : { mag: DEFAULT_WEAPONS.shotgun.magSize, reserve: DEFAULT_WEAPONS.shotgun.startReserve },
  };
}

export function presetToEngineOptions(
  preset: CombatLabPreset,
  overrides: CombatLabOverrides = {},
): DepthCombatInitOptions {
  const runStateRaw = preset.runState;
  return {
    tactical: preset.tactical ? { ...preset.tactical } : {},
    guaranteeFirstLegStagger: preset.guaranteeFirstLegStagger ?? false,
    temporaryLegStagger: preset.temporaryLegStagger ?? false,
    primaryMeleeKnockback: preset.primaryMeleeKnockback,
    shoulderAim: preset.shoulderAim ?? false,
    meleeReach: preset.meleeReach ? { ...preset.meleeReach } : undefined,
    canEvacuate: preset.canEvacuate ?? true,
    wave: preset.wave.map((unit) => ({ ...unit })),
    railIntro: preset.railIntro
      ? { ...preset.railIntro, targets: preset.railIntro.targets.map((target) => ({ ...target })) }
      : undefined,
    archetypes: mergeArchetypes(preset),
    tuning: { ...preset.tuning, ...overrides.tuning },
    seed: overrides.seed ?? preset.seed,
    runState: runStateRaw
      ? { ...runStateRaw, ammo: toAmmo(runStateRaw.ammo) }
      : undefined,
    weaponMods: overrides.weaponMods,
    collisionCatalog: overrides.collisionCatalog,
    medicalItems: preset.medicalItems?.map((item) => ({ ...item })),
  };
}
