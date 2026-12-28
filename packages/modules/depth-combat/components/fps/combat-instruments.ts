import type { FpsArenaEngine } from '../../engine/fps-arena-engine.ts';
import { MELEE, type MeleeAim } from '../../engine/melee.ts';
import { litGear } from './industrial-gear.ts';

type Ink = CanvasRenderingContext2D;
type Anchor = { x: number; y: number; tilt: number };
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function panel(c: Ink, width: number, height: number) {
  c.beginPath();
  c.roundRect(-width / 2, -height / 2, width, height, 6);
  c.lineWidth = 7;
  c.strokeStyle = '#0a1015';
  c.stroke();
  c.lineWidth = 3;
  c.strokeStyle = '#58676c';
  c.stroke();
  c.fillStyle = '#081a21';
  c.fill();
  c.textBaseline = 'middle';
  c.font = 'bold 19px Consolas, monospace';
}

// Use the same pivot as the tool and glove. Limit rotation only on the readout.
export function drawCondition(c: Ink, durability: number, tilt: number) {
  c.save();
  c.translate(0, -103);
  c.rotate(clamp(tilt, -.22, .22) - tilt);
  panel(c, 64, 44);
  c.fillStyle = '#495664';
  c.fillRect(-25, 11, 50, 5);
  c.fillStyle = durability < 10 ? '#ff9168' : '#ffd591';
  c.fillRect(-25, 11, durability * .5, 5);
  c.textAlign = 'center';
  c.fillText(durability+'%', 0, -4, 52);
  c.restore();
}

export function drawResource(c:Ink, resource:{main:string;sub:string;empty:boolean},
  x:number,y:number,width:number,height:number) {
  c.save();
  const w = Math.max(94, Math.min(190, resource.sub.length*13+20));
  c.translate(clamp(x,w/2+6,width-w/2-6),clamp(y-24,38,height-124));
  panel(c,w,48);
  c.textAlign='center';
  c.fillStyle=resource.empty?'#ff9168':'#ecf8fb';
  c.fillText(resource.main,0,-8,w-10);
  c.font='12px system-ui';
  c.fillStyle='#b9d9de';
  c.fillText(resource.sub,0,11,w-10);
  c.restore();
}

export function drawWrist(
  c: Ink,
  engine: FpsArenaEngine,
  anchor: Anchor,
  width: number,
  height: number,
  sleeve: boolean | { arm: CanvasImageSource; fingers: CanvasImageSource } = false,
) {
  const scale = clamp(height / 720, 0.78, 1.35);
  const x = clamp(anchor.x, 74 * scale, width - 74 * scale);
  const y = clamp(anchor.y, 43 * scale, height - 50 * scale);
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  c.rotate(clamp(anchor.tilt, -0.17, 0.17));
  if (typeof sleeve === 'object') {
    // Join the receiver to the same knuckles used by the melee grip.
    c.save();
    c.translate(-84, -25);
    c.rotate(-.89);
    for (const layer of ['arm', 'fingers'] as const) {
      c.drawImage(litGear(sleeve[layer], layer), -128, -278, 256, 704);
    }
    c.restore();
  } else if (sleeve) {
    // A gloved hand and sleeve join the moving receiver to the cuff.
    c.fillStyle = '#373638';
    c.strokeStyle = '#17191b';
    c.lineWidth = 4;
    const arm = new Path2D('M-120 -35 Q-110 -65 -79 -59 L-48 -47 31 -33 275 340 19 340 -82 26 -108 13Z');
    c.fill(arm);
    c.stroke(arm);
    c.fillStyle = '#524942';
    c.fill(new Path2D('M-103 -46L-78 -55L-39 -35L-72 1Z'));
    c.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.roundRect(-120 + i*3, -43 + i*15, 41 - i*2, 17, 7);
      c.fill();
      c.stroke();
    }
    c.stroke(new Path2D('M-48 45L62 0 M-26 62L75 19'));
  }
  c.fillStyle = '#151719';
  c.fillRect(-54, -37, 108, 74);
  panel(c, 125, 57);
  const charge = engine.meleeCharge;
  const stamina = engine.stamina;
  const green = stamina < MELEE.parry ? '#ff735c' : stamina < MELEE.block ? '#ffd077' : '#75f5da';
  function row(at: number, value: number, max: number, color: string) {
    c.fillStyle = '#30444b';
    c.fillRect(-2, at - 4, 56, 8);
    c.fillStyle = color;
    c.fillRect(-2, at - 4, 56 * clamp(value / max, 0, 1), 8);
    c.textAlign = 'right';
    c.fillText(String(Math.floor(value)), -9, at + 1);
  }
  row(-12, engine.hp, engine.maxHp, '#ff9984');
  c.fillRect(-55, -14, 14, 4);
  c.fillRect(-50, -19, 4, 14);
  row(12, stamina, engine.maxStamina, green);
  c.fill(new Path2D('M-47 3L-55 14H-49L-52 22L-41 10H-47L-44 3Z'));
  if (charge) {
    const spend = Math.min(stamina, charge.cost);
    c.fillStyle = '#ffc965';
    c.fillRect(
      -2 + ((stamina - spend) * 56) / engine.maxStamina,
      8,
      (spend * 56) / engine.maxStamina,
      8,
    );
  }
  c.fillStyle = '#061318';
  for (const cost of [MELEE.parry, MELEE.block])
    c.fillRect(-2 + (cost * 56) / engine.maxStamina, 8, 1.5, 8);
  c.restore();
}

