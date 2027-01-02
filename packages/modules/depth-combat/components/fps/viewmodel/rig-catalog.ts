import type { Anchor2D, HandPoseId, ViewmodelViewport, WeaponRigDef } from './types.ts';

/** Required sleeve extension below the 720p logical baseline to avoid floating cuff gaps. */
export const VIEWMODEL_BLEED_PX = 140;

/** Canonical 7-pose hand library shared across all weapons via grip pivots. */
export const STANDARD_HAND_POSES: readonly HandPoseId[] = [
  'grip_pistol',
  'grip_melee',
  'grip_support',
  'fist_idle',
  'fist_punch',
  'guard_brace',
  'item_hold',
] as const;

/**
 * Unified first-person weapon rig registry. Adding a new 2D weapon requires
 * registering its stance, grip/support/tip anchors, cels, and spring stiffness here.
 */
export const WEAPON_RIGS: Record<string, WeaponRigDef> = {
  sls_pistol: {
    id: 'sls_pistol',
    stance: 'dual',
    grip: { x: 214, y: 133 },
    tip: { x: 186, y: 268 },
    cels: { ready: 'grip', reload: 'clasp' },
    springHz: { ads: 34, recoil: 24, sway: 18 },
  },
  vector_smg: {
    id: 'vector_smg',
    stance: 'two_handed',
    grip: { x: 214, y: 133 },
    support: { x: 140, y: 196 },
    tip: { x: 170, y: 240 },
    cels: { ready: 'grip', reload: 'clasp' },
    springHz: { ads: 30, recoil: 26, sway: 16 },
  },
  m870_shotgun: {
    id: 'm870_shotgun',
    stance: 'two_handed',
    grip: { x: 224, y: 142 },
    support: { x: 132, y: 210 },
    tip: { x: 160, y: 220 },
    cels: { ready: 'grip', reload: 'clasp' },
    springHz: { ads: 24, recoil: 19, sway: 14 },
  },
  m24_sniper: {
    id: 'm24_sniper',
    stance: 'two_handed',
    grip: { x: 224, y: 142 },
    support: { x: 126, y: 215 },
    tip: { x: 150, y: 210 },
    cels: { ready: 'grip', reload: 'clasp' },
    springHz: { ads: 22, recoil: 18, sway: 13 },
  },
  m14_dmr: {
    id: 'm14_dmr',
    stance: 'two_handed',
    grip: { x: 224, y: 142 },
    support: { x: 126, y: 215 },
    tip: { x: 150, y: 210 },
    cels: { ready: 'grip', reload: 'clasp' },
    springHz: { ads: 24, recoil: 20, sway: 14 },
  },
  bow: {
    id: 'bow',
    stance: 'two_handed',
    grip: { x: 214, y: 133 },
    support: { x: 360, y: 274 },
    tip: { x: 640, y: 360 },
    cels: { ready: 'grip', windup: 'reach' },
    springHz: { ads: 26, recoil: 22, sway: 15 },
  },
  crossbow: {
    id: 'crossbow',
    stance: 'two_handed',
    grip: { x: 214, y: 133 },
    support: { x: 292, y: 220 },
    tip: { x: 640, y: 360 },
    cels: { ready: 'grip', reload: 'cradle' },
    springHz: { ads: 26, recoil: 22, sway: 15 },
  },
  combat_knife: {
    id: 'combat_knife',
    stance: 'single',
    grip: { x: 310, y: 391 },
    tip: { x: 142, y: 86 },
    guardCenter: { x: 232, y: 175 },
    cels: { ready: 'knife', swing: 'stab', guard: 'knife' },
    springHz: { ads: 36, recoil: 28, sway: 20 },
  },
  simple_knife: {
    id: 'simple_knife',
    stance: 'single',
    grip: { x: 310, y: 391 },
    tip: { x: 142, y: 86 },
    guardCenter: { x: 232, y: 175 },
    cels: { ready: 'knife', swing: 'stab', guard: 'knife' },
    springHz: { ads: 36, recoil: 28, sway: 20 },
  },
  steel_pipe: {
    id: 'steel_pipe',
    stance: 'two_handed',
    grip: { x: 319, y: 439 },
    support: { x: 386, y: 380 },
    tip: { x: 180, y: 120 },
    guardCenter: { x: 384, y: 193 },
    cels: { ready: 'carry', windup: 'cock', swing: 'swing', guard: 'brace' },
    springHz: { ads: 26, recoil: 22, sway: 15 },
  },
  hand_axe: {
    id: 'hand_axe',
    stance: 'single',
    grip: { x: 288, y: 300 },
    tip: { x: 160, y: 95 },
    guardCenter: { x: 384, y: 193 },
    cels: { ready: 'axe', swing: 'cleave', guard: 'brace' },
    springHz: { ads: 28, recoil: 22, sway: 16 },
  },
  unarmed: {
    id: 'unarmed',
    stance: 'unarmed',
    grip: { x: 251, y: 217 },
    tip: { x: 195, y: 147 },
    cels: { ready: 'fist', swing: 'punch' },
    springHz: { ads: 36, recoil: 30, sway: 20 },
  },
  herb: {
    id: 'herb',
    stance: 'single',
    grip: { x: 293, y: 237 },
    tip: { x: 293, y: 180 },
    cels: { ready: 'herb' },
    springHz: { ads: 30, recoil: 24, sway: 18 },
  },
};

export function resolveWeaponRig(weaponId: string): WeaponRigDef {
  return WEAPON_RIGS[weaponId] ?? WEAPON_RIGS.sls_pistol;
}

/**
 * Compute logical 1280x720-anchored viewport metrics for screen-space viewmodels.
 * Keeps hands bottom-anchored across 16:9, 4:3, 21:9, and portrait viewports.
 */
export function computeViewmodelViewport(
  width: number,
  height: number,
  baseWidth = 1100,
  baseHeight = 720,
): ViewmodelViewport {
  const unit = Math.min(width / baseWidth, height / baseHeight);
  return {
    width,
    height,
    unit,
    cx: width / 2,
    top: height - baseHeight * unit,
    bottomBleedPx: VIEWMODEL_BLEED_PX,
  };
}

export function projectViewmodelPoint(vp: ViewmodelViewport, local: Anchor2D): Anchor2D {
  return { x: vp.cx + local.x * vp.unit, y: vp.top + local.y * vp.unit };
}

export function unprojectViewmodelPoint(vp: ViewmodelViewport, screen: Anchor2D): Anchor2D {
  return { x: (screen.x - vp.cx) / vp.unit, y: (screen.y - vp.top) / vp.unit };
}

/**
 * Verify that a hand/sleeve anchored at logical Y with the given bottom cuff reach
 * remains below the visible viewport floor across the target aspect ratio.
 */
export function hasBottomCoverage(
  vp: ViewmodelViewport,
  logicalHandY: number,
  cuffReachBelowPivotPx: number,
): boolean {
  const screenBottom = vp.top + (logicalHandY + cuffReachBelowPivotPx) * vp.unit;
  return screenBottom >= vp.height - 0.5;
}
