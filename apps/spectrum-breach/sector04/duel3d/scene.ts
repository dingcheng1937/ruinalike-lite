import * as T from 'three';
import { CORRIDOR_CAMERA_SPEC } from '../../../../packages/combat-space/tactical-projection';
import type { DuelFrame } from '../../../../packages/modules/depth-combat/components/fps/duel-impact';
import { hitTestWorldAll, type DuelScene } from '../../../../packages/modules/depth-combat/components/fps/fps-stage-helpers';
import { FALL_SECONDS } from '../../../../packages/modules/depth-combat/components/fps/enemy-motion';
import type { ArenaEnemy, FpsArenaEngine } from '../../../../packages/modules/depth-combat/engine/fps-arena-engine';
import type { Part } from '../../../../packages/modules/depth-combat/engine/track';
import type { EyeSide } from '../../../../packages/modules/depth-combat/engine/enemy-revival';
import { worldToScreen, type FpsCamera, type FpsViewport } from '../../../../packages/modules/depth-combat/engine/fps-ballistics';
import { shapes } from './models';
import { freightHall } from './room';
import { axeman } from './axeman';
import { playerRig } from './hands';
import type { createEngagement } from './engagement';

const radians = Math.PI / 180;
const center = new T.Vector2();
const vertical = CORRIDOR_CAMERA_SPEC.fovDeg;

export function createDuelScene(sheet: HTMLImageElement, lost: () => void, engage?: typeof createEngagement): DuelScene {
  return createStage(lost, !!engage, (scene, arms, camera, firstPerson) => {
    const s = shapes();
    const covers = freightHall(scene, s, sheet);
    const foe = axeman(scene, s, !!engage);
    const hands = playerRig(arms, s, !!engage);
    const exchange = engage?.(foe, hands, camera, firstPerson);
    s.finish();
    return { covers, foe, hands, exchange, depth: () => !!exchange && hands.pipe.visible };
  });
}

type Frame = Parameters<DuelScene['draw']>[1];
type Fighter = ReturnType<typeof axeman>;
export type SceneActor = Pick<Fighter, 'root' | 'pose' | 'shadow' | 'legs' | 'head' | 'body' | 'right' | 'leg' | 'hand'> & {
  brace: T.Object3D;
  points?(part: Part): { v: T.Vector3; eye?: EyeSide }[];
  frame?(a: FpsArenaEngine, camera: T.PerspectiveCamera): void;
};
type Exchange = Omit<ReturnType<typeof createEngagement>, 'snapshot'> & { snapshot(): unknown };
interface Stage {
  covers: { crate: T.Object3D; b: ReturnType<typeof freightHall>[number]['b'] }[];
  foe: SceneActor;
  hands: Pick<ReturnType<typeof playerRig>, 'pose'>;
  exchange?: Exchange;
  partner?: Pick<Stage, 'foe' | 'exchange'>;
  depth(): boolean;
  paired?: {
    before(f: Frame): void;
    after(c: CanvasRenderingContext2D, f: Frame): void;
    muzzle(): { x: number; y: number };
    dispose(): void;
    snapshot(): unknown;
  };
}

