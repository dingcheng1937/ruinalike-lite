import type { FpsArenaEngine } from '../../../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import {
  extractViewmodelAction,
  type ActiveViewmodelAction,
} from '../../../packages/modules/depth-combat/components/fps/viewmodel/state.ts';

// Delegate action priority to the shared 2D viewmodel state extractor.
export function handMotion(a: FpsArenaEngine): ActiveViewmodelAction | { kind: 'hidden' } {
  const action = extractViewmodelAction(a);
  return action.kind === 'override' ? { kind: 'hidden' } : action;
}

export type Motion = ActiveViewmodelAction;
