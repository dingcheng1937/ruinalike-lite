import type { FpsArenaEngine } from '../../engine/fps-arena-engine.ts';
import { EXECUTION_CONTACT_MS } from '../../engine/melee.ts';

import { drawCondition, drawLeftWristHealth, drawRightWristStamina } from './combat-instruments.ts';
import { drawIndustrialBoot, litGear } from './industrial-gear.ts';
import { drawContactInk } from './contact-ink.ts';

type Ink = CanvasRenderingContext2D;
const unit = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => {
  const t = unit(v);
  return t * t * (3 - 2 * t);
};

function shape(c: Ink, path: string, fill: string | CanvasGradient, line = '#110f10', weight = 3) {
  const p = new Path2D(path);
  c.fillStyle = fill;
  c.fill(p);
  c.strokeStyle = line;
  c.lineWidth = weight;
  c.stroke(p);
}

function leather(c: Ink, w = 66) {
  const g = c.createLinearGradient(-w, 0, w, 0);
  ['#0b0d0f', '#343033', '#544e47', '#272528', '#111217'].forEach((s, i) =>
    g.addColorStop(i / 4, s),
  );
  return g;
}

function blade(c: Ink) {
  shape(c, 'M-12 30 L-13 -184 Q-11 -220 14 -243 L15 30Z', '#a8b3af');
  shape(c, 'M-10 11 L-10 -181 L6 -215 L5 15Z', '#4c5559', '#262627', 1);
  shape(c, 'M8 -222 L13 -237 L13 0 L8 0Z', '#e4f0e6', '#cdd5d1', 1);
  shape(c, 'M-37 0 L32 -2 L36 9 L14 13 L16 125 L-17 125 L-16 14 L-36 11Z', leather(c, 28));
}

// Local origin is the knuckles. The sleeve follows the vector from wrist to elbow.
function arm(
  c: Ink,
  x: number,
  y: number,
  side: number,
  tilt: number,
  scale: number,
  bank?: GearBank,
  knife: boolean | 'axe' | 'pipe' | 'knife' = false,
  durability?: number,
  gripTilt = -.13,
) {
  c.save();
  c.translate(x, y);
  c.scale(side * scale, scale);
  c.rotate(tilt);
  const layers = bank?.meleeGrip(typeof knife === 'string' ? knife : 'knife');
  if (layers) {
    // Fists and finishers use the same hand as the equipped weapon, with a free tool pivot.
    drawGripLayers(c, layers, tilt, durability, false, true,
      knife === true ? 'reverse' : knife ? gripTilt : 'empty');
    c.restore();
    return;
  }
  const fill = leather(c);
  const shade = '#201e20';
  const light = '#8c8070';
  shape(c, 'M-35 44 L38 49 L59 126 Q76 158 69 173 L162 900 L-178 900 L-62 164 L-66 131Z', fill);
  shape(c, 'M-42 65 L46 65 L59 126 L-3 138 L-60 119Z', '#292929');
  shape(c, 'M-53 128 L-62 166 L23 195 L-43 163 L-11 156 L-39 153Z', shade, shade, 1);
  shape(c, 'M-45 15 Q-42 -13 -27 -24 L33 -18 Q64 8 41 66 L-25 74 L-46 45Z', fill);
  if (knife) {
    c.save();
    if (knife === true) {
      c.translate(-41, 26);
      c.rotate(-2.35);
      blade(c);
    } else {
      c.translate(-14, 0);
      c.rotate(gripTilt);
      drawMeleeTool(c,knife);
      if (durability !== undefined) drawCondition(c, durability, tilt + gripTilt);
    }
    c.restore();
  }
  for (let i = 3; i >= 0; i--) {
    c.save();
    c.translate(-30 + i * 20, Math.abs(i - 1) * 5);
    c.rotate((i - 1) * 0.08);
    shape(c, 'M-11 18 L-11 -17 Q-6 -35 8 -27 L12 -20 L10 11 L4 18Z', fill, '#171515', 2);
    shape(c, 'M-7 -19 L-4 -24 L6 -22 L7 -18Z', light, shade, 1);
    c.restore();
  }
  shape(c, 'M-26 57 Q-58 50 -60 19 L-54 0 Q-47 -9 -38 0 L-29 18 L-10 30Z', fill);
  shape(c, 'M-23 32 L23 23 L33 42 L-7 54Z', shade, '#151516', 1);
  shape(c, 'M-43 68 L43 60 L50 85 L-46 94Z', '#181b1e');
  shape(c, 'M-32 69 L-8 67 L-7 85 L-31 86Z', '#78736a', '#212224', 3);
  c.restore();
}

