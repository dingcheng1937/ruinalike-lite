import type { FpsAimState } from '../../engine/fps-ballistics.ts';
import type { FpsArenaEngine } from '../../engine/fps-arena-engine.ts';
import type { FpsWeaponSpec } from '../../engine/fps-weapons.ts';
import { EXECUTION_CONTACT_MS } from '../../engine/melee.ts';

type Ink = CanvasRenderingContext2D;

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const smooth = (v: number): number => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};

export interface VisorMeleeVfxInput {
  width: number;
  height: number;
  screenAim: { x: number; y: number };
  kind: 'knife' | 'axe' | 'pipe' | 'unarmed';
  guarding: boolean;
  charge: number;
  remaining: number;
  heavy: boolean;
  actionPhase?: string;
  phaseProgress?: number;
  impact?: { kind: string; side: string; timer: number };
  hideLabels?: boolean;
  reducedMotion?: boolean;
  now: number;
}

export interface VisorMovementSignifierInput {
  width: number;
  height: number;
  crouchProgress: number;
  dodging: boolean;
  dodgeDir?: string | null;
  grabWarning: boolean;
  hideLabels?: boolean;
  reducedMotion?: boolean;
  now: number;
}

/**
 * Draws clean, distinct ranged action signifiers:
 * - Warm gold lower-rim muzzle flash + tracer on shot
 * - Bold amber circular reload ring right around reticle (unmistakable vs aiming)
 * - Cyan -> Gold bowstring tension arcs & crossbow auto-cock gauge
 * - Crisp ADS focus convergence brackets
 */
