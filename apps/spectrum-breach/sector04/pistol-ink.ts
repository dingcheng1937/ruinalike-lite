import { WEAPON_RAISED } from '../../../packages/modules/depth-combat/engine/fps-ballistics';
import type { HandFrame } from '../../../packages/modules/depth-combat/components/fps/fps-stage-helpers';
import { clamp, ease, mix, stamp, type Ink, type Sheets } from './hand-cels';
import type { Motion } from './hand-motion';

type Point = [number, number];
const black = '#0b0e13';

function poly(c: Ink, color: string | CanvasGradient, outline: number, ...points: Point[]) {
  c.beginPath();
  for (const [x,y] of points) c.lineTo(x,y);
  c.closePath();
  c.fillStyle = color;
  c.fill();
  if (outline) {
    c.strokeStyle = black;
    c.lineWidth = outline;
    c.stroke();
  }
}

function dot(c: Ink, x: number, y: number, r: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x,y,r,0,Math.PI*2);
  c.fill();
}

function metal(c: Ink, x: number, y: number, x2: number, y2: number, colors: string[]) {
  const g = c.createLinearGradient(x,y,x2,y2);
  colors.forEach((col,i) => g.addColorStop(i/(colors.length-1), col));
  return g;
}

// A fixed set of short hatch marks in the local coordinates of each steel face.
// Never sample the game's shot random stream, even when the gun is moving.
function hatch(seed: number, count: number) {
  const path = new Path2D();
  for (let i=0;i<count;i++) {
    const x = (i*67 + seed + i*i*13) % 191;
    const y = (i*53 + seed*13 + i*i*7) % 89;
    path.moveTo(x,y);
    path.lineTo(x+2+(i%9),y+1+(i%4));
  }
  return path;
}
const darkInk = hatch(9,155);
const freshWear = hatch(2,67);

function worn(c: Ink, a: Point, b: Point, corner: Point, d: Point) {
  c.save();
  c.beginPath();
  for (const [x,y] of [a,b,corner,d]) c.lineTo(x,y);
  c.closePath();
  c.clip();
  c.transform((b[0]-a[0])/188,(b[1]-a[1])/188,(d[0]-a[0])/82,(d[1]-a[1])/82,...a);
  c.strokeStyle = '#0d0a076d';
  c.lineWidth = 1.4;
  c.stroke(darkInk);
  c.strokeStyle = '#ffe4ae80';
  c.lineWidth = 1;
  c.stroke(freshWear);
  c.restore();
}