// The grip shares the glove and wrist anchor used for fists and executions.
export function drawMeleeTool(c: Ink, kind: 'knife' | 'pipe' | 'axe') {
  if (kind === 'knife') return blade(c);
  const pipe = kind === 'pipe';
  const fill = c.createLinearGradient(-16,0,16,0);
  const colors = pipe ? ['#131c23','#8a9aa0','#ced4ca','#68727a','#303742','#10151d']
    : ['#311c14','#8a5130','#ae794c','#864b2b','#5b3321','#261814'];
  colors.forEach((color,i)=>fill.addColorStop(i/5,color));
  shape(c,pipe?'M-16 109L-16 -300H16V109Z':'M-14 96Q-22 68 -11 -240H12Q9 -65 16 96Z',fill);
  if (pipe) {
    shape(c,'M-20 -272V-310Q0 -316 20 -310V-272Z',fill);
    for (let i=0;i<5;i++) shape(c,'M-17 '+(-304+i*6)+'l34 -3','#20262c','#1d1a1a',1.6);
    shape(c,'M-15 -232L-1 -251L9 -240L-2 -232L-10 -209Z','#78513a','#503c36',1);
    shape(c,'M-16 -177L16 -190V-159L-16 -146Z','#c28a40','#3e3833',1);
    shape(c,'M-16 -162L16 -176V-171L-16 -157Z','#332d2a','#332d2a',1);
  } else {
    shape(c,'M-10 -37L-4 -162L-3 -85Z','#54351e','#513424',1);
    const steel = c.createLinearGradient(-100,-260,-12,-192);
    ['#b4b6ac','#51585b','#252d31','#676663'].forEach((col,i)=>steel.addColorStop(i/3,col));
    shape(c,'M-105 -258Q-56 -236 -12 -242L32 -244L36 -187L-9 -181Q-51 -181 -82 -127Q-114 -168 -105 -258Z',steel);
    shape(c,'M-104 -256L-86 -249Q-95 -191 -68 -145L-82 -127Q-115 -168 -104 -256Z','#b2b7b3','#393835',1.5);
    shape(c,'M-102 -247Q-107 -179 -82 -136L-90 -159L-96 -163Z','#eae7d8','#c5c6b8',1);
    shape(c,'M-72 -224L-55 -214L-63 -204L-69 -184L-78 -191Z','#634334','#463431',1);
    shape(c,'M-13 -235L13 -237L16 -190L-12 -188Z','#383d3c','#232321',2);
    for (const y of [-224,-201]) { c.beginPath(); c.arc(0,y,4,0,Math.PI*2); c.fillStyle='#a6a092'; c.fill() }
  }
  for (let i=0;i<9;i++) {
    c.save(); c.translate(0,i*14-64);
    shape(c,'M-17 7L16 -3L17 11L-17 21Z',leather(c,24),'#100e10',1);
    c.restore();
  }
}

type GripLayers = { arm: CanvasImageSource; weapon: CanvasImageSource; fingers: CanvasImageSource };
type GearBank = { meleeGrip(kind: Tool): GripLayers | null };

// All five transparent images share the same pivot. Keep the old tool and readout transform.
export function drawGripLayers(c: Ink, layers: GripLayers, tilt: number, durability?: number,
  defer = false, industrial = false, grip: number | 'empty' | 'reverse' = -.13) {
  const image = (part: keyof GripLayers) => industrial ? litGear(layers[part], part) : layers[part];
  const sleeve = image('arm');
  if (grip === 'reverse') {
    // Raising the knife can expose the end of the sleeve. Continue its fabric below the elbow.
    c.save();
    c.translate(0, 1063);
    c.scale(1, -1);
    c.drawImage(sleeve, 0, 960, 480, 360, -160, 292, 320, 240);
    c.restore();
  }
  c.drawImage(sleeve, -160, -348, 320, 880);
  let pivot: DOMMatrix | undefined;
  if (grip !== 'empty') {
    c.save();
    const reverse = grip === 'reverse';
    const angle = reverse ? -2.35 : grip;
    c.translate(reverse ? -41 : -14, reverse ? 26 : 0);
    c.rotate(angle);
    c.drawImage(image('weapon'), -160, -348, 320, 880);
    // Capture the actual tool pivot, including camera movement, for a crisp HUD pass.
    if (defer) pivot = c.getTransform();
    else if (durability !== undefined) drawCondition(c, durability, tilt + angle);
    c.restore();
  }
  c.drawImage(image('fingers'), -160, -348, 320, 880);
  return pivot;
}

type Tool = 'knife' | 'axe' | 'pipe';
type GripPose = { x: number; y: number; tilt: number; scale: number };
type GripMotion = {
  contact?: 'miss' | 'enemy' | 'solid';
  restX?: number;
  deferCondition?: boolean;
  halfAngle?: number;
  guarding: boolean;
  charge: number;
  remaining: number;
  heavy: boolean;
  returnProgress: number;
  reduced: boolean;
  impact?: { kind: string; timer: number };
  trial?: { fatigue: number; crouchY: number };
  /** Unified action phase from PlayerActionMachine (windup / lower / raise / strike / recovery). */
  actionPhase?: 'idle' | 'lower' | 'raise' | 'windup' | 'strike' | 'recovery_locked' | 'recovery_open';
  phaseProgress?: number;
  now?: number;
  staminaRatio?: number;
};

function blendGrip(a: GripPose, b: GripPose, t: number): GripPose {
  return {
    x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t,
    tilt: a.tilt + (b.tilt - a.tilt) * t, scale: a.scale + (b.scale - a.scale) * t,
  };
}

// The transparent knife sheet is 480 × 1320. Its tip (241,157) and the
// grip pivot use the same 320 × 880 transform as drawGripLayers above.
function plantedKnife(heavy: boolean, crouchY: number): GripPose {
  const scale = heavy ? .76 : .84;
  const tilt = heavy ? -.7 : -.59;
  const edge = tilt - .13;
  const dx = (241 - 240) * 2 / 3, dy = 157 * 2 / 3 - 348;
  return {
    x: scale * (14 * Math.cos(tilt) - dx * Math.cos(edge) + dy * Math.sin(edge)),
    y: 360 - crouchY + scale * (14 * Math.sin(tilt) - dx * Math.sin(edge) - dy * Math.cos(edge)),
    tilt, scale,
  };
}

function fatigueWeight(motion: GripMotion) {
  if (!motion.trial || motion.guarding || motion.charge) return 0;
  const resting = motion.remaining <= 0 ? 1 : ease(motion.returnProgress);
  return ease(motion.trial.fatigue) * resting;
}

