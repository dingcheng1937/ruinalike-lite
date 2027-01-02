import type { MeleeToolKind } from '../../../engine/action-state-machine.ts';

/** Standard 2D pseudo-3D first-person stance modes across all weapon types. */
export type StanceMode = 'dual' | 'two_handed' | 'single' | 'unarmed' | 'override';

/** Canonical 7-pose glove library shared across weapons via grip pivots. */
export type HandPoseId =
  | 'grip_pistol'
  | 'grip_melee'
  | 'grip_support'
  | 'fist_idle'
  | 'fist_punch'
  | 'guard_brace'
  | 'item_hold';

export interface Anchor2D {
  x: number;
  y: number;
}

export interface SpringHzConfig {
  ads: number;
  recoil: number;
  sway: number;
}

/** Static rig & pivot registration for one first-person weapon or item. */
export interface WeaponRigDef {
  id: string;
  stance: Exclude<StanceMode, 'override'>;
  /** Primary hand grip anchor in weapon-local pixels. */
  grip: Anchor2D;
  /** Secondary support hand anchor for two-handed weapons. */
  support?: Anchor2D;
  /** Muzzle / arrow tip / blade contact origin in weapon-local pixels. */
  tip: Anchor2D;
  /** Mid-weapon guard contact center for parry/block alignment. */
  guardCenter?: Anchor2D;
  /** Key cel identifiers per semantic phase (minimum: ready). */
  cels: Partial<Record<'ready' | 'fire' | 'windup' | 'swing' | 'guard' | 'reload', string>>;
  /** Per-weapon handling stiffness for the dynamics springs. */
  springHz: SpringHzConfig;
}

/**
 * Strictly prioritized, read-only action snapshot extracted from FpsArenaEngine.
 * Priority: override > guard > switch > reload > charge/windup/swing > cycle > ready.
 */
export type ViewmodelAction =
  | { kind: 'override'; reason: 'grab' | 'interaction'; interactionKind?: string }
  | { kind: 'guard'; weapon: string; age: number }
  | { kind: 'switch'; weapon: string; lowered: number }
  | { kind: 'reload'; weapon: string; progress: number }
  | { kind: 'charge'; weapon: string; progress: number }
  | {
      kind: 'windup';
      weapon: string;
      tool?: MeleeToolKind;
      heavy: boolean;
      progress: number;
      lift: number;
    }
  | {
      kind: 'swing';
      weapon: string;
      tool?: MeleeToolKind;
      heavy: boolean;
      contactMs: number;
      progress: number;
    }
  | { kind: 'cycle'; weapon: string; age: number }
  | { kind: 'ready'; weapon: string };

/** Logical 1280x720-anchored viewport metrics for screen-space viewmodel rendering. */
export interface ViewmodelViewport {
  width: number;
  height: number;
  unit: number;
  cx: number;
  top: number;
  bottomBleedPx: number;
}

/** Real-time screen-space anchor coordinates exported for VFX and impact alignment. */
export interface ViewmodelAnchors {
  muzzle?: Anchor2D;
  bladeContact?: Anchor2D;
  guardCenter?: Anchor2D;
}

export interface HandDrawTransform {
  x: number;
  y: number;
  scale: number;
  angle: number;
  visible: boolean;
}
