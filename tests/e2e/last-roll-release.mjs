// Black-box release playthrough for active semi-realtime belt combat (no test hooks).
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const [url, route = 'evac', width = '1280'] = process.argv.slice(2);
if (route !== 'evac' && route !== 'loss') {
  throw new Error(`Unsupported release route: ${route} (expected "evac" or "loss")`);
}

const dir = process.env.RUINALIKE_SHOTS ?? 'dist/shots';
fs.mkdirSync(dir, { recursive: true });
const browser = await chromium.launch();
const p = await browser.newPage({
  viewport: { width: +width, height: +width === 900 ? 600 : (+width * 9) / 16 },
  reducedMotion: 'reduce',
});
p.setDefaultTimeout(4500);
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
p.on('response', (r) => {
  if (r.status() >= 400) errors.push(r.url());
});

const id = (name) => p.getByTestId(name);
const click = (name) => id(name).click();
const wait = (ms) => p.waitForTimeout(ms);
const shot = (name) => p.screenshot({ path: `${dir}/${route}-${name}.png` });

async function settle() {
  await wait(160);
  for (let i = 0; i < 10; i++) {
    const button = p
      .locator('[data-testid=acquire-confirm-btn]:visible, [data-testid=narrative-beat-continue]:visible')
      .first();
    if (!(await button.isVisible())) break;
    await button.click();
    await wait(100);
  }
}

async function exitSpot(name) {
  if (!(await id('iso-scene-stage').isVisible())) await click('map-enter-scene-btn');
  await click('iso-scene-pin-lr_exit_' + name);
  await settle();
}

async function travel(room, viaExit) {
  console.log('travel', room);
  if (viaExit) {
    await exitSpot(viaExit);
  } else if (await id('iso-scene-stage').isVisible()) {
    await click('iso-scene-open-map');
  }
  await id('iso-scene-stage').waitFor({ state: 'hidden' });
  if (room === 'reception') {
    assert.equal(await p.locator('.iso-pin').count(), 2);
    await id('cinematic-title-card').waitFor({ state: 'hidden' });
    await shot('fog');
    const reception = id('iso-pin-reception');
    const before = await reception.boundingBox();
    await p.mouse.move(65, 100);
    await p.mouse.down();
    await p.mouse.move(105, 105);
    await p.mouse.up();
    await wait(90);
    assert.ok((await reception.boundingBox()).x > before.x + 30);
  }
  await click('iso-pin-' + room);
  await settle();
}

async function spot(name) {
  if (!(await id('iso-scene-stage').isVisible())) await click('map-enter-scene-btn');
  await click('iso-scene-pin-lr_spot_' + name);
  await settle();
}

const hud = p.locator('.hud-shell');

try {
  await p.goto(url);
  await id('btn-start-game').waitFor();
  assert.ok(
    await p.evaluate(
      () => !window.__ruinalikeLite && !window.__depthCombatActive && !window.render_game_to_text,
    ),
  );
  await click('btn-start-game');
  await settle();
  await id('cinematic-title-card').waitFor({ state: 'hidden' });
  await shot('exit');
  await travel('reception', 'hall_west');
  await id('iso-scene-pin-lr_spot_rec_spray').waitFor();
  if (route !== 'loss') await spot('rec_spray');
  await travel('south', 'rec_south');
  await travel('ops', 'south_ops');
  await spot('ops_window');
  await travel('entry');
  await hud.waitFor();

  if (route === 'evac') {
    await p.keyboard.down('s');
    await id('track-report').waitFor({ timeout: 20000 });
    await p.keyboard.up('s');
    await shot('retreat');
    assert.match(await id('track-report').innerText(), /脱离战斗/);
    await click('track-close');
    await settle();
    assert.equal(await hud.isVisible(), false);
    const stage = await id('iso-scene-stage').isVisible();
    const mapBtn = await id('map-enter-scene-btn').isVisible();
    assert.ok(stage || mapBtn, 'exploration must resume after evac confirm');
    await shot('after-evac');
  } else if (route === 'loss') {
    await id('track-report').waitFor({ timeout: 90000 });
    assert.match(await id('track-report').innerText(), /重伤倒地/);
    await click('track-close');
    await id('run-ending').waitFor();
    await shot('defeat');
    await click('ending-load');
    await click('load-slot-auto');
    await settle();
    await travel('entry');
    await hud.waitFor();
    await id('track-report').waitFor({ timeout: 90000 });
    await click('track-close');
    await id('run-ending').waitFor();
    await click('ending-restart');
    await id('iso-scene-pin-lr_spot_hall_desk').waitFor();
  }

  assert.deepEqual(errors, []);
  console.log('PASS', route, width);
} catch (e) {
  await shot('error');
  console.error(errors);
  throw e;
} finally {
  await browser.close();
}