// Knuckles measured from the top centre of the 720-high arm art.
// The engine resolves a strike on release. Frame zero is therefore contact.
export function meleeGripPose(kind: Tool, halfWidth: number, motion: GripMotion): GripPose {
  const { guarding, charge, remaining, heavy, returnProgress, reduced, impact } = motion;
  const knife = kind === 'knife';
  const scale = knife ? 1.03 : 1.18;
  const raised = { x: Math.min(halfWidth - 112, motion.restX ?? 322), y: 550, tilt: -.23, scale };
  const low = knife ? { x: 266, y: 600, tilt: -.66, scale: 1.01 }
    : kind === 'pipe' ? { x: 392, y: 617, tilt: -.93, scale: 1.13 }
    : { x: 338, y: 565, tilt: -.77, scale: 1.1 };
  low.x = Math.min(low.x, halfWidth - 86);
  const rest = motion.trial ? blendGrip(raised, low, ease(motion.trial.fatigue)) : raised;
  // A blocked blow forces guard down immediately. Finish its recoil without
  // keeping the player in guard or delaying the next action.
  const dropped = !guarding && impact?.kind === 'block' && impact.timer > 0 && !remaining && !charge;
  if (guarding || dropped) {
    const parry = impact?.kind === 'parry';
    const recoil = !reduced && impact && (parry || impact.kind === 'block')
      ? Math.sin(Math.PI * unit((.32 - impact.timer) / .18)) : 0;
    const brace = { x: 166 + recoil * (parry ? 42 : 12), y: 468 + recoil * (parry ? -36 : 24),
      tilt: -1.15 + recoil * (parry ? .26 : -.09), scale };
    return dropped && impact ? blendGrip(brace, rest, reduced ? 1 : ease(1 - impact.timer / .32)) : brace;
  }
  const drawn = {
    x: Math.min(halfWidth - 88, knife ? 404 : kind === 'axe' ? 426 : 434),
    y: knife ? 526 : kind === 'axe' ? 372 : 464,
    tilt: knife ? 0.14 : kind === 'axe' ? 0.52 : 0.64,
    scale: scale * (knife ? 1.03 : 1.08),
  };
  const ready = blendGrip(rest, drawn, ease(charge));
  // Charge tension tremor & low-stamina fatigue tremor on the right hand
  if (!reduced) {
    const tNow = motion.now ?? 0;
    if (charge > 0.6) {
      const strain = ((charge - 0.6) / 0.4) ** 1.4;
      ready.x += Math.sin(tNow * 0.058) * strain * 6.5;
      ready.y += Math.cos(tNow * 0.071) * strain * 4.5;
      ready.tilt += Math.sin(tNow * 0.064) * strain * 0.035;
    } else if ((motion.staminaRatio ?? 1) < 0.25 && remaining <= 0) {
      const tired = 1 - (motion.staminaRatio ?? 0) / 0.25;
      ready.y += tired * 32;
      ready.x += Math.sin(tNow * 0.041) * tired * 4.2;
      ready.tilt -= tired * 0.12;
    }
  }
  if (motion.actionPhase === 'lower' || motion.actionPhase === 'raise') {
    const p = unit(motion.phaseProgress ?? 0);
    const drop = motion.actionPhase === 'lower' ? ease(p) : 1 - ease(p);
    return {
      x: ready.x + drop * 28,
      y: ready.y + drop * (reduced ? 95 : 195),
      tilt: ready.tilt - drop * 0.28,
      scale: ready.scale,
    };
  }
  if (motion.actionPhase === 'windup') {
    // Beat 1 (Anticipation): exaggerated Dark Messiah / Vermintide coil before the single contact frame.
    const w = ease(unit(motion.phaseProgress ?? 0));
    const amp = reduced ? 0.55 : 1;
    const cocked: GripPose = knife
      ? { x: ready.x + 74 * amp, y: ready.y + 46 * amp, tilt: ready.tilt + 0.46 * amp, scale: ready.scale * 1.04 }
      : kind === 'axe'
        ? { x: ready.x + 68 * amp, y: ready.y - 144 * amp, tilt: ready.tilt + 0.72 * amp, scale: ready.scale * 1.07 }
        : { x: ready.x + 96 * amp, y: ready.y - 44 * amp, tilt: ready.tilt + 0.78 * amp, scale: ready.scale * 1.06 };
    return blendGrip(ready, cocked, w);
  }
  if (remaining <= 0 || returnProgress >= 1) return ready;

  const angle = motion.halfAngle ?? (kind === 'axe' ? 42 : 27);
  const sweep = Math.sin(angle * Math.PI/180) * Math.min(halfWidth,510);
  let contact: GripPose, follow: GripPose;
  if (knife) {
    contact = motion.trial ? plantedKnife(heavy, motion.trial.crouchY)
      : { x: 82, y: heavy ? 414 : 431, tilt: -.29, scale: heavy ? .76 : .82 };
    follow = { ...contact, x: contact.x - 10, y: contact.y - 9, scale: contact.scale - .035 };
  } else if (kind === 'axe') {
    contact = { x: 195, y: heavy ? 462 : 485, tilt: -.6, scale: 1.05 };
    follow = { x: 170 - sweep, y: heavy ? 586 : 559, tilt: -1.16 - sweep/1600, scale: 1.11 };
  } else {
    contact = { x: 231, y: heavy ? 441 : 466, tilt: -1.01, scale: 1.04 };
    follow = { x: 153 - sweep, y: 488, tilt: -1.09, scale: 1.1 };
  }
  // Pause the contact pose with the hit. Keep the return independent of that hold.
  const travel = 1 - (1 - unit((1 - remaining) * (knife ? 7 : 5.5))) ** 3;
  // A wall stops the sweep and kicks the grip back. Empty swings overtravel.
  if (motion.contact === 'solid') {
    follow = { ...contact, x: contact.x + 39, y: contact.y + 26, tilt: contact.tilt + .21 };
  } else if (motion.trial && motion.contact === 'enemy') {
    if (knife) {
      follow = { ...contact, x: contact.x + 16, y: contact.y + 12, tilt: contact.tilt + .055 };
    } else if (kind === 'pipe') {
      // Rebound off the blow before the arm carries the pipe across the body.
      const recoil = reduced ? 0 : Math.sin(Math.PI * unit((1 - remaining) * 8));
      follow.x += 62 + 52 * recoil;
      follow.y -= 25 + 22 * recoil;
      follow.tilt += .19 * recoil;
    } else {
      // The axe stays embedded a little longer, then pulls up and out.
      follow.x = contact.x - sweep * .24;
      follow.y = contact.y + 41;
      follow.tilt = contact.tilt - .22;
    }
  } else if (motion.contact === 'miss') {
    follow.x -= knife ? 16 : 58;
    follow.y += knife ? -18 : kind === 'axe' ? 45 : 12;
    follow.tilt -= knife ? .04 : .18;
  }
  const swing = blendGrip(contact, follow, reduced ? travel * .38 : travel);
  const t = unit(returnProgress);
  const pull = motion.trial && !reduced ? ease(t) : knife ? 1 - (1 - t) ** 4 : t * (2 - t);
  const pose = blendGrip(swing, ready, pull);
  if (motion.trial && knife && !reduced) {
    pose.y += 34 * Math.sin(Math.PI * t);
    pose.tilt -= .19 * Math.sin(Math.PI * t);
  }
  if (!reduced && !knife) {
    const arc = Math.sin(Math.PI * t);
    pose.y += arc * (kind === 'axe' ? -69 : 45);
    pose.tilt += arc * (kind === 'axe' ? .21 : -.16);
  }
  return pose;
}

