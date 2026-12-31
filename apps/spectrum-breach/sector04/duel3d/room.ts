import * as T from 'three';
import { sectorRoom } from '../encounters';
import { bright, canvasMap, group, wash, type Shapes } from './models';

export function freightHall(scene: T.Scene, s: Shapes, sheet: HTMLImageElement) {
  const { halfWidth: x, forwardWall: end, backwardLimit: start, ceilingH: h } = sectorRoom;
  const length = end - start,
    middle = -(end + start) / 2;
  const { box, tube } = s;
  const shell = group(scene);
  scene.background = new T.Color(0x102126);
  scene.fog = new T.FogExp2(0x142e33, 0.072);
  // Match the four tiles used by the original Sector 04 surface atlas.
  function surface(
    tile: number,
    w: number,
    height: number,
    px: number,
    py: number,
    pz: number,
    pitch: number,
    yaw: number,
    repeatX: number,
    repeatY: number,
  ) {
    const half = sheet.naturalWidth / 2;
    const map = canvasMap(512, (c) =>
      c.drawImage(sheet, (tile % 2) * half + 2, Math.floor(tile / 2) * half + 2, half - 4, half - 4, 0, 0, 512, 512),
    );
    map.repeat.set(repeatX, repeatY);
    const plane = new T.Mesh(
      new T.PlaneGeometry(w, height),
      new T.MeshPhongMaterial({
        map,
        color: 0x9cb0b4,
        specular: 0x1b2528,
        shininess: 21,
      }),
    );
    scene.add(plane);
    plane.position.set(px, py, pz);
    plane.rotation.set(pitch, yaw, 0);
  }
  surface(2, 2 * x, length, 0, 0, middle, -Math.PI / 2, 0, 2, 5);
  surface(1, 2 * x, length, 0, h, middle, Math.PI / 2, 0, 2, 5);
  surface(3, 2 * x, h, 0, h / 2, -end, 0, 0, 2, 1);
  surface(3, 2 * x, h, 0, h / 2, -start, 0, Math.PI, 2, 1);
  const steel = 0x243437,
    rim = 0x516469,
    yellow = 0xc7882c;
  for (const side of [-1, 1]) {
    surface(0, length, h, x * side, h / 2, middle, 0, (-Math.PI / 2) * side, 5, 1);
    box(shell, steel, side * (x - 0.07), 0.115, middle, 0.14, 0.23, length);
    box(shell, rim, side * (x - 0.075), 0.24, middle, 0.15, 0.022, length);
    box(shell, yellow, side * 1.73, 0.004, middle, 0.049, 0.006, length);
    for (let i = 0; i < 32; i++) {
      box(shell, 0x192428, side * 1.58, 0.003, -start - i * 0.5 - 0.25, 0.14, 0.005, 0.48);
      for (let j = 0; j < 5; j++)
        box(shell, rim, side * 1.58, 0.008, -start - i * 0.5 - 0.055 - 0.096 * j, 0.14, 0.005, 0.016);
      if (i % 2 === 0)
        box(shell, yellow, side * 1.91, 0.006, -start - i * 0.5 - 0.2, 0.19, 0.004, 0.048, 0, side * 0.68);
    }
    for (let j = 0; j < 3; j++) {
      tube(
        shell,
        j === 1 ? 0x864128 : rim,
        side * (x - 0.24 - j * 0.23),
        h - 0.24,
        middle,
        0.086,
        0.086,
        length,
        Math.PI / 2,
      );
    }
    for (let i = -3; i < end; i += 3) {
      box(shell, steel, side * (x - 0.08), h / 2, -i, 0.17, h, 0.25);
      box(shell, rim, side * (x - 0.17), h / 2, -i, 0.025, h, 0.08);
      box(shell, steel, side * (x - 0.52), h - 0.36, -i, 1.05, 0.11, 0.22);
      box(shell, rim, side * (x - 0.27), h - 0.64, -i, 0.085, 0.72, 0.135, 0, 0, -side * 0.79);
      box(shell, 0x152225, side * (x - 0.15), 1.64, -i, 0.22, 0.62, 0.28);
      bright(scene, 0xff6725, side * (x - 0.27), 1.65, -i, 0.04, 0.36, 0.126);
      for (let j = 0; j < 3; j++) box(shell, steel, side * (x - 0.3), 1.54 + j * 0.11, -i, 0.017, 0.02, 0.17);
    }
    box(shell, steel, side * 0.87, h - 0.05, middle, 0.09, 0.096, length);
    box(shell, rim, side * 1.53, 1.49, -end + 0.11, 0.18, 2.98, 0.23);
    box(shell, 0x111b21, side * 0.73, 1.44, -end + 0.05, 1.44, 2.9, 0.09);
    for (let j = 0; j < 12; j++) box(shell, steel, side * 0.73, 0.13 + j * 0.23, -end + 0.106, 1.41, 0.199, 0.026);
    for (let j = 0; j < 16; j++)
      box(shell, yellow, side * 1.53, 0.14 + j * 0.17, -end + 0.24, 0.17, 0.064, 0.01, 0, 0, 0.4);
  }
  const stencil = canvasMap(512, (c) => {
    c.fillStyle = '#ffa236';
    c.font = '900 340px Arial';
    c.textAlign = 'center';
    c.fillText('04', 256, 342);
    c.font = 'bold 42px Arial';
    c.fillText('F R E I G H T', 256, 420);
    c.clearRect(251, 0, 10, 512);
  });
  const sign = new T.Mesh(
    new T.PlaneGeometry(2.6, 2.6),
    new T.MeshBasicMaterial({ map: stencil, transparent: true }),
  );
  scene.add(sign);
  sign.position.set(0, 1.59, -end + 0.135);
  for (let i = -2; i <= 10; i += 3) {
    box(shell, steel, 0, h - 0.16, -i, 2.04, 0.135, 0.48);
    for (const k of [-1, 1]) bright(scene, 0xedffff, 0, h - 0.25, -i + k * 0.105, 1.79, 0.073, 0.065);
    const pool = wash(scene, 0x59969d, 5.7, 3.3, true);
    pool.position.set(0, 0.011, -i);
    pool.material.opacity = 0.1;
    const lamp = new T.PointLight(i === 10 ? 0xff7423 : 0x91eaff, 1.12, 5.5, 1.7);
    lamp.position.set(0, h - 0.33, -i);
    scene.add(lamp);
  }
  scene.add(new T.HemisphereLight(0xd3e6ee, 0x8c7d71, 0.47));
  const key = new T.DirectionalLight(0xffc79e, 0.61);
  key.position.set(-3, 4, 3);
  const back = new T.DirectionalLight(0x72dbff, 0.97);
  back.position.set(2, 2, -4);
  scene.add(key, back);
  return sectorRoom.covers.map((b) => {
    const crate = group(scene, b.x, 0, -b.z);
    const r = b.half;
    box(crate, 0x68432b, 0, b.height / 2, 0, 2 * r - 0.035, b.height - 0.018, 2 * r - 0.035);
    for (let side = 0; side < 4; side++) {
      const face = group(crate);
      face.rotation.y = (side * Math.PI) / 2;
      for (let j = 0; j < 7; j++) {
        box(
          face,
          [0x97623b, 0xb47a44, 0x835636][j % 3],
          ((j - 3) * 2 * r) / 7,
          b.height / 2,
          r - 0.02,
          (2 * r) / 7 - 0.008,
          b.height - 0.06,
          0.028,
        );
      }
      for (const k of [-1, 1]) {
        box(face, steel, k * (r - 0.051), b.height / 2, r, 0.079, b.height, 0.03);
        box(face, 0x996c40, 0, b.height / 2 + k * (b.height / 2 - 0.073), r, 2 * r, 0.12, 0.04);
        for (const j of [-1, 1])
          tube(
            face,
            rim,
            k * (r - 0.051),
            b.height / 2 + j * (b.height / 2 - 0.07),
            r + 0.025,
            0.019,
            0.019,
            0.017,
            Math.PI / 2,
          );
      }
      box(face, 0xb88651, 0, b.height / 2, r + 0.01, 0.115, b.height * 1.03, 0.046, 0, 0, 0.68);
      box(face, 0xe3b980, 0.18, 0.32, r + 0.021, 0.17, 0.098, 0.018);
      for (let j = 0; j < 5; j++) box(face, steel, 0.124 + j * 0.024, 0.32, r + 0.032, 0.009, 0.067, 0.003);
    }
    const shade = wash(crate, 0x000000, 2.1, 2.1);
    shade.position.y = 0.015;
    return { crate, b };
  });
}
