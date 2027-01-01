import * as T from 'three';
import { attackWindupMs, type ArenaEnemy } from '../../../../../packages/modules/depth-combat/engine/fps-arena-engine';
import { fitGrip, orientEdge, reach } from '../kinematics';
import { smooth } from '../models';
import type { SceneActor } from '../scene';

const up = new T.Vector3(0, 1, 0);

// The baked standing chop reaches 1.4 m, past the corridor camera at
// close range. Retarget only its last arc, keeping the axe in the palm.
// Low sweeps already pass through the feet on the original GLB track.
export function paperChop(root: T.Object3D, arm: SceneActor['right'], axe: T.Object3D, edge: T.Vector3) {
  const { upper, elbow, glove } = arm;
  const length = elbow.position.length() + glove.position.length() - .002;
  const original = [upper, elbow, glove, axe].map(bone => ({ bone, q: new T.Quaternion() }));
  const home = new T.Vector3(), shoulder = new T.Vector3(), target = new T.Vector3();
  const haft = new T.Vector3(), normal = new T.Vector3(), offset = new T.Vector3(), grip = new T.Vector3();
  const toEdge = new T.Vector3();
  const before = new T.Quaternion(), next = new T.Quaternion(), hand = new T.Quaternion(), inv = new T.Quaternion();
  let applied = false;

  function restore() {
    // Repeated ray tests can resample the same time. In this case Three
    // deliberately skips writing unchanged animation channels.
    if (!applied) return;
    for (const { bone, q } of original) bone.quaternion.copy(q);
    axe.position.copy(home);
    applied = false;
  }
  function apply(e: ArenaEnemy, now: number) {
    const s = e.revival!;
    if (s.phase !== 'standing') return;
    const attack = e.chargeMs ? e.tacticalAttack : e.contactSwing;
    if (!attack || attack.isGrab || e.smashBay !== undefined) return;
    const age = e.chargeMs ? e.chargeMs - attackWindupMs(e) : now - (s.contact?.at ?? -Infinity);
    const caught = age >= 0 && s.contact?.guarded;
    const weight = smooth((age + 175) / 141) * (1 - smooth((age - (caught ? 55 : 235)) / 130));
    if (!weight) return;
    for (const { bone, q } of original) q.copy(bone.quaternion);
    home.copy(axe.position);
    applied = true;

    const rise = smooth(-age / 196), pass = caught ? 0 : smooth(age / 190);
    const ahead = Math.min(.63, e.visualDistance - .49);
    target.set(attack.center - .03 - .43 * rise + .41 * pass,
      1.528 + .57 * rise - .95 * pass, root.position.z + ahead - .47 * rise - .18 * pass);
    haft.set(.62 - .83 * rise, .16 + .69 * rise - .86 * pass, .85 - .56 * rise);
    normal.set(-.33, 1, -.12 - .66 * rise);
    orientEdge(next, haft.applyQuaternion(root.quaternion), normal.applyQuaternion(root.quaternion));
    upper.getWorldPosition(shoulder);
    axe.getWorldQuaternion(before);
    glove.getWorldQuaternion(hand);
    axe.worldToLocal(glove.getWorldPosition(offset));
    fitGrip(next, grip.subVectors(target, shoulder), toEdge.copy(edge).sub(offset), length);
    grip.copy(offset).sub(edge).applyQuaternion(next).add(target);
    reach(upper, elbow, glove, grip, normal.set(-1, -.62, .07).applyQuaternion(root.quaternion), weight, up);
    next.slerp(before, 1 - weight);
    hand.premultiply(before.invert()).premultiply(next);
    glove.quaternion.copy(hand).premultiply(elbow.getWorldQuaternion(inv).invert());
    glove.getWorldPosition(grip).sub(offset.applyQuaternion(next));
    axe.position.copy(axe.parent!.worldToLocal(grip));
    axe.quaternion.copy(next).premultiply(axe.parent!.getWorldQuaternion(inv).invert());
  }
  return { restore, apply };
}