function drawMeleeSmear(
  c: Ink,
  kind: Tool,
  remaining: number,
  heavy: boolean,
  reduced: boolean,
): void {
  if (reduced || remaining < 0.45) return;
  const alpha = unit((remaining - 0.45) / 0.45) ** 1.3;
  c.save();
  c.globalAlpha = alpha * (heavy ? 0.72 : 0.48);
  const core = heavy ? '#fde68a' : '#e2e8f0';
  const rim = heavy ? 'rgba(251, 146, 60, 0.55)' : 'rgba(148, 163, 184, 0.45)';
  if (kind === 'knife') {
    // Razor-sharp thrust smear streak toward center
    const grad = c.createLinearGradient(150, 470, -40, 320);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.55, rim);
    grad.addColorStop(1, core);
    c.fillStyle = grad;
    c.beginPath();
    c.moveTo(-48, 326);
    c.quadraticCurveTo(58, 385, 190, 488);
    c.lineTo(152, 514);
    c.quadraticCurveTo(38, 422, -48, 326);
    c.closePath();
    c.fill();
  } else if (kind === 'axe') {
    // Wide diagonal crescent chop smear
    const grad = c.createLinearGradient(340, 210, -240, 520);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.45, rim);
    grad.addColorStop(1, core);
    c.fillStyle = grad;
    c.beginPath();
    c.moveTo(310, 210);
    c.quadraticCurveTo(105, 315, -245, 515);
    c.quadraticCurveTo(52, 398, 260, 265);
    c.closePath();
    c.fill();
  } else {
    // Broad horizontal steel-pipe sweep smear
    const grad = c.createLinearGradient(350, 415, -270, 455);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.45, rim);
    grad.addColorStop(1, core);
    c.fillStyle = grad;
    c.beginPath();
    c.moveTo(335, 392);
    c.quadraticCurveTo(45, 385, -275, 442);
    c.quadraticCurveTo(45, 450, 315, 446);
    c.closePath();
    c.fill();
  }
  c.restore();
}

export function drawMeleeGrip(c:Ink,w:number,h:number,kind:Tool,motion:GripMotion,
  durability: number | undefined, layers: GripLayers | null = null, industrial = false): {
    x: number; y: number; tilt: number; conditionPivot?: DOMMatrix;
  } {
  let conditionPivot: DOMMatrix | undefined;
  const ratio = h/720;
  const { x, y, tilt, scale } = meleeGripPose(kind, w*.5/ratio, motion);
  c.save();
  c.translate(w/2,0);
  c.scale(ratio,ratio);
  if (!motion.guarding && motion.actionPhase !== 'windup' && motion.remaining > 0.45) {
    drawMeleeSmear(c, kind, motion.remaining, motion.heavy, motion.reduced);
  }
  if (layers) {
    c.translate(x, y);
    c.scale(scale, scale);
    c.rotate(tilt);
    const turn = kind === 'knife' ? 1.04 : kind === 'pipe' ? .22 : .91;
    const grip = -.13 - turn * fatigueWeight(motion);
    const visible = !motion.trial || motion.remaining <= 0 || motion.returnProgress >= .78;
    conditionPivot = drawGripLayers(c, layers, tilt, visible ? durability : undefined,
      visible && durability !== undefined && motion.deferCondition, industrial, grip);
    // Full-charge golden-white steel glint at weapon tip
    if (motion.charge >= 0.94 && !motion.reduced) {
      c.save();
      c.translate(kind === 'axe' ? -45 : -6, kind === 'knife' ? -215 : -240);
      c.strokeStyle = 'rgba(254, 240, 138, 0.9)';
      c.lineWidth = 3;
      const r = 16 + Math.sin((motion.now ?? 0) * 0.03) * 4;
      c.beginPath();
      c.moveTo(-r, 0);
      c.lineTo(r, 0);
      c.moveTo(0, -r);
      c.lineTo(0, r);
      c.stroke();
      c.restore();
    }
  } else {
    arm(c,x,y,1,tilt,scale,undefined,kind,durability);
  }
  c.restore();
  return {x:w/2+(x-Math.sin(tilt)*107*scale)*ratio,y:(y+Math.cos(tilt)*107*scale)*ratio,tilt,conditionPivot};
}

