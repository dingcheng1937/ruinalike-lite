/**
 * Paint the light from the ceiling strips inside the original silhouette.
 * Work on straight RGBA, never on the mask used for hit tests. Reading only
 * alpha from neighbours makes this pass safe to apply in place.
 */
export function lightIndustrialSprite(rgba: Uint8ClampedArray, w: number, h: number) {
  const step = Math.max(1, Math.round(h / 240));
  const row = w * 4;
  for (let y = 0; y < h; y++) {
    const falloff = y / h;
    const light = 1.12 - .34 * falloff * falloff;
    for (let x = 0, i = y * row; x < w; x++, i += 4) {
      if (!rgba[i + 3]) continue;
      // A narrow, cool bevel from above and a dim bounce from the right.
      // The lower contour stays dark even when the floor behind it is lit.
      const top = y < step ? 1 : 1 - rgba[i + 3 - step * row] / 255;
      const left = x < step ? 1 : 1 - rgba[i + 3 - step * 4] / 255;
      const right = x + step >= w ? 1 : 1 - rgba[i + 3 + step * 4] / 255;
      const under = y + step >= h ? 1 : 1 - rgba[i + 3 + step * row] / 255;
      const rim = Math.max(top, left * .65) * (1 - falloff * .75);
      const bounce = right * (1 - top);
      const gain = light * (1.12 - .32 * under);
      rgba[i] = rgba[i] * gain - 15 + 75 * rim + 43 * bounce;
      rgba[i + 1] = rgba[i + 1] * gain - 9 + 119 * rim + 28 * bounce;
      rgba[i + 2] = rgba[i + 2] * gain - 4 + 129 * rim + 13 * bounce;
    }
  }
}

/** Cache at atlas resolution so all distances and walking strips use the same light. */
export function bakeIndustrialFrame(frame: {
  image: CanvasImageSource; start: number; width: number; height: number;
}) {
  const canvas = document.createElement('canvas');
  const w = canvas.width = Math.round(frame.width);
  const h = canvas.height = frame.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(frame.image, frame.start, 0, frame.width, h, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h);
  lightIndustrialSprite(pixels.data, w, h);
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

let floorShadow: HTMLCanvasElement | undefined;

function bakeFloorShadow() {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 128;
  const ctx = tile.getContext('2d')!;
  const shade = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  shade.addColorStop(0, '#040909df');
  shade.addColorStop(.48, '#02070787');
  shade.addColorStop(1, '#03060700');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 128, 128);
  return tile;
}

export function drawContactShadow(
  ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, fog: number,
) {
  const rx = width * .57;
  const ry = Math.max(5, height * .074);
  ctx.save();
  ctx.globalAlpha *= 1 - fog * .65;
  ctx.drawImage(floorShadow ??= bakeFloorShadow(), x - rx, y - height * .028 - ry, rx * 2, ry * 2);
  ctx.restore();
}
