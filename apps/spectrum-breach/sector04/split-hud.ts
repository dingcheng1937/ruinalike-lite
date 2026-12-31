import type { VisorHudRenderer, VisorHudRenderInput } from '../../../packages/modules/depth-combat/components/fps/visor-combat-hud.ts';
import { MELEE } from '../../../packages/modules/depth-combat/engine/melee.ts';
import { meter, sprite, text } from './hud.ts';
import { fieldState, hudState, SectorFeedback, type Cue, type HudState } from './hud-state.ts';

type Ink = CanvasRenderingContext2D;
type Frame = VisorHudRenderInput;
type WingState = Pick<HudState, 'gear' | 'guard' | 'expanded'> & {
  sight?: Pick<NonNullable<HudState['sight']>, 'cost' | 'charging' | 'limited'> & { state?: string };
};
const paper = '#fff2d6';
const gold = '#ffbb41';
const cold = '#73f1e1';
const red = '#ff8167';
const muted = '#c0d4cf';
const dark = '#041116';
const tone = { warm: gold, cold, plain: paper, muted, danger: red };
const wing = 350;
const pad = 26;

// One cut corner and an enamel stripe echo the freight door's painted edges.
function panel(c: Ink, x: number, y: number, w: number, h: number, accent: string, right = false) {
  const cut = Math.min(12, h * .25);
  c.save();
  c.translate(x + (right ? w : 0), y);
  if (right) c.scale(-1, 1);
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(w - cut, 0);
  c.lineTo(w, cut);
  c.lineTo(w, h);
  c.lineTo(0, h);
  c.closePath();
  const fill = c.createLinearGradient(0, 0, w, h);
  fill.addColorStop(0, '#06161cf7');
  fill.addColorStop(1, '#0c2026eb');
  c.fillStyle = fill;
  c.fill();
  c.lineWidth = 1.5;
  c.strokeStyle = '#aacec742';
  c.stroke();
  c.fillStyle = accent;
  c.fillRect(0, 0, 4, h);
  c.restore();
}

function keycap(c: Ink, label: string, x: number, y: number, color: string, size = 18) {
  const width = Math.max(28, label.length * size + 13);
  c.fillStyle = dark;
  c.fillRect(x, y - 13, width, 26);
  c.lineWidth = 1.5;
  c.strokeStyle = color;
  c.strokeRect(x, y - 13, width, 26);
  text(c, label, x + width / 2, y + 1, size, color, 'center', width - 6);
  return width;
}

function vitalWing(c: Ink, sheet: HTMLImageElement, input: Frame, state: WingState) {
  const { engine: a } = input;
  const { guard, sight } = state;
  const hp = a.hp / a.maxHp;
  const hpColor = hp <= .3 || input.hurtPulse > 0 ? red : '#c7e887';
  const accent = tone[guard.tone];
  const labelW = guard.label.length * 21;
  const keyW = guard.key ? guard.key.length * 17 + 27 : 0;
  panel(c, 0, -144, 79 + labelW + keyW, 49, accent);
  sprite(c, sheet, 'guard', 32, -119, 50, 43);
  text(c, guard.label, 63, -118, 21, accent);
  if (guard.key) keycap(c, guard.key, 76 + labelW, -119, accent, 17);

  panel(c, 0, -86, wing, 86, hpColor);
  for (const row of [0, 1]) {
    const y = row ? -25 : -60;
    const value = row ? a.stamina : a.hp;
    const color = row ? sight?.limited ? red : cold : hpColor;
    const ratio = row ? value / a.maxStamina : hp;
    text(c, row ? '体力' : '生命', 18, y, 20, paper);
    text(c, String(Math.max(0, Math.ceil(value))), wing - 15, y, 26, color, 'right', 51);
    meter(c, 72, y - 7, 199, 14, ratio, color);
    if (row && sight && !a.recoveringMelee && (sight.charging || sight.state === 'inside' || sight.state === 'side')) {
      const spend = Math.min(sight.cost, value);
      c.fillStyle = sight.limited ? '#ff9464' : '#ffedba9c';
      c.fillRect(72 + 199 * (value - spend) / a.maxStamina, y - 7, 199 * spend / a.maxStamina, 14);
    }
    c.fillStyle = '#0c1a2190';
    for (let i = 1; i < 4; i++) c.fillRect(72 + 199 * i / 4, y - 7, 2, 14);
    if (row) {
      c.fillStyle = paper;
      c.fillRect(72 + 199 * MELEE.block / a.maxStamina, y - 11, 2.5, 22);
    }
  }
}

