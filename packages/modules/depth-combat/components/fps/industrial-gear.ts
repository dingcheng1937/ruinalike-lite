// The three grip layers share the same source canvas and knuckle pivot. Keep lighting
// on the transparent artwork, never on the scene or on the wrist/condition displays.
const gear = new WeakMap<CanvasImageSource, HTMLCanvasElement>();

const sheetParts = {
  meleeArm: 'arm', meleeFingers: 'fingers', knife: 'weapon', axe: 'weapon', pipe: 'weapon',
} as const;

// Rasterise into a tiny target before the first swing. Drawing between canvases
// flushes the source canvas' pending paths without a CPU readback of the artwork.
export function preloadIndustrialGear(images: Partial<Record<keyof typeof sheetParts, HTMLImageElement>>) {
  const target = document.createElement('canvas');
  target.width = target.height = 1;
  const c = target.getContext('2d')!;
  c.drawImage(boot ??= paintBoot(), 0, 0, 1, 1);
  for (const key of Object.keys(sheetParts) as (keyof typeof sheetParts)[]) {
    const source = images[key];
    if (!source || gear.has(source)) continue;
    const cache = () => c.drawImage(litGear(source, sheetParts[key]), 0, 0, 1, 1);
    if (source.complete && source.naturalWidth) cache();
    else source.addEventListener('load', cache, { once: true });
  }
}

export function litGear(source: CanvasImageSource, part: 'arm' | 'weapon' | 'fingers') {
  const cached = gear.get(source);
  if (cached) return cached;
  const sheet = document.createElement('canvas');
  sheet.width = 480;
  sheet.height = 1320;
  const c = sheet.getContext('2d')!;
  c.drawImage(source, 0, 0, sheet.width, sheet.height);
  c.globalCompositeOperation = 'source-atop';
  if (part === 'weapon') {
    const steel = c.createLinearGradient(216, 176, 300, 357);
    steel.addColorStop(0, '#19353c40');
    steel.addColorStop(.43, '#94cecc12');
    steel.addColorStop(.58, '#defbff55');
    steel.addColorStop(.61, '#8dcacb39');
    steel.addColorStop(.78, '#16353f32');
    steel.addColorStop(1, '#b1784512');
    c.fillStyle = steel;
    c.fillRect(0, 0, 480, 540);
  } else {
    const light = c.createLinearGradient(134, 515, 322, 569);
    light.addColorStop(0, '#91e2ef35');
    light.addColorStop(.28, '#9abcc211');
    light.addColorStop(.75, '#e4995516');
    light.addColorStop(1, '#15313a45');
    c.fillStyle = light;
    c.fillRect(0, 0, 480, 1320);
  }
  gear.set(source, sheet);
  return sheet;
}

let boot: HTMLCanvasElement | undefined;

export function drawIndustrialBoot(c: CanvasRenderingContext2D) {
  boot ??= paintBoot();
  c.drawImage(boot, -160, -96, 280, 540);
}

