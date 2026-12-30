import { CEL } from '../../../packages/modules/depth-combat/components/fps/encounter-motion';
import type { SpriteCel } from '../../../packages/modules/depth-combat/components/hud/fps-sprite-collider';

// Pixel coordinates on a source sheet. The boot baseline, face, weapon hand and blade
// are registered once. Neither rendering nor picking assumes a new pose has the old anatomy.
export type Registration = [
  left: number, top: number, right: number, bottom: number, pivotX: number,
  faceX: number, faceY: number, handX: number, handY: number, beltY: number,
  edgeX?: number, edgeY?: number,
];

export const poses = [CEL.idle, CEL.left, CEL.right, CEL.ready, CEL.high, CEL.strike,
  CEL.follow, CEL.breath, CEL.hit, CEL.knee, CEL.open, CEL.reach, CEL.prone] as const;
export const sheets: Record<'infected' | 'hunter' | 'thrower', Registration[]> = {
  infected: [
    [18,66,303,499,173, 174,112,58,316,260],
    [337,59,575,505,460, 461,109,357,307,245],
    [603,69,877,505,749, 744,116,643,306,248],
    [909,59,1183,503,1049, 1064,108,948,154,255,973,92],
    [1215,7,1522,501,1360, 1365,97,1306,25,244,1343,30],
    [36,569,305,1014,162, 179,634,119,716,791,189,794],
    [289,594,623,998,459, 475,695,411,906,759],
    [615,575,894,993,756, 796,625,659,810,755],
    [901,558,1207,993,1056, 1064,601,953,775,725],
    [1249,675,1508,1017,1384, 1380,741,1304,952,834],
    [32,17,340,411,186, 199,74,101,90,209],
    [408,8,794,416,601, 603,78,484,120,219],
    [776,193,1243,353,1010, 842,273,877,326,1012],
  ],
  hunter: [
    [12,112,321,469,161, 167,168,39,328,298,19,382],
    [335,52,617,475,478, 479,109,365,237,240],
    [642,33,885,477,761, 768,90,664,260,220],
    [908,48,1206,471,1054, 1067,105,1021,86,228,952,115],
    [1240,119,1520,470,1373, 1368,184,1298,231,295,1364,247],
    [31,532,320,993,176, 162,616,130,721,786,184,819],
    [345,611,606,974,475, 468,684,367,862,780],
    [642,649,897,983,765, 756,724,659,785,816],
    [904,522,1202,975,1059, 1038,594,954,767,737],
    [1241,669,1525,990,1381, 1373,746,1263,916,809],
    [25,427,364,824,195, 195,498,76,515,612],
    [392,425,809,832,601, 599,507,470,529,610],
    [776,596,1242,780,1009, 832,710,913,754,1000],
  ],
  thrower: [
    [17,34,296,497,167, 172,82,65,285,238],
    [309,50,599,501,462, 474,97,351,303,247],
    [629,54,884,498,763, 769,102,667,264,251],
    [912,61,1196,499,1052, 1057,109,948,185,258,968,122],
    [1223,8,1523,501,1374, 1368,108,1291,58,252,1341,33],
    [36,554,311,1007,168, 176,609,100,647,780],
    [329,591,599,1007,461, 479,648,505,868,780],
    [621,542,914,1007,768, 799,598,727,565,742],
    [917,563,1202,1007,1067, 1077,605,943,790,743],
    [1215,677,1518,1011,1362, 1378,736,1343,986,854],
    [34,836,377,1245,205, 184,897,75,904,1033,124,857],
    [436,848,755,1251,596, 615,898,482,891,1032],
    [766,1064,1243,1215,1005, 819,1163,866,1201,1003],
  ],
};

export type Actor = keyof typeof sheets;
// The three shared transition frames per actor cover different needs for each weapon.
export const transitions: Record<Actor, [number, Registration][]> = {
  infected: [
    [CEL.passing, [112,5,317,411,222, 228,59,139,239,183]],
    [CEL.lift, [466,12,770,412,614, 625,72,492,141,203,497,81]],
    [CEL.swing, [902,1,1215,414,1054, 1061,82,946,149,210,938,64]],
  ],
  hunter: [
    [CEL.passing, [110,420,335,827,216, 220,472,127,637,586]],
    [CEL.stride, [456,420,767,830,618, 630,483,496,632,596]],
    [CEL.swing, [905,461,1211,821,1040, 1042,548,979,583,666,1023,637]],
  ],
  thrower: [
    [CEL.stride, [59,837,339,1253,218, 221,893,104,1075,1038]],
    [CEL.swing, [465,835,777,1253,621, 626,911,515,898,1039]],
    [CEL.fetch, [916,848,1170,1252,1042, 1056,921,994,864,1042]],
  ],
};