// All surfaces share the same vanishing line. The near end stays in the web of the
// thumb as the far sight moves from three-quarter view into alignment with the rear notch.
function slide(c: Ink, yaw: number, kick: number, travel: number, flash: number) {
  const dx = -136 * yaw, dy = -61 * yaw - kick * 25;
  const p = (z: number, side: number, h: number): Point => {
    const k = 1 - .31 * z;
    return [dx*z + side*k*(1-.31*yaw), dy*z + k*(h - side*yaw*.24)];
  };
  const muzzle = p(1,0,12);
  if (flash > 0) flare(c, muzzle, flash);

  // Lower frame and the warm worn edge of the accessory rail.
  poly(c, '#202227', 4, p(.96,-34,41),p(.96,36,41),p(0,42,57),p(0,38,91),
    p(.22,-42,92),p(.36,-39,75),p(.89,-36,75),p(.96,-34,66));
  poly(c, '#8c8470', 0,p(.93,-35,65),p(.52,-39,69),p(.92,-35,69));
  c.save();
  c.translate(travel*yaw*27, travel*8);
  c.scale(1+travel*.04,1+travel*.04);
  const steel = metal(c, dx,dy,3,27,['#d6be93','#696155','#a79a7d','#414044','#19252d']);
  const side = metal(c,0,0,-27,48,['#515456','#292a2b','#51483f','#191d23','#433f3a']);
  // Top plane, milled bevel and shaded side.
  poly(c, steel, 3, p(0,-32,0),p(1,-32,0),p(1,31,0),p(0,32,0));
  poly(c, '#b8af9e', 0,p(0,27,1),p(1,25,1),p(.68,29,0),p(0,31,1));
  poly(c, '#34363b', 2,p(0,-37,9),p(1,-38,8),p(1,-31,0),p(0,-31,0));
  poly(c, '#ffe5af', 0,p(.06,-36,7),p(1,-36,5),p(.94,-34,3),p(.35,-34,4));
  poly(c, side, 3,p(0,-38,8),p(1,-38,8),p(1,-38,55),p(.97,-38,61),p(0,-38,61));
  if (yaw > .09) {
    worn(c,p(0,-32,0),p(1,-32,0),p(1,31,0),p(0,32,0));
    worn(c,p(0,-38,8),p(1,-38,8),p(1,-38,55),p(0,-38,61));
    poly(c, '#131719', 1,p(.42,-39,34),p(.94,-39,34),p(.94,-39,44),p(.42,-39,44));
    poly(c, '#b19970', 0,p(.49,-39,45),p(.94,-39,43),p(.94,-39,45));
    poly(c, '#0b1015', 2,p(.29,-23,0),p(.55,-23,0),p(.55,31,0),p(.29,31,0));
    poly(c, '#8f8a78', 0,p(.32,-18,0),p(.52,-18,0),p(.53,24,0),p(.32,22,0));
    poly(c, '#474847', 0,p(.34,-7,0),p(.5,-9,0),p(.53,20,0),p(.36,19,0));
    for (let i=0; i<7; i++) {
      const z = .055+i*.04;
      poly(c, '#0c1116', 0,p(z,-39,13),p(z+.024,-39,13),p(z+.076,-39,55),p(z+.047,-39,55));
      poly(c, '#ad926d', 0,p(z,-39,13),p(z+.049,-39,56),p(z+.035,-39,55));
    }
    for (let i=0;i<3;i++) {
      const z = .78 + .044*i;
      poly(c,'#d8a452',0,p(z,-40,35),p(z+.023,-40,35),p(z+.034,-40,43),p(z+.01,-40,43));
    }
  }
  // Stepped back plate and a narrow paired sight. Keep the reticle unobstructed above it.
  const rear = metal(c,-27,0,19,59,['#807767','#35363b','#191e22','#494d4c','#162127']);
  poly(c, rear, 3,p(0,-38,12),p(0,-26,0),p(0,26,0),p(0,38,12),
    p(0,38,56),p(0,27,66),p(0,-27,66),p(0,-38,57));
  poly(c,'#141519',2,p(0,-23,18),p(0,-15,11),p(0,16,11),p(0,23,18),p(0,23,58),p(0,-23,58));
  poly(c,'#504d46',0,p(0,-19,23),p(0,-12,14),p(0,13,14),p(0,19,23),p(0,19,48),p(0,-19,48));
  for (let i=0;i<8;i++) {
    const h = 24 + i*4;
    poly(c,'#181b1c',0,p(0,-19,h),p(0,19,h),p(0,19,h+2),p(0,-19,h+1));
  }
  worn(c,p(0,-38,11),p(0,38,11),p(0,36,62),p(0,-36,62));
  const pin = p(0,0,30);
  dot(c,...pin,10,'#131416');
  dot(c,...pin,7,'#706459');
  dot(c,...pin,4.5,'#111618');
  dot(c,pin[0]-3,pin[1]-5,1.4,'#decaa3');
  poly(c,'#0e1113',1,p(0,-37,54),p(0,-25,58),p(0,28,58),p(0,36,54),
    p(0,36,69),p(0,22,76),p(0,-30,74),p(0,-37,67));
  poly(c,'#817a6e',0,p(0,-32,58),p(0,-22,62),p(0,29,60),p(0,-23,64));
  for (const n of [-1,1]) {
    poly(c,n===-1?'#cfb686':'#6c7975',0,p(0,35*n,12),p(0,31*n,9),p(0,35*n,57));
  }
  poly(c,black,2,p(.94,-6,-1),p(.94,-5,-16),p(.94,5,-16),p(.94,6,0));
  dot(c,...p(.94,0,-11),3.3,'#ffab28');
  poly(c, '#15171b', 3,p(0,-32,6),p(0,-29,-12),p(0,-10,-12),p(0,-8,-1),
    p(0,8,-1),p(0,10,-12),p(0,29,-12),p(0,32,6));
  for (const n of [-1,1]) {
    poly(c,'#d5c3a1',0,p(0,n*12,-11),p(0,n*29,-11),p(0,n*27,-9));
    dot(c,...p(0,n*19,-5),3.3,'#fff2bf');
  }
  c.restore();
  return muzzle;
}

function flare(c: Ink, point: Point, alpha: number) {
  c.save();
  c.translate(...point);
  c.globalAlpha = alpha;
  const light = c.createRadialGradient(0,0,0,0,0,121);
  light.addColorStop(0, '#ffec9b');
  light.addColorStop(.37, '#ff9b2c9f');
  light.addColorStop(1, '#ff661300');
  c.fillStyle = light;
  c.fillRect(-121,-121,242,242);
  for (let i=0;i<10;i++) {
    c.rotate(.628);
    poly(c,i%2 ? '#ffd451' : '#fffadd',0,[-13,-19],[0, -36 - (i*47%69)*alpha],[16,-14],[0,15]);
  }
  c.restore();
}

