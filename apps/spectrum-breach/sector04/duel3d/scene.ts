import * as T from 'three';
import { CORRIDOR_CAMERA_SPEC } from '../../../../packages/combat-space/tactical-projection';
import type { DuelFrame } from '../../../../packages/modules/depth-combat/components/fps/duel-impact';
import type { DuelScene } from '../../../../packages/modules/depth-combat/components/fps/fps-stage-helpers';
import type { FpsArenaEngine } from '../../../../packages/modules/depth-combat/engine/fps-arena-engine';
import type { Part } from '../../../../packages/modules/depth-combat/engine/track';
import { shapes } from './models';
import { freightHall } from './room';
import { axeman } from './axeman';
import { playerRig } from './hands';
import type { createEngagement } from './engagement';

const radians = Math.PI / 180;
const center = new T.Vector2();
const vertical = CORRIDOR_CAMERA_SPEC.fovDeg;

export function createDuelScene(sheet: HTMLImageElement, lost: () => void, engage?: typeof createEngagement): DuelScene {
  const renderer = new T.WebGLRenderer({ antialias: !!engage, alpha: false });
  const canvas = renderer.domElement;
  canvas.addEventListener('webglcontextlost', lost);
  renderer.autoClear = false;
  const scene = new T.Scene(),
    arms = new T.Scene();
  const camera = new T.PerspectiveCamera(vertical, 16 / 9, 0.035, 35);
  const firstPerson = engage ? camera.clone() : new T.PerspectiveCamera(vertical, 16 / 9, 0.025, 4);
  const s = shapes();
  const covers = freightHall(scene, s, sheet);
  const foe = axeman(scene, s, !!engage);
  const hands = playerRig(arms, s, !!engage);
  const exchange = engage?.(foe, hands, camera, firstPerson);
  s.finish();
  const ray = new T.Raycaster();
  const targets: T.Object3D[] = [];
  let pose = 'ready',
    reduced = false;
  let lastPoint: T.Vector3 | undefined;
  let part: Part | undefined;
  let bay: number | undefined;
  let draws = 0;

  // A slow readback on software WebGL can exceed the shared clock's 50 ms
  // frame cap. Adapt only the offscreen image; the HUD, projection and
  // simulation always use the original viewport. Ignore menu pauses.
  const widths = [1280, 960, 640, 512];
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

  // Corridor coordinates advance toward +Z, Three cameras look down -Z.
  // Resample the rig on the simulation tick too, before the next animation frame.
  function sync(a: FpsArenaEngine, fall = 0, hit?: DuelFrame) {
    const p = a.corridor!;
    camera.position.set(p.x, CORRIDOR_CAMERA_SPEC.eyeY - 0.47 * (a.tactical?.crouchProgress ?? 0), -p.z);
    camera.rotation.set(p.pitch * radians, -p.yaw * radians, 0, 'YXZ');
    camera.updateMatrixWorld();
    targets.length = 0;
    foe.pose(a, fall, reduced);
    exchange?.stance(a, reduced, hit);
    foe.root.updateMatrixWorld(true);
    if (a.enemies[0].hp > 0) targets.push(foe.root);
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
      let node: T.Object3D | null = hit.object;
      while (node) {
        const cover = covers.find((item) => item.crate === node);
        if (cover) return { bay: cover.b.bay };
        if (node.name === 'weapon') break;
        if (node.name) return { part: node.name as Part, point: hit.point };
        node = node.parent;
      }
    }
  }
  function sample(a: FpsArenaEngine) {
    const hit = surface(center);
    part = hit?.part;
    bay = hit?.bay;
    lastPoint = hit?.point;
    if (hit?.part) {
      // Legacy decal coordinates are unused in this view. Only the engine
      // decides whether the selected surface is in range or obstructed.
      return { hit: { enemyUid: a.enemies[0].uid, part: hit.part, wx: 640, wy: 360, lx: 80, ly: 150 } };
    }
    return { bay };
  }

  return {
    draw(c, f, impact) {
      const a = f.engine;
      reduced = !!f.reducedMotion;
      const w = c.canvas.width,
        h = c.canvas.height;
      if (!w || !h || !a.corridor || !a.enemies[0]) return;
      sizeForFrame(w, h);
      camera.aspect = firstPerson.aspect = f.width / f.height;
      camera.zoom = (f.cam.zoom * f.baseScale * 720) / f.height;
      firstPerson.zoom = exchange ? camera.zoom : (f.baseScale * 720) / f.height;
      camera.updateProjectionMatrix();
      firstPerson.updateProjectionMatrix();
      sync(a, f.fallAge?.get(a.enemies[0].uid), f.duelImpact?.frame);
      const motion = hands.pose(f);
      pose = motion.kind;
      exchange?.animate(f, motion, impact);
      const hovered = sample(a);
      renderer.clear();
      renderer.render(scene, camera);
      // P0's pipe and the opponent share one depth buffer and projection.
      if (!exchange || !hands.pipe.visible) renderer.clearDepth();
      renderer.render(arms, firstPerson);
      c.drawImage(canvas, 0, 0, f.width, f.height);
      exchange?.paintContact(c, f);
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
      const enemy = a.enemies[0];
      const head = foe.head.localToWorld(new T.Vector3(0, 0.15, 0)).project(camera);
      return {
        enemy,
        part: hovered.hit.part,
        partScreenPos: { x: f.width / 2, y: f.height / 2 },
        headScreenPos: { x: ((1 + head.x) * f.width) / 2, y: ((1 - head.y) * f.height) / 2 },
        executable: !!(enemy.downMs || enemy.stunMs || enemy.proneMs || a.getExecutionTarget()),
      };
    },
    pick(a) {
      sync(a);
      return sample(a);
    },
    partAt(x, y) {
      return surface(new T.Vector2(2 * x - 1, 1 - 2 * y))?.part ?? null;
    },
    partPoint(zone) {
      const [joint, y] =
        zone === 'legs'
          ? ([foe.leg, -0.21] as const)
          : zone === 'hand'
            ? ([foe.hand, 0] as const)
            : zone === 'head'
              ? ([foe.head, 0.13] as const)
              : ([foe.body, 0.35] as const);
      const pt = joint.localToWorld(new T.Vector3(0, y, 0)).project(camera);
      return { x: (1 + pt.x) / 2, y: (1 - pt.y) / 2 };
    },
    contact(a, event) {
      const target = event.part ?? a.enemies[0].recentHitPart;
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
      const hit = exchange?.pipeContact(a, event) ?? (
        a.preciseStab && lastPoint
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
        bay,
        covers: covers.filter(({ crate }) => crate.visible).length,
        exchange: exchange?.snapshot(),
        position: foe.root.position.toArray(),
        camera: camera.position.toArray(),
      };
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', lost);
      const materials = new Set<T.Material>();
      for (const root of [scene, arms])
        root.traverse((obj) => {
          if (obj instanceof T.Mesh) {
            obj.geometry.dispose();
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
