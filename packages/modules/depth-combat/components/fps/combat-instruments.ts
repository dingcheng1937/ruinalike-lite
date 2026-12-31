import type { FpsArenaEngine } from '../../engine/fps-arena-engine.ts';
import { MELEE, type MeleeAim } from '../../engine/melee.ts';
import { litGear } from './industrial-gear.ts';

type Ink = CanvasRenderingContext2D;
type Anchor = { x: number; y: number; tilt: number };
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function panel(c: Ink, width: number, height: number, border = '#58676c', fill = '#081a21') {
  c.beginPath();
  c.roundRect(-width / 2, -height / 2, width, height, 6);
  c.lineWidth = 6;
  c.strokeStyle = '#0a1015';
  c.stroke();
  c.lineWidth = 2.6;
  c.strokeStyle = border;
  c.stroke();
  c.fillStyle = fill;
  c.fill();
  c.textBaseline = 'middle';
  c.font = 'bold 18px Consolas, monospace';
}

// Use the same pivot as the tool and glove. Limit rotation only on the readout.
export function drawCondition(c: Ink, durability: number, tilt: number) {
  c.save();
  c.translate(0, -103);
  c.rotate(clamp(tilt, -0.22, 0.22) - tilt);
  panel(c, 64, 44);
  c.fillStyle = '#495664';
  c.fillRect(-25, 11, 50, 5);
  c.fillStyle = durability < 10 ? '#ff9168' : '#ffd591';
  c.fillRect(-25, 11, durability * 0.5, 5);
  c.textAlign = 'center';
  c.fillText(durability + '%', 0, -4, 52);
  c.restore();
}

export function drawResource(
  c: Ink,
  resource: { main: string; sub: string; empty: boolean },
  x: number,
  y: number,
  width: number,
  height: number,
) {
  c.save();
  const w = Math.max(94, Math.min(190, resource.sub.length * 13 + 20));
  c.translate(clamp(x, w / 2 + 6, width - w / 2 - 6), clamp(y - 24, 38, height - 124));
  panel(c, w, 48);
  c.textAlign = 'center';
  c.fillStyle = resource.empty ? '#ff9168' : '#ecf8fb';
  c.fillText(resource.main, 0, -8, w - 10);
  c.font = '12px system-ui';
  c.fillStyle = '#b9d9de';
  c.fillText(resource.sub, 0, 11, w - 10);
  c.restore();
}

/**
 * Diegetic Left-Wrist Health Monitor (血条放左手).
 * Pulses crimson on damage hit & low HP while riding the left forearm cuff.
 */
export function drawLeftWristHealth(
  c: Ink,
  engine: FpsArenaEngine,
  anchor: Anchor,
  width: number,
  height: number,
  hitPulse = 0,
  now = 0,
) {
  const scale = clamp(height / 720, 0.78, 1.35);
  const x = clamp(anchor.x, 74 * scale, width - 74 * scale);
  const y = clamp(anchor.y, 44 * scale, height - 46 * scale);
  const hpRatio = clamp(engine.hp / Math.max(1, engine.maxHp), 0, 1);
  const lowHp = hpRatio <= 0.35;
  const pulse = hitPulse > 0 ? hitPulse : lowHp ? 0.35 + 0.35 * Math.sin(now * 0.011) : 0;
  const jitterX = hitPulse > 0 ? Math.sin(now * 0.12) * hitPulse * 5 : 0;

  c.save();
  c.translate(x + jitterX, y);
  c.scale(scale, scale);
  c.rotate(clamp(anchor.tilt, -0.22, 0.22));

  // Cuff strap chassis
  c.fillStyle = '#14171a';
  c.fillRect(-58, -24, 116, 48);
  const border = hitPulse > 0.15 ? '#ff5f56' : lowHp ? '#f87171' : '#64748b';
  const bg = hitPulse > 0.15 ? '#2c0b10' : '#09171e';
  panel(c, 128, 42, border, bg);

  // Medical cross icon
  const barColor =
    hitPulse > 0.2 ? '#ff4d4d' : hpRatio <= 0.3 ? '#fb7185' : hpRatio <= 0.6 ? '#fb923c' : '#f87171';
  c.fillStyle = barColor;
  c.fillRect(-55, -3, 14, 4);
  c.fillRect(-50, -8, 4, 14);

  // HP number
  c.textAlign = 'right';
  c.fillStyle = hitPulse > 0.2 ? '#ffe4e6' : '#f8fafc';
  c.fillText(String(Math.ceil(engine.hp)), -7, 1);

  // HP bar track + fill
  c.fillStyle = '#2d1c22';
  c.fillRect(0, -6, 56, 11);
  c.fillStyle = barColor;
  c.fillRect(0, -6, 56 * hpRatio, 11);

  // Damage flash highlight overlay
  if (pulse > 0.05) {
    c.fillStyle = `rgba(255, 84, 84, ${clamp(pulse * 0.35, 0, 0.45)})`;
    c.beginPath();
    c.roundRect(-64, -21, 128, 42, 6);
    c.fill();
  }
  c.restore();
}