function loadoutWing(c: Ink, sheet: HTMLImageElement, { gear, expanded }: Pick<HudState, 'gear' | 'expanded'>) {
  const { current, spare } = gear;
  const columns = expanded ? (spare.length === 4 ? 2 : 3) : Math.max(spare.length, 5);
  const rows = Math.ceil(spare.length / columns);
  const cell = (wing + 4) / columns;
  const height = expanded ? 75 : 69;
  for (const [i, item] of spare.entries()) {
    const row = Math.floor(i / columns);
    const n = Math.min(columns, spare.length - row * columns);
    const x = 4 - (n - i % columns) * cell;
    const y = -95 - (rows - row) * height;
    const fg = item.empty ? red : paper;
    c.fillStyle = '#06171eef';
    c.fillRect(x, y, cell - 4, height - 4);
    c.fillStyle = item.empty ? red : '#b9cfbf96';
    c.fillRect(x, y, cell - 4, 2);
    if (expanded) {
      const inset = (cell - 118) / 2;
      c.save();
      c.translate(inset, 0);
      sprite(c, sheet, item.id, x + 31, y + 26, 57, 42);
      text(c, item.name, x + 84, y + 24, 17, fg, 'center', 51);
      text(c, item.key, x + 22, y + 54, 20, gold, 'center');
      text(c, item.text || '出拳', x + 72, y + 54, 19, fg, 'center', 69);
      c.restore();
    } else {
      sprite(c, sheet, item.id, x + (cell - 4) / 2, y + 24, cell - 7, 42);
      text(c, item.key, x + (cell - 4) / 2, y + 53, 19, fg, 'center');
    }
  }

  const fg = current.empty ? red : gold;
  panel(c, -wing, -86, wing, 86, fg, true);
  sprite(c, sheet, current.id, -wing + 57, -43, 110, 77);
  keycap(c, current.key, -wing + 114, -43, gold, 19);
  text(c, current.name, -wing + 154, -42, 23, paper, 'left', 72);
  const [big, tail] = current.text.split('/');
  const pct = big.endsWith('%');
  const suffix = tail !== undefined ? '/ ' + tail : pct ? '%' : '';
  const suffixW = suffix ? (pct ? 27 : Math.max(37, suffix.length * 11)) : 0;
  text(c, pct ? big.slice(0, -1) : big || '出拳', -17 - suffixW, -42, big ? 42 : 23,
    fg, 'right', 102 - suffixW);
  if (suffix) text(c, suffix, -16, -37, 22, paper, 'right', suffixW - 4);
}

function top(c: Ink, state: HudState, width: number) {
  const { target, result } = state;
  if (target) {
    panel(c, pad, pad, 322, 79, target.interrupt ? cold : gold);
    text(c, target.name, pad + 17, pad + 24, 23, paper, 'left', 118);
    text(c, target.band + '区', pad + 139, pad + 24, 20, gold);
    text(c, target.metres.toFixed(1) + ' m', pad + 304, pad + 24, 20, muted, 'right', 86);
    meter(c, pad + 18, pad + 46, 188, 10, target.hp / target.maxHp, '#fc8654');
    meter(c, pad + 18, pad + 62, 188, 5, target.stance, gold);
    text(c, target.hp + '/' + target.maxHp, pad + 304, pad + 56, 19, paper, 'right', 90);
  }
  if (result) {
    const w = Math.min(340, Math.max(142, 23 * result.label.length + 33));
    panel(c, width - pad - w, pad, w, 47, tone[result.tone], true);
    text(c, result.label, width - pad - w / 2, pad + 25, 22, tone[result.tone], 'center', w - 25);
  }
}

