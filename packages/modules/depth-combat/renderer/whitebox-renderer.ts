import {
  DEPTH_TIERS,
  getEnemyScreenRect,
  getPartScreenRect,
  MELEE_SPEC,
  PART_MULTIPLIERS,
  VIEWPORT,
  type BodyPartName,
} from '../engine/config.ts';
import type { DepthCombatEngine } from '../engine/combat-engine.ts';

export class WhiteboxRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private backdropImg: HTMLImageElement | null = null;
  private backdropReady = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('无法初始化 2D 渲染上下文');
    }
    this.ctx = context;
  }

  setBackdropImage(src?: string): void {
    if (!src) {
      this.backdropImg = null;
      this.backdropReady = false;
      return;
    }
    const img = new Image();
    this.backdropReady = false;
    img.onload = () => {
      this.backdropReady = true;
    };
    img.src = src;
    this.backdropImg = img;
  }

  render(engine: DepthCombatEngine): void {
    const ctx = this.ctx;
    const { width: W, height: H } = VIEWPORT;
    const p = engine.player;

    ctx.save();
    ctx.clearRect(0, 0, W, H);

    if (engine.screenShake > 0.2) {
      const sx = (Math.random() - 0.5) * engine.screenShake * 1.4;
      const sy = (Math.random() - 0.5) * engine.screenShake * 1.4;
      ctx.translate(sx, sy);
    }

    if (p.state === 'MELEE_EXECUTION') {
      const elapsed = MELEE_SPEC.duration - p.stateTimer;
      let zoom = 1.0;
      if (elapsed < MELEE_SPEC.impactTime) {
        zoom = 1.0 + (elapsed / MELEE_SPEC.impactTime) * 0.26;
      } else {
        const t =
          (elapsed - MELEE_SPEC.impactTime) / (MELEE_SPEC.duration - MELEE_SPEC.impactTime);
        zoom = 1.26 - t * 0.26;
      }
      ctx.translate(W * 0.5, H * 0.5);
      ctx.scale(zoom, zoom);
      ctx.translate(-W * 0.5, -H * 0.5);
    }

    if (p.state === 'TURNING_180') {
      const prog = 1 - p.stateTimer / 0.32;
      const slide = Math.sin(prog * Math.PI) * 140;
      ctx.translate(-slide, 0);
    }

    if (p.facing === 'FRONT') {
      this.drawFrontCorridor(ctx, W, H);
      this.drawEnemies(ctx, engine);
      this.drawProjectiles(ctx, engine);
    } else {
      this.drawBackExitCorridor(ctx, W, H, engine);
    }

    this.drawEffects(ctx, engine, W, H);

    if (p.facing === 'FRONT' && p.state === 'GUARDING') {
      this.drawKnifeGuardOverlay(ctx, W, H);
    }

    this.drawRadar(ctx, engine);
    this.drawBottomHud(ctx, engine, W, H);

    if (p.facing === 'FRONT' && p.state !== 'TURNING_180' && p.state !== 'MELEE_EXECUTION') {
      this.drawCrosshair(ctx, engine);
    }

    if (p.facing === 'BACK') {
      this.drawEvacOverlay(ctx, engine, W, H);
    }

    ctx.restore();
  }

  private drawFrontCorridor(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, '#0c1017');
    bgGrad.addColorStop(0.42, '#141b26');
    bgGrad.addColorStop(1, '#1b2230');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    if (this.backdropImg && this.backdropReady) {
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.drawImage(this.backdropImg, 0, 0, W, H);
      ctx.restore();
    }

    const vx = W * 0.5;
    const vy = VIEWPORT.horizonY;

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(vx - 140, vy - 75, 280, 140);

    const corners: Array<[number, number, number, number]> = [
      [vx - 140, vy - 75, 0, 0],
      [vx + 140, vy - 75, W, 0],
      [vx - 140, vy + 65, 0, H],
      [vx + 140, vy + 65, W, H],
    ];
    ctx.beginPath();
    for (const [x1, y1, x2, y2] of corners) {
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();

    const drawDepthLine = (depth: number, label: string, color: string) => {
      const t = Math.pow(1 - depth / 100, 1.28);
      const y = vy + 65 + t * (VIEWPORT.floorBottomY - (vy + 65));
      const halfW = 140 + t * (W * 0.5 - 140);
      ctx.strokeStyle = color;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(vx - halfW, y);
      ctx.lineTo(vx + halfW, y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = color;
      ctx.font = 'bold 11px monospace';
      ctx.fillText(label, vx - halfW + 8, y - 5);
    };

    drawDepthLine(65, 'FAR / MID (65)', 'rgba(96, 165, 250, 0.35)');
    drawDepthLine(55, '体术锁敌线 (55)', 'rgba(251, 191, 36, 0.35)');
    drawDepthLine(25, 'CLOSE 危险线 (25)', 'rgba(248, 113, 113, 0.55)');
  }

  private drawBackExitCorridor(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    engine: DepthCombatEngine,
  ): void {
    const p = engine.player;
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, '#071a14');
    bgGrad.addColorStop(0.5, '#0d2b22');
    bgGrad.addColorStop(1, '#10241d');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const vx = W * 0.5;
    const vy = VIEWPORT.horizonY;
    const bob = p.isRetreating ? Math.sin(engine.time * 18) * 6 : 0;
    const doorScale = 1 + (p.evacProgress / engine.tuning.evacDurationSec) * 0.65;
    const dw = 150 * doorScale;
    const dh = 190 * doorScale;

    ctx.strokeStyle = 'rgba(52, 211, 153, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(vx - dw * 0.5, vy - dh * 0.45 + bob);
    ctx.lineTo(0, 0);
    ctx.moveTo(vx + dw * 0.5, vy - dh * 0.45 + bob);
    ctx.lineTo(W, 0);
    ctx.moveTo(vx - dw * 0.5, vy + dh * 0.55 + bob);
    ctx.lineTo(0, H);
    ctx.moveTo(vx + dw * 0.5, vy + dh * 0.55 + bob);
    ctx.lineTo(W, H);
    ctx.stroke();

    ctx.fillStyle = 'rgba(16, 185, 129, 0.18)';
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 3;
    ctx.fillRect(vx - dw * 0.5, vy - dh * 0.45 + bob, dw, dh);
    ctx.strokeRect(vx - dw * 0.5, vy - dh * 0.45 + bob, dw, dh);

    ctx.fillStyle = '#10b981';
    ctx.fillRect(vx - 54, vy - dh * 0.45 - 38 + bob, 108, 28);
    ctx.fillStyle = '#042f2e';
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('EXIT 撤离口', vx, vy - dh * 0.45 - 19 + bob);
    ctx.textAlign = 'left';
  }

  private drawEnemies(ctx: CanvasRenderingContext2D, engine: DepthCombatEngine): void {
    const sorted = [...engine.enemies]
      .filter((e) => e.state !== 'DEAD')
      .sort((a, b) => b.depth - a.depth);

    const meleeCandidate = engine.getMeleeCandidate();
    const parts: BodyPartName[] = ['TORSO', 'LEGS', 'HEAD', 'WEAPON_ARM'];

    for (const e of sorted) {
      const arch = engine.getArchetype(e.archetypeId);
      const hitboxes = engine.getHitboxes(arch);
      const rect = getEnemyScreenRect(e, arch);

      ctx.save();

      let tilt = 0;
      if (e.state === 'APPROACH') {
        tilt = Math.sin(e.walkPhase) * 0.045;
      } else if (e.state === 'FLINCH') {
        tilt = -0.1;
      } else if (e.state === 'STAGGER_HEAD' || e.state === 'STAGGER_PARRIED') {
        tilt = Math.sin(engine.time * 16) * 0.07;
      }

      ctx.translate(rect.centerX, rect.footY);
      ctx.rotate(tilt);
      ctx.translate(-rect.centerX, -rect.footY);

      ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
      ctx.beginPath();
      ctx.ellipse(
        rect.centerX,
        rect.footY,
        rect.w * 0.46,
        Math.max(6, rect.w * 0.11),
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();

      const isStaggered = ['STAGGER_HEAD', 'STAGGER_KNEE', 'STAGGER_PARRIED'].includes(e.state);
      let mainFill = arch.bodyColor;
      if (e.hitFlash > 0) mainFill = '#ffffff';
      else if (e.state === 'PARRY_WINDOW') mainFill = '#00e5ff';
      else if (e.state === 'WINDUP') mainFill = '#d97706';
      else if (e.state === 'ATTACK_ACTIVE') mainFill = '#ef4444';
      else if (isStaggered) mainFill = '#eab308';
      else if (e.state === 'KNOCKED_DOWN') mainFill = '#475569';

      const drawPartBox = (
        norm: { x: number; y: number; w: number; h: number },
        fill: string,
        stroke: string,
        radius = 4,
      ) => {
        const px = rect.x + norm.x * rect.w;
        const py = rect.y + norm.y * rect.h;
        const pw = norm.w * rect.w;
        const ph = norm.h * rect.h;
        ctx.fillStyle = fill;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(px, py, pw, ph, radius);
        ctx.fill();
        ctx.stroke();
      };

      const strokeCol = isStaggered ? '#fef08a' : 'rgba(15, 23, 42, 0.85)';
      drawPartBox(hitboxes.LEGS, mainFill, strokeCol, 5);
      drawPartBox(hitboxes.TORSO, mainFill, strokeCol, 6);
      drawPartBox(hitboxes.HEAD, e.hitFlash > 0 ? '#ffffff' : arch.accentColor, strokeCol, 8);

      const armCol =
        e.state === 'PARRY_WINDOW'
          ? '#40f0ff'
          : e.state === 'WINDUP'
            ? '#fbbf24'
            : e.state === 'ATTACK_ACTIVE'
              ? '#f87171'
              : mainFill;
      drawPartBox(hitboxes.WEAPON_ARM, armCol, strokeCol, 4);

      if (e.state === 'PARRY_WINDOW') {
        const armR = getPartScreenRect(rect, hitboxes.WEAPON_ARM, 0, 'WEAPON_ARM');
        const cx = armR.x + armR.w * 0.5;
        const cy = armR.y + armR.h * 0.5;
        const pulse = 18 + Math.sin(engine.time * 45) * 10;
        ctx.strokeStyle = '#40f0ff';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(cx, cy, pulse, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#40f0ff';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('⚡ [F] 精防!', rect.centerX, rect.y - 34);
        ctx.textAlign = 'left';
      }

      if (engine.tuning.showHitboxes) {
        for (const part of parts) {
          const pRect = getPartScreenRect(rect, hitboxes[part], e.depth, part);
          ctx.strokeStyle = PART_MULTIPLIERS[part].color;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 3]);
          ctx.strokeRect(pRect.x, pRect.y, pRect.w, pRect.h);
          ctx.setLineDash([]);
        }
      }

      ctx.restore();

      const barW = Math.max(54, rect.w * 0.72);
      const barX = rect.centerX - barW * 0.5;
      const barY = rect.y - 16;

      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(barX, barY, barW, 7);
      ctx.fillStyle = e.hp / e.maxHp > 0.35 ? '#22c55e' : '#ef4444';
      ctx.fillRect(barX, barY, barW * (e.hp / e.maxHp), 7);

      const stateLabelMap: Record<string, { txt: string; col: string }> = {
        WINDUP: { txt: '▲ 抬手蓄力', col: '#fbbf24' },
        PARRY_WINDOW: { txt: '⚡ 精防时机!', col: '#40f0ff' },
        ATTACK_ACTIVE: { txt: '✖ 攻击判定!', col: '#f87171' },
        ATTACK_RECOVERY: { txt: '○ 后摇破绽', col: '#94a3b8' },
        STAGGER_HEAD: { txt: '★ 捂头硬直', col: '#fde047' },
        STAGGER_KNEE: { txt: '★ 跪地硬直', col: '#fde047' },
        STAGGER_PARRIED: { txt: '★ 弹反晕眩', col: '#40f0ff' },
        KNOCKED_DOWN: { txt: '倒地', col: '#94a3b8' },
        GET_UP: { txt: '起身(霸体)', col: '#cbd5e1' },
      };

      ctx.textAlign = 'center';
      ctx.font = '11px monospace';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(`${arch.name} d:${Math.round(e.depth)}`, rect.centerX, barY - 4);

      const stInfo = stateLabelMap[e.state];
      if (stInfo) {
        ctx.font = 'bold 12px sans-serif';
        ctx.fillStyle = stInfo.col;
        ctx.fillText(stInfo.txt, rect.centerX, barY - 18);
      }

      if (meleeCandidate && meleeCandidate.uid === e.uid) {
        const blink = 0.7 + 0.3 * Math.sin(engine.time * 14);
        ctx.save();
        ctx.globalAlpha = blink;
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.roundRect(rect.centerX - 58, rect.y + rect.h * 0.28, 116, 28, 6);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 14px sans-serif';
        ctx.fillText('[E] 回旋踢处决', rect.centerX, rect.y + rect.h * 0.28 + 19);
        ctx.restore();
      }
      ctx.textAlign = 'left';
    }
  }

  private drawProjectiles(ctx: CanvasRenderingContext2D, engine: DepthCombatEngine): void {
    for (const proj of engine.projectiles) {
      ctx.save();
      ctx.translate(proj.screenX, proj.screenY);
      ctx.rotate(proj.spin);

      ctx.fillStyle = '#e2e8f0';
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-proj.radius, -proj.radius * 0.45);
      ctx.lineTo(proj.radius, 0);
      ctx.lineTo(-proj.radius * 0.3, proj.radius * 0.85);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.restore();

      ctx.strokeStyle = 'rgba(239, 68, 68, 0.75)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(proj.screenX, proj.screenY, proj.radius * 1.15, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  private drawEffects(
    ctx: CanvasRenderingContext2D,
    engine: DepthCombatEngine,
    W: number,
    H: number,
  ): void {
    for (const fx of engine.effects) {
      const t = fx.age / Math.max(0.01, fx.duration);
      const alpha = Math.max(0, 1 - t);

      if (fx.type === 'spark' && fx.x !== undefined && fx.y !== undefined) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = fx.color;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, 4.5 * (1 - t * 0.5), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(fx.x - 7, fx.y);
        ctx.lineTo(fx.x + 7, fx.y);
        ctx.moveTo(fx.x, fx.y - 7);
        ctx.lineTo(fx.x, fx.y + 7);
        ctx.stroke();
        ctx.restore();
      } else if (fx.type === 'ring' && fx.x !== undefined && fx.y !== undefined) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 4 * (1 - t);
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, 16 + (fx.maxR ?? 100) * t, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else if (fx.type === 'flash') {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = fx.color;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      } else if (fx.type === 'text' && fx.x !== undefined && fx.y !== undefined && fx.text) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#000000';
        ctx.fillText(fx.text, fx.x + 1, fx.y - t * 34 + 1);
        ctx.fillStyle = fx.color;
        ctx.fillText(fx.text, fx.x, fx.y - t * 34);
        ctx.restore();
      }
    }
  }

  private drawKnifeGuardOverlay(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    ctx.save();
    ctx.strokeStyle = 'rgba(64, 240, 255, 0.55)';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, W - 8, H - 8);

    ctx.translate(W * 0.5, H - 90);
    ctx.rotate(-0.32);
    ctx.fillStyle = '#cbd5e1';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-160, 0);
    ctx.lineTo(135, -18);
    ctx.lineTo(175, 4);
    ctx.lineTo(-160, 22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('举刀防御中 (松开 F 恢复射击 / 青闪瞬间按 F 精防)', W * 0.5, H - 102);
    ctx.textAlign = 'left';
  }

  private drawCrosshair(ctx: CanvasRenderingContext2D, engine: DepthCombatEngine): void {
    const p = engine.player;
    const mx = engine.input.mouseX;
    const my = engine.input.mouseY - p.recoilOffsetY;
    const radius = engine.getCurrentSpreadRadiusPx();

    ctx.save();
    const isFocused = p.focus >= 0.96;
    const isAiming = p.state === 'AIMING';
    const ringColor = isFocused
      ? '#4ade80'
      : isAiming
        ? '#facc15'
        : 'rgba(226, 232, 240, 0.78)';

    ctx.strokeStyle = ringColor;
    ctx.lineWidth = isFocused ? 2.4 : 1.7;
    ctx.beginPath();
    ctx.arc(mx, my, radius, 0, Math.PI * 2);
    ctx.stroke();

    const tick = 5;
    ctx.beginPath();
    ctx.moveTo(mx - radius - tick, my);
    ctx.lineTo(mx - radius + 2, my);
    ctx.moveTo(mx + radius - 2, my);
    ctx.lineTo(mx + radius + tick, my);
    ctx.moveTo(mx, my - radius - tick);
    ctx.lineTo(mx, my - radius + 2);
    ctx.moveTo(mx, my + radius - 2);
    ctx.lineTo(mx, my + radius + tick);
    ctx.stroke();

    ctx.fillStyle = isFocused ? '#4ade80' : '#f87171';
    ctx.beginPath();
    ctx.arc(mx, my, 2, 0, Math.PI * 2);
    ctx.fill();

    if (p.state === 'RELOADING') {
      const spec = engine.getActiveWeaponSpec();
      const prog = 1 - Math.max(0, p.stateTimer / spec.reloadTime);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(mx, my, radius + 9, -Math.PI * 0.5, -Math.PI * 0.5 + prog * Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawEvacOverlay(
    ctx: CanvasRenderingContext2D,
    engine: DepthCombatEngine,
    W: number,
    H: number,
  ): void {
    const p = engine.player;
    const closest = engine.getClosestEnemyDepth();

    if (closest <= DEPTH_TIERS.CLOSE_MAX + 5) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.85)';
      ctx.beginPath();
      ctx.roundRect(W * 0.5 - 175, 22, 350, 34, 8);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`⚠ 警告：背后敌人已贴脸 (d:${Math.round(closest)})！小心被打断！`, W * 0.5, 44);
    }

    const cx = W * 0.5;
    const cy = H * 0.52;
    const ratio = Math.min(1, p.evacProgress / engine.tuning.evacDurationSec);
    const remain = Math.max(0, engine.tuning.evacDurationSec - p.evacProgress).toFixed(1);

    ctx.save();
    ctx.fillStyle = 'rgba(4, 47, 46, 0.78)';
    ctx.beginPath();
    ctx.arc(cx, cy, 62, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(52, 211, 153, 0.25)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(cx, cy, 54, 0, Math.PI * 2);
    ctx.stroke();

    if (ratio > 0) {
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(cx, cy, 54, -Math.PI * 0.5, -Math.PI * 0.5 + ratio * Math.PI * 2);
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ecfdf5';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(p.isRetreating ? '正在撤离...' : '按住 [W] 逃离', cx, cy - 6);
    ctx.font = 'bold 22px monospace';
    ctx.fillStyle = '#34d399';
    ctx.fillText(`${remain}s`, cx, cy + 22);

    ctx.font = '12px sans-serif';
    ctx.fillStyle = '#a7f3d0';
    ctx.fillText('按 [Q] 或 [Space] 180° 急转身回击敌人', cx, cy + 90);
    ctx.restore();
  }

  private drawRadar(ctx: CanvasRenderingContext2D, engine: DepthCombatEngine): void {
    const x = 16;
    const y = 16;
    const w = 136;
    const h = 114;

    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 10px monospace';
    ctx.fillText('走廊纵深雷达', x + 10, y + 15);

    const mapTop = y + 22;
    const mapH = 74;
    const closeY = mapTop + mapH * (1 - DEPTH_TIERS.CLOSE_MAX / 100);
    ctx.strokeStyle = 'rgba(248, 113, 113, 0.45)';
    ctx.beginPath();
    ctx.moveTo(x + 8, closeY);
    ctx.lineTo(x + w - 8, closeY);
    ctx.stroke();

    for (const e of engine.enemies) {
      if (e.state === 'DEAD') continue;
      const ex = x + 16 + (e.slot / 4) * (w - 32);
      const ey = mapTop + (1 - Math.max(0, Math.min(100, e.depth)) / 100) * mapH;
      ctx.fillStyle =
        e.archetypeId === 'brute' ? '#f97316' : e.archetypeId === 'thrower' ? '#c084fc' : '#ef4444';
      ctx.beginPath();
      ctx.arc(ex, ey, e.archetypeId === 'brute' ? 4.5 : 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    const px = x + w * 0.5;
    const py = y + h - 10;
    ctx.fillStyle = engine.player.facing === 'FRONT' ? '#38bdf8' : '#34d399';
    ctx.beginPath();
    if (engine.player.facing === 'FRONT') {
      ctx.moveTo(px, py - 7);
      ctx.lineTo(px - 6, py + 4);
      ctx.lineTo(px + 6, py + 4);
    } else {
      ctx.moveTo(px, py + 6);
      ctx.lineTo(px - 6, py - 5);
      ctx.lineTo(px + 6, py - 5);
    }
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  private drawBottomHud(
    ctx: CanvasRenderingContext2D,
    engine: DepthCombatEngine,
    W: number,
    H: number,
  ): void {
    const p = engine.player;
    const spec = engine.getActiveWeaponSpec();
    const wState = p.weapons[p.weaponId];
    const meleeTarget = engine.getMeleeCandidate();

    if (meleeTarget && p.state !== 'MELEE_EXECUTION') {
      ctx.save();
      ctx.fillStyle = 'rgba(250, 204, 21, 0.92)';
      ctx.beginPath();
      ctx.roundRect(W * 0.5 - 150, H - 106, 300, 32, 8);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('⚡ 目标硬直！立刻按 [E] 冲刺回旋踢清场', W * 0.5, H - 85);
      ctx.restore();
    }

    ctx.fillStyle = 'rgba(10, 14, 23, 0.88)';
    ctx.fillRect(0, H - 64, W, 64);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
    ctx.beginPath();
    ctx.moveTo(0, H - 64);
    ctx.lineTo(W, H - 64);
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 11px monospace';
    ctx.fillText(`HP ${p.hp}/${p.maxHp}`, 20, H - 42);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(20, H - 34, 170, 14);
    ctx.fillStyle = p.hp > 35 ? '#22c55e' : '#ef4444';
    ctx.fillRect(20, H - 34, 170 * (p.hp / p.maxHp), 14);

    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`小刀耐久 [F] ${p.knifeDurability}%`, 212, H - 42);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(212, H - 34, 145, 14);
    ctx.fillStyle = p.knifeDurability > 25 ? '#38bdf8' : '#f97316';
    ctx.fillRect(212, H - 34, 145 * (p.knifeDurability / 100), 14);

    const spreadPx = engine.getCurrentSpreadRadiusPx().toFixed(1);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`散布半径: ${spreadPx}px | 缩圈: ${Math.round(p.focus * 100)}%`, 380, H - 38);
    ctx.fillStyle = '#64748b';
    ctx.font = '11px monospace';
    ctx.fillText(`状态: ${p.state} | 朝向: ${p.facing}`, 380, H - 18);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(`[1/2] ${spec.name}`, W - 20, H - 40);
    ctx.font = 'bold 22px monospace';
    ctx.fillStyle = wState.mag === 0 ? '#ef4444' : '#facc15';
    ctx.fillText(`${wState.mag} / ${wState.reserve}`, W - 20, H - 16);
    ctx.textAlign = 'left';
  }
}
