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
  textures: TacticalCorridorTextures = {},
): void {
  const [dark, floor, wall, rail] = PALETTES[atmosphere];
  const edge = TACTICAL_CORRIDOR_EDGE;
  const depths = [24, 18, 13, 10, 8, 6, 4.8, 3.8, 3, 2.4, 1.5];
  const ground = (x: number, z: number) => projectTacticalGround(x, z, width, height);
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
  const left = ground(-edge, 1.5),
    right = ground(edge, 1.5);
  panel(
    ctx,
    [left, right, { x: width * 1.5, y: height * 1.8 }, { x: -width * 0.5, y: height * 1.8 }],
    floor,
    textures.floor,
    style === 'comic_ink' ? 0.4 : 0.65,
  );
  ctx.globalAlpha = 0.72;
  for (const divider of [-1.5, -0.5, 0.5, 1.5]) {
    const a = ground(divider, 24),
      b = ground(divider, 1.5);
    line(ctx, a, b, divider === -0.5 || divider === 0.5 ? rail : '#151f21', 2);
    line(ctx, b, { x: width / 2 + (b.x - width / 2) * 2.5, y: height * 1.55 }, rail, 2);
  }
  ctx.globalAlpha = 1;
  ctx.save();
  ctx.globalAlpha = 0.52;
  ctx.fillStyle = dark;
  ctx.fillRect(width / 2 - width * 0.055, height * 0.38, width * 0.11, height * 0.095);
  ctx.restore();
}

export function drawTacticalAttack(
  ctx: CanvasRenderingContext2D,
  attack: TacticalAttack,
  distance: number,
  width: number,
  height: number,
  perfect: boolean,
): void {
  const color = perfect
    ? '#f9d66b'
    : attack.height === 'high'
      ? '#e9a63a'
      : attack.height === 'low'
        ? '#dc6464'
        : '#f49a58';
  for (const lane of attack.lanes) {
    const warningDepth = Math.max(4.5, distance);
    const pts = [
      projectTacticalGround(lane - 0.5, warningDepth, width, height),
      projectTacticalGround(lane + 0.5, warningDepth, width, height),
      projectTacticalGround(lane + 0.5, 1.5, width, height),
      projectTacticalGround(lane - 0.5, 1.5, width, height),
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
  const coverage =
    attack.lanes.length === 3
      ? '全轨'
      : attack.lanes.map((lane) => (lane === -1 ? '左' : lane === 0 ? '中' : '右')).join('·') +
        '轨';
  return `${coverage} · ${attack.height === 'high' ? '高位 / 蹲伏' : attack.height === 'low' ? '低扫 / 蹲伏易伤' : '中位 / 换轨'}`;
}

/** User's upper-body shoulder prototype, rendered as an original tactical silhouette. */
export function drawShoulderAvatar(
  ctx: CanvasRenderingContext2D,
  player: TacticalPlayer,
  laneScreenX: number,
  width: number,
  height: number,
  ads: number,
  aimX: number,
  recoil: number,
): Point {
  const scale = Math.max(0.65, height / 670);
  const side = player.position > 0.35 ? -1 : 1;
  const centerX = Math.max(
    75 * scale,
    Math.min(width - 75 * scale, laneScreenX - side * 62 * scale),
  );
  const baseY = height - 14 + (player.crouchProgress * 60 + ads * 32) * scale;
  const muzzle = { x: centerX + side * 62 * scale, y: baseY - 89 * scale };
  if (ads >= 0.995) return muzzle;
  ctx.save();
  ctx.globalAlpha = 1 - ads;
  ctx.translate(centerX, baseY);
  ctx.scale(scale, scale);
  ctx.rotate((player.moving ? player.lane - player.position : 0) * 0.08);

  const torso = [
    { x: -53, y: 10 },
    { x: -49, y: -83 },
    { x: -26, y: -111 },
    { x: 28, y: -111 },
    { x: 50, y: -82 },
    { x: 55, y: 10 },
  ];
  fill(ctx, torso, '#252e30');
  ctx.strokeStyle = '#080d10';
  ctx.lineWidth = 3;
  path(ctx, torso);
  ctx.stroke();
  fill(
    ctx,
    [
      { x: -48, y: -80 },
      { x: -36, y: -103 },
      { x: -15, y: -101 },
      { x: -21, y: -73 },
    ],
    '#49575a',
  );
  fill(
    ctx,
    [
      { x: 48, y: -80 },
      { x: 36, y: -103 },
      { x: 15, y: -101 },
      { x: 21, y: -73 },
    ],
    '#49575a',
  );
  ctx.fillStyle = '#121b20';
  ctx.fillRect(-29, -94, 58, 85);
  ctx.strokeStyle = '#59666a';
  ctx.lineWidth = 2;
  ctx.strokeRect(-27, -92, 54, 81);
  for (const y of [-75, -57, -39]) {
    ctx.fillStyle = '#384549';
    ctx.fillRect(-24, y, 48, 6);
  }
  ctx.fillStyle = '#93b49e';
  ctx.fillRect(12, -84, 7, 4);
  ctx.fillStyle = '#171f25';
  ctx.fillRect(-13, -124, 26, 18);
  ctx.beginPath();
  ctx.ellipse(0, -143, 24, 27, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#415052';
  ctx.fillRect(-20, -151, 40, 12);
  ctx.fillStyle = '#71817d';
  ctx.fillRect(-17, -154, 34, 3);
  ctx.save();
  ctx.translate(side * 40, -92);
  ctx.rotate(Math.max(-0.36, Math.min(0.36, (aimX - laneScreenX) / width)));
  ctx.fillStyle = '#344247';
  ctx.fillRect(side < 0 ? -30 : 0, -10, 30, 21);
  ctx.fillStyle = '#6a797a';
  ctx.fillRect(side < 0 ? -46 : 18, -12 + recoil * 5, 28, 11);
  ctx.fillStyle = '#10181c';
  ctx.fillRect(side < 0 ? -49 : 43, -13, 6, 14);
  ctx.restore();
  ctx.restore();
  return muzzle;
}