// Ink follows the raised forearm in sheet coordinates. Source-atop keeps the
// silhouette identical to the registered limb, including transparent holes.
const cuff = { x: 1083, y: 618, angle: -.36 };
function guardInk(c: CanvasRenderingContext2D, perfect: boolean) {
  c.save();
  c.globalCompositeOperation = 'source-atop';
  c.translate(cuff.x, cuff.y);
  c.rotate(cuff.angle);
  const edge = perfect ? '#ffc440' : '#54d5ff';
  const steel = c.createLinearGradient(0, -12, 0, 12);
  steel.addColorStop(0, '#fff0c6');
  steel.addColorStop(.18, edge);
  steel.addColorStop(.31, perfect ? '#a66921' : '#337795');
  steel.addColorStop(.63, perfect ? '#734118' : '#193c4d');
  steel.addColorStop(1, '#171514');
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(-5, -9); c.lineTo(40, -12); c.lineTo(54, -8);
  c.lineTo(57, 4); c.lineTo(49, 13); c.lineTo(0, 8); c.closePath();
  c.fillStyle = steel;
  c.fill();
  c.lineWidth = 5;
  c.strokeStyle = '#15161a';
  c.stroke();
  // Leather cuffs and studs frame one or two bright slashes. The count
  // remains visible in reduced motion and without colour discrimination.
  for (const x of [1, 44]) {
    c.fillStyle = '#281b14';
    c.fillRect(x, -10, 7, 20);
    c.fillStyle = '#9a6441';
    c.fillRect(x, -9, 3, 18);
    c.fillStyle = '#ffe1a2';
    c.fillRect(x + 2, -4, 3, 3);
  }
  c.strokeStyle = edge;
  c.lineWidth = 5;
  c.beginPath();
  for (const x of perfect ? [15, 28] : [22]) {
    c.moveTo(x + 6, -8); c.lineTo(x, 6);
  }
  c.stroke();
  c.strokeStyle = '#fff9e5';
  c.lineWidth = 1.8;
  c.stroke();
  c.restore();
}

export function readCel(actor: Actor, image: HTMLImageElement, mark: Registration, pose: number, scale = 1): SpriteCel {
  const [l,t,r,b,center,fx,fy,hx,hy,legs,edgeX,edgeY] = mark;
  const canvas = document.createElement('canvas');
  canvas.width = 360;
  canvas.height = 520;
  const ctx = canvas.getContext('2d')!;
  const px = (x: number) => 180 + (x - center) * scale;
  const py = (y: number) => 518 + (y - b) * scale;

  ctx.translate(px(0), py(0));
  ctx.scale(scale, scale);
  // Two diagonal gutters on the hatchet sheet cross the rectangular frame bounds.
  ctx.drawImage(image, l-1, t-1, r-l+3, b-t+3, l-1, t-1, r-l+3, b-t+3);
  if (actor === 'infected') {
    if (pose === CEL.guard || pose === CEL.parry) guardInk(ctx, pose === CEL.parry);
    if (pose === CEL.strike) ctx.clearRect(280, 850, 40, 170);
    if (pose === CEL.follow) {
      ctx.clearRect(280, 530, 42, 279);
      ctx.clearRect(609, 800, 25, 225);
    }
    if (pose === CEL.breath) ctx.clearRect(610, 545, 20, 208);
  }
  if (pose === CEL.reach) ctx.clearRect(765, t + 251, 65, 210);
  if (pose === CEL.prone) ctx.clearRect(755, t, 74, 38);

  // All collision regions use the bank's 160 × 300 logical frame, including padding.
  const x = (n: number) => px(n) * 160 / 360;
  const y = (n: number) => py(n) * 300 / 520;
  const prone = pose === CEL.prone;
  const face = pose === CEL.high || pose === CEL.ready ? 76 : 84;
  const hood = !prone && actor === 'hunter' ? 25 : 0;
  return {
    image: canvas,
    regions: [
      { part: 'head', x: x(fx), y: y(fy) - hood * 150/520, w: face * 160/360, h: (91+hood) * 300/520 },
      { part: 'hand', x: x(hx), y: y(hy), w: 55 * 160/360, h: 60 * 300/520 },
      prone
        ? { part: 'legs', x: (x(legs)+160)/2, y: 150, w: 160-x(legs), h: 300 }
        : { part: 'legs', x: 80, y: (y(legs)+300)/2, w: 160, h: 300-y(legs) },
      { part: 'body', x: 80, y: 150, w: 160, h: 300 },
    ],
    edge: edgeX && edgeY ? { lx: x(edgeX), ly: y(edgeY) } : undefined,
    bracer: pose === CEL.guard || pose === CEL.parry ? {
      lx: x(cuff.x + 25 * Math.cos(cuff.angle)), ly: y(cuff.y + 25 * Math.sin(cuff.angle)),
    } : undefined,
  };
}
