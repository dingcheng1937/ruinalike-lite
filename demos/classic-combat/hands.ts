import * as THREE from 'three';

type HandState = { weapon: number; phase: number; speed: number; time: number; switchProgress: number };
type Pose = (phase: number, time: number) => void;

const up = new THREE.Vector3(0, 1, 0);
const axis = new THREE.Vector3();
const halfPi = Math.PI / 2;
const smooth = THREE.MathUtils.smoothstep;
const cube = new THREE.BoxGeometry();
const sphere = new THREE.SphereGeometry(1, 14, 10);
const drum = new THREE.CylinderGeometry(1, 1, 1, 24);
const taper = new THREE.CylinderGeometry(.78, 1, 1, 12);
const cone = new THREE.ConeGeometry(1, 1, 6);

function finish(color: number, specular = 0x5e676f, shininess = 30) {
  return new THREE.MeshPhongMaterial({ color, specular, shininess });
}
const iron = finish(0x343f48), edge = finish(0x758590), silver = finish(0xc9d1d0);
const black = finish(0x12191f, 0x27313b), orange = finish(0xfa681b, 0x7b4d29);
const rubber = finish(0x192128, 0x27292d, 9), cloth = finish(0x354047, 0x0b0e10, 6);
const leather = finish(0x252931, 0x1b1c1e, 12), seam = finish(0x495159, 0x292b2e, 12);
const amber = new THREE.MeshBasicMaterial({ color: 0xffb935 });
const cyan = new THREE.MeshBasicMaterial({ color: 0x7af5ff });
const white = new THREE.MeshBasicMaterial({ color: 0xfffbda });

function group(parent: THREE.Object3D, x = 0, y = 0, z = 0) {
  const child = new THREE.Group();
  child.position.set(x, y, z);
  parent.add(child);
  return child;
}
function part(p: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material,
  x: number, y: number, z: number, w: number, h: number, d: number) {
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
  p.add(mesh);
  return mesh;
}
function box(p: THREE.Object3D, m: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) {
  return part(p, cube, m, x, y, z, w, h, d);
}
// A receiver has milled flats, so it can catch both the overhead light and the cool rim.
function casing(p: THREE.Object3D, m: THREE.Material, y: number, z: number, w: number, h: number, d: number) {
  const x = w / 2, t = h / 2, b = Math.min(x, t) * .36;
  const shape = new THREE.Shape();
  shape.moveTo(-x + b, t);
  shape.lineTo(x - b, t); shape.lineTo(x, t - b); shape.lineTo(x, -t + b);
  shape.lineTo(x - b, -t); shape.lineTo(-x + b, -t); shape.lineTo(-x, -t + b);
  shape.lineTo(-x, t - b); shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
  return part(p, geometry, m, 0, y, z - d / 2, 1, 1, 1);
}
function pipe(p: THREE.Object3D, m: THREE.Material, y: number, z: number, radius: number, length: number) {
  const mesh = part(p, drum, m, 0, y, z, radius, length, radius);
  mesh.rotation.x = halfPi;
  return mesh;
}

// Local origin is the centre of the grip. The supporting hand comes up from the left.
function glove(p: THREE.Object3D, left = false) {
  const s = left ? -1 : 1;
  const palm = group(p, s * .028, -.005, .012);
  part(palm, sphere, leather, 0, 0, 0, .042, .054, .055);
  const pad = group(palm, .003 * s, .034, .033);
  pad.rotation.x = .77;
  box(pad, rubber, 0, 0, 0, .056, .015, .053);
  for (let n = -1; n <= 1; n++) {
    box(pad, seam, n * .016, .009, -.002, .013, .008, .034).rotation.z = -n * .08;
  }
  box(pad, orange, .013 * s, .008, .021, .021, .004, .004);
  for (let i = 0; i < 4; i++) {
    const y = .032 - i * .022;
    part(palm, sphere, leather, -s * .026, y, -.042, .039, .013, .017);
    part(palm, sphere, rubber, -s * .053, y, -.026, .014, .012, .023);
    part(palm, sphere, seam, s * .018, y, -.026, .016, .012, .018);
  }
  const thumb = group(palm, -s * .042, .018, .012);
  thumb.rotation.x = .77;
  part(thumb, sphere, leather, 0, 0, 0, .018, .019, .048);
  part(thumb, sphere, seam, 0, .006, -.024, .017, .016, .022);
  const arm = group(palm, s * .012, -.01, .027);
  arm.quaternion.setFromUnitVectors(up, axis.set(s * (left ? .61 : .43), -.48, .73).normalize());
  part(arm, taper, cloth, 0, .24, 0, .067, .37, .067).rotation.x = Math.PI;
  part(arm, drum, rubber, 0, .05, 0, .054, .073, .054);
  part(arm, drum, iron, 0, .071, 0, .057, .032, .057);
  part(arm, drum, orange, 0, .056, 0, .058, .006, .058);
  for (const y of [.028, .036, .085]) part(arm, drum, seam, 0, y, 0, .055, .004, .055);
  for (const y of [.123, .132, .215]) part(arm, drum, seam, 0, y, 0, .054 + .035 * y, .006, .054 + .035 * y);
}

