import type { TacticalCorridorTextures } from './tactical-corridor';
import { industrialFinish } from './industrial-surfaces.ts';

export const SIZE = 1024;

export interface SurfaceTheme {
  fog: readonly [number, number, number];
  paint: (ctx: CanvasRenderingContext2D, tile: 'left' | 'right' | 'floor' | 'ceiling' | 'end',
    images: TacticalCorridorTextures) => void;
}

/** Bake static light and markings once. Each corridor surface spans one bay. */
export function movementSurfaces(
  images: TacticalCorridorTextures & { enemy?: HTMLImageElement },
  theme?: SurfaceTheme,
  industrial = false,
) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = SIZE;
  const c = tile.getContext('2d', { willReadFrequently: true })!;
  const rect = (color: string | CanvasGradient, x: number, y: number, w: number, h: number) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  function base(color: string, image?: HTMLImageElement) {
    rect(color, 0, 0, SIZE, SIZE);
    if (image?.naturalWidth) {
      c.globalAlpha = 0.48;
      c.drawImage(image, 0, 0, SIZE, SIZE);
      c.globalAlpha = 1;
    }
  }
  function glow(color: string, x: number, y: number, w: number, h: number) {
    c.save();
    c.translate(x, y);
    c.scale(w, h);
    const gradient = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, 'transparent');
    rect(gradient, -1, -1, 2, 2);
    c.restore();
  }
  function light(x: number, y: number, w: number, h: number) {
    rect('#071214', x - 9, y - 9, w + 18, h + 18);
    c.shadowColor = '#70f5ff';
    c.shadowBlur = 30;
    rect('#b7fffa', x, y, w, h);
    c.shadowBlur = 8;
    rect('#f5fffe', x + 2, y + 3, w - 4, h - 6);
    c.shadowBlur = 0;
  }
  function label(text: string, x: number, y: number, size: number, color: string) {
    c.fillStyle = color;
    c.font = '900 ' + size + 'px Arial';
    c.fillText(text, x, y);
  }
  function pixels() {
    // Smaller copies keep floor stripes and wall lettering from sparkling in motion.
    const levels = [new Uint32Array(c.getImageData(0, 0, SIZE, SIZE).data.buffer)];
    const small = document.createElement('canvas');
    small.width = small.height = SIZE / 2;
    const ctx = small.getContext('2d', { willReadFrequently: true })!;
    // Replace transparent pixels too when downsampling a cutout on the same canvas.
    ctx.globalCompositeOperation = 'copy';
    for (let size = SIZE / 2; size >= SIZE / 16; size /= 2) {
      ctx.drawImage(size === SIZE / 2 ? tile : small, 0, 0, size * 2, size * 2, 0, 0, size, size);
      levels.push(new Uint32Array(ctx.getImageData(0, 0, size, size).data.buffer));
    }
    return levels;
  }
  function painted(part: Parameters<SurfaceTheme['paint']>[1]) {
    c.save();
    theme!.paint(c, part, images);
    c.restore();
    return pixels();
  }
  // Custom themes own their entire surface, including the original crate palette.
  const finish = industrial && !theme ? industrialFinish(c, rect, glow) : undefined;
  function wall(right: boolean, solid = false) {
    if (theme) return painted(solid ? 'end' : right ? 'right' : 'left');
    base('#37505a', images.wall);
    rect('#10252c70', 0, 0, SIZE, SIZE);
    rect('#0a3439a8', 0, 602, SIZE, 422);
    rect('#7cc5b7', 0, 600, SIZE, 8);
    rect('#328985', 0, 616, SIZE, 38);
    for (let x = 0; x < SIZE; x += 256) {
      rect('#060e1670', x, 0, 3, SIZE);
      rect('#b7dae125', x + 3, 0, 2, SIZE);
      for (const y of [185, 535, 733, 860]) {
        rect('#07121297', x + 18, y, 7, 10);
        rect('#bdd6d944', x + 18, y + 10, 7, 3);
      }
    }
    for (const y of [58, 93, 925, 966]) {
      rect('#091418', 0, y, SIZE, 34);
      rect('#2b4046', 0, y + 3, SIZE, 10);
      rect('#759299', 0, y + 4, SIZE, 2);
    }
    for (const x of [0, 963]) {
      rect('#081116', x, 0, 61, SIZE);
      rect('#293e44', x + 6, 0, 49, SIZE);
      rect('#435e64', x + 7, 0, 5, SIZE);
      rect('#101b21', x + 13, 100, 35, 824);
      light(x + 24, 238, 13, 237);
      rect('#e0a04c', x + 13, 693, 35, 110);
      glow('#68edff58', x + 30, 355, 190, 320);
    }
    if (solid) {
      finish?.wall();
      return pixels();
    }
    c.save();
    if (right) {
      c.translate(SIZE, 0);
      c.scale(-1, 1);
    }
    if (finish && !right) {
      finish.vent();
    } else {
      label('S E C T O R', 166, 322, 25, finish ? '#90b4b1' : '#b1cbc8');
      label('04', 146, 517, 209, finish ? '#d6e4d58a' : '#deede4b8');
    }
    rect('#08171e', 539, 155, 331, 869);
    if (images.door?.naturalWidth) c.drawImage(images.door, 553, 179, 303, 841);
    rect('#10263288', 553, 179, 303, 841);
    rect('#cf793a', 563, 211, 13, 795);
    light(615, 158, 174, 12);
    rect('#0a1015', 889, 461, 38, 90);
    rect('#ff9c40', 896, 476, 24, 14);
    finish?.hatch();
    c.restore();
    glow('#93f5ff2b', 490, 88, 569, 757);
    glow('#040c12e0', 501, 1070, 1300, 258);
    finish?.wall();
    return pixels();
  }

  const left = wall(false);
  const right = wall(true);
  base('#293f46', images.floor);
  rect('#18303766', 0, 0, SIZE, SIZE);
  for (let y = 0; y < SIZE; y += 256) {
    rect('#08141a99', 0, y, SIZE, 4);
    rect('#a5bcc33a', 0, y + 4, SIZE, 2);
    rect('#08141a77', 512, y, 3, 256);
  }
  for (const x of [0, SIZE]) {
    const sign = x ? -1 : 1;
    rect('#09171d', x, 0, sign * 80, SIZE);
    for (let y = 0; y < SIZE; y += 16) rect('#2b383b', x, y, sign * 76, 6);
    rect('#e7a754', x + sign * 104, 0, sign * 12, SIZE);
    rect('#b9b293', x + sign * 127, 0, sign * 3, SIZE);
    for (let y = 0; y < SIZE; y += 128) rect('#dedbc580', x + sign * 148, y, sign * 16, 49);
    glow('#7cfaff3b', x, 0, 210, 280);
    glow('#7cfaff3b', x, SIZE, 210, 280);
  }
  if (finish) finish.floor();
  else {
    glow('#c3ffff39', 512, 512, 477, 454);
    glow('#dfffff35', 512, 512, 139, 266);
  }
  const floor = theme ? painted('floor') : pixels();

  base('#172427', images.ceiling);
  rect('#08161d9c', 0, 0, SIZE, SIZE);
  for (const x of [0, 130, 812, 942]) {
    rect('#0b171b', x, 0, 82, SIZE);
    rect('#26373a', x + 8, 0, 66, SIZE);
    rect('#4a5d62', x + 16, 0, 10, SIZE);
  }
  rect('#10191f', 0, 0, SIZE, 87);
  rect('#486168', 0, 84, SIZE, 5);
  glow('#96e5f063', 512, 512, 564, 430);
  rect('#142123', 249, 396, 526, 232);
  for (const y of finish ? [468, 535] : [435, 504, 573]) light(284, y, 456, 22);
  finish?.ceiling();
  const ceiling = theme ? painted('ceiling') : pixels();

  function crate(top: boolean) {
    base('#d06c24');
    if (images.pillar?.naturalWidth) {
      c.globalCompositeOperation = 'multiply';
      c.globalAlpha = 0.43;
      c.drawImage(images.pillar, 0, 0, SIZE, SIZE);
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
    }
    rect('#441c0ec0', 118, 193, 788, 651);
    rect('#e88632', 136, 215, 752, 620);
    for (const x of [167, 736]) {
      rect('#803a15', x, 238, 117, 547);
      rect('#b65620', x + 8, 256, 101, 526);
      rect('#ffb757', x, 785, 116, 7);
    }
    for (const y of [32, 864]) {
      rect('#151e20', 0, y, SIZE, 112);
      rect('#414746', 0, y + 7, SIZE, 46);
      rect('#697576', 0, y + 9, SIZE, 5);
      for (const x of [42, 278, 707, 943]) rect('#0a1316', x, y + 24, 24, 22);
    }
    for (const x of [65, 906]) {
      rect('#20272b', x, 0, 52, SIZE);
      rect('#414e50', x + 4, 0, 8, SIZE);
    }
    rect('#272621', 314, 346, 395, 187);
    label(top ? '  ↑ ↑' : ' C–04', 326, 482, 128, '#ffe6b7');
    for (let i = 0; i < 26; i++) rect('#342921', 336 + i * 9, 609, (i % 4) + 3, 61);
    label('LIFT', 591, 669, 49, '#37271a');
    finish?.crate();
    if (!top) {
      const shade = c.createLinearGradient(0, 0, 0, SIZE);
      shade.addColorStop(0, '#150d0600');
      shade.addColorStop(1, '#0e090681');
      rect(shade, 0, 0, SIZE, SIZE);
    }
    return pixels();
  }
  const front = crate(false),
    lid = crate(true);
  // Load line markings and the sealed room's bulkhead on demand.
  const gates = new Map<string, Uint32Array[]>();
  function gate(kind: 'line' | 'lockedLine' | 'sealed' | 'cross' | 'wall') {
    const cached = gates.get(kind);
    if (cached) return cached;
    if (kind === 'wall') {
      const texture = wall(false, true);
      gates.set(kind, texture);
      return texture;
    }
    if (kind === 'line' || kind === 'lockedLine') {
      const color = kind === 'line' ? '#65ffda' : '#ffae57';
      rect('#102122', 0, 0, SIZE, SIZE);
      rect(color, 0, 0, SIZE, 160);
      rect(color, 0, SIZE - 160, SIZE, 160);
      for (let i = 0; i < 20; i++) rect(color, 8 + i * 52, 318, 24, 388);
      const texture = pixels();
      gates.set(kind, texture);
      return texture;
    }
    const ink = kind === 'cross' ? '#fdb648' : '#ff735e';
    base('#10191e', images.door);
    rect('#07161eba', 0, 0, SIZE, SIZE);
    for (const x of [0, 902]) {
      rect('#33454c', x, 0, 122, SIZE);
      rect('#0b1519', x + 16, 0, 90, SIZE);
      rect(ink, x + 45, 176, 30, 708);
      glow(ink + '66', x + 60, 540, 124, 550);
    }
    for (const x of [138, 525]) {
      rect('#2d444a', x, 201, 360, 823);
      for (let y = 245; y < 1010; y += 86) {
        rect('#172a30', x, y, 360, 5);
        rect('#50646a', x, y + 5, 360, 3);
      }
    }
    rect('#101b20', 128, 18, 768, 163);
    rect(ink, 183, 170, 658, 8);
    c.save();
    c.textAlign = 'center';
    label(kind === 'cross' ? 'LINK  /  02' : 'LOCKED', 512, 138, 105, ink);
    c.restore();
    rect('#101921', 367, 440, 290, 166);
    rect(ink, 437, 508, 150, 26);
    const texture = pixels();
    gates.set(kind, texture);
    return texture;
  }
  c.clearRect(0, 0, SIZE, SIZE);
  glow('#01060bf0', SIZE / 2, SIZE / 2, SIZE / 2, SIZE / 2);
  const shadow = pixels();
  if (!images.enemy) return { left, right, floor, ceiling, front, lid, gate, shadow };
  c.clearRect(0, 0, SIZE, SIZE);
  // Standing pose, third cell of the Spectrum five-pose sheet. Trim overhead space.
  const sheet = images.enemy;
  if (sheet.naturalWidth) {
    const w = sheet.naturalWidth / 5;
    const top = sheet.naturalHeight * 0.14;
    c.drawImage(sheet, 2 * w, top, w, sheet.naturalHeight - top, 0, 0, SIZE, SIZE);
  }
  return { left, right, floor, ceiling, front, lid, gate, shadow, enemy: pixels() };
}
