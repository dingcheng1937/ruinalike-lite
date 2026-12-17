export interface LabelBox { x: number; y: number; w: number; h: number }

// World coordinates, centered anchors. Prefer the closest clear row along the road.
export function placeLabel(box: LabelBox, occupied: LabelBox[], width: number, height: number) {
  let best = box;
  let score = Infinity;
  for (const dy of [0, -24, 24, -44, 44, -68, 68, -92, 92]) {
    for (const dx of [0, -26, 26, -56, 56, -90, 90]) {
      const x = Math.max(box.w/2, Math.min(width - box.w/2, box.x + dx));
      const y = Math.max(box.h/2, Math.min(height - box.h/2, box.y + dy));
      let area = 0;
      for (const b of occupied) {
        area += Math.max(0, (b.w+box.w)/2 + 5 - Math.abs(x-b.x))
          * Math.max(0, (b.h+box.h)/2 + 5 - Math.abs(y-b.y));
      }
      const cost = area * 10000 + dx*dx + dy*dy;
      if (cost < score) {
        score = cost;
        best = { ...box, x, y };
      }
    }
  }
  return best;
}
