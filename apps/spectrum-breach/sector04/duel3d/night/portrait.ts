import * as T from 'three';
import type { axeman } from '../axeman';
import { orientEdge } from '../kinematics';

// One hero frame from the loaded scene. No extra model, request or render
// loop behind the paused menu. Gameplay resamples all joints on its first tick.
export function portrait(world: T.Scene, renderer: T.WebGLRenderer, actor: ReturnType<typeof axeman>) {
  const { root, right, left, head, body, axe, hips } = actor;
  const camera = new T.PerspectiveCamera(49, 16 / 9, .03, 35);
  camera.position.set(-.145, 1.41, -2.025);
  camera.rotation.set(-.024, 0, -.106);
  camera.setViewOffset(1600, 900, -267, 0, 1600, 900);
  root.rotation.y = -.13;
  hips.position.y = .85;
  body.rotation.set(.16, -.35, -.15);
  head.rotation.set(-.026, .122, .19);
  left.upper.rotation.set(-.56, .26, .25);
  left.elbow.rotation.set(-.95, 0, 0);
  right.upper.rotation.set(-.22, -.082, -.24);
  right.elbow.rotation.set(-1.84, 0, .13);
  const grip = new T.Quaternion();
  orientEdge(grip, new T.Vector3(-.059, .79, -.62), new T.Vector3(.94, .19, .27));
  axe.a.quaternion.copy(right.glove.getWorldQuaternion(new T.Quaternion()).invert()).multiply(grip);
  renderer.setSize(1600, 900, false);
  renderer.clear();
  renderer.render(world, camera);
  return renderer.domElement.toDataURL('image/jpeg', .94);
}
