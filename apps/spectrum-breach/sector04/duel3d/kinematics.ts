import { Matrix4, Object3D, Quaternion, Vector3 } from 'three';

const down = new Vector3(0, -1, 0);
const along = new Vector3(),
  bend = new Vector3(),
  first = new Vector3(),
  second = new Vector3();
const inverse = new Quaternion(),
  upper = new Quaternion(),
  lower = new Quaternion();

// Solve a fixed-length two-bone chain in the shoulder's (or hip's) parent space.
// The pole specifies which side the elbow or knee bends toward, in WORLD space.
// Never lengthen the limb if an animated target moves beyond its reach.
export function reach(base: Object3D, hinge: Object3D, end: Object3D, goal: Vector3, pole: Vector3,
  weight = 1, bindAxis = down) {
  const parent = base.parent!;
  const a = hinge.position.length(),
    b = end.position.length();
  parent.getWorldQuaternion(inverse).invert();
  base.getWorldPosition(first);
  along.subVectors(goal, first).applyQuaternion(inverse);
  const d = Math.max(Math.abs(a - b) + 1e-5, Math.min(a + b - 1e-5, along.length()));
  if (along.lengthSq() < 1e-10) along.copy(down);
  along.normalize();
  bend.copy(pole).applyQuaternion(inverse);
  bend.addScaledVector(along, -bend.dot(along));
  if (bend.lengthSq() < 1e-8) {
    bend.set(0, 0, 1);
    if (Math.abs(along.z) > 0.9) bend.set(1, 0, 0);
    bend.addScaledVector(along, -bend.dot(along));
  }
  const x = (d * d + a * a - b * b) / (2 * d);
  first
    .copy(along)
    .multiplyScalar(x)
    .addScaledVector(bend.normalize(), Math.sqrt(Math.max(0, a * a - x * x)));
  second.copy(along).multiplyScalar(d).sub(first);
  upper.setFromUnitVectors(bindAxis, first.normalize());
  lower.setFromUnitVectors(bindAxis, second.normalize()).premultiply(inverse.copy(upper).invert());
  base.quaternion.slerp(upper, weight);
  hinge.quaternion.slerp(lower, weight);
}

const basis = new Matrix4(),
  across = new Vector3(),
  forward = new Vector3();

// Hatchet handles run up local Y, the cutting face points along local Z.
export function orientEdge(out: Quaternion, haft: Vector3, face: Vector3) {
  haft.normalize();
  across.crossVectors(haft, face).normalize();
  forward.crossVectors(across, haft);
  return out.setFromRotationMatrix(basis.makeBasis(across, haft, forward));
}

// Keep the blade at the requested point, rotating the wrist only as far as
// needed to bring the grip inside the arm's reach. At extreme camera angles
// the two-bone reach limit takes priority over a detached shoulder.
export function fitGrip(orientation: Quaternion, shoulderToContact: Vector3, offset: Vector3, length: number) {
  const d = shoulderToContact.length(),
    r = offset.length();
  if (d < 1e-5) return;
  along.copy(shoulderToContact).normalize();
  forward.copy(offset).applyQuaternion(orientation).normalize();
  const maxAngle = Math.acos(Math.max(-1, Math.min(1, (d * d + r * r - length * length) / (2 * d * r))));
  const angle = along.angleTo(forward);
  if (angle > maxAngle) {
    upper.setFromUnitVectors(forward, along);
    orientation.premultiply(lower.identity().slerp(upper, 1 - maxAngle / angle));
  }
}
