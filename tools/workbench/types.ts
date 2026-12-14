import type { GameManifest, RegionDef } from '@schema/index';

export interface GameListItem {
  id: string;
  title: string;
  subtitle: string;
}

export interface ValidationReport {
  errors: string[];
  locationsCount: number;
  roadsCount: number;
  knotsCount: number;
  knots: string[];
}

export interface GamePayload {
  gameId: string;
  manifest: GameManifest;
  region: RegionDef;
  knots: string[];
  validation: ValidationReport;
  assets: string[];
}