export function createStage(lost: () => void, articulated: boolean, mount: (
  world: T.Scene, arms: T.Scene, camera: T.PerspectiveCamera, firstPerson: T.PerspectiveCamera,
  renderer: T.WebGLRenderer,
) => Stage): DuelScene {
  const renderer = new T.WebGLRenderer({ antialias: articulated, alpha: false });
  const canvas = renderer.domElement;
  canvas.addEventListener('webglcontextlost', lost);
  renderer.autoClear = false;
  const scene = new T.Scene(),
    arms = new T.Scene();
  const camera = new T.PerspectiveCamera(vertical, 16 / 9, 0.035, 35);
  const firstPerson = articulated ? camera.clone() : new T.PerspectiveCamera(vertical, 16 / 9, 0.025, 4);
  let stage: Stage;
  try { stage = mount(scene, arms, camera, firstPerson, renderer); }
  catch (error) {
    canvas.removeEventListener('webglcontextlost', lost);
    renderer.dispose();
    renderer.forceContextLoss();
    throw error;
  }
  const { foe, hands, exchange, covers, paired } = stage;
  // a.enemies is in spawn order. Only livingEnemies sorts by distance.
  const rigs = stage.partner ? [stage, stage.partner] : [stage];
  const owners = new Map<T.Object3D, ArenaEnemy>();
  let front = rigs[0];
  let viewport: FpsViewport | undefined;
  let bank: Frame['spriteBank'] | undefined;
  const ray = new T.Raycaster();
  const targets: T.Object3D[] = [];
  let pose = 'ready',
    reduced = false;
  let lastPoint: T.Vector3 | undefined;
  let lastEnemy: ArenaEnemy | undefined;
  let part: Part | undefined;
  let eye: EyeSide | undefined;
  let bay: number | undefined;
  let draws = 0;

  // A slow readback on software WebGL can exceed the shared clock's 50 ms
  // frame cap. Adapt only the offscreen image; the HUD, projection and
  // simulation always use the original viewport. Ignore menu pauses.
  const widths = paired ? [1024, 800, 640, 512] : [1280, 960, 640, 512];
  let tier = 0,
    previous = 0,
    slow = 0,
    fast = 0;
  function sizeForFrame(width: number, height: number) {
    const now = performance.now();
    const dt = now - previous;
    previous = now;
    slow = dt > 30 && dt < 300 ? slow + 1 : 0;
    fast = dt > 0 && dt < 19 ? fast + 1 : 0;
    if (slow >= 6 && tier < widths.length - 1) {
      tier += dt > 60 && tier === 0 ? 2 : 1;
      slow = 0;
    } else if (fast >= 150 && tier > 0) {
      tier--;
      fast = 0;
    }
    const w = Math.min(width, widths[tier]);
    const h = Math.round((height * w) / width);
    if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false);
  }

  function projection(vp: FpsViewport, cam: FpsCamera) {
    const { width, height, baseScale } = vp;
    camera.aspect = firstPerson.aspect = width / height;
    camera.zoom = (cam.zoom * baseScale * 720) / height;
    firstPerson.zoom = exchange ? camera.zoom : (baseScale * 720) / height;
    if (paired) {
      // Preserve sight drift in the same projection as the original firing camera.
      const scale = baseScale * cam.zoom;
      camera.setViewOffset(width, height, (cam.camX - vp.worldW / 2) * scale - cam.shakeX,
        (cam.camY - vp.worldH / 2) * scale - cam.shakeY, width, height);
    } else camera.updateProjectionMatrix();
    firstPerson.updateProjectionMatrix();
  }

  // Corridor coordinates advance toward +Z, Three cameras look down -Z.
  // Resample the rig on the simulation tick too, before the next animation frame.
  function sync(a: FpsArenaEngine, falls?: Frame['fallAge'], hit?: DuelFrame) {
    const p = a.corridor!;
    camera.position.set(p.x, CORRIDOR_CAMERA_SPEC.eyeY - 0.47 * (a.tactical?.crouchProgress ?? 0), -p.z);
    camera.rotation.set(p.pitch * radians, -p.yaw * radians, 0, 'YXZ');
    foe.frame?.(a, camera);
    camera.updateMatrixWorld();
    targets.length = 0;
    // A gun can select the visible geometry. Keep its target identical
    // across motion settings, damp only the camera, effects and viewmodel.
    const still = reduced && !paired;
    for (const [slot, rig] of rigs.entries()) {
      const enemy = a.enemies[slot];
      const model = rig.foe;
      owners.set(model.root, enemy);
      const age = falls?.get(enemy.uid);
      const visible = !stage.partner || enemy.hp > 0 || a.interaction?.foe === enemy ||
        (age !== undefined && age < FALL_SECONDS);
      model.root.visible = model.shadow.visible = visible;
      for (const leg of model.legs) leg.sole.visible = visible;
      if (!visible) continue;
      model.pose(a, age ?? 0, model.frame ? reduced : still, enemy);
      rig.exchange?.stance(a, still, hit?.uid === enemy.uid ? hit : undefined);
      model.root.updateMatrixWorld(true);
      if (enemy.hp > 0) targets.push(model.root);
    }
    for (const { crate, b } of covers) {
      crate.visible = p.solid(b);
      if (crate.visible) {
        crate.updateMatrixWorld();
        targets.push(crate);
      }
    }
  }

  function surface(cursor: T.Vector2) {
    ray.setFromCamera(cursor, camera);
    for (const hit of ray.intersectObjects(targets, true)) {
      if (!hit.object.visible || !(hit.object instanceof T.Mesh) || hit.object.material.transparent) continue;
      let node: T.Object3D | null = hit.object, part: Part | undefined;
      while (node) {
        if (!node.visible) break;
        const cover = covers.find((item) => item.crate === node);
        if (cover) return { bay: cover.b.bay };
        const enemy = owners.get(node);
        if (enemy && part) {
          // A disabled throwing arm can no longer be focused or broken again.
          if (paired && part === 'hand' && !enemy.spec.parts.includes('hand')) part = 'body';
          const eye = hit.object.userData.eye as EyeSide | undefined;
          return { enemy, part, point: hit.point, eye };
        }
        const zone = paired ? node.userData.faceZone?.(hit.face) ?? node.userData.zone : node.name;
        if (zone === 'weapon') break;
        if (zone && !part) part = zone as Part;
        node = node.parent;
      }
    }
  }
  function sample() {
    const hit = surface(center);
    part = hit?.part;
    eye = hit?.eye;
    bay = hit?.bay;
    lastPoint = hit?.point;
    lastEnemy = hit?.enemy;
    if (hit?.part) {
      // Legacy decal coordinates are unused in this view. Only the engine
      // decides whether the selected surface is in range or obstructed.
      return { hit: { enemyUid: hit.enemy.uid, part: hit.part, wx: 640, wy: 360, lx: 80, ly: 150 } };
    }
    return { bay };
  }

  function aim(a: FpsArenaEngine, vp?: FpsViewport, cam?: FpsCamera) {
    if (paired && vp && cam) projection(vp, cam);
    sync(a);
    if (paired) for (const rig of rigs) {
      rig.exchange?.aimPose(a);
      rig.foe.root.updateMatrixWorld(true);
    }
  }

  function anchor(foe: Stage['foe'], zone: Part, side = 0) {
    const custom = foe.points?.(zone)[side];
    if (custom) return custom.v;
    const v = new T.Vector3();
    if (zone === 'legs') {
      const leg = foe.legs[side];
      if (paired) return leg.shin.localToWorld(v.set(0, .06, .082));
      return leg.thigh.localToWorld(v.set(0, -.21, 0));
    }
    if (zone === 'hand') return foe.hand.localToWorld(v.set(0, 0, 0));
    if (zone === 'head') return foe.head.localToWorld(v.set(0, .13, 0));
    return foe.body.localToWorld(v.set(0, .35, 0));
  }

  // As with sprite masks, a focus point is eligible only if the nearest
  // visible surface is the intended part. Repeat after steering the camera.
  function visiblePart(foe: Stage['foe'], zone: Part, vp: FpsViewport) {
    const enemy = owners.get(foe.root);
    if (!enemy || enemy.hp <= 0 || !enemy.spec.parts.includes(zone)) return;
    const points = foe.points?.(zone) ?? [{ v: anchor(foe, zone) }];
    if (!foe.points && zone === 'legs') {
      points.push({ v: anchor(foe, zone, 1) });
      for (const leg of foe.legs) points.push({ v: leg.thigh.localToWorld(new T.Vector3(0, -.16, .04)) });
    } else if (!foe.points && zone === 'hand') {
      points.push({ v: foe.right.elbow.localToWorld(new T.Vector3(0, -.22, .04)) });
    }
    for (const { v, eye } of points) {
      v.project(camera);
      if (v.z < -1 || v.z > 1 || Math.abs(v.x) > .995 || Math.abs(v.y) > .995) continue;
      const hit = surface(new T.Vector2(v.x, v.y));
      if (hit?.enemy === enemy && hit.part === zone && (!eye || hit.eye === eye))
        return { x: (1 + v.x) * vp.width / 2, y: (1 - v.y) * vp.height / 2, ...(eye && { eye }) };
    }
  }

  const sight: DuelScene['sight'] = paired ? (a, vp, cam) => {
    aim(a, vp, cam);
    return {
      trace(x, y, pierce) {
        // The shared pass draws flying axes over the scene. Use its exact
        // interception radius and occlusion, never a sprite's enemy pick.
        if (bank && a.incomingAxes.length) {
          const { axe } = hitTestWorldAll(a, bank, x, y, pierce, true, false);
          if (axe) return { hits: [], axe };
        }
        const pt = worldToScreen(x, y, vp, cam);
        const hit = surface(new T.Vector2(2 * pt.x / vp.width - 1, 1 - 2 * pt.y / vp.height));
        if (!hit?.part) return { hits: [], bay: hit?.bay };
        return { hits: [{ layout: { enemy: hit.enemy }, part: hit.part, lx: 80, ly: 150,
          ...(hit.eye && { eye: hit.eye }) }] };
      },
      visible(uid, zone) {
        const rig = rigs.find(r => owners.get(r.foe.root)?.uid === uid);
        return rig && visiblePart(rig.foe, zone, vp);
      },
    };
  } : undefined;

  return {
    sight,
    muzzle: paired?.muzzle,
    draw(c, f, impact) {
      const a = f.engine;
      reduced = !!f.reducedMotion;
      const w = c.canvas.width,
        h = c.canvas.height;
      if (!w || !h || !a.corridor || !a.enemies[0]) return;
      viewport = f.viewport;
      bank = f.spriteBank;
      if (a.incomingAxes.length && f.drillView) {
        // Refresh the shared flight mask for the current pose. The opaque
        // WebGL pass below covers the corridor background completely.
        c.save();
        f.drillView.draw(c, a.corridor, a.tactical?.crouchProgress ?? 0, f.viewport, f.cam);
        c.restore();
      }
      sizeForFrame(w, h);
      projection(f.viewport, f.cam);
      sync(a, f.fallAge, f.duelImpact?.frame);
      const motion = hands.pose(f);
      pose = motion.kind;
      if (stage.partner) {
        // Only one exchange drives the player's hands. A flying axe
        // never moves the other fighter's blade into a parry.
        const melee = a.livingEnemies.filter(e => !e.spec.ranged && !(e.contactMs && e.contactSwing?.windupKind === 'axe'));
        const owner = a.interaction?.foe ?? melee.find(e => e.contactMs || e.parriedMs) ??
          melee.find(e => e.chargeMs) ?? melee[0] ?? a.livingEnemies[0];
        front = rigs.find(r => owners.get(r.foe.root) === owner) ?? rigs[0];
        for (const r of rigs) if (r !== front) r.exchange?.aimPose(a);
      }
      front.exchange?.animate(f, motion, impact);
      paired?.before(f);
      if (stage.partner) for (const r of rigs) r.foe.root.updateMatrixWorld(true);
      const hovered = sample();
      renderer.clear();
      renderer.render(scene, camera);
      // P0's pipe and the opponent share one depth buffer and projection.
      if (!stage.depth()) renderer.clearDepth();
      renderer.render(arms, firstPerson);
      c.drawImage(canvas, 0, 0, f.width, f.height);
      paired?.after(c, f);
      front.exchange?.paintContact(c, f);
      const vignette = c.createRadialGradient(
        f.width / 2,
        f.height / 2,
        f.height * 0.19,
        f.width / 2,
        f.height / 2,
        Math.hypot(f.width, f.height) * 0.52,
      );
      vignette.addColorStop(0, 'rgba(0,9,14,0)');
      vignette.addColorStop(1, 'rgba(0,7,12,.53)');
      c.save();
      c.fillStyle = vignette;
      c.fillRect(0, 0, f.width, f.height);
      c.restore();
      draws++;
      if (!hovered.hit) return;
      const enemy = lastEnemy!;
      const target = rigs.find(r => owners.get(r.foe.root) === enemy)!;
      const head = (target.foe.points?.('head')[0]?.v ??
        target.foe.head.localToWorld(new T.Vector3(0, 0.15, 0))).project(camera);
      return {
        enemy,
        part: hovered.hit.part,
        ...(eye && { eye }),
        partScreenPos: { x: f.width / 2, y: f.height / 2 },
        headScreenPos: { x: ((1 + head.x) * f.width) / 2, y: ((1 - head.y) * f.height) / 2 },
        executable: !!(enemy.downMs || enemy.stunMs || enemy.proneMs || a.getExecutionTarget() === enemy),
      };
    },
    pick(a, vp, cam) {
      aim(a, vp, cam);
      return sample();
    },
    partAt(x, y) {
      return surface(new T.Vector2(2 * x - 1, 1 - 2 * y))?.part ?? null;
    },
    partPoint(zone) {
      const pt = anchor(foe, zone).project(camera);
      return { x: (1 + pt.x) / 2, y: (1 - pt.y) / 2 };
    },
    contact(a, event) {
      const index = Math.max(0, a.enemies.findIndex(e => e.uid === event.enemyUid));
      const { foe, exchange } = rigs[index];
      const target = event.part ?? a.enemies[index].recentHitPart;
      const anchor =
        event.duelHit?.defense === 'block'
          ? foe.brace
          : target === 'head'
            ? foe.head
            : target === 'legs'
              ? foe.leg
              : target === 'hand'
                ? foe.hand
                : foe.body;
      const hit = exchange?.pipeContact?.(a, event) ?? (
        a.preciseStab && lastPoint && lastEnemy === a.enemies[index]
          ? lastPoint
          : anchor.localToWorld(new T.Vector3(0, anchor === foe.body ? 0.42 : anchor === foe.head ? 0.13 : 0, 0.09)));
      return { x: hit.x, y: hit.y, z: -hit.z, labelSide: hit.x > a.corridor!.x ? 1 : -1 };
    },
    snapshot() {
      return {
        renderer: 'three',
        resolution: [canvas.width, canvas.height],
        draws,
        pose,
        part,
        ...(eye && { eye }),
        bay,
        covers: covers.filter(({ crate }) => crate.visible).length,
        exchange: front.exchange?.snapshot(),
        ...(stage.partner && {
          targetUid: lastEnemy?.uid,
          actors: rigs.map(({ foe }) => {
            const enemy = owners.get(foe.root);
            const points: Partial<Record<Part, { x: number; y: number }>> = {};
            if (viewport && enemy) for (const part of enemy.spec.parts) {
              points[part] = visiblePart(foe, part, viewport);
            }
            return { uid: enemy?.uid, visible: foe.root.visible, points };
          }),
        }),
        paired: paired?.snapshot(),
        position: foe.root.position.toArray(),
        camera: camera.position.toArray(),
      };
    },
    dispose() {
      paired?.dispose();
      canvas.removeEventListener('webglcontextlost', lost);
      const materials = new Set<T.Material>();
      for (const root of [scene, arms])
        root.traverse((obj) => {
          if (obj instanceof T.Mesh) {
            obj.geometry.dispose();
            if (obj instanceof T.SkinnedMesh) obj.skeleton.boneTexture?.dispose();
            materials.add(obj.material);
          }
        });
      for (const mat of materials) {
        if (mat instanceof T.MeshPhongMaterial || mat instanceof T.MeshBasicMaterial) mat.map?.dispose();
        mat.dispose();
      }
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
