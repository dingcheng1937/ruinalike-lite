import { computeEffectiveSpread, easeOutCubic, type FpsAimState } from '../../engine/fps-ballistics.ts';
import type { FpsJuiceConfig, FpsWeaponSpec } from '../../engine/fps-weapons.ts';

export interface CanvasSize {
  width: number;
  height: number;
}

/**
 * Draws the 12 procedural 2d_fps_v2 first-person weapons/optics + muzzle flash.
 * Used directly by /range and by /re4-arena when experimental/non-hands weapons are equipped.
 */
export function drawSpectrumViewmodel(
  ctx: CanvasRenderingContext2D,
  weapon: FpsWeaponSpec,
  state: FpsAimState,
  aim: { x: number; y: number },
  size: CanvasSize,
  juice: FpsJuiceConfig,
  nowMs = performance.now(),
): void {
  const ads = easeOutCubic(state.adsProgress);
  const hipX = size.width * 0.64 + (aim.x - size.width / 2) * 0.22;
  const hipY = size.height * 0.84 + (aim.y - size.height / 2) * 0.16;

  const reloadProgress =
    state.reloading && state.reloadDuration > 0
      ? 1 - state.reloadTimer / state.reloadDuration
      : 0;
  const reloadDip = state.reloading ? Math.sin(reloadProgress * Math.PI) * 120 : 0;
  const pumpDip = Math.sin(state.vmPump * Math.PI) * 52;
  const boltDip = Math.sin(state.vmBolt * Math.PI) * 38;

  const gx = hipX * (1 - ads) + aim.x * ads;
  const gy = hipY * (1 - ads) + aim.y * ads + state.vmKick * 0.8 + reloadDip + pumpDip + boltDip;

  // Muzzle flash glow
  if (state.flashTimer > 0 && juice.flash) {
    const fr = weapon.optic === 'ghost_ring' ? 88 : 54;
    const fg = ctx.createRadialGradient(gx, gy - 20, 4, gx, gy - 20, fr);
    fg.addColorStop(0, '#ffffff');
    fg.addColorStop(0.4, state.flashColor);
    fg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.arc(gx, gy - 20, fr, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.translate(gx, gy);
  ctx.rotate((1 - ads) * -0.12);

  switch (weapon.optic) {
    case 'iron': {
      const slideBack = state.vmSlide * 16;
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-20, 36, 40, 120);
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.roundRect(-24, 2 + slideBack * 0.4, 48, 44, 5);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-22, -8, 14, 14);
      ctx.fillRect(8, -8, 14, 14);
      ctx.fillRect(-3.5, -6, 7, 12);
      ctx.fillStyle = '#4ade80';
      ctx.shadowColor = '#4ade80';
      ctx.shadowBlur = 8;
      for (const [x, y] of [
        [-15, -1],
        [15, -1],
        [0, 0],
      ]) {
        ctx.beginPath();
        ctx.arc(x, y, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
      break;
    }
    case 'holo': {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-24, 32, 48, 150);
      ctx.fillStyle = 'rgba(14, 165, 233, 0.08)';
      ctx.fillRect(-28, -22, 56, 44);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.roundRect(-30, -24, 60, 48, 6);
      ctx.stroke();
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.arc(0, 0, 2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'ghost_ring': {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-24, 22, 48, 150);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#f43f5e';
      ctx.shadowColor = '#f43f5e';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      break;
    }
    case 'scope': {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-22, 26, 44, 160);
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      break;
    }
    case 'minigun': {
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(0, 20, 46, 0, Math.PI * 2);
      ctx.fill();
      for (let b = 0; b < 6; b++) {
        const a = state.minigunAngle + (b * Math.PI) / 3;
        const bx = Math.cos(a) * 26;
        const by = 20 + Math.sin(a) * 26;
        ctx.fillStyle = '#475569';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bx, by, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#020617';
        ctx.beginPath();
        ctx.arc(bx, by, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'ladder': {
      ctx.fillStyle = '#451a03';
      ctx.fillRect(-28, 36, 56, 130);
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.arc(0, 18, 28, 0, Math.PI * 2);
      ctx.fill();
      if (ads > 0.2) {
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2;
        ctx.strokeRect(-14, -48 * ads, 28, 48 * ads);
        for (let r = 1; r <= 3; r++) {
          ctx.beginPath();
          ctx.moveTo(-10, -r * 12 * ads);
          ctx.lineTo(10, -r * 12 * ads);
          ctx.stroke();
        }
      }
      break;
    }
    case 'rail': {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-30, 10, 16, 160);
      ctx.fillRect(14, 10, 16, 160);
      const glow = 0.2 + state.railCharge * 0.8;
      ctx.fillStyle = `rgba(34, 211, 238, ${glow})`;
      ctx.fillRect(-10, -10, 20, 120);
      if (state.railCharge > 0.05) {
        ctx.strokeStyle = '#67e8f9';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 12 + state.railCharge * 20, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }
    case 'laser': {
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.roundRect(-28, 12, 56, 150, 10);
      ctx.fill();
      ctx.fillStyle = state.overheated ? '#ef4444' : '#f97316';
      ctx.beginPath();
      ctx.arc(0, 12, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(0, 12, 7, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'tome': {
      const bob = Math.sin(nowMs * 0.005) * 6;
      ctx.fillStyle = '#7c2d12';
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-45, 25 + bob, 90, 58, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(-38, 32 + bob, 34, 44);
      ctx.fillRect(4, 32 + bob, 34, 44);
      const r = 14 + state.fireCharge * 34;
      const fg = ctx.createRadialGradient(0, -10 + bob, 2, 0, -10 + bob, r);
      fg.addColorStop(0, '#ffffff');
      fg.addColorStop(0.45, '#fb923c');
      fg.addColorStop(1, 'rgba(234,88,12,0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(0, -10 + bob, r, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'staff': {
      ctx.fillStyle = '#334155';
      ctx.fillRect(-7, 15, 14, 165);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, -5, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#e0f2fe';
      ctx.beginPath();
      ctx.arc(0, -5, 8 + Math.random() * 3, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'wand': {
      const rot = nowMs * 0.002;
      ctx.save();
      ctx.rotate(rot);
      ctx.strokeStyle = 'rgba(232, 121, 249, 0.72)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeRect(-22, -22, 44, 44);
      ctx.restore();
      ctx.fillStyle = '#f0abfc';
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'prism': {
      const bob = Math.sin(nowMs * 0.006) * 5;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -35 + bob);
      ctx.lineTo(22, 10 + bob);
      ctx.lineTo(0, 55 + bob);
      ctx.lineTo(-22, 10 + bob);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'flashbang': {
      const bob = Math.sin(nowMs * 0.004) * 3;
      ctx.fillStyle = '#475569';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-14, 16 + bob, 28, 56, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-14, 28 + bob, 28, 8);
      break;
    }
    case 'knife': {
      // Lightweight slash silhouette when hands.png is not used.
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(-4, -20);
      ctx.lineTo(10, 40);
      ctx.lineTo(-10, 40);
      ctx.closePath();
      ctx.fill();
      break;
    }
  }

  ctx.restore();
}

/**
 * Fullscreen Mil-Dot sniper scope overlay with pure-visual breath vignette pulse.
 */
export function drawSniperScopeOverlay(
  ctx: CanvasRenderingContext2D,
  state: FpsAimState,
  aim: { x: number; y: number },
  size: CanvasSize,
  nowMs = performance.now(),
): void {
  const radius = Math.min(size.width, size.height) * 0.36;
  ctx.save();
  ctx.fillStyle = 'rgba(3, 6, 10, 0.94)';
  ctx.beginPath();
  ctx.rect(0, 0, size.width, size.height);
  ctx.arc(aim.x, aim.y, radius, 0, Math.PI * 2, true);
  ctx.fill('evenodd');

  // Subtle breathing pulse rim (pure visual substitute for heartbeat audio)
  if (state.holdingBreath) {
    const pulse = 0.25 + 0.16 * Math.sin(nowMs * 0.0075);
    const rim = ctx.createRadialGradient(aim.x, aim.y, radius * 0.72, aim.x, aim.y, radius);
    rim.addColorStop(0, 'rgba(56, 189, 248, 0)');
    rim.addColorStop(1, `rgba(56, 189, 248, ${pulse.toFixed(3)})`);
    ctx.fillStyle = rim;
    ctx.beginPath();
    ctx.arc(aim.x, aim.y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  // Mil-Dot crosshairs
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(aim.x - radius, aim.y);
  ctx.lineTo(aim.x + radius, aim.y);
  ctx.moveTo(aim.x, aim.y - radius);
  ctx.lineTo(aim.x, aim.y + radius);
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  for (let i = 1; i <= 4; i++) {
    const d = i * 28;
    for (const [px, py] of [
      [aim.x + d, aim.y],
      [aim.x - d, aim.y],
      [aim.x, aim.y + d],
      [aim.x, aim.y - d],
    ]) {
      ctx.beginPath();
      ctx.arc(px, py, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.fillStyle = '#f43f5e';
  ctx.beginPath();
  ctx.arc(aim.x, aim.y, 2.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(aim.x, aim.y, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Breath stamina bar
  const bx = aim.x - 48;
  const by = aim.y + radius - 26;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
  ctx.fillRect(bx, by, 96, 5);
  ctx.fillStyle = state.holdingBreath ? '#38bdf8' : '#94a3b8';
  ctx.fillRect(bx, by, 96 * state.breathStamina, 5);
  ctx.font = '600 10px "JetBrains Mono", Consolas, monospace';
  ctx.fillStyle = state.holdingBreath ? '#7dd3fc' : '#cbd5e1';
  ctx.textAlign = 'center';
  ctx.fillText(state.holdingBreath ? '屏息稳枪 STEADY' : '按住 Shift 屏息', aim.x, by - 6);
  ctx.restore();
}

export function drawGrenadeArcPreview(
  ctx: CanvasRenderingContext2D,
  aim: { x: number; y: number },
  size: CanvasSize,
  color = 'rgba(251, 191, 36, 0.65)',
  radius = 28,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.setLineDash([6, 6]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(size.width * 0.56, size.height * 0.85);
  ctx.quadraticCurveTo(
    (size.width * 0.56 + aim.x) / 2,
    Math.min(size.height * 0.85, aim.y) - 115,
    aim.x,
    aim.y,
  );
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.arc(aim.x, aim.y, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export function drawLockOnReticles(
  ctx: CanvasRenderingContext2D,
  points: readonly { x: number; y: number }[],
): void {
  ctx.save();
  points.forEach((sp, idx) => {
    ctx.strokeStyle = '#e879f9';
    ctx.lineWidth = 2;
    ctx.save();
    ctx.translate(sp.x, sp.y);
    ctx.rotate(Math.PI / 4);
    ctx.strokeRect(-14, -14, 28, 28);
    ctx.restore();
    ctx.fillStyle = '#f0abfc';
    ctx.font = 'bold 10px "JetBrains Mono", Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`LOCK ${idx + 1}`, sp.x, sp.y - 22);
  });
  ctx.restore();
}

export interface ReticleDrawOptions {
  inScope: boolean;
  re4Style?: boolean;
  muzzleOrigin?: { x: number; y: number };
  isEmpty?: boolean;
  isOutOfRange?: boolean;
  hoverLabel?: string;
}

export function drawDynamicReticle(
  ctx: CanvasRenderingContext2D,
  weapon: FpsWeaponSpec,
  state: FpsAimState,
  aim: { x: number; y: number },
  juice: FpsJuiceConfig,
  opts: ReticleDrawOptions,
): void {
  // Optional laser sight beam (RE4R tactical attachment feedback)
  if (weapon.hasLaser && opts.muzzleOrigin && !opts.inScope) {
    ctx.save();
    ctx.strokeStyle = 'rgba(244, 63, 94, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(opts.muzzleOrigin.x, opts.muzzleOrigin.y);
    ctx.lineTo(aim.x, aim.y);
    ctx.stroke();
    ctx.fillStyle = '#ff2a4f';
    ctx.shadowColor = '#ff2a4f';
    ctx.shadowBlur = 9;
    ctx.beginPath();
    ctx.arc(aim.x, aim.y, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (!opts.inScope) {
    const spread = computeEffectiveSpread(weapon, state, juice);
    const gap = opts.re4Style ? Math.max(4, spread * 0.72) : 8 + spread * 0.42;
    const focused = state.adsProgress > 0.6 && state.focusProgress >= 0.85;
    const baseColor = opts.isEmpty
      ? '#f87171'
      : opts.isOutOfRange
        ? '#94a3b8'
        : weapon.tab === 2
          ? '#e879f9'
          : focused
            ? '#fde68a'
            : '#f8fafc';

    ctx.save();
    ctx.translate(aim.x, aim.y);
    ctx.strokeStyle = baseColor;
    ctx.lineWidth = focused ? 2.1 : 1.7;
    const len = opts.re4Style ? 7 : 8;
    ctx.beginPath();
    ctx.moveTo(-gap - len, 0);
    ctx.lineTo(-gap, 0);
    ctx.moveTo(gap, 0);
    ctx.lineTo(gap + len, 0);
    ctx.moveTo(0, -gap - len);
    ctx.lineTo(0, -gap);
    ctx.moveTo(0, gap);
    ctx.lineTo(0, gap + len);
    ctx.stroke();

    // Subtle center dot for precision focus confirmation
    if (opts.re4Style) {
      ctx.fillStyle = weapon.hasLaser ? '#ff3b5c' : baseColor;
      ctx.beginPath();
      ctx.arc(0, 0, focused ? 2.1 : 1.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Reload progress ring
    if (state.reloading && state.reloadDuration > 0) {
      const prog = Math.min(1, Math.max(0, 1 - state.reloadTimer / state.reloadDuration));
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.25)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, 21, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(0, 0, 21, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog);
      ctx.stroke();
    }

    // Charge / spin-up progress arc
    const chargeProg =
      weapon.id === 'm134'
        ? state.minigunSpin
        : weapon.paradigm === 'charge_pierce'
          ? state.railCharge
          : weapon.id === 'fire_tome'
            ? state.fireCharge
            : 0;
    if (chargeProg > 0.02) {
      ctx.strokeStyle =
        weapon.paradigm === 'charge_pierce'
          ? '#22d3ee'
          : weapon.id === 'fire_tome'
            ? '#fb923c'
            : '#fbbf24';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 24, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * chargeProg);
      ctx.stroke();
    }

    // Hover target/part micro label
    if (opts.hoverLabel) {
      ctx.font = '600 10px "JetBrains Mono", Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(5, 8, 12, 0.78)';
      ctx.fillRect(gap + 12, -8, ctx.measureText(opts.hoverLabel).width + 10, 16);
      ctx.fillStyle = opts.isOutOfRange ? '#fca5a5' : '#fde68a';
      ctx.fillText(opts.hoverLabel, gap + 17, 3);
    }

    ctx.restore();
  }

  // Four-way Hitmarker (strictly visual)
  if (state.hitmarkerTimer > 0) {
    ctx.save();
    ctx.translate(aim.x, aim.y);
    const isCrit = state.hitmarkerType === 'crit';
    const isArmor = state.hitmarkerType === 'armor';
    const isMiss = state.hitmarkerType === 'miss';
    if (!isMiss) {
      ctx.strokeStyle = isCrit ? '#f43f5e' : isArmor ? '#94a3b8' : '#ffffff';
      ctx.lineWidth = isCrit ? 2.6 : 1.8;
      const s = 6;
      const e = isCrit ? 16 : 12;
      ctx.beginPath();
      ctx.moveTo(-e, -e);
      ctx.lineTo(-s, -s);
      ctx.moveTo(e, -e);
      ctx.lineTo(s, -s);
      ctx.moveTo(-e, e);
      ctx.lineTo(-s, s);
      ctx.moveTo(e, e);
      ctx.lineTo(s, s);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/**
 * Draws photorealistic `hands.png` (2x2 sprite sheet) directly inside the unified 2D FPS Canvas,
 * complete with smooth hip -> ADS raise animation, recoil kick, pump/reload dip, subtle tritium /
 * ghost-ring sight alignment guides when aiming down sights, and exact muzzle flash coordinates.
 */
export function drawHandsViewmodel(
  ctx: CanvasRenderingContext2D,
  handsImg: HTMLImageElement,
  handKind: 'shot' | 'spread' | 'knife',
  weapon: FpsWeaponSpec,
  state: FpsAimState,
  aim: { x: number; y: number },
  size: CanvasSize,
  juice: FpsJuiceConfig,
  guarding = false,
): { muzzleX: number; muzzleY: number } {
  const ads = easeOutCubic(state.adsProgress);
  const quadW = Math.max(1, handsImg.naturalWidth / 2);
  const quadH = Math.max(1, handsImg.naturalHeight / 2);

  // 2x2 quadrants: (0,0)=pistol, (1,0)=shotgun, (0,1)=knife, (1,1)=guard knife
  const sx = guarding ? quadW : handKind === 'spread' ? quadW : 0;
  const sy = guarding || handKind === 'knife' ? quadH : 0;

  // Normalized muzzle position inside each quadrant
  const muzzleLocalX = handKind === 'spread' ? 0.058 : handKind === 'knife' ? 0.14 : 0.175;
  const muzzleLocalY = handKind === 'spread' ? 0.062 : handKind === 'knife' ? 0.08 : 0.072;

  const baseSize = size.width * (handKind === 'spread' ? 0.275 : 0.22);
  const drawSize = baseSize * (1 + ads * 0.2);

  // Hip-fire anchor (bottom-right with light aim parallax) -> grounded ADS raise that tracks
  // aim direction without lifting the cropped forearm cuff off the bottom edge of the screen.
  const hipCx = size.width * (handKind === 'spread' ? 0.77 : 0.82) + (aim.x - size.width / 2) * 0.16;
  const hipCy = size.height * 0.9 + (aim.y - size.height / 2) * 0.08;
  const minGroundedCy = size.height - drawSize * 0.36;
  const targetAdsCx = size.width * (handKind === 'spread' ? 0.56 : 0.58) + (aim.x - size.width / 2) * 0.52;
  const adsCx = Math.max(size.width * 0.24, Math.min(size.width * 0.88, targetAdsCx));
  const rawAdsCy = aim.y + drawSize * (0.48 - muzzleLocalY) * 0.86;
  const adsCy = Math.max(minGroundedCy, Math.min(size.height * 0.95, rawAdsCy));

  const reloadProgress =
    state.reloading && state.reloadDuration > 0
      ? 1 - state.reloadTimer / state.reloadDuration
      : 0;
  const reloadDip = state.reloading ? Math.sin(reloadProgress * Math.PI) * 145 : 0;
  const pumpDip = Math.sin(state.vmPump * Math.PI) * 52;
  const boltDip = Math.sin(state.vmBolt * Math.PI) * 42;
  const breathY = juice.sway ? Math.sin(state.swayTime * 1.6) * (3.5 * (1 - ads * 0.6)) : 0;

  const cx = guarding ? size.width * 0.62 : hipCx * (1 - ads) + adsCx * ads;
  const cy =
    (guarding
      ? size.height * 0.84
      : Math.max(minGroundedCy, hipCy * (1 - ads) + adsCy * ads)) +
    state.vmKick * 1.15 +
    reloadDip +
    pumpDip +
    boltDip +
    breathY;

  const pivotX = cx;
  const pivotY = cy + drawSize * 0.35;
  const aimYaw = Math.max(-0.22, Math.min(0.22, (aim.x - cx) / Math.max(240, size.width * 0.65))) * ads;
  const rotRad = guarding
    ? 0
    : ((1 - ads) * -0.045) + aimYaw * 0.45 + (state.vmKick * (handKind === 'spread' ? 0.0046 : 0.0032));

  // Compute exact world muzzle point matching the drawn quad transform
  const localMx = (muzzleLocalX - 0.5) * drawSize;
  const localMy = (muzzleLocalY - 0.85) * drawSize;
  const cos = Math.cos(rotRad);
  const sin = Math.sin(rotRad);
  const muzzleX = pivotX + localMx * cos - localMy * sin;
  const muzzleY = pivotY + localMx * sin + localMy * cos;

  // Muzzle flash behind/at barrel tip
  if (state.flashTimer > 0 && juice.flash && !guarding && handKind !== 'knife') {
    const fr = (handKind === 'spread' ? 92 : 58) * (0.9 + Math.random() * 0.25);
    const fg = ctx.createRadialGradient(muzzleX, muzzleY, 4, muzzleX, muzzleY, fr);
    fg.addColorStop(0, '#ffffff');
    fg.addColorStop(0.32, state.flashColor);
    fg.addColorStop(0.7, 'rgba(249, 115, 22, 0.42)');
    fg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.save();
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.arc(muzzleX, muzzleY, fr, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(pivotX, pivotY);
  ctx.rotate(rotRad);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 8;
  ctx.drawImage(
    handsImg,
    sx,
    sy,
    quadW,
    quadH,
    -drawSize / 2,
    -drawSize * 0.85,
    drawSize,
    drawSize,
  );
  ctx.restore();

  // Subtle translucent tactical ADS reference dots/ring anchored directly at the crosshair
  if (!guarding && ads > 0.48 && weapon.optic !== 'scope') {
    const alpha = Math.min(0.88, (ads - 0.48) / 0.52);
    ctx.save();
    ctx.translate(aim.x, aim.y);
    ctx.globalAlpha = alpha;
    if (weapon.optic === 'iron') {
      ctx.fillStyle = '#4ade80';
      ctx.shadowColor = '#4ade80';
      ctx.shadowBlur = 6;
      for (const [dx, dy] of [
        [-13, 2],
        [13, 2],
        [0, 0],
      ]) {
        ctx.beginPath();
        ctx.arc(dx, dy, 2.0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (weapon.optic === 'ghost_ring') {
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.82)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#f43f5e';
      ctx.shadowColor = '#f43f5e';
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  return { muzzleX, muzzleY };
}

/**
 * Draws the signature RE4R laser sight beam from the weapon muzzle to the live aim point,
 * with a brighter, tighter crimson dot when projected onto an opaque enemy silhouette.
 * Pure visual feedback (zero audio).
 */
export function drawLaserSightBeam(
  ctx: CanvasRenderingContext2D,
  muzzle: { x: number; y: number },
  aim: { x: number; y: number },
  onEnemy: boolean,
  isCritPart = false,
): void {
  ctx.save();
  const beamGrad = ctx.createLinearGradient(muzzle.x, muzzle.y, aim.x, aim.y);
  beamGrad.addColorStop(0, onEnemy ? 'rgba(244, 63, 94, 0.55)' : 'rgba(244, 63, 94, 0.28)');
  beamGrad.addColorStop(0.5, onEnemy ? 'rgba(244, 63, 94, 0.34)' : 'rgba(244, 63, 94, 0.14)');
  beamGrad.addColorStop(1, onEnemy ? 'rgba(255, 80, 100, 0.85)' : 'rgba(244, 63, 94, 0.4)');
  ctx.strokeStyle = beamGrad;
  ctx.lineWidth = onEnemy ? 1.5 : 1.05;
  ctx.beginPath();
  ctx.moveTo(muzzle.x, muzzle.y);
  ctx.lineTo(aim.x, aim.y);
  ctx.stroke();

  // Outer halo + pinpoint core
  const haloR = onEnemy ? (isCritPart ? 9 : 7) : 4.5;
  const g = ctx.createRadialGradient(aim.x, aim.y, 0.5, aim.x, aim.y, haloR);
  g.addColorStop(0, '#fff1f2');
  g.addColorStop(0.32, isCritPart ? '#ff2d55' : '#f43f5e');
  g.addColorStop(1, 'rgba(244, 63, 94, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(aim.x, aim.y, haloR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(aim.x, aim.y, onEnemy ? 1.7 : 1.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

