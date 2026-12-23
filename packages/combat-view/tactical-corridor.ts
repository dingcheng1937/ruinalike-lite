import {
  TACTICAL_ROOMS,
  type TacticalRoom,
  projectTacticalGround,
} from '../combat-space/tactical-projection';
import type { TacticalAttack, TacticalPlayer } from '../combat-core/tactical';

type Point = { x: number; y: number };
type Atmosphere = 'standard' | 'blackout' | 'red_alert' | 'cryo' | 'storm';
type Style = 'realistic' | 'ps1_retro' | 'comic_ink';
export type TacticalCorridorTextures = Partial<
  Record<'floor' | 'wall' | 'ceiling' | 'pillar' | 'door', HTMLImageElement>
>;

const PALETTES: Record<Atmosphere, readonly [string, string, string, string]> = {
  standard: ['#080e13', '#394745', '#293537', '#8caaa5'],
  blackout: ['#060a0f', '#1f2d31', '#142026', '#638787'],
  red_alert: ['#170b10', '#503734', '#33262b', '#c2715b'],
  cryo: ['#081727', '#405868', '#243c50', '#99cdec'],
  storm: ['#111523', '#494c68', '#2e354c', '#a4aedc'],
};

function path(ctx: CanvasRenderingContext2D, points: readonly Point[]): void {
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
}

function fill(ctx: CanvasRenderingContext2D, points: readonly Point[], style: string): void {
  path(ctx, points);
  ctx.fillStyle = style;
  ctx.fill();
}

function panel(
  ctx: CanvasRenderingContext2D,
  points: readonly Point[],
  color: string,
  texture: HTMLImageElement | undefined,
  opacity: number,
): void {
  fill(ctx, points, color);
  if (!texture?.complete || texture.naturalWidth === 0) return;
  const x = Math.min(...points.map((p) => p.x));
  const y = Math.min(...points.map((p) => p.y));
  const width = Math.max(...points.map((p) => p.x)) - x;
  const height = Math.max(...points.map((p) => p.y)) - y;
  if (width < 1 || height < 1) return;
  ctx.save();
  path(ctx, points);
  ctx.clip();
  ctx.globalAlpha *= opacity;
  ctx.drawImage(texture, x, y, width, height);
  ctx.restore();
}

function line(ctx: CanvasRenderingContext2D, a: Point, b: Point, color: string, width = 1): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

/** Fixed-Z player and ground-attached targets use the identical perspective mapping. */
export function drawTacticalCorridor(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  atmosphere: Atmosphere,
  style: Style,
  textures: TacticalCorridorTextures | undefined,
  player: TacticalPlayer,
  room: TacticalRoom = 'corridor',
): void {
  textures ??= {};
  const [dark, floor, wall, rail] = PALETTES[atmosphere];
  const { edge, ceiling } = TACTICAL_ROOMS[room];
  const depths = [24, 18, 13, 10, 8, 6, 4.8, 3.8, 3, 2.4, 1.5, .55];
  const ground = (x: number, z: number) => projectTacticalGround(x-player.position, z, width, height, player.crouchProgress, .55);
  const roof = (x: number, z: number) => {
    const p = ground(x, z);
    return { x: p.x, y: p.y - ceiling * p.scale };
  };
  ctx.fillStyle = dark;
  ctx.fillRect(-width, -height, width * 3, height * 3);
  const rear = [
    roof(-edge, depths[0]),
    roof(edge, depths[0]),
    ground(edge, depths[0]),
    ground(-edge, depths[0]),
  ];
  panel(ctx, rear, wall, textures.door, 0.35);

  for (let i = 0; i < depths.length - 1; i++) {
    const far = depths[i];
    const near = depths[i + 1];
    const fl = ground(-edge, far),
      fr = ground(edge, far);
    const nl = ground(-edge, near),
      nr = ground(edge, near);
    const ft = roof(-edge, far),
      ftr = roof(edge, far);
    const nt = roof(-edge, near),
      ntr = roof(edge, near);
    ctx.globalAlpha = 0.64 + (i / depths.length) * 0.36;
    const textureOpacity = style === 'comic_ink' ? 0.4 : 0.45 + (i / depths.length) * 0.3;
    panel(ctx, [fl, fr, nr, nl], i % 2 === 0 ? floor : wall, textures.floor, textureOpacity);
    panel(ctx, [ft, fl, nl, nt], wall, textures.wall, textureOpacity);
    panel(ctx, [ftr, fr, nr, ntr], wall, textures.wall, textureOpacity);
    panel(ctx, [ft, ftr, ntr, nt], i % 2 ? wall : dark, textures.ceiling, textureOpacity * 0.75);
    ctx.globalAlpha = 1;
    const seam = style === 'comic_ink' ? '#080c0f' : 'rgba(4,10,14,.72)';
    line(ctx, nl, nr, seam, style === 'comic_ink' ? 3 : 1.5);
    line(ctx, nt, nl, seam, 3);
    line(ctx, ntr, nr, seam, 3);
    ctx.globalAlpha = 0.55;
    line(
      ctx,
      { x: fl.x, y: fl.y - fl.scale * 0.65 },
      { x: nl.x, y: nl.y - nl.scale * 0.65 },
      rail,
      2,
    );
    line(
      ctx,
      { x: fr.x, y: fr.y - fr.scale * 0.65 },
      { x: nr.x, y: nr.y - nr.scale * 0.65 },
      rail,
      2,
    );
    ctx.globalAlpha = 1;
    if (room === 'corridor' && i % 2 === 0) {
      const leftLight = roof(-0.28, near),
        rightLight = roof(0.28, near);
      line(ctx, leftLight, rightLight, rail, Math.max(2, near < 5 ? 5 : 2));
    }
  }
  ctx.globalAlpha = 1;
  ctx.save();
  if (room !== 'corridor') {
    drawHall(ctx, ground, room, rail, textures);
    ctx.restore();
    return;
  }
  ctx.globalAlpha = 0.52;
  ctx.fillStyle = dark;
  ctx.fillRect(ground(0, 24).x - width * 0.055, height * 0.38, width * 0.11, height * 0.095);
  ctx.restore();
}

