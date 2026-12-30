// The tools sheet shows the palm in 'fist' and the back of the right glove in
// 'punch'. Keep the latter throughout recovery so the wrist never flips over.
export function fistCel(side: number, reach: number, guard?: { rise: number; y: number }) {
  const x = guard ? 284 - 132 * guard.rise : 332 - 267 * reach;
  const y = guard ? guard.y : 536 - 129 * reach;
  const scale = guard ? .88 : .71 + .04 * reach;
  const tilt = guard ? .1 : .34 - .37 * reach;
  return ['punch', side * x, y, scale, side * tilt, side < 0] as const;
}
