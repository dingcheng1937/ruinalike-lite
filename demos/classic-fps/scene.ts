import * as THREE from 'three';
import { cladding, crateFace, ground } from './surfaces.ts';
import type { Field } from './courses.ts';
import type { Point } from './motion.ts';

const steel = 0x36424d;
const signal = 0xff692b;

function buildField(scene: THREE.Scene, field: Field, zone: number, dynamic: boolean) {
  const rigs: THREE.Group[] = [];
  let parent: THREE.Object3D = scene;
  const { width, depth } = field;
  const height = 5;
  const unit = new THREE.BoxGeometry();
  const swatches = new Map<number, THREE.MeshLambertMaterial>();
  function solid(color: number) {
    if (!swatches.has(color)) swatches.set(color, new THREE.MeshLambertMaterial({ color }));
    return swatches.get(color)!;
  }
  function surface(map: THREE.Texture) {
    return new THREE.MeshLambertMaterial({ map });
  }
  function add(geometry: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) {
    const obj = new THREE.Mesh(geometry, mat);
    obj.position.set(x, y, z);
    obj.castShadow = obj.receiveShadow = true;
    parent.add(obj);
    return obj;
  }
  function block(x: number, y: number, z: number, w: number, h: number, d: number, mat: number | THREE.Material) {
    const obj = add(unit, typeof mat === 'number' ? solid(mat) : mat, x, y, z);
    obj.scale.set(w, h, d);
    return obj;
  }
  const floor = add(new THREE.PlaneGeometry(width, depth), surface(ground(
    dynamic ? { ...field, targets: [] } : field, zone,
  )), 0, 0, 0);
  floor.rotation.x = -Math.PI / 2;
  floor.castShadow = false;
  const end = surface(cladding(width, height, zone, field.title));
  const side = surface(cladding(depth, height, zone, field.title));
  const strip = new THREE.MeshBasicMaterial({ color: 0xfffbed });
  for (const sign of [-1, 1]) {
    const x = sign * width / 2, z = sign * depth / 2;
    const face = add(new THREE.PlaneGeometry(width, height), end, 0, height / 2, z);
    face.rotation.y = sign > 0 ? Math.PI : 0;
    const wall = add(new THREE.PlaneGeometry(depth, height), side, x, height / 2, 0);
    wall.rotation.y = -sign * Math.PI / 2;
    // Roof rails stay above the playable space; the walls themselves are flush.
    block(0, height, z, width + .6, .42, .66, steel);
    block(x, height, 0, .66, .42, depth, steel);
    block(0, height - .19, z - sign * .335, width, .055, .025, strip);
    block(x - sign * .335, height - .19, 0, .025, .055, depth, strip);
    block(x - sign * .4, height + .38, 0, .17, .18, depth, 0xafbbc1);
    for (let i = -1; i <= 1; i += 2) {
      block(x, height / 2, i * depth / 2, .2, height, .2, steel);
    }
  }
  for (let z = -depth / 2 + 1; z < depth / 2; z += 4) {
    block(0, height + .28, z, width + .4, .5, .21, steel);
    block(0, height + .58, z, width + .6, .1, .35, 0x98a5ab);
    for (const s of [-1, 1]) {
      const x = (width / 2 - .35) * s;
      block(x, height - .36, z, .24, 1.8, .25, steel).rotation.z = s * .75;
    }
  }
  if (field.crates.length) {
    const crate = surface(crateFace());
    for (const { x, z, w, d } of field.crates) block(x, 1, -z, w, 2, d, crate);
  }
  // Double-sided training silhouettes. The base shows the collision footprint.
  if (field.targets.length) {
    const head = new THREE.SphereGeometry(.14, 16, 12);
    const bull = new THREE.CylinderGeometry(1, 1, .01, 32);
    const base = new THREE.CylinderGeometry(.3, .31, .06, 32);
    const torso = new THREE.CylinderGeometry(.24, .16, .67, 8);
    for (const t of field.targets) {
      const rig = new THREE.Group();
      rig.position.set(t.x, 0, -t.z);
      scene.add(rig);
      rigs.push(rig);
      parent = rig;
      const x = 0, z = 0;
      add(base, solid(steel), x, .03, z);
      add(head, solid(0x3a4852), x, 1.675, z).scale.y = 1.12;
      block(x, 1.5, z, .15, .16, .14, steel);
      add(torso, solid(0x35424e), x, 1.145, z).scale.z = .66;
      for (const s of [-1, 1]) {
        block(x + s * .105, .45, z, .142, .82, .17, steel).rotation.z = s * .075;
        block(x + s * .245, 1.13, z, .096, .56, .15, steel).rotation.z = s * .08;
        block(x + s * .13, .103, z + s * .03, .16, .09, .24, steel);
        block(x + s * .226, 1.35, z, .108, .1, .16, signal);
        for (const [j, r] of [.16, .118, .084, .049].entries()) {
          const disk = add(bull, solid(j % 2 ? signal : 0xfffbec), x, 1.315, z + s * (.16 + .009 * j));
          disk.rotation.x = Math.PI / 2;
          disk.scale.set(r, 1, r);
        }
      }
    }
  }
  return rigs;
}

export function createView(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('webgl2', { antialias: true }) ?? canvas.getContext('webgl', { antialias: true });
  if (!context) return null;
  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: false });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const camera = new THREE.PerspectiveCamera(58, 1, .025, 90);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xd7e9f4);
  scene.fog = new THREE.FogExp2(0xdce6e9, .014);
  const sun = new THREE.DirectionalLight(0xfff4df, .61);
  sun.position.set(-9, 16, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -20, right: 20, bottom: -20, top: 20, near: .1, far: 48 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = .014;
  sun.shadow.bias = -.00018;
  const sky = new THREE.HemisphereLight(0xe1edff, 0xf2eddf, .7);
  const rigs: THREE.Group[] = [];
  function load(field: Field, zone: number, dynamic = false) {
    const resources = new Set<THREE.Texture | THREE.Material | THREE.BufferGeometry>();
    scene.traverse(obj => {
      if (obj instanceof THREE.Mesh) {
        resources.add(obj.geometry);
        resources.add(obj.material);
        if (obj.material.map) resources.add(obj.material.map);
      }
    });
    resources.forEach(res => res.dispose());
    scene.clear();
    scene.add(sky, sun);
    rigs.length = 0;
    rigs.push(...buildField(scene, field, zone, dynamic));
    renderer.shadowMap.autoUpdate = dynamic;
    renderer.shadowMap.needsUpdate = true;
  }
  function resize() {
    camera.aspect = canvas.clientWidth / canvas.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  }
  function draw(p: Point, yaw: number, pitch: number) {
    camera.position.set(p.x, 1.56, -p.z);
    camera.rotation.set(pitch, -yaw, 0, 'YXZ');
    renderer.render(scene, camera);
  }
  resize();
  return { load, resize, draw, rigs, renderer, camera, scene };
}
