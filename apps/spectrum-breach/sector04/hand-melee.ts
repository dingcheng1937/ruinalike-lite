import type { HandFrame } from '../../../packages/modules/depth-combat/components/fps/fps-stage-helpers';
import { clamp, ease, mix, stamp, type Cel, type Ink, type Sheets } from './hand-cels';
import { fistCel, unarmedFistCel } from './fist-cel';
import type { Motion } from './hand-motion';

type Key = [time: number, cel: Cel, x: number, y: number, size: number, tilt: number];
const atRest: Key = [1, 'carry', 383, 535, .86, -.03];

// Angle of the shaft in each drawing, measured from the grip towards the tip.
// Compensate across cel boundaries so the tool still follows a continuous arc.
const axis: Partial<Record<Cel, number>> = {
  carry: .40, cock: .98, upright: -.10, swing: -.78, sweep: -1.69,
  join: .40, load: .98, chop: -.78, follow: -1.57,
};
const direction = (key: Key) => key[5] + (axis[key[1]] ?? 0);
function sample(t: number, keys: Key[]): Key {
  let i = 1;
  while (i < keys.length - 1 && t > keys[i][0]) i++;
  const a = keys[i-1], b = keys[i];
  const k = clamp((t-a[0]) / (b[0]-a[0]));
  const name = k < .5 ? a[1] : b[1];
  const angle = mix(direction(a), direction(b), k) - (axis[name] ?? 0);
  // Stop the nearer sleeve rolling past the bottom edge as the elbow turns over.
  const tilt = name === 'swing' ? Math.max(-.22, angle)
    : name === 'join' ? Math.max(-.32, Math.min(.08, angle)) : angle;
  return [t, name, mix(a[2], b[2], k), mix(a[3], b[3], k), mix(a[4], b[4], k), tilt];
}

function pose(c: Ink, art: Sheets, t: number, keys: Key[]) {
  const [, name, x, y, size, tilt] = sample(t, keys);
  stamp(c, art, name, x, y, size, tilt);
  return name;
}

function leftHand(c: Ink, art: Sheets, lift: number, reach = 0) {
  stamp(c, art, lift > .4 ? 'open' : 'reach',
    -389 + 119*lift + 493*reach, 551 - 96*lift + 30*reach, .74 + .06*lift, .04 + .16*reach);
}

// A small dry-brush streak leads into the contact drawing. It never hides a second target.
function stroke(c: Ink, strong: boolean, ms: number) {
  if (ms >= 135) return;
  c.save();
  c.globalAlpha = .75 * (1 - ease(ms / 135));
  c.translate(0, 355);
  c.rotate(strong ? -.39 : -.23);
  c.fillStyle = strong ? '#ffc961' : '#a7f3ff';
  for (let i = 0; i < 3; i++) {
    const x = -70 - ms * 1.25 + i*25;
    c.beginPath();
    c.moveTo(x, i*14);
    c.quadraticCurveTo(153, -54 + i*16, 395-i*15, -52 + i*20);
    c.quadraticCurveTo(164, -23 + i*11, x, i*14);
    c.fill();
    c.fillStyle = i ? '#ffead1' : '#fff';
  }
  c.restore();
}

function sparks(c: Ink, x: number, y: number, t: number, cool: boolean) {
  if (t >= 1) return;
  c.save();
  c.translate(x, y);
  c.globalAlpha = 1 - t*t;
  for (let i = 0; i < 11; i++) {
    c.rotate(2.4);
    const r = (48 + (i%3)*18) * t;
    c.fillStyle = i % 2 ? '#fffbe3' : cool ? '#6cf6ff' : '#ffc055';
    c.beginPath();
    c.moveTo(r, 0);
    c.lineTo(r + 12, -3);
    c.lineTo(r + (1-t)*(i%2 ? 62 : 33) + 14, 1);
    c.lineTo(r + 16, 2);
    c.fill();
  }
  c.restore();
}

