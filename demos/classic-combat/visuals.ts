import * as THREE from 'three';
import type { LabView, Pose } from '../classic-fps/lab.ts';
import type { Trial } from './trial.ts';
import type { Pos } from './strikes.ts';

const orange = 0xff762e;
const danger = 0xff2820;

function meter(rig: THREE.Group) {
  const bright = new THREE.MeshBasicMaterial({ color: orange });
  const body = new Set<THREE.MeshLambertMaterial>();
  const local = new Map<THREE.Material, THREE.MeshLambertMaterial>();
  rig.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return;
    const base = obj.material as THREE.MeshLambertMaterial;
    if (!local.has(base)) local.set(base, base.clone());
    obj.material = local.get(base)!;
    body.add(obj.material);
  });
  const frame = new THREE.Mesh(new THREE.BoxGeometry(.73, .065, .018), new THREE.MeshBasicMaterial({ color: 0x152129 }));
  frame.position.y = 1.985;
  const fill = new THREE.Mesh(new THREE.BoxGeometry(.7, .038, .02), bright);
  frame.add(fill);
  const warning = new THREE.Mesh(new THREE.RingGeometry(.51, .57, 36), bright);
  warning.rotation.x = -Math.PI / 2;
  warning.position.y = .013;
  rig.add(frame, warning);
  return { frame, fill, warning, bright, body };
}

export function targetDisplay(view: LabView) {
  const gauges = view.rigs.map(meter);
  const dot = new THREE.SphereGeometry(1, 12, 8);
  // Share a small pool between projectiles and impact flashes.
  const particles: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>[] = [];
  let used = 0;
  function light(point: Pos, color: number, radius: number, opacity: number) {
    if (used === particles.length) {
      const obj = new THREE.Mesh(dot, new THREE.MeshBasicMaterial({
        transparent: true, depthWrite: false, fog: false,
      }));
      particles.push(obj);
      view.scene.add(obj);
    }
    const obj = particles[used++];
    obj.visible = true;
    obj.material.color.setHex(color);
    obj.material.opacity = opacity;
    obj.position.set(point.x, point.y, -point.z);
    obj.scale.setScalar(radius);
    return obj;
  }

  return function display(c: Trial, p: Pose) {
    for (const e of c.dummies) {
      const rig = view.rigs[e.id];
      rig.visible = e.hp > 0;
      if (!rig.visible) continue;
      const meter = gauges[e.id];
      const warning = e.windup > 0;
      const pulse = warning ? .72 + .28 * Math.sin(c.time * 24) : 0;
      rig.position.set(e.x, 0, -e.z);
      rig.rotation.y = Math.atan2(p.x - e.x, e.z - p.z);
      rig.rotation.x = -e.flash * .9 + pulse * .08;
      meter.fill.scale.x = e.hp / 100;
      meter.fill.position.x = -.35 * (1 - e.hp / 100);
      meter.frame.scale.setScalar(Math.max(.77, Math.hypot(p.x - e.x, p.z - e.z) / 9));
      meter.bright.color.setHex(warning ? danger : e.hp < 40 ? 0xffaf32 : 0x54dfbb);
      meter.warning.visible = warning;
      meter.warning.scale.setScalar(1 + pulse * .45);
      for (const mat of meter.body) mat.emissive.setRGB(e.flash * 5 + pulse * .68, e.flash * 2, e.flash);
    }

    used = 0;
    for (const round of c.rounds) {
      const color = round.hostile ? danger : 0x54f6ff;
      light(round.point, color, .14, .48);
      light(round.point, round.hostile ? 0xff5f3d : 0xe0ffff, .075, 1);
      for (let i = 1; i <= 5; i++) {
        const v = round.dir;
        const trail = light(round.point, color, .07 - i * .009, 1 - i * .15);
        trail.position.addScaledVector(new THREE.Vector3(v.x, v.y, -v.z), -.09 * i);
      }
    }
    for (const fx of c.effects) {
      const alpha = fx.life / fx.duration;
      const progress = 1 - alpha;
      const burst = fx.kind === 'burst';
      const color = fx.kind === 'red' ? danger : fx.kind === 'spark' ? 0xffde92 : orange;
      if (burst) {
        light(fx.point, 0xffab36, .15 + progress * 1.8, .68 * alpha);
        light(fx.point, 0xfff9c8, .18 + progress * .93, .95 * alpha);
      }
      const count = burst ? 22 : 5;
      for (let i = 0; i < count; i++) {
        const angle = i * 2.4;
        const r = progress * (burst ? 1.8 : .24);
        const spark = light(fx.point, i % 2 ? color : 0xffefba, (burst ? .09 : .035) * alpha, alpha);
        spark.position.x += r * Math.cos(angle);
        spark.position.y += r * (Math.sin(angle * 3) + .45 - .65 * progress);
        spark.position.z += r * Math.sin(angle);
      }
    }
    for (let i = used; i < particles.length; i++) particles[i].visible = false;
  };
}
