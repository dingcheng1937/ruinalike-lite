// Start pnpm dev:spectrum first. This captures the game canvas, without DOM overlays or audio.
// n is the zero-based video frame. ms resets for each take. sim is the in-game clock.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { lockMouse, aimAt, turnMouse, fireMouse } from '../../tests/e2e/corridor-controls.mjs';

const root = new URL('../../artifacts/reports/sector04-anatomy/', import.meta.url);
const takes = [];
await mkdir(root, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium' });
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  p.setDefaultTimeout(12000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const key = (k) => p.keyboard.press(k),
    down = (k) => p.keyboard.down(k),
    up = (k) => p.keyboard.up(k);
  const fire = () => fireMouse(p),
    ads = () => p.mouse.down({ button: 'right' }),
    drop = () => p.mouse.up({ button: 'right' });
  const enter = async (params) => {
    await p.goto('http://127.0.0.1:5176/?drill=sector04&foe=anatomy' + params);
    await p.getByTestId('capture-mouse').waitFor();
    await p.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
    await p.evaluate(() => window.advanceTime(0, 20));
    await lockMouse(p);
    await p.evaluate(() => window.advanceTime(60, 20));
    await key('t');
  };

  const record = async (name, groups) => {
    const destination = new URL(name + '.mp4', root);
    const temporary = new URL(name + '.partial.mp4', root);
    const video = spawn(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'image2pipe',
        '-vcodec',
        'mjpeg',
        '-framerate',
        '50',
        '-i',
        'pipe:0',
        '-an',
        '-c:v',
        'libx264',
        '-threads',
        '4',
        '-pix_fmt',
        'yuv420p',
        '-preset',
        'fast',
        '-crf',
        '16',
        '-movflags',
        '+faststart',
        fileURLToPath(temporary),
      ],
      { windowsHide: true, stdio: ['pipe', 'ignore', 'inherit'] },
    );
    const closed = once(video, 'close').catch((e) => {
      errors.push(e.message);
      return [-1];
    });
    video.stdin.on('error', (e) => errors.push(e.message));
    const rows = [];
    try {
      for (const { params = '', id, start = 0, span, send } of groups) {
        await enter(params);
        if (start) await p.evaluate((ms) => window.advanceTime(ms, 40), start);
        for (let i = 0; i < span; i += 20) {
          if (errors.length) throw new Error(errors.join('\n'));
          const ms = start + i;
          if (send[ms]) await send[ms]();
          const [data, info] = await p.evaluate(() => {
            window.advanceTime(20, 20);
            const s = window.__fpsRunDebug(),
              c = s.combat,
              e = c.enemies.find((x) => x.uid === 'E1'),
              q = c.enemies.find((x) => x.uid === 'E2');
            return [
              document.querySelector('.fr-fps-canvas').toDataURL('image/jpeg', 0.948),
              [
                c.clock.simTimeMs,
                c.hp,
                Math.round(c.stamina),
                c.knife,
                c.ammo?.mag,
                c.ammo?.reserve,
                s.handPose,
                c.action.phase,
                c.interaction?.kind,
                c.interaction?.ms,
                c.kickReady,
                s.tacticalFocusActive,
                s.focusTarget?.part,
                s.focusTarget?.aligned,
                e?.hp,
                e?.pose,
                e?.stance,
                e?.chargeMs,
                e?.downMs,
                e?.proneMs,
                e?.recentHitPart,
                q?.hp,
                q?.chargeMs,
                q?.recentHitPart,
                c.stats.parries,
                c.stats.interrupts,
                c.meleeWarning,
                c.impact?.kind,
                c.impact?.timer,
                c.cover[0]?.[1],
                c.incomingAxes,
                Math.round(s.tacticalFocus),
                e ? Math.hypot(e.distance, (e.lanePosition ?? 0) - c.movement.position.x) : null,
                s.visorHud?.stabReady,
              ],
            ];
          });
          const jpg = Buffer.from(data.split(',')[1], 'base64');
          if (jpg.length < 5000) throw new Error('Missing canvas frame');
          if (!video.stdin.write(jpg)) await once(video.stdin, 'drain');
          rows.push([rows.length, id, ms + 20, ...info]);
        }
      }
    } finally {
      video.stdin.end();
      await closed;
    }
    const [rc] = await closed;
    if (rc !== 0 || errors.length) throw new Error('Failed to record ' + name + ' ' + errors.join('\n'));
    const keys =
      'n,case,ms,sim,hp,stamina,knife,mag,reserve,hand,action,interact,elapsed,canKick,focus,part,aligned,enemyHP,pose,stance,charge,down,prone,hit,targetHP,wind2,hit2,parry,interrupted,reason,impact,remaining,crate,axes,focusPoints,range,stabReady';
    const csv = (field) =>
      typeof field === 'string' && /[,"\r\n]/.test(field)
        ? '"' + field.replaceAll('"', '""') + '"'
        : field;
    await rename(temporary, destination);
    await writeFile(
      new URL(name + '.csv', root),
      [keys, ...rows.map((r) => r.map(csv).join(','))].join('\n'),
    );
    takes.push({ name, keys, rows });
    console.log(name, rows.length, 'frames', rows.length / 50, 'seconds');
  };

  const focus = (k) => async () => {
      await down('x');
      await key(k);
    },
    letgo = async () => {
      await up('x');
      await drop();
    };
  const runShot = (k) => ({ 3000: ads, 4060: focus(k), 4500: fire, 4540: letgo });
  const legFinish = {
    id: 'knee',
    params: '&stance=24',
    span: 9400,
    send: {
      ...runShot('4'),
      4760: () => key('f'),
      5320: () => down('w'),
      6420: () => up('w'),
      6460: () => key('f'),
      7340: () => key('r'),
    },
  };
  const interventions = [
    {
      id: 'wrist',
      params: '&hints=0',
      start: 2600,
      span: 2600,
      send: { ...runShot('2'), 4840: () => key('r') },
    },
    { id: 'leg', params: '&hints=0', start: 2600, span: 2800, send: runShot('4') },
    {
      id: 'kneel',
      params: '&stance=24&hints=0',
      start: 2600,
      span: 3000,
      send: { ...runShot('4'), 4820: () => key('f') },
    },
    {
      id: 'denied',
      params: '&stance=24',
      start: 400,
      span: 2400,
      send: { 400: ads, 1240: focus('4'), 1680: fire, 1720: letgo, 1940: () => key('f') },
    },
  ];
  const defense = [
    {
      id: 'guard',
      params: '&hints=0',
      start: 2800,
      span: 2500,
      send: { 3780: () => down('Space'), 4860: () => up('Space') },
    },
    {
      id: 'late',
      params: '&hints=0',
      start: 2800,
      span: 2500,
      send: { 4660: () => down('Space'), 4860: () => up('Space') },
    },
    {
      id: 'parry',
      params: '&hints=0',
      start: 2800,
      span: 2900,
      send: { 4440: () => down('Space'), 4480: () => up('Space'), 4900: () => key('f') },
    },
    {
      id: 'box',
      start: 0,
      span: 2840,
      send: {
        0: () => down('a'),
        800: async () => {
          await up('a');
          await down('w');
        },
        1320: async () => {
          await up('w');
          await turnMouse(p, -230, 217);
        },
        1580: () => key('v'),
        2060: ads,
        2640: fire,
        2700: drop,
      },
    },
  ];
  const pressure = {
    id: 'pair',
    params: '&pressure=1&rig=disrupt_core',
    span: 9160,
    send: {
      4020: focus('2'),
      4860: fire,
      4920: () => up('x'),
      6760: ads,
      6960: async () =>
        await aimAt(p, await p.evaluate(() => window.__fpsRunDebug().combat.partPoint('E2', 'hand'))),
      6980: async () =>
        await aimAt(p, await p.evaluate(() => window.__fpsRunDebug().combat.partPoint('E2', 'hand'))),
      7100: focus('2'),
      7580: fire,
      7640: letgo,
      8340: () => key('q'),
    },
  };
  const exposed = {
    id: 'exposed',
    params: '&stance=24&pressure=1',
    span: 9820,
    send: {
      ...runShot('4'),
      4760: () => key('f'),
      5320: () => down('w'),
      6420: () => up('w'),
      8220: () => key('f'),
    },
  };
  const targetChest = async () => {
    await aimAt(p, await p.evaluate(() => window.__fpsRunDebug().combat.partPoint('E1', 'body')));
  };
  const reach = {
    id: 'reach',
    span: 8520,
    send: {
      1200: targetChest, 1220: targetChest, 1320: () => key('v'),
      1920: () => down('w'), 2420: () => up('w'),
      2460: targetChest, 2480: targetChest, 2600: () => key('v'),
      3220: targetChest, 3240: targetChest, 3340: () => key('v'),
      3880: () => down('w'), 4200: () => up('w'),
      4240: targetChest, 4260: targetChest, 4380: () => key('v'),
      5200: () => key('q'), 5420: () => down('Space'), 6400: () => up('Space'), 7000: () => key('v'),
    },
  };
  await record('01-knee-kick', [legFinish]);
  await record('02-interrupt', interventions);
  await record('03-defense', defense);
  await record('04-dual', [pressure]);
  await record('05-exposed', [exposed]);
  await record('06-stab', [reach]);
  // Inline the observations so review.html works offline without file URL requests for CSV.
  const template = await readFile(new URL('./sector04-review.html', import.meta.url), 'utf8');
  const data = JSON.stringify(takes).replaceAll('<', '\\u003c');
  await writeFile(new URL('review.html', root), template.replace('<!--takes-->', () => data));
} finally {
  await browser.close();
}
