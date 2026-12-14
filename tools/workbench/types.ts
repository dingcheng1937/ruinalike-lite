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

export interface PuzzleGraphNode {
  id: string;
  kind: 'room' | 'hotspot' | 'combine' | 'item' | 'flag' | 'road' | 'quest';
  label: string;
  reachable: boolean;
  floor?: string;
  crossFloor?: boolean;
}

export interface PuzzleGraphEdge {
  from: string;
  to: string;
  kind: 'contains' | 'produces' | 'requires' | 'unlocks' | 'connects' | 'completes';
  label?: string;
}

export interface PuzzleGraphIssue {
  code: string;
  message: string;
  nodeIds: string[];
}

export interface PuzzleGraphReport {
  gameDir: string;
  floors?: Array<{ id: string; label: string }>;
  nodes: PuzzleGraphNode[];
  edges: PuzzleGraphEdge[];
  issues: PuzzleGraphIssue[];
  summary: {
    roomsTotal: number;
    roomsReachable: number;
    itemsTotal: number;
    itemsObtainable: number;
    questsTotal: number;
    questsCompletable: number;
  };
}
