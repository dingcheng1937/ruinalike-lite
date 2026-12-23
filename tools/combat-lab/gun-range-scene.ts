import {
  drawFirearm,
  disc,
  rect,
  path,
  poly,
  line,
  gradient,
  glow,
} from '../../packages/modules/depth-combat/components/hud/firearm-view';
import { FpsVfxPool } from '../../packages/modules/depth-combat/components/hud/fps-vfx.ts';
import type { RangeTarget } from './range-target-state.ts';
import { GunRange, targetPose, type Shot } from './gun-range.ts';

type Ctx = CanvasRenderingContext2D;
function room() {
  const sheet = document.createElement('canvas');
  sheet.width = 2560;
  sheet.height = 1440;
  const c = sheet.getContext('2d')!;
  c.translate(640, 360);
  rect(c, -640, -360, 2560, 1800, gradient(c, -40, 430, '#080f17', '#1b2934', '#41505b'));
  rect(c, -640, 402, 2560, 700, gradient(c, 402, 780, '#414e57', '#23303a', '#101921'));
  for (let i = -12; i <= 12; i++) {
    line(c, [640 + i * 60, 402, 640 + i * 470, 1100], '#0f1a2166', 1.6);
    line(c, [640 + i * 62, 227, 640 + i * 410, -360], '#090f17', 3);
  }
  for (const y of [416, 434, 459, 496, 551, 636, 772, 980]) line(c, [-640, y, 1920, y], '#172430aa', 2);
  // Acoustic baffles and structural columns.
  for (const reverse of [false, true]) {
    c.save();
    if (reverse) {
      c.translate(1280, 0);
      c.scale(-1, 1);
    }
    poly(c, [372, 220, 372, 404, -640, 764, -640, -242], '#18232d');
    for (let i = 0; i < 116; i++) {
      const d = 275 * Math.pow(1.016, i),
        x = 640 - d;
      const upper = 331 - d * 0.414,
        lower = 308 + d * 0.356;
      rect(c, x, upper, d * 0.009, lower - upper, '#0d151ebb');
      rect(c, x + 1, upper, 1, lower - upper, '#51616b55');
    }
    for (const d of [273, 338, 450, 626, 924]) {
      const x = 640 - d,
        upper = 331 - d * 0.414,
        lower = 308 + d * 0.356;
      rect(c, x - 7, upper, 17, lower - upper, '#0a1118');
      rect(c, x - 4, upper, 6, lower - upper, '#38444f');
      rect(c, x - 4, upper + 11, 6, 6, '#f4af49');
      rect(c, x - 4, lower - 16, 6, 7, '#f4af49');
      glow(c, x, lower, 82, 21, '#8ab9d321');
    }
    line(c, [372, 401, -640, 762], '#090f15', 11);
    line(c, [370, 405, -640, 766], '#8497a078', 2);
    line(c, [370, 387, -640, 689], '#b57930', 3);
    for (let j = 0; j < 3; j++) line(c, [397 + j * 24, 225, -640 + j * 120, -210], '#0c151e', 7 - j);
    c.restore();
  }
  rect(c, 370, 216, 540, 188, '#111921');
  for (let y = 229; y < 402; y += 7) {
    rect(c, 376, y, 528, 5, '#25313b');
    rect(c, 376, y, 528, 1, '#3a4752');
  }
  for (let x = 375; x <= 906; x += 88) rect(c, x, 220, 4, 184, '#131d27');
  rect(c, 370, 388, 540, 14, '#131b24');
  for (let i = 3; i < 23; i++)
    poly(c, [374 + i * 20, 400, 381 + i * 20, 390, 390 + i * 20, 390, 383 + i * 20, 400], '#a67c42');
  for (const y of [199, 145, 62, -66, -252]) {
    const k = (331 - y) / 115;
    rect(c, 640 - k * 266, y - 5 * k, 532 * k, 10 * k, '#0b131d');
    rect(c, 640 - k * 266, y + 5 * k, 532 * k, 1.5 * k, '#36434e');
    for (const dx of [-148, 0, 148]) {
      const x = 640 + dx * k;
      glow(c, x, y, 104 * k, 47 * k, '#a6dbff35');
      rect(c, x - 44 * k, y - 3 * k, 88 * k, 6 * k, '#607882');
      rect(c, x - 42 * k, y - 2 * k, 84 * k, 3.5 * k, '#d5f3ff');
      if (y > 0) glow(c, x, 439 + (199 - y) * 0.6, 64 * k, 120 * k, '#8dccff0e');
    }
  }
  glow(c, 640, 290, 430, 210, '#a9d8ef17');
  rect(c, 403, 212, 474, 7, '#0a1118');
  rect(c, 404, 214, 472, 1.5, '#91a3b0');
  // Fine concrete grain, generated once and stable under camera motion.
  let seed = 53;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 88000; i++) {
    rect(c, random() * 2220 - 470, random() * 1210 - 260, 1.5, 1.5, i % 2 ? '#ffffff0b' : '#00000018');
  }
  return sheet;
}

