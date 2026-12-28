import type { FpsArenaEngine } from '../../engine/fps-arena-engine.ts';
import { EXECUTION_CONTACT_MS } from '../../engine/melee.ts';

import { drawCondition, drawWrist } from './combat-instruments.ts';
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
function drawGripLayers(c: Ink, layers: GripLayers, tilt: number, durability?: number,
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
  const drawn = { x: Math.min(halfWidth - 112, 388), y: knife ? 505 : kind === 'axe' ? 407 : 475,
    tilt: knife ? -.06 : kind === 'axe' ? .28 : .42, scale };
  const ready = blendGrip(rest, drawn, ease(charge));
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
    // Beat 1 (Anticipation): distinct pull-back before the deterministic contact frame.
    const w = ease(unit(motion.phaseProgress ?? 0));
    const amp = reduced ? 0.55 : 1;
    const cocked: GripPose = knife
      ? { x: ready.x + 56 * amp, y: ready.y + 34 * amp, tilt: ready.tilt + 0.34 * amp, scale: ready.scale }
      : kind === 'axe'
        ? { x: ready.x + 48 * amp, y: ready.y - 108 * amp, tilt: ready.tilt + 0.58 * amp, scale: ready.scale }
        : { x: ready.x + 76 * amp, y: ready.y - 36 * amp, tilt: ready.tilt + 0.62 * amp, scale: ready.scale };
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

export function drawMeleeGrip(c:Ink,w:number,h:number,kind:Tool,motion:GripMotion,
  durability:number,layers: GripLayers | null = null, industrial = false): {
    x: number; y: number; tilt: number; conditionPivot?: DOMMatrix;
  } {
  let conditionPivot: DOMMatrix | undefined;
  const ratio = h/720;
  const { x, y, tilt, scale } = meleeGripPose(kind, w*.5/ratio, motion);
  c.save();
  c.translate(w/2,0);
  c.scale(ratio,ratio);
  if (layers) {
    c.translate(x, y);
    c.scale(scale, scale);
    c.rotate(tilt);
    const turn = kind === 'knife' ? 1.04 : kind === 'pipe' ? .22 : .91;
    const grip = -.13 - turn * fatigueWeight(motion);
    const visible = !motion.trial || motion.remaining <= 0 || motion.returnProgress >= .78;
    conditionPivot = drawGripLayers(c, layers, tilt, visible ? durability : undefined,
      visible && motion.deferCondition, industrial, grip);
  } else {
    arm(c,x,y,1,tilt,scale,undefined,kind,durability);
  }
  c.restore();
  return {x:w/2+(x-Math.sin(tilt)*107*scale)*ratio,y:(y+Math.cos(tilt)*107*scale)*ratio,tilt,conditionPivot};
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
  const right = fistPose(1, motion);
  for (const side of [-1, 1] as const) {
    const p = side === 1 ? right : fistPose(side, motion);
    arm(c, p.x, p.y, side, p.tilt, p.scale, industrial ? bank : undefined);
  }
  c.restore();
  const offset = 108 * right.scale;
  return {
    x: w / 2 + (right.x - Math.sin(right.tilt) * offset) * ratio,
    y: (right.y + Math.cos(right.tilt) * offset) * ratio,
    tilt: right.tilt,
  };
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
  // This displacement is local to the executing limb, never the camera.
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
  let cuff: { x: number; y: number; tilt: number } | undefined;
  c.translate(originX, originY);
  c.scale(h / 720, h / 720);
  if (a.kind === 'kick') {
    const k = ease(t / 0.4) * (1 - ease((t - 0.43) / 0.57));
    boot(c, 180 - 108 * k, 850 - 458 * k + Math.sin(Math.PI * k) * -48, k, industrial);
    arm(c, -290 - 82 * k, 755 - 200 * k, -1, 0.54, 1, bank);
  } else if (a.kind === 'finish') {
    const kind = (a.finish ?? engine.proneFinish).kind;
    const contact = EXECUTION_CONTACT_MS.finish;
    const targetY = Math.max(255, Math.min(655, (anchor?.y ?? h * .68) * 720 / h));
    const lift = ease(a.ms / 250) * (1 - ease((a.ms - 585) / (a.duration - 585)));
    const drive = ease((a.ms - 250) / (contact - 250)) * (1 - ease((a.ms - contact - 60) / 230));
    if (kind === 'stomp') {
      // Raise the knee first, then drive the boot down onto the prone sprite.
      const raisedY = targetY - (reduced ? 90 : 185);
      const y = 860 + (raisedY - 860) * lift + (targetY + 44 - raisedY) * drive;
      boot(c, 204 - 135 * lift - 62 * drive, y, lift - .38 * drive, industrial);
      arm(c, -285 - 74 * drive, 825 - 270 * lift, -1, .38, 1, bank);
    } else {
      const knife = kind === 'knife';
      const down = knife ? ease(t / 0.3) * (1 - ease((t - 0.72) / 0.28)) : lift;
      arm(c, -280 + (knife ? 184 : 42) * down, 820 - 318 * down, -1, -0.61, 1, bank);
      let x: number, y: number, tilt: number;
      if (knife) {
        const thrust = ease((t - 0.29) / 0.19) * (1 - ease((t - 0.57) / 0.21));
        x = 448 - 161 * down - 83 * thrust;
        y = 896 - 780 * down + (targetY - 360) * thrust;
        tilt = -.75 + .61 * thrust;
        arm(c, x, y, 1, tilt, 1.09, bank, true);
      } else {
        // Rotate the tool in the grip. The axe edge and pipe end have different offsets.
        const axe = kind === 'axe';
        const swing = -.38 - (axe ? 1.44 : 1.8) * drive;
        x = 410 - 102 * lift - (axe ? 104 : 16) * drive;
        y = 1100 - 867 * lift + (targetY - (axe ? 385 : 415)) * drive;
        tilt = -.45 - .33 * lift + .23 * drive;
        arm(c, x, y, 1, tilt, 1.09, bank, kind, undefined, swing - tilt);
      }
      cuff = { x: x - Math.sin(tilt)*117, y: y + Math.cos(tilt)*117, tilt };
    }
  } else {
    const pull = a.kind === 'grab' ? ease(t) : 1 - ease(t);
    const fight = a.kind === 'grab' ? Math.sin(a.ms * 0.043) * 5 + engine.struggleProgress * .48 : 0;
    // Brace the player's hands against the projected chest as the grab closes.
    const chest = Math.max(340, Math.min(510, (anchor?.y ?? h * .62) * 720 / h + 65));
    const handX = 300 - 224 * pull + fight;
    const handY = 876 + (chest - 876) * pull;
    for (const side of [-1, 1]) arm(c, side * handX, handY, side, -0.58, 1.1, bank);
    cuff = { x: handX + Math.sin(.58)*118, y: handY + Math.cos(.58)*118, tilt: -.58 };
  }
  c.restore();
  if (cuff && cuff.y < 750 && engine.corridor) {
    drawWrist(c, engine, {
      x: originX + cuff.x * h / 720, y: originY + cuff.y * h / 720, tilt: cuff.tilt,
    }, w, h);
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
  if (hurt) {
    const recoil = Math.sin(Math.PI * t) ** 0.65;
    arm(c, -305 - 100 * t, 534 - 318 * recoil, -1, -0.35 - 0.6 * recoil, 0.92, industrial ? bank : undefined);
  }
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
