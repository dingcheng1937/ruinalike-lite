import art from '@combat-art';
import type { TacticalCorridorTextures } from '../../../../combat-view/tactical-corridor';
import { CORRIDOR_TEXTURES } from '../hud/combat-art/corridor';
import {
  SPECTRUM_ENEMY_ART,
  SPECTRUM_HANDS_ART,
  SPECTRUM_MELEE_ART,
  SPECTRUM_PROP_ART,
} from '../hud/combat-art/spectrum';
import type { SpriteAssetBank } from '../hud/fps-sprite-collider';

export function preloadDefaultCombatArt(
  spriteBank: SpriteAssetBank,
  corridorTextures: TacticalCorridorTextures,
): void {
  for (const key of Object.keys(CORRIDOR_TEXTURES) as (keyof TacticalCorridorTextures)[]) {
    const texture = new Image();
    texture.src = CORRIDOR_TEXTURES[key];
    corridorTextures[key] = texture;
  }
  spriteBank.load({
    ...SPECTRUM_MELEE_ART,
    default: art.default,
    brute: art.brute,
    latcher: SPECTRUM_ENEMY_ART.latcher,
    hands: (art as Record<string, string>).hands,
    handsScifi: SPECTRUM_HANDS_ART.scifi,
    handsArcane: SPECTRUM_HANDS_ART.arcane,
    barrel: SPECTRUM_PROP_ART.barrel,
    electricBox: SPECTRUM_PROP_ART.electricBox,
    flyingAxe: SPECTRUM_PROP_ART.flyingAxe,
  });
}
