import standard from './ganado_sheet_5poses.webp?url';
import heavy from './chainsaw_sheet_5poses.webp?url';
import collisionRaw from '../frame-collision.yaml?raw';

import hands from './hands.png?url';
export default { default: standard, brute: heavy,hands };
export { collisionRaw };

// Head centres in each 160 × 300 half-resolution frame, measured from the top left.
// The prone silhouette lies across the floor and uses the untrimmed plane.
export const headAnchors: Record<string, number[][]> = {
  default: [[98, 97], [86, 91], [66, 90], [100, 174]],
  brute: [[78, 92], [94, 91], [58, 92], [88, 159]],
};
