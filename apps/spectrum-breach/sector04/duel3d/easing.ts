// Shared by the offline sprite playback and the mesh animation. No renderer imports.
export const clamp = (x: number) => Math.min(1, Math.max(0, x));
export function smooth(x: number) {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
}
