import * as T from 'three';
import { EXECUTION_CONTACT_MS } from '../../../../../packages/modules/depth-combat/engine/melee';
import { contactStroke, drawContactInk } from '../../../../../packages/modules/depth-combat/components/fps/contact-ink';
import type { FpsRenderCanvasContext as Frame } from '../../../../../packages/modules/depth-combat/components/fps/fps-stage-helpers';
import type { axeman } from '../axeman';
import type { SceneActor } from '../scene';
import type { GuardRig } from '../engagement';
import { smooth } from '../models';
import type { Nodes } from './index';
import { followThrough } from './stance';
import { sweepView } from './paper-motion';

const up = new T.Vector3(0, 1, 0);
const down = new T.Vector3(0, -1, 0);
const guard = new T.Vector3(.164, -.078, -.439);
const cross = new T.Vector3(-.9, .368, -.24).normalize();

export function operatorRig(node: Nodes, arms: T.Scene, camera: T.PerspectiveCamera,
  eye: T.PerspectiveCamera, foe: ReturnType<typeof axeman> | SceneActor, second?: ReturnType<typeof axeman>) {
  const settleFoe = 'hips' in foe ? followThrough(foe) : undefined;
  const settleSecond = second && followThrough(second);
  const root = node('Operator');
  root.position.set(0, 0, 0);
  arms.add(root);
  const pistol = node('SLS'), slide = node('Slide'), magazine = node('Magazine');
  const right = node('Tanto'), knife = node('Blade'), boot = node('CombatBoot');
  const sleeves = [node('CuffL'), node('CuffR')];
  const chamber = new T.PointLight(0xff9c39, 0, .82);
  chamber.position.set(.045, .115, -.245);
  pistol.add(chamber);
  const burst = new T.PointLight(0xff8234, 0, 4);
  camera.add(burst);
  const v = new T.Vector3(), axis = new T.Vector3(), rotation = new T.Quaternion();
  const muzzle = { x: 0, y: 0 };
  let owner: Frame['engine'] | undefined, shots = 0, fired = -Infinity;
  let flash = 0, blocking = false, pose = 'ready', bladeWeight = 0;
  const tip = new T.Vector3(.018, .36, 0);
  const toe = new T.Vector3(0, -.035, -.184);
  const contact = new T.Vector3(), aimed = new T.Vector3();
  const identity = new T.Quaternion();
  let keepView: Frame['engine']['interaction'], contactUid: string | undefined;

  function sleeve(index: number, hand: T.Object3D) {
    const sign = index ? 1 : -1, cuff = sleeves[index];
    cuff.position.set(.019 * sign, -.039, .066).applyQuaternion(hand.quaternion).add(hand.position);
    axis.set(.33 * sign, -.366, -.016).sub(cuff.position).normalize();
    cuff.quaternion.setFromUnitVectors(down, axis);
    cuff.rotateY(-sign * .21);
  }

  const guardLine: GuardRig['guardLine'] = (point, direction, preparing) => {
    if (preparing) direction.copy(cross);
    else direction.copy(up).applyQuaternion(right.quaternion);
    point.copy(preparing ? guard : right.position).addScaledVector(direction, .215).applyMatrix4(camera.matrixWorld);
    direction.applyQuaternion(camera.quaternion);
  };
  // Room and first-person lenses can differ when looking down. Measure
  // the edge ray against the visible knife in first-person metres.
  const bladeRay = new T.Ray(), base = new T.Vector3(), end = new T.Vector3();
  function guardGap(point: T.Vector3) {
    bladeRay.direction.copy(point).project(camera).setZ(0).unproject(eye).normalize();
    base.set(.014, .105, 0).applyQuaternion(right.quaternion).add(right.position);
    end.copy(tip).applyQuaternion(right.quaternion).add(right.position);
    return Math.sqrt(bladeRay.distanceSqToSegment(base, end));
  }

  const animate: GuardRig['animate'] = (f, m, lift, defense) => {
    const a = f.engine, action = a.interaction, now = a.rpgFocus.wallTimeMs;
    if (owner !== a) {
      owner = a;
      shots = a.stats.shotsFired;
      fired = -Infinity;
    }
    if (shots !== a.stats.shotsFired) { fired = now; shots = a.stats.shotsFired; }
    const low = f.reducedMotion;
    const age = now - fired;
    const recoil = (1 - smooth(age / 168)) * smooth(age / 28) * (low ? .3 : 1);
    flash = (1 - smooth(age / 81)) * (low ? .2 : 1);
    chamber.intensity = flash * 3;
    burst.intensity = flash * 2.1;
    const reload = m.kind === 'reload' ? m.progress : 0;
    const roll = smooth(reload / .28) * (1 - smooth((reload - .72) / .28));
    const reach = smooth((reload - .3) / .36) * (1 - smooth((reload - .72) / .21));
    const settle = defense ? smooth((defense.age - 36) / 102) : 0;
    const lock = defense ? 1 - smooth((defense.age - 105) / 75) : a.parryCommitted ? 1 : lift;
    blocking = lock > 0;
    const ads = smooth(f.aim.adsProgress) * (1 - roll) * (1 - lock);
    const watchFloor = a.enemies[0].revival?.phase === 'risen'
      ? sweepView(a.enemies[0], a.elapsedMs) * (1 - ads) * (1 - roll) : 0;
    const run = a.corridor?.moved ? Math.sin(a.elapsedMs * .015) : 0;
    const sway = low ? 0 : (Math.sin(now * .0031) * .004 + run * .008) * (1 - ads);
    const held = m.kind === 'windup', stab = m.kind === 'swing';
    const hit = stab && f.meleePose?.contact !== 'miss';
    const windup = held ? smooth(m.progress) : 0;
    const follow = stab ? 1 - smooth((m.contactMs - (hit ? 48 : 0)) / 188) : 0;
    const close = action?.kind === 'kick' || action?.kind === 'finish';
    const strike = action?.kind === 'kick' ? EXECUTION_CONTACT_MS.kick : EXECUTION_CONTACT_MS.finish;
    const drive = close ? smooth(action.ms / strike) *
      (1 - smooth((action.ms - strike) / (action.duration - strike))) : 0;
    const kick = action?.kind === 'kick' || (action?.kind === 'finish' && action.finish?.kind === 'stomp');
    const finish = close && !kick;
    const onSecond = second && action && action.foe === a.enemies[1];
    settleFoe?.(onSecond ? undefined : action, strike);
    settleSecond?.(onSecond ? action : undefined, strike);
    root.visible = m.kind !== 'hidden' || close;
    knife.visible = finish || (!!a.knife && a.hands?.right !== 'empty' && a.hands?.right !== 'magazine');
    pose = action?.kind ?? (blocking ? 'guard' : reload ? 'reload' : stab || held ? 'stab' :
      flash > 0 ? 'fire' : ads > .5 ? 'aim' : 'ready');

    // The gun, slide and loaded magazine follow their own local pivots.
    pistol.position.set(-.254 + .188 * ads + .135 * roll + sway, -.225 + .075 * ads + sway
      - .083 * lock - .053 * (follow + windup) - .144 * drive + .031 * recoil + .068 * roll,
      -.451 - .061 * ads + .097 * roll + .049 * recoil);
    pistol.rotation.set(.103 - .068 * ads + .241 * recoil + .314 * roll, -.28 + .191 * ads + .14 * roll,
      -.108 + .084 * ads + .91 * roll, 'YXZ');
    pistol.position.x -= .068 * watchFloor;
    pistol.position.y -= .118 * watchFloor;
    pistol.rotation.x -= .16 * watchFloor;
    slide.position.z = .039 * Math.max(1 - smooth(age / 107), a.activeAmmo?.mag ? 0 : 1 - smooth((reload - .74) / .08));
    magazine.position.y = -.085 - .28 * smooth((reload - .104) / .236) * (1 - smooth((reload - .389) / .27));
    sleeve(0, pistol);
    v.set(0, .077, -.227).applyQuaternion(pistol.quaternion).add(pistol.position).project(eye);
    muzzle.x = (1 + v.x) * f.width / 2;
    muzzle.y = (1 - v.y) * f.height / 2;

    // The thrust tip lies on the sight ray at contact. A missed thrust
    // falls short and does not stick to a surface selected during windup.
    bladeWeight = finish ? drive : windup + follow;
    right.position.set(.291 + .06 * ads - sway, -.197 - .099 * ads - sway - .15 * (kick ? drive : 0),
      -.446 + .012 * run);
    right.rotation.set(-.37 - .31 * ads, -.59, .3 - .078 * ads, 'YXZ');
    right.position.x += .095 * watchFloor;
    right.position.y -= .067 * watchFloor;
    if (reload) {
      const dip = smooth(reload / .155) * (1 - smooth((reload - .817) / .17));
      right.position.y -= dip * .36;
      v.set(0, magazine.position.y - .02, .012).applyQuaternion(pistol.quaternion).add(pistol.position);
      right.position.lerp(v, reach);
      right.rotation.x -= 1.18 * reach;
      right.rotation.z += .74 * reach;
    } else if (blocking) {
      const recoil = defense?.parry ? 1 : -.5;
      axis.copy(cross);
      const lowGuard = a.enemies[0].revival?.phase === 'risen';
      if (lowGuard) axis.set(-.92, -.27, -.24);
      axis.y += .29 * settle * recoil;
      right.position.lerp(v.copy(guard).addScaledVector(up, (lowGuard ? -.07 : 0) + .051 * settle * recoil), lock);
      right.quaternion.slerp(rotation.setFromUnitVectors(up, axis.normalize()), lock);
    } else if (bladeWeight) {
      axis.set(-.26, .24, -.93).normalize();
      rotation.setFromUnitVectors(up, axis);
      v.copy(tip).applyQuaternion(rotation).negate();
      v.z -= .86;
      if (stab && !hit) v.add(axis.set(.119, -.088, .031));
      right.position.lerp(v, bladeWeight);
      right.quaternion.slerp(rotation, bladeWeight);
    }
    boot.visible = kick && drive > 0;
    boot.position.set(.24 - drive * .17, -.54 + .456 * drive, -.278 - .474 * drive);
    boot.rotation.set(-.39 + .94 * drive, -.15, .15);

    // An incoming axe is projected by the combat camera. Keep that camera
    // throughout the exchange, even when the axe lands before recovery.
    contact.set(0, 0, 0);
    contactUid = close ? action.foe.uid : undefined;
    if (close) {
      const actor: SceneActor = onSecond ? second : foe;
      const target = kick ? actor.body : actor.head;
      const point = actor.points?.(kick ? 'body' : 'head')[0];
      if (point) v.copy(point.v);
      else target.localToWorld(v.set(0, kick ? .3 : .08, 0));
      if (second && (a.incomingAxes.length || a.enemies.some(e => e.spec.ranged && e.chargeMs))) keepView = action;
      if (keepView !== action) {
        const start = rotation.copy(camera.quaternion);
        camera.lookAt(v);
        camera.quaternion.slerp(start, 1 - smooth(Math.min(action.ms / 160, (action.duration - action.ms) / 190)));
        camera.updateMatrixWorld();
      }
      if (second || actor.points) {
        // Rotate the viewmodel about the eye, retaining its reach. At the
        // contact tick the boot or blade tip and the actor share a ray.
        contact.copy(v).project(camera);
        const limb = kick ? boot : right;
        axis.copy(kick ? toe : tip).applyQuaternion(limb.quaternion).add(limb.position).normalize();
        aimed.set(contact.x, contact.y, 0).unproject(eye).normalize();
        rotation.setFromUnitVectors(axis, aimed).slerp(identity, 1 - drive);
        limb.position.applyQuaternion(rotation);
        limb.quaternion.premultiply(rotation);
      }
    } else keepView = undefined;
    sleeve(1, right);
  };

  function effects(c: CanvasRenderingContext2D, f: Frame) {
    const k = f.height / 720;
    const a = f.engine;
    const e = a.interaction?.foe ?? a.enemies.find(enemy => f.reactions?.get(enemy.uid)?.strikeMs);
    if (e && !f.reducedMotion) {
      const stroke = contactStroke(f.reactions?.get(e.uid), a.interaction ?? undefined, e.hitFlash);
      if (stroke) {
        contactUid = e.uid;
        drawContactInk(c, stroke.kind, stroke.life, (1 + contact.x) * f.width / 2, (1 - contact.y) * f.height / 2,
          k * (stroke.kind === 'strike' ? 67 : 143));
      }
    }
    if (flash <= 0) return;
    c.save();
    c.translate(muzzle.x, muzzle.y);
    c.scale(k, k);
    c.globalAlpha = flash;
    c.globalCompositeOperation = 'lighter';
    const glaze = c.createRadialGradient(0, 0, 0, 0, 0, 165);
    glaze.addColorStop(0, '#ffffd6');
    glaze.addColorStop(.22, '#ffa23399');
    glaze.addColorStop(.62, '#ff642430');
    glaze.addColorStop(1, '#ee4c1400');
    c.fillStyle = glaze;
    c.fillRect(-166, -166, 332, 332);
    c.rotate(shots * 2.14);
    for (let i = 0; i < 9; i++) {
      c.rotate(.7);
      c.fillStyle = i % 2 ? '#ffc642' : '#ffffca';
      c.beginPath();
      c.moveTo(0, -11);
      c.lineTo(15 + flash * (32 + (i * 41) % 71), 0);
      c.lineTo(0, 11);
      c.fill();
    }
    c.restore();
  }

  return {
    guardLine, guardGap, animate, effects, muzzle: () => muzzle, get blocking() { return blocking; },
    snapshot: () => ({ pose, flash, blocking, bladeWeight, muzzle: { ...muzzle },
      ...(second && { contactUid, contact: contact.toArray(), toe: v.copy(toe).applyQuaternion(boot.quaternion).add(boot.position).project(eye).toArray() }),
      tip: v.copy(tip).applyQuaternion(right.quaternion).add(right.position).project(eye).toArray(),
      gun: pistol.position.toArray(), knife: knife.visible }),
  };
}