// Paint at 2× once. Kick and stomp share this artwork and the original foot pivot.
function paintBoot() {
  const art = document.createElement('canvas');
  art.width = 560;
  art.height = 1080;
  const c = art.getContext('2d')!;
  c.scale(2, 2);
  c.translate(160, 96);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  function ramp(x: number, y: number, dx: number, dy: number, ...colors: string[]) {
    const g = c.createLinearGradient(x, y, dx, dy);
    colors.forEach((col, i) => g.addColorStop(i / (colors.length - 1), col));
    return g;
  }
  function line(path: string, color: string, width = 1) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke(new Path2D(path));
  }
  function panel(path: string, color: string | CanvasGradient) {
    c.fillStyle = color;
    c.fill(new Path2D(path));
    line(path, '#090e10', 2);
  }

  // Bunched cotton below the padded cuff. A cool key catches the left fold.
  const cotton = ramp(-94, 146, 84, 174, '#0a1319', '#30444b', '#323737', '#494a3c', '#1f2220', '#080c10');
  panel('M-55 87 L48 82 Q76 133 68 172 L112 438 H-151 L-91 185Z', cotton);
  panel('M-65 121 Q-80 138 -76 156 L-90 178 Q-41 160 20 206 Q-8 178 74 170 L61 127Z',
    ramp(-21, 127, -32, 188, '#070b0e', '#161a1b', '#414437', '#14181a', '#313331'));
  line('M-82 162 Q-53 149 8 169 M-84 174 Q-44 164 -7 190', '#8b947f88', 1.4);
  line('M-88 191 Q-11 219 57 176 M-93 198 L-118 342', '#0a10148c', 4);
  line('M-82 197 Q-22 221 10 198 M-89 200 L-113 340', '#acc3ba54', 1.4);

  // Outsole, welt, rounded toe and the dark tongue under the laces.
  panel('M-59 97 L-65 -23 Q-67 -87 -12 -88 C42 -90 64 -64 60 -16 L56 104 Q-2 141 -59 97Z', '#090e12');
  panel('M-51 91 L-59 -23 Q-58 -80 -11 -81 Q57 -80 54 -25 L48 100 Q-6 132 -51 91Z',
    ramp(-60, -8, 52, 2, '#233441', '#281b17', '#422d23', '#1c1413', '#130f0e'));
  const toe = c.createRadialGradient(-23, -59, 1, -10, -61, 60);
  ['#97a5a3', '#61524a', '#47332a', '#2b201d', '#130f0f'].forEach((s, i) => toe.addColorStop(i / 4, s));
  panel('M-55 -19 Q-58 -77 -11 -79 Q46 -81 53 -24 Q4 -42 -55 -19Z', toe);
  line('M-61 -13 Q-68 -85 -8 -85 Q20 -85 42 -67', '#6a95a6', 1.7);
  line('M-56 -33 Q-54 -66 -26 -74 M-32 -53 L-17 -57 M13 -51 L24 -44', '#dcedec78');
  line('M-29 -70 L-34 -69 L-43 -60 M-46 -55 L-50 -45 M-52 -40 L-49 -44 M-22 -69 L-6 -65 M-11 -69 L-16 -70 M-19 -52 L-3 -58 M16 -64 L30 -56', '#bfd4d256', 1.4);
  line('M-35 -38 Q-7 -50 21 -44 M-11 -42 Q14 -47 38 -36 M-50 -21 L-28 -32', '#100d0c60', 1.2);
  line('M-54 -19 Q4 -42 52 -24', '#8c6951', 1.4);
  c.setLineDash([2, 3]);
  line('M-53 -24 Q4 -46 50 -29', '#d0ab7eaf');
  c.setLineDash([]);
  panel('M-33 -2 Q0 -24 33 -7 L37 116 Q0 140 -41 111Z',
    ramp(-27, 0, 30, 0, '#0b0e11', '#342620', '#110f0e'));
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side, 1);
    panel('M24 -8 L49 -19 Q63 63 52 109 L34 117 Q36 71 24 -8Z',
      ramp(25, 39, 56, 38, '#31211b', '#594134', '#261a16', side < 0 ? '#3d5966' : '#130e0e'));
    line('M28 -8 Q40 55 38 113 M49 -13 Q57 57 50 105', '#ba99786b', 1.5);
    c.restore();
  }
  for (let i = 0; i < 6; i++) {
    const y = -1 + i * 17;
    const x = 31 + i * 1.55;
    for (const side of [-1, 1]) {
      c.save();
      c.translate(side * x, y);
      c.beginPath();
      c.arc(0, 0, 4.3, 0, 2 * Math.PI);
      c.strokeStyle = '#151211';
      c.lineWidth = 4;
      c.stroke();
      c.strokeStyle = '#b49264';
      c.lineWidth = 1.6;
      c.stroke();
      c.restore();
    }
    if (i < 5) for (const side of [-1, 1]) {
      const lace = `M${-side * x} ${y} Q0 ${y + 9 + side * 2} ${side * (x + 1.55)} ${y + 17}`;
      line(lace, '#0b0a09', 7);
      line(lace, '#52483b', 4.5);
      c.setLineDash([1.6, 1.1]);
      line(lace, '#b1a589', 1.3);
      c.setLineDash([]);
    }
  }
  panel('M-58 96 Q-6 113 55 93 L59 118 Q-10 149 -66 122Z',
    ramp(-60, 96, 55, 118, '#3a545b', '#171718', '#433228', '#241c18', '#0a0b0d'));
  line('M-59 100 Q-2 121 55 97 M-62 119 Q-6 140 56 115', '#977963ae', 1.6);
  panel('M-45 101 L-15 106 L-18 129 L-49 124Z', '#685742');
  line('M-40 108 L-44 119 L-23 122 L-21 111Z', '#151310', 4);

  // Stationary grain with no readback of the large illustration on the first kick.
  const tile = document.createElement('canvas');
  tile.width = tile.height = 128;
  const noise = tile.getContext('2d')!;
  const pixels = noise.getImageData(0, 0, 128, 128);
  const data = pixels.data;
  for (let i = 0; i < data.length; i += 4) {
    const grain = Math.imul(i ^ (i >>> 5), 0x9e3779b1);
    data[i] = data[i + 1] = data[i + 2] = grain < 0 ? 0 : 136;
    data[i + 3] = (grain >>> 23) & 31;
  }
  noise.putImageData(pixels, 0, 0);
  c.globalCompositeOperation = 'source-atop';
  c.fillStyle = c.createPattern(tile, 'repeat')!;
  c.fillRect(-160, -96, 280, 540);
  return art;
}
