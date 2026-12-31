import * as T from 'three';
import type { FpsRenderCanvasContext } from '../../../../packages/modules/depth-combat/components/fps/fps-stage-helpers';
import { handMotion } from '../hand-motion';
import { EXECUTION_CONTACT_MS } from '../../../../packages/modules/depth-combat/engine/melee';
import { clamp, group, hatchet, smooth, type Shapes } from './models';

export function playerRig(parent: T.Scene, s: Shapes, articulated = false) {
  const { tube, box, oval } = s;
  const dark = 0x16191a,
    glove = 0x393334,
    strap = 0x77422e,
    steel = 0x696f71;
  const arms = [-1, 1].map((side) => {
    const arm = group(parent);
    const sleeve = group(arm);
    // Unit-length forearm along Y, stretched between the elbow and current grip.
    tube(sleeve, 0x374344, 0, 0.42, 0, 0.066, 0.103, 0.86);
    for (let i = 0; i < 4; i++)
      tube(sleeve, i % 2 ? 0x303a3d : 0x263033, 0, 0.21 + i * 0.12, 0, 0.099 - i * 0.006, 0.084 - i * 0.006, 0.1);
    tube(sleeve, strap, 0, 0.74, 0, 0.073, 0.08, 0.17);
    tube(sleeve, dark, 0, 0.86, 0, 0.062, 0.067, 0.19);
    tube(sleeve, 0xd8963e, 0, 0.813, 0, 0.072, 0.074, 0.024);
    const hand = group(arm);
    oval(hand, glove, 0, 0, 0, 0.066, 0.077, 0.069);
    box(hand, dark, 0.032 * side, 0.002, 0.025, 0.063, 0.112, 0.089, 0, 0.17 * side);
    for (let i = 0; i < 4; i++) {
      const y = 0.044 - i * 0.029;
      oval(hand, glove, -0.018 * side, y, -0.044, 0.054, 0.017, 0.031);
      box(hand, 0x282626, -0.046 * side, y, -0.011, 0.041, 0.026, 0.055, 0, 0.27 * side);
      box(hand, steel, side * 0.049, y, -0.039, 0.028, 0.021, 0.025, 0, -0.4 * side);
      box(hand, strap, 0.026 * side, y, 0.07, 0.055, 0.011, 0.007);
    }
    oval(hand, 0x55483e, -side * 0.045, 0.033, 0.022, 0.026, 0.043, 0.027, 0.27, -0.74 * side);
    box(hand, strap, 0.041 * side, 0.002, 0.074, 0.024, 0.107, 0.006);
    const axis = new T.Vector3(0, 1, 0),
      direction = new T.Vector3();
    function place(x: number, y: number, z: number, pitch: number, yaw: number, roll: number) {
      hand.position.set(x, y, z);
      hand.rotation.set(pitch, yaw, roll, 'YXZ');
      fitSleeve();
    }
    function fitSleeve() {
      sleeve.position.set(side * 0.36, -0.42, -0.085);
      direction.subVectors(hand.position, sleeve.position);
      sleeve.scale.y = direction.length();
      sleeve.quaternion.setFromUnitVectors(axis, direction.normalize());
    }
    return { hand, place, arm, fitSleeve };
  });
  const [left, right] = arms;
  const pipe = group(right.hand);
  tube(pipe, steel, 0, 0.196, 0, 0.023, 0.024, 0.73);
  tube(pipe, 0x2e3437, 0, -0.018, 0, 0.027, 0.029, 0.302);
  for (let i = 0; i < 13; i++)
    tube(pipe, i % 3 === 0 ? 0x59342a : 0x463832, 0, -0.153 + i * 0.022, 0, 0.029, 0.03, 0.019, 0.16);
  for (const y of [0.14, 0.42, 0.53]) {
    tube(pipe, dark, 0, y, 0, 0.029, 0.03, 0.04);
    tube(pipe, 0xa5643c, 0, y, 0, 0.031, 0.032, 0.027, 0, 0, 8);
  }
  tube(pipe, 0x976044, 0, 0.568, 0, 0.036, 0.036, 0.062, 0, 0, 8);
  tube(pipe, 0xbdc0b0, 0, 0.607, 0, 0.031, 0.031, 0.019);
  tube(pipe, dark, 0, 0.617, 0, 0.024, 0.024, 0.003);
  for (let i = 0; i < 12; i++)
    box(
      pipe,
      i % 3 ? 0x4a5051 : 0xb39068,
      0.011 * Math.sin(i),
      0.18 + i * 0.018,
      0.023,
      0.017,
      0.004,
      0.002,
      0,
      0,
      i * 0.23,
    );
  for (let i = 0; i < 4; i++)
    tube(pipe, i % 2 ? 0xb69a4a : 0x372b21, 0, 0.328 + i * 0.019, 0, 0.024, 0.025, 0.02, 0.18);
  const blade = group(right.hand);
  box(blade, strap, 0, 0, 0, 0.038, 0.191, 0.039);
  box(blade, steel, 0, 0.09, 0, 0.06, 0.019, 0.11);
  const profile = new T.Shape();
  profile.moveTo(-0.034, 0.095);
  profile.lineTo(-0.034, 0.232);
  profile.quadraticCurveTo(-0.033, 0.285, 0.03, 0.345);
  profile.lineTo(0.03, 0.095);
  profile.closePath();
  const steelBlade = new T.Mesh(
    new T.ExtrudeGeometry(profile, { depth: 0.009, bevelSegments: 1, bevelSize: 0.004, bevelThickness: 0.003 }),
    new T.MeshPhongMaterial({ color: 0xb1c7cf, specular: 0xffffff, shininess: 40 }),
  );
  blade.add(steelBlade);
  box(blade, 0x374a52, 0.009, 0.192, 0.016, 0.012, 0.171, 0.004);
  box(blade, 0xdcedf4, -0.031, 0.164, 0.016, 0.009, 0.138, 0.004);
  for (let i = 0; i < 7; i++) box(blade, 0x374145, 0.031, 0.134 + 0.013 * i, 0.005, 0.012, 0.008, 0.019, 0, 0, 0.23);
  const axe = hatchet(s, right.hand, false).a;
  axe.rotation.y = Math.PI;
  const herb = group(right.hand);
  tube(herb, 0x21593a, 0, 0.042, 0, 0.047, 0.047, 0.18);
  tube(herb, 0xbab790, 0, 0.094, 0, 0.049, 0.049, 0.045);
  tube(herb, steel, 0, 0.142, 0, 0.038, 0.038, 0.029);
  const boot = group(parent);
  tube(boot, 0x303434, 0, -0.27, 0.12, 0.109, 0.145, 0.61, -0.61);
  oval(boot, dark, 0, 0, -0.055, 0.114, 0.112, 0.217);
  box(boot, 0x292423, 0, -0.071, -0.055, 0.214, 0.072, 0.361);
  oval(boot, strap, 0, 0.007, -0.174, 0.111, 0.087, 0.114);
  for (let i = 0; i < 5; i++)
    box(boot, 0x927657, 0, 0.101, -0.132 + i * 0.04, 0.125, 0.016, 0.023, 0, i % 2 ? 0.14 : -0.14);
  boot.rotation.set(-0.39, -0.19, 0.17);
  parent.add(new T.HemisphereLight(0xd1edff, 0x967761, 0.85));
  const light = new T.DirectionalLight(0xffdfbf, 0.86);
  light.position.set(-1, 2, 1);
  parent.add(light);
  function pose(f: FpsRenderCanvasContext) {
    const a = f.engine,
      motion = handMotion(a);
    const action = a.interaction;
    const finish = action?.kind === 'finish' ? action.finish?.kind : undefined;
    const weapon =
      motion.kind !== 'hidden'
        ? motion.weapon
        : finish === 'knife'
          ? 'combat_knife'
          : finish === 'axe'
            ? 'hand_axe'
            : finish === 'pipe'
              ? 'steel_pipe'
              : 'unarmed';
    const bare = weapon === 'unarmed',
      knife = weapon === 'combat_knife';
    pipe.visible = weapon === 'steel_pipe';
    blade.visible = knife;
    axe.visible = weapon === 'hand_axe';
    herb.visible = weapon === 'herb';
    const lift =
      motion.kind === 'charge' ? 0.25 + 0.75 * motion.progress : motion.kind === 'windup' ? motion.lift : 0;
    const directed = articulated && pipe.visible;
    const guard = !directed && motion.kind === 'guard' ? smooth(motion.age / 85) : 0;
    const lower = motion.kind === 'switch' ? motion.lowered : 0;
    const wind = motion.kind === 'windup' ? motion.progress : 0;
    const swing = motion.kind === 'swing' ? motion.progress : 0;
    const back =
      motion.kind === 'windup' ? Math.max(lift, smooth(wind / 0.42)) * (1 - smooth((wind - 0.5) * 2)) : lift;
    const strike =
      motion.kind === 'windup'
        ? smooth((wind - 0.48) / 0.52)
        : motion.kind === 'swing'
          ? 1 - smooth(swing / 0.85)
          : 0;
    const through = motion.kind === 'swing' && !(directed && f.meleePose?.contact === 'solid')
      ? Math.sin(smooth(swing) * Math.PI) * 1.25 : 0;
    const punchLeft = bare && f.fists?.hand === -1;
    let drive = 0;
    if (action && (action.kind === 'kick' || action.kind === 'finish')) {
      const contact = EXECUTION_CONTACT_MS[action.kind];
      drive = smooth(action.ms / contact) * (1 - smooth((action.ms - contact) / (action.duration - contact)));
    }
    const hit = finish && !bare ? drive : punchLeft ? 0 : strike;
    const kick =
      action?.kind === 'kick' || finish === 'stomp' ? drive : Math.sin(Math.PI * clamp((f.kickTimer ?? 0) / 0.28));
    const flinch = f.impact?.timer && !f.reducedMotion ? Math.sin(clamp(f.impact.timer / 0.32) * Math.PI) : 0;
    const bob = f.reducedMotion
      ? 0
      : 0.006 * Math.sin(a.elapsedMs * 0.003) + 0.008 * Math.sin((a.corridor?.z ?? 0) * 6);
    const y = (bare ? -0.155 : -0.203) + bob - lower * 0.32 - 0.058 * flinch - 0.05 * kick;
    const heldY = y + 0.155 * guard + 0.141 * back + 0.11 * hit - 0.08 * through;
    const heavy = motion.kind === 'swing' || motion.kind === 'windup' ? motion.heavy : false;
    right.place(
      0.252 + 0.035 * back - 0.161 * hit - (heavy ? 0.12 : 0.27) * through - 0.106 * guard,
      heldY,
      -0.476 + 0.06 * back - (bare ? 0.31 : 0.17) * hit + 0.08 * flinch,
      (bare ? -0.46 : knife ? -0.46 : -0.81) + 0.55 * back - (knife ? 1.23 : 0.52) * hit + 0.74 * guard,
      -0.4 + 0.46 * back + 0.38 * hit,
      0.04 - 0.38 * back + 0.41 * hit + 0.91 * through + 1.14 * guard,
    );
    const jab = punchLeft ? strike : 0;
    left.place(
      -0.243 + 0.212 * jab + 0.081 * guard + 0.04 * back,
      y - (bare ? 0 : 0.055) + 0.145 * guard + 0.09 * jab + 0.029 * back,
      -0.445 - 0.28 * jab - 0.07 * guard,
      -0.44 - 0.5 * jab - 0.48 * guard,
      0.4,
      0.34 - 0.22 * guard - 0.4 * jab,
    );
    boot.visible = kick > 0;
    boot.position.set(0.089, -0.49 + 0.39 * kick, -0.54 - 0.41 * kick);
    return motion;
  }
  return { pose, left, right, pipe };
}