export function drawVisorWeaponDischarge(
  c: Ink,
  width: number,
  height: number,
  weapon: FpsWeaponSpec,
  aim: FpsAimState,
  screenAim: { x: number; y: number },
  drawFraction: number,
  loaded: boolean,
  reducedMotion = false,
  hideLabels = false,
  paintedMuzzle?: { x: number; y: number },
): { x: number; y: number } {
  const ads = clamp01(aim.adsProgress);
  const muzzleX = paintedMuzzle?.x ?? screenAim.x + (1 - ads) * width * 0.08;
  const muzzleY = paintedMuzzle?.y ?? height * (0.92 - ads * 0.05);
  const cx = screenAim.x;
  const cy = screenAim.y;

  // 1. Distinct Shot Discharge: warm gold off-camera muzzle bloom + tracer streak
  if (!paintedMuzzle && aim.flashTimer > 0 && !reducedMotion) {
    const alpha = clamp01(aim.flashTimer / 0.065);
    const color = weapon.flashColor || '#ffbe63';
    c.save();
    c.globalAlpha = alpha * 0.72;
    const r = Math.min(width, height) * (weapon.pellets > 1 ? 0.34 : 0.22);
    const grad = c.createRadialGradient(muzzleX, height * 0.98, 4, muzzleX, height * 0.97, r);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.32, color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = grad;
    c.fillRect(muzzleX - r, height - r, r * 2, r + 10);

    c.strokeStyle = color;
    c.lineWidth = weapon.pellets > 1 ? 3.2 : 2;
    c.beginPath();
    c.moveTo(muzzleX, height * 0.95);
    c.lineTo(muzzleX + (cx - muzzleX) * 0.44, height * 0.95 + (cy - height * 0.95) * 0.44);
    c.stroke();
    c.restore();
  }

  // 2. Distinct Reload / Auto-Cock Signifier right around reticle (Amber-Orange Ring)
  if (aim.reloading && aim.reloadDuration > 0) {
    const pct = clamp01(1 - aim.reloadTimer / aim.reloadDuration);
    const isCrossbow = weapon.id === 'crossbow';
    const r = 30;
    c.save();
    c.translate(cx, cy);
    c.strokeStyle = 'rgba(15, 23, 42, 0.75)';
    c.lineWidth = 6;
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.stroke();

    c.strokeStyle = isCrossbow ? '#38bdf8' : '#fbbf24';
    c.lineWidth = 3.5;
    c.beginPath();
    c.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct);
    c.stroke();

    if (!hideLabels) {
      c.fillStyle = 'rgba(8, 13, 23, 0.86)';
      c.strokeStyle = isCrossbow ? '#38bdf8' : '#fbbf24';
      c.lineWidth = 1.2;
      c.beginPath();
      c.roundRect(-56, r + 8, 112, 20, 4);
      c.fill();
      c.stroke();
      c.fillStyle = isCrossbow ? '#bae6fd' : '#fde68a';
      c.font = 'bold 10.5px "JetBrains Mono", "Microsoft YaHei", monospace';
      c.textAlign = 'center';
      c.fillText(
        isCrossbow ? `↻ 自动上弦 ${Math.round(pct * 100)}%` : `↻ 装填 ${aim.reloadTimer.toFixed(1)}s`,
        0,
        r + 22,
      );
    }
    c.restore();
    return { x: muzzleX, y: muzzleY };
  }

  // 3. Distinct ADS Focus Convergence Arc (when aiming ranged weapons)
  if (ads > 0.25 && weapon.paradigm !== 'melee' && !weapon.drawSeconds) {
    const focusPct = clamp01(aim.focusProgress / 0.85);
    const focused = focusPct >= 0.98;
    const r = 24 + (1 - focusPct) * 14;
    c.save();
    c.translate(cx, cy);
    c.strokeStyle = focused ? 'rgba(250, 204, 21, 0.72)' : 'rgba(248, 250, 252, 0.32)';
    c.lineWidth = focused ? 2 : 1.3;
    for (const s of [-1, 1]) {
      c.beginPath();
      c.arc(0, 0, r, s === -1 ? Math.PI * 0.78 : -Math.PI * 0.22, s === -1 ? Math.PI * 1.22 : Math.PI * 0.22);
      c.stroke();
    }
    c.restore();
  }

  // 4. Distinct Bow Tension Arc (Cyan -> Blazing Gold at Full Draw)
  if (weapon.drawSeconds && drawFraction > 0.01) {
    const pct = clamp01(drawFraction);
    const full = pct >= 0.95;
    const r = 34 - pct * 9;
    c.save();
    c.translate(cx, cy);
    c.strokeStyle = full ? '#fde047' : '#38bdf8';
    c.shadowColor = full ? '#f59e0b' : '#38bdf8';
    c.shadowBlur = full ? 14 : 6;
    c.lineWidth = full ? 3.2 : 2.2;
    for (const side of [-1, 1]) {
      const start = side === -1 ? Math.PI * 0.7 : -Math.PI * 0.3;
      const span = Math.PI * 0.6 * pct;
      c.beginPath();
      c.arc(0, 0, r, start, start + span);
      c.stroke();
    }
    if (!hideLabels) {
      c.fillStyle = 'rgba(8, 13, 23, 0.85)';
      c.strokeStyle = full ? '#fde047' : '#38bdf8';
      c.lineWidth = 1.2;
      c.beginPath();
      c.roundRect(-52, r + 9, 104, 20, 4);
      c.fill();
      c.stroke();
      c.fillStyle = full ? '#fef08a' : '#bae6fd';
      c.font = 'bold 10.5px "JetBrains Mono", "Microsoft YaHei", monospace';
      c.textAlign = 'center';
      c.fillText(full ? '◈ 满弓 · 松手放箭' : `拉弓蓄力 ${Math.round(pct * 100)}%`, 0, r + 23);
    }
    c.restore();
  } else if (!hideLabels && weapon.id === 'crossbow' && !loaded) {
    c.save();
    c.fillStyle = 'rgba(8, 13, 23, 0.82)';
    c.strokeStyle = '#38bdf8';
    c.lineWidth = 1.2;
    c.beginPath();
    c.roundRect(cx - 46, cy + 28, 92, 20, 4);
    c.fill();
    c.stroke();
    c.fillStyle = '#bae6fd';
    c.font = 'bold 10px "JetBrains Mono", "Microsoft YaHei", monospace';
    c.textAlign = 'center';
    c.fillText('弩未上弦 [R]', cx, cy + 41);
    c.restore();
  }

  return { x: muzzleX, y: muzzleY };
}

/**
 * Draws unmistakable, color-coded Movement/Defense state signifiers:
 * - Dodge Dash: Emerald-Green directional speed chevrons
 * - Crouch Evade: Teal lower-edge stance frame + clear badge
 * - Grab Warning: High-contrast Orange-Red Duck Alert
 */