function baton(root: THREE.Group): Pose {
  const stick = group(root);
  part(stick, drum, rubber, 0, .008, 0, .022, .212, .022);
  for (let i = 0; i < 9; i++) part(stick, drum, iron, 0, -.086 + .021 * i, 0, .023, .005, .023);
  part(stick, drum, edge, 0, -.103, 0, .027, .018, .027);
  part(stick, drum, black, 0, .091, 0, .046, .014, .046);
  part(stick, taper, iron, 0, .117, 0, .037, .04, .037);
  part(stick, drum, iron, 0, .307, 0, .027, .356, .027);
  for (const y of [.14, .437, .477]) part(stick, drum, black, 0, y, 0, .031, .025, .031);
  for (const y of [.143, .427, .452]) part(stick, drum, orange, 0, y, 0, .032, .01, .032);
  part(stick, drum, edge, 0, .49, 0, .03, .012, .03);
  part(stick, sphere, rubber, 0, .496, 0, .029, .008, .029);
  for (let i = 0; i < 6; i++) {
    const rib = group(stick);
    rib.rotation.y = i * Math.PI / 3;
    box(rib, black, 0, .289, .026, .016, .234, .004);
    box(rib, edge, 0, .284, .028, .007, .207, .002);
    box(rib, amber, 0, .196, .0295, .008, .036, .002);
  }
  glove(root);
  return phase => {
    const wind = smooth(phase, 0, .115), cut = smooth(phase, .115, .39);
    const back = smooth(phase, .47, 1), reach = Math.sin(cut * Math.PI);
    const angle = .85 + (wind * .41 - cut * 2.72) * (1 - back);
    const h = .72 - (wind * .29 + cut * .19) * (1 - back);
    const r = Math.sqrt(1 - h * h);
    stick.quaternion.setFromUnitVectors(up, axis.set(Math.sin(angle) * r, h, -Math.cos(angle) * r));
    root.position.set(.193 + (.108 * wind - .354 * cut) * (1 - back),
      -.152 + .026 * reach - .043 * Math.sin(back * Math.PI), -.44 - .117 * reach);
    root.rotation.z = .16 * cut * (1 - back);
  };
}

function cutter(root: THREE.Group): Pose {
  glove(root);
  casing(root, black, .052, -.081, .089, .112, .255);
  casing(root, orange, .062, -.102, .098, .094, .166);
  casing(root, iron, .05, -.214, .094, .08, .107);
  for (let i = 0; i < 6; i++) box(root, black, 0, .11, -.057 - i * .016, .051, .004, .008);
  box(root, edge, 0, .089, .018, .045, .009, .049);
  box(root, iron, 0, .041, .047, .049, .018, .004);
  box(root, black, 0, .041, .05, .033, .005, .003);
  for (let i = 0; i < 3; i++) box(root, amber, -.017 + i * .017, .067, .048, .012, .012, .004);
  const hub = group(root, 0, .079, -.316);
  hub.rotation.set(0, .39, -.25);
  const disc = group(hub);
  // The blade spins about its own axle, after orienting the axle across the housing.
  disc.rotation.set(0, 0, halfPi, 'ZYX');
  part(disc, drum, silver, 0, 0, 0, .146, .009, .146);
  part(disc, drum, edge, 0, .005, 0, .128, .004, .128);
  for (let i = 0; i < 24; i++) {
    const tooth = group(disc);
    tooth.rotation.y = i * Math.PI / 12;
    box(tooth, silver, 0, 0, .149, .025, .011, .024).rotation.y = .49;
    if (i % 3 === 0) {
      box(tooth, black, 0, .008, .101, .013, .003, .043).rotation.y = .32;
      box(tooth, orange, 0, .008, .063, .013, .003, .018);
    }
  }
  const motor = group(hub);
  motor.rotation.z = halfPi;
  part(motor, drum, black, 0, 0, 0, .052, .155, .052);
  part(motor, drum, orange, 0, .079, 0, .043, .01, .043);
  part(motor, drum, iron, 0, .086, 0, .033, .009, .033);
  part(motor, drum, silver, 0, .093, 0, .012, .007, .012);
  box(root, iron, -.066, .061, -.232, .032, .054, .195).rotation.y = .31;
  glove(group(root, -.032, -.016, -.157), true);
  return (phase, time) => {
    const on = phase < 1;
    disc.rotation.y = on ? time * 18 : 0;
    root.position.set(.2 + (on ? .002 * Math.sin(phase * 33) : 0), on ? -.17 : -.182, on ? -.54 : -.422);
    root.rotation.set(.018, on ? .141 : .113, -.052, 'YXZ');
  };
}