function flanks(c: Ink, input: Frame, state: Pick<HudState, 'pressure'>, w: number, h: number) {
  const pressure = state.pressure;
  if (!pressure) return;
  for (const side of ['left', 'right'] as const) {
    const active = pressure.side === side;
    c.save();
    if (side === 'right') {
      c.translate(w, 0);
      c.scale(-1, 1);
    }
    if (pressure.crowded) {
      c.globalAlpha = input.reducedMotion ? .24 : .27 + .065 * Math.sin(input.now / 240);
      const shade = c.createLinearGradient(0, 0, 142, 0);
      shade.addColorStop(0, '#100809');
      shade.addColorStop(1, '#10080900');
      c.fillStyle = shade;
      c.fillRect(0, 0, 142, h);
      c.globalAlpha = 1;
    }
    if (active || pressure[side]) {
      c.translate(21, h * .47);
      c.fillStyle = active ? gold : '#f0ce93c0';
      c.strokeStyle = dark;
      c.lineWidth = 2.4;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(18, -30);
      c.lineTo(13, 0);
      c.lineTo(18, 30);
      c.closePath();
      c.stroke();
      c.fill();
      if (active) c.fillRect(25, -15, 4, 30);
    }
    c.restore();
  }
}

// Keep the hit pixel empty around the pin. Only a real central contact closes both blades.
function reticle(c: Ink, input: Frame, state: HudState) {
  const { sight, target } = state;
  const { engine: a } = input;
  if (a.grabbedByUid || a.interaction || a.outcome) return;
  const inside = sight?.state === 'inside';
  const blocked = sight?.state === 'solid';
  const ready = sight?.ready ?? target?.interrupt;
  const color = blocked || sight?.limited ? red : target?.interrupt ? cold : !ready ? muted
    : sight?.defense === 'parry' ? gold : sight?.defense === 'block' ? '#86d9ff'
    : sight?.defense === 'low' || sight?.defense === 'break' ? cold
    : sight?.zone === 'haft' ? '#ed9951' : sight?.counter ? cold : sight?.zone === 'edge' ? paper : gold;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  function stroke(fg: string, thickness: number) {
    c.strokeStyle = dark;
    c.lineWidth = thickness + 3.4;
    c.stroke();
    c.strokeStyle = fg;
    c.lineWidth = thickness;
    c.stroke();
  }
  if (sight && sight.progress !== undefined) {
    c.beginPath();
    c.arc(0, 0, 34, Math.PI * .22, Math.PI * .78);
    stroke('#758889', 2);
    c.beginPath();
    c.arc(0, 0, 34, Math.PI * .22, Math.PI * (.22 + .56 * sight.progress));
    stroke(sight.charging ? gold : cold, 3.5);
  }
  for (const sign of [-1, 1]) {
    c.save();
    c.scale(sign, 1);
    if (inside || target?.interrupt) {
      c.beginPath();
      const gap = ready ? 10 : 17;
      c.moveTo(gap + 10, -14);
      c.lineTo(gap, -4);
      if (!ready) c.moveTo(gap, 4);
      else c.lineTo(gap, 4);
      c.lineTo(gap + 10, 14);
      stroke(color, ready ? 4.3 : 2.7);
      if (ready && sight?.zone) {
        c.beginPath();
        if (sight.zone === 'edge') {
          c.moveTo(28, -7);
          c.lineTo(23, 0);
          c.lineTo(28, 7);
        } else {
          c.moveTo(20, 0);
          c.lineTo(29, 0);
        }
        stroke(color, 3);
      }
    } else if (blocked) {
      c.beginPath();
      c.moveTo(10, -10);
      c.lineTo(10, 10);
      c.moveTo(10, 0);
      c.lineTo(22, 0);
      stroke(red, 3.7);
    }
    if (sign < 0 ? sight?.left : sight?.right) {
      c.beginPath();
      c.moveTo(31, -7);
      c.lineTo(38, 0);
      c.lineTo(31, 7);
      stroke(color, 3);
    }
    c.restore();
  }
  // Firearms keep the shared dispersion reticle; do not put a second dot on it.
  if (sight || !input.weaponRaised) {
    c.save();
    c.globalAlpha = inside ? 1 : .8;
    c.beginPath();
    c.arc(0, 0, inside ? 3 : 2.7, 0, Math.PI * 2);
    c.lineWidth = 3;
    c.strokeStyle = dark;
    c.stroke();
    c.fillStyle = paper;
    c.fill();
    c.restore();
  }
  if (state.action) {
    actionTag(c, state.action);
  } else if (target && !input.guarding && a.activeSlot.kind !== 'heal') {
    const part = target.contact ?? target.part + (target.advice ? ' · ' + target.advice : '');
    const label = blocked ? '受阻' : sight?.state === 'side' ? '' : part;
    if (!label) return;
    const y = sight?.progress !== undefined || input.weaponRaised ? 54 : 37;
    c.font = '900 18px Arial, "Microsoft YaHei", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineWidth = 4;
    c.strokeStyle = '#071114ed';
    c.strokeText(label, 0, y);
    c.fillStyle = target.interrupt ? cold : blocked ? red : paper;
    c.fillText(label, 0, y);
  }
}

