import type { CorridorRoomConfig } from '../../../../combat-core/corridor-rooms';
import type { SurfaceTheme } from '../../../../combat-view/movement-surfaces';
import type { TacticalCorridorTextures } from '../../../../combat-view/tactical-corridor';
import type { ArenaWaveDef } from '../../engine/fps-arena-types';
import type { FpsRunPresetId } from '../../engine/fps-run-catalog';
import type { SpriteAssetBank } from '../hud/fps-sprite-collider';

/** Optional, preloaded practice content. All input, simulation and hit testing stay in the shared view. */
export type DrillPresentation = {
  room: CorridorRoomConfig;
  wave: ArenaWaveDef;
  restX?: number;
  textures: TacticalCorridorTextures;
  surfaces: SurfaceTheme;
  sprites: SpriteAssetBank;
  magazines?: Record<string, number>;
  reducedMotion?: boolean;
  hideResultHints?: boolean;
  duelImpact?: boolean;
  duelScene?: import('./fps-stage-helpers').DuelScene;
  visorHud?: import('./visor-combat-hud').VisorHudRenderer;
  visorHands?: import('./fps-stage-helpers').VisorHands;
} & (
  | { preset: FpsRunPresetId; loadout?: never; firstWeapon?: never }
  | { loadout: ReadonlyArray<readonly [string, number, number, number?]>; firstWeapon: string }
);
