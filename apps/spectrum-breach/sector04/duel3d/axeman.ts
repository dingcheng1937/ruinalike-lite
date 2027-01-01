import * as T from 'three';
import {
  attackWindupMs,
  type FpsArenaEngine,
} from '../../../../packages/modules/depth-combat/engine/fps-arena-engine';
import { DUEL_GUARD, duelGuardPhase } from '../../../../packages/modules/depth-combat/engine/melee-duel';
import { bright, clamp, group, hatchet, smooth, wash, type Shapes } from './models';

export function axeman(scene: T.Scene, s: Shapes, articulated = false) {
  return animateAxeman(armor(scene, s, articulated), articulated);
}

function armor(scene: T.Scene, s: Shapes, articulated: boolean) {
  // Rigid armour follows the bones directly, including the meshes used by picking.
  function joint(parent: T.Object3D, x = 0, y = 0, z = 0) {
    if (!articulated) return group(parent, x, y, z);
    const bone = new T.Bone();
    bone.position.set(x, y, z);
    parent.add(bone);
    return bone;
  }
  const { tube, oval, box } = s;
  const rubber = 0x191d21,
    iron = 0x414a4d,
    edge = 0x89918a,
    leather = 0x4c3228;
  const suit = 0xa54521,
    fabric = 0x643526,
    tape = 0xebb35e;
  const shadow = wash(scene, 0x000000, 1.75, 1.27);
  const root = group(scene);
  const hips = joint(root, 0, 0.87);
  hips.name = 'legs';
  const body = joint(hips);
  body.name = 'body';
  tube(body, rubber, 0, 0.29, 0, 0.297, 0.175, 0.57, 0, 0, 10, 0.66);
  tube(body, suit, 0, 0.32, -0.027, 0.312, 0.207, 0.46, 0, 0, 10, 0.63);
  tube(body, iron, 0, 0.48, 0, 0.274, 0.299, 0.174, 0, 0, 8, 0.78);
  tube(body, rubber, 0, 0.584, 0, 0.196, 0.228, 0.071, 0, 0, 10, 0.91);
  tube(body, edge, 0, 0.588, 0, 0.201, 0.211, 0.016, 0, 0, 10, 0.91);
  box(body, rubber, 0, 0.341, 0.162, 0.36, 0.355, 0.076, -0.07);
  for (let i = 0; i < 4; i++) {
    box(body, i === 3 ? 0x535357 : iron, 0, 0.217 + i * 0.071, 0.21, 0.327, 0.058, 0.046, -0.16);
    box(body, edge, 0, 0.239 + i * 0.071, 0.235, 0.305, 0.004, 0.005);
  }
  for (let i = 0; i < 3; i++) box(body, tape, -0.113 + i * 0.037, 0.431, 0.235, 0.019, 0.04, 0.009, 0, 0, -0.39);
  tube(body, leather, 0, 0.081, 0, 0.24, 0.238, 0.102, 0, 0, 10, 0.81);
  box(body, edge, 0, 0.08, 0.2, 0.116, 0.082, 0.029);
  box(body, rubber, 0, 0.08, 0.217, 0.078, 0.046, 0.006);
  const head = joint(body, 0, 0.585, 0.037);
  head.name = 'head';
  oval(head, rubber, 0, 0.137, 0.019, 0.151, 0.184, 0.143);
  oval(head, 0x354046, 0, 0.194, 0.021, 0.171, 0.154, 0.174);
  tube(head, iron, 0, 0.229, 0.02, 0.147, 0.178, 0.127, 0, 0, 12, 1.065);
  tube(head, 0x181f22, 0, 0.19, 0.029, 0.182, 0.187, 0.035, 0, 0, 12, 1.1);
  box(head, 0x969789, 0, 0.314, 0.084, 0.041, 0.027, 0.134, 0.25);
  box(head, rubber, 0, 0.12, 0.154, 0.268, 0.118, 0.062);
  box(head, edge, 0, 0.125, 0.185, 0.019, 0.083, 0.019);
  tube(head, iron, 0, 0.04, 0.183, 0.068, 0.076, 0.112, Math.PI / 2);
  tube(head, rubber, 0, 0.04, 0.243, 0.058, 0.058, 0.022, Math.PI / 2);
  for (let j = -2; j <= 2; j++)
    box(head, edge, 0, 0.04 + j * 0.016, 0.257, 0.085 - Math.abs(j) * 0.012, 0.006, 0.005);
  for (const sign of [-1, 1]) {
    box(head, iron, 0.075 * sign, 0.132, 0.175, 0.125, 0.084, 0.037, 0, 0.17 * sign, 0.14 * sign);
    bright(head, 0xff3612, 0.072 * sign, 0.128, 0.201, 0.104, 0.042, 0.012).rotation.z = 0.17 * sign;
    bright(head, 0xffd382, 0.072 * sign, 0.129, 0.209, 0.083, 0.012, 0.006).rotation.z = 0.17 * sign;
    tube(head, leather, 0.108 * sign, 0.035, 0.129, 0.052, 0.051, 0.096, Math.PI / 2, 0.3 * sign);
    tube(head, 0xafa067, 0.108 * sign, 0.035, 0.174, 0.046, 0.047, 0.018, Math.PI / 2);
    tube(head, rubber, 0.108 * sign, 0.035, 0.185, 0.038, 0.036, 0.018, Math.PI / 2);
    box(head, 0x303634, 0.15 * sign, 0.115, 0.015, 0.057, 0.129, 0.126, 0.14);
    box(body, leather, 0.181 * sign, 0.369, 0.14, 0.068, 0.399, 0.084, 0, 0, -0.19 * sign);
    box(body, 0x93816d, 0.192 * sign, 0.445, 0.19, 0.082, 0.077, 0.03, 0, 0, -0.19 * sign);
    box(body, leather, 0.153 * sign, 0.106, 0.171, 0.126, 0.132, 0.084);
    box(body, 0x73533b, 0.153 * sign, 0.137, 0.214, 0.129, 0.054, 0.015);
    box(body, edge, 0.153 * sign, 0.119, 0.227, 0.021, 0.021, 0.011);
  }
  const legs = [-1, 1].map((side) => {
    const thigh = joint(hips, side * 0.128, 0);
    tube(thigh, 0x383635, 0, -0.202, 0, 0.121, 0.093, 0.414);
    box(thigh, leather, side * 0.074, -0.196, 0.025, 0.114, 0.176, 0.145);
    tube(thigh, rubber, 0, -0.281, 0, 0.117, 0.115, 0.055);
    const shin = joint(thigh, 0, -0.419);
    oval(shin, iron, 0, 0, 0.047, 0.108, 0.123, 0.099);
    tube(shin, 0x343336, 0, -0.19, 0, 0.099, 0.073, 0.358);
    tube(shin, tape, 0, -0.161, 0, 0.103, 0.099, 0.029);
    tube(shin, rubber, 0, -0.29, 0, 0.105, 0.102, 0.219);
    const ankle = articulated ? joint(shin, 0, -0.35) : shin;
    const offset = articulated ? 0.35 : 0;
    box(ankle, 0x232225, 0, -0.376 + offset, 0.055, 0.202, 0.129, 0.34);
    box(ankle, 0x121718, 0, -0.428 + offset, 0.055, 0.209, 0.043, 0.357);
    const sole = wash(scene, 0x000000, 0.46, 0.62);
    return { thigh, shin, side, sole, ankle };
  });
  const arms = [-1, 1].map((side) => {
    const upper = joint(body, 0.291 * side, 0.488);
    oval(upper, suit, 0, -0.112, 0, 0.12, 0.229, 0.121);
    oval(upper, side < 0 ? iron : 0xb05625, 0, 0.013, 0, 0.147, 0.124, 0.15);
    tube(upper, 0x29282b, 0, -0.069, 0, 0.148, 0.129, 0.047);
    tube(upper, tape, 0, -0.154, 0, 0.123, 0.12, 0.038);
    tube(upper, fabric, 0, -0.236, 0, 0.119, 0.087, 0.129);
    oval(upper, rubber, 0, -0.304, 0, 0.102, 0.104, 0.107);
    const elbow = joint(upper, 0, -0.31);
    if (side < 0) elbow.name = 'hand';
    tube(elbow, iron, 0, -0.144, 0, 0.117, 0.074, 0.266);
    for (let j = 0; j < 3; j++)
      tube(elbow, j === 1 ? leather : edge, 0, -0.045 - 0.091 * j, 0, 0.121 - 0.014 * j, 0.118 - 0.014 * j, 0.026);
    const glove = joint(elbow, 0, -0.345);
    oval(glove, rubber, 0, 0, 0, 0.094, 0.107, 0.098);
    for (let j = 0; j < 4; j++) box(glove, 0x433e39, side * 0.029, -0.063 + j * 0.04, 0.069, 0.117, 0.034, 0.051);
    oval(glove, leather, -side * 0.058, 0.035, 0.041, 0.04, 0.057, 0.063);
    return { upper, elbow, glove };
  });
  const [right, left] = arms;
  const axe = hatchet(s, right.glove, true);
  axe.a.name = 'weapon';
  const glint = wash(axe.a, 0xffb51e, 0.64, 0.63, true);
  glint.position.set(0, 0.52, 0.22);
  glint.material.side = T.DoubleSide;
  const brace = bright(left.elbow, 0x57dafa, 0, -0.187, 0.103, 0.125, 0.028, 0.019);
  const flash = new T.PointLight(0xff4919, 0, 1.3);
  body.add(flash);
  flash.position.set(0, 0.43, 0.5);
  const eyes = wash(head, 0xff3b0a, 0.51, 0.29, true);
  eyes.position.set(0, 0.126, 0.227);
  eyes.rotation.x = 0;
  eyes.material.opacity = 0.33;
  return { root, hips, body, head, arms, legs, axe, brace, glint, shadow, eyes, flash };
}