function actionTag(c: Ink, cue: Cue) {
  const accent = tone[cue.tone];
  const keyWidth = cue.key ? Math.max(28, 18 * cue.key.length + 13) + 12 : 0;
  const label = Math.max(58, Math.min(284, cue.label.length * 21));
  const width = label + keyWidth + 32;
  const x = -width / 2;
  const y = 52;
  panel(c, x, y, width, 45, accent);
  if (cue.key) keycap(c, cue.key, x + 17, y + 23, accent);
  text(c, cue.label, keyWidth / 2 + 1, y + 24, 21, accent, 'center', label);
  if (cue.progress !== undefined) meter(c, x + 4, y + 42, width - 4, 3, cue.progress, accent);
}

function drawWings(c: Ink, sheet: HTMLImageElement, input: Frame,
  state: WingState, w: number, h: number) {
  c.save();
  c.translate(pad, h - pad);
  vitalWing(c, sheet, input, state);
  c.translate(w - 2 * pad, 0);
  loadoutWing(c, sheet, state);
  c.restore();
}

export function extractionHud(iconUrl: string): VisorHudRenderer {
  let state: ReturnType<typeof fieldState> | undefined;
  let sheet: HTMLImageElement | undefined;
  const draw = (c: Ink, input: Frame) => {
    const scale = Math.min(input.width / 1280, input.height / 720);
    if (scale <= 0) return;
    if (!sheet) {
      sheet = new Image();
      sheet.src = iconUrl;
    }
    state = fieldState(input);
    const w = input.width / scale, h = input.height / scale;
    c.save();
    c.scale(scale, scale);
    flanks(c, input, state, w, h);
    drawWings(c, sheet, input, state, w, h);
    c.restore();
  };
  return Object.assign(draw, { snapshot: () => state });
}

export function splitHud(sheet: HTMLImageElement): VisorHudRenderer {
  const feedback = new SectorFeedback();
  let state: HudState | undefined;
  const draw = (c: Ink, input: Frame) => {
    state = hudState(input, feedback);
    const scale = Math.min(input.width / 1280, input.height / 720);
    if (scale <= 0) return;
    const w = input.width / scale, h = input.height / scale;
    c.save();
    c.scale(scale, scale);
    flanks(c, input, state, w, h);
    top(c, state, w);
    drawWings(c, sheet, input, state, w, h);
    c.translate(input.screenAim.x / scale, input.screenAim.y / scale);
    reticle(c, input, state);
    c.restore();
  };
  return Object.assign(draw, {
    integratedSight: true, directionalImpact: true, observe: feedback.observe.bind(feedback), snapshot: () => state,
  });
}