export function drawVisorMovementSignifiers(c: Ink, input: VisorMovementSignifierInput): void {
  const { width, height, crouchProgress, dodging, dodgeDir, grabWarning, reducedMotion, now } = input;
  c.save();

  // 1. Dodge Dash Emerald Chevrons
  if (dodging) {
    const pulse = reducedMotion ? 0.85 : 0.72 + 0.28 * Math.sin(now * 0.04);
    const isLeft = dodgeDir === 'left';
    const isRight = dodgeDir === 'right';
    const isBack = dodgeDir === 'backward';
    const sideX = isLeft ? width * 0.14 : isRight ? width * 0.86 : width * 0.5;
    const sideY = isBack ? height * 0.72 : height * 0.42;

    c.save();
    c.globalAlpha = pulse;
    const edgeGrad = c.createRadialGradient(
      width * 0.5,
      height * 0.5,
      Math.min(width, height) * 0.34,
      width * 0.5,
      height * 0.5,
      width * 0.65,
    );
    edgeGrad.addColorStop(0, 'rgba(16, 185, 129, 0)');
    edgeGrad.addColorStop(1, 'rgba(16, 185, 129, 0.26)');
    c.fillStyle = edgeGrad;
    c.fillRect(0, 0, width, height);

    if (!input.hideLabels) {
      c.fillStyle = 'rgba(6, 36, 30, 0.88)';
      c.strokeStyle = '#34d399';
      c.lineWidth = 1.6;
      c.beginPath();
      c.roundRect(sideX - 66, sideY - 14, 132, 28, 14);
      c.fill();
      c.stroke();

      c.fillStyle = '#6ee7b7';
      c.font = 'bold 12px "JetBrains Mono", "Microsoft YaHei", monospace';
      c.textAlign = 'center';
      const label = isLeft
        ? '◀◀ 左侧闪避'
        : isRight
          ? '右侧闪避 ▶▶'
          : isBack
            ? '▼ 后撤闪避'
            : '▲ 疾冲闪避';
      c.fillText(label, sideX, sideY + 4);
    }
    c.restore();
  }

  // 2. Crouch Evade Teal Stance Bar & Framing
  if (crouchProgress > 0.3) {
    const a = clamp01((crouchProgress - 0.3) / 0.7);
    const barH = Math.round(height * 0.032 * a);
    c.fillStyle = `rgba(13, 60, 62, ${0.42 * a})`;
    c.fillRect(0, 0, width, barH);

    if (!input.hideLabels) {
      const cx = width * 0.5;
      const cy = height - 186;
      c.fillStyle = `rgba(8, 30, 34, ${0.88 * a})`;
      c.strokeStyle = `rgba(45, 212, 191, ${0.9 * a})`;
      c.lineWidth = 1.4;
      c.beginPath();
      c.roundRect(cx - 88, cy - 12, 176, 24, 12);
      c.fill();
      c.stroke();

      c.fillStyle = `rgba(153, 246, 228, ${a})`;
      c.font = 'bold 11px "JetBrains Mono", "Microsoft YaHei", monospace';
      c.textAlign = 'center';
      c.fillText('▼ 蹲伏规避中 · [E] 起身', cx, cy + 4);
    }
  }

  // 3. Urgent Grab Warning (Duck with E!)
  if (grabWarning && !input.hideLabels) {
    const flash = reducedMotion ? 1 : 0.65 + 0.35 * Math.sin(now * 0.035);
    const cx = width * 0.5;
    const cy = height * 0.28;
    c.save();
    c.globalAlpha = flash;
    c.fillStyle = 'rgba(69, 10, 10, 0.9)';
    c.strokeStyle = '#fb923c';
    c.lineWidth = 2;
    c.beginPath();
    c.roundRect(cx - 108, cy - 17, 216, 34, 6);
    c.fill();
    c.stroke();
    c.fillStyle = '#fed7aa';
    c.font = 'bold 13px "JetBrains Mono", "Microsoft YaHei", monospace';
    c.textAlign = 'center';
    c.fillText('⚠ 扑抓预警 · 立即按 [E] 蹲避!', cx, cy + 5);
    c.restore();
  }

  c.restore();
}