export function drawGuard(c: Ink, art: Sheets, frame: HandFrame, pipe: boolean, rise: number) {
  const impact = frame.impact;
  const caught = impact && (impact.kind === 'block' || impact.kind === 'parry') && impact.timer > 0;
  const t = caught ? 1-clamp(impact.timer/.32) : 1;
  const recoil = frame.reducedMotion ? 0 : Math.sin(t * Math.PI * 2.4) * (1-t)**2;
  const x = impact?.side === 'left' ? -128 : impact?.side === 'right' ? 128 : 0;
  const y = 478 + 177*(1-rise) + recoil*66;
  if (pipe) {
    const offBalance = t < .42 && !frame.reducedMotion;
    stamp(c, art, offBalance ? 'jolt' : 'brace', recoil*x*.25, y,
      1.1 + .09*recoil, offBalance ? -.29 : -.028 + recoil*.06, offBalance && x < 0);
  } else {
    const celFn = frame.engine.realtime?.unarmed ? unarmedFistCel : fistCel;
    for (const side of [-1, 1]) {
      stamp(c, art, ...celFn(side, 0, { rise, y }));
    }
  }
  if (caught && !frame.reducedMotion) sparks(c, x, y - 20, t*1.8, impact.kind === 'parry');
  return caught ? 'guard-' + impact.kind : 'guard';
}

const windup: Key[] = [
  [0, 'carry', 383, 535, .86, -.03], [.47, 'cock', 424, 444, .88, -.23],
  [.72, 'upright', 338, 481, .97, .28], [1, 'swing', 180, 513, .86, -.12],
];
const charge: Key[] = [
  [0, 'carry', 383, 535, .86, -.03], [.2, 'carry', 316, 497, .94, -.15],
  [.38, 'join', 258, 467, 1, .03], [.66, 'join', 313, 427, 1.03, .22],
  [.82, 'load', 340, 409, .96, -.06], [1, 'load', 323, 374, 1.05, -.18],
];
function release(lift: number): Key[] {
  const start = sample(lift, charge);
  const [, cel, x, y, size, tilt] = sample(Math.min(1, lift + .13), charge);
  start[0] = 0;
  return [
    start, [.38, cel, x - 8, y - 10, size + .03, tilt - .14],
    [.77, 'join', 243, 466, 1.03, -.32], [1, 'chop', 150, 515, .95, -.1],
  ];
}
const deflected: Key[] = [
  [0, 'swing', 180, 513, .86, -.12], [.08, 'swing', 150, 521, .88, -.21],
  [.34, 'swing', 251, 491, .89, .19], [.6, 'upright', 329, 544, 1.02, .06],
  [.83, 'carry', 369, 552, .89, -.1], atRest,
];
const stopped: Key[] = [
  [0, 'chop', 150, 515, .95, -.1], [.12, 'chop', 107, 554, 1, -.22],
  [.26, 'chop', 168, 507, .99, .06], [.46, 'chop', 202, 517, .94, .15],
  [.68, 'join', 282, 575, .91, -.35], [.86, 'carry', 365, 556, .86, -.16], atRest,
];
const miss: Key[] = [
  [0, 'swing', 180, 513, .86, -.12], [.17, 'sweep', 53, 535, .93, -.06],
  [.37, 'sweep', -5, 599, .91, -.36], [.64, 'sweep', 157, 633, .88, -.08],
  [.8, 'swing', 290, 616, .84, .27], [.92, 'upright', 347, 574, .98, .19], atRest,
];
const heavyMiss: Key[] = [
  [0, 'chop', 150, 515, .95, -.1], [.16, 'follow', 3, 533, .92, -.19],
  [.33, 'follow', -77, 589, .96, -.34], [.55, 'follow', 83, 614, .98, -.15],
  [.72, 'chop', 231, 608, .95, .15], [.86, 'join', 304, 573, .91, -.34], atRest,
];

