import type { GameManifest, RegionDef } from '@schema/index';

export interface GameListItem {
  id: string;
  title: string;
  subtitle: string;
}

export interface DiagnosticContext {
  locationId?: string;
  hotspotId?: string;
  roadId?: string;
  knot?: string;
}

export interface ValidationDiagnostic {
  severity: 'error' | 'warning';
  code: string;
  file: string;
  line?: number;
  column?: number;
  message: string;
  context?: DiagnosticContext;
}

export interface ValidationReport {
  errors: string[];
  warnings: string[];
  diagnostics: ValidationDiagnostic[];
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
