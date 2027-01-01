import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { attackWindupMs } from '../../../../packages/modules/depth-combat/engine/fps-arena-engine';
import { duelSwing } from '../../../../packages/modules/depth-combat/engine/melee-duel';
import type { FpsRenderCanvasContext as Frame } from '../../../../packages/modules/depth-combat/components/fps/fps-stage-helpers';
import type { axeman } from './axeman';
import type { playerRig } from './hands';
import { smooth } from './models';
import { footwork } from './footwork';
import { fitGrip, orientEdge, reach } from './kinematics';
import { pipePose, type GuardContact, type Motion, type Point } from './pipe-pose';

// The edge's outside face and the radius of the section held across the player.
// Coordinates are in metres, matching hatchet() and playerRig().
type Tool = ReturnType<typeof pipePose>;
export type GuardRig = Pick<Tool, 'animate' | 'guardLine'> & Partial<Pick<Tool, 'pipeContact' | 'swing'>>;
const contactDuration = 180;

// Both rigid pivots and baked skeletons use the actual guard and hit clocks.
export function guardFrame(f: Frame, motion: Motion, equipped: boolean, slot = 0) {
  function incoming(f: Frame): GuardContact | undefined {
    const e = f.engine.enemies[slot];
    const event = f.impact;
    if (
      !event ||
      e.spec.ranged ||
      !e.contactSwing ||
      e.contactSwing.windupKind === 'axe' ||
      e.contactSwing.isGrab ||
      !e.contactMs ||
      (event.kind !== 'block' && event.kind !== 'parry')
    )
      return;
    return {
      age: contactDuration - e.contactMs,
      parry: event.kind === 'parry',
      heavy: e.contactSwing.windupKind === 'heavy',
    };
  }

  const a = f.engine, e = a.enemies[slot];
  const clash = equipped && motion.kind !== 'hidden' ? incoming(f) : undefined;
  const remaining = e.chargeMs ? attackWindupMs(e) - e.chargeMs : 0;
  // Match a last-instant successful parry without changing the input window.
  // A short press can still be marked perfect after Space has been released.
  const preparing = !e.spec.ranged && !!e.chargeMs && !e.tacticalAttack?.isGrab && e.smashBay === undefined;
  const lift =
    motion.kind === 'guard'
      ? smooth(motion.age / (preparing ? Math.max(1, Math.min(85, motion.age + remaining)) : 85))
      : preparing && e.defended === 'perfect'
        ? smooth(1 - remaining / 85)
        : 0;
  return { clash, lift, preparing, remaining };
}

export function paintClash(c: CanvasRenderingContext2D, f: Frame, camera: PerspectiveCamera,
  clash: GuardContact | undefined, mark: { depth: number; x: number; y: number; gap: number }) {
  if (!clash || clash.age >= 155 || mark.depth < camera.near || mark.gap > 0.04) return;
  const t = clash.age / 155;
  const scale = Math.min(f.width / 1280, f.height / 720);
  c.save();
  c.translate(mark.x * f.width, mark.y * f.height);
  c.scale(scale, scale);
  c.globalCompositeOperation = 'lighter';
  c.globalAlpha = (1 - t) * (f.reducedMotion ? 0.23 : 0.96);
  const tint = clash.parry ? '#69e9ff' : '#ffb139';
  const light = c.createRadialGradient(0, 0, 1, 0, 0, 38);
  light.addColorStop(0, '#fffde9');
  light.addColorStop(0.3, tint + 'b4');
  light.addColorStop(1, tint + '00');
  c.fillStyle = light;
  c.fillRect(-38, -38, 76, 76);
  if (!f.reducedMotion) {
    const count = clash.parry ? 15 : 8;
    for (let i = 0; i < count; i++) {
      const angle = i * 2.4;
      const radius = (0.14 + t) * (65 + ((i * 37) % 91));
      const dx = Math.cos(angle) * radius,
        dy = Math.sin(angle) * radius * 0.73 - t * 36;
      const tail = 0.38 + 0.51 * t;
      c.strokeStyle = i % 3 ? tint : '#fffbe0';
      c.lineWidth = 1 + (i % 3);
      c.beginPath();
      c.moveTo(dx * tail, dy * tail + 38 * t * t);
      c.lineTo(dx, dy + 38 * t * t);
      c.stroke();
    }
  }
  c.restore();
}

