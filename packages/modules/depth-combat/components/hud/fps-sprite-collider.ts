import { BEND, LAST_POSE, paintAction } from './action-frames.ts';
import { bakeIndustrialFrame, drawContactShadow } from './industrial-sprite.ts';
import type { Part } from '../../engine/track.ts';
import { enemyPartBoxes, type EnemyPartRegion } from './hudProjection.ts';

/** Alternative cels share the exact same projection, alpha mask, hit test and effects. */
export interface SpriteCel {
  image: HTMLCanvasElement;
  regions: EnemyPartRegion[];
  edge?: { lx: number; ly: number };
  /** Visual centre of the raised bracer, in local pixels. Never used for hit tests. */
  bracer?: { lx: number; ly: number };
}

export type SpriteSheetKey = 'default' | 'brute' | 'latcher';

export interface SpriteDecal {
  /** Local sprite space X (0..160). */
  lx: number;
  /** Local sprite space Y (0..300). */
  ly: number;
  kind: 'hole' | 'scorch' | 'blood';
}

export interface SpriteRenderTransform {
  /** World X at feet center. */
  x: number;
  /** World Y at feet bottom. */
  y: number;
  width: number;
  height: number;
  swayAngle: number;
  stride?: number;
  crouchDrop?: number;
  hitFlash: number;
  chill: number;
  frozen: boolean;
  burning: boolean;
  down: boolean;
  unknown: boolean;
  /** 0..1 knee-drop visual offset after leg hit. */
  legStagger?: number;
  /** 0..1 atmospheric fog blend matching the 3D corridor FogExp2 curve. */
  fogAmount?: number;
  /** Hex CSS fog color (e.g. '#050709') matching the active corridor atmosphere. */
  fogColor?: string;
  /** Optional visual overlays for elite archetypes (pure visual). */
  shieldActive?: boolean;
  regenerating?: boolean;
  enraged?: boolean;
  stunned?: boolean;
  counterWindow?: boolean;
}

export interface SpriteHitResult {
  part: Part;
  lx: number;
  ly: number;
}

const FRAME_W = 160;
const FRAME_H = 300;
const POSE_COUNT = 5;
const KNEE = .71;

const HIP = .38;

// Map a source row into the pose, or undo the exact same mapping for hit detection.
// Bend below the torso to crouch. The planted foot stays at 1 even at full cover.
export function legY(x: number, y: number, stride = 0, inverse = false, drop = 0) {
  const lift = Math.max(0, x < .5 ? stride : -stride);
  const step = 1 - .26 * lift;
  const bend = 1 - drop / (1 - HIP);
  if (inverse) {
    y = y <= HIP + drop ? y - drop : 1 + (y - 1) / bend;
    return y <= KNEE ? y : KNEE + (y - KNEE) / step;
  }
  if (y > KNEE) y = KNEE + (y - KNEE) * step;
  return y <= HIP ? y + drop : 1 + (y - 1) * bend;
}

const PART_INDEX_TO_NAME: readonly (Part | null)[] = [
  null,
  'body',
  'legs',
  'head',
  'hand',
  'weak',
  'shell',
];

const PART_NAME_TO_INDEX: Record<Part, number> = {
  body: 1,
  legs: 2,
  head: 3,
  hand: 4,
  weak: 5,
  shell: 6,
};

const PART_PRIORITY_ORDER: readonly Part[] = ['weak', 'head', 'hand', 'legs', 'body', 'shell'];

interface CachedMask {
  labels: Uint8Array;
  centers: Partial<Record<Part, { lx: number; ly: number }>>;
}

/**
 * Shared realistic sprite asset loader, pixel-accurate alpha + anatomy collider,
 * and unified Canvas 2D sprite renderer with silhouette hit-flash & body-anchored decals.
 * Strictly zero audio dependencies.
 */
type SpriteAssetKey =
  | 'default'
  | 'brute'
  | 'latcher'
  | 'hands'
  | 'handsScifi'
  | 'handsArcane'
  | 'meleeArm'
  | 'meleeFingers'
  | 'knife'
  | 'axe'
  | 'pipe'
  | 'bow'
  | 'crossbow'
  | 'corridor'
  | 'barrel'
  | 'electricBox'
  | 'flyingAxe';

