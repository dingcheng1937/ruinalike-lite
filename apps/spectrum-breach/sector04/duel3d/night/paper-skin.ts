import * as T from 'three';
import type { EyeSide } from '../../../../../packages/modules/depth-combat/engine/enemy-revival';
import type { Part } from '../../../../../packages/modules/depth-combat/engine/track';

// In Three r128 the skinned triangle test follows the current bones, but the
// preceding ray/box test still uses the bind pose. Enclose the convex blend
// of the bone-local vertex bounds. A hand can now be hit at floor height.
function dynamicBounds(mesh: T.SkinnedMesh) {
  const g = mesh.geometry, { position, skinWeight, skinIndex } = g.attributes;
  const joint = new T.Vector4(), weight = new T.Vector4(), v = new T.Vector3();
  const { bones, boneInverses } = mesh.skeleton;
  const boxes = new Map<number, T.Box3>();
  for (let i = 0; i < position.count; i++) {
    joint.fromBufferAttribute(skinIndex as T.BufferAttribute, i);
    weight.fromBufferAttribute(skinWeight as T.BufferAttribute, i);
    for (let j = 0; j < 4; j++) if (weight.getComponent(j)) {
      const k = joint.getComponent(j);
      if (!boxes.has(k)) boxes.set(k, new T.Box3());
      v.fromBufferAttribute(position as T.BufferAttribute, i).applyMatrix4(mesh.bindMatrix);
      boxes.get(k)!.expandByPoint(v.applyMatrix4(boneInverses[k]));
    }
  }
  const bounds = g.boundingBox = new T.Box3(), sphere = g.boundingSphere = new T.Sphere();
  const matrix = new T.Matrix4(), tmp = new T.Box3();
  return () => {
    bounds.makeEmpty();
    for (const [index, box] of boxes) {
      matrix.multiplyMatrices(mesh.bindMatrixInverse, bones[index].matrixWorld);
      bounds.union(tmp.copy(box).applyMatrix4(matrix));
    }
    bounds.expandByScalar(.0001).getBoundingSphere(sphere);
  };
}

// Keep the GLB's own paper atlas, vertex paint and the non-emissive eye sockets.
// Accessories have no damage surface. The open transom and the space between
// the two shells must stay open to the actual sight ray.
function zone(name: string): Part | 'weapon' {
  if (/^(Ricepaper|Folded_fringe|Torn_chin|Blank_eye|Eye_rim)/.test(name)) return 'head';
  if (/^(Pleated_trousers|Cloth_slipper)/.test(name)) return 'legs';
  if (name === 'Folded_handR') return 'hand';
  if (/^(Hatchet|Vent_sash|Bamboo_spring|Torn_paper|Brass_screw)/.test(name)) return 'weapon';
  return 'body';
}

export function bindPaperSkin(root: T.Group) {
  const updates: Array<() => void> = [];
  const replaced = new Set<T.Material>();
  let paint: T.MeshPhongMaterial | undefined;
  root.traverse(mesh => {
    if (!(mesh instanceof T.SkinnedMesh)) return;
    const old = mesh.material as T.MeshStandardMaterial;
    if (!old.map || !mesh.geometry.attributes.color) throw Error('纸人缺少图集或顶点色');
    replaced.add(old);
    if (!paint) {
      old.map.encoding = T.sRGBEncoding;
      old.map.anisotropy = 2;
      paint = new T.MeshPhongMaterial({
        map: old.map, skinning: true, vertexColors: true, side: T.DoubleSide,
        specular: 0x040404, shininess: 8, color: new T.Color().setScalar(1.34),
      });
    }
    mesh.material = paint;
    mesh.userData.zone = zone(mesh.name);
    if (mesh.name === 'Jacket_sleeveR') {
      // One mesh covers both arm segments. As in S10 only the forearm
      // and glove can interrupt an attack as a weapon-hand hit.
      const joint = mesh.geometry.attributes.skinIndex;
      const forearm = mesh.skeleton.bones.findIndex(b => b.name === 'ForearmR');
      mesh.userData.faceZone = ({ a, b, c }: { a: number; b: number; c: number }) =>
        [a, b, c].filter(i => joint.getX(i) === forearm).length >= 2 ? 'hand' : 'body';
    }
    if (mesh.name.startsWith('Blank_eye')) {
      const side: EyeSide = mesh.name.endsWith('L') ? 'left' : 'right';
      mesh.userData.eye = side;
    }
    updates.push(dynamicBounds(mesh));
  });
  replaced.forEach(m => m.dispose());
  return () => {
    root.updateMatrixWorld(true);
    for (const update of updates) update();
  };
}
