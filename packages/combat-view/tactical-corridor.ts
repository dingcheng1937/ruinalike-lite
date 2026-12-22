import {
  CORRIDOR_CAMERA_SPEC,
  TACTICAL_CORRIDOR_EDGE,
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
): void {
  textures ??= {};
  const [dark, floor, wall, rail] = PALETTES[atmosphere];
  const edge = TACTICAL_CORRIDOR_EDGE;
  const depths = [24, 18, 13, 10, 8, 6, 4.8, 3.8, 3, 2.4, 1.5, .55];
  const ground = (x: number, z: number) => {
    const p = projectTacticalGround(x - player.position, z, width, height, player.crouchProgress);
    // Extend only the wall and floor geometry past the nearest sprite plane.
    const scale = height / (2 * Math.tan(CORRIDOR_CAMERA_SPEC.fovDeg * Math.PI / 360) * z);
    return { ...p, x: width/2 + (x-player.position)*scale, y: p.horizon + (CORRIDOR_CAMERA_SPEC.eyeY - .47*player.crouchProgress)*scale, scale };
  };
  const roof = (x: number, z: number) => {
    const p = ground(x, z);
    return { x: p.x, y: p.y - CORRIDOR_CAMERA_SPEC.ceilingH * p.scale };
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
    if (i % 2 === 0) {
      const leftLight = roof(-0.28, near),
        rightLight = roof(0.28, near);
      line(ctx, leftLight, rightLight, rail, Math.max(2, near < 5 ? 5 : 2));
    }
  }
  ctx.globalAlpha = 0.72;
  for (const divider of [-1.2, 1.2]) {
    const a = ground(divider, 24),
      b = ground(divider, .55);
    line(ctx, a, b, '#e1ab69', 2);

  }
  ctx.globalAlpha = 1;
  ctx.save();
  ctx.globalAlpha = 0.52;
  ctx.fillStyle = dark;
  ctx.fillRect(ground(0, 24).x - width * 0.055, height * 0.38, width * 0.11, height * 0.095);
  ctx.restore();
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
  const color = perfect
    ? '#f9d66b'
    : attack.height === 'high'
      ? '#e9a63a'
      : attack.height === 'low'
        ? '#dc6464'
        : '#f49a58';
  {
    const center = attack.center - player.position;
    const warningDepth = Math.max(4.5, distance);
    const pts = [
      projectTacticalGround(center - attack.halfWidth, warningDepth, width, height, player.crouchProgress),
      projectTacticalGround(center + attack.halfWidth, warningDepth, width, height, player.crouchProgress),
      { x: width/2 + (center+attack.halfWidth)*height*.58, y: height*1.15 },
      { x: width/2 + (center-attack.halfWidth)*height*.58, y: height*1.15 },
    ];
    ctx.save();
    ctx.globalAlpha = perfect ? 0.42 : 0.21;
    fill(ctx, pts, color);
    ctx.globalAlpha = 0.86;
    ctx.strokeStyle = color;
    ctx.lineWidth = perfect ? 3 : 1.5;
    path(ctx, pts);
    ctx.stroke();
    ctx.restore();
  }
}

export function tacticalAttackLabel(attack: TacticalAttack): string {
  return attack.name + (attack.height === 'high' ? ' · 蹲伏' : attack.height === 'low' ? ' · 起身格挡或侧闪' : ' · 移出橙区或格挡');
}