/**
 * Diegetic Right-Wrist Stamina Monitor (体力放右手).
 * Displays live stamina, charge cost preview, parry/block thresholds, and spend flare.
 */
export function drawRightWristStamina(
  c: Ink,
  engine: FpsArenaEngine,
  anchor: Anchor,
  width: number,
  height: number,
  sleeve: boolean | { arm: CanvasImageSource; fingers: CanvasImageSource } = false,
  drainPulse = 0,
  showMeter = true,
) {
  const scale = clamp(height / 720, 0.78, 1.35);
  const x = clamp(anchor.x, 74 * scale, width - 74 * scale);
  const y = clamp(anchor.y, 44 * scale, height - 46 * scale);
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  c.rotate(clamp(anchor.tilt, -0.22, 0.22));
  if (typeof sleeve === 'object') {
    c.save();
    c.translate(-84, -25);
    c.rotate(-0.89);
    for (const layer of ['arm', 'fingers'] as const) {
      c.drawImage(litGear(sleeve[layer], layer), -128, -278, 256, 704);
    }
    c.restore();
  } else if (sleeve) {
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
      c.roundRect(-120 + i * 3, -43 + i * 15, 41 - i * 2, 17, 7);
      c.fill();
      c.stroke();
    }
    c.stroke(new Path2D('M-48 45L62 0 M-26 62L75 19'));
  }

  // The split HUD replaces the instrument, not the arm holding it.
  if (!showMeter) {
    c.restore();
    return;
  }
  const charge = engine.meleeCharge;
  const stamina = engine.stamina;
  const staminaRatio = clamp(stamina / Math.max(1, engine.maxStamina), 0, 1);
  const barColor =
    stamina < MELEE.parry ? '#ff735c' : stamina < MELEE.block ? '#ffd077' : '#5ef2d6';
  const border = charge
    ? '#fbbf24'
    : drainPulse > 0.2
      ? '#38bdf8'
      : stamina < MELEE.parry
        ? '#f87171'
        : '#58676c';

  c.fillStyle = '#151719';
  c.fillRect(-58, -24, 116, 48);
  panel(c, 128, 42, border, '#081a21');

  // Stamina bolt icon
  c.fillStyle = barColor;
  c.fill(new Path2D('M-47 -9L-55 2H-49L-52 10L-41 -2H-47L-44 -9Z'));

  // Stamina numeric value
  c.textAlign = 'right';
  c.fillStyle = '#f8fafc';
  c.fillText(String(Math.floor(stamina)), -7, 1);

  // Stamina bar track + fill
  c.fillStyle = '#253940';
  c.fillRect(0, -6, 56, 11);
  c.fillStyle = barColor;
  c.fillRect(0, -6, 56 * staminaRatio, 11);

  // Charge stamina preview segment
  if (charge) {
    const spend = Math.min(stamina, charge.cost);
    c.fillStyle = '#ffc965';
    c.fillRect(
      ((stamina - spend) * 56) / engine.maxStamina,
      -6,
      (spend * 56) / engine.maxStamina,
      11,
    );
  }
  // Parry & block cost ticks
  c.fillStyle = '#061318';
  for (const cost of [MELEE.parry, MELEE.block]) {
    c.fillRect((cost * 56) / engine.maxStamina, -6, 1.6, 11);
  }

  // Active stamina drain flash
  if (drainPulse > 0.05) {
    c.fillStyle = `rgba(250, 204, 21, ${clamp(drainPulse * 0.28, 0, 0.36)})`;
    c.beginPath();
    c.roundRect(-64, -21, 128, 42, 6);
    c.fill();
  }
  c.restore();
}

