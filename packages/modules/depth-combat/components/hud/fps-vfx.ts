import type { FpsShellKind } from '../../engine/fps-weapons.ts';
import type { ProjectileEntity } from '../../engine/fps-ballistics.ts';

export interface VfxShell {
  type: NonNullable<FpsShellKind>;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  vAngle: number;
  life: number;
}

export interface VfxParticle {
  space: 'world' | 'screen';
  kind: 'spark' | 'smoke' | 'steam' | 'paper';
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
}

export interface VfxBeam {
  type: 'rail' | 'lightning' | 'shockwave';
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  wx?: number;
  wy?: number;
  r?: number;
  maxR?: number;
  color: string;
  width?: number;
  life: number;
  maxLife: number;
}

export interface VfxFloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  big: boolean;
  life: number;
  maxLife: number;
}

export interface VfxDelayedRing {
  delay: number;
  x: number;
  y: number;
  maxR: number;
  color: string;
}

/**
 * Pure Canvas 2D visual effects pool for 2D FPS combat & shooting ranges.
 * Zero audio dependencies — all impact/delay cues are strictly visual.
 */
export type ImpactMaterial = 'wood' | 'target' | 'wall' | 'floor' | 'metal' | 'body' | 'head' | 'paper';

export class FpsVfxPool {
  shells: VfxShell[] = [];
  particles: VfxParticle[] = [];
  beams: VfxBeam[] = [];
  texts: VfxFloatingText[] = [];
  delayedRings: VfxDelayedRing[] = [];
  projectiles: ProjectileEntity[] = [];

  clear(): void {
    this.shells.length = 0;
    this.particles.length = 0;
    this.beams.length = 0;
    this.texts.length = 0;
    this.delayedRings.length = 0;
    this.projectiles.length = 0;
  }

  // The ejection port follows the gun in screen space. Impacts stay in world space.
  ejectShell(type: FpsShellKind, { x, y, angle }: { x: number; y: number; angle: number }): void {
    if (!type) return;
    this.spawnShell(type, x + 30 * Math.cos(angle) - 60 * Math.sin(angle),
      y + 30 * Math.sin(angle) + 60 * Math.cos(angle));
  }

  impact(x: number, y: number, material: ImpactMaterial): void {
    switch (material) {
      case 'paper':
        // Clear the sights quickly, then let each scrap turn and fall.
        for (let i = 0; i < 7; i++) {
          const life = .44 + Math.random() * .24;
          this.particles.push({
            space: 'world', kind: 'paper', x, y,
            vx: (i % 2 ? 1 : -1) * (57 + Math.random() * 119), vy: -46 - Math.random() * 122,
            r: 1.7 + Math.random() * 2.4, color: i % 3 ? '#fff0cb' : '#c0996d',
            alpha: 1, life, maxLife: life,
          });
        }
        return;
      case 'wood': return this.spawnSparks(x, y, 7, '#d9a46d');
      case 'metal': return this.spawnRicochetSparks(x, y);
      case 'head':
      case 'body': return this.spawnBloodMist(x, y, material === 'head');
      case 'target': return this.spawnSparks(x, y, 6, '#ffcd76');
      case 'wall': return this.spawnSparks(x, y, 2, '#8996a3');
      case 'floor':
        this.spawnSparks(x, y, 4, '#c6b697');
        this.particles.push({
          space: 'world', kind: 'smoke', x, y, vx: 0, vy: -42, r: 10,
          color: '#b8ad99', alpha: .44, life: .35, maxLife: .35,
        });
    }
  }

  spawnShell(
    type: NonNullable<FpsShellKind>,
    originX: number,
    originY: number,
    rng: () => number = Math.random,
  ): void {
    this.shells.push({
      type,
      x: originX,
      y: originY,
      vx: 190 + rng() * 150,
      vy: -220 - rng() * 140,
      angle: rng() * Math.PI * 2,
      vAngle: 12 + rng() * 14,
      life: 1.25,
    });
  }

