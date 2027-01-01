import { Quaternion, Vector3 } from 'three';
import type { axeman } from '../axeman';
import type { bindEngagement } from '../engagement';
import { orientEdge, reach } from '../kinematics.ts';
import { clamp, smooth } from '../models.ts';
import { throwingMotion } from './throw.ts';

type Stance = ReturnType<typeof bindEngagement>['stance'];

// The engine settles at contact and releases control at recovery. Blend the
// last braced pose into the new one only while that action owns the camera.
export function followThrough(foe: ReturnType<typeof axeman>) {
  const { root, hips, body, head, left, right, axe, legs } = foe;
  const held = [hips, body, head, left.upper, left.elbow, right.upper, right.elbow, axe.a,
    ...legs.flatMap(l => [l.thigh, l.shin, l.ankle])].map(node =>
      ({ node, position: new Vector3(), rotation: new Quaternion() }));
  const from = new Vector3();
  let owner: Parameters<Stance>[0]['interaction'];
  return (action: Parameters<Stance>[0]['interaction'], contact: number) => {
    if (!action || (action.kind !== 'kick' && action.kind !== 'finish')) {
      owner = undefined;
      return;
    }
    if (action.ms < contact) {
      owner = action;
      from.copy(root.position);
      for (const { node, position, rotation } of held) {
        position.copy(node.position);
        rotation.copy(node.quaternion);
      }
    } else if (owner === action) {
      const weight = 1 - smooth((action.ms - contact) / ((action.duration - contact) * .88));
      if (action.kind === 'finish') root.position.lerp(from, weight);
      for (const { node, position, rotation } of held) {
        node.position.lerp(position, weight);
        node.quaternion.slerp(rotation, weight);
      }
      for (const { ankle, sole } of legs) {
        ankle.getWorldPosition(sole.position);
        sole.position.y = .017;
      }
      foe.shadow.position.z = root.position.z;
      root.updateMatrixWorld(true);
    }
  };
}

// Keep the weapon outside the chest silhouette. The existing engagement
// solver takes over as the attack commits, including the real parry contact.
export function rescueStance(foe: ReturnType<typeof axeman>, step: Stance, slot = 0): Stance {
  const { left, right, body, head, hips, root, legs, axe } = foe;
  const goal = new Vector3(), pole = new Vector3();
  const world = new Quaternion(), grip = new Quaternion();
  const boots = legs.map(leg => ({ ...leg, at: new Vector3(), facing: new Quaternion() }));
  const throwing = throwingMotion(foe);
  return (a, reduced, hit) => {
    const e = a.enemies[slot];
    step(a, reduced, hit);
    axe.a.visible = !e.spec.ranged || !e.hasThrown || !!e.chargeMs ||
      (!e.contactMs && !e.recoveryMs && !e.restMs && !a.incomingAxes.some(axe => axe.enemyUid === e.uid));
    if (e.hp <= 0 || e.proneMs || e.getupMs) return;
    const recoil = reduced ? .28 : 1;
    const limp = smooth((e.winceMs ?? 0) / 235);
    const stagger = e.downMs ? smooth((2800 - e.downMs) / 216) * smooth(e.downMs / 310) : 0;
    const carry = e.spec.ranged ? 1 : e.chargeMs ? 1 - smooth(e.chargeMs / 255) :
      e.contactMs && e.contactSwing?.windupKind !== 'axe' ? 1 - smooth(e.contactMs / 122) : 1;
    const gait = Math.sin(e.walkPhase ?? 0) * (e.walkWeight ?? 0);
    const strain = e.recentHitPart === 'hand' ? limp : 0;
    const flinch = clamp(e.hitFlash) * recoil;
    // A knee hit can leave the swing live. Absorb it below the belt while
    // the shoulder continues forward. The shared swing solver owns contact.
    const braced = e.chargeMs && !e.tacticalAttack?.isGrab && e.recentHitPart === 'legs';
    const flex = braced ? smooth((1 - e.legStagger) / .25) * smooth(e.legStagger / .75) : 0;
    if (braced) {
      body.rotation.x += .32 * flinch + .1 * flex;
      body.rotation.z -= .14 * flinch;
      head.rotation.x += .22 * flinch;
    }
    if (stagger || flex) {
      for (const { ankle, at, facing } of boots) {
        ankle.getWorldPosition(at);
        ankle.getWorldQuaternion(facing);
      }
      hips.position.x += .041 * flex;
      hips.position.y -= .094 * stagger + .052 * flex;
      hips.position.z -= .174 * stagger;
      body.rotation.x -= .077 * stagger;
      head.rotation.x -= .165 * stagger;
      for (const { thigh, shin, ankle, side, sole, at, facing } of boots) {
        // Roll the trailing boot onto its toe. Lug_L's sole is 10.35 cm
        // below the joint and the toe reaches 24.8 cm in front of it.
        const pitch = side > 0 ? .83 * stagger : 0;
        goal.set(side * .23, .1035, side < 0 ? .33 : -.45).applyQuaternion(root.quaternion).add(root.position);
        at.lerp(goal, stagger);
        at.y += .248 * Math.sin(pitch) + .1035 * (Math.cos(pitch) - 1);
        pole.set(side * (.29 - .24 * stagger), 0, 1).applyQuaternion(root.quaternion);
        reach(thigh, shin, ankle, at, pole);
        shin.getWorldQuaternion(world);
        ankle.quaternion.copy(world.invert()).multiply(facing.slerp(root.quaternion, stagger));
        ankle.rotateX(pitch);
        ankle.getWorldPosition(goal);
        sole.position.set(goal.x, .016, goal.z);
      }
    }
    if (!carry) return;
    const weight = carry * (1 - strain) * (1 - stagger);
    body.rotation.x += .14 * weight;
    body.rotation.y -= .26 * weight;
    body.rotation.z -= .108 * weight;
    head.rotation.x -= .087 * weight;
    head.rotation.y += .29 * weight;
    head.rotation.z += .057 * weight;
    if (e.recentHitPart === 'head') head.rotation.x -= .29 * flinch;
    if (e.recentHitPart === 'body') body.rotation.y += .26 * flinch;
    left.upper.rotation.x -= .41 * weight;
    left.upper.rotation.z += .25 * weight;
    left.elbow.rotation.x -= .79 * weight;
    left.elbow.rotation.z -= .86 * weight;
    right.upper.rotation.x -= .43 * weight;
    right.upper.rotation.z -= .079 * weight + .31 * strain;
    right.elbow.rotation.x -= .36 * weight;
    right.elbow.rotation.z -= .14 * weight;
    // The gloved wrist rotates beneath the long handle. Preserve blade size.
    goal.set(-.26 + .108 * gait, .884 - 1.46 * strain - .86 * stagger, .346 + .3 * strain);
    pole.set(-.89, -.17, .35);
    orientEdge(grip, goal, pole);
    right.glove.getWorldQuaternion(world);
    axe.a.quaternion.slerp(grip.premultiply(root.quaternion).premultiply(world.invert()), carry);
    if (e.spec.ranged && !e.downMs) throwing(e);
  };
}
