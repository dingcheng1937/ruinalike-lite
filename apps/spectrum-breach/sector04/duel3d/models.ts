import * as T from 'three';
import { BufferGeometryUtils } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const clamp = (x: number) => Math.min(1, Math.max(0, x));
export function smooth(x: number) {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
}

export function group(parent: T.Object3D, x = 0, y = 0, z = 0) {
  const joint = new T.Group();
  parent.add(joint);
  joint.position.set(x, y, z);
  return joint;
}

// Batch rigid pieces per joint. The animated hierarchy and raycast meshes are identical.
export function shapes() {
  // Repeatable wear on the painted metal, leather and fabric. No gameplay RNG.
  const map = canvasMap(256, (c) => {
    let seed = 41;
    const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    c.fillStyle = '#f0eeeb';
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#291d1640';
    for (let i = 0; i < 2400; i++) c.fillRect(rand() * 256, rand() * 256, rand() * 2 + 0.4, rand() * 3 + 0.6);
    for (let i = 0; i < 120; i++) {
      c.fillStyle = '#30181043';
      c.fillRect(rand() * 256, rand() * 256, rand() * 13, 0.95);
    }
  });
  const paint = new T.MeshPhongMaterial({
    map,
    vertexColors: true,
    flatShading: true,
    shininess: 18,
    specular: 0x252627,
  });
  const batches = new Map<T.Object3D, T.BufferGeometry[]>();
  function part(
    parent: T.Object3D,
    shape: T.BufferGeometry,
    color: number,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
  ) {
    const geo = shape.index ? shape.toNonIndexed() : shape;
    if (geo !== shape) shape.dispose();
    geo.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(rx, ry, rz))).translate(x, y, z);
    const colors = new Float32Array(geo.attributes.position.count * 3);
    const tint = new T.Color(color);
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
    geo.setAttribute('color', new T.BufferAttribute(colors, 3));
    if (!batches.has(parent)) batches.set(parent, []);
    batches.get(parent)!.push(geo);
  }
  function box(
    p: T.Object3D,
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) {
    part(p, new T.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz);
  }
  function tube(
    p: T.Object3D,
    color: number,
    x: number,
    y: number,
    z: number,
    top: number,
    bottom: number,
    h: number,
    rx = 0,
    rz = 0,
    n = 10,
    depth = 1,
  ) {
    const geo = new T.CylinderGeometry(top, bottom, h, n).scale(1, 1, depth);
    part(p, geo, color, x, y, z, rx, 0, rz);
  }
  function oval(
    p: T.Object3D,
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rx = 0,
    rz = 0,
  ) {
    part(p, new T.SphereGeometry(1, 10, 7).scale(w, h, d), color, x, y, z, rx, 0, rz);
  }
  function finish() {
    for (const [parent, pieces] of batches) {
      parent.add(new T.Mesh(BufferGeometryUtils.mergeBufferGeometries(pieces), paint));
      pieces.forEach((piece) => piece.dispose());
    }
    batches.clear();
  }
  return { box, tube, oval, finish };
}
export type Shapes = ReturnType<typeof shapes>;

export function bright(
  parent: T.Object3D,
  color: number,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
) {
  const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color }));
  parent.add(m);
  m.position.set(x, y, z);
  return m;
}

export function canvasMap(size: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d')!);
  const map = new T.CanvasTexture(canvas);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}

export function wash(parent: T.Object3D, color: number, w: number, h: number, glow = false) {
  const map = canvasMap(64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'white');
    g.addColorStop(0.48, 'rgba(255,255,255,.38)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  });
  const spot = new T.Mesh(
    new T.PlaneGeometry(w, h),
    new T.MeshBasicMaterial({
      color,
      map,
      depthWrite: false,
      transparent: true,
      blending: glow ? T.AdditiveBlending : T.NormalBlending,
    }),
  );
  parent.add(spot);
  spot.rotation.x = -Math.PI / 2;
  return spot;
}

// Local +Y follows the haft. The cutting edge faces +Z.
export function hatchet(s: Shapes, parent: T.Object3D, large: boolean) {
  const a = group(parent);
  if (!large) a.scale.setScalar(0.74);
  const { box, tube } = s;
  tube(a, 0x87442a, 0, 0.205, 0, 0.028, 0.024, 0.79);
  tube(a, 0x38231e, 0, -0.035, 0, 0.03, 0.032, 0.29);
  for (let i = 0; i < 10; i++)
    tube(a, i % 3 ? 0x614038 : 0x956139, 0, -0.165 + i * 0.029, 0, 0.032, 0.032, 0.017, 0.1);
  box(a, 0x29292a, 0, 0.536, -0.018, 0.092, 0.127, 0.2);
  box(a, 0x998274, 0, 0.54, -0.105, 0.096, 0.116, 0.044);
  box(a, 0x924128, 0, 0.548, 0.09, 0.087, 0.126, 0.173, -0.06);
  box(a, 0x933321, 0, 0.482, 0.145, 0.073, 0.119, 0.095, -0.28);
  box(a, 0x3a3939, 0, 0.524, 0.184, 0.059, 0.213, 0.065, -0.07);
  const edge = bright(a, 0xc0c8c1, 0, 0.525, 0.22, 0.027, 0.217, 0.022);
  edge.rotation.x = -0.07;
  for (const sign of [-1, 1]) {
    tube(a, 0xbbb1a1, 0.046 * sign, 0.546, -0.005, 0.015, 0.015, 0.008, 0, Math.PI / 2);
    for (let i = 0; i < 4; i++)
      box(a, 0xc87943, sign * 0.044, 0.58 - i * 0.021, 0.095 + i * 0.013, 0.002, 0.004, 0.049, 0.24);
  }
  return { a, edge };
}