function muzzle(root: THREE.Group, y: number, z: number) {
  const burst = group(root, 0, y, z);
  const rays = new THREE.MeshBasicMaterial({ color: 0xff8a24, transparent: true, opacity: .85, depthWrite: false });
  for (let i = 0; i < 7; i++) {
    const spike = group(burst);
    spike.rotation.z = i * 2 * Math.PI / 7;
    part(spike, cone, rays, 0, .046, -.038, .021, .113 - i % 3 * .019, .021).rotation.x = -.6;
  }
  part(burst, sphere, white, 0, 0, -.031, .052, .049, .099);
  return burst;
}

function firearm(root: THREE.Group, weapon: number, light: THREE.PointLight): Pose {
  const pistol = weapon === 3, pump = weapon === 4;
  const bolt = group(root);
  const fore = group(root);
  const length = pistol ? .215 : pump ? .641 : .472;
  const height = .067;
  glove(root);
  casing(root, rubber, -.011, 0, .045, .155, .058).rotation.x = -.12;
  casing(root, black, .028, -.051, .059, .043, .196);
  box(root, iron, 0, -.007, -.054, .024, .013, .097);
  box(root, iron, 0, .012, -.096, .024, .04, .012);
  if (pistol) {
    casing(bolt, edge, height, -.068, .066, .055, .251);
    casing(bolt, iron, height, .058, .063, .052, .011);
    box(bolt, black, 0, .094, -.065, .031, .005, .207);
    for (let i = 0; i < 7; i++) {
      box(bolt, black, -.033, height, .044 - .008 * i, .003, .03, .004).rotation.x = -.31;
    }
    box(bolt, orange, -.033, .058, -.128, .003, .007, .102);
    box(bolt, silver, 0, .096, -.043, .023, .005, .048);
    box(bolt, black, 0, height, .064, .042, .024, .004);
    for (let i = -1; i <= 1; i++) box(bolt, edge, 0, height + i * .006, .067, .031, .003, .002);
    pipe(root, black, height, -.189, .02, .054);
    pipe(root, orange, height, -.207, .021, .007);
    box(bolt, amber, 0, .103, -.18, .008, .017, .009);
    glove(group(root, -.009, -.037, -.033), true);
  } else {
    casing(root, iron, .04, -.061, .095, .094, .316);
    casing(root, black, .04, .108, .099, .101, .034);
    casing(root, rubber, .012, .169, .086, .095, .113);
    box(root, iron, 0, .061, .176, .054, .008, .096);
    for (let i = 0; i < 6; i++) box(root, black, 0, .066, .144 + i * .014, .06, .007, .007);
    box(root, pump ? orange : cyan, 0, .079, .126, .048, .005, .004);
    box(root, black, -.048, .051, -.061, .005, .037, .159);
    box(bolt, edge, -.051, .051, -.09, .005, .029, .099);
    box(bolt, orange, -.06, .053, -.044, .031, .011, .03);
    box(root, orange, -.049, .022, -.059, .004, .006, .211);
    for (let i = 0; i < 13; i++) box(root, black, 0, .09, .08 - i * .023, .054, .012, .013);
    box(root, pump ? amber : cyan, -.031, .09, .034, .006, .005, .095);
    pipe(root, iron, height, -length / 2, pump ? .026 : .073, length);
    if (pump) {
      pipe(root, edge, .004, -.366, .024, .41);
      pipe(fore, rubber, .004, -.35, .041, .195);
      for (let i = 0; i < 10; i++) pipe(fore, iron, .004, -.274 - .017 * i, .043, .007);
      pipe(fore, orange, .004, -.437, .044, .017);
      pipe(root, black, height, -.611, .032, .065);
      pipe(root, orange, height, -.594, .033, .009);
      box(root, amber, 0, .1, -.602, .011, .022, .015);
    } else {
      pipe(root, black, height, -.329, .081, .245);
      for (let i = 0; i < 5; i++) pipe(root, i === 2 ? cyan : edge, height, -.27 - .026 * i, .085, .013);
      pipe(root, orange, height, -.416, .089, .064);
      pipe(root, iron, height, -.463, .091, .027);
      casing(root, rubber, -.045, -.257, .059, .119, .064);
      box(root, iron, 0, .147, -.332, .062, .024, .24);
      box(root, cyan, 0, .16, -.332, .015, .004, .185);
    }
    glove(group(fore, -.012, pump ? -.026 : -.057, pump ? -.342 : -.257), true);
  }
  const sight = pistol ? bolt : root;
  for (const side of [-1, 1]) {
    box(sight, black, side * .021, .102, .042, .021, .027, .026);
    box(sight, pistol || pump ? amber : cyan, side * .021, .107, .056, .009, .008, .004);
  }
  const flash = muzzle(root, height, -length);
  return phase => {
    const kick = smooth(phase, 0, .075) * (1 - smooth(phase, .075, .53));
    const cycle = smooth(phase, .27, .5) * (1 - smooth(phase, .55, .84));
    bolt.position.z = pistol ? .062 * kick : .059 * cycle;
    fore.position.z = pump ? .103 * cycle : 0;
    root.position.set(pistol ? .164 : .188, (pistol ? -.163 : -.182) - .028 * cycle,
      (pistol ? -.49 : -.448) + kick * (pump ? .088 : .05));
    root.rotation.set(.054 + kick * (pistol ? .195 : .119) - .079 * cycle, pistol ? .125 : .159,
      -.036 - .025 * kick - .091 * cycle, 'YXZ');
    // A pistol cycle is much shorter. Keep its flash legible even at 30 Hz.
    const flashPhase = phase / (pistol ? .25 : .11);
    flash.visible = flashPhase < 1;
    flash.scale.setScalar((pistol ? .87 : 1.44) * (1 - smooth(flashPhase, .33, 1)));
    flash.rotation.z = phase * 7;
    light.intensity = 1.65 * (1 - smooth(flashPhase, .33, 1));
  };
}