function drawPipe(c: Ink, art: Sheets, f: HandFrame, m: Motion) {
  if (m.kind === 'charge') {
    const cel = pose(c, art, m.progress, charge);
    if (cel === 'carry') leftHand(c,art,0,ease(m.progress/.29));
    return cel;
  }
  if (m.kind === 'windup') {
    if (!m.heavy) leftHand(c,art,Math.sin(m.progress*Math.PI)*.68);
    const cel = pose(c,art,m.progress,m.heavy ? release(m.lift) : windup);
    if (m.heavy && cel === 'carry') leftHand(c,art,0,ease(m.lift/.29));
    return cel;
  }
  if (m.kind === 'swing') {
    const hit = f.meleePose?.contact !== 'miss';
    if (!f.reducedMotion) stroke(c, m.heavy, m.contactMs);
    const path = m.heavy ? hit ? stopped : heavyMiss : hit ? deflected : miss;
    const cel = pose(c, art, m.progress, path);
    // A two-handed cel already contains the support arm. Separate only when it lets go.
    if (!m.heavy) leftHand(c,art,0);
    else if (cel === 'carry') leftHand(c,art,0,ease((1-m.progress)/(hit ? .23 : .07)));
    // The split view already marks each material at the actual point of impact.
    if (hit && !f.reducedMotion && !f.visorHud?.directionalImpact) sparks(c, -20, 351, m.contactMs/144, false);
    return cel;
  }
  leftHand(c,art,0);
  const [,cel,x,y,size,tilt] = atRest;
  stamp(c, art, cel, x, y, size, tilt);
  return 'carry';
}

export function drawTool(c: Ink, art: Sheets, f: HandFrame, m: Motion) {
  const wind = m.kind === 'windup';
  const swing = m.kind === 'swing';
  const tool = m.weapon === 'unarmed' ? 'fist'
    : ('tool' in m ? m.tool : undefined) ?? (m.weapon === 'steel_pipe' ? 'pipe' : m.weapon === 'hand_axe' ? 'axe'
      : m.weapon === 'combat_knife' ? 'knife' : 'fist');
  if (tool === 'pipe') return 'pipe-' + drawPipe(c,art,f,m);
  if (tool === 'fist') {
    const hand = f.fists?.hand ?? 1;
    const reach = swing ? 1 - ease(m.progress) : 0;
    const celFn = f.engine.realtime?.unarmed ? unarmedFistCel : fistCel;
    for (const side of [-hand, hand]) {
      const out = side === hand ? reach : 0;
      stamp(c, art, ...celFn(side, out));
    }
    return swing ? 'punch' : 'fists';
  }
  const axe = tool === 'axe';
  const pull = m.kind === 'charge' ? ease(m.progress) : wind ? (m.heavy ? ease(m.lift) : .55) * (1 - ease(m.progress)) : 0;
  const out = swing ? 1 - ease(m.progress) : wind ? ease(m.progress) : 0;
  const follow = swing && f.meleePose?.contact === 'miss' ? Math.sin(m.progress * Math.PI) : 0;
  leftHand(c, art, pull*.72);
  if (swing && !f.reducedMotion) stroke(c, m.heavy, m.contactMs);
  const extended = out > .52;
  const cel = axe ? follow > .43 ? 'hook' : extended ? 'cleave' : 'axe' : extended ? 'stab' : 'knife';
  const angle = cel === 'cleave' ? .22 - out*.39 - follow*.26
    : cel === 'hook' ? -.19 * follow : extended ? .16 : .17 + pull*.48 - out*(axe ? .59 : .38);
  stamp(c, art, cel, 384 + pull*62 - out*(axe ? 220 : 276) - follow*88,
    528 - pull*102 - out*(axe ? 32 : 89) + follow*66,
    (axe ? .84 : .76) + .1*pull, angle);
  return cel;
}