/**
 * Renders starkly differentiated Melee & Defense VFX (zero 2D paper-doll hands):
 * - Guard: Steel-Blue Hexagonal Shield Frame
 * - Perfect Parry: Electric-Cyan Double Burst + "[F] 震退" cue
 * - Light Melee: Ice-Blue (#38bdf8) fast crisp razor slash
 * - Heavy Charge & Release: Molten Fire-Gold (#f97316 / #fde047) dual kinetic rails + giant double cleave
 */
export function drawVisorMeleeVfx(c: Ink, input: VisorMeleeVfxInput): void {
  const {
    width,
    height,
    screenAim,
    kind,
    guarding,
    charge,
    remaining,
    heavy,
    actionPhase,
    phaseProgress,
    impact,
    reducedMotion,
    now,
  } = input;

  const cx = screenAim.x;
  const cy = screenAim.y;
  const minDim = Math.min(width, height);

  // 1. Guard (Steel-Blue Shield) vs Perfect Parry (Electric-Cyan Shockwave Burst)
  const parryPulse =
    impact && (impact.kind === 'parry' || impact.kind === 'block') && impact.timer > 0
      ? clamp01(impact.timer / 0.32)
      : 0;
  if (guarding || parryPulse > 0) {
    const isParry = impact?.kind === 'parry' && parryPulse > 0;
    const isBlock = impact?.kind === 'block' && parryPulse > 0;
    const accent = isParry ? '#22d3ee' : isBlock ? '#fbbf24' : '#3b82f6';
    const r = minDim * (isParry ? 0.24 + (1 - parryPulse) * 0.08 : 0.21);

    c.save();
    c.translate(cx, cy + minDim * 0.03);
    c.globalAlpha = isParry ? 0.96 : guarding ? 0.84 : parryPulse * 0.9;
    c.strokeStyle = accent;
    c.shadowColor = accent;
    c.shadowBlur = isParry ? 24 : 10;

    // Hexagonal Aegis Tactical Shield Frame
    c.fillStyle = isParry
      ? 'rgba(34, 211, 238, 0.14)'
      : isBlock
        ? 'rgba(251, 191, 36, 0.14)'
        : 'rgba(59, 130, 246, 0.12)';
    c.lineWidth = isParry ? 4 : 2.6;
    c.beginPath();
    c.moveTo(-r * 0.95, -r * 0.28);
    c.lineTo(-r * 0.52, -r * 0.56);
    c.lineTo(r * 0.52, -r * 0.56);
    c.lineTo(r * 0.95, -r * 0.28);
    c.lineTo(r * 0.74, r * 0.22);
    c.lineTo(-r * 0.74, r * 0.22);
    c.closePath();
    c.fill();
    c.stroke();

    if (isParry) {
      // Expanding electric-cyan parry shock ring
      c.lineWidth = 3 * parryPulse + 1;
      c.beginPath();
      c.arc(0, -r * 0.18, r * (0.7 + (1 - parryPulse) * 0.9), 0, Math.PI * 2);
      c.stroke();
    }

    // Distinct status banner
    if (!input.hideLabels) {
      const label = isParry
        ? '◈ 完美精防！按 [F] 破势震退'
        : isBlock
          ? '🛡 格挡接招成功 (扣体力)'
          : '🛡 战术格挡中 [Space] · 迎击弹反';
      c.font = 'bold 12px "JetBrains Mono", "Microsoft YaHei", monospace';
      const bw = Math.max(180, c.measureText(label).width + 24);
      c.fillStyle = 'rgba(8, 15, 28, 0.9)';
      c.strokeStyle = accent;
      c.lineWidth = 1.5;
      c.beginPath();
      c.roundRect(-bw / 2, -r * 0.56 - 30, bw, 24, 12);
      c.fill();
      c.stroke();

      c.fillStyle = isParry ? '#cffafe' : isBlock ? '#fef3c7' : '#bfdbfe';
      c.textAlign = 'center';
      c.fillText(label, 0, -r * 0.56 - 14);
    }
    c.restore();
  }

  // 2. Heavy Charge Molten Kinetic Rails (clearly distinguished from Light Melee!)
  const windupAmt =
    charge > 0.02
      ? clamp01(charge)
      : actionPhase === 'windup'
        ? clamp01(phaseProgress ?? 0) * 0.65
        : 0;
  if (windupAmt > 0.02 && !guarding) {
    const isCharge = charge > 0.04;
    const full = charge >= 0.94;
    const col = full ? '#fde047' : isCharge ? '#f97316' : '#38bdf8';
    const spread = 62 - windupAmt * 30;
    c.save();
    c.translate(cx, cy);
    c.strokeStyle = col;
    c.shadowColor = col;
    c.shadowBlur = full ? 18 : 8;
    c.lineWidth = full ? 3.5 : isCharge ? 2.6 : 1.8;
    for (const s of [-1, 1]) {
      c.beginPath();
      c.moveTo(s * (spread + 20), -18);
      c.lineTo(s * spread, 0);
      c.lineTo(s * (spread + 20), 18);
      c.stroke();
      if (isCharge) {
        c.beginPath();
        c.moveTo(s * (spread + 30), -11);
        c.lineTo(s * (spread + 12), 0);
        c.lineTo(s * (spread + 30), 11);
        c.stroke();
      }
    }
    if (isCharge && !input.hideLabels) {
      c.fillStyle = 'rgba(28, 12, 4, 0.88)';
      c.strokeStyle = col;
      c.lineWidth = 1.4;
      c.beginPath();
      c.roundRect(-66, 30, 132, 22, 4);
      c.fill();
      c.stroke();
      c.fillStyle = full ? '#fef08a' : '#fed7aa';
      c.font = 'bold 11px "JetBrains Mono", "Microsoft YaHei", monospace';
      c.textAlign = 'center';
      c.fillText(full ? '🔥 满蓄重击 · 松手斩裂!' : `🔥 重击蓄力 ${Math.round(charge * 100)}%`, 0, 45);
    }
    c.restore();
  }

  // 3. Light (Ice-Blue) vs Heavy (Molten Flame-Gold) Pure Blade Slash Arc
  if (remaining > 0.12 && actionPhase !== 'windup' && !guarding) {
    const life = clamp01((remaining - 0.12) / 0.88);
    const sweepT = 1 - life;
    const coreColor = heavy ? '#fef08a' : '#f0f9ff';
    const glowColor = heavy ? '#f97316' : '#38bdf8';

    c.save();
    c.translate(cx, cy);
    c.globalAlpha = Math.pow(life, 0.72);
    c.shadowColor = glowColor;
    c.shadowBlur = reducedMotion ? 6 : heavy ? 28 : 14;

    if (kind === 'knife') {
      const len = minDim * (heavy ? 0.36 : 0.24) * (0.65 + 0.35 * smooth(sweepT * 2.4));
      c.rotate(heavy ? -0.58 : -0.4);
      const grad = c.createLinearGradient(-len, 0, len, 0);
      grad.addColorStop(0, 'rgba(56,189,248,0)');
      grad.addColorStop(0.45, glowColor);
      grad.addColorStop(0.68, coreColor);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = grad;
      c.beginPath();
      c.moveTo(-len, 0);
      c.lineTo(len * 0.18, heavy ? -9 : -5);
      c.lineTo(len, 0);
      c.lineTo(len * 0.18, heavy ? 9 : 5);
      c.closePath();
      c.fill();
      if (heavy) {
        // Second molten cross-slash for heavy thrust
        c.rotate(1.12);
        c.fill();
      }
    } else if (kind === 'axe') {
      const span = minDim * (heavy ? 0.48 : 0.35);
      c.rotate(-0.68);
      const grad = c.createLinearGradient(span, -20, -span, 20);
      grad.addColorStop(0, 'rgba(249,115,22,0)');
      grad.addColorStop(0.32, glowColor);
      grad.addColorStop(0.62, coreColor);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = grad;
      c.beginPath();
      c.moveTo(span, -20);
      c.quadraticCurveTo(0, heavy ? -72 : -52, -span, 14);
      c.quadraticCurveTo(-8, -22, span * 0.92, -4);
      c.closePath();
      c.fill();
      if (heavy) {
        c.strokeStyle = '#fef08a';
        c.lineWidth = 3 * life;
        c.beginPath();
        c.moveTo(span * 0.85, -14);
        c.quadraticCurveTo(0, -54, -span * 0.85, 8);
        c.stroke();
      }
    } else if (kind === 'pipe') {
      const span = minDim * (heavy ? 0.5 : 0.36);
      c.rotate(-0.12);
      const grad = c.createLinearGradient(span, 0, -span, 0);
      grad.addColorStop(0, 'rgba(148,163,184,0)');
      grad.addColorStop(0.38, glowColor);
      grad.addColorStop(0.7, coreColor);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = grad;
      c.beginPath();
      c.moveTo(span, -10);
      c.quadraticCurveTo(0, heavy ? -48 : -32, -span, 12);
      c.quadraticCurveTo(0, -12, span * 0.9, 6);
      c.closePath();
      c.fill();
    } else {
      const r = 20 + sweepT * 68;
      c.strokeStyle = coreColor;
      c.lineWidth = 3.5 * life;
      c.beginPath();
      c.arc(0, 0, r, 0, Math.PI * 2);
      c.stroke();
    }

    // Crisp action type micro-stamp near slash
    c.shadowBlur = 0;
    c.fillStyle = heavy ? '#fef08a' : '#bae6fd';
    if (!input.hideLabels) {
      c.font = 'bold 11px "JetBrains Mono", "Microsoft YaHei", monospace';
      c.textAlign = 'center';
      c.fillText(
        kind === 'unarmed' ? '⚡ 徒手击打' : heavy ? '🔥 重击斩裂' : '⚡ 轻击快斩',
        0,
        -34,
      );
    }

    if (!reducedMotion && life > 0.35) {
      c.strokeStyle = coreColor;
      c.lineWidth = 1.8;
      for (let i = 0; i < (heavy ? 8 : 5); i++) {
        const a = (i * 0.85 + (now % 360) * 0.01) % (Math.PI * 2);
        const r0 = 18 + (1 - life) * 48;
        const r1 = r0 + (heavy ? 22 : 14) * life;
        c.beginPath();
        c.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
        c.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
        c.stroke();
      }
    }
    c.restore();
  }
}