  spawnSmoke(
    originX: number,
    originY: number,
    count: number,
    kind: 'smoke' | 'steam' = 'smoke',
    rng: () => number = Math.random,
  ): void {
    for (let i = 0; i < count; i++) {
      this.particles.push({
        space: 'screen',
        kind,
        x: originX + (rng() - 0.5) * 18,
        y: originY + (rng() - 0.5) * 12,
        vx: (rng() - 0.5) * (kind === 'steam' ? 90 : 45),
        vy: -38 - rng() * (kind === 'steam' ? 90 : 52),
        r: (kind === 'steam' ? 8 : 10) + rng() * 14,
        color: kind === 'steam' ? '#e2e8f0' : '#94a3b8',
        alpha: kind === 'steam' ? 0.42 : 0.24,
        life: 0.48 + rng() * 0.42,
        maxLife: 0.9,
      });
    }
  }

  spawnSparks(
    x: number,
    y: number,
    count: number,
    color: string,
    space: 'world' | 'screen' = 'world',
    rng: () => number = Math.random,
  ): void {
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const spd = 60 + rng() * 210;
      this.particles.push({
        space,
        kind: 'spark',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 40,
        r: 1.8,
        color,
        alpha: 1,
        life: 0.25 + rng() * 0.28,
        maxLife: 0.53,
      });
    }
  }

  /** Heavy crimson mist burst for headshots & melee executions (strictly visual). */
  spawnBloodMist(x: number, y: number, heavy = false, rng: () => number = Math.random): void {
    const count = heavy ? 18 : 9;
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const spd = (heavy ? 55 : 35) + rng() * (heavy ? 185 : 110);
      this.particles.push({
        space: 'world',
        kind: i % 3 === 0 ? 'smoke' : 'spark',
        x: x + (rng() - 0.5) * 10,
        y: y + (rng() - 0.5) * 10,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 30,
        r: i % 3 === 0 ? 7 + rng() * 9 : 2.2 + rng() * 1.4,
        color: i % 2 === 0 ? '#dc2626' : '#7f1d1d',
        alpha: heavy ? 0.92 : 0.72,
        life: 0.28 + rng() * 0.28,
        maxLife: 0.56,
      });
    }
  }

  /** High-contrast cyan/gold spark ricochet for non-AP hits on heavy armor. */
  spawnRicochetSparks(x: number, y: number, rng: () => number = Math.random): void {
    for (let i = 0; i < 12; i++) {
      const a = -Math.PI * 0.85 + rng() * Math.PI * 0.7;
      const spd = 110 + rng() * 220;
      this.particles.push({
        space: 'world',
        kind: 'spark',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        r: 2.0,
        color: i % 2 === 0 ? '#7dd3fc' : '#fde047',
        alpha: 1,
        life: 0.22 + rng() * 0.22,
        maxLife: 0.44,
      });
    }
  }

  /** Shattering ice prism shards for Frost Shatter combos. */
  spawnIceShards(x: number, y: number, rng: () => number = Math.random): void {
    this.spawnShockwave(x, y, 88, '#38bdf8', 0.3);
    for (let i = 0; i < 18; i++) {
      const a = rng() * Math.PI * 2;
      const spd = 95 + rng() * 240;
      this.particles.push({
        space: 'world',
        kind: 'spark',
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 45,
        r: 2.4 + rng() * 1.8,
        color: i % 2 === 0 ? '#e0f2fe' : '#38bdf8',
        alpha: 1,
        life: 0.3 + rng() * 0.28,
        maxLife: 0.58,
      });
    }
  }

  spawnText(x: number, y: number, text: string, color: string, big = false, life = 0.85): void {
    this.texts.push({
      x,
      y,
      vy: -38,
      text,
      color,
      big,
      life,
      maxLife: life,
    });
  }

  spawnShockwave(x: number, y: number, maxR: number, color: string, life = 0.34): void {
    this.beams.push({
      type: 'shockwave',
      wx: x,
      wy: y,
      r: 10,
      maxR,
      color,
      life,
      maxLife: life,
    });
  }

  /** Delayed visual ring (replaces 50m steel gong audio delay with pure visual feedback). */
  scheduleDelayedRing(delaySec: number, x: number, y: number, maxR: number, color: string): void {
    this.delayedRings.push({ delay: delaySec, x, y, maxR, color });
  }

  spawnRailBeam(x1: number, y1: number, x2: number, y2: number, life = 0.45): void {
    this.beams.push({ type: 'rail', x1, y1, x2, y2, color: '#22d3ee', life, maxLife: life });
  }

  spawnLightning(x1: number, y1: number, x2: number, y2: number, color: string, width = 2.8): void {
    this.beams.push({
      type: 'lightning',
      x1,
      y1,
      x2,
      y2,
      color,
      width,
      life: 0.24,
      maxLife: 0.24,
    });
  }

  step(dt: number, rawDt: number): void {
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.vy += 1200 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.angle += s.vAngle * dt;
      s.life -= dt;
      if (s.life <= 0) this.shells.splice(i, 1);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      if (p.kind === 'smoke' || p.kind === 'steam') {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.r += 26 * dt;
      } else {
        p.vy += 380 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    }

    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.life -= rawDt;
      if (b.type === 'shockwave' && b.maxR !== undefined) {
        b.r = b.maxR * (1 - Math.max(0, b.life) / b.maxLife);
      }
      if (b.life <= 0) this.beams.splice(i, 1);
    }

    for (let i = this.delayedRings.length - 1; i >= 0; i--) {
      const dr = this.delayedRings[i];
      dr.delay -= rawDt;
      if (dr.delay <= 0) {
        this.spawnShockwave(dr.x, dr.y, dr.maxR, dr.color, 0.36);
        this.delayedRings.splice(i, 1);
      }
    }

    for (let i = this.texts.length - 1; i >= 0; i--) {
      const f = this.texts[i];
      f.y += f.vy * dt;
      f.life -= rawDt;
      if (f.life <= 0) this.texts.splice(i, 1);
    }
  }

  drawBeamsAndProjectiles(
    ctx: CanvasRenderingContext2D,
    beamActive?: { x1: number; y1: number; x2: number; y2: number; frost: boolean; focused: boolean },
  ): void {
    if (beamActive) {
      ctx.save();
      ctx.strokeStyle = beamActive.frost ? 'rgba(56, 189, 248, 0.55)' : 'rgba(249, 115, 22, 0.55)';
      ctx.lineWidth = beamActive.frost ? 18 : beamActive.focused ? 6 : 11;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(beamActive.x1, beamActive.y1);
      ctx.lineTo(beamActive.x2, beamActive.y2);
      ctx.stroke();

      ctx.strokeStyle = beamActive.frost ? '#e0f2fe' : '#fef08a';
      ctx.lineWidth = beamActive.frost ? 5 : 3;
      ctx.beginPath();
      ctx.moveTo(beamActive.x1, beamActive.y1);
      ctx.lineTo(beamActive.x2, beamActive.y2);
      ctx.stroke();
      ctx.restore();
    }

    for (const b of this.beams) {
      const alpha = Math.max(0, b.life / b.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (b.type === 'rail' && b.x1 !== undefined && b.y1 !== undefined && b.x2 !== undefined && b.y2 !== undefined) {
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 14 * alpha;
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 4 * alpha;
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();

        for (let k = 1; k <= 3; k++) {
          const px = b.x1 + (b.x2 - b.x1) * (k * 0.25);
          const py = b.y1 + (b.y2 - b.y1) * (k * 0.25);
          ctx.strokeStyle = '#67e8f9';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(px, py, (1 - alpha) * 45 + 8, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (
        b.type === 'lightning' &&
        b.x1 !== undefined &&
        b.y1 !== undefined &&
        b.x2 !== undefined &&
        b.y2 !== undefined
      ) {
        ctx.strokeStyle = b.color;
        ctx.lineWidth = b.width ?? 2.8;
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        const segs = 6;
        for (let s = 1; s < segs; s++) {
          const t = s / segs;
          const jx = b.x1 + (b.x2 - b.x1) * t + (Math.random() - 0.5) * 32;
          const jy = b.y1 + (b.y2 - b.y1) * t + (Math.random() - 0.5) * 32;
          ctx.lineTo(jx, jy);
        }
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();
      } else if (b.type === 'shockwave' && b.wx !== undefined && b.wy !== undefined && b.r !== undefined) {
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 5.5 * alpha;
        ctx.beginPath();
        ctx.arc(b.wx, b.wy, Math.max(1, b.r), 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = b.color;
        ctx.globalAlpha = alpha * 0.18;
        ctx.beginPath();
        ctx.arc(b.wx, b.wy, Math.max(1, b.r), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    for (const p of this.projectiles) {
      ctx.save();
      if (p.type === 'grenade' || p.type === 'flashbang') {
        const sc = 0.55 + 0.65 * Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.type === 'flashbang' ? '#e2e8f0' : '#eab308';
        ctx.strokeStyle = p.type === 'flashbang' ? '#38bdf8' : '#1e293b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 9 * sc, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (p.type === 'fireball') {
        const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, p.radius);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.4, '#fde047');
        g.addColorStop(1, 'rgba(249,115,22,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'missile') {
        if (p.trail && p.trail.length > 1) {
          ctx.strokeStyle = 'rgba(232, 121, 249, 0.7)';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(p.trail[0].x, p.trail[0].y);
          for (const pt of p.trail) ctx.lineTo(pt.x, pt.y);
          ctx.stroke();
        }
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'icelance') {
        ctx.strokeStyle = '#bae6fd';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  drawParticles(ctx: CanvasRenderingContext2D, space: 'world' | 'screen'): void {
    for (const p of this.particles) {
      if (p.space !== space) continue;
      const ratio = Math.max(0, p.life / p.maxLife);
      if (p.kind === 'paper') {
        const turn = p.r + (p.maxLife - p.life) * 17;
        ctx.save();
        ctx.globalAlpha = Math.min(1, ratio * 2);
        ctx.fillStyle = p.color;
        ctx.translate(p.x, p.y);
        ctx.rotate(turn * Math.sign(p.vx));
        ctx.scale(p.r, p.r * Math.cos(turn));
        ctx.beginPath();
        ctx.moveTo(-1.3, -.42);
        ctx.lineTo(.84, -.54);
        ctx.lineTo(1.25, .46);
        ctx.lineTo(-.91, .24);
        ctx.fill();
        ctx.restore();
      } else if (p.kind === 'smoke' || p.kind === 'steam') {
        ctx.save();
        ctx.globalAlpha = p.alpha * ratio;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.save();
        ctx.globalAlpha = ratio;
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
        ctx.restore();
      }
    }
  }

  drawTexts(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.textAlign = 'center';
    for (const f of this.texts) {
      ctx.globalAlpha = Math.min(1, (f.life / f.maxLife) * 1.5);
      ctx.font = f.big
        ? 'bold 16px "JetBrains Mono", Consolas, monospace'
        : '600 13px "JetBrains Mono", Consolas, monospace';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.fillText(f.text, f.x + 1, f.y + 1);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.restore();
  }

  drawShells(ctx: CanvasRenderingContext2D): void {
    for (const s of this.shells) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      if (s.type === '12g') {
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(-10, -4, 15, 8);
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(5, -4, 5, 8);
      } else if (s.type === '338') {
        ctx.fillStyle = '#d97706';
        ctx.fillRect(-11, -3, 22, 6);
      } else {
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(-8, -2.5, 16, 5);
      }
      ctx.restore();
    }
  }
}
