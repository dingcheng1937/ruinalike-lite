import * as T from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { DuelScene } from '../../../../../packages/modules/depth-combat/components/fps/fps-stage-helpers';
import type { EyeSide } from '../../../../../packages/modules/depth-combat/engine/enemy-revival';
import type { SceneActor } from '../scene';
import type { GuardContact, Motion, Point } from '../pipe-pose';
import { guardFrame, paintClash, type GuardRig } from '../engagement';
import { smooth, wash } from '../models';
import { paperMotion, sweepView } from './paper-motion';
import { bindPaperSkin } from './paper-skin';
import { paperChop } from './paper-chop';
import model from './paper-scavenger.glb?url';

export const loadPaper = () => new GLTFLoader().loadAsync(model);

type Frame = Parameters<DuelScene['draw']>[1];
const toWorld = (node: T.Object3D, x = 0, y = 0, z = 0) => node.localToWorld(new T.Vector3(x, y, z));

export function mountPaper(glb: GLTF, world: T.Scene, camera: T.PerspectiveCamera) {
  const root = glb.scene;
  world.add(root);
  const node = (id: string) => {
    const part = root.getObjectByName(id);
    if (!part) throw Error('拾荒者缺少节点 ' + id);
    return part;
  };
  const refresh = bindPaperSkin(root);
  const clips = new Map(glb.animations.map(clip => [Number(clip.name.slice(0, 2)), clip]));
  const mixer = new T.AnimationMixer(root);
  const actions = new Map<number, T.AnimationAction>();
  for (const [id, clip] of clips) {
    const action = mixer.clipAction(clip);
    action.clampWhenFinished = true;
    action.setLoop(T.LoopOnce, 1);
    action.paused = true;
    actions.set(id, action);
  }
  let active: T.AnimationAction[] = [];
  function sample(pose: ReturnType<typeof paperMotion>) {
    const next: T.AnimationAction[] = [];
    const use = (id: number, t: number, weight: number) => {
      const action = actions.get(id)!;
      if (!action.isScheduled()) {
        action.play();
        action.paused = true;
      }
      action.time = action.getClip().duration * t;
      action.setEffectiveWeight(weight);
      next.push(action);
    };
    use(pose.clip, pose.t, 1 - (pose.blend?.weight ?? 0));
    if (pose.blend) use(pose.blend.clip, pose.blend.t, pose.blend.weight);
    for (const action of active) if (!next.includes(action)) action.stop();
    active = next;
    mixer.update(0);
  }

  const head = node('Head'), body = node('Thorax'), axe = node('Fireaxe');
  const right = { upper: node('UpperArmR'), elbow: node('ForearmR'), glove: node('HandR') };
  const legs = ['R', 'L'].map((suffix, i) => ({
    thigh: node('Thigh' + suffix), shin: node('Shin' + suffix), ankle: node('Foot' + suffix),
    side: i ? 1 : -1, sole: wash(world, 0x010009, .45, .52),
  }));
  const faces = (['R', 'L'] as const).map(side => ({
    eye: (side === 'R' ? 'right' : 'left') as EyeSide, ivory: node('Ivory' + side),
    splinter: node('Splinter' + side), fracture: node('Fracture' + side), shell: node('Shell' + side),
    blank: node('Blank_eye' + side), rim: node('Eye_rim' + side), tear: node('Torn_chin' + side),
  }));
  const shadow = wash(world, 0x020008, 1.7, 1.28);
  const flash = new T.PointLight(0xff5328, 0, 1.5);
  flash.position.set(0, .3, .59);
  body.add(flash);
  const glint = wash(axe, 0xffbc3a, .58, .58, true);
  glint.position.set(0, .76, -.156);
  const chop = paperChop(root, right, axe, glint.position);
  glint.material.side = T.DoubleSide;
  const hand = node('HandL');
  const palm = wash(world, 0x030008, .31, .26);
  const lamp = new T.PointLight(0xffce5e, 0, .63);
  lamp.position.set(0, .04, .04);
  hand.add(lamp);
  const fill = new T.DirectionalLight(0xffedcf, .46);
  fill.position.set(.08, .23, 1);
  world.add(fill);
  let state: Frame['engine']['enemies'][number]['revival'];
  let current = { clip: 1, t: 0 };
  let yellow = false;
  let projected: { x: number; y: number } | undefined;
  const points: NonNullable<SceneActor['points']> = part => {
    // Close to the axe, a knee can start just below the ADS frame. Follow
    // an exposed trouser leg until the knee itself passes the surface test.
    if (part === 'legs') return [
      ...legs.map(l => ({ v: toWorld(l.shin) })),
      ...legs.map(l => ({ v: toWorld(l.thigh, 0, .25) })),
      ...legs.map(l => ({ v: toWorld(l.thigh, 0, .14) })),
    ];
    if (part === 'hand') return [{ v: toWorld(right.glove, 0, .059) },
      { v: toWorld(right.glove) }, { v: toWorld(right.elbow, 0, .16) }];
    if (part === 'head') {
      const face = faces.map(s => ({ v: toWorld(s.shell, 0, .025, .013) }));
      if (state?.eye) return face;
      // Prefer the closest visible eye to the user's sights. Steering still
      // checks its actual first surface and the shot retains its own spread.
      const eyes = faces.map(s => ({ v: toWorld(s.ivory), eye: s.eye }));
      const dx = (p: T.Vector3) => Math.abs(p.clone().project(camera).x);
      eyes.sort((a, b) => dx(a.v) - dx(b.v));
      return [...eyes, ...face];
    }
    return [{ v: toWorld(body, 0, .04) }, { v: toWorld(node('Spine')) }];
  };
  const foe: SceneActor = {
    root, head, body, hand: right.glove, right, leg: legs[0].thigh, legs, shadow,
    brace: node('ForearmL'), points,
    frame(a, cam) {
      // A standing eye cannot see the floor at arm's length. Apply the same
      // gradual framing to paint, focus, blade and bullet rays; retain mouse input.
      const s = a.enemies[0].revival!;
      const dip = s.phase === 'standing' ? 0 : s.phase === 'fallen' ? smooth((a.elapsedMs - s.since) / 1050) : 1;
      const low = s.phase === 'risen' ? sweepView(a.enemies[0], a.elapsedMs) : 0;
      cam.rotation.x = Math.max(-1.52, cam.rotation.x - dip * .40 - low * .6);
      cam.fov = 58 + 16 * dip + 16 * low;
      cam.updateProjectionMatrix();
    },
    pose(a, _fallAge, reduced, e = a.enemies[0]) {
      const s = state = e.revival!;
      const x = e.lanePosition ?? 0;
      root.position.set(x, 0, -a.corridor!.z - e.visualDistance);
      const target = e.tacticalAttack?.center ?? (e.contactMs ? e.contactSwing?.center : undefined);
      const yaw = Math.atan2((target ?? a.corridor!.x) - x, Math.max(.1, e.visualDistance));
      const turn = s.phase === 'risen' ? smooth((a.elapsedMs - s.since) / s.rule.riseMs) : 0;
      root.rotation.y = s.fallYaw === undefined ? yaw : T.MathUtils.lerp(s.fallYaw, yaw, turn);
      current = paperMotion(e, a.elapsedMs);
      chop.restore();
      sample(current);
      chop.apply(e, a.elapsedMs);
      // The source drop/split examples use the right eye. Drive the three
      // independent paper layers from the actual wound, including left hits.
      for (const f of faces) {
        f.blank.visible = !s.eye;
        f.tear.visible = !!s.torn;
        f.rim.visible = s.eye === f.eye;
        f.ivory.scale.setScalar(f.blank.visible ? 1 : .0001);
        f.fracture.scale.setScalar(f.tear.visible ? 1 : .0001);
        f.splinter.scale.setScalar(f.rim.visible ? 1 : .0001);
      }
      yellow = a.isEnemyInYellowWindow(e);
      glint.visible = yellow;
      glint.material.opacity = reduced ? .42 : .92;
      lamp.intensity = e.tacticalAttack?.height === 'low' ? (yellow ? .86 : .3) : 0;
      flash.intensity = e.hp > 0 ? e.hitFlash * (reduced ? .35 : 1.8) : 0;
      shadow.position.set(x, .013, root.position.z + .125);
      shadow.material.opacity = .91;
      refresh();
      palm.position.copy(toWorld(hand, 0, .058));
      palm.material.opacity = .91 * (1 - smooth((palm.position.y - .045) / .24));
      palm.position.y = .016;
      for (const leg of legs) {
        leg.ankle.getWorldPosition(leg.sole.position);
        leg.sole.material.opacity = .9 * (1 - smooth((leg.sole.position.y - .112) * 4));
        leg.sole.position.y = .016;
      }
    },
  };

  function poster(renderer: T.WebGLRenderer) {
    root.position.set(0, 0, -3.4);
    root.rotation.y = -.27;
    sample({ clip: 4, t: .84 });
    glint.visible = false;
    refresh();
    const lens = new T.PerspectiveCamera(46, 16 / 9, .03, 35);
    lens.position.set(-.08, 1.39, -2.03);
    lens.rotation.set(.021, 0, -.061);
    lens.setViewOffset(1600, 900, -322, 0, 1600, 900);
    renderer.setSize(1600, 900, false);
    renderer.clear();
    renderer.render(world, lens);
    return renderer.domElement.toDataURL('image/jpeg', .94);
  }

  function bind(player: GuardRig & { guardGap(point: T.Vector3): number }, equipped: () => boolean) {
    let clash: GuardContact | undefined;
    const mark = { x: 0, y: 0, gap: 0, depth: 0 };
    const project = (v: T.Vector3) => {
      v.project(camera);
      return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
    };
    return {
      stance() {}, aimPose() {}, pipeContact: player.pipeContact,
      animate(f: Frame, motion: Motion, impact?: Point) {
        const frame = guardFrame(f, motion, equipped());
        clash = frame.clash;
        player.animate(f, motion, frame.lift, clash, impact);
        const edge = glint.getWorldPosition(new T.Vector3());
        if (clash) mark.gap = player.guardGap(edge);
        mark.depth = -edge.clone().applyMatrix4(camera.matrixWorldInverse).z;
        projected = project(edge);
        mark.x = projected.x;
        mark.y = projected.y;
      },
      paintContact(c: CanvasRenderingContext2D, f: Frame) { paintClash(c, f, camera, clash, mark); },
      snapshot: () => ({
        phase: state?.phase, eye: state?.eye, torn: state?.torn ?? false, yellow, clip: current.clip,
        frame: 1 + current.t * clips.get(current.clip)!.duration * 24,
        eyes: faces.map(f => ({ side: f.eye, white: f.blank.visible, torn: f.rim.visible,
          ...project(toWorld(f.ivory)) })),
        hand: project(toWorld(hand)), edge: projected,
        void: project(toWorld(head, 0, .13)),
        clash: clash && { ...clash, ...mark },
      }),
    };
  }
  return { foe, bind, poster, dispose() { mixer.stopAllAction(); mixer.uncacheRoot(root); } };
}