/** Structural bays, lights and markings are all in world metres, including the floor stripes. */
function drawHall(
  ctx: CanvasRenderingContext2D,
  ground: (x: number, z: number) => Point & { scale: number },
  room: 'loading' | 'junction',
  rail: string,
  textures: TacticalCorridorTextures,
) {
  const { edge, ceiling } = TACTICAL_ROOMS[room];
  const loading = room === 'loading';
  const accent = loading ? '#e6af56' : '#f16645';
  const at = (x: number, z: number, h: number) => {
    const p = ground(x,z);
    return { x: p.x, y: p.y - h*p.scale };
  };
  const face = (x: number, z: number, w: number, h: number, base = 0) =>
    [at(x,z,base+h), at(x+w,z,base+h), at(x+w,z,base), at(x,z,base)];
  const slab = (x: number, z: number, w: number, d: number, h = 0) =>
    [at(x,z,h), at(x+w,z,h), at(x+w,z+d,h), at(x,z+d,h)];
  const glow = (p: Point, r: number, color: string) => {
    const g = ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(12,26,34,0)');
    ctx.fillStyle = g;
    ctx.fillRect(p.x-r,p.y-r,r*2,r*2);
  };

  // Recessed roller shutters, clerestory panes and stencilled bay numbers.
  const back = loading ? 16 : 13;
  panel(ctx, face(-edge,back,edge*2,ceiling), '#27353b', textures.wall, .44);
  for (const side of [-1, 1]) {
    const x = side * edge * .48;
    const w = edge * .66;
    if (!loading) {
      // A sealed blast gate with flanking recesses on the final line.
      const gateX = side < 0 ? -1.72 : .025;
      const inset = side < 0 ? -4.24 : 2.25;
      fill(ctx, face(inset,back,2,3.2), '#101c24');
      for (let i=0; i<5; i++) {
        fill(ctx, face(inset+.12,back,1.76,.055,.46+i*.54), '#304650');
      }
      panel(ctx, face(gateX,back,1.7,3.4), '#465052', textures.door, .4);
      for (let i=0;i<3;i++) {
        fill(ctx, face(gateX+.12,back,1.45,.87,.17+i*1.02), '#15242aa6');
        line(ctx,at(gateX+.12,back,.17+i*1.02),at(gateX+1.57,back,1.04+i*1.02),'#647378',4);
      }
      fill(ctx, face(gateX,back,1.7,.17,1.42), accent);
      fill(ctx, face(inset-.09,back,2.2,.13,3.32), '#fe7752');
      glow(at(inset+1,back,3.4),120,'#ff563a88');
      fill(ctx, face(side*1.96-.14,back,.28,3.78), '#151c22');
      continue;
    }
    fill(ctx, face(x-w/2-.12,back,w+.24,3.32), '#101a20');
    for (let i=0; i<17; i++) {
      fill(ctx, face(x-w/2,back,w,.166,i*.18), i<4 ? '#233038' : '#384a50');
    }
    fill(ctx, face(x-w/2,back,w,.06,3.13), accent);
    const label = at(x,back,1.65);
    ctx.fillStyle = '#adbdba88';
    ctx.font = '900 ' + Math.round(ground(x,back).scale*.83) + 'px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(side < 0 ? '01' : '02',label.x,label.y);
    for (let i=0; i<6; i++) {
      fill(ctx, face(x-w/2+i*w/6,back,w/6-.06,ceiling-3.95,3.52), i%3 ? '#91b2be' : '#617c89');
    }
    glow(at(x,back,3.65), 145, '#b7e7ff42');
  }
  if (!loading) {
    fill(ctx, face(-1.83,back,3.66,.55,3.4),'#151a1f');
    const sign = at(0,back,3.51);
    ctx.font = 'bold 19px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffbb8e';
    ctx.fillText('SECTOR  03', sign.x, sign.y);
  }
  for (const side of [-1,1]) {
    const x = side*(edge*.48);
    fill(ctx, slab(x-.05,1,.1,back-1), '#0e131c88');
    fill(ctx, slab(x,1,.054,back-1), accent+'aa');
    for (let z=2; z<back; z+=2) {
      fill(ctx, slab(x-.16,z,.32,.062), '#e1cf9a8c');
      fill(ctx, slab(side*1.92,z,.045,.62), '#b8cecb62');
    }
  }
  for (const z of (loading ? [15,11,7,3.8] : [12,8,4.6])) {
    const scale = ground(0,z).scale;
    const span = edge-.62;
    fill(ctx, face(-span,z,span*2,.28,ceiling-.42), '#101c22');
    fill(ctx, face(-span,z,span*2,.035,ceiling-.42), '#577079');
    for (const side of [-1,1]) {
      const x = side * span;
      const w = .48;
      // Side braces and striped impact guards sit outside the combat lanes.
      const col = x-w/2;
      fill(ctx, slab(x-.6,z-.16,1.2,.5), '#080e13aa');
      panel(ctx, face(col,z,w,ceiling), '#293940', textures.pillar, .45);
      fill(ctx, face(col,z,.065,ceiling), '#9db3b885');
      fill(ctx, face(col+w-.07,z,.07,ceiling), '#0a1218');
      fill(ctx, face(col,z,w,1.18), '#182025');
      for (let j=0;j<4;j++) {
        const h = j*.26;
        fill(ctx, [at(col,z,h),at(col+w,z,h+.23),at(col+w,z,h+.35),at(col,z,h+.12)], accent);
      }
      line(ctx, at(x,z,ceiling-1.45),at(x-side*1.24,z,ceiling-.3),'#172026',scale*.14);
      const light = side * span * .52;
      const y = ceiling-.62;
      fill(ctx, face(light-1,z,2,.13,y), '#162027');
      fill(ctx, face(light-.9,z,1.8,.06,y), '#dcf6fa');
      glow(at(light,z,y),scale*1.7,rail+'66');
      glow(at(light,z,0),scale*2.2,rail+'26');
    }
  }
  // Striped safety threshold and inset floor drain.
  const threshold = loading ? 6.2 : 4.9;
  fill(ctx, slab(-edge,threshold,2*edge,.27),'#101a20bb');
  for (let x=-edge; x<edge-.3; x+=.48) {
    fill(ctx, [at(x,threshold,0),at(x+.21,threshold,0),at(x+.38,threshold+.27,0),at(x+.17,threshold+.27,0)],accent+'94');
  }
  fill(ctx, slab(-edge,threshold+.35,2*edge,.04), '#b2c5c979');
}

