import type { FpsAimState } from '../../engine/fps-ballistics.ts';
import type { FpsWeaponSpec } from '../../engine/fps-weapons.ts';
import { bowOffset, crossbowTension } from '../../engine/firearm-motion.ts';
import { litGear } from './industrial-gear.ts';

type Ink = CanvasRenderingContext2D;
type WristAnchor = { x: number; y: number; tilt: number };
type HandLayers = { arm: CanvasImageSource; fingers: CanvasImageSource };

export interface ArcheryRenderInput {
  weapon: FpsWeaponSpec;
  aim: FpsAimState;
  screenAim: { x: number; y: number };
  width: number;
  height: number;
  drawFraction: number;
  loaded: boolean;
  fireCooldown: number;
  reducedMotion: boolean;
  now: number;
  hpRatio: number;
  staminaRatio: number;
  hurtTimer: number;
  hurtSide: string;
  bowImage: HTMLImageElement | null;
  crossbowImage: HTMLImageElement | null;
  handLayers: HandLayers | null;
  drawHand?: typeof drawGlovedHand;
  industrial: boolean;
}

export interface ArcheryRenderResult {
  muzzle: { x: number; y: number };
  leftWrist: WristAnchor;
  rightWrist: WristAnchor;
  grip: { x: number; y: number };
}

const unit = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (v: number) => {
  const t = unit(v);
  return t * t * (3 - 2 * t);
};

function drawGlovedHand(
  c: Ink,
  x: number,
  y: number,
  side: -1 | 1,
  tilt: number,
  scale: number,
  layers: HandLayers | null,
  industrial: boolean,
): WristAnchor {
  c.save();
  c.translate(x, y);
  c.scale(side * scale, scale);
  c.rotate(tilt);
  if (layers) {
    const armImg = industrial ? litGear(layers.arm, 'arm') : layers.arm;
    const finImg = industrial ? litGear(layers.fingers, 'fingers') : layers.fingers;
    c.drawImage(armImg, -160, -348, 320, 880);
    c.drawImage(finImg, -160, -348, 320, 880);
  } else {
    c.fillStyle = '#312f30';
    c.strokeStyle = '#111316';
    c.lineWidth = 3;
    c.beginPath();
    c.roundRect(-42, -20, 84, 340, 20);
    c.fill();
    c.stroke();
  }
  c.restore();
  const offset = 112 * scale;
  return {
    x: x - side * Math.sin(tilt) * offset,
    y: y + Math.cos(tilt) * offset,
    tilt: side * tilt,
  };
}

function drawArrowShaft(
  c: Ink,
  tailX: number,
  tailY: number,
  tipX: number,
  tipY: number,
  ap: boolean,
  scale = 1,
): void {
  const dx = tipX - tailX;
  const dy = tipY - tailY;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;
  const ang = Math.atan2(dy, dx);
  c.save();
  c.translate(tailX, tailY);
  c.rotate(ang);

  // Feathered fletching at tail
  const fletchColor = ap ? '#f59e0b' : '#cbd5e1';
  const fletchEdge = ap ? '#78350f' : '#334155';
  c.fillStyle = fletchColor;
  c.strokeStyle = fletchEdge;
  c.lineWidth = 1.4 * scale;
  for (const s of [-1, 1]) {
    c.beginPath();
    c.moveTo(4 * scale, 0);
    c.lineTo(14 * scale, s * 11 * scale);
    c.lineTo(44 * scale, s * 8 * scale);
    c.lineTo(36 * scale, 0);
    c.closePath();
    c.fill();
    c.stroke();
  }
  // Nock collar
  c.fillStyle = '#1e293b';
  c.fillRect(-3 * scale, -3.5 * scale, 9 * scale, 7 * scale);

  // Wood/carbon shaft with warm rim highlight
  const shaftGrad = c.createLinearGradient(0, -4 * scale, 0, 4 * scale);
  shaftGrad.addColorStop(0, '#291c14');
  shaftGrad.addColorStop(0.35, '#d1a36b');
  shaftGrad.addColorStop(0.75, '#7c5330');
  shaftGrad.addColorStop(1, '#1c1410');
  c.fillStyle = shaftGrad;
  c.fillRect(4 * scale, -3.4 * scale, len - 20 * scale, 6.8 * scale);
  c.strokeStyle = '#120d0a';
  c.lineWidth = 1.2 * scale;
  c.strokeRect(4 * scale, -3.4 * scale, len - 20 * scale, 6.8 * scale);

  // Forged steel or armor-piercing broadhead
  const headBase = len - 22 * scale;
  const headGrad = c.createLinearGradient(headBase, -9 * scale, len, 9 * scale);
  if (ap) {
    headGrad.addColorStop(0, '#78350f');
    headGrad.addColorStop(0.5, '#fbbf24');
    headGrad.addColorStop(1, '#fef3c7');
  } else {
    headGrad.addColorStop(0, '#334155');
    headGrad.addColorStop(0.5, '#cbd5e1');
    headGrad.addColorStop(1, '#f8fafc');
  }
  c.fillStyle = headGrad;
  c.strokeStyle = '#0f172a';
  c.lineWidth = 1.8 * scale;
  c.beginPath();
  c.moveTo(len + 6 * scale, 0);
  c.lineTo(headBase - 2 * scale, -9.5 * scale);
  c.lineTo(headBase + 5 * scale, 0);
  c.lineTo(headBase - 2 * scale, 9.5 * scale);
  c.closePath();
  c.fill();
  c.stroke();
  c.restore();
}

