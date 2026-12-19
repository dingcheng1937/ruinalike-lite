import type { DepthCombatEngine } from '../engine/combat-engine.ts';
import { WhiteboxRenderer } from '../renderer/whitebox-renderer.ts';
import type { CorridorScene } from '../renderer/corridor-scene.ts';
import { computeViewTransform, type ViewTransform } from '../renderer/view-transform.ts';

/** One frame is projected once and consumed by both 2D and 3D layers. */
export function renderCombatFrame(
  engine: DepthCombatEngine,
  renderer: WhiteboxRenderer,
  corridor: CorridorScene | null | undefined,
  dt: number,
): ViewTransform {
  const view = computeViewTransform(engine);
  renderer.render(engine, view, dt);
  corridor?.render(engine, dt, view);
  return view;
}
