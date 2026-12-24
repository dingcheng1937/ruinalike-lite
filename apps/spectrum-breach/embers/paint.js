import art from '@combat-art';
import { CORRIDOR_TEXTURES } from '@modules/depth-combat/components/hud/combat-art/corridor.ts';
import {
  SPECTRUM_ENEMY_ART,
  SPECTRUM_PROP_ART,
} from '@modules/depth-combat/components/hud/combat-art/spectrum.ts';
import { drawTacticalCorridor } from '../../../packages/combat-view/tactical-corridor.ts';
import { foes, upName, slot, weapons, stages } from './run.ts';
function image(src) {
  const im = new Image();
  im.src = src;
  return im;
}
const images = Object.fromEntries(
  Object.entries({ ...art, ...SPECTRUM_ENEMY_ART, axe: SPECTRUM_PROP_ART.flyingAxe }).map(
    ([k, url]) => [k, image(url)],
  ),
);
const textures = Object.fromEntries(
  Object.entries(CORRIDOR_TEXTURES).map(([k, url]) => [k, image(url)]),
);
const mint = '#86efca',
  gold = '#ffcc74',
  red = '#ff694e',
  white = '#f7f4e8',
  dark = '#081113e8';
function bar(c, x, y, w, h, f, color) {
  c.fillStyle = '#273637';
  c.fillRect(x, y, w, h);
  c.fillStyle = color;
  c.fillRect(x, y, w * Math.max(0, Math.min(1, f)), h);
}
function text(c, str, x, y, color = white, size = 16, align = 'center') {
  c.textAlign = align;
  c.font = 'bold ' + size + 'px "Microsoft YaHei",sans-serif';
  c.fillStyle = color;
  c.fillText(str, x, y);
}
function path(c, pts, color, width = 2) {
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.lineWidth = width;
  c.strokeStyle = color;
  c.stroke();
}
function model(c, a) {
  const { main, mouse, aim, swipe, guard, recoil, reload, t, drawStart, full } = a;
  const y =
    (aim ? 494 : 562) +
    Math.sin(t * 2) * 4 +
    (mouse.y - 360) * 0.12 +
    (reload > 0 ? 100 : 0) -
    recoil * 190;
  const x = aim ? 640 + (mouse.x - 640) * 0.32 : 818 + (mouse.x - 640) * 0.16;
  c.save();
  c.translate(x, y);
  if (guard >= 0 || swipe > 0 || ['knife', 'gun', 'fist'].includes(main)) {
    const h = images.hands;
    const knife = guard >= 0 || swipe > 0 || main !== 'gun';
    const phase = Math.sin((swipe / 0.3) * Math.PI);
    c.translate(-phase * 270, -phase * 150);
    c.rotate(guard >= 0 ? -0.86 : -phase * 0.64);
    if (h.naturalWidth) {
      const w = h.naturalWidth / 2,
        b = h.naturalHeight / 2;
      if (knife && !a.hand) {
        c.drawImage(h, w * 0.32, b * 1.48, w * 0.68, b * 0.52, -8, 6, 270, 212);
      } else c.drawImage(h, 0, knife ? b : 0, w, b, -97, -94, 454, 454);
    }
  } else {
    const bow = main === 'bow';
    c.rotate(bow ? 0.14 : 0);
    const tension = drawStart < 0 ? 0 : Math.min(1, (t - drawStart) / full);
    const pts = bow
      ? [
          [54, -290],
          [9, -230],
          [-31, -115],
          [-18, -38],
          [-23, 43],
          [17, 147],
          [65, 231],
        ]
      : [
          [-314, 38],
          [-234, -4],
          [-130, -21],
          [0, 0],
          [130, -21],
          [234, -4],
          [314, 38],
        ];
    c.lineJoin = 'round';
    for (const [col, width] of [
      ['#120f0b', bow ? 25 : 28],
      ['#845437', bow ? 20 : 21],
      ['#c39862', bow ? 8 : 6],
      ['#f6d59d', 2],
    ])
      path(c, pts, col, width);
    path(
      c,
      [
        pts[0],
        bow ? [60 + 215 * tension, 80 + 110 * tension] : [0, a.s.loaded ? 127 : 48],
        pts.at(-1),
      ],
      '#e9d5aa',
      2,
    );
    if (!bow) {
      for (const [color, w] of [
        ['#1c1613', 86],
        ['#724631', 70],
        ['#241f19', 43],
        ['#999484', 7],
      ])
        path(
          c,
          [
            [0, -8],
            [42, 250],
          ],
          color,
          w,
        );
      for (const dx of [-63, 63])
        path(
          c,
          [
            [dx, -40],
            [dx, 30],
          ],
          '#2b2a28',
          20,
        );
    } else {
      path(
        c,
        [
          [-22, -32],
          [-23, 85],
          [60, 155],
          [250, 240],
        ],
        '#241f1c',
        55,
      );
      for (let i = 0; i < 5; i++)
        path(
          c,
          [
            [-44, 7 + i * 12],
            [-1, 4 + i * 12],
          ],
          '#645041',
          8,
        );
    }
    if (bow || a.s.loaded) {
      const end = bow ? [290, 162 + 60 * tension] : [23, 142];
      path(c, [end, [0, -70]], '#140e09', 12);
      path(c, [end, [0, -70]], '#c19558', 6);
      path(
        c,
        [
          [-5, -51],
          [0, -70],
          [14, -56],
        ],
        '#ddd8bb',
        5,
      );
    }
  }
  c.restore();
}
export function draw(c, a) {
  const { s, p, units, project, main, mouse, active, aim, raised, retreat, grab, t } = a;
  c.save();
  c.clearRect(0, 0, 1280, 720);
  drawTacticalCorridor(
    c,
    1280,
    720,
    s.step === 4 ? 'red_alert' : 'standard',
    'realistic',
    textures,
    p,
  );
  c.fillStyle = '#07131325';
  c.fillRect(0, 0, 1280, 720);
  for (const e of [...units].sort((a, b) => b.z - a.z)) {
    if (!e.hp && !e.down) continue;
    const { x, y, h, w, foot } = project(e);
    const pose = !e.hp ? 4 : e.stun > 0.01 && e.charge === 0 ? 2 : e.charge ? 1 : 0;
    const sheet =
      e.type === 'pup'
        ? images.latcher
        : ['brute', 'shield'].includes(e.type)
          ? images.brute
          : images.default;
    c.save();
    c.globalAlpha = e.hp ? 1 : e.down;
    c.beginPath();
    c.ellipse(x, foot, w * 0.45, h * 0.035, 0, 0, Math.PI * 2);
    c.fillStyle = '#03050599';
    c.fill();
    if (e.shield > 0 && !e.open) {
      c.beginPath();
      c.ellipse(x, y + h * 0.6, w * 0.42, h * 0.42, 0, 0, Math.PI * 2);
      c.fillStyle = '#66d3ec36';
      c.fill();
      c.strokeStyle = '#84eaff';
      c.lineWidth = 3;
      c.stroke();
    }
    if (sheet?.naturalWidth) {
      const sw = sheet.naturalWidth / 5;
      c.filter = e.flash
        ? 'brightness(2.8) saturate(.3)'
        : e.type === 'regen'
          ? 'hue-rotate(92deg) contrast(1.2)'
          : e.type === 'thrower'
            ? 'saturate(1.8) brightness(1.16)'
            : 'brightness(1.16)';
      c.drawImage(
        sheet,
        sw * pose,
        0,
        sw,
        sheet.naturalHeight,
        x - w / 2 + Math.sin(t * 5 + e.z) * w * 0.014,
        y,
        w,
        h,
      );
      c.filter = 'none';
    }
    if (e.hp) {
      const label =
        e.grabbing && e.charge
          ? '扑抓 · E'
          : e.stun > 0
            ? '失衡'
            : e.charge
              ? e.type === 'thrower'
                ? '投掷'
                : e.charge <= 0.26
                  ? '格挡！'
                  : '起手'
              : foes[e.type][0];
      const cy = Math.max(92, y + h * (pose === 1 ? 0.02 : 0.2)),
        cw = 148;
      c.fillStyle = dark;
      c.fillRect(x - cw / 2, cy - 26, cw, 37);
      text(c, label, x - 62, cy - 6, e.charge ? gold : white, 15, 'left');
      text(c, Math.ceil(e.hp), x + 62, cy - 6, mint, 15, 'right');
      bar(c, x - 64, cy, 128, 4, e.hp / e.max, red);
      if (e.charge)
        bar(c, x - 64, cy + 7, 128, 5, 1 - e.charge / e.span, e.charge <= 0.26 ? gold : red);
      if (e.shield > 0) bar(c, x - 64, cy - 30, 128, 4, e.shield / 110, '#69daff');
      if (e.charge > 0 && e.charge <= 0.26 && !e.grabbing && e.type !== 'thrower') {
        c.fillStyle = '#ffe59c';
        c.fillRect(x - 27, cy - 33, 54, 4);
      }
    }
    c.restore();
  }
  for (const ax of a.axes.filter((ax) => !ax.done)) {
    const f = 1 - ax.life / 0.6,
      q = project(ax.source),
      size = 55 + f * 155;
    c.save();
    c.translate(
      q.x * (1 - f) + (640 + (ax.x - p.position) * 460) * f,
      315 - 108 * Math.sin(f * Math.PI),
    );
    c.rotate(f * 13);
    if (images.axe.naturalWidth) c.drawImage(images.axe, -size / 2, -size / 2, size, size);
    c.restore();
  }
  model(c, a);
  const gradient = c.createRadialGradient(640, 340, 230, 640, 340, 750);
  gradient.addColorStop(0, '#00000000');
  gradient.addColorStop(1, a.red ? '#ac1b12ce' : retreat ? '#1bafa699' : '#020607bb');
  c.fillStyle = gradient;
  c.fillRect(0, 0, 1280, 720);
  c.fillStyle = dark;
  c.fillRect(25, 22, 224, 43);
  text(
    c,
    stages[s.step] + '    /    ' + units.filter((e) => e.hp).length + ' 敌',
    40,
    50,
    white,
    18,
    'left',
  );
  text(c, 'TAB  操作与暂停', 1240, 50, white, 16, 'right');
  const range = units.filter((e) => e.hp).map((e) => Math.hypot(e.x - p.position, e.z - p.z));
  if (range.length) text(c, '最近  ' + Math.min(...range).toFixed(1) + ' m', 640, 44, white, 16);
  c.fillStyle = dark;
  c.fillRect(24, 627, 242, 73);
  text(
    c,
    '生命   ' + s.hp + '     药 ' + ((slot(s, 'green')?.n || 0) + (slot(s, 'med')?.n || 0)),
    42,
    657,
    white,
    18,
    'left',
  );
  bar(c, 42, 673, 206, 8, s.hp / 100, s.hp < 40 ? red : mint);
  const current = main === 'fist' ? '徒手' : upName(s, main);
  const reserve = (k) => slot(s, k)?.n || 0;
  const status =
    main === 'gun'
      ? s.mag + ' / ' + reserve('ammo') + ' 发'
      : main === 'bow'
        ? reserve('arrow') + ' 箭   耐久 ' + s.dur.bow
        : main === 'cross'
          ? (s.loaded ? (s.loaded === 'ap' ? '破甲' : '已装') : '空弩') +
            ' + ' +
            (reserve('ap') + reserve('bolt')) +
            '   耐久 ' +
            s.dur.cross
          : !a.hand
            ? '徒手'
            : '耐久 ' + s.dur.knife;
  c.fillStyle = dark;
  c.fillRect(937, 627, 318, 73);
  text(c, current, 956, 658, gold, 20, 'left');
  text(c, status, 1238, 658, white, 17, 'right');
  text(
    c,
    active.map((k) => weapons.indexOf(k) + 1 + ' ' + upName(s, k)).join('    '),
    1237,
    685,
    mint,
    15,
    'right',
  );
  if (a.msg) text(c, a.msg, 640, 576, gold, 21);
  const line = grab
    ? '被抓住 · 连按 F  ' + grab
    : a.exit
      ? '清场 · 返回整备  ' + Math.ceil(3 - a.exit)
      : retreat
        ? '撤退  ' + (5 - retreat).toFixed(1) + ' 秒'
        : a.canCounter
          ? '左键 · 反刺'
          : a.locked > t
            ? '踉跄'
            : a.guard >= 0
              ? '格挡中'
              : a.reload
                ? '装填中'
                : a.drawStart >= 0
                  ? t - a.drawStart >= a.full
                    ? '满弓 · 松开发射'
                    : '蓄力'
                  : a.partial
                    ? '保留半程装填'
                    : a.chase
                      ? '追击！'
                      : a.back
                        ? '想逃？'
                        : p.crouching
                          ? '蹲伏'
                          : '';
  if (line) {
    text(c, line, 640, 630, grab ? red : mint, 23);
    bar(
      c,
      520,
      645,
      240,
      5,
      grab
        ? 1 - grab / 5
        : retreat
          ? retreat / 5
          : a.exit
            ? a.exit / 3
            : a.reload
              ? 1 - a.reload / a.total
              : a.drawStart >= 0
                ? (t - a.drawStart) / a.full
                : 1,
      mint,
    );
  }
  text(
    c,
    main === 'knife' || (!a.hand && main === 'fist')
      ? '左键 攻击    空格 防御    E 蹲避    H 治疗'
      : '按住右键 举起    左键 ' + (main === 'bow' ? '蓄力松开' : '射击') + '    R 装填    V 快刀',
    640,
    689,
    white,
    16,
  );
  c.translate(mouse.x, mouse.y);
  const col = a.marker ? red : aim && raised >= 0 ? mint : white;
  const gap = a.marker ? 8 : aim ? 5 + 9 * Math.max(0, 1 - a.focus / a.focusTime) : 12;
  if (a.marker) c.rotate(Math.PI / 4);
  for (let i = 0; i < 4; i++) {
    path(
      c,
      [
        [gap, 0],
        [gap + 9, 0],
      ],
      '#171717',
      4,
    );
    path(
      c,
      [
        [gap, 0],
        [gap + 9, 0],
      ],
      col,
      2,
    );
    c.rotate(Math.PI / 2);
  }
  c.fillStyle = col;
  c.fillRect(-1.5, -1.5, 3, 3);
  c.restore();
  if (a.readyClock) {
    c.fillStyle = '#03090966';
    c.fillRect(0, 0, 1280, 720);
    text(c, '准备交战   /   ' + Math.ceil(a.readyClock), 640, 331, white, 34);
    text(c, 'WASD 移动    右键举起    空格防御    S 持续后退可撤离', 640, 374, mint, 19);
  }
}