export interface LeftHandMotion {
  guarding: boolean;
  hpRatio: number;
  now: number;
  reduced: boolean;
  meleeActive?: boolean;
  meleeWindup?: boolean;
  aiming?: boolean;
  impact?: { kind: string; timer: number; side: string };
}

/**
 * Always-present tactical LEFT hand (左手) for melee/firearm stances.
 * Expresses player damage / hit-flinch animation and anchors the Left-Wrist Health monitor.
 */
export function drawLeftSupportHand(
  c: Ink,
  w: number,
  h: number,
  motion: LeftHandMotion,
  industrial = false,
  bank?: GearBank,
): { x: number; y: number; tilt: number } {
  const ratio = h / 720;
  const halfW = (w * 0.5) / ratio;
  const { guarding, hpRatio, now, reduced, meleeActive, meleeWindup, aiming, impact } = motion;

  const baseX = -Math.min(halfW - 102, aiming ? 345 : 302);
  const baseY = aiming ? 612 : 572;
  let x = baseX;
  let y = baseY + (reduced ? 0 : Math.sin(now * 0.0029) * 5);
  let tilt = aiming ? -0.34 : -0.28;
  let scale = aiming ? 0.96 : 1.04;

  // Dual-hand defensive brace during Space guard
  if (guarding) {
    x = -Math.min(halfW - 110, 198);
    y = 486;
    tilt = -0.58;
    scale = 1.08;
  } else if (meleeWindup) {
    // Counter-balance left arm forward slightly during right-arm anticipation
    x += 26;
    y -= 18;
    tilt -= 0.14;
  } else if (meleeActive) {
    // Pull left shoulder back cleanly during right-arm slash follow-through
    x -= 32;
    y += 16;
    tilt += 0.16;
  }

  // Low-HP injured tremor & protective raise
  if (!reduced && hpRatio < 0.35) {
    const hurtBias = 1 - hpRatio / 0.35;
    y -= hurtBias * 28;
    x += hurtBias * 24 + Math.sin(now * 0.043) * hurtBias * 5.5;
    tilt -= hurtBias * 0.14;
  }

  // Visceral LEFT-HAND hit-flinch animation when taking damage
  let hitFlash = 0;
  if (impact && impact.timer > 0) {
    const t = 1 - unit(impact.timer / 0.32);
    const punch = Math.sin(Math.PI * Math.sqrt(t));
    if (impact.kind === 'hurt') {
      hitFlash = unit(impact.timer / 0.32);
      const dir = impact.side === 'right' ? 1 : -1;
      if (!reduced) {
        x += (118 + dir * 24) * punch;
        y -= 168 * punch;
        tilt -= 0.56 * punch;
        scale += 0.12 * punch;
      } else {
        x += 42 * punch;
        y -= 54 * punch;
      }
    } else if (impact.kind === 'parry' || impact.kind === 'block') {
      const parry = impact.kind === 'parry';
      if (!reduced) {
        x += (parry ? -34 : 18) * punch;
        y += (parry ? -38 : 26) * punch;
        tilt += (parry ? 0.24 : -0.1) * punch;
      }
    }
  }

  c.save();
  c.translate(w / 2, 0);
  c.scale(ratio, ratio);
  arm(c, x, y, -1, tilt, scale, industrial ? bank : undefined);
  if (hitFlash > 0.05) {
    c.save();
    c.globalAlpha = hitFlash * 0.38;
    c.fillStyle = '#ef4444';
    c.beginPath();
    c.ellipse(x + 12, y + 60, 74 * scale, 118 * scale, -tilt, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  c.restore();

  const offset = 108 * scale;
  return {
    x: w / 2 + (x + Math.sin(tilt) * offset) * ratio,
    y: (y + Math.cos(tilt) * offset) * ratio,
    tilt: -tilt,
  };
}

export type FistMotion = {
  hand: -1 | 1;
  remaining: number;
  missed: boolean;
  guarding: boolean;
  reduced: boolean;
  impact?: { kind: string; timer: number; side: string };
  fatigue?: number;
};

// The hit is resolved on input. Only a miss extends past the contact plane.
export function fistPose(side: -1 | 1, motion: FistMotion): GripPose {
  const { guarding, impact, hand, missed, reduced } = motion;
  const rest = { x: side * 248, y: 559 + side * 12, tilt: -.52, scale: 1.5 };
  if (motion.fatigue) {
    const f = ease(motion.fatigue);
    rest.x += 49 * side * f;
    rest.y += 71 * f;
    rest.tilt -= .25 * f;
  }
  const brace = { x: side * 114, y: 414 + side * 6, tilt: -.22, scale: 1.58 };
  const t = 1 - unit(motion.remaining);
  if (!guarding && t < 1) {
    const reach = 1 - ease((t - .12) / .88);
    if (side !== hand) return blendGrip(rest, brace, reduced ? 0 : reach * .38);
    const follow = missed && !reduced ? Math.sin(Math.PI * t) * (1 - t) : 0;
    const punch = { x: side * (54 - 42 * follow), y: 363 - 24 * follow, tilt: -.75, scale: 1.09 };
    const pose = blendGrip(rest, punch, reach);
    if (!reduced) pose.y += 25 * Math.sin(Math.PI * t);
    return pose;
  }
  const parry = impact?.kind === 'parry';
  const block = impact?.kind === 'block';
  const age = 1 - unit((impact?.timer ?? 0) / .32);
  const raised = guarding ? 1 : (block || parry) && !reduced ? 1 - ease(age) : 0;
  const pose = blendGrip(rest, brace, raised);
  if (!impact || reduced || age >= 1) return pose;
  const struck = impact.side === 'center' || impact.side === (side === 1 ? 'right' : 'left');
  const force = (struck ? 1 : .5) * Math.sin(Math.PI * Math.sqrt(age));
  if (parry || block || impact.kind === 'hurt') {
    pose.x += side * (parry ? 48 : block ? -22 : 35) * force;
    pose.y += (parry ? -45 : block ? 45 : 78) * force;
    pose.tilt += (parry ? -.24 : .14) * force;
  }
  return pose;
}

export function drawFists(c: Ink, w: number, h: number, motion: FistMotion, industrial = false, bank?: GearBank) {
  const ratio = h / 720;
  c.save();
  c.translate(w / 2, 0);
  c.scale(ratio, ratio);
  const left = fistPose(-1, motion);
  const right = fistPose(1, motion);
  arm(c, left.x, left.y, -1, left.tilt, left.scale, industrial ? bank : undefined);
  arm(c, right.x, right.y, 1, right.tilt, right.scale, industrial ? bank : undefined);
  c.restore();
  const rOff = 108 * right.scale;
  const lOff = 108 * left.scale;
  const rightWrist = {
    x: w / 2 + (right.x - Math.sin(right.tilt) * rOff) * ratio,
    y: (right.y + Math.cos(right.tilt) * rOff) * ratio,
    tilt: right.tilt,
  };
  const leftWrist = {
    x: w / 2 + (left.x + Math.sin(left.tilt) * lOff) * ratio,
    y: (left.y + Math.cos(left.tilt) * lOff) * ratio,
    tilt: -left.tilt,
  };
  return { ...rightWrist, left: leftWrist, right: rightWrist };
}

function boot(c: Ink, x: number, y: number, k: number, industrial: boolean) {
  c.save();
  c.translate(x, y);
  c.rotate(-0.32 + 0.18 * k);
  c.scale(0.85 + 0.28 * k, 0.85 + 0.28 * k);
  if (industrial) {
    drawIndustrialBoot(c);
    c.restore();
    return;
  }
  shape(c, 'M-57 96 L51 78 Q77 128 69 166 L112 436 L-151 438 L-91 179Z', leather(c, 112));
  shape(c, 'M-75 142 L20 200 L-22 167 L62 147 L-7 151Z', '#14161a');
  shape(c, 'M-57 104 L-65 -38 Q-60 -86 -10 -88 Q49 -87 61 -48 L54 112 L4 138Z', '#101116');
  shape(c, 'M-52 50 L-55 -45 Q-21 -98 38 -65 L54 -37 L47 92 L-43 109Z', leather(c));
  shape(c, 'M-54 -11 Q-5 -29 51 -14 L52 -42 Q13 -87 -42 -58Z', leather(c, 78));
  for (let i = 0; i < 5; i++) {
    c.save();
    c.translate(0, 1 + i * 19);
    shape(c, 'M-29 0 L29 9 M28 0 L-28 9', '#0000', '#0a0c0c', 7);
    shape(c, 'M-29 0 L29 9 M28 0 L-28 9', '#0000', '#6d685d', 2);
    c.restore();
  }
  c.restore();
}

// Use the independent interaction clock: ordinary world time is frozen during contact.
export function strikeMotion(action: FpsArenaEngine['interaction'], reduced = false) {
  if (reduced || !action || (action.kind !== 'kick' && action.kind !== 'finish'))
    return { rush: 0, zoom: 1, x: 0, y: 0 };
  const kick = action.kind === 'kick';
  const after = action.ms - EXECUTION_CONTACT_MS[action.kind];
  const wind = ease(1 + after / (kick ? 215 : 300));
  const rush = wind * (1 - ease(after / 125));
  const push = wind * (1 - ease(after / (kick ? 320 : 430)));
  // The default renderer applies this to the executing limb. Paired hands
  // also transfer the impulse to their view after the contact tick.
  const shock = after < 0 ? 0 : (1 - unit(after / 190)) ** 2;
  return {
    rush, zoom: 1 + push * (kick ? .105 : .15),
    x: shock * Math.sin(after * .132) * (kick ? 10 : 6),
    y: shock * Math.cos(after * .102) * (kick ? -9 : 14),
  };
}

export function drawInteraction(
  c: Ink,
  engine: FpsArenaEngine,
  w: number,
  h: number,
  anchor?: { x: number; y: number },
  reduced = false,
  industrial = false,
  sprites?: GearBank,
) {
  const bank = industrial ? sprites : undefined;
  const a = engine.interaction!;
  const t = a.ms / a.duration;
  const edge = c.createRadialGradient(w * 0.5, h * 0.47, h * 0.1, w * 0.5, h * 0.47, w * 0.6);
  edge.addColorStop(0, '#100e0c00');
  edge.addColorStop(1, '#100e0cbd');
  c.save();
  c.fillStyle = edge;
  c.fillRect(0, 0, w, h);
  const motion = strikeMotion(a, reduced);
  if (motion.rush > 0) {
    c.save();
    c.translate(anchor?.x ?? w / 2, h * (a.kind === 'kick' ? .48 : .64));
    c.scale(w, h);
    // Peripheral streaks lengthen as the camera closes on the target.
    for (let i = 0; i < 36; i++) {
      c.rotate(Math.PI / 18);
      const r = .49 + .074 * Math.sin(i * 91) + .04 * motion.rush;
      c.fillStyle = 'rgba(255,235,202,' + (.11 + .11 * (i % 3)) * motion.rush + ')';
      c.beginPath();
      c.moveTo(r - (.09 + .028 * (i % 4)) * motion.rush, 0);
      c.lineTo(r + .1, -.004);
      c.lineTo(r + .1, .004);
      c.fill();
    }
    c.restore();
  }
  const originX = (anchor?.x ?? w / 2) - motion.x * .35;
  const originY = motion.y * .45;
  let cuffRight: { x: number; y: number; tilt: number } | undefined;
  let cuffLeft: { x: number; y: number; tilt: number } | undefined;
  c.translate(originX, originY);
  c.scale(h / 720, h / 720);
  if (a.kind === 'kick') {
    // Two-beat explosive Dark Messiah kick: rapid knee chamber -> thrust extension + contact shockwave ring
    const contact = EXECUTION_CONTACT_MS.kick;
    const chamber = ease(a.ms / (contact * 0.65));
    const thrust = ease((a.ms - contact * 0.45) / (contact * 0.55)) * (1 - ease((a.ms - contact - 40) / (a.duration - contact - 40)));
    const k = Math.max(chamber * 0.35, thrust);
    const reachY = engine.paired && anchor ? Math.max(264, Math.min(565, (anchor.y - originY) * 720 / h)) + 36 : 270;
    const bootX = 215 - (engine.paired ? 177 : 155) * thrust - 20 * chamber;
    const bootY = 890 - (795 - reachY) * thrust - 95 * chamber + Math.sin(Math.PI * k) * -36;
    const cue = engine.paired ? contact : contact - 35;
    if (!reduced && a.ms >= cue && a.ms <= contact + 180) {
      const p = unit((a.ms - cue) / (contact + 180 - cue));
      c.save();
      c.strokeStyle = `rgba(255, 240, 200, ${(1 - p) * 0.72})`;
      c.lineWidth = 7 * (1 - p) + 1.5;
      c.beginPath();
      c.arc(bootX - 18, bootY - 36, 48 + p * 185, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
    boot(c, bootX, bootY, k, industrial);
    const lx = -275 - 118 * k;
    const ly = 755 - 235 * k;
    if (!engine.paired) arm(c, lx, ly, -1, 0.62, 1.04, bank);
    cuffLeft = { x: lx + Math.sin(0.62) * 114, y: ly + Math.cos(0.62) * 114, tilt: -0.62 };
  } else if (a.kind === 'finish') {
    const kind = (a.finish ?? engine.proneFinish).kind;
    const contact = EXECUTION_CONTACT_MS.finish;
    const targetY = Math.max(255, Math.min(655, (anchor?.y ?? h * .68) * 720 / h));
    const lift = ease(a.ms / 240) * (1 - ease((a.ms - 590) / (a.duration - 590)));
    const drive = ease((a.ms - 255) / (contact - 255)) * (1 - ease((a.ms - contact - 55) / 230));
    const postContact = a.ms >= contact ? unit((a.ms - contact) / 220) : -1;
    // Impact shockwave ring & downward smear on contact beat
    if (!reduced && postContact >= 0 && postContact < 1) {
      c.save();
      c.strokeStyle = `rgba(255, 224, 150, ${(1 - postContact) * 0.8})`;
      c.lineWidth = 6 * (1 - postContact) + 1.5;
      c.beginPath();
      c.ellipse(0, targetY + 12, 36 + postContact * 168, 18 + postContact * 72, 0, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
    if (kind === 'stomp') {
      const raisedY = targetY - (reduced ? 105 : 220);
      const y = 875 + (raisedY - 875) * lift + (targetY + 48 - raisedY) * drive;
      boot(c, 210 - 142 * lift - 66 * drive, y, lift - .42 * drive, industrial);
      const lx = -280 - 84 * drive;
      const ly = 825 - 285 * lift;
      if (!engine.paired) arm(c, lx, ly, -1, .42, 1.02, bank);
      cuffLeft = { x: lx + Math.sin(0.42) * 112, y: ly + Math.cos(0.42) * 112, tilt: -0.42 };
    } else if (!engine.paired || kind !== 'knife') {
      const knife = kind === 'knife';
      const down = knife ? ease(t / 0.28) * (1 - ease((t - 0.72) / 0.28)) : lift;
      const lx = -280 + (knife ? 190 : 54) * down;
      const ly = 820 - 332 * down;
      arm(c, lx, ly, -1, -0.61, 1.02, bank);
      cuffLeft = { x: lx + Math.sin(-0.61) * 112, y: ly + Math.cos(-0.61) * 112, tilt: 0.61 };
      let x: number, y: number, tilt: number;
      if (knife) {
        const thrust = ease((t - 0.28) / 0.17) * (1 - ease((t - 0.56) / 0.22));
        if (!reduced && thrust > 0.25 && postContact < 0.35) {
          c.save();
          c.globalAlpha = 0.55;
          c.fillStyle = '#fde68a';
          c.beginPath();
          c.moveTo(220, 120);
          c.lineTo(255, 130);
          c.lineTo(130, targetY + 40);
          c.lineTo(100, targetY + 30);
          c.closePath();
          c.fill();
          c.restore();
        }
        x = 468 - 178 * down - 92 * thrust;
        y = 890 - 805 * down + (targetY - 340) * thrust;
        tilt = -.82 + .72 * thrust;
        arm(c, x, y, 1, tilt, 1.12, bank, true);
      } else {
        const axe = kind === 'axe';
        const swing = -.36 - (axe ? 1.58 : 1.92) * drive;
        if (!reduced && drive > 0.3 && postContact < 0.35) {
          c.save();
          c.globalAlpha = 0.52;
          c.fillStyle = axe ? '#fbbf24' : '#e2e8f0';
          c.beginPath();
          c.moveTo(310, 135);
          c.quadraticCurveTo(185, 290, 45, targetY + 20);
          c.quadraticCurveTo(140, 315, 260, 175);
          c.closePath();
          c.fill();
          c.restore();
        }
        x = 425 - 110 * lift - (axe ? 116 : 24) * drive;
        y = 1120 - 910 * lift + (targetY - (axe ? 370 : 405)) * drive;
        tilt = -.48 - .38 * lift + .28 * drive;
        arm(c, x, y, 1, tilt, 1.12, bank, kind, undefined, swing - tilt);
      }
      cuffRight = { x: x - Math.sin(tilt)*117, y: y + Math.cos(tilt)*117, tilt };
    }
  } else {
    const pull = a.kind === 'grab' ? ease(t) : 1 - ease(t);
    const fight = a.kind === 'grab' ? Math.sin(a.ms * 0.043) * 5 + engine.struggleProgress * .48 : 0;
    const chest = Math.max(340, Math.min(510, (anchor?.y ?? h * .62) * 720 / h + 65));
    const handX = 300 - 224 * pull + fight;
    const handY = 876 + (chest - 876) * pull;
    for (const side of [-1, 1]) arm(c, side * handX, handY, side, -0.58, 1.1, bank);
    cuffRight = { x: handX + Math.sin(.58)*118, y: handY + Math.cos(.58)*118, tilt: -.58 };
    cuffLeft = { x: -handX - Math.sin(.58)*118, y: handY + Math.cos(.58)*118, tilt: .58 };
  }
  c.restore();
  if (engine.corridor && !engine.paired && !engine.realtime?.unarmed) {
    if (cuffLeft && cuffLeft.y < 760) {
      drawLeftWristHealth(
        c,
        engine,
        { x: originX + cuffLeft.x * h / 720, y: originY + cuffLeft.y * h / 720, tilt: cuffLeft.tilt },
        w,
        h,
        a.kind === 'grab' ? 0.45 : 0,
        a.ms,
      );
    }
    if (cuffRight && cuffRight.y < 760) {
      drawRightWristStamina(
        c,
        engine,
        { x: originX + cuffRight.x * h / 720, y: originY + cuffRight.y * h / 720, tilt: cuffRight.tilt },
        w,
        h,
      );
    }
  }
}

export function drawStrike(
  c: Ink,
  w: number,
  h: number,
  kind: string,
  source: string,
  side: string,
  life: number,
  axe?: CanvasImageSource | null,
  industrial = false,
  bank?: GearBank,
  reduced = false,
) {
  const t = 1 - life,
    hurt = kind === 'hurt',
    guard = kind === 'block' || kind === 'parry';
  const sign = side === 'left' ? -1 : 1;
  c.save();
  if (hurt) {
    const g = c.createRadialGradient(
      w * (0.5 - 0.13 * sign),
      h * 0.52,
      h * 0.13,
      w * 0.5,
      h * 0.5,
      w * 0.56,
    );
    g.addColorStop(0, '#33000000');
    g.addColorStop(0.72, '#9b170a66');
    g.addColorStop(1, '#b11e0dd9');
    c.globalAlpha = life * life;
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }
  c.globalAlpha = life;
  c.translate(w / 2, h / 2);
  c.scale((sign * h) / 720, h / 720);
  if (source === 'axe') {
    // A normal hit ends the world projectile. Only a real deflection changes its path.
    if (guard) {
      c.translate(40 + 610 * t, -50 - 380 * t);
      c.rotate(t * 11);
      shape(c, 'M-6 -60 L8 -60 L10 121 L-7 121Z', '#6f4738');
      shape(c, 'M-16 -66 L77 -94 Q109 -51 79 -4 L-16 -31Z', '#9babae');
    }
  } else if (!hurt && !guard && source !== 'wood') {
    c.translate(340 + t * 550, -180 + t * 520);
    c.rotate(1.6 + 2 * t);
    if (axe) c.drawImage(axe, -94, -94, 188, 188);
  } else if (guard) {
    // A brief glint at the crossing blades leaves the stagger and kick cue visible.
    const pulse = unit(t / .45);
    if (industrial && !reduced) drawContactInk(c, kind, 1 - pulse, 0, -12, kind === 'parry' ? 102 : 58);
    c.globalAlpha = (1 - pulse) ** 2;
    c.translate(0, -12);
    c.fillStyle = kind === 'parry' ? '#c6fbff' : '#ffdb92';
    for (let i = 0; i < 7; i++) {
      c.rotate(2 * Math.PI / 7);
      c.fillRect(6 + pulse * 42, -1.5, i % 2 ? 13 : 24, 3);
    }
  } else if (hurt) {
    c.rotate(source === 'heavy' ? 1.25 : -0.49);
    c.translate(-t * 525, 0);
    shape(
      c,
      'M-362 7 Q-84 -51 350 -16 L360 0 Q-63 5 -362 7Z',
      '#ffb185b8',
      '#ffeecc88',
      2,
    );
  }
  if (hurt || (guard && source === 'axe'))
    for (let i = 0; i < 19; i++) {
      c.save();
      c.rotate(i * 2.4);
      c.translate(20 + t * (90 + i * 18), 0);
      c.fillStyle = guard ? '#fff4b2' : '#ae2719';
      c.fillRect(0, 0, 7 + (i % 7) * 5, 2 + (i % 4));
      c.restore();
    }
  c.restore();
}