export function drawTacticalAttack(
  ctx: CanvasRenderingContext2D,
  attack: TacticalAttack,
  distance: number,
  width: number,
  height: number,
  perfect: boolean,
  player: TacticalPlayer,
): void {
  // Keep corridor floor clean in RE4R immersion mode; only show a subtle rim cue when very close or in parry window.
  if (!perfect && distance > 4.2 && attack.name !== '飞斧') return;
  const color = perfect ? '#fef08a' : attack.isGrab ? '#f97316' : '#ef4444';
  const center = attack.center - player.position;
  const warningDepth = Math.max(4.5, distance);
  const pts = [
    projectTacticalGround(center - attack.halfWidth, warningDepth, width, height, player.crouchProgress),
    projectTacticalGround(center + attack.halfWidth, warningDepth, width, height, player.crouchProgress),
    { x: width / 2 + (center + attack.halfWidth) * height * 0.58, y: height * 1.15 },
    { x: width / 2 + (center - attack.halfWidth) * height * 0.58, y: height * 1.15 },
  ];
  ctx.save();
  ctx.globalAlpha = perfect ? 0.14 : 0.07;
  fill(ctx, pts, color);
  ctx.restore();
}

export function tacticalAttackLabel(attack: TacticalAttack): string {
  if (attack.name === '飞斧') return '飞斧 · 射落/弹反/蹲躲';
  if (attack.isGrab) return '扑抓 · 蹲伏/弹反';
  return attack.name + ' · 弹反/后撤';
}