export function createEngagement(
  foe: ReturnType<typeof axeman>,
  hands: ReturnType<typeof playerRig>,
  camera: PerspectiveCamera,
  firstPerson: PerspectiveCamera,
) {
  return bindEngagement(foe, camera, pipePose(foe, hands, camera, firstPerson), () => hands.pipe.visible, 0.024);
}

export function bindEngagement(
  foe: ReturnType<typeof axeman>,
  camera: PerspectiveCamera,
  player: GuardRig,
  equipped: () => boolean,
  guardRadius: number,
  slot = 0,
) {
  const { root, right, axe } = foe;
  const edge = new Vector3(0, 0, 0.011).applyQuaternion(axe.edge.quaternion).add(axe.edge.position);
  const length = right.elbow.position.length() + right.glove.position.length() - 0.003;
  const haft = new Vector3(),
    normal = new Vector3(),
    pole = new Vector3(),
    shoulder = new Vector3();
  const grip = new Vector3(),
    target = new Vector3(),
    axis = new Vector3(),
    blade = new Vector3();
  const launch = new Vector3(),
    onPipe = new Vector3();
  const orientation = new Quaternion(),
    parent = new Quaternion(),
    before = new Quaternion(),
    raised = new Quaternion();
  let clash: GuardContact | undefined;
  const mark = { x: 0, y: 0, gap: 0, depth: 0 };

  function animate(f: Frame, motion: Motion, impact?: Point) {
    const a = f.engine,
      e = a.enemies[slot];
    const frame = guardFrame(f, motion, equipped(), slot);
    const { lift, preparing, remaining } = frame;
    clash = frame.clash;
    player.animate(f, motion, lift, clash, impact);
    if (!equipped() || e.hp <= 0 || e.proneMs || e.getupMs) return;

    // A shoulder takes the impulse before the trunk. A blocked swing only
    // flexes the braced elbow; it must never play a damage reaction.
    const hit = f.duelImpact?.frame;
    if (hit?.uid === e.uid && hit.tool === 'pipe' && !hit.attacking && hit.age < hit.hold + 260) {
      const amount = (f.reducedMotion ? 0.35 : 1) * hit.weight;
      const t = hit.age - hit.hold;
      const pulse = smooth(t / 54) * (1 - smooth((t - 54) / 146)) * amount;
      if (hit.guarded) {
        foe.left.elbow.rotation.x -= 0.14 * pulse;
        foe.left.upper.rotation.z += 0.1 * pulse;
      } else {
        const roll = smooth((t - 12) / 69) * (1 - smooth((t - 81) / 175)) * amount;
        right.upper.rotation.z -= 0.34 * pulse;
        foe.body.rotation.y += (hit.heavy ? 0.16 : 0.39) * roll;
        foe.body.rotation.x -= 0.18 * roll;
        foe.head.rotation.x -= 0.21 * roll;
      }
    }
    swingPath(a, lift, preparing, remaining, clash);
  }

  // Picking may run before the next animation frame. Sample the same path
  // without advancing player animation or inventing a successful block.
  function swingPath(a: Frame['engine'], lift: number, preparing: boolean, remaining: number, clash?: GuardContact) {
    const e = a.enemies[slot];
    const parried = !!e.parriedMs && !e.chargeMs;
    const attack = e.chargeMs ? e.tacticalAttack : e.contactMs || parried ? e.contactSwing : undefined;
    if (!attack || e.spec.ranged || attack.windupKind === 'axe' || attack.isGrab || e.smashBay !== undefined) return;
    const heavy = attack.windupKind === 'heavy';
    const age = parried ? 320 - e.parriedMs! : e.contactMs ? contactDuration - e.contactMs : 0;
    const weight = parried
      ? 1 - smooth((age - 116) / 204)
      : e.contactMs
        ? 1 - smooth((age - 91) / 89)
        : smooth((390 - remaining) / 188);
    if (weight <= 0) return;

    // A miss follows the original locked attack lane. Only an actual block
    // binds the edge to the moving pipe after the arena settles the strike.
    // The arena moves the planted foot. Do not stretch its committed stride
    // after a retreat, even when the player happens to be holding the pipe up.
    const stride = duelSwing(attack);
    const shortfall = stride && (preparing || e.whiffOpen) ? Math.max(0, e.distance - stride.reach) : 0;
    const short = smooth(shortfall / 0.22);
    const anticipating = preparing && lift > 0 && short < 1;
    const catching = !!clash || anticipating || parried;
    const release = catching ? smooth((age - 46) / 104) : smooth(age / 145);
    const kick = parried ? 1.28 : 0.82;
    const recoil = catching ? release * kick : 0;
    const through = catching ? 0 : release;
    haft
      .set(heavy ? 0.32 : 0.56, (heavy ? 0.34 : 0.25) + recoil * 0.49 - through * 0.66, 0.88)
      .applyQuaternion(root.quaternion);
    normal.set(heavy ? 0 : 0.62, -1, 0.04).applyQuaternion(root.quaternion);
    orientEdge(orientation, haft, normal);
    target.set(attack.center, attack.height === 'high' ? 1.68 : 1.4, -a.corridor!.z - 0.36 - short * 0.28);
    if (catching) {
      // The first-person and room projections coincide. Lift the guard out
      // of camera space, then solve the attacking arm to the tube surface.
      player.guardLine(onPipe, axis, anticipating);
      normal.crossVectors(axis, haft).normalize();
      if (normal.y < 0) normal.negate();
      onPipe.addScaledVector(normal, guardRadius);
      if (anticipating) onPipe.x += attack.center - a.tactical!.position;
      target.lerp(onPipe, anticipating ? lift * (1 - short) : 1);
      // As the weapons separate, the axe follows the opponent's shoulder
      // again, independent of camera motion and the lowering guard.
      launch
        .set(heavy ? -0.35 : -0.64, 1.52 + (heavy ? 0.29 : 0.26) * kick, 0.49 - 0.15 * kick)
        .applyQuaternion(root.quaternion)
        .add(root.position);
      target.lerp(launch, release);
    }
    target.x += through * 0.4;
    target.y -= through * 0.36;
    target.z -= shortfall + through * 0.15;

    // Author the actual edge path. Interpolating two arm poses alone sweeps
    // the long shaft outside the frustum just before the yellow window.
    if (remaining > 0) {
      const lift = smooth(remaining / (heavy ? 198 : 180));
      if (heavy) {
        launch.set(-0.265, 2.145, -0.44);
        haft.set(0.41, 0.58, -0.69);
        normal.set(0.03, 1, 0.57);
      } else {
        launch.set(-0.99, 1.865, -0.13);
        haft.set(-0.65, 0.77, -0.12);
        normal.set(0.2, -0.05, 1);
      }
      launch.applyQuaternion(root.quaternion).add(root.position);
      orientEdge(raised, haft.applyQuaternion(root.quaternion), normal.applyQuaternion(root.quaternion));
      orientation.slerp(raised, lift);
      target.lerp(launch, lift);
      target.z += (heavy ? 0.12 : 0.16) * Math.sin(Math.PI * lift);
    }

    right.upper.getWorldPosition(shoulder);
    axe.a.getWorldQuaternion(before);
    fitGrip(orientation, grip.subVectors(target, shoulder), edge, length);
    grip.copy(edge).applyQuaternion(orientation).negate().add(target);
    pole.set(-1, -0.88, 0.05).applyQuaternion(root.quaternion);
    reach(right.upper, right.elbow, right.glove, grip, pole, weight);
    right.glove.getWorldQuaternion(parent);
    axe.a.quaternion.copy(before).slerp(orientation, weight).premultiply(parent.invert());
    root.updateMatrixWorld(true);

    if (clash) {
      axe.a.localToWorld(blade.copy(edge));
      mark.gap = blade.distanceTo(onPipe);
      mark.depth = -blade.applyMatrix4(camera.matrixWorldInverse).z;
      onPipe.project(camera);
      mark.x = (onPipe.x + 1) * 0.5;
      mark.y = (1 - onPipe.y) * 0.5;
    }
  }

  return {
    stance: footwork(foe, slot),
    aimPose(a: Frame['engine']) {
      const e = a.enemies[slot];
      if (e.hp > 0 && !e.proneMs && !e.getupMs && (e.chargeMs || e.contactMs || e.parriedMs)) {
        swingPath(a, 0, !!e.chargeMs, e.chargeMs ? attackWindupMs(e) - e.chargeMs : 0);
      }
    },
    animate,
    pipeContact: player.pipeContact,
    paintContact(c: CanvasRenderingContext2D, f: Frame) { paintClash(c, f, camera, clash, mark); },
    snapshot: () => ({
      clash: clash && { ...clash, ...mark },
      swing: player.swing?.weight ? player.swing : undefined,
    }),
  };
}