// Both blades grow out of the eye. Leave the centre clear except for the
// pin-point pupil so a player can keep aiming at a small hand or head.
let sightShapes: ReturnType<typeof makeSightShapes> | undefined;
function makeSightShapes() {
  return {
    eye: new Path2D('M-14 0Q0-13 14 0Q0 13-14 0ZM-11.3 0Q0 9.6 11.3 0Q0-9.6-11.3 0Z'),
    edge: new Path2D('M-26 12Q-11-10 10-10L3-5.8Q-11-5-26 12ZM26-12Q11 10-10 10L-3 5.8Q11 5 26-12Z'),
    bevel: new Path2D('M-18 8L-10-1L-4-2ZM18-8L10 1L4 2Z'),
    stop: new Path2D('M-20 2Q-7-14 10-7L7-4Q-6-9-20 2ZM20-2Q7 14-10 7L-7 4Q6 9 20-2Z'),
    bars: new Path2D('M-13 .5H-4V3H-13ZM4-3H13V-.5H4Z'),
  };
}

function drawBladeEye(c: Ink, engine: FpsArenaEngine, width: number, height: number,
  preview: ReturnType<FpsArenaEngine['meleePreview']>) {
  const shapes = sightShapes ??= makeSightShapes();
  const enemy = preview.targets.length > 0;
  const blocked = !enemy && preview.obstacles.length > 0;
  const neutral = !enemy && !blocked;
  const tired = engine.meleeExhausted;
  const lowered = tired || !preview.ready && !engine.meleeCharge;
  const scale = clamp(height / 760, .85, 1.55);
  const span = enemy ? 1 + .12 * preview.action.pierceFalloff.length : 1;
  c.save();
  c.translate(width / 2, height / 2);
  c.scale(scale, scale);
  c.globalAlpha = neutral ? .48 : lowered ? .62 : 1;
  c.strokeStyle = '#0b1015';
  c.lineJoin = 'round';
  c.save();
  c.scale(span, tired ? .43 : lowered ? .68 : 1);
  const shape = enemy ? shapes.edge : blocked ? shapes.stop : shapes.eye;
  c.lineWidth = neutral ? 1.6 : 2.6;
  c.stroke(shape);
  c.fillStyle = enemy ? '#ffda70' : blocked ? '#ff8c43' : '#dde7df';
  c.fill(shape, 'evenodd');
  if (!neutral) {
    c.fillStyle = enemy ? '#fffcee' : '#ffc187';
    c.fill(enemy ? shapes.bevel : shapes.bars);
  }
  c.restore();
  c.beginPath();
  c.arc(0, 0, neutral ? 2.5 : 1.95, 0, Math.PI * 2);
  c.lineWidth = 2.4;
  c.stroke();
  c.fillStyle = '#fffef3';
  c.fill();
  c.restore();
}

export function drawMeleeSight(c: Ink, engine: FpsArenaEngine, width: number, height: number, aim?: MeleeAim) {
  const preview = engine.meleePreview(aim);
  if (engine.meleeFeatures.preciseKnifeAim) return drawBladeEye(c, engine, width, height, preview);
  const { action, targets, obstacles, ready } = preview;
  const stab = action.coneHalfAngleDeg < 10;
  const charged = !!engine.meleeCharge;
  const half = action.coneHalfAngleDeg * Math.PI / 180;
  const radius = Math.min(height * .32,width * .24);
  const span = radius * Math.sin(half);
  const base = charged ? 37 : 24;
  const curve = (x:number) => base - .22*(radius-Math.sqrt(Math.max(0,radius*radius-x*x)));
  const path = new Path2D();
  const marks = new Path2D();
  const stops = new Path2D();
  if (stab) {
    const y = charged ? 28 : 8;
    path.moveTo(-5,-y-7); path.lineTo(0,-y-14); path.lineTo(5,-y-7);
    path.moveTo(0,-y-14); path.lineTo(0,-y);
    path.moveTo(0,y); path.lineTo(0,y+10);
  } else {
    path.moveTo(-span,curve(span)-8);
    for (let i=-30;i<=30;i++) path.lineTo(span*i/30,curve(span*i/30));
    path.lineTo(span,curve(span)-8);
  }
  for (const group of [targets,obstacles]) {
    const marked:number[] = [];
    for (const {angle} of group) {
      const x = radius*Math.sin(clamp(angle,-half,half));
      const y = curve(x) + marked.filter(px=>Math.abs(px-x)<12).length*12;
      marked.push(x);
      if (group === targets) {
        marks.moveTo(x,y-6); marks.lineTo(x,y+5);
      } else {
        stops.moveTo(x-8,y+9); stops.lineTo(x+8,y+9);
        stops.moveTo(x-5,y+14); stops.lineTo(x+5,y+14);
      }
    }
  }
  c.save();
  c.translate(width/2,height/2);
  c.lineCap = 'round';
  if (!targets.length && !obstacles.length && !charged) c.globalAlpha = .45;
  function paint(shape:Path2D,color:string,size:number) {
    c.strokeStyle='#101416'; c.lineWidth=size+3; c.stroke(shape);
    c.strokeStyle=color; c.lineWidth=size; c.stroke(shape);
  }
  if (!ready) c.setLineDash([4,5]);
  paint(path,ready ? '#b5fff2' : '#cad0d6',1.8);
  c.setLineDash([]);
  c.globalAlpha = ready ? 1 : .68;
  paint(marks,'#ffdb57',4);
  paint(stops,'#ff8441',3);
  c.fillStyle = '#efffff';
  c.beginPath();
  c.arc(0,0,2.25,0,Math.PI*2);
  c.fill();
  c.restore();
}
