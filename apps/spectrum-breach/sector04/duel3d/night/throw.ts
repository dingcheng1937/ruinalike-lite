import { Quaternion, Vector3 } from 'three';
import { attackWindupMs } from '../../../../../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import type { ArenaEnemy } from '../../../../../packages/modules/depth-combat/engine/fps-arena-types.ts';
import type { axeman } from '../axeman';
import { orientEdge, reach } from '../kinematics.ts';
import { smooth } from '../models.ts';

// Animate the held axe only. The instant it leaves the hand and its path
// through the room both come from the arena, even during a close-up.
export function throwingMotion(foe: ReturnType<typeof axeman>) {
  const { root, right, left, body, head, axe } = foe;
  const goal = new Vector3(), pole = new Vector3();
  const hand = new Quaternion(), grip = new Quaternion();
  function arm(limb: typeof right, side: number, weight: number, x: number, y: number, z: number) {
    goal.set(x, y, z).applyQuaternion(root.quaternion).add(root.position);
    pole.set(side, -.68, -.26).applyQuaternion(root.quaternion);
    reach(limb.upper, limb.elbow, limb.glove, goal, pole, weight);
  }
  return (e: ArenaEnemy) => {
    const winding = e.chargeMs > 0 && e.tacticalAttack?.windupKind === 'axe';
    const recovery = e.contactSwing?.windupKind === 'axe' ? e.recoveryMs ?? 0 : 0;
    if (!winding && !recovery) return;
    const remaining = attackWindupMs(e) - e.chargeMs;
    const weight = winding ? smooth(e.chargeMs / 520) : smooth(recovery / 260);
    const forward = winding ? 1 - smooth(remaining / 260) : 1;
    const follow = winding ? 0 : 1 - smooth((e.contactMs ?? 0) / 180);
    const draw = weight * (1 - forward);
    const release = weight * forward;

    // The free hand points down the lane while the throwing shoulder coils.
    // Reverse the shoulders on release, keeping the mask on the player.
    body.rotation.y += .63 * release - .35 * draw;
    body.rotation.x += .18 * release - .29 * draw;
    head.rotation.y -= .52 * release - .32 * draw;
    head.rotation.x -= .14 * release - .18 * draw;
    arm(left, 1, weight, .25 + .18 * forward, 1.36 - .52 * forward, .65 - .58 * forward);
    arm(right, -1, weight, -.58 + .43 * forward + .19 * follow,
      1.75 - .23 * forward - .48 * follow + .22 * Math.sin(Math.PI * forward), -.25 + .86 * forward);
    // Blend in world space so the haft cannot spin as the elbow rolls.
    goal.set(-.28 + .53 * forward, .78 - .58 * forward, -.61 + 1.55 * forward);
    pole.set(-.75, -.4, .66);
    orientEdge(grip, goal, pole);
    right.glove.getWorldQuaternion(hand);
    axe.a.quaternion.slerp(grip.premultiply(root.quaternion).premultiply(hand.invert()), weight);
  };
}
