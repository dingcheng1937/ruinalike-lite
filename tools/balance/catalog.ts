import { shapeGeometry } from '../../packages/shared/case/engine/shape.ts';
import { FpsRunController } from '../../packages/modules/depth-combat/engine/fps-run.ts';
import { kitRecipes } from '../../packages/modules/depth-combat/engine/field-kit.ts';
import { ROGUELITE_ENEMY_SPECS } from '../../packages/modules/depth-combat/engine/fps-arena-types.ts';
import {
  SPECTRUM_RUN_WEAPONS,
  directShieldDamage,
  piercerDamage,
} from '../../packages/modules/depth-combat/engine/fps-weapons.ts';
import { KNIFE } from '../../packages/modules/depth-combat/engine/melee.ts';
import {
  SURVIVAL_CRAFT_OUTPUTS,
  SURVIVAL_REPAIR_SPEC,
} from '../../packages/modules/depth-combat/engine/fps-run-catalog.ts';

/** Reading the source catalogs must not depend on a saved game or on the currently unlocked recipes. */
export function readCatalog() {
  const run = new FpsRunController(17, undefined, undefined, { mode: 'extraction' });
  const items = Object.values(run.board.itemsById).map((def) => ({
    id: def.id,
    name: def.name,
    type: def.type,
    cells: shapeGeometry(def.shapePattern).cells.length,
    stack: def.stackLimit ?? 1,
    value: def.value,
    repair: SURVIVAL_REPAIR_SPEC[def.id],
    source: Object.hasOwn(run.catalog.items, def.id) ? 'fps-run-catalog.ts' : 'field-kit.ts',
  }));
  // Include later unlocks without mutating this run's stage or board.
  const initial = kitRecipes(run.board);
  const later = run.extractionRecipesAt(2).filter((r) => !initial.some((i) => i.id === r.id));
  const all = [...initial, ...later].map((r) => ({
    id: r.id,
    ingredients: r.ingredients,
    result: r.resultId,
    count: SURVIVAL_CRAFT_OUTPUTS[r.id]?.count ?? 1,
    room: initial.some((i) => i.id === r.id)
      ? 1
      : 1 +
        [0, 1, 2].findIndex((i) => run.extractionRecipesAt(i).some((entry) => entry.id === r.id)),
  }));
  const weapons = Object.values(SPECTRUM_RUN_WEAPONS)
    .filter((w) => w.id !== 'flare')
    .map((w) => {
      const melee = w.paradigm === 'melee' ? (w.melee ?? KNIFE) : undefined;
      return {
        id: w.id,
        name: w.name,
        type: w.resType,
        ammo: w.caseAmmoId,
        damage: melee?.light.damage ?? w.damage,
        heavy: melee?.heavy.damage,
        reach: melee?.light.reach,
        recoveryMs: melee?.light.recoveryMs,
        magazine: w.resType === 'ammo' ? w.magSize : undefined,
        reloadSec: w.resType === 'ammo' && !w.drawSeconds ? w.reloadTime : undefined,
        drawSec: w.drawSeconds,
        rpm: melee ? undefined : w.rpm,
      };
    });
  const enemies = Object.values(ROGUELITE_ENEMY_SPECS).map((e) => ({
    id: e.id,
    name: e.name,
    maxHp: e.maxHp,
    maxShield: e.maxShield ?? 0,
    maxStance: e.maxStance,
    damage: e.damage,
    speed: e.speed,
    range: e.range,
    windupScale: e.windupScale ?? 1,
    restMs: e.restMs,
    meleeWeapon: e.meleeWeapon,
    ranged: e.ranged,
  }));
  return { items, weapons, enemies, recipes: all };
}

/** Design estimate only. D is the effective integer damage of one hit, after all modifiers. */
export function damageBand(hp: number, hits: number) {
  if (!Number.isSafeInteger(hp) || !Number.isSafeInteger(hits) || hp < 1 || hits < 1) {
    throw new Error('生命与命中次数必须是正整数');
  }
  const min = Math.ceil(hp / hits);
  const max = hits === 1 ? null : Math.floor((hp - 1) / (hits - 1));
  return max !== null && min > max ? null : { min, max };
}

/** Full frontal shield, unmodified crossbow, body contacts, no intervening regen or knockdown. */
export function shieldEstimate(shield: number, hits: number) {
  const band = damageBand(shield, hits);
  const shred = (damage: number) => directShieldDamage(piercerDamage(damage), true);
  const perShot = shred(SPECTRUM_RUN_WEAPONS.crossbow.damage);
  const shieldBand = { min: perShot * (hits - 1) + 1, max: perShot * hits };
  if (!Number.isSafeInteger(shieldBand.max)) throw new Error('命中次数超出可估算范围');
  // Search integer base damage through the game's own two rounding steps.
  let min = 1;
  while (band && min <= shield && shred(min) < band.min) min++;
  if (!band || min > shield || (band.max !== null && shred(min) > band.max)) {
    return { perShot, shieldBand, weaponBand: null };
  }
  let max = min;
  while (band.max !== null && max < shield && shred(max + 1) <= band.max) max++;
  return { perShot, shieldBand, weaponBand: { min, max: band.max === null ? null : max } };
}
