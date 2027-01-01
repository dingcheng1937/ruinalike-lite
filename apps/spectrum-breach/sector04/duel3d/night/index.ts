import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { DuelScene } from '../../../../../packages/modules/depth-combat/components/fps/fps-stage-helpers';
import { sectorRoom } from '../../encounters';
import { handMotion } from '../../hand-motion';
import { animateAxeman } from '../axeman';
import { bindEngagement } from '../engagement';
import { bright, wash } from '../models';
import { createStage } from '../scene';
import { lighting } from './lighting';
import { operatorRig } from './operator';
import { rescueStance } from './stance';
import { portrait } from './portrait';
import './briefing.css';
import modelUrl from './night-shift.glb?url';

import { nightHud as statusHud } from './status';
import { withReview } from './review';
export { default as NightReview } from './NightReview.vue';
import { paperRoom } from './scavenger';
export { scavengerEncounter, mutationModes } from './scavenger';
export const nightHud = (blind: boolean) => withReview(statusHud(blind));

export type Nodes = (name: string) => T.Object3D;

function opponent(node: Nodes, scene: T.Scene) {
  const root = node('Breaker');
  scene.add(root);
  const hips = node('Pelvis'), body = node('Thorax'), head = node('Mask');
  const arms = ['R', 'L'].map(s => ({
    upper: node('Bicep_' + s), elbow: node('Gauntlet_' + s), glove: node('Fist_' + s),
  }));
  const legs = ['R', 'L'].map((s, i) => ({
    thigh: node('Trouser_' + s), shin: node('Greave_' + s), ankle: node('Lug_' + s),
    side: i ? 1 : -1, sole: wash(scene, 0x010009, .52, .75),
  }));
  const blade = node('Fireaxe');
  // Imported node names remain stable for editing. Inherit the nearest zone
  // from the articulated hierarchy. The haft itself is not a wrist hit.
  hips.userData.zone = 'legs';
  body.userData.zone = 'body';
  head.userData.zone = 'head';
  arms[0].elbow.userData.zone = 'hand';
  blade.userData.zone = 'weapon';
  const edge = bright(blade, 0xd8e3dc, 0, .521, .224, .019, .17, .018);
  edge.rotation.x = .053;
  const brace = bright(arms[1].elbow, 0x7bddf9, 0, -.15, .112, .1, .015, .008);
  const glint = wash(blade, 0xffaa24, .69, .69, true);
  glint.position.set(0, .53, .237);
  glint.material.side = T.DoubleSide;
  const eyes = wash(head, 0xff2109, .46, .197, true);
  eyes.position.set(0, .127, .225);
  eyes.rotation.x = 0;
  eyes.material.opacity = .42;
  const flash = new T.PointLight(0xff4112, 0, 1.2);
  flash.position.set(0, .46, .57);
  body.add(flash);
  return animateAxeman({
    root, hips, body, head, arms, legs, brace, eyes, glint, flash, axe: { a: blade, edge },
    shadow: wash(scene, 0x020008, 1.95, 1.36),
  });
}

function lookup(asset: T.Object3D): Nodes {
  // Mount by pivot, never by array index. Fail closed on an incomplete re-export.
  const parts = new Map<string, T.Object3D>();
  asset.traverse(o => parts.set(o.name, o));
  return name => {
    const found = parts.get(name);
    if (!found) throw new Error('Night Shift GLB missing ' + name);
    return found;
  };
}

// Clone the articulated pivots before adding lights and contact effects. Share
// geometry and the atlas, but give the thrower a cool jacket and helmet.
function secondRig(root: T.Object3D) {
  const copy = root.clone();
  const paint = new Map<T.MeshPhongMaterial, T.MeshPhongMaterial>();
  copy.traverse(o => {
    if (!(o instanceof T.Mesh) || !(o.material instanceof T.MeshPhongMaterial)) return;
    const original = o.material;
    if (!paint.has(original)) {
      const cool = original.clone();
      cool.onBeforeCompile = original.onBeforeCompile;
      cool.color.setRGB(.38, 1.14, 1.46);
      cool.emissive.setRGB(.002, .038, .055);
      paint.set(original, cool);
    }
    o.material = paint.get(original);
  });
  return lookup(copy);
}

export async function loadNightShift(lost: () => void, poster: (url: string) => void, pair = false, paper = false): Promise<DuelScene> {
  const [{ scene: asset }, extra] = await Promise.all([
    new GLTFLoader().loadAsync(modelUrl),
    paper ? import('./paper').then(async m => ({ mount: m.mountPaper, glb: await m.loadPaper() })) : undefined,
  ]);
  const node = lookup(asset);
  return createStage(lost, true, (scene, arms, camera, firstPerson, renderer) => {
    const layout = paper ? paperRoom : sectorRoom;
    const freight = node('Freight');
    const lengthScale = (layout.forwardWall - layout.backwardLimit) / (sectorRoom.forwardWall - sectorRoom.backwardLimit);
    if (paper) {
      freight.scale.z = lengthScale;
      freight.position.z = sectorRoom.backwardLimit * (lengthScale - 1);
    }
    const room = lighting(renderer, asset, scene, arms, layout, lengthScale);
    scene.add(freight, camera);
    const covers = sectorRoom.covers.map(b => {
      const crate = node('Container_' + b.bay);
      crate.position.set(b.x, 0, -b.z);
      scene.add(crate);
      return { b, crate };
    });
    const partner = pair && secondRig(node('Breaker'));
    const puppet = extra?.mount(extra.glb, scene, camera);
    const original = puppet ? undefined : opponent(node, scene);
    const foe = puppet?.foe ?? original!;
    poster(puppet ? puppet.poster(renderer) : portrait(scene, renderer, original!));
    const second = partner ? opponent(partner, scene) : undefined;
    const operator = operatorRig(node, arms, camera, firstPerson, foe, second);
    function bind(rig: ReturnType<typeof opponent>, slot: number) {
      const exchange = bindEngagement(rig, camera, operator, () => node('Blade').visible, .012, slot);
      exchange.stance = rescueStance(rig, exchange.stance, slot);
      return exchange;
    }
    return {
      covers, foe, hands: { pose: f => handMotion(f.engine) },
      exchange: puppet ? puppet.bind(operator, () => node('Blade').visible) : bind(original!, 0),
      partner: second && { foe: second, exchange: bind(second, 1) },
      depth: () => operator.blocking,
      paired: {
        before(f) { room.update(f); },
        after: operator.effects,
        muzzle: operator.muzzle,
        dispose() { puppet?.dispose(); room.dispose(); },
        snapshot: operator.snapshot,
      },
    };
  });
}
