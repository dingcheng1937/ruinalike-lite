import { SPECTRUM_MELEE_ART } from '../../../packages/modules/depth-combat/components/hud/combat-art/spectrum';
import light from './art/pipe-light.webp?url';
import heavy from './art/pipe-heavy.webp?url';
import guard from './art/guard.webp?url';
import tools from './art/tools.webp?url';
import gloves from './art/gloves.webp?url';
import extensions from './art/extensions.webp?url';

export type Ink = CanvasRenderingContext2D;
const sources = { light, heavy, guard, tools, gloves, extensions,
  bow: SPECTRUM_MELEE_ART.bow, crossbow: SPECTRUM_MELEE_ART.crossbow };
export type Sheets = Record<keyof typeof sources, HTMLImageElement>;

export async function loadSheets() {
  const sheets = {} as Sheets;
  await Promise.all((Object.keys(sources) as Array<keyof Sheets>).map(async id => {
    const img = new Image();
    img.src = sources[id];
    await img.decode();
    sheets[id] = img;
  }));
  return sheets;
}

// Source cell, then the grip or wrist in local pixels. Each drawing has its own perspective.
// The two wide parry drawings are registered on the middle of the steel, between the fists.
type Mark = [sheet: keyof Sheets, index: number, x: number, y: number];
const marks = {
  carry: ['light', 0, 319, 439], cock: ['light', 1, 278, 274],
  swing: ['light', 2, 311, 298], sweep: ['light', 3, 412, 279],
  join: ['heavy', 0, 386, 380], load: ['heavy', 1, 304, 274],
  chop: ['heavy', 2, 302, 294], follow: ['heavy', 3, 427, 267],
  reach: ['guard', 0, 360, 274], open: ['guard', 1, 399, 185],
  brace: ['guard', 2, 384, 193], jolt: ['guard', 3, 384, 212],
  knife: ['tools', 0, 310, 391], axe: ['tools', 1, 288, 300],
  fist: ['tools', 2, 251, 217], punch: ['tools', 3, 195, 147],
  cradle: ['gloves', 0, 234, 118], clasp: ['gloves', 1, 305, 113],
  grip: ['gloves', 2, 214, 133], herb: ['gloves', 3, 293, 237],
  stab: ['extensions', 0, 304, 259], cleave: ['extensions', 1, 327, 281],
  hook: ['extensions', 2, 414, 232], upright: ['extensions', 3, 293, 255],
} satisfies Record<string, Mark>;
export type Cel = keyof typeof marks;

export function stamp(c: Ink, sheets: Sheets, name: Cel, x: number, y: number, size: number,
  angle = 0, flip = false) {
  const [sheet, index, px, py] = marks[name];
  const img = sheets[sheet];
  const w = img.naturalWidth / 2, h = img.naturalHeight / 2;
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.scale(flip ? -size : size, size);
  c.drawImage(img, (index % 2) * w + 2, (index >> 1) * h + 2, w - 4, h - 4,
    2 - px, 2 - py, w - 4, h - 4);
  c.restore();
}

export const clamp = (n: number) => Math.max(0, Math.min(1, n));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export function ease(n: number) {
  const t = clamp(n);
  return t * t * (3 - 2 * t);
}