function target(c: Ctx, t: RangeTarget, now: number) {
  if (t.type === 'drone' && t.respawn) return;
  const { angle, sx, sy } = targetPose(t);
  const flash = t.hitFlash > 0.25;
  c.save();
  c.translate(t.x, t.y);
  if (t.type === 'moving') {
    rect(c, -2, 216 - t.y, 4, t.y - 216 - 150 * sy, '#0b1217');
    rect(c, -12, 210 - t.y, 24, 11, '#84929c');
    rect(c, -9, 212 - t.y, 18, 6, '#172531');
  } else if (t.type === 'gong') {
    for (const x of [-10, 10]) line(c, [1.6 * x, 220 - t.y, x, -14], '#abb9bf', 1.8);
  } else if (t.type === 'bullseye') {
    rect(c, -35, -35, 70, 70, '#131d26');
    rect(c, -33, -33, 66, 66, '#ccd1cb');
  } else if (t.type !== 'drone') {
    glow(c, 0, 2, 69, 11, '#000000d9');
    rect(c, -31, -6, 62, 9, '#0d161d');
    rect(c, -29, -6, 58, 2, '#647685');
  }
  c.rotate(angle);
  c.scale(sx, sy);
  if (t.type === 'paper' || t.type === 'armor' || t.type === 'moving') {
    const armor = t.type === 'armor';
    const paper = flash ? '#fff' : armor ? '#98aab8' : '#e4ddc9';
    rect(c, -5, -128, 10, 12, '#66717b');
    disc(c, 0, -142, 18, paper, '#101923', 2);
    poly(c, [-19, -120, 19, -120, 28, -111, 28, -8, 24, -4, -24, -4, -28, -8, -28, -111], paper);
    c.strokeStyle = '#141e26';
    c.lineWidth = 2;
    c.stroke();
    const ink = armor ? '#384958' : '#a04934';
    disc(c, 0, -142, 8, 'transparent', ink, 1.3);
    disc(c, 0, -142, 3, ink);
    if (armor) {
      rect(c, -24, -114, 48, 56, flash ? '#fff' : '#303b49');
      for (const x of [-19, 19]) for (const y of [-109, -63]) disc(c, x, y, 1.5, '#8fa3ad');
      for (let y = -95; y < -77; y += 8) line(c, [-11, y + 6, 0, y, 11, y + 6], '#ffb647', 3);
    } else {
      for (const r of [7, 13, 20]) disc(c, 0, -88, r, 'transparent', ink, 1.15);
      disc(c, 0, -88, 4, '#d64e32');
      line(c, [-22, -88, 22, -88], ink, 0.6);
      line(c, [0, -111, 0, -64], ink, 0.6);
    }
    for (const y of [-47, -43, -39]) rect(c, -15, y, 30, 1, '#15233044');
    c.fillStyle = '#17233199';
    c.textAlign = 'center';
    c.font = 'bold 10px Consolas';
    c.fillText(t.type === 'paper' ? 'P–01' : armor ? 'A–03' : 'M–02', 0, -19);
  } else if (t.type === 'popper') {
    rect(c, -13, -76, 26, 71, flash ? '#fff' : '#e5932e');
    disc(c, 0, -76, 19, flash ? '#fff' : '#f9b043');
    disc(c, 0, -76, 10, '#202a33');
    disc(c, 0, -76, 5, '#ffc35a');
    rect(c, -13, -29, 26, 5, '#553e2999');
    rect(c, -13, -21, 26, 3, '#553e2999');
  } else if (t.type === 'bullseye') {
    ['#28313b', '#f6f1dc', '#28313b', '#f6f1dc', '#e74930'].forEach((col, i) =>
      disc(c, 0, 0, [30, 24, 18, 12, 7][i], flash ? '#fff' : col),
    );
  } else if (t.type === 'gong') {
    disc(c, 0, 0, 22, flash ? '#fff' : '#d39738', '#111b22', 2);
    disc(c, 0, 0, 18, 'transparent', '#f9c568', 2);
    disc(c, 0, 0, 7, '#644529', '#ffcc69');
  } else {
    for (const x of [-29, 29]) {
      rect(c, x - 3, -9, 6, 10, '#627584');
      rect(c, x - 9, -10, 18, 2, '#acc6d2');
      rect(c, x - 11 * Math.cos(now * 44), -12, 22 * Math.cos(now * 44), 2, '#e6ffff');
    }
    rect(c, -31, -1, 62, 6, '#111b24');
    disc(c, 0, 0, 22, flash ? '#fff' : '#1a2936', '#6ea5b6', 2);
    disc(c, 0, 0, 13, '#2c4350', '#0b171e', 3);
    disc(c, 0, 0, 6, '#ff6856', '#842a23', 2);
    glow(c, 0, 0, 13, 13, '#ff554a70');
    c.beginPath();
    c.arc(0, 0, 18, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * (t.hp ?? 100)) / 100);
    c.strokeStyle = '#a2e4eb';
    c.lineWidth = 1.8;
    c.stroke();
  }
  for (const hole of t.holes) disc(c, hole.dx, hole.dy, 2.25, '#11181e', '#eee1bf', 0.7);
  c.restore();
}

