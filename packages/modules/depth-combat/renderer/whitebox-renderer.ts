import { phase, CONTACT_PHASE } from '../engine/attack-motion.ts';
import { combatPalette } from './palette.ts';
import { computeViewTransform, type ViewTransform } from './view-transform.ts';
import {
  DEPTH_TIERS,
  getEnemyCoverRect,
  getPartScreenRect,
  PART_MULTIPLIERS,
  VIEWPORT,
  type BodyPartName,
} from '../engine/config.ts';
import { buildCombatDebugOverlay } from '../engine/debug-overlay.ts';
import { findFrameCollision } from '../engine/collision.ts';
import { resolveCombatPose } from '../engine/pose.ts';
import type { DepthCombatEngine } from '../engine/combat-engine.ts';

export interface RenderAccessibilityOptions {
  highContrast?: boolean;
  colorBlindSafe?: boolean;
}

export type EnvironmentMode = '2d' | '3d';

export class WhiteboxRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private backdropImg: HTMLImageElement | null = null;
  private backdropReady = false;
  private highContrast = false;
  private palette = combatPalette();
  private environmentMode: EnvironmentMode = '2d';

  /** When '3d', the WebGL corridor layer owns the environment and enemy sprites. */
  setEnvironmentMode(mode: EnvironmentMode): void {
    this.environmentMode = mode;
  }

  setAccessibility(opts: RenderAccessibilityOptions): void {
    this.highContrast = Boolean(opts.highContrast);
    this.palette = combatPalette(opts.highContrast, opts.colorBlindSafe);
  }

  private hpColor(ratio: number): string {
    return ratio > 0.35 ? this.palette.healthy : this.palette.danger;
  }

  private strokeLabel(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    color: string,
    stroke = 'rgba(4, 8, 14, 0.92)',
  ): void {
    ctx.lineWidth = 3;
    ctx.strokeStyle = stroke;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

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

  compactHud = false;
  drawForeground?: (ctx: CanvasRenderingContext2D, engine: DepthCombatEngine, dt: number) => void;

  render(engine: DepthCombatEngine, viewOverride?: ViewTransform, dt = 0): void {
    const ctx = this.ctx;
    const { width: W, height: H } = VIEWPORT;
    const p = engine.player;
    const view = viewOverride ?? computeViewTransform(engine);
    const has3d = this.environmentMode === '3d';

    ctx.save();
    ctx.clearRect(0, 0, W, H);

    if (view.shakeX !== 0 || view.shakeY !== 0) {
      ctx.translate(view.shakeX, view.shakeY);
    }

    if (view.zoom !== 1) {
      ctx.translate(W * 0.5, H * 0.5);
      ctx.scale(view.zoom, view.zoom);
      ctx.translate(-W * 0.5, -H * 0.5);
    }

    // In 3D mode the corridor scene rotates the camera on the 180 turn.
    if (!has3d && view.slideX !== 0) {
      ctx.translate(view.slideX, 0);
    }

    if (p.facing === 'FRONT') {
      if (has3d) {
        this.drawEnemies(ctx, engine);
        this.drawProjectiles(ctx, engine);
        if (engine.tuning.showHitboxes) this.drawCollisionDebug(ctx, engine);
        this.drawHitUvFeedback(ctx, engine);
        if (engine.sceneState === 'RAIL_MOVE') {
          this.drawRailOverlay(ctx, engine, W, H);
        }
      } else {
        ctx.save();
        if (engine.sceneState === 'RAIL_MOVE' && engine.railDuration > 0) {
          const prog = Math.min(1, engine.railElapsed / engine.railDuration);
          const railZoom = 1.0 + prog * 0.14;
          const bobY = Math.sin(engine.time * 11) * 5;
          ctx.translate(W * 0.5, H * 0.5 + bobY);
          ctx.scale(railZoom, railZoom);
          ctx.translate(-W * 0.5, -H * 0.5);
        }
        this.drawFrontCorridor(ctx, W, H);
        this.drawEnemies(ctx, engine);
        this.drawProjectiles(ctx, engine);
        if (engine.tuning.showHitboxes) this.drawCollisionDebug(ctx, engine);
        this.drawHitUvFeedback(ctx, engine);
        ctx.restore();
        if (engine.sceneState === 'RAIL_MOVE') {
          this.drawRailOverlay(ctx, engine, W, H);
        }
      }
    } else if (!has3d) {
      this.drawBackExitCorridor(ctx, W, H, engine);
    }

    if (p.facing === 'FRONT' && engine.latchedEnemyUid) {
      this.drawLatchedOverlay(ctx, engine, W, H);
    }

    this.drawForeground?.(ctx, engine, dt);
    this.drawEffects(ctx, engine, W, H);

    if (p.facing === 'FRONT' && p.state === 'GUARDING' && !engine.aimView) {
      this.drawKnifeGuardOverlay(ctx, W, H);
    }

    if (!this.compactHud) {
      if (p.facing === 'FRONT') this.drawTactics(ctx, engine, has3d);
      this.drawRadar(ctx, engine);
    }
    this.drawBottomHud(ctx, engine, W, H);

    if (p.facing === 'FRONT' && p.state !== 'TURNING_180' && p.state !== 'MELEE_EXECUTION') {
      if (!engine.aimView || engine.sighted) this.drawCrosshair(ctx, engine);
    }

    if (p.facing === 'BACK') {
      this.drawEvacOverlay(ctx, engine, W, H);
    }

    ctx.restore();
  }

  private drawTactics(ctx: CanvasRenderingContext2D, engine: DepthCombatEngine, three: boolean) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = 'bold 14px sans-serif';
    const preview = engine.sceneState === 'RAIL_MOVE';
    if (preview || engine.time < 2) {
      ctx.fillStyle = '#f5e7bb';
      ctx.fillText(({ open:'空旷长廊 · 横移避斧', volatile:'易燃储藏室 · 射击橙箱击倒近敌',
        fortified:'防爆检查点 · 松开稳瞄隐蔽', normal:'松开稳瞄隐蔽 · R 换弹' })[engine.terrain], 480, 102);
    }
    for (const c of engine.covers) {
      if (c.hp <= 0 || (preview && engine.railDuration - engine.railElapsed > 1)) continue;
      const x = engine.coverScreenX(c);
      const color = c.hp < c.max * 0.4 ? '#ff644f' : c.kind === 'trap' ? '#ffa875' : '#93dace';
      if (!three || preview) {
        ctx.fillStyle = preview ? '#253e4140' : '#253438ee';
        ctx.fillRect(x - 82, 374, 164, 136);
        ctx.strokeStyle = color;
        ctx.strokeRect(x - 82, 374, 164, 136);
      }
      ctx.fillStyle = '#0a1119df';
      ctx.fillRect(x - 60, 380, 120, 25);
      ctx.fillStyle = color;
      ctx.fillRect(x - 60, 403, 120 * c.hp / c.max, 3);
      ctx.fillText(({steel:'铁床',trap:'电击',supply:'弹药箱',portable:'路障'})[c.kind] + ' · ' + c.hp, x, 397);
    }
    ctx.fillStyle = '#081014de';
    ctx.fillRect(325, 465, 310, 25);
    ctx.fillStyle = engine.hidden ? '#9df5db' : '#f2d7ae';
    ctx.fillText([engine.hidden ? '掩体保护' : engine.coverAt(engine.x) ? '探头暴露' : '无遮蔽', engine.perfect ? '极限反击' :
      engine.cooldown ? '闪避 ' + engine.cooldown.toFixed(1) : 'A/D + Space 闪避',
      engine.portable ? 'C 路障' : ''].filter(Boolean).join('   /   '), 480, 482);
    if (engine.enemies.some(e => e.isSpecialAttack && ['WINDUP','PARRY_WINDOW'].includes(e.state))) {
      ctx.fillStyle = '#ff6950';
      ctx.fillText('◆ 重击无法刀挡 · 用掩体、侧闪或打断持械手', 480, 124);
    }
    const target = engine.targetCover();
    if (target || engine.muzzleBlocked()) {
      ctx.fillStyle = '#ffad81';
      ctx.fillText(!target || ['steel','portable'].includes(target.kind) ? '× 枪线受阻' : '击碎掩体',
        engine.input.mouseX, engine.input.mouseY - 28);
    }
    ctx.restore();
  }

  private drawFrontCorridor(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, this.palette.sky);
    bgGrad.addColorStop(1, this.palette.depth);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    if (this.backdropImg && this.backdropReady) {
      ctx.save();
      ctx.globalAlpha = this.highContrast ? 0.36 : 0.68;
      ctx.drawImage(this.backdropImg, 0, 0, W, H);
      ctx.restore();
    }

    // Floor perspective grid for depth readability
    const floorY0 = VIEWPORT.horizonY + 65;
    ctx.strokeStyle = this.highContrast
      ? 'rgba(191, 219, 254, 0.34)'
      : 'rgba(148, 163, 184, 0.2)';
    ctx.lineWidth = 1.5;
    for (let i = 1; i <= 6; i++) {
      const t = i / 6;
      const y = floorY0 + t * (VIEWPORT.floorBottomY - floorY0);
      const halfW = 140 + t * (W * 0.5 - 140);
      ctx.beginPath();
      ctx.moveTo(W * 0.5 - halfW, y);
      ctx.lineTo(W * 0.5 + halfW, y);
      ctx.stroke();
    }

    const vx = W * 0.5;
    const vy = VIEWPORT.horizonY;

    ctx.strokeStyle = this.highContrast
      ? 'rgba(191, 219, 254, 0.5)'
      : 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 2;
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

    drawDepthLine(65, '中距 · 65', this.highContrast ? 'rgba(147, 197, 253, 0.65)' : 'rgba(96, 165, 250, 0.5)');
    drawDepthLine(55, '体术锁敌线 (55)', this.highContrast ? 'rgba(253, 224, 71, 0.7)' : 'rgba(251, 191, 36, 0.5)');
    drawDepthLine(25, '近身危险 · 25', this.highContrast ? 'rgba(255, 158, 61, 0.85)' : 'rgba(248, 113, 113, 0.72)');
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
      .filter((e) => e.state !== 'DEAD' && e.state !== 'LATCHED')
      .sort((a, b) => b.depth - a.depth);

    const meleeCandidate = engine.getMeleeCandidate();
    const labels: Array<{ x: number; y: number }> = [];
    const parts: BodyPartName[] = ['TORSO', 'LEGS', 'HEAD', 'WEAPON_ARM'];

    for (const e of sorted) {
      const arch = engine.getArchetype(e.archetypeId);
      const hitboxes = engine.getHitboxes(arch);
      const rect = engine.screenRect(e);
      const isStaggered = ['STAGGER_HEAD', 'STAGGER_KNEE', 'STAGGER_PARRIED'].includes(e.state);

      // In 3D mode the sprite billboard is drawn by CorridorScene; only the
      // shared screen-space overlays (bars, hitboxes, labels) are kept here.
      if (this.environmentMode !== '3d' || !this.hasArt?.(e.archetypeId)) {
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

      if (rect.anchor === 'FLOOR') {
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
      } else if (rect.anchor === 'CEILING') {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.beginPath();
        ctx.ellipse(
          rect.centerX,
          rect.y + 4,
          rect.w * 0.46,
          Math.max(5, rect.w * 0.1),
          0,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }

      const { danger: dangerCol, guard: airCol } = this.palette;
      let mainFill = arch.bodyColor;
      if (e.hitFlash > 0) mainFill = '#ffffff';
      else if (e.state === 'PARRY_WINDOW') mainFill = airCol;
      else if (e.state === 'WINDUP') mainFill = '#f59e0b';
      else if (e.state === 'ATTACK_ACTIVE') mainFill = dangerCol;
      else if (isStaggered) mainFill = '#facc15';
      else if (e.state === 'KNOCKED_DOWN') mainFill = '#64748b';
      if (this.highContrast && e.hitFlash <= 0 && !isStaggered && e.state !== 'PARRY_WINDOW' && e.state !== 'WINDUP' && e.state !== 'ATTACK_ACTIVE' && e.state !== 'KNOCKED_DOWN') {
        mainFill = arch.accentColor;
      }

      const armCol =
        e.state === 'PARRY_WINDOW'
          ? airCol
          : e.state === 'WINDUP'
            ? '#fbbf24'
            : e.state === 'ATTACK_ACTIVE'
              ? dangerCol
              : mainFill;
      // Segmented silhouettes follow the same normalized anchors as the hit tests.
      const heavy = arch.widthBase > 170;
      const stride = e.state === 'APPROACH' ? Math.sin(e.walkPhase) : 0;
      const outline = this.highContrast ? '#eef6ff' : '#111827';
      ctx.save();
      if (rect.anchor === 'CEILING') {
        ctx.translate(rect.x, rect.y + rect.h);
        ctx.scale(rect.w / 100, -rect.h / 200);
      } else if (rect.anchor === 'LEFT_WALL') {
        ctx.translate(rect.centerX, rect.y + rect.h * 0.5);
        ctx.rotate(0.45);
        ctx.translate(-rect.w * 0.5, -rect.h * 0.5);
        ctx.scale(rect.w / 100, rect.h / 200);
      } else if (rect.anchor === 'RIGHT_WALL') {
        ctx.translate(rect.centerX, rect.y + rect.h * 0.5);
        ctx.rotate(-0.45);
        ctx.translate(-rect.w * 0.5, -rect.h * 0.5);
        ctx.scale(rect.w / 100, rect.h / 200);
      } else {
        ctx.translate(rect.x, rect.y);
        ctx.scale(rect.w / 100, rect.h / 200);
      }
      ctx.lineJoin = 'round';
      const poly = (fill: string, coords: number[], stroke = outline) => {
        ctx.beginPath();
        for (let i = 0; i < coords.length; i += 2) ctx.lineTo(coords[i], coords[i + 1]);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      };
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(50, 112);
        ctx.scale(side, 1);
        const step = stride * side * 8;
        poly(mainFill, [1,0,21,0,27,35,24,72+step,10,72+step,9,40]);
        poly('#202733', [9,63+step,25,62+step,33,78+step,10,78+step]);
        poly('#38404c', [8,30,26,27,28,42,11,45]);
        ctx.restore();
      }
      poly(mainFill, [31,46,13,52,6,86,14,122,24,119,21,84,34,74]);
      poly(mainFill, [25,47,43,40,62,41,78,49,71,102,75,120,26,120,28,90,20,61]);
      poly('#222b38', [23,52,44,47,49,64,56,46,76,52,66,105,33,105]);
      poly(mainFill, [31,59,67,57,65,83,53,96,35,87]);
      poly('#151c25', [26,100,72,98,74,112,25,113]);
      poly(arch.accentColor, [43,101,56,101,56,110,43,110]);
      if (heavy) {
        poly(mainFill, [11,44,34,42,37,61,15,68]);
        poly(mainFill, [66,42,90,46,95,65,70,62]);
        for (const y of [65,76,87]) poly('#502f2f',[35,y,65,y,64,y+6,36,y+6]);
      }
      poly(e.hitFlash > 0 ? '#ffffff' : arch.accentColor, [35,15,42,7,59,8,65,17,62,35,55,46,42,43,35,29]);
      poly('#1a1e29', [34,22,65,19,63,29,37,31]);
      poly(heavy ? '#ff9470' : '#ffe19b', [40,25,60,23,57,26,41,28], 'transparent');
      poly('#252832',[43,35,58,33,56,43,46,43]);
      ctx.save();
      ctx.translate(75,56);
      if (e.state === 'WINDUP' || e.state === 'PARRY_WINDOW') ctx.rotate(-0.65);
      poly(armCol,[-6,-6,10,-5,22,26,13,51,-2,47,4,27]);
      poly('#2c3441',[2,29,22,29,18,45,-1,43]);
      if ((arch.isRanged && !e.disarmed) || heavy) {
        poly('#c8b08a',[4,53,16,-5,20,-4,10,55]);
        poly(armCol,[13,-9,34,-14,33,7,11,3]);
      }
      ctx.restore();
      ctx.restore();
      }

      if (e.state === 'ATTACK_ACTIVE' && (!arch.isRanged || e.disarmed)) {
        const t = phase(e.stateTimer, arch.activeDuration);
        const angle = -1.65 + 2.9 * t;
        ctx.save();
        ctx.strokeStyle = e.isSpecialAttack ? '#ff7853' : '#fff2c5';
        ctx.globalAlpha = Math.min(1, (1 - t) * 3);
        ctx.lineWidth = Math.abs(t - CONTACT_PHASE) < 0.16 ? 6 : 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(rect.centerX, rect.y + rect.h * 0.46, rect.w * 0.58, Math.max(-1.65, angle - 1.25), angle);
        ctx.stroke();
        ctx.restore();
      }

      // Highlight recently hit body part for clear hit feedback
      if ((!this.compactHud || engine.tuning.showHitboxes) && e.lastHitPart && e.lastHitTimer > 0) {
        const norm = hitboxes[e.lastHitPart];
        const pRect = getPartScreenRect(rect, norm, e.depth, e.lastHitPart);
        const pulse = 0.55 + 0.45 * Math.sin(engine.time * 30);
        ctx.save();
        ctx.globalAlpha = Math.min(1, e.lastHitTimer * 2.4) * pulse;
        ctx.strokeStyle = PART_MULTIPLIERS[e.lastHitPart].color;
        ctx.lineWidth = 3.5;
        ctx.setLineDash([]);
        ctx.strokeRect(pRect.x - 2, pRect.y - 2, pRect.w + 4, pRect.h + 4);
        ctx.restore();
      }

      // Foreground destructible cover silhouette (Peek & Cover)
      if (e.coverHp > 0) {
        const cRect = getEnemyCoverRect(rect);
        ctx.save();
        ctx.globalAlpha = e.inCover ? 0.94 : 0.45;
        ctx.fillStyle = '#1e293b';
        ctx.strokeStyle = e.inCover ? '#f59e0b' : '#64748b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(cRect.x, cRect.y, cRect.w, cRect.h, 5);
        ctx.fill();
        ctx.stroke();

        // Hazard diagonal stripe along top edge of cover
        ctx.fillStyle = e.inCover ? 'rgba(245, 158, 11, 0.32)' : 'rgba(148, 163, 184, 0.2)';
        ctx.fillRect(cRect.x + 4, cRect.y + 4, cRect.w - 8, 8);

        // Cover HP bar
        const cRatio = Math.max(0, Math.min(1, e.coverHp / Math.max(1, e.coverMaxHp)));
        ctx.fillStyle = 'rgba(2, 6, 12, 0.85)';
        ctx.fillRect(cRect.x + 8, cRect.y + cRect.h - 14, cRect.w - 16, 6);
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(cRect.x + 8, cRect.y + cRect.h - 14, (cRect.w - 16) * cRatio, 6);

        ctx.textAlign = 'center';
        ctx.font = 'bold 11px sans-serif';
        this.strokeLabel(
          ctx,
          e.inCover ? `🛡 ${e.coverLabel} (可轰碎)` : `${e.coverLabel} · 探头!`,
          cRect.x + cRect.w * 0.5,
          cRect.y + cRect.h * 0.5,
          e.inCover ? '#fde68a' : '#94a3b8',
        );
        ctx.textAlign = 'left';
        ctx.restore();
      }

      // Virtua Cop style inward-shrinking threat countdown ring during WINDUP
      if (e.state === 'WINDUP') {
        const headR = getPartScreenRect(rect, hitboxes.HEAD, 0, 'HEAD');
        const cx = headR.x + headR.w * 0.5;
        const cy = headR.y + headR.h * 0.5;
        const ratio = Math.max(0, Math.min(1, e.stateTimer / Math.max(0.05, e.windupTotal)));
        const ringR = 14 + ratio * 44;
        const ringCol = ratio > 0.55 ? '#facc15' : ratio > 0.25 ? '#fb923c' : '#ef4444';
        ctx.save();
        ctx.strokeStyle = ringCol;
        ctx.lineWidth = e.isSpecialAttack ? 4 : 2.8;
        ctx.beginPath();
        ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
        ctx.stroke();

        // Inner target lock for Boss Cancel Gauge weakpoint
        if (e.isSpecialAttack && e.cancelGaugeMax > 0) {
          ctx.strokeStyle = '#ff5252';
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.arc(cx, cy, 16, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      }

      if (e.state === 'PARRY_WINDOW') {
        const armR = getPartScreenRect(rect, hitboxes.WEAPON_ARM, 0, 'WEAPON_ARM');
        const cx = armR.x + armR.w * 0.5;
        const cy = armR.y + armR.h * 0.5;
        const pulse = 18 + Math.sin(engine.time * 45) * 10;
        ctx.strokeStyle = e.isSpecialAttack ? '#ff5346' : '#40f0ff';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(cx, cy, pulse, 0, Math.PI * 2);
        ctx.stroke();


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

      if (this.compactHud && !engine.tuning.showHitboxes) continue;
      const barW = Math.max(66, Math.min(106, rect.w * 0.78));
      const barX = rect.centerX - barW * 0.5;
      let barY =
        rect.anchor === 'CEILING'
          ? Math.min(VIEWPORT.height - 96, rect.y + rect.h + 14)
          : Math.max(26, rect.y - 16 - (e.slot % 2 ? 0 : 18));
      // Reserve space for the attack cue, name and health bar as a single unit.
      for (const other of labels.slice().sort((a, b) => b.y - a.y)) {
        if (Math.abs(rect.centerX - other.x) < 112 && Math.abs(barY - other.y) < 48) {
          barY = other.y - 48;
        }
      }
      barY = Math.max(38, barY);
      labels.push({ x: rect.centerX, y: barY });
      const hpRatio = Math.max(0, Math.min(1, e.hp / e.maxHp));

      ctx.fillStyle = 'rgba(4, 8, 14, 0.92)';
      ctx.fillRect(barX - 1, barY - 1, barW + 2, 12);
      ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
      ctx.fillRect(barX, barY, barW, 10);
      ctx.fillStyle = this.hpColor(hpRatio);
      ctx.fillRect(barX, barY, barW * hpRatio, 10);
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.7)';
      ctx.lineWidth = 1;
      ctx.strokeRect(barX - 1, barY - 1, barW + 2, 12);

      const stateLabelMap: Record<string, { txt: string; col: string }> = {
        WINDUP: { txt: '▲ 抬手蓄力', col: '#fbbf24' },
        PARRY_WINDOW: e.isSpecialAttack ? { txt: '红光 · 掩护或侧闪', col: '#ff5346' } : { txt: '[F] 精防', col: '#40f0ff' },
        ATTACK_ACTIVE: { txt: arch.isRanged && !e.disarmed ? '飞斧出手' : e.attackDealt ? '挥击结束' : '挥击中', col: '#f87171' },
        ATTACK_RECOVERY: { txt: '○ 后摇破绽', col: '#94a3b8' },
        STAGGER_HEAD: { txt: '★ 捂头硬直', col: '#fde047' },
        STAGGER_KNEE: { txt: '★ 跪地硬直', col: '#fde047' },
        STAGGER_PARRIED: { txt: '★ 弹反晕眩', col: '#40f0ff' },
        KNOCKED_DOWN: { txt: '倒地', col: '#94a3b8' },
        GET_UP: { txt: '起身(霸体)', col: '#cbd5e1' },
      };

      ctx.textAlign = 'center';
      ctx.font = 'bold 12px monospace';
      const statusSuffix = e.crippledLegs
        ? ' [爬行]'
        : e.disarmed
          ? ' [缴械]'
          : rect.anchor === 'CEILING'
            ? ' [顶棚]'
            : rect.anchor === 'LEFT_WALL' || rect.anchor === 'RIGHT_WALL'
              ? ' [侧墙]'
              : '';
      this.strokeLabel(
        ctx,
        `${arch.name}${statusSuffix}  ${Math.ceil(e.hp)}`,
        rect.centerX,
        barY - 5,
        '#e2e8f0',
      );

      // Boss Cancel Gauge bar
      if (e.state === 'WINDUP' && e.isSpecialAttack && e.cancelGaugeMax > 0) {
        const cgRatio = Math.max(0, Math.min(1, e.cancelGauge / e.cancelGaugeMax));
        const cgW = Math.max(96, barW + 18);
        const cgX = rect.centerX - cgW * 0.5;
        const cgY = barY + 14;
        ctx.fillStyle = 'rgba(15, 5, 5, 0.92)';
        ctx.fillRect(cgX - 1, cgY - 1, cgW + 2, 11);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(cgX, cgY, cgW * cgRatio, 9);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(cgX - 1, cgY - 1, cgW + 2, 11);
        ctx.font = 'bold 11px sans-serif';
        this.strokeLabel(ctx, '⚡ 打断槽 · 射头中止重击!', rect.centerX, cgY + 22, '#fde047');
      }

      const stInfo = stateLabelMap[e.state];
      if (stInfo) {
        ctx.font = 'bold 13px sans-serif';
        this.strokeLabel(ctx, stInfo.txt, rect.centerX, barY - 21, stInfo.col);
      }

      if (meleeCandidate && meleeCandidate.uid === e.uid) {
        const blink = 0.78 + 0.22 * Math.sin(engine.time * 14);
        const remain = Math.max(0, e.stateTimer);
        const label = `[E] 回旋踢处决  ${remain.toFixed(1)}s`;
        ctx.save();
        ctx.globalAlpha = blink;
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.roundRect(rect.centerX - 82, rect.y + rect.h * 0.28, 164, 30, 6);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 14px sans-serif';
        ctx.fillText(label, rect.centerX, rect.y + rect.h * 0.28 + 20);
        ctx.restore();
      } else if (isStaggered && !engine.inMeleeReach(e)) {
        const remain = Math.max(0, e.stateTimer);
        ctx.save();
        ctx.font = 'bold 12px sans-serif';
        ctx.fillStyle = 'rgba(250, 204, 21, 0.95)';
        ctx.beginPath();
        ctx.roundRect(rect.centerX - 44, rect.y + rect.h * 0.28, 88, 24, 6);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.fillText(`硬直 ${remain.toFixed(1)}s`, rect.centerX, rect.y + rect.h * 0.28 + 16);
        ctx.restore();
      } else if (!isStaggered && engine.inMeleeReach(e) && e.poiseAccum) {
        // Show most-progressed poise bar to hint upcoming stagger
        const partsForPoise: Array<'HEAD' | 'LEGS' | 'WEAPON_ARM'> = ['HEAD', 'LEGS', 'WEAPON_ARM'];
        let bestPart: 'HEAD' | 'LEGS' | 'WEAPON_ARM' | null = null;
        let bestRatio = 0.18;
        for (const pName of partsForPoise) {
          const ratio = e.poiseAccum[pName] / Math.max(1, arch.poiseMax[pName]);
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestPart = pName;
          }
        }
        if (bestPart) {
          ctx.fillStyle = PART_MULTIPLIERS[bestPart].color;
          ctx.font = 'bold 11px sans-serif';
          this.strokeLabel(
            ctx,
            `${PART_MULTIPLIERS[bestPart].label}韧性 ${Math.round(Math.min(1, bestRatio) * 100)}%`,
            rect.centerX,
            barY - 21,
            PART_MULTIPLIERS[bestPart].color,
          );
        }
      }
      ctx.textAlign = 'left';
    }
  }

  private drawProjectiles(ctx: CanvasRenderingContext2D, engine: DepthCombatEngine): void {
    for (const proj of engine.projectiles) {
      ctx.save();
      if (proj.high) {
        ctx.strokeStyle = '#ff4034';
        ctx.beginPath();
        ctx.ellipse(480 + ((proj.targetX ?? 0) - engine.x) * 136, 440, 114, 22, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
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
        ctx.font = 'bold 17px "Segoe UI", "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(3, 6, 12, 0.95)';
        if (this.compactHud) ctx.translate(0, -44);
        ctx.strokeText(fx.text, fx.x, fx.y - t * 36);
        ctx.fillStyle = fx.color;
        ctx.fillText(fx.text, fx.x, fx.y - t * 36);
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

  private drawRailOverlay(
    ctx: CanvasRenderingContext2D,
    engine: DepthCombatEngine,
    W: number,
    H: number,
  ): void {
    const prog = Math.max(0, Math.min(1, engine.railElapsed / Math.max(0.01, engine.railDuration)));

    // Subtle corridor forward speed streaks
    ctx.save();
    ctx.strokeStyle = 'rgba(244, 203, 114, 0.16)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2 + engine.time * 0.25;
      const r0 = 150 + ((engine.time * 260 + i * 47) % 120);
      const r1 = r0 + 85;
      ctx.beginPath();
      ctx.moveTo(W * 0.5 + Math.cos(ang) * r0, H * 0.45 + Math.sin(ang) * r0 * 0.65);
      ctx.lineTo(W * 0.5 + Math.cos(ang) * r1, H * 0.45 + Math.sin(ang) * r1 * 0.65);
      ctx.stroke();
    }

    // Shootable corridor supply targets
    for (const target of engine.getActiveRailTargets()) {
      const pulse = 0.7 + 0.3 * Math.sin(engine.time * 16);
      const r = target.radius;
      ctx.save();
      ctx.translate(target.screenX, target.screenY);

      ctx.fillStyle = 'rgba(18, 28, 42, 0.92)';
      ctx.strokeStyle = '#f4cb72';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-r, -r * 0.78, r * 2, r * 1.56, 6);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = `rgba(250, 204, 21, ${pulse})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.25 + pulse * 4, 0, Math.PI * 2);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.font = 'bold 12px sans-serif';
      this.strokeLabel(ctx, `🎯 ${target.label}`, 0, 4, '#fef08a');
      ctx.font = 'bold 10px monospace';
      this.strokeLabel(ctx, '快枪击碎!', 0, r + 14, '#f4cb72');
      ctx.restore();
    }

    // Top rail phase progress banner
    const bw = 380;
    const bx = W * 0.5 - bw * 0.5;
    ctx.fillStyle = 'rgba(6, 12, 22, 0.86)';
    ctx.strokeStyle = 'rgba(244, 203, 114, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(bx, 14, bw, 42, 6);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = 'bold 13px sans-serif';
    this.strokeLabel(ctx, `▸ ${engine.railPrompt}`, W * 0.5, 32, '#f4cb72');

    ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
    ctx.fillRect(bx + 18, 41, bw - 36, 7);
    ctx.fillStyle = '#f4cb72';
    ctx.fillRect(bx + 18, 41, (bw - 36) * prog, 7);
    ctx.textAlign = 'left';
    ctx.restore();
  }

  private drawLatchedOverlay(
    ctx: CanvasRenderingContext2D,
    engine: DepthCombatEngine,
    W: number,
    H: number,
  ): void {
    const latched = engine.enemies.find(
      (e) => e.uid === engine.latchedEnemyUid && e.state === 'LATCHED',
    );
    if (!latched) return;

    const jitterX = Math.sin(engine.time * 42) * 8;
    const jitterY = Math.cos(engine.time * 37) * 6;
    const cx = W * 0.5 + jitterX;
    const cy = H * 0.46 + jitterY;

    ctx.save();
    // Red danger vignette
    const vig = ctx.createRadialGradient(W * 0.5, H * 0.5, 110, W * 0.5, H * 0.5, W * 0.55);
    vig.addColorStop(0, 'rgba(127, 29, 29, 0.12)');
    vig.addColorStop(1, 'rgba(185, 28, 28, 0.52)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);

    // Organic clinging silhouette covering ~40% of center screen
    ctx.translate(cx, cy);
    ctx.fillStyle = latched.hitFlash > 0 ? '#ffffff' : 'rgba(24, 38, 30, 0.92)';
    ctx.strokeStyle = '#8ef0b0';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 0, 145, 112, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Clinging limbs/tendrils across lens
    ctx.strokeStyle = '#365442';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    const limbs: Array<[number, number, number, number]> = [
      [-110, -40, -250, -140],
      [110, -40, 250, -140],
      [-115, 35, -260, 130],
      [115, 35, 260, 130],
      [-60, -85, -130, -210],
      [60, -85, 130, -210],
    ];
    for (const [x1, y1, x2, y2] of limbs) {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    // Glowing eyes
    ctx.fillStyle = '#ff5252';
    ctx.beginPath();
    ctx.arc(-42, -18, 12, 0, Math.PI * 2);
    ctx.arc(42, -18, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = 'bold 18px sans-serif';
    this.strokeLabel(
      ctx,
      `⚠ 贴屏遮挡！按 [F] 挥刀斩落 或 连射挣脱 (${latched.latchHitsRemaining})`,
      W * 0.5,
      H * 0.78,
      '#fef08a',
    );
    ctx.textAlign = 'left';
    ctx.restore();
  }

  private drawHitUvFeedback(ctx: CanvasRenderingContext2D, engine: DepthCombatEngine): void {
    const events = engine.debugEvents;
    let hit: (typeof events)[number] | undefined;
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const event = events[i];
      if (event.type === 'HIT' && event.targetUid && event.u !== undefined && event.v !== undefined) {
        hit = event;
        break;
      }
    }
    if (!hit || hit.u === undefined || hit.v === undefined) return;
    const enemy = engine.enemies.find((candidate) => candidate.uid === hit.targetUid);
    if (!enemy || enemy.lastHitTimer <= 0) return;
    const rect = engine.screenRect(enemy);
    const x = rect.x + hit.u * rect.w;
    const y = rect.y + hit.v * rect.h;
    const alpha = Math.min(1, enemy.lastHitTimer * 3);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = hit.part ? PART_MULTIPLIERS[hit.part].color : '#fff7ed';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 8 + (1 - alpha) * 5, 0, Math.PI * 2);
    ctx.moveTo(x - 11, y);
    ctx.lineTo(x - 3, y);
    ctx.moveTo(x + 3, y);
    ctx.lineTo(x + 11, y);
    ctx.moveTo(x, y - 11);
    ctx.lineTo(x, y - 3);
    ctx.moveTo(x, y + 3);
    ctx.lineTo(x, y + 11);
    ctx.stroke();
    ctx.restore();
  }

  private drawCollisionDebug(ctx: CanvasRenderingContext2D, engine: DepthCombatEngine): void {
    const overlay = buildCombatDebugOverlay(engine);
    const catalog = engine.collisionCatalog;

    for (const enemy of engine.enemies) {
      if (enemy.state === 'DEAD' || enemy.state === 'LATCHED') continue;
      const frame = findFrameCollision(catalog, enemy.archetypeId, resolveCombatPose(enemy.state));
      if (!frame) continue;
      const rect = engine.screenRect(enemy);
      const cols = frame.alphaMask.width;
      const rows = frame.alphaMask.height;
      const cw = rect.w / cols;
      const ch = rect.h / rows;
      ctx.save();
      ctx.fillStyle = 'rgba(239, 68, 68, 0.2)';
      ctx.beginPath();
      for (let gy = 0; gy < rows; gy += 1) {
        for (let gx = 0; gx < cols; gx += 1) {
          if (frame.alphaMask.bits[gy * cols + gx] === '1') continue;
          ctx.rect(rect.x + gx * cw, rect.y + gy * ch, cw, ch);
        }
      }
      ctx.fill();
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.4)';
      ctx.lineWidth = 1;
      ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
      ctx.restore();
    }

    for (const wall of catalog?.walls ?? []) {
      ctx.save();
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 4]);
      ctx.beginPath();
      ctx.moveTo(wall.x1, wall.y1);
      ctx.lineTo(wall.x2, wall.y2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = 'bold 11px monospace';
      ctx.fillStyle = '#f9a8d4';
      ctx.fillText(`墙 d=${wall.depth}`, (wall.x1 + wall.x2) * 0.5 + 6, (wall.y1 + wall.y2) * 0.5 - 4);
      ctx.restore();
    }

    for (const info of overlay.enemies) {
      const enemy = engine.enemies.find((candidate) => candidate.uid === info.uid);
      if (!enemy) continue;
      const rect = engine.screenRect(enemy);
      const tags: string[] = [];
      if (info.wallBlocked) tags.push('⛔ 墙后遮挡');
      else if (info.occludedBy) tags.push(`⛔ 被 ${info.occludedBy} 遮挡`);
      if (info.aimAlpha === 'transparent') tags.push('◌ 透明区');
      if (tags.length === 0) continue;
      const label = tags.join(' · ');
      const y = Math.max(18, rect.y - 58);
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = 'bold 12px sans-serif';
      const width = Math.max(108, ctx.measureText(label).width + 16);
      ctx.fillStyle = 'rgba(4, 8, 14, 0.88)';
      ctx.fillRect(rect.centerX - width * 0.5, y - 14, width, 20);
      ctx.strokeStyle = info.wallBlocked ? '#f472b6' : info.occludedBy ? '#fdba74' : '#fca5a5';
      ctx.lineWidth = 1;
      ctx.strokeRect(rect.centerX - width * 0.5, y - 14, width, 20);
      this.strokeLabel(ctx, label, rect.centerX, y, info.wallBlocked ? '#f9a8d4' : '#fca5a5');
      ctx.restore();
    }
  }

  hasArt?: (id: string) => boolean;

  private drawCrosshair(ctx: CanvasRenderingContext2D, engine: DepthCombatEngine): void {
    const p = engine.player;
    const mx = engine.input.mouseX;
    const my = engine.input.mouseY;
    const radius = Math.max(4, engine.getCurrentSpreadRadiusPx());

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

    ctx.fillStyle = '#101722';
    ctx.fillRect(mx - 2, my - 2, 4, 4);
    ctx.fillStyle = '#fff';
    ctx.fillRect(mx - 1, my - 1, 2, 2);
    // Recoil lifts the upper tick, never the point of impact.
    const tick = 5;
    ctx.beginPath();
    ctx.moveTo(mx - radius - tick, my);
    ctx.lineTo(mx - radius + 2, my);
    ctx.moveTo(mx + radius - 2, my);
    ctx.lineTo(mx + radius + tick, my);
    ctx.moveTo(mx, my - radius - tick - p.recoilOffsetY);
    ctx.lineTo(mx, my - radius + 2);
    ctx.moveTo(mx, my + radius - 2);
    ctx.lineTo(mx, my + radius + tick);
    ctx.stroke();

    if (engine.hitMarker > 0) {
      const hmAlpha = Math.min(1, engine.hitMarker / 0.1);
      const d = 13;
      ctx.save();
      ctx.globalAlpha = hmAlpha;
      const weakHit = this.compactHud && engine.enemies.some(e =>
        e.hitFlash > 0 && e.lastHitTimer > 0 && e.lastHitPart && e.lastHitPart !== 'TORSO');
      ctx.strokeStyle = weakHit ? '#ff3028' : '#fff7ed';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(mx - d, my - d); ctx.lineTo(mx - 5, my - 5);
      ctx.moveTo(mx + d, my - d); ctx.lineTo(mx + 5, my - 5);
      ctx.moveTo(mx - d, my + d); ctx.lineTo(mx - 5, my + 5);
      ctx.moveTo(mx + d, my + d); ctx.lineTo(mx + 5, my + 5);
      ctx.stroke();
      ctx.restore();
    }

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
    ctx.fillText('按 [Q] 180° 急转身回击敌人', cx, cy + 90);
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
      const ex = x + w / 2 + (e.worldX ?? e.slot - 2) * (w - 32) / 4.6;
      const ey = mapTop + (1 - Math.max(0, Math.min(100, e.depth)) / 100) * mapH;
      ctx.fillStyle =
        e.archetypeId === 'brute' ? '#f97316' : e.archetypeId === 'thrower' ? '#c084fc' : '#ef4444';
      ctx.beginPath();
      ctx.arc(ex, ey, e.archetypeId === 'brute' ? 4.5 : 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    const px = x + w * 0.5 + engine.x * (w - 32) / 4.6;
    const py = y + h - 10;
    for (const c of engine.covers) {
      if (!c.hp) continue;
      ctx.fillStyle = c.hp < c.max * .4 ? '#ff9b62' : '#88f0de';
      ctx.fillRect(x + w / 2 + c.x * (w - 32) / 4.6 - 13, py - 11, 26, 4);
    }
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
      const remain = Math.max(0, meleeTarget.stateTimer);
      const ratio = Math.max(0, Math.min(1, remain / 2.8));
      ctx.save();
      ctx.fillStyle = 'rgba(250, 204, 21, 0.94)';
      ctx.beginPath();
      ctx.roundRect(W * 0.5 - 185, H - 110, 370, 38, 8);
      ctx.fill();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
      ctx.fillRect(W * 0.5 - 175, H - 80, 350, 4);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(W * 0.5 - 175, H - 80, 350 * ratio, 4);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        `⚡ 目标硬直！立刻按 [E] 回旋踢处决（窗口 ${remain.toFixed(1)}s）`,
        W * 0.5,
        H - 90,
      );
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

    const ready = p.state === 'RELOADING' ? '正在换弹 ' + p.stateTimer.toFixed(1) + 's'
      : p.facing === 'BACK' ? '按住 W 撤离'
      : wState.mag === 0 && !wState.reserve && p.availableWeapons.length === 1 ? '弹药耗尽'
      : wState.mag === 0 ? (wState.reserve ? '空仓 · R 换弹' : '弹药耗尽 · 1/2 换枪')
      : p.state === 'GUARDING' ? '举刀防御'
      : p.state === 'FIRE_RECOVERY' ? '后坐恢复'
      : engine.aimView && !engine.sighted ? '按住右键举枪'
      : engine.aimView && engine.aimView.raised < 1 ? '举枪中'
      : engine.aimView && p.focus < 0.96 ? '左键射击'
      : p.focus >= 0.96 ? '稳瞄就绪' : 'Shift / 右键稳瞄';
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(ready, 380, H - 38);
    ctx.fillStyle = '#314256';
    ctx.fillRect(380, H - 29, 174, 6);
    ctx.fillStyle = p.focus >= 0.96 ? this.palette.healthy : '#69cbea';
    ctx.fillRect(380, H - 29, 174 * p.focus, 6);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(p.availableWeapons.length === 1 ? spec.name : `[1/2] ${spec.name}`, W - 20, H - 40);
    ctx.font = 'bold 22px monospace';
    ctx.fillStyle = wState.mag === 0 ? '#ef4444' : '#facc15';
    ctx.fillText(`${wState.mag} / ${wState.reserve}`, W - 20, H - 16);
    ctx.textAlign = 'left';
  }
}