/** Backward-compatible right-wrist export (delegates to diegetic stamina wrist). */
export function drawWrist(
  c: Ink,
  engine: FpsArenaEngine,
  anchor: Anchor,
  width: number,
  height: number,
  sleeve: boolean | { arm: CanvasImageSource; fingers: CanvasImageSource } = false,
) {
  drawRightWristStamina(c, engine, anchor, width, height, sleeve);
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

function drawBladeEye(
  c: Ink,
  engine: FpsArenaEngine,
  width: number,
  height: number,
  preview: ReturnType<FpsArenaEngine['meleePreview']>,
) {
  const shapes = (sightShapes ??= makeSightShapes());
  const target = preview.targets.length > 0 || !!(engine.corridor?.yard?.fixedBarrel && preview.box);
  const blocked = !target && preview.obstacles.length > 0;
  const neutral = !target && !blocked;
  const tired = engine.meleeExhausted;
  const lowered = tired || (!preview.ready && !engine.meleeCharge);
  const scale = clamp(height / 760, 0.85, 1.55);
  const span = target ? 1 + 0.12 * preview.action.pierceFalloff.length : 1;
  c.save();
  c.translate(width / 2, height / 2);
  c.scale(scale, scale);
  c.globalAlpha = neutral ? 0.48 : lowered ? 0.62 : 1;
  c.strokeStyle = '#0b1015';
  c.lineJoin = 'round';
  c.save();
  c.scale(span, tired ? 0.43 : lowered ? 0.68 : 1);
  const shape = target ? shapes.edge : blocked ? shapes.stop : shapes.eye;
  c.lineWidth = neutral ? 1.6 : 2.6;
  c.stroke(shape);
  c.fillStyle = preview.duel?.zone === 'haft' ? '#ed9951' : preview.duel?.counter ? '#73f1e1'
    : preview.duel?.zone === 'edge' ? '#fff2d6' : target ? '#ffda70' : blocked ? '#ff8c43' : '#dde7df';
  c.fill(shape, 'evenodd');
  if (!neutral) {
    c.fillStyle = target ? '#fffcee' : '#ffc187';
    c.fill(target ? shapes.bevel : shapes.bars);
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

export function drawMeleeSight(
  c: Ink,
  engine: FpsArenaEngine,
  width: number,
  height: number,
  aim?: MeleeAim,
  preview = engine.meleePreview(aim),
) {
  if (engine.meleeFeatures.preciseKnifeAim) return drawBladeEye(c, engine, width, height, preview);
  const { action, targets, obstacles, ready } = preview;
  const stab = action.coneHalfAngleDeg < 10;
  const charged = !!engine.meleeCharge;
  const half = (action.coneHalfAngleDeg * Math.PI) / 180;
  const radius = Math.min(height * 0.32, width * 0.24);
  const span = radius * Math.sin(half);
  const base = charged ? 37 : 24;
  const curve = (x: number) => base - 0.22 * (radius - Math.sqrt(Math.max(0, radius * radius - x * x)));
  const path = new Path2D();
  const marks = new Path2D();
  const stops = new Path2D();
  if (stab) {
    const y = charged ? 28 : 8;
    path.moveTo(-5, -y - 7);
    path.lineTo(0, -y - 14);
    path.lineTo(5, -y - 7);
    path.moveTo(0, -y - 14);
    path.lineTo(0, -y);
    path.moveTo(0, y);
    path.lineTo(0, y + 10);
  } else {
    path.moveTo(-span, curve(span) - 8);
    for (let i = -30; i <= 30; i++) path.lineTo((span * i) / 30, curve((span * i) / 30));
    path.lineTo(span, curve(span) - 8);
  }
  for (const group of [targets, obstacles]) {
    const marked: number[] = [];
    for (const { angle } of group) {
      const x = radius * Math.sin(clamp(angle, -half, half));
      const y = curve(x) + marked.filter((px) => Math.abs(px - x) < 12).length * 12;
      marked.push(x);
      if (group === targets) {
        marks.moveTo(x, y - 6);
        marks.lineTo(x, y + 5);
      } else {
        stops.moveTo(x - 8, y + 9);
        stops.lineTo(x + 8, y + 9);
        stops.moveTo(x - 5, y + 14);
        stops.lineTo(x + 5, y + 14);
      }
    }
  }
  c.save();
  c.translate(width / 2, height / 2);
  c.lineCap = 'round';
  if (!targets.length && !obstacles.length && !charged) c.globalAlpha = 0.45;
  function paint(shape: Path2D, color: string, size: number) {
    c.strokeStyle = '#101416';
    c.lineWidth = size + 3;
    c.stroke(shape);
    c.strokeStyle = color;
    c.lineWidth = size;
    c.stroke(shape);
  }
  if (!ready) c.setLineDash([4, 5]);
  paint(path, ready ? '#b5fff2' : '#cad0d6', 1.8);
  c.setLineDash([]);
  c.globalAlpha = ready ? 1 : 0.68;
  paint(marks, '#ffdb57', 4);
  paint(stops, '#ff8441', 3);
  c.fillStyle = '#efffff';
  c.beginPath();
  c.arc(0, 0, 2.25, 0, Math.PI * 2);
  c.fill();
  c.restore();
}
