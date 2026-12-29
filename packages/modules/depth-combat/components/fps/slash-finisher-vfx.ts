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
  reducedMotion?: boolean;
  now: number;
}

/**
 * Draws clean, off-camera lower-rim muzzle flash & bow/crossbow tension cues
 * without any 2D paper-doll hands or blocky polygon gun sleeves.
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
): { x: number; y: number } {
  const ads = clamp01(aim.adsProgress);
  const muzzleX = screenAim.x + (1 - ads) * width * 0.08;
  const muzzleY = height * (0.94 - ads * 0.05);

  // Subtle off-screen lower-edge muzzle flash bloom on shot
  if (aim.flashTimer > 0 && !reducedMotion) {
    const alpha = clamp01(aim.flashTimer / 0.065);
    const color = weapon.flashColor || '#ffbe63';
    c.save();
    c.globalAlpha = alpha * 0.65;
    const r = Math.min(width, height) * (weapon.pellets > 1 ? 0.34 : 0.22);
    const grad = c.createRadialGradient(muzzleX, height * 0.99, 4, muzzleX, height * 0.98, r);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.32, color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = grad;
    c.fillRect(muzzleX - r, height - r, r * 2, r + 10);

    // Directional tracer streak toward reticle
    c.strokeStyle = color;
    c.lineWidth = weapon.pellets > 1 ? 3 : 1.8;
    c.beginPath();
    c.moveTo(muzzleX, height * 0.96);
    c.lineTo(
      muzzleX + (screenAim.x - muzzleX) * 0.42,
      height * 0.96 + (screenAim.y - height * 0.96) * 0.42,
    );
    c.stroke();
    c.restore();
  }

  // Clean geometric bow draw / crossbow tension arcs around reticle (zero fake hands)
  if (weapon.drawSeconds && drawFraction > 0.01) {
    const pct = clamp01(drawFraction);
    const cx = screenAim.x;
    const cy = screenAim.y;
    const r = 30 - pct * 7;
    c.save();
    c.strokeStyle = pct >= 0.95 ? '#fde047' : '#38bdf8';
    c.lineWidth = pct >= 0.95 ? 2.8 : 2;
    for (const side of [-1, 1]) {
      const start = side === -1 ? Math.PI * 0.72 : -Math.PI * 0.28;
      const span = Math.PI * 0.56 * pct;
      c.beginPath();
      c.arc(cx, cy, r, start, start + span);
      c.stroke();
    }
    if (pct >= 0.96) {
      c.fillStyle = '#fde047';
      c.font = 'bold 10px "JetBrains Mono", Consolas, monospace';
      c.textAlign = 'center';
      c.fillText('FULL DRAW', cx, cy + r + 15);
    }
    c.restore();
  } else if (weapon.id === 'crossbow' && !loaded && aim.reloading) {
    const pct = aim.reloadDuration > 0 ? clamp01(1 - aim.reloadTimer / aim.reloadDuration) : 0;
    const cx = screenAim.x;
    const cy = screenAim.y + 34;
    c.save();
    c.fillStyle = 'rgba(15, 23, 42, 0.78)';
    c.fillRect(cx - 34, cy - 4, 68, 6);
    c.fillStyle = '#38bdf8';
    c.fillRect(cx - 33, cy - 3, 66 * pct, 4);
    c.fillStyle = '#bae6fd';
    c.font = 'bold 9.5px "JetBrains Mono", Consolas, monospace';
    c.textAlign = 'center';
    c.fillText('AUTO-COCK', cx, cy + 13);
    c.restore();
  }

  return { x: muzzleX, y: muzzleY };
}

/**
 * Renders pure blade-energy slash arcs, charge convergence rails, and Aegis guard barriers
 * in place of 2D paper-doll melee arms.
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

  // 1. Tactical Aegis Guard / Parry Deflection Arc
  const parryPulse =
    impact && (impact.kind === 'parry' || impact.kind === 'block') && impact.timer > 0
      ? clamp01(impact.timer / 0.32)
      : 0;
  if (guarding || parryPulse > 0) {
    const isParry = impact?.kind === 'parry' && parryPulse > 0;
    const accent = isParry ? '#67e8f9' : parryPulse > 0 ? '#fbbf24' : '#38bdf8';
    const r = minDim * (0.19 - parryPulse * 0.02);
    c.save();
    c.translate(cx, cy + minDim * 0.04);
    c.globalAlpha = isParry ? 0.95 : guarding ? 0.72 : parryPulse * 0.85;
    c.strokeStyle = accent;
    c.shadowColor = accent;
    c.shadowBlur = isParry ? 20 : 8;
    c.lineWidth = isParry ? 4 : 2.4;

    c.beginPath();
    c.arc(0, r * 0.55, r, -Math.PI * 0.74, -Math.PI * 0.26);
    c.stroke();

    c.lineWidth = 1.4;
    c.beginPath();
    c.arc(0, r * 0.55, r + 9, -Math.PI * 0.68, -Math.PI * 0.32);
    c.stroke();

    c.fillStyle = accent;
    c.font = 'bold 10.5px "JetBrains Mono", Consolas, monospace';
    c.textAlign = 'center';
    c.fillText(
      isParry ? '◈ AEGIS PARRY // 精防破势' : 'AEGIS GUARD // 战术格挡',
      0,
      -r * 0.48,
    );
    c.restore();
  }

  // 2. Kinetic Charge / Windup Convergence Rails
  const windupAmt =
    charge > 0.02
      ? clamp01(charge)
      : actionPhase === 'windup'
        ? clamp01(phaseProgress ?? 0) * 0.65
        : 0;
  if (windupAmt > 0.02 && !guarding) {
    const full = charge >= 0.94;
    const col = full ? '#fde047' : '#f59e0b';
    const spread = 54 - windupAmt * 26;
    c.save();
    c.translate(cx, cy);
    c.strokeStyle = col;
    c.shadowColor = col;
    c.shadowBlur = full ? 14 : 5;
    c.lineWidth = full ? 2.8 : 2;
    for (const s of [-1, 1]) {
      c.beginPath();
      c.moveTo(s * (spread + 16), -14);
      c.lineTo(s * spread, 0);
      c.lineTo(s * (spread + 16), 14);
      c.stroke();
    }
    if (charge > 0.05) {
      c.fillStyle = col;
      c.font = 'bold 10px "JetBrains Mono", Consolas, monospace';
      c.textAlign = 'center';
      const pulse = full && !reducedMotion ? ` ◈` : '';
      c.fillText(`KINETIC ${Math.round(charge * 100)}%${pulse}`, 0, 36);
    }
    c.restore();
  }

  // 3. Razor-Sharp Pure Blade Slash / Thrust Arc (No Hands)
  if (remaining > 0.12 && actionPhase !== 'windup' && !guarding) {
    const life = clamp01((remaining - 0.12) / 0.88);
    const sweepT = 1 - life;
    const coreColor = heavy ? '#fef08a' : '#f8fafc';
    const glowColor = heavy ? '#f97316' : '#38bdf8';

    c.save();
    c.translate(cx, cy);
    c.globalAlpha = Math.pow(life, 0.75);
    c.shadowColor = glowColor;
    c.shadowBlur = reducedMotion ? 6 : heavy ? 24 : 14;

    if (kind === 'knife') {
      // Precision stiletto cross-pierce streak through target center
      const len = minDim * (heavy ? 0.34 : 0.24) * (0.65 + 0.35 * smooth(sweepT * 2.4));
      const angle = heavy ? -0.58 : -0.42;
      c.rotate(angle);
      const grad = c.createLinearGradient(-len, 0, len, 0);
      grad.addColorStop(0, 'rgba(56,189,248,0)');
      grad.addColorStop(0.45, glowColor);
      grad.addColorStop(0.68, coreColor);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = grad;
      c.beginPath();
      c.moveTo(-len, 0);
      c.lineTo(len * 0.18, heavy ? -7 : -4.5);
      c.lineTo(len, 0);
      c.lineTo(len * 0.18, heavy ? 7 : 4.5);
      c.closePath();
      c.fill();

      // Crisp cross glint at puncture point
      c.strokeStyle = coreColor;
      c.lineWidth = 2;
      const g = 18 * life;
      c.beginPath();
      c.moveTo(-g, -g * 0.5);
      c.lineTo(g, g * 0.5);
      c.stroke();
    } else if (kind === 'axe') {
      // Heavy diagonal cleaving crescent from upper-right to lower-left
      const span = minDim * (heavy ? 0.44 : 0.35);
      c.rotate(-0.68);
      const grad = c.createLinearGradient(span, -20, -span, 20);
      grad.addColorStop(0, 'rgba(249,115,22,0)');
      grad.addColorStop(0.35, glowColor);
      grad.addColorStop(0.62, coreColor);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = grad;
      c.beginPath();
      c.moveTo(span, -18);
      c.quadraticCurveTo(0, -54, -span, 12);
      c.quadraticCurveTo(-8, -22, span * 0.92, -4);
      c.closePath();
      c.fill();
    } else if (kind === 'pipe') {
      // Wide horizontal concussive sweep wave
      const span = minDim * (heavy ? 0.46 : 0.36);
      c.rotate(-0.14);
      const grad = c.createLinearGradient(span, 0, -span, 0);
      grad.addColorStop(0, 'rgba(148,163,184,0)');
      grad.addColorStop(0.4, glowColor);
      grad.addColorStop(0.7, coreColor);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = grad;
      c.beginPath();
      c.moveTo(span, -8);
      c.quadraticCurveTo(0, -34, -span, 10);
      c.quadraticCurveTo(0, -12, span * 0.9, 6);
      c.closePath();
      c.fill();
    } else {
      // Unarmed kinetic shock pulse
      const r = 18 + sweepT * 64;
      c.strokeStyle = coreColor;
      c.lineWidth = 3 * life;
      c.beginPath();
      c.arc(0, 0, r, 0, Math.PI * 2);
      c.stroke();
    }

    // Subtle spark ticks around impact point
    if (!reducedMotion && life > 0.35) {
      c.strokeStyle = coreColor;
      c.lineWidth = 1.6;
      for (let i = 0; i < 5; i++) {
        const a = (i * 1.25 + (now % 360) * 0.01) % (Math.PI * 2);
        const r0 = 16 + (1 - life) * 42;
        const r1 = r0 + 14 * life;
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
 * 0.35s-0.85s Black-Flash Tactical Finisher Cut-in, Sonic Breach Kick, and Grapple Lock HUD.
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

    // Subtle edge vignette
    const edge = c.createRadialGradient(tx, ty, minDim * 0.08, tx, ty, width * 0.65);
    edge.addColorStop(0, 'rgba(0,0,0,0)');
    edge.addColorStop(1, 'rgba(9, 13, 22, 0.58)');
    c.fillStyle = edge;
    c.fillRect(0, 0, width, height);

    // Sonic breach shockwave rings at enemy torso anchor
    if (action.ms >= contact - 30) {
      const fade = Math.pow(1 - hitT, 1.35);
      c.strokeStyle = `rgba(253, 224, 71, ${fade * 0.9})`;
      c.shadowColor = '#fbbf24';
      c.shadowBlur = reducedMotion ? 0 : 16;
      c.lineWidth = 4.5 * fade + 1;
      c.beginPath();
      c.arc(tx, ty, 24 + hitT * minDim * 0.28, 0, Math.PI * 2);
      c.stroke();

      c.strokeStyle = `rgba(125, 211, 252, ${fade * 0.7})`;
      c.lineWidth = 2 * fade + 0.8;
      c.beginPath();
      c.arc(tx, ty, 12 + hitT * minDim * 0.17, 0, Math.PI * 2);
      c.stroke();

      if (!reducedMotion) {
        for (let i = 0; i < 8; i++) {
          const ang = (i * Math.PI) / 4 + 0.2;
          const r0 = 28 + hitT * 75;
          const r1 = r0 + 36 * fade;
          c.beginPath();
          c.moveTo(tx + Math.cos(ang) * r0, ty + Math.sin(ang) * r0);
          c.lineTo(tx + Math.cos(ang) * r1, ty + Math.sin(ang) * r1);
          c.stroke();
        }
      }
    } else {
      // Rapid convergence brackets before contact
      const r = 56 - preT * 28;
      c.strokeStyle = '#fde047';
      c.lineWidth = 2.4;
      c.strokeRect(tx - r, ty - r, r * 2, r * 2);
    }

    c.fillStyle = '#fef08a';
    c.font = 'bold 12px "JetBrains Mono", Consolas, monospace';
    c.textAlign = 'center';
    c.fillText('◈ BREACH SHOCK // 破势震退', tx, ty + minDim * 0.22);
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

    // High-contrast Noir Vignette + Instant Contact Flash
    const flash = isContacted && !reducedMotion ? Math.pow(1 - clamp01(postT * 3.2), 2) : 0;
    const bgAlpha = isContacted ? 0.72 * (1 - postT * 0.55) : 0.35 + lockT * 0.35;
    const vignette = c.createRadialGradient(tx, ty, minDim * 0.06, tx, ty, width * 0.62);
    vignette.addColorStop(0, `rgba(220, 38, 38, ${flash * 0.28})`);
    vignette.addColorStop(0.5, `rgba(8, 10, 16, ${bgAlpha * 0.72})`);
    vignette.addColorStop(1, `rgba(4, 6, 11, ${Math.min(0.92, bgAlpha + 0.18)})`);
    c.fillStyle = vignette;
    c.fillRect(0, 0, width, height);

    // Cinematic horizontal letterbox bars during finisher cut-in
    const barH = Math.round(height * 0.055 * (isContacted ? 1 - postT * 0.6 : lockT));
    if (barH > 1) {
      c.fillStyle = 'rgba(3, 5, 10, 0.92)';
      c.fillRect(0, 0, width, barH);
      c.fillRect(0, height - barH, width, barH);
    }

    // Target weakpoint clamping reticle
    const clampR = isContacted ? 22 + postT * 12 : 76 - lockT * 54;
    const lockColor = isContacted ? '#f87171' : '#facc15';
    c.save();
    c.translate(tx, ty);
    c.strokeStyle = lockColor;
    c.lineWidth = 2.2;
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

    // Black-Flash Severing Slash across target anchor at contact!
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

    // Crisp RPG Tactical Execution Callout Plate
    const plateY = Math.min(height - barH - 36, ty + 68);
    c.save();
    c.translate(tx, plateY);
    c.fillStyle = 'rgba(10, 14, 23, 0.88)';
    c.strokeStyle = isContacted ? '#ef4444' : '#facc15';
    c.lineWidth = 1.5;
    c.beginPath();
    c.roundRect(-118, -18, 236, 36, 4);
    c.fill();
    c.stroke();

    c.fillStyle = isContacted ? '#fecaca' : '#fef08a';
    c.font = 'bold 12px "JetBrains Mono", Consolas, monospace';
    c.textAlign = 'center';
    const costLabel = finishSpec.cost > 0 ? `耐久 -${finishSpec.cost}` : '零耐久消耗';
    c.fillText(
      `◈ ${finishSpec.label.toUpperCase()} · ${costLabel}`,
      0,
      4,
    );
    c.restore();

    c.restore();
    return;
  }

  // Grapple / Escape Visor Hazard Clamp (zero mirrored paper hands)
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

  const strugglePct = clamp01(engine.struggleProgress / 100);
  const cx = width * 0.5;
  const cy = height * 0.64;
  c.fillStyle = 'rgba(15, 23, 42, 0.9)';
  c.strokeStyle = action.kind === 'escape' ? '#34d399' : '#ef4444';
  c.lineWidth = 2;
  c.beginPath();
  c.roundRect(cx - 130, cy - 26, 260, 52, 6);
  c.fill();
  c.stroke();

  c.fillStyle = action.kind === 'escape' ? '#6ee7b7' : '#fca5a5';
  c.font = 'bold 12px "JetBrains Mono", Consolas, monospace';
  c.textAlign = 'center';
  c.fillText(
    action.kind === 'escape'
      ? '◈ GRAPPLE BROKEN // 挣脱反制成功'
      : '⚠ PROXIMITY GRAPPLE // 连按 [F] 挣脱压制',
    cx,
    cy - 6,
  );

  c.fillStyle = 'rgba(30, 41, 59, 0.9)';
  c.fillRect(cx - 110, cy + 7, 220, 9);
  c.fillStyle = action.kind === 'escape' ? '#34d399' : '#f87171';
  c.fillRect(cx - 110, cy + 7, 220 * (action.kind === 'escape' ? 1 - progress : strugglePct), 9);

  c.restore();
}
