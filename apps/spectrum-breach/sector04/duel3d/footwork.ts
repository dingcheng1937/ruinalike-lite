import { Quaternion, Vector3 } from 'three';
import type { DuelFrame } from '../../../../packages/modules/depth-combat/components/fps/duel-impact';
import {
  attackWindupMs,
  type FpsArenaEngine,
} from '../../../../packages/modules/depth-combat/engine/fps-arena-engine';
import type { axeman } from './axeman';
import { clamp, smooth } from './models';
import { reach } from './kinematics';

type Fighter = ReturnType<typeof axeman>;

// Feet are targets relative to the arena actor. The actor's lane, distance and
// true velocity remain exclusively under the arena engine's control.
export function footwork(rig: Fighter, slot = 0) {
  const boot = new Vector3(),
    pole = new Vector3(),
    joint = new Quaternion(),
    yaw = new Quaternion();
  const up = new Vector3(0, 1, 0);
  return (a: FpsArenaEngine, reduced: boolean, hit?: DuelFrame) => {
    const e = a.enemies[slot];
    if (e.hp <= 0 || e.proneMs || e.getupMs) return;
    const { hips, body, head, root, legs } = rig;
    const t = clamp(e.chargeMs / attackWindupMs(e));
    const recovery = e.contactMs ? 1 - e.contactMs / 180 : 1;
    const load = smooth(t / 0.6) * (1 - smooth((t - 0.65) / 0.35));
    const step = t ? smooth((t - 0.57) / 0.43) : 1 - smooth(recovery);
    const stagger = smooth((e.parriedMs ?? 0) / 255) * smooth(recovery / 0.65);
    const tired = e.downMs ? smooth((320 - (e.parriedMs ?? 0)) / 180) * smooth(e.downMs / 280) : 0;
    const guard = rig.brace.visible ? 1 : 0;
    const walking = (e.walkWeight ?? 0) * (1 - smooth(t / 0.35)) * (1 - step) * (1 - tired);
    const phase = e.walkPhase ?? 0;
    const stride = Math.sin(phase) * walking;
    const breath = reduced ? 0 : Math.sin(a.elapsedMs * 0.004) * 0.009;
    // After a real blow, sink into the rear leg, then bring the front foot
    // back under the chest. An absorbed or committed strike leaves the base alone.
    const takingHit = hit?.uid === e.uid && hit.tool === 'pipe' && !hit.attacking && hit.damage > 0;
    const ms = takingHit ? hit.age - hit.hold : 0;
    const force = takingHit ? hit.weight * (reduced ? 0.35 : 1) : 0;
    const shift = force * smooth((ms - 18) / 96) * (1 - smooth((ms - 114) / 198));
    const twist = 0.11 * stride - 0.22 * load + 0.29 * step - 0.19 * stagger + 0.13 * shift;
    const duck = e.duck ?? 0;
    hips.position.set(
      0.029 * stride - 0.053 * load + 0.047 * step + 0.036 * guard + 0.043 * shift,
      0.81 +
        breath -
        0.026 * Math.abs(stride) -
        0.055 * load -
        0.068 * step -
        0.16 * tired -
        0.32 * duck -
        0.032 * guard -
        0.057 * shift,
      -0.058 * load - 0.023 * step - 0.063 * stagger - 0.061 * shift,
    );
    hips.rotation.y = twist;
    body.rotation.y -= twist * 0.47;
    // The stance break starts on the same tick as a parry. Absorb it in
    // the knees before the head follows, keeping the guard in front of the face.
    body.rotation.x += 0.18 * tired - 0.21 * stagger - 0.09 * step + 0.56 * duck;
    if (e.parriedMs) body.rotation.x -= 0.22 * (1 - smooth(recovery));
    head.rotation.y -= twist * 0.42;
    head.rotation.x -= 0.06 * step + 0.095 * tired + 0.32 * duck;
    for (const { thigh, shin, ankle, side, sole } of legs) {
      const catchStep = Math.sin(Math.PI * clamp((ms - (side < 0 ? 124 : 0)) / 124));
      const rise = Math.max(0, side * Math.cos(phase)) * walking + 0.61 * catchStep * force;
      const advance = side < 0 ? 0.16 * step + 0.085 * shift : -0.05 * step - 0.105 * shift;
      boot.set(side * (0.216 + 0.04 * guard), 0.1 + 0.094 * rise, -side * (0.108 + 0.23 * stride) + advance);
      boot.applyQuaternion(root.quaternion).add(root.position);
      pole.set(0.29 * side, 0, 1).applyQuaternion(root.quaternion);
      reach(thigh, shin, ankle, boot, pole);
      shin.getWorldQuaternion(joint);
      yaw.setFromAxisAngle(up, 0.16 * side);
      ankle.quaternion.copy(joint.invert()).multiply(root.quaternion).multiply(yaw);
      ankle.rotateX(0.23 * rise);
      ankle.getWorldPosition(boot);
      boot.addScaledVector(pole, 0.055);
      sole.position.set(boot.x, 0.019, boot.z);
      sole.material.opacity = 0.91 - 0.52 * rise;
    }
  };
}