export class SpriteAssetBank {
  // Costumes share anatomy rules, but each atlas owns its alpha masks.
  readonly variants = new Map<string, SpriteAssetBank>();
  readonly cels = new Map<number, SpriteCel>();

  private regions(sheet: SpriteSheetKey, pose: number, parts: readonly Part[]) {
    const cel = this.cels.get(pose);
    return cel
      ? cel.regions.filter(r => parts.includes(r.part))
      : enemyPartBoxes(sheet, pose, parts.map(part => ({ part, x: .5, y: .45 })));
  }

  forEnemy(id: string): SpriteAssetBank {
    return this.variants.get(id) ?? this;
  }

  images: Partial<Record<SpriteAssetKey, HTMLImageElement>> = {};
  private loaded = new Set<string>();
  private actions = new Map<string, HTMLCanvasElement>();
  private litFrames = new Map<string, HTMLCanvasElement>();
  private frame(sheet: SpriteSheetKey, pose: number, image: HTMLImageElement) {
    const cel = this.cels.get(pose);
    if (cel) return { image: cel.image, start: 0, width: cel.image.width, height: cel.image.height };
    if (pose < BEND) {
      const width = image.naturalWidth / POSE_COUNT;
      return { image, start: width * pose, width, height: image.naturalHeight };
    }
    const key = sheet + ':' + pose;
    let frame = this.actions.get(key);
    if (!frame) {
      frame = paintAction(sheet, pose, image, this.loaded.has('latcher') ? this.images.latcher : undefined);
      this.actions.set(key, frame);
    }
    return { image: frame, start: 0, width: frame.width, height: frame.height };
  }
  private maskCache = new Map<string, CachedMask>();
  private whiteCanvasCache = new Map<string, HTMLCanvasElement>();
  private iceCanvasCache = new Map<string, HTMLCanvasElement>();
  private fogCanvasCache = new Map<string, HTMLCanvasElement>();

