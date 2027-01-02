export type FistStamp = readonly ['fist' | 'punch', number, number, number, number, boolean];

// The tools sheet shows curled upward knuckles in 'fist' and the back of the right glove in 'punch'.
// Keep legacy fistCel untouched for S05 barrel lab parity until the boxing stance is promoted globally.
export function fistCel(side: number, reach: number, guard?: { rise: number; y: number }): FistStamp {
  const x = guard ? 284 - 132 * guard.rise : 332 - 267 * reach;
  const y = guard ? guard.y : 536 - 129 * reach;
  const scale = guard ? .88 : .71 + .04 * reach;
  const tilt = guard ? .1 : .34 - .37 * reach;
  return ['punch', side * x, y, scale, side * tilt, side < 0];
}

// S15 orthodox boxing / brawler stance built from tools.webp:
// - 'fist' (bottom-left): clenched upward knuckles for asymmetric ready guard & high peek-a-boo block.
// - 'punch' (bottom-right): pronated back-of-hand driving fist for strike thrusts.
export function unarmedFistCel(side: number, reach: number, guard?: { rise: number; y: number }): FistStamp {
  if (guard) {
    // High peek-a-boo boxing guard: raise both clenched fists inward in front of the brow.
    const x = 224 - 92 * guard.rise;
    const y = guard.y - 22;
    const scale = 0.82 + 0.05 * guard.rise;
    const tilt = -0.18 * guard.rise;
    return ['fist', side * x, y, scale, side * tilt, side < 0];
  }
  if (reach > 0.14) {
    // Pronated straight strike driving toward the center target.
    const x = 310 - 228 * reach;
    const y = 552 - 148 * reach;
    const scale = 0.78 + 0.16 * reach;
    const tilt = 0.06 - 0.24 * reach;
    return ['punch', side * x, y, scale, side * tilt, side < 0];
  }
  // Asymmetric orthodox combat guard: lead left fist higher & tighter, rear right fist coiled above HUD.
  const lead = side < 0;
  const x = lead ? -286 : 318;
  const y = lead ? 534 : 558;
  const scale = lead ? 0.75 : 0.79;
  const tilt = lead ? 0.13 : -0.1;
  return ['fist', x, y, scale, tilt, lead];
}