export function createHands() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, 1, .012, 4);
  const rig = group(scene);
  const key = new THREE.DirectionalLight(0xfff3df, .97);
  key.position.set(-4, 6, 2);
  const rim = new THREE.DirectionalLight(0xadcfff, .79);
  rim.position.set(3, 4, -5);
  const light = new THREE.PointLight(0xff9a3e, 0, 1.4);
  light.position.set(-.08, .04, -.95);
  scene.add(new THREE.HemisphereLight(0xe8f0ff, 0xcbab8e, .75), key, rim, light);
  const weapons = [1, 2, 3, 4, 5].map(id => {
    const root = group(rig);
    const pose = id === 1 ? baton(root) : id === 2 ? cutter(root) : firearm(root, id, light);
    return { id, root, pose };
  });
  function draw(renderer: THREE.WebGLRenderer, state: HandState) {
    const { weapon, phase, time, speed, switchProgress } = state;
    const canvas = renderer.domElement;
    const aspect = canvas.width / canvas.height;
    if (camera.aspect !== aspect) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    const stride = speed / 2.25;
    const lower = 1 - smooth(switchProgress, 0, 1);
    rig.position.set(.008 * stride * Math.sin(time * 9), .004 * stride * Math.cos(time * 18) - .22 * lower, 0);
    rig.rotation.x = -.4 * lower;
    light.intensity = 0;
    for (const entry of weapons) {
      entry.root.visible = entry.id === weapon;
      if (entry.root.visible) entry.pose(phase, time);
    }
    const autoClear = renderer.autoClear;
    try {
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(scene, camera);
    } finally {
      renderer.autoClear = autoClear;
    }
  }
  return { draw };
}
