import type { FpsArenaEngine } from '../../engine/fps-arena-engine.ts';
import { MELEE } from '../../engine/melee.ts';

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
  panel(c, 40, 42);
  c.fillStyle = durability < 10 ? '#ff9168' : '#ffd591';
  c.fillRect(-12, -14, 24, 3);
  c.textAlign = 'center';
  c.fillText(String(durability), 0, 4, 35);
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
  sleeve = false,
) {
  const scale = clamp(height / 720, 0.78, 1.35);
  const x = clamp(anchor.x, 74 * scale, width - 74 * scale);
  const y = clamp(anchor.y, 43 * scale, height - 50 * scale);
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  c.rotate(clamp(anchor.tilt, -0.17, 0.17));
  if (sleeve) {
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

export function drawMeleeSight(c: Ink, engine: FpsArenaEngine, width: number, height: number) {
  const { action, targets, ready } = engine.meleePreview();
  const active = targets.length > 0;
  const charged = !!engine.meleeCharge;
  const single = action.pierceFalloff.length === 0;
  const span = Math.min(width * 0.25, (height * 0.31 * action.coneHalfAngleDeg) / 55);
  const base = charged ? 35 : 18;
  const path = new Path2D();
  const ticks = new Path2D();
  if (single) {
    const y = charged ? 28 : 7;
    path.moveTo(0, -y - 12);
    path.lineTo(0, -y);
    path.moveTo(0, y);
    path.lineTo(0, y + 9);
    if (active) {
      ticks.moveTo(-4, -y - 7);
      ticks.lineTo(0, -y - 12);
      ticks.lineTo(4, -y - 7);
    }
  } else {
    const gap = charged ? 27 : 8;
    const curve = (t: number) => base + 13 - 20 * t * t;
    for (const side of [-1, 1]) {
      path.moveTo(side * gap, curve(gap / span));
      path.quadraticCurveTo(
        (side * (span + gap)) / 2,
        base + 13 - (20 * gap) / span,
        side * span,
        curve(1),
      );
      path.lineTo(side * span, curve(1) - 8);
    }
    const yaw = engine.corridor?.yaw ?? 0;
    const x = engine.corridor?.x ?? 0;
    const marked: number[] = [];
    for (const { foe } of targets) {
      const angle = (Math.atan2((foe.lanePosition ?? 0) - x, foe.distance) * 180) / Math.PI - yaw;
      const t = clamp(angle / action.coneHalfAngleDeg, -1, 1);
      // Stack ticks for enemies in the same lane without shifting their bearing.
      const markX = span * t;
      const y = curve(t) + 14 * marked.filter(px => Math.abs(px - markX) < 6).length;
      marked.push(markX);
      ticks.moveTo(markX, y - 5);
      ticks.lineTo(markX + 2 * t, y + 5);
    }
  }
  c.save();
  c.translate(width / 2, height / 2);
  if (!active) {
    const scale = charged ? 0.82 : 0.46;
    c.scale(scale, scale);
    c.globalAlpha = 0.42;
  }
  c.lineCap = 'round';
  if (!ready) c.setLineDash([4, 6]);
  c.strokeStyle = '#08161b';
  c.lineWidth = 4;
  c.stroke(path);
  c.strokeStyle = ready ? '#abfff1' : '#bfced2';
  c.lineWidth = 2;
  c.stroke(path);
  c.setLineDash([]);
  c.strokeStyle = '#1a1510';
  c.lineWidth = 6;
  c.stroke(ticks);
  c.strokeStyle = ready ? '#ffce6c' : '#adb7b9';
  c.lineWidth = 3;
  c.stroke(ticks);
  c.fillStyle = '#efffff';
  c.beginPath();
  c.arc(0, 0, 2.25, 0, Math.PI * 2);
  c.fill();
  c.restore();
}