// The support hand separates for a swap and returns to the two-hand grip on the final beat.
function magazine(c: Ink, art: Sheets, t: number) {
  const out = ease((t-.17)/.20);
  const insert = ease((t-.47)/.23);
  const fresh = t > .4;
  const gap = fresh ? 1-insert : out;
  const x = -44 - (fresh ? 116 : 46)*gap, y = 176 + 234*gap;
  c.save();
  c.translate(x,y);
  c.rotate(.2 + .23*gap);
  poly(c, '#343737', 3,[-23,-35],[17,-35],[19,67],[-21,67]);
  poly(c, '#9e9581', 0,[-23,-31],[-17,-31],[-17,62],[-21,60]);
  poly(c, '#191b1e', 2,[-25,59],[20,59],[23,72],[-26,72]);
  for (let i=0;i<5;i++) dot(c,-7,-21+i*15,3,black);
  c.restore();
  if (fresh) stamp(c, art,'grip',x-27-130*ease((t-.73)/.14), y+60, .45, -.22, true);
}

// Positions are in the same 720-high optical frame as the hand drawings.
export function drawPistol(c: Ink, art: Sheets, f: HandFrame, m: Motion, sx: number, sy: number, oneHand = false) {
  const { aim, reducedMotion } = f;
  const t = m.kind === 'reload' ? m.progress : 0;
  const swap = ease(t/.20)*(1-ease((t-.79)/.21));
  const swapping = t > .115 && t < .85;
  const single = oneHand || swapping;
  const ads = ease(aim.adsProgress/WEAPON_RAISED)*(1-swap);
  const age = m.kind === 'cycle' ? m.age : Infinity;
  const flash = reducedMotion ? 0 : clamp(aim.flashTimer / .045);
  const kick = (1-ease(age/189))*(reducedMotion ? .18 : 1);
  const travel = 1-ease(age/91);
  const yaw = 1 - ads + swap*.14;
  const x = mix(335, sx, ads) + 7*swap + kick*4;
  const y = mix(472, sy+(oneHand ? 24 : 47), ads) - 142*swap - kick*15 + Math.sin(t*Math.PI*4)*5;
  const tilt = -.035*(1-ads) + swap*.32 - kick*.045;
  c.save();
  c.translate(x,y);
  c.rotate(tilt);
  c.lineJoin = 'round';
  if (single) {
    if (swapping) magazine(c, art, t);
    const handle = metal(c,-68,103,18,136,['#302b27','#51483d','#1a1c21','#3d3834']);
    poly(c,handle,3,[-64,53],[26,52],[-8,179],[-70,176],[-62,121]);
    for (let i=0;i<15;i++) {
      const y = 95+i*5;
      poly(c, '#0d0e13',0,[-61-i*.42,y],[-16,y+3],[-17,y+5],[-62-i*.42,y+2]);
    }
    poly(c,'#161d1f',3,[-72,168],[-6,173],[-7,186],[-75,181]);
    poly(c,'#838071',0,[-71,169],[-8,174],[-66,172]);
    stamp(c,art,'grip',-6,89,oneHand ? .68 : .59,oneHand ? -.075 : -.21);
  } else if (ads < .54) {
    stamp(c,art,'cradle',-21,62,.72,.04);
  } else {
    stamp(c,art,'clasp',-4,72,.68 + .035*kick);
  }
  // A rounded, overhanging backstrap nests just above the gloved thumb.
  poly(c,'#172024',3,[-37,61],[37,61],[32,81],[22,88],[16,99],[5,103],[-20,92],[-32,82]);
  poly(c,'#706a58',0,[-31,71],[-24,83],[-14,91],[-24,86]);
  poly(c,'#090e10',0,[-34,74],[30,71],[20,82],[-23,82]);
  const [mx,my] = slide(c,yaw,kick,travel,flash);
  c.restore();
  return {
    x:x + mx*Math.cos(tilt) - my*Math.sin(tilt),
    y:y + my*Math.cos(tilt) + mx*Math.sin(tilt),
    pose: t ? swapping ? 'reload-swap' : 'reload' : age < 180 ? 'recoil' : ads >= .99 ? 'sights' : ads > .04 ? 'raise' : 'low',
  };
}