/**
 * Replaces vector boots and mirrored paper-doll execution arms with a high-contrast
 * Sonic Breach Kick (Gold) and Black-Flash Non-Lethal Heavy Finisher Cut-in (Crimson-White).
 */
export function drawVisorInteractionVfx(
  c: Ink,
  engine: FpsArenaEngine,
  width: number,
  height: number,
  anchor?: { x: number; y: number },
  reducedMotion = false,
): void {
  const action = engine.interaction;
  if (!action) return;

  const tx = anchor?.x ?? width * 0.5;
  const ty = anchor?.y ?? height * 0.52;
  const minDim = Math.min(width, height);
  const progress = clamp01(action.ms / Math.max(1, action.duration));

  c.save();

  if (action.kind === 'kick') {
    const contact = EXECUTION_CONTACT_MS.kick;
    const hitT = clamp01((action.ms - (contact - 30)) / Math.max(1, action.duration - contact + 30));
    const preT = clamp01(action.ms / Math.max(1, contact));

    const edge = c.createRadialGradient(tx, ty, minDim * 0.08, tx, ty, width * 0.65);
    edge.addColorStop(0, 'rgba(0,0,0,0)');
    edge.addColorStop(1, 'rgba(9, 13, 22, 0.58)');
    c.fillStyle = edge;
    c.fillRect(0, 0, width, height);

    if (action.ms >= contact - 30) {
      const fade = Math.pow(1 - hitT, 1.35);
      c.strokeStyle = `rgba(253, 224, 71, ${fade * 0.92})`;
      c.shadowColor = '#fbbf24';
      c.shadowBlur = reducedMotion ? 0 : 18;
      c.lineWidth = 4.8 * fade + 1;
      c.beginPath();
      c.arc(tx, ty, 24 + hitT * minDim * 0.3, 0, Math.PI * 2);
      c.stroke();

      c.strokeStyle = `rgba(125, 211, 252, ${fade * 0.72})`;
      c.lineWidth = 2.2 * fade + 0.8;
      c.beginPath();
      c.arc(tx, ty, 12 + hitT * minDim * 0.18, 0, Math.PI * 2);
      c.stroke();

      if (!reducedMotion) {
        for (let i = 0; i < 8; i++) {
          const ang = (i * Math.PI) / 4 + 0.2;
          const r0 = 28 + hitT * 75;
          const r1 = r0 + 38 * fade;
          c.beginPath();
          c.moveTo(tx + Math.cos(ang) * r0, ty + Math.sin(ang) * r0);
          c.lineTo(tx + Math.cos(ang) * r1, ty + Math.sin(ang) * r1);
          c.stroke();
        }
      }
    } else {
      const r = 56 - preT * 28;
      c.strokeStyle = '#fde047';
      c.lineWidth = 2.5;
      c.strokeRect(tx - r, ty - r, r * 2, r * 2);
    }

    if (engine.realtime) {
      c.restore();
      return;
    }
    c.fillStyle = 'rgba(20, 16, 6, 0.88)';
    c.strokeStyle = '#facc15';
    c.lineWidth = 1.4;
    c.beginPath();
    c.roundRect(tx - 115, ty + minDim * 0.18 - 16, 230, 32, 4);
    c.fill();
    c.stroke();
    c.fillStyle = '#fef08a';
    c.font = 'bold 12px "JetBrains Mono", "Microsoft YaHei", monospace';
    c.textAlign = 'center';
    c.fillText('⚡ 破势震退踢 · 击倒创造重创窗口', tx, ty + minDim * 0.18 + 4);
    c.restore();
    return;
  }

  if (action.kind === 'finish') {
    const finishSpec = action.finish ?? engine.proneFinish;
    const contact = EXECUTION_CONTACT_MS.finish;
    const isContacted = action.ms >= contact;
    const lockT = smooth(action.ms / Math.max(1, contact));
    const postT = isContacted
      ? clamp01((action.ms - contact) / Math.max(1, action.duration - contact))
      : 0;

    const flash = isContacted && !reducedMotion ? Math.pow(1 - clamp01(postT * 3.2), 2) : 0;
    const bgAlpha = isContacted ? 0.72 * (1 - postT * 0.55) : 0.35 + lockT * 0.35;
    const vignette = c.createRadialGradient(tx, ty, minDim * 0.06, tx, ty, width * 0.62);
    vignette.addColorStop(0, `rgba(220, 38, 38, ${flash * 0.28})`);
    vignette.addColorStop(0.5, `rgba(8, 10, 16, ${bgAlpha * 0.72})`);
    vignette.addColorStop(1, `rgba(4, 6, 11, ${Math.min(0.92, bgAlpha + 0.18)})`);
    c.fillStyle = vignette;
    c.fillRect(0, 0, width, height);

    const barH = Math.round(height * 0.055 * (isContacted ? 1 - postT * 0.6 : lockT));
    if (barH > 1) {
      c.fillStyle = 'rgba(3, 5, 10, 0.92)';
      c.fillRect(0, 0, width, barH);
      c.fillRect(0, height - barH, width, barH);
    }

    const clampR = isContacted ? 22 + postT * 12 : 76 - lockT * 54;
    const lockColor = isContacted ? '#f87171' : '#facc15';
    c.save();
    c.translate(tx, ty);
    c.strokeStyle = lockColor;
    c.lineWidth = 2.4;
    for (let i = 0; i < 4; i++) {
      c.rotate(Math.PI / 2);
      c.beginPath();
      c.moveTo(clampR, -10);
      c.lineTo(clampR, 10);
      c.moveTo(clampR, 0);
      c.lineTo(clampR + 14, 0);
      c.stroke();
    }
    c.restore();

    if (isContacted) {
      const slashFade = Math.pow(1 - postT, 0.85);
      const span = minDim * 0.44;
      c.save();
      c.translate(tx, ty);
      c.globalAlpha = slashFade;
      c.shadowColor = '#ef4444';
      c.shadowBlur = reducedMotion ? 8 : 26;

      const drawSeverLine = (angle: number, thickness: number, primary: string) => {
        c.save();
        c.rotate(angle);
        const grad = c.createLinearGradient(-span, 0, span, 0);
        grad.addColorStop(0, 'rgba(239,68,68,0)');
        grad.addColorStop(0.28, '#dc2626');
        grad.addColorStop(0.5, primary);
        grad.addColorStop(0.72, '#dc2626');
        grad.addColorStop(1, 'rgba(239,68,68,0)');
        c.fillStyle = grad;
        c.beginPath();
        c.moveTo(-span, 0);
        c.lineTo(0, -thickness);
        c.lineTo(span, 0);
        c.lineTo(0, thickness);
        c.closePath();
        c.fill();
        c.restore();
      };

      if (finishSpec.kind === 'knife') {
        drawSeverLine(-0.56, 7 * slashFade + 1.5, '#ffffff');
        drawSeverLine(0.62, 4.5 * slashFade + 1, '#fecaca');
      } else if (finishSpec.kind === 'stomp') {
        drawSeverLine(Math.PI * 0.5, 9 * slashFade + 2, '#fef08a');
        drawSeverLine(0, 5 * slashFade + 1, '#fca5a5');
      } else {
        drawSeverLine(-0.72, 11 * slashFade + 2, '#ffffff');
      }
      c.restore();
    }

    if (engine.realtime) {
      c.restore();
      return;
    }
    const plateY = Math.min(height - barH - 36, ty + 68);
    c.save();
    c.translate(tx, plateY);
    c.fillStyle = 'rgba(10, 14, 23, 0.9)';
    c.strokeStyle = isContacted ? '#ef4444' : '#facc15';
    c.lineWidth = 1.6;
    c.beginPath();
    c.roundRect(-146, -19, 292, 38, 5);
    c.fill();
    c.stroke();

    c.fillStyle = isContacted ? '#fecaca' : '#fef08a';
    c.font = 'bold 12px "JetBrains Mono", "Microsoft YaHei", monospace';
    c.textAlign = 'center';
    const costLabel = finishSpec.cost > 0 ? `耐久 -${finishSpec.cost}` : '零耐久';
    const foeHpNote =
      engine.rpgCombatMode && isContacted
        ? `剩余HP ${Math.max(1, Math.ceil(action.foe.hp))}/${action.foe.spec.maxHp}`
        : engine.rpgCombatMode
          ? '高额重创 · 不致死'
          : costLabel;
    c.fillText(`◈ ${finishSpec.label}重创 · ${foeHpNote}`, 0, 4);
    c.restore();

    c.restore();
    return;
  }

  // Grapple / Escape Visor Hazard Clamp
  const pulse = reducedMotion ? 0.75 : 0.55 + 0.45 * Math.sin(action.ms * 0.025);
  const hazard = c.createRadialGradient(
    width * 0.5,
    height * 0.5,
    minDim * 0.2,
    width * 0.5,
    height * 0.5,
    width * 0.65,
  );
  hazard.addColorStop(0, 'rgba(0,0,0,0)');
  hazard.addColorStop(1, `rgba(153, 27, 27, ${0.46 * pulse})`);
  c.fillStyle = hazard;
  c.fillRect(0, 0, width, height);

  if (engine.realtime) {
    // The full-size escape prompt is owned by SpectrumRunView.
    c.restore();
    return;
  }
  const strugglePct = clamp01(engine.struggleProgress / 100);
  const cx = width * 0.5;
  const cy = height * 0.62;
  c.fillStyle = 'rgba(15, 23, 42, 0.92)';
  c.strokeStyle = action.kind === 'escape' ? '#34d399' : '#ef4444';
  c.lineWidth = 2;
  c.beginPath();
  c.roundRect(cx - 135, cy - 26, 270, 52, 6);
  c.fill();
  c.stroke();

  c.fillStyle = action.kind === 'escape' ? '#6ee7b7' : '#fca5a5';
  c.font = 'bold 12px "JetBrains Mono", "Microsoft YaHei", monospace';
  c.textAlign = 'center';
  c.fillText(
    action.kind === 'escape'
      ? '◈ 挣脱成功！反制推开敌人'
      : '⚠ 抓抱压制 · 快速连按 [F] 挣脱',
    cx,
    cy - 6,
  );

  c.fillStyle = 'rgba(30, 41, 59, 0.9)';
  c.fillRect(cx - 115, cy + 7, 230, 9);
  c.fillStyle = action.kind === 'escape' ? '#34d399' : '#f87171';
  c.fillRect(cx - 115, cy + 7, 230 * (action.kind === 'escape' ? 1 - progress : strugglePct), 9);

  c.restore();
}