  load(urls: Partial<Record<SpriteAssetKey, string>>): void {
    const entries = Object.entries(urls) as Array<[SpriteAssetKey, string | undefined]>;
    for (const [key, url] of entries) {
      if (!url || this.images[key]) continue;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        this.images[key] = img;
        this.loaded.add(key);
        if (key === 'default' || key === 'brute' || key === 'latcher') {
          this.actions.clear();
          this.litFrames.clear();
          this.maskCache.clear();
          this.whiteCanvasCache.clear();
          this.iceCanvasCache.clear();
          this.fogCanvasCache.clear();
        }
      };
      img.src = url;
      this.images[key] = img;
    }
  }

  get spritesReady(): boolean {
    return this.loaded.has('default') && (this.loaded.has('brute') || this.cels.size > 0);
  }

  get handsImage(): HTMLImageElement | null {
    return this.loaded.has('hands') ? (this.images.hands ?? null) : null;
  }

  meleeGrip(kind: 'knife' | 'axe' | 'pipe') {
    if (!this.loaded.has('meleeArm') || !this.loaded.has('meleeFingers') || !this.loaded.has(kind)) {
      return null;
    }
    return {
      arm: this.images.meleeArm!,
      weapon: this.images[kind]!,
      fingers: this.images.meleeFingers!,
    };
  }

  get archeryImages(): { bow: HTMLImageElement | null; crossbow: HTMLImageElement | null } {
    return {
      bow: this.loaded.has('bow') ? (this.images.bow ?? null) : null,
      crossbow: this.loaded.has('crossbow') ? (this.images.crossbow ?? null) : null,
    };
  }

  get handsScifiImage(): HTMLImageElement | null {
    return this.loaded.has('handsScifi') ? (this.images.handsScifi ?? null) : null;
  }

  get handsArcaneImage(): HTMLImageElement | null {
    return this.loaded.has('handsArcane') ? (this.images.handsArcane ?? null) : null;
  }

  get propImages(): {
    barrel: HTMLImageElement | null;
    electricBox: HTMLImageElement | null;
    flyingAxe: HTMLImageElement | null;
  } {
    return {
      barrel: this.loaded.has('barrel') ? (this.images.barrel ?? null) : null,
      electricBox: this.loaded.has('electricBox') ? (this.images.electricBox ?? null) : null,
      flyingAxe: this.loaded.has('flyingAxe') ? (this.images.flyingAxe ?? null) : null,
    };
  }

  get corridorImage(): HTMLImageElement | null {
    return this.loaded.has('corridor') ? (this.images.corridor ?? null) : null;
  }

  getSpriteImage(sheet: SpriteSheetKey): HTMLImageElement | null {
    if (this.loaded.has(sheet)) return this.images[sheet] ?? null;
    // Graceful fallback while optional latcher sheet is absent/loading
    if (sheet === 'latcher' && this.loaded.has('default')) return this.images.default ?? null;
    return null;
  }

  private getOrBuildMask(
    sheet: SpriteSheetKey,
    pose: number,
    parts: readonly Part[],
  ): CachedMask | null {
    const img = this.getSpriteImage(sheet);
    if (!img) return null;
    const safePose = Math.max(0, Math.min(LAST_POSE, Math.floor(pose)));
    const key = `${sheet}:${safePose}:${parts.join(',')}`;
    const cached = this.maskCache.get(key);
    if (cached) return cached;

    try {
      const canvas = document.createElement('canvas');
      canvas.width = FRAME_W;
      canvas.height = FRAME_H;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;

      const frame = this.frame(sheet, safePose, img);
      ctx.clearRect(0, 0, FRAME_W, FRAME_H);
      ctx.drawImage(frame.image, frame.start, 0, frame.width, frame.height, 0, 0, FRAME_W, FRAME_H);
      const pixels = ctx.getImageData(0, 0, FRAME_W, FRAME_H).data;

      const regions = this.regions(sheet, safePose, parts);
      const ordered = [...regions].sort(
        (a, b) => PART_PRIORITY_ORDER.indexOf(a.part) - PART_PRIORITY_ORDER.indexOf(b.part),
      );

      const labels = new Uint8Array(FRAME_W * FRAME_H);
      const sumX = new Float64Array(PART_INDEX_TO_NAME.length);
      const sumY = new Float64Array(PART_INDEX_TO_NAME.length);
      const counts = new Uint32Array(PART_INDEX_TO_NAME.length);

      for (let y = 0; y < FRAME_H; y++) {
        const rowOff = y * FRAME_W;
        for (let x = 0; x < FRAME_W; x++) {
          const alpha = pixels[(rowOff + x) * 4 + 3];
          if (alpha <= 48) continue;
          let assigned = 0;
          for (let i = 0; i < ordered.length; i++) {
            const r = ordered[i];
            if (Math.abs(x - r.x) <= r.w / 2 && Math.abs(y - r.y) <= r.h / 2) {
              assigned = PART_NAME_TO_INDEX[r.part];
              break;
            }
          }
          // Fall back to torso (or shell when unrevealed) for opaque sprite pixels
          // between bounding boxes so visible body flesh never falsely whiffs.
          if (assigned === 0) {
            assigned = parts.includes('shell') ? PART_NAME_TO_INDEX.shell : PART_NAME_TO_INDEX.body;
          }
          labels[rowOff + x] = assigned;
          sumX[assigned] += x;
          sumY[assigned] += y;
          counts[assigned] += 1;
        }
      }

      const centers: Partial<Record<Part, { lx: number; ly: number }>> = {};
      for (let idx = 1; idx < PART_INDEX_TO_NAME.length; idx++) {
        const part = PART_INDEX_TO_NAME[idx];
        if (!part || counts[idx] === 0) continue;
        // Split regions (legs, hands) can have a transparent centroid. Prefer an
        // interior pixel close to the centroid so the diagnostic aim point is usable.
        const cx = sumX[idx] / counts[idx], cy = sumY[idx] / counts[idx];
        let best = Infinity;
        for (let i=0; i<labels.length; i++) {
          if (labels[i] !== idx) continue;
          const x = i % FRAME_W, y = Math.floor(i / FRAME_W);
          const distance = (x-cx)**2 + (y-cy)**2;
          if (distance >= best) continue;
          let inset = 0;
          for (let r=1; r<=5 && x>=r && x+r<FRAME_W; r++) {
            if ([i-r,i+r,i-r*FRAME_W,i+r*FRAME_W].some(j=>labels[j]!==idx)) break;
            inset = r;
          }
          const score = distance + (5-inset)*250;
          if (score < best) {
            best = score;
            centers[part] = {lx:x+.5, ly:y+.5};
          }
        }
      }

      const result: CachedMask = { labels, centers };
      this.maskCache.set(key, result);
      return result;
    } catch {
      return null;
    }
  }

  /**
   * Builds a solid-color offscreen silhouette frame (used for crisp contour hit-flash & freeze tint).
   */
  private getTintedSilhouette(
    sheet: SpriteSheetKey,
    pose: number,
    color: string,
    cache: Map<string, HTMLCanvasElement>,
  ): HTMLCanvasElement | null {
    const img = this.getSpriteImage(sheet);
    if (!img) return null;
    const safePose = Math.max(0, Math.min(LAST_POSE, Math.floor(pose)));
    const key = `${sheet}:${safePose}:${color}`;
    const existing = cache.get(key);
    if (existing) return existing;

    const canvas = document.createElement('canvas');
    canvas.width = FRAME_W;
    canvas.height = FRAME_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const frame = this.frame(sheet, safePose, img);
    ctx.drawImage(frame.image, frame.start, 0, frame.width, frame.height, 0, 0, FRAME_W, FRAME_H);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, FRAME_W, FRAME_H);
    ctx.globalCompositeOperation = 'source-over';
    cache.set(key, canvas);
    return canvas;
  }

  /**
   * Returns a guaranteed opaque local pixel coordinate (0..160, 0..300) for a given part.
   */
  getPartLocalCenter(
    sheet: SpriteSheetKey,
    pose: number,
    parts: readonly Part[],
    part: Part,
  ): { lx: number; ly: number } {
    const mask = this.getOrBuildMask(sheet, pose, parts);
    const exact = mask?.centers[part];
    if (exact) return exact;
    const regions = this.regions(sheet, pose, parts);
    const box = regions.find((r) => r.part === part) ?? regions[0];
    return box ? { lx: box.x, ly: box.y } : { lx: FRAME_W / 2, ly: FRAME_H / 2 };
  }

  /**
   * Inverse-transforms a world point (wx, wy) into local 160x300 sprite space
   * (undoing foot-pivot sway rotation) and checks real opaque pixel alpha + anatomy part.
   */
  hitTestSprite(
    worldX: number,
    worldY: number,
    sheet: SpriteSheetKey,
    pose: number,
    parts: readonly Part[],
    transform: Pick<SpriteRenderTransform, 'x' | 'y' | 'width' | 'height' | 'swayAngle' | 'stride' | 'crouchDrop'>,
  ): SpriteHitResult | null {
    if (transform.width <= 0 || transform.height <= 0) return null;

    const dx = worldX - transform.x;
    const dy = worldY - transform.y;
    const rad = -transform.swayAngle * 0.08;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const rx = dx * cos - dy * sin;
    const ry = dx * sin + dy * cos;

    const lx = (rx / transform.width + 0.5) * FRAME_W;
    const ly = legY(lx / FRAME_W, ry / transform.height + 1, transform.stride, true, transform.crouchDrop) * FRAME_H;
    if (lx < 0 || lx >= FRAME_W || ly < 0 || ly >= FRAME_H) return null;

    const mask = this.getOrBuildMask(sheet, pose, parts);
    if (mask) {
      const ix = Math.floor(lx);
      const iy = Math.floor(ly);
      const labelIdx = mask.labels[iy * FRAME_W + ix];
      if (labelIdx === 0) return null; // Transparent background pixel = true miss!
      const part = PART_INDEX_TO_NAME[labelIdx] ?? 'body';
      return { part, lx, ly };
    }

    // Fallback when image isn't decoded yet: compact anatomical box check
    const regions = this.regions(sheet, pose, parts);
    const ordered = [...regions].sort(
      (a, b) => PART_PRIORITY_ORDER.indexOf(a.part) - PART_PRIORITY_ORDER.indexOf(b.part),
    );
    for (const r of ordered) {
      if (Math.abs(lx - r.x) <= r.w / 2 && Math.abs(ly - r.y) <= r.h / 2) {
        return { part: r.part, lx, ly };
      }
    }
    return null;
  }

  /**
   * Checks whether a world aim coordinate lands on an opaque pixel of any living enemy
   * so RE4R laser sights can project a crisp contour-hugged red dot.
   */
  raycastLaserDot(
    worldX: number,
    worldY: number,
    targets: ReadonlyArray<{
      sheet: SpriteSheetKey;
      pose: number;
      parts: readonly Part[];
      transform: Pick<SpriteRenderTransform, 'x' | 'y' | 'width' | 'height' | 'swayAngle'>;
    }>,
  ): { onEnemy: boolean; wx: number; wy: number; part?: Part } {
    for (const t of targets) {
      const hit = this.hitTestSprite(worldX, worldY, t.sheet, t.pose, t.parts, t.transform);
      if (hit) {
        return { onEnemy: true, wx: worldX, wy: worldY, part: hit.part };
      }
    }
    return { onEnemy: false, wx: worldX, wy: worldY };
  }

  /**
   * Draws a realistic sprite target/enemy anchored at feet center (x, y) in Canvas world space,
   * complete with ground shadow, sway recoil rotation, contour hit-flash, freeze/chill tint,
   * body-anchored bullet holes/blood/scorches, burning flames, and optional hover part cue.
   */
  drawSpriteTarget(
    ctx: CanvasRenderingContext2D,
    sheet: SpriteSheetKey,
    pose: number,
    transform: SpriteRenderTransform,
    decals: readonly SpriteDecal[],
    opts?: {
      hoverPart?: Part | null;
      parts?: readonly Part[];
      nowMs?: number;
      isStandee?: boolean;
      armorBadge?: boolean;
      localFlash?: boolean;
      industrial?: boolean;
      footInset?: number;
      statusTint?: string;
      flashPoint?: SpriteDecal;
    },
  ): void {
    const { x, y, width, height, swayAngle, hitFlash, chill, frozen, burning, unknown } = transform;
    const nowMs = opts?.nowMs ?? performance.now();
    const safePose = Math.max(0, Math.min(LAST_POSE, Math.floor(pose)));

    ctx.save();

    // 1. Ground contact shadow or range standee base (attenuated by distance fog)
    const fogAlpha = Math.max(0, Math.min(0.9, transform.fogAmount ?? 0));
    if (opts?.industrial) {
      drawContactShadow(ctx, x, y, width, height, fogAlpha);
    } else {
      const shadowAlpha = 0.48 * (1 - fogAlpha * 0.65);
      ctx.fillStyle = `rgba(0, 0, 0, ${shadowAlpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(x, y + (opts?.footInset === undefined ? 3 : -opts.footInset * height), width * 0.42, Math.max(4, height * 0.04), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (opts?.isStandee) {
      ctx.fillStyle = '#334155';
      ctx.fillRect(x - width * 0.28, y - 4, width * 0.56, 7);
    }

    // 2. Foot-pivot spring sway rotation + subtle knee drop on leg stagger / down
    const kneelDrop = (transform.down ? height * 0.08 : 0) + (transform.legStagger ?? 0) * height * 0.035;
    ctx.translate(x, y + kneelDrop);
    ctx.rotate(swayAngle * 0.08);
    if (transform.down) ctx.scale(1.04, 0.88);
    else if ((transform.legStagger ?? 0) > 0.05) {
      const dip = 1 - (transform.legStagger ?? 0) * 0.06;
      ctx.scale(1 + (transform.legStagger ?? 0) * 0.03, dip);
    }

    const img = this.getSpriteImage(sheet);
    if (img) {
      const frame = this.frame(sheet, safePose, img);
      ctx.save();
      if (unknown) {
        ctx.filter = 'brightness(0.45) contrast(1.25) saturate(0.2)';
      }
      const drawFrame = (source: HTMLImageElement | HTMLCanvasElement, start: number, frameWidth: number, frameHeight: number) => {
        const { stride, crouchDrop: drop } = transform;
        if (!stride && !drop) {
          ctx.drawImage(source, start, 0, frameWidth, frameHeight, -width/2, -height, width, height);
          return;
        }
        const strip = (x: number, w: number, from: number, to: number) => {
          const y = legY(x, from, stride, false, drop);
          const end = legY(x, to, stride, false, drop);
          ctx.drawImage(source, start + x*frameWidth, from*frameHeight, w*frameWidth, (to-from)*frameHeight,
            (x-.5)*width, (y-1)*height, w*width, (end-y)*height);
        };
        if (drop) strip(0, 1, 0, HIP);
        strip(0, 1, drop ? HIP : 0, stride ? KNEE : 1);
        if (stride) for (const side of [0, .5]) strip(side, .5, KNEE, 1);
      };
      if (opts?.industrial && !unknown) {
        const key = sheet + ':' + safePose;
        let lit = this.litFrames.get(key);
        if (!lit) {
          lit = bakeIndustrialFrame(frame);
          this.litFrames.set(key, lit);
        }
        drawFrame(lit, 0, lit.width, lit.height);
      } else {
        drawFrame(frame.image, frame.start, frame.width, frame.height);
      }
      ctx.restore();

      if (opts?.statusTint) {
        const tint = this.getTintedSilhouette(sheet, safePose, opts.statusTint, this.iceCanvasCache);
        if (tint) {
          ctx.save();
          ctx.globalAlpha *= 0.26;
          drawFrame(tint, 0, tint.width, tint.height);
          ctx.restore();
        }
      }

      // 2b. Distance-matched corridor fog silhouette tint so far sprites melt into gloom
      if (fogAlpha > 0.02) {
        const fogSil = this.getTintedSilhouette(
          sheet,
          safePose,
          transform.fogColor ?? '#050709',
          this.fogCanvasCache,
        );
        if (fogSil) {
          ctx.save();
          ctx.globalAlpha *= fogAlpha;
          drawFrame(fogSil, 0, fogSil.width, fogSil.height);
          ctx.restore();
        }
      }

      // 3. True contour hit-flash (no white rectangular boxes!)
      if (hitFlash > 0.1) {
        const white = this.getTintedSilhouette(sheet, safePose, '#ffffff', this.whiteCanvasCache);
        if (white) {
          ctx.save();
          const point = opts?.localFlash ? opts.flashPoint ?? decals.at(-1) : undefined;
          if (point) {
            // Clip the silhouette to the last impact, in the same frame as the decal.
            ctx.globalAlpha *= .16 * hitFlash;
            drawFrame(white, 0, white.width, white.height);
            ctx.beginPath();
            ctx.arc((point.lx/FRAME_W-.5)*width, (legY(point.lx/FRAME_W, point.ly/FRAME_H, transform.stride, false, transform.crouchDrop)-1)*height,
              Math.max(12,width*(.18-.09*hitFlash)),0,2*Math.PI);
            ctx.clip();
          }
          ctx.globalAlpha = Math.min(0.82, hitFlash * (opts?.localFlash && !point ? .3 : .85));
          drawFrame(white, 0, white.width, white.height);
          ctx.restore();
        }
      }

      // 4. Chill / Freeze contour ice overlay
      if (frozen || chill > 15) {
        const ice = this.getTintedSilhouette(
          sheet,
          safePose,
          frozen ? '#38bdf8' : '#7dd3fc',
          this.iceCanvasCache,
        );
        if (ice) {
          ctx.save();
          ctx.globalAlpha = frozen ? 0.52 : Math.min(0.32, (chill / 100) * 0.34);
          ctx.drawImage(ice, -width / 2, -height, width, height);
          ctx.restore();
        }
        if (frozen) {
          ctx.save();
          ctx.strokeStyle = 'rgba(186, 230, 253, 0.85)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(0, -height * 0.96);
          ctx.lineTo(width * 0.36, -height * 0.45);
          ctx.lineTo(0, -height * 0.04);
          ctx.lineTo(-width * 0.36, -height * 0.45);
          ctx.closePath();
          ctx.stroke();
          ctx.restore();
        }
      }
    } else {
      // Minimal placeholder silhouette if asset is still loading
      ctx.fillStyle = hitFlash > 0.2 ? '#ffffff' : '#475569';
      ctx.fillRect(-width * 0.26, -height * 0.78, width * 0.52, height * 0.78);
      ctx.beginPath();
      ctx.arc(0, -height * 0.86, width * 0.16, 0, Math.PI * 2);
      ctx.fill();
    }

    // Optional armor chest marker for armored standee target in /range
    if (opts?.armorBadge) {
      ctx.save();
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.85)';
      ctx.fillStyle = 'rgba(30, 41, 59, 0.45)';
      ctx.lineWidth = 2;
      const bw = width * 0.34;
      const bh = height * 0.19;
      ctx.fillRect(-bw / 2, -height * 0.58, bw, bh);
      ctx.strokeRect(-bw / 2, -height * 0.58, bw, bh);
      ctx.fillStyle = '#d8b4fe';
      ctx.font = `bold ${Math.max(8, Math.round(height * 0.048))}px "JetBrains Mono", Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText('ARMOR', 0, -height * 0.47);
      ctx.restore();
    }

    // 5. Body-anchored persistent decals (move & rotate naturally with the enemy!)
    for (const d of decals) {
      const dx = (d.lx / FRAME_W - 0.5) * width;
      const dy = (legY(d.lx / FRAME_W, d.ly / FRAME_H, transform.stride, false, transform.crouchDrop) - 1) * height;
      const r = Math.max(1.8, width * 0.022);
      if (d.kind === 'scorch') {
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.arc(dx, dy, r * 1.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#090d14';
        ctx.beginPath();
        ctx.arc(dx, dy, r * 0.65, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.kind === 'blood') {
        ctx.fillStyle = 'rgba(153, 27, 27, 0.86)';
        ctx.beginPath();
        ctx.arc(dx, dy, r * 1.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#450a0a';
        ctx.beginPath();
        ctx.arc(dx, dy, r * 0.58, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#090d14';
        ctx.beginPath();
        ctx.arc(dx, dy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 6. Hover part micro-brackets (visual aid only, never locks shots)
    if (opts?.hoverPart && opts.parts) {
      const regions = this.regions(sheet, safePose, opts.parts);
      const box = regions.find((r) => r.part === opts.hoverPart);
      if (box) {
        const bx = (box.x / FRAME_W - 0.5) * width;
        const by = (box.y / FRAME_H - 1) * height;
        const bw = (box.w / FRAME_W) * width;
        const bh = (box.h / FRAME_H) * height;
        const color =
          opts.hoverPart === 'head' || opts.hoverPart === 'weak'
            ? 'rgba(244, 63, 94, 0.85)'
            : opts.hoverPart === 'hand'
              ? 'rgba(251, 191, 36, 0.85)'
              : 'rgba(248, 250, 252, 0.55)';
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(bx - bw / 2, by - bh / 2, bw, bh);
        ctx.restore();
      }
    }

    // 7. Burning dynamic flame visual
    if (burning) {
      const flick = Math.sin(nowMs * 0.022) * 3.5;
      ctx.save();
      ctx.fillStyle = 'rgba(249, 115, 22, 0.85)';
      ctx.beginPath();
      ctx.arc(flick * 0.4, -height * 0.65 + flick, Math.max(6, width * 0.11), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(253, 224, 71, 0.92)';
      ctx.beginPath();
      ctx.arc(-flick * 0.3, -height * 0.63 + flick, Math.max(3, width * 0.055), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 8. Pure-visual elite archetype overlays (shield barrier, regen glow, enrage rim, stun arcs)
    if (transform.shieldActive) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.fillStyle = 'rgba(14, 165, 233, 0.14)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(0, -height * 0.52, width * 0.44, height * 0.46, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    if (transform.regenerating) {
      const pulse = 0.25 + 0.2 * Math.sin(nowMs * 0.01);
      ctx.save();
      ctx.strokeStyle = `rgba(74, 222, 128, ${pulse.toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, -height * 0.5, width * 0.38, height * 0.44, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (transform.enraged) {
      const pulse = 0.45 + 0.35 * Math.sin(nowMs * 0.02);
      ctx.save();
      ctx.strokeStyle = `rgba(239, 68, 68, ${pulse.toFixed(3)})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(0, -height * 0.5, width * 0.42, height * 0.48, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (transform.stunned) {
      const a = nowMs * 0.03;
      ctx.save();
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * width * 0.25, -height * 0.72);
      ctx.lineTo(-Math.sin(a) * width * 0.28, -height * 0.55);
      ctx.lineTo(Math.cos(a + 1.5) * width * 0.25, -height * 0.38);
      ctx.stroke();
      ctx.restore();
    }
    if (transform.counterWindow) {
      // Subtle cool rim cue only (no giant blue oval obstructing the enemy silhouette).
      void nowMs;
    }

    ctx.restore();
  }
}