export function createScene(range: GunRange) {
  const background = room();
  const vfx = new FpsVfxPool();
  range.onShot = (shot: Shot) => {
    if (!range.feedback) return;
    vfx.ejectShell(range.weapon.shell, range.gunPose);
    for (const point of shot.points) {
      const hit = shot.hits.find((h) => h.point === point);
      vfx.impact(point.x, point.y, hit ? 'target' : 'wall');
    }
    for (const id of new Set(shot.hits.map((hit) => hit.id))) {
      const hits = shot.hits.filter((hit) => hit.id === id);
      const first = hits.find((hit) => hit.critical) ?? hits[0];
      const damage = hits.reduce((n, h) => n + h.damage, 0);
      vfx.spawnText(
        first.point.x,
        first.point.y - 14,
        String(damage),
        first.critical ? '#ff8356' : '#fff1c9',
        first.critical,
        0.48,
      );
    }
  };
  function draw(c: Ctx) {
    const { width, height, baseScale } = range.viewport;
    const { cam } = range;
    const scale = baseScale * cam.zoom;
    rect(c, 0, 0, width, height, '#0a1118');
    c.save();
    c.translate(width / 2 + cam.shakeX, height / 2 + cam.shakeY);
    c.scale(scale, scale);
    c.translate(-cam.camX, -cam.camY);
    // A single shear keeps rails straight from the 50 m stripe to the foreground.
    const back = range.offset(50);
    const slope = (range.offset(10) - back) / (565 - 411);
    for (const [top, bottom, dx, skew] of [
      [-360, 411, back, 0],
      [411, 1080, back, slope],
    ]) {
      c.save();
      c.translate(dx, top);
      c.transform(1, 0, skew, 1, 0, 0);
      // Extend the side walls and floor beyond the cached center at wide angles.
      const reach =
        width / (2 * scale) + Math.abs(cam.camX - 640) + Math.abs(dx + skew * (bottom - top));
      const tiles = Math.max(0, Math.ceil(reach / background.width - 0.5));
      for (let tile = -tiles; tile <= tiles; tile++) {
        c.save();
        c.translate(640 + tile * background.width, 0);
        if (tile % 2) c.scale(-1, 1);
        c.drawImage(
          background,
          0,
          top + 360,
          background.width,
          bottom - top,
          -background.width / 2,
          0,
          background.width,
          bottom - top,
        );
        c.restore();
      }
      c.restore();
    }
    // Paired floor stencils leave the silhouettes clear.
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const [y, margin, distance, size] of [
      [411, 360, 50, 12],
      [449.5, 206, 25, 15],
      [565, 122, 10, 20],
    ]) {
      c.save();
      c.translate(range.offset(distance), 0);
      rect(c, margin, y, 1280 - 2 * margin, 1.5, '#eda94478');
      for (const x of [margin + 34, 1246 - margin]) {
        c.font = 'bold ' + size + 'px Consolas, monospace';
        c.fillStyle = '#edba6b';
        c.fillText(distance + ' M', x, y - 13);
        rect(c, x - 26, y, 52, 3, '#edaa49');
      }
      c.restore();
    }
    for (const t of range.targets) {
      c.save();
      c.translate(range.offset(t.depth), 0);
      target(c, t, range.clock);
      c.restore();
    }
    if (range.feedback) {
      vfx.drawParticles(c, 'world');
      vfx.drawTexts(c);
    }
    c.restore();
    const vignette = c.createRadialGradient(
      width / 2,
      height * 0.48,
      height * 0.22,
      width / 2,
      height * 0.45,
      Math.hypot(width, height) * 0.58,
    );
    vignette.addColorStop(0, '#03081100');
    vignette.addColorStop(1, '#02070fcc');
    rect(c, 0, 0, width, height, vignette);
    if (range.feedback) vfx.drawShells(c);
    drawFirearm(c, range);
  }
  return { draw, vfx };
}
