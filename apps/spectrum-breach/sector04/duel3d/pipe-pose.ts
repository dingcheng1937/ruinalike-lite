import { Bone, type Object3D, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import type {
  ArenaEvent,
  FpsArenaEngine,
} from '../../../../packages/modules/depth-combat/engine/fps-arena-engine';
import type { FpsRenderCanvasContext } from '../../../../packages/modules/depth-combat/components/fps/fps-stage-helpers';
import type { handMotion } from '../hand-motion';
import type { axeman } from './axeman';
import type { playerRig } from './hands';
import { smooth } from './models';

export type GuardContact = { age: number; parry: boolean; heavy: boolean };
export type Motion = ReturnType<typeof handMotion>;
export type Point = { x: number; y: number };

const up = new Vector3(0, 1, 0);
const collar = 0.565;
const gripSpan = 0.515;
const guardOrigin = new Vector3(0.227, -0.078, -0.474);
const guardAxis = new Vector3(-0.85, 0.36, -0.377);

export function pipePose(
  foe: ReturnType<typeof axeman>,
  rig: ReturnType<typeof playerRig>,
  camera: PerspectiveCamera,
  firstPerson: PerspectiveCamera,
) {
  const { left, right, pipe } = rig;
  const pos = new Vector3(),
    axis = new Vector3(),
    aim = new Vector3(),
    end = new Vector3();
  const rotation = new Quaternion(),
    support = new Quaternion();
  const at = new Vector3();
  const screen = { x: 0, y: 0 };
  const swing = { blocked: false, weight: 0, collar: { x: 0, y: 0 }, impact: screen };

  // The engine applies pushback immediately. Keep only the rendered pose
  // that supplied the hit point, then catch up on the engine's recovery clock.
  const joints: Object3D[] = [foe.root, foe.axe.a, foe.shadow, ...foe.legs.map((l) => l.sole)];
  foe.root.traverse((o) => {
    if (o instanceof Bone) joints.push(o);
  });
  const heldPose = joints.map((node) => ({ node, p: new Vector3(), q: new Quaternion() }));
  let guarding: FpsArenaEngine | undefined,
    raisedAt = 0,
    lastLift = 0;
  let contact:
    | {
        action: FpsArenaEngine['playerAction']['active'];
        stop: number;
        guarded: boolean;
        point: Vector3;
        holdPose: boolean;
      }
    | undefined;

  function surface(guard: boolean) {
    return guard
      ? foe.brace.localToWorld(new Vector3(0, 0, 0.01))
      : foe.body.localToWorld(new Vector3(0, 0.386, 0.238));
  }

  function pipeContact(a: FpsArenaEngine, event: ArenaEvent) {
    const action = a.playerAction.active;
    if (action?.toolKind !== 'pipe') return;
    const guarded = !!event.isArmor,
      broken = event.duelHit?.defense === 'break';
    const point = surface(guarded || broken);
    for (const { node, p, q } of heldPose) {
      p.copy(node.position);
      q.copy(node.quaternion);
    }
    contact = { action, guarded, point, stop: event.meleeStopMs ?? 0, holdPose: !a.enemies[0].chargeMs };
    return point;
  }

  function place(weight: number, x: number, y: number, z: number, dx: number, dy: number, dz: number) {
    const hand = right.hand;
    hand.position.lerp(pos.set(x, y, z), weight);
    rotation.setFromUnitVectors(up, axis.set(dx, dy, dz).normalize());
    hand.quaternion.slerp(rotation, weight);
  }

  function guard(weight: number, defense?: GuardContact) {
    const age = defense?.age ?? 0;
    // Give a little at the wrists, then roll the blade away from the face.
    const give = smooth(age / 38) * (1 - smooth((age - 38) / 85)) * (defense?.heavy ? 1.35 : 1);
    const flick = defense?.parry ? smooth((age - 40) / 95) * (1 - smooth((age - 135) / 149)) : 0;
    place(
      weight,
      guardOrigin.x - 0.033 * give,
      guardOrigin.y - 0.029 * give + 0.08 * flick,
      guardOrigin.z + 0.039 * give - 0.045 * flick,
      guardAxis.x,
      guardAxis.y + 0.33 * flick,
      guardAxis.z,
    );
    grip(weight, gripSpan);
  }

  // Aim at the raised guard while it is coming up, not the hand at the hip.
  // The instant an impact is confirmed, measure the actual moving tube instead.
  function guardLine(point: Vector3, direction: Vector3, preparing: boolean) {
    if (preparing) direction.copy(guardAxis).normalize();
    else direction.copy(up).applyQuaternion(right.hand.quaternion);
    point
      .copy(preparing ? guardOrigin : right.hand.position)
      .addScaledVector(direction, 0.34)
      .applyMatrix4(camera.matrixWorld);
    direction.applyQuaternion(camera.quaternion);
  }

  // Catch near the far end for a block, or stack both hands on the taped
  // grip for a heavy swing. Both positions follow the actual pipe transform.
  function grip(weight: number, distance: number) {
    end.set(0, distance, 0).applyQuaternion(right.hand.quaternion).add(right.hand.position);
    left.hand.position.lerp(end, weight);
    support.copy(right.hand.quaternion).multiply(rotation.setFromAxisAngle(up, distance < 0 ? -2.43 : -1.85));
    left.hand.quaternion.slerp(support, weight);
    left.fitSleeve();
  }

  function loadHeavy(power: number, weight: number) {
    place(
      weight,
      0.177 + 0.037 * power,
      -0.182 + 0.118 * power,
      -0.495 + 0.042 * power,
      0.46 + 0.16 * power,
      0.5 + 0.12 * power,
      -0.82 + 0.37 * power,
    );
  }

  function animate(
    f: FpsRenderCanvasContext,
    m: Motion,
    guardLift: number,
    defense?: GuardContact,
    impact?: Point,
  ) {
    swing.weight = 0;
    const a = f.engine;
    if (contact?.action !== a.playerAction.active) contact = undefined;
    if (guarding !== a || (m.kind !== 'ready' && m.kind !== 'guard')) guarding = undefined;
    if (m.kind === 'hidden' || !pipe.visible) return;
    if (contact?.holdPose && m.kind === 'swing' && a.enemies[0].hp > 0) {
      const weight = 1 - smooth((m.contactMs - contact.stop) / (m.heavy ? 135 : 102));
      if (weight > 0) {
        for (const { node, p, q } of heldPose) {
          node.position.lerp(p, weight);
          node.quaternion.slerp(q, weight);
        }
        foe.root.updateMatrixWorld(true);
      }
    }
    // Ease the wrists down without extending the actual defensive window.
    if (guardLift || defense) {
      guarding = a;
      raisedAt = a.elapsedMs;
      lastLift = guardLift;
    }
    const held = guarding ? lastLift * (1 - smooth((a.elapsedMs - raisedAt) / 142)) : 0;
    const brace = Math.max(held, defense ? 1 - smooth((defense.age - 70) / 105) : 0);
    if (brace) {
      guard(brace, defense);
    } else if (m.kind === 'charge') {
      loadHeavy(m.progress, 1);
      grip(smooth(m.progress / 0.37), -0.124);
    } else if (m.kind === 'windup' || m.kind === 'swing') {
      const winding = m.kind === 'windup';
      const hit = f.duelImpact?.frame;
      const active = hit?.id === a.playerAction.active?.actionId ? hit : undefined;
      const heavy = m.heavy;
      const age = winding ? 0 : m.contactMs;
      // Preview is advisory during the approach. Once settled, only the
      // actual event can stop a swing. A crate or miss never tracks the foe.
      const preview = winding ? a.meleePreview(undefined, true) : undefined;
      const predicted = preview?.duel?.defense;
      const guarded = winding ? predicted === 'block' || predicted === 'parry' : contact?.guarded;
      const stop = active?.hold ?? contact?.stop ?? 0;
      const approach = winding ? smooth((m.progress - 0.16) / 0.84) : 1;
      const settle = 1 - smooth((age - stop) / (guarded ? 94 : heavy ? 190 : 135));
      if (winding && heavy) loadHeavy(m.lift, 1 - approach);
      const guide = winding ? !!preview?.targets.length : !!contact;
      if (guide && settle * approach > 0) {
        const target = contact?.point ?? surface(!!guarded || predicted === 'break');
        aim.copy(target).applyMatrix4(camera.matrixWorldInverse);
        // Use the frozen pre-knockback point for a registered blow. The far
        // end of the game's wide sweep exceeds anatomical reach: keep the
        // shaft rigid and bring the target along its view ray into arm range.
        if (active && impact) {
          at.set((2 * impact.x) / f.width - 1, 1 - (2 * impact.y) / f.height, 0).unproject(firstPerson);
          const depth = Math.max(0.45, -aim.z);
          aim.copy(at).multiplyScalar(-depth / at.z);
        }
        if (aim.z < -0.12 && Math.abs(aim.x) < -aim.z * 1.05 && Math.abs(aim.y) < -aim.z * 0.69) {
          aim.multiplyScalar(Math.min(1, 1.13 / -aim.z, 1.26 / aim.length()));
          if (active && impact) {
            screen.x = impact.x / f.width;
            screen.y = impact.y / f.height;
          } else {
            at.copy(aim).project(firstPerson);
            screen.x = (1 + at.x) * 0.5;
            screen.y = (1 - at.y) * 0.5;
          }
          axis
            .copy(aim)
            .sub(pos.set(0.24, heavy ? -0.135 : -0.19, -0.455))
            .normalize();
          end.copy(aim).addScaledVector(axis, -collar);
          swing.weight = approach * settle;
          swing.blocked = !!guarded;
          place(swing.weight, end.x, end.y, end.z, axis.x, axis.y, axis.z);
        }
      }
      if (guarded && age > stop) {
        const bounce = smooth((age - stop) / 95) * (1 - smooth((age - stop - 95) / 180));
        place(bounce, 0.308, -0.082, -0.391, 0.22, 0.68, -0.72);
      }
      if (heavy) grip(1 - smooth((age - stop - 30) / 137), -0.124);
    }
    right.fitSleeve();
    if (swing.weight > 0) {
      end.set(0, collar, 0).applyQuaternion(right.hand.quaternion).add(right.hand.position).project(firstPerson);
      swing.collar.x = (1 + end.x) * 0.5;
      swing.collar.y = (1 - end.y) * 0.5;
    }
  }

  return { animate, pipeContact, swing, guardLine };
}
