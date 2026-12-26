/** Finish the original 1024px panels before their mip levels are sampled. */
export function industrialFinish(
  c: CanvasRenderingContext2D,
  rect: (color: string | CanvasGradient, x: number, y: number, w: number, h: number) => void,
  glow: (color: string, x: number, y: number, w: number, h: number) => void,
) {
  // Local to this bake: revisiting a room cannot move a scratch or consume the run's RNG.
  let seed = 73;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  }

  // Reuse one fine-grained mask. Keep bright pits sparse to avoid sparkle on distant panels.
  const mask = document.createElement('canvas');
  mask.width = mask.height = 384;
  const m = mask.getContext('2d', { willReadFrequently: true })!;
  const grit = m.createImageData(mask.width, mask.height);
  const data = new Uint32Array(grit.data.buffer);
  for (let i = 0; i < data.length; i++) {
    const n = random();
    data[i] = n < .017 ? 0x3bb4bbb6 : n < .13 ? 0xa0161511 : n < .6 ? 0x3c0c0803 : 0;
  }
  m.putImageData(grit, 0, 0);

  function weather(strength: number) {
    c.save();
    c.globalAlpha = strength;
    c.drawImage(mask, 0, 0, 1024, 1024);
    c.restore();
  }

  // Short chips collect along the exposed edges of painted metal.
  function chips(x: number, y: number, length: number, vertical = false) {
    c.save();
    c.translate(x, y);
    if (vertical) c.rotate(Math.PI / 2);
    for (let i = 0; i < length / 7; i++) {
      const at = random() * length, d = random() ** 3 * 12;
      const w = 2 + random() ** 3 * 26, h = 1 + random() * 5;
      rect('#0c171baa', at, d, w, h);
      rect('#ccd6c371', at, d + h, w * .75, 2);
    }
    c.restore();
  }

  return {
    vent() {
      rect('#16242a', 154, 296, 246, 210);
      rect('#627274', 154, 506, 246, 4);
      for (let y = 314; y < 490; y += 18) {
        rect('#43515a', 169, y, 215, 9);
        rect('#6e7d7b', 169, y, 215, 2);
      }
    },
    hatch() {
      chips(65, 616, 415);
      rect('#06131bc0', 555, 179, 305, 44);
      rect('#12232c65', 553, 221, 303, 803);
      rect('#7d9292', 854, 180, 5, 844);
      rect('#0b181d', 603, 304, 189, 92);
      rect('#406068', 606, 393, 183, 4);
      rect('#1f3940', 614, 317, 167, 63);
      rect('#789b9c', 614, 317, 167, 3);
      glow('#b3fff049', 700, 164, 208, 170);
      chips(577, 235, 764, true);
      chips(855, 219, 780, true);
    },
    wall() {
      rect('#03152340', 0, 0, 1024, 1024);
      glow('#0209119c', 487, 970, 670, 380);
      glow('#87d3d233', 512, 68, 480, 510);
      chips(64, 103, 883);
      weather(.68);
      for (const x of [30, 993]) {
        glow('#63f6f532', x, 340, 120, 255);
        rect('#c5fffe8c', x - 5, 240, 11, 232);
      }
    },
    floor() {
      rect('#04131b77', 0, 0, 1024, 1024);
      glow('#97e8f032', 512, 512, 400, 495);
      // Break the overhead reflection into narrow glints along the floor's grain.
      glow('#cefaff4b', 512, 512, 191, 428);
      for (let i = 0; i < 750; i++) {
        const x = (random() + random() - 1) * 165;
        const y = (random() + random() - 1) * 440;
        rect(i % 3 ? '#caeff423' : '#0c1b224d', 504 + x, 512 + y, random() * 19, 1 + random() * 4);
      }
      for (const x of [115, 920]) chips(x, 0, 1000, true);
      weather(.56);
    },
    ceiling() {
      rect('#050f1880', 0, 0, 1024, 390);
      rect('#050f1880', 0, 628, 1024, 396);
      for (const x of [226, 769]) {
        rect('#0a1218', x, 369, 29, 287);
        rect('#536567', x + 8, 370, 4, 282);
      }
      for (const y of [388, 624]) rect('#4d6364', 254, y, 515, 5);
      weather(.32);
      glow('#bceff062', 512, 510, 405, 172);
    },
    crate() {
      rect('#2129323c', 0, 0, 1024, 1024);
      for (const y of [36, 870]) {
        rect('#a4b1ac', 9, y, 1006, 6);
        chips(12, y + 5, 985);
        for (const x of [44, 280, 703, 937]) {
          rect('#0a1319', x - 6, y + 12, 38, 36);
          rect('#667272', x, y + 16, 25, 21);
          rect('#a6b6bb', x, y + 16, 25, 5);
        }
      }
      for (const x of [115, 903]) {
        rect('#070e13ad', x, 151, 15, 712);
        chips(x, 150, 694, true);
      }
      chips(140, 220, 720);
      chips(145, 809, 720);
      weather(1);
      c.save();
      c.globalAlpha = .65;
      c.drawImage(mask, 90, 20, 92, 92, 0, 0, 1024, 1024);
      c.restore();
    },
  };
}