// Both the original armour and the Blender pieces follow the same joints
// and attack clock. A skin never decides whether an attack landed.
type Joint = T.Object3D;
type Arm = { upper: Joint; elbow: Joint; glove: Joint };
type Leg = { thigh: Joint; shin: Joint; ankle: Joint; side: number; sole: ReturnType<typeof wash> };
export function animateAxeman(model: {
  root: Joint; hips: Joint; body: Joint; head: Joint; arms: Arm[]; legs: Leg[];
  axe: { a: Joint; edge: ReturnType<typeof bright> }; brace: ReturnType<typeof bright>;
  glint: ReturnType<typeof wash>; shadow: ReturnType<typeof wash>; eyes: ReturnType<typeof wash>; flash: T.PointLight;
}, articulated = true) {
  const { root, hips, body, head, legs, arms, axe, brace, glint, shadow, eyes, flash } = model;
  const [right, left] = arms;
  const shaft = new T.Vector3(),
    dropped = new T.Vector3(-0.86, 0.02, -0.42),
    up = new T.Vector3(0, 1, 0),
    rotation = new T.Quaternion();
  const foot = new T.Vector3();
  function pose(a: FpsArenaEngine, fallAge: number, reduced: boolean, e = a.enemies[0]) {
    const p = a.corridor!;
    const x = e.lanePosition ?? 0,
      z = -(p.z + e.visualDistance);
    const down = e.hp <= 0 ? smooth(fallAge / 0.46) : e.proneMs ? 1 : e.getupMs ? smooth(e.getupMs / 500) : 0;
    const gait = (e.walkWeight ?? 0) * (down ? 0 : 1);
    const walk = Math.sin(e.walkPhase ?? 0) * gait;
    const hit = clamp(e.hitFlash) * (reduced ? 0.25 : 1);
    const stagger = clamp(((e.parriedMs ?? 0) + e.stunMs + (e.winceMs ?? 0) + e.downMs) / 260);
    const close = clamp((1.6 - e.visualDistance) / 0.72);
    const blocking = !!duelGuardPhase(e);
    const raise = articulated && e.duelGuard && duelGuardPhase(e, 100)
      ? smooth(1 - (DUEL_GUARD.raiseMs - e.duelGuard.elapsedMs) / 100) : 0;
    const guard = blocking ? 1 : raise;
    // A released axe can outlive the thrower's ranged profile. Neither
    // the windup nor that release is a melee swing.
    const contact = e.contactSwing?.windupKind === 'axe' ? 0 : e.contactMs;
    const attack = e.chargeMs ? e.tacticalAttack : contact ? e.contactSwing : undefined;
    const grab = attack?.isGrab || e.aiState === 'grabbing';
    const heavy = attack?.windupKind === 'heavy';
    const t = e.spec.ranged ? 0 : clamp(e.chargeMs / attackWindupMs(e));
    const raised = smooth(t / 0.6);
    const cut = contact ? 1 : smooth((t - 0.78) / 0.22);
    const recoil = contact ? smooth(1 - contact / 180) : 0;
    const load = raised * (1 - cut),
      follow = cut * (1 - recoil);
    const reach = grab ? Math.max(raised, follow, e.aiState === 'grabbing' ? 1 : 0) : 0;
    root.position.set(x, 0, z);
    root.rotation.y = Math.atan2(p.x - x, e.visualDistance);
    if (articulated) {
      hips.position.set(0, 0, 0);
      hips.rotation.set(0, 0, 0);
      right.elbow.rotation.set(0, 0, 0);
      for (const { ankle } of legs) ankle.quaternion.identity();
    }
    shadow.position.set(x, 0.012, z);
    shadow.material.opacity = 0.93;
    hips.position.y = 0.87 + Math.abs(walk) * 0.021 - down * 0.68 - 0.045 * stagger;
    hips.rotation.x = -down * 1.47;
    for (const { thigh, shin, side, sole } of legs) {
      thigh.rotation.set(-0.13 + side * (0.16 + 0.41 * walk), 0, 0.087 * side);
      shin.rotation.set(0.24 + Math.max(0, -walk * side) * 0.44, 0, 0);
      shin.updateWorldMatrix(true, false);
      foot.set(0, -0.425, 0.055).applyMatrix4(shin.matrixWorld);
      sole.position.set(foot.x, 0.019, foot.z);
      sole.material.opacity = 0.91 * clamp(1 - foot.y * 4);
    }
    body.rotation.set(
      0.105 + stagger * 0.22 - hit * 0.36 + 0.12 * follow + 0.12 * reach - 0.13 * load - 0.28 * close,
      -0.13 + 0.18 * walk - 0.58 * load + 0.72 * follow + 0.28 * guard,
      0.19 * hit - 0.1 * load + 0.14 * follow,
    );
    head.rotation.set(
      -0.084 + 0.13 * stagger - 0.28 * hit,
      -body.rotation.y * 0.74,
      0.06 * Math.sin(a.elapsedMs * 0.002) - hit * 0.26,
    );
    const wind = grab ? 0 : load;
    right.upper.rotation.set(
      -0.31 + 0.26 * walk - (heavy ? 2.02 : 1.34) * wind - 0.87 * follow - 0.65 * guard - 0.32 * reach,
      -0.14 - 0.43 * wind,
      -0.19 - (heavy ? 0.18 : 1.14) * wind - 0.24 * stagger + 0.32 * follow,
    );
    right.elbow.rotation.x = -0.46 - 0.46 * wind - 0.34 * follow - 0.58 * guard;
    left.upper.rotation.set(
      -0.47 - 0.26 * walk - 0.59 * guard - 0.86 * reach - 0.3 * wind,
      0.27,
      0.26 - 0.48 * guard + 0.25 * stagger,
    );
    left.elbow.rotation.set(-0.62 - 1.16 * guard - 0.48 * reach, 0, 0.34 * guard);
    if (down) {
      // Release tension as the back hits the deck, including a temporary knockdown.
      for (const [index, arm] of arms.entries()) {
        arm.upper.rotation.x *= 1 - down;
        arm.upper.rotation.z += (index ? 0.63 : -0.68) * down;
        arm.elbow.rotation.x *= 1 - down;
      }
    }
    // Keep the blade in silhouette through the tell. Turn the grip in the
    // shoulder's moving frame so a high chop clears the helmet.
    shaft
      .set(
        -0.49 + (heavy ? 1.04 : 0.26) * wind + 0.95 * follow + 0.39 * guard,
        0.55 + (heavy ? -0.22 : 0.26) * wind - 0.79 * follow + 0.39 * guard,
        0.64 - (heavy ? 1.22 : 0.28) * wind + 0.24 * follow - 0.52 * guard,
      )
      .lerp(dropped, down)
      .normalize();
    right.glove.getWorldQuaternion(rotation);
    axe.a.quaternion.setFromUnitVectors(up, shaft).premultiply(root.quaternion).premultiply(rotation.invert());
    axe.a.rotateY(-0.62 - 0.5 * follow - 0.64 * wind);
    const yellow = a.isEnemyInYellowWindow(e);
    axe.edge.material.color.setHex(yellow ? 0xffde46 : 0xacc0c0);
    axe.edge.scale.setScalar(yellow ? 1.5 : 1);
    glint.visible = yellow;
    glint.material.opacity = reduced ? 0.4 : 0.83;
    brace.visible = blocking;
    flash.color.setHex(blocking ? 0x009aff : 0xff3a0c);
    flash.intensity = blocking ? 1.3 : hit * 2.5;
    eyes.visible = e.hp > 0;
  }
  return { root, pose, head, body, leg: legs[0].thigh, hand: right.glove, brace, hips, legs, left, right, axe, shadow };
}