export function drawArcheryViewmodel(c: Ink, input: ArcheryRenderInput): ArcheryRenderResult {
  const {
    weapon,
    aim,
    screenAim,
    width,
    height,
    drawFraction,
    loaded,
    fireCooldown,
    reducedMotion,
    now,
    hpRatio,
    staminaRatio,
    hurtTimer,
    hurtSide,
    bowImage,
    crossbowImage,
    handLayers,
    industrial,
  } = input;

  const drawHand = input.drawHand ?? drawGlovedHand;
  const isBow = !!weapon.drawSeconds;
  const s = height / 720;
  const kick = reducedMotion ? 0 : aim.vmKick;
  const hurtAmt = !reducedMotion && hurtTimer > 0 ? Math.sin(Math.PI * unit(hurtTimer / 0.32)) : 0;
  const hurtDir = hurtSide === 'left' ? 1 : -1;
  const lowHpTremor =
    !reducedMotion && hpRatio < 0.35 ? Math.sin(now * 0.038) * (1 - hpRatio / 0.35) * 4.5 * s : 0;
  const lowStamTremor =
    !reducedMotion && staminaRatio < 0.25
      ? Math.sin(now * 0.044) * (1 - staminaRatio / 0.25) * 4 * s
      : 0;

  if (isBow) {
    const draw = smooth(drawFraction);
    const fullStrain =
      !reducedMotion && draw > 0.72
        ? Math.sin(now * 0.052) * ((draw - 0.72) / 0.28) * 3.4 * s
        : 0;
    const ads = smooth(aim.adsProgress);
    const bob = reducedMotion ? 0 : Math.sin(now * 0.0028) * 5 * s * (1 - ads * 0.6);

    // Release twang vibration right after loosing an arrow
    const releaseWave =
      !reducedMotion && kick > 0.4 ? Math.sin(now * 0.14) * Math.min(1, kick / 14) * 16 * s : 0;

    // Bow held in LEFT hand on left-center; canted slightly clockwise so right hand draws cleanly.
    const bowCenterX =
      screenAim.x - width * (0.14 - 0.055 * ads) + hurtDir * hurtAmt * 28 * s + lowHpTremor;
    const bowCenterY =
      screenAim.y +
      height * (0.16 - 0.11 * ads) +
      bob +
      kick * 1.4 * s -
      hurtAmt * 42 * s +
      fullStrain * 0.5;
    const bowTilt = 0.26 - 0.14 * ads - kick * 0.012 + hurtAmt * 0.14;

    const bowH = 560 * s;
    const bowW = bowImage ? (bowImage.naturalWidth / bowImage.naturalHeight) * bowH : 88 * s;
    const flexX = 1 + draw * 0.12;
    const flexY = 1 - draw * 0.045;

    // Compute world positions of top/bottom limb nocks & shelf from bow transform
    const localToWorld = (lx: number, ly: number) => {
      const fx = lx * flexX;
      const fy = ly * flexY;
      const cos = Math.cos(bowTilt);
      const sin = Math.sin(bowTilt);
      return {
        x: bowCenterX + fx * cos - fy * sin,
        y: bowCenterY + fx * sin + fy * cos,
      };
    };

    const topNock = localToWorld(bowW * 0.36, -bowH * 0.475);
    const botNock = localToWorld(bowW * 0.36, bowH * 0.475);
    const shelfPt = localToWorld(-bowW * 0.02, -bowH * 0.035);
    const riserGrip = localToWorld(bowW * 0.04, bowH * 0.055);

    // String draw point moves from rest line toward the right cheek as draw increases
    const restMidX = (topNock.x + botNock.x) * 0.5 + releaseWave;
    const restMidY = (topNock.y + botNock.y) * 0.5;
    const drawBackX = restMidX + (210 * draw + 24 * ads) * s + fullStrain + lowStamTremor;
    const drawBackY = restMidY + (44 * draw + 32 * (1 - ads)) * s + fullStrain * 0.4;

    // 1. Left support arm holding the bow riser (behind bow body)
    const leftWrist = drawHand(
      c,
      riserGrip.x - 16 * s,
      riserGrip.y + 18 * s,
      -1,
      -0.36 + bowTilt * 0.5 - hurtAmt * 0.25,
      1.04 * s,
      handLayers,
      industrial,
    );

    // 2. Photorealistic recurve bow body sprite
    c.save();
    c.translate(bowCenterX, bowCenterY);
    c.rotate(bowTilt);
    c.scale(flexX, flexY);
    if (bowImage) {
      c.drawImage(bowImage, -bowW / 2, -bowH / 2, bowW, bowH);
    } else {
      c.strokeStyle = '#8b5a33';
      c.lineWidth = 14 * s;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(bowW * 0.35, -bowH * 0.47);
      c.quadraticCurveTo(-bowW * 0.45, 0, bowW * 0.35, bowH * 0.47);
      c.stroke();
    }
    c.restore();

    // 3. Taut braided bowstring (with subtle elastic shadow + warm braided fiber highlight)
    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = '#12100e';
    c.lineWidth = 4.4 * s;
    c.beginPath();
    c.moveTo(topNock.x, topNock.y);
    c.lineTo(drawBackX, drawBackY);
    c.lineTo(botNock.x, botNock.y);
    c.stroke();

    c.strokeStyle = draw >= 0.96 ? '#fef08a' : '#e5d3b3';
    c.lineWidth = 2.1 * s;
    c.stroke();
    c.restore();

    // 4. Nocked arrow resting across bow shelf, angled cleanly toward the center crosshair
    if (loaded && fireCooldown <= 0) {
      const targetX = screenAim.x;
      const targetY = screenAim.y;
      const dirX = targetX - drawBackX;
      const dirY = targetY - drawBackY;
      const dLen = Math.max(1, Math.hypot(dirX, dirY));
      const arrowLen = (290 + 36 * ads) * s;
      const tipX = drawBackX + (dirX / dLen) * arrowLen;
      const tipY = drawBackY + (dirY / dLen) * arrowLen;
      drawArrowShaft(c, drawBackX, drawBackY, tipX, tipY, !!weapon.ap, s);

      // Full-draw ready glint on arrowhead
      if (draw >= 0.96 && !reducedMotion) {
        c.save();
        c.translate(tipX, tipY);
        c.strokeStyle = 'rgba(254, 240, 138, 0.85)';
        c.lineWidth = 2 * s;
        const r = (9 + Math.sin(now * 0.025) * 3) * s;
        c.beginPath();
        c.moveTo(-r, 0);
        c.lineTo(r, 0);
        c.moveTo(0, -r);
        c.lineTo(0, r);
        c.stroke();
        c.restore();
      }
    }

    // 5. Right drawing hand pulling bowstring (and snapping back on release follow-through!)
    const releaseSnap = !reducedMotion && kick > 0.5 ? Math.min(1, kick / 12) : 0;
    const rightHandX =
      draw > 0.04
        ? drawBackX + 26 * s + releaseSnap * 65 * s
        : width * 0.72 + releaseSnap * 68 * s + lowStamTremor;
    const rightHandY =
      draw > 0.04
        ? drawBackY + 24 * s + releaseSnap * 22 * s
        : height * 0.8 + bob + releaseSnap * 24 * s;
    const rightTilt = draw > 0.04 ? -0.72 - draw * 0.22 : -0.34 - releaseSnap * 0.28;
    const rightWrist = drawHand(
      c,
      rightHandX,
      rightHandY,
      1,
      rightTilt,
      1.06 * s,
      handLayers,
      industrial,
    );

    return {
      muzzle: shelfPt,
      leftWrist,
      rightWrist,
      grip: { x: width * 0.5, y: height * 0.94 },
    };
  }

  // ==================== CROSSBOW (Photorealistic + Auto-Cocking) ====================
  const tension = crossbowTension(loaded, aim);
  const cocking = !loaded && aim.reloading && aim.reloadDuration > 0;
  const cockWave = cocking && !reducedMotion ? Math.sin(Math.PI * tension) : 0;
  const offset = bowOffset(false, aim);
  const bob = reducedMotion ? 0 : Math.sin(now * 0.0026) * 4 * s * (1 - aim.adsProgress * 0.65);

  const cx = screenAim.x + height * offset.x + hurtDir * hurtAmt * 20 * s;
  const cy =
    screenAim.y +
    height * (offset.y + 0.028 * cockWave + kick * 0.0022) +
    bob -
    hurtAmt * 28 * s;
  const tilt = -0.15 * cockWave + (reducedMotion ? 0 : -kick * 0.004) + hurtDir * hurtAmt * 0.08;

  const cbH = 470 * s;
  const cbW = crossbowImage
    ? (crossbowImage.naturalWidth / crossbowImage.naturalHeight) * cbH
    : 520 * s;

  // Map crossbow sprite local coords (origin at top-center sight notch, centered X)
  // On crossbow.webp (775x700):
  // - front sight notch is around y = 0.04
  // - left/right prod limb string notches are at x = ±0.482 * cbW, y = 0.215 * cbH
  // - rail runs along x = 0 from y = 0.05 * cbH to latch y = 0.67 * cbH
  const topOffsetY = -cbH * 0.16;

  // 1. Left support hand cradling the wooden fore-end (lower-left)
  const leftHandX = cx - cbW * 0.24 - 18 * s + hurtDir * hurtAmt * 42 * s + lowHpTremor;
  const leftHandY = cy + cbH * 0.42 - hurtAmt * 55 * s;
  const leftWrist = drawHand(
    c,
    leftHandX,
    leftHandY,
    -1,
    -0.54 + tilt * 0.6 - hurtAmt * 0.3,
    1.04 * s,
    handLayers,
    industrial,
  );

  // 2. Crossbow body + dynamic string + seated bolt
  c.save();
  c.translate(cx, cy);
  c.rotate(tilt);

  if (crossbowImage) {
    c.drawImage(crossbowImage, -cbW / 2, topOffsetY, cbW, cbH);
  } else {
    c.fillStyle = '#4a3525';
    c.fillRect(-26 * s, topOffsetY, 52 * s, cbH);
  }

  // Exact string geometry anchored directly inside the forged steel prod notches
  const prodY = topOffsetY + cbH * 0.205;
  const prodHalfW = cbW * 0.486;
  const stringRestY = prodY + 14 * s;
  const stringCockedY = topOffsetY + cbH * 0.645;
  const releaseJitter =
    !reducedMotion && !loaded && !cocking && kick > 0.3
      ? Math.sin(now * 0.15) * Math.min(1, kick / 12) * 14 * s
      : 0;
  const stringCenterY = stringRestY + (stringCockedY - stringRestY) * tension + releaseJitter;

  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = '#0f1114';
  c.lineWidth = 5 * s;
  c.beginPath();
  c.moveTo(-prodHalfW, prodY);
  c.lineTo(0, stringCenterY);
  c.lineTo(prodHalfW, prodY);
  c.stroke();

  c.strokeStyle = loaded ? '#e8d8b9' : '#c6b497';
  c.lineWidth = 2.2 * s;
  c.stroke();

  // Steel string catch / cocking stirrup riding the rail
  c.fillStyle = '#1e242b';
  c.strokeStyle = '#94a3b8';
  c.lineWidth = 1.6 * s;
  c.beginPath();
  c.roundRect(-18 * s, stringCenterY - 5 * s, 36 * s, 10 * s, 3 * s);
  c.fill();
  c.stroke();

  // Seated crossbow bolt (visible when loaded, or sliding in during final 22% of auto-cocking!)
  const boltSlide = loaded ? 1 : cocking && tension > 0.78 ? (tension - 0.78) / 0.22 : 0;
  if (boltSlide > 0) {
    const slideOffset = (1 - smooth(boltSlide)) * 75 * s;
    const boltTailY = stringCockedY - 4 * s + slideOffset;
    const boltTipY = topOffsetY - 18 * s + slideOffset;
    drawArrowShaft(c, 0, boltTailY, 0, boltTipY, !!weapon.ap, s * 1.02);
  }
  c.restore();

  // 3. Right hand: grips pistol stock normally, reaches up to pull string during auto-cocking!
  const pullX = cx + (cocking ? 46 * (1 - tension * 0.35) : 118) * s + lowStamTremor;
  const pullY =
    cocking
      ? cy + (stringCenterY + 34 * s) * Math.cos(tilt)
      : cy + cbH * 0.56 + kick * 1.1 * s;
  const rightTilt = cocking ? -0.68 - tension * 0.18 : -0.34 + tilt;
  const rightWrist = drawHand(
    c,
    pullX,
    pullY,
    1,
    rightTilt,
    1.05 * s,
    handLayers,
    industrial,
  );

  return {
    muzzle: { x: cx, y: cy + topOffsetY },
    leftWrist,
    rightWrist,
    grip: { x: width * 0.5, y: height * 0.94 },
  };
}
