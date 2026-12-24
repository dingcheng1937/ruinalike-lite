import { lockMouse, fireMouse } from './corridor-controls.mjs';
// Run after pnpm build:spectrum. Exercise public controls only, in a fresh context.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';

const server = await preview({
  configFile: 'apps/spectrum-breach/vite.config.ts',
  preview: { host: '127.0.0.1', port: 0, open: false },
});
let browser;
try {
  browser = await chromium.launch({ args: ['--disable-webgl'] });
  const page = await browser.newPage({ viewport: { width: 1100, height: 660 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const url = server.resolvedUrls.local[0];
  const open = (query) => page.goto(url + query, { waitUntil: 'networkidle' });
  const ready = () => page.waitForFunction(() => window.__fpsRunDebug().assetsReady);
  const click = (id) => page.getByTestId(id).click({ timeout: 5000 });
  const step = (ms) =>
    page.evaluate((t) => {
      if (t) window.advanceTime(t);
      return window.__fpsRunDebug();
    }, ms);
  const press = (key) => page.keyboard.press(key);
  for (const reduced of [false, true]) {
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await open('?drill=melee&kit=melee&room=wide_hall');
    await ready();
    await step(16);
    await lockMouse(page);
    await press('3');
    await page.keyboard.down('w');
    for (let i = 0; i < 16; i++) {
      if ((await step(60)).combat.enemies[0].distance <= 1.86) break;
    }
    await page.keyboard.up('w');
    await press('v');
    const hit = (await step(0)).combat;
    assert.equal(hit.knife, 58);
    assert.equal(hit.meleeStopMs, reduced ? 0 : 50);
    assert.equal(hit.reacting.length, reduced ? 0 : 1);
    if (!reduced) await press('v');
    const feedback = (await step(16)).combat;
    assert.equal(feedback.buffered, reduced ? undefined : 'light');
    assert.equal(feedback.trauma > 0, !reduced);
    assert.equal(feedback.camera.shakeX, 0);
    assert.equal(feedback.camera.shakeY, 0);
    const follow = (await step(55)).combat;
    assert.equal(follow.knife, reduced ? 58 : 56);
    assert.equal(follow.buffered, undefined);
    await page.keyboard.down('Space');
    const guard = (await step(16)).combat;
    assert.equal(guard.knifeSlashTimer, 0);
    assert.ok(guard.tactical.guardHeld);
    await page.keyboard.up('Space');
    await press('2');
    await page.mouse.down({ button: 'right' });
    await page.keyboard.down('w');
    await step(360);
    await page.keyboard.up('w');
    const charging = (await step(0)).combat;
    assert.ok(charging.meleeCharge.ready);
    await page.mouse.up({ button: 'right' });
    const smash = (await step(0)).combat;
    assert.equal(smash.knife, 56);
    assert.equal(smash.stamina, charging.stamina - charging.meleeCharge.cost);
    assert.equal(smash.meleeCharge, undefined);
    assert.equal(smash.meleeStopMs, reduced ? 0 : 100);
  }
  await open('?drill=squad&kit=melee&room=wide_hall');
  await ready();
  await step(16);
  await lockMouse(page);
  const right = { button: 'right' };
  await page.mouse.down(right);
  await step(150);
  await page.mouse.up(right);
  assert.equal((await step(0)).combat.stamina, 100);
  await page.mouse.down(right);
  await step(850);
  assert.equal((await step(0)).combat.meleeCharge.cost, 36);
  assert.ok(await page.getByTestId('melee-charge').isVisible());
  await page.keyboard.down('Space');
  await page.mouse.up(right);
  await page.keyboard.up('Space');
  assert.equal((await step(16)).combat.stamina, 100);
  assert.ok(!(await page.getByTestId('melee-charge').isVisible()));
  await page.mouse.down(right);
  await step(300);
  await press('3');
  await page.mouse.up(right);
  assert.equal((await step(0)).combat.stamina, 100);
  await page.keyboard.down('v');
  assert.equal((await step(0)).combat.stamina, 88);
  await step(400);
  await page.keyboard.up('v');
  assert.ok((await step(0)).combat.stamina >= 91);
  await page.mouse.down(right);
  await step(400);
  await press('Tab');
  await page.mouse.up(right);
  assert.equal((await step(0)).combat.meleeCharge, undefined);
  await open('?drill=melee&kit=melee&room=wide_hall');
  await ready();
  await step(16);
  await lockMouse(page);
  await page.mouse.down(right);
  await step(850);
  await page.evaluate(() => window.__fpsVirtualLock.exit());
  await page.mouse.up(right);
  const lost = (await step(16)).combat;
  assert.equal(lost.stamina, 100);
  assert.equal(lost.meleeCharge, undefined);
  await lockMouse(page);
  await press('3');
  await page.mouse.down(right);
  await step(850);
  await page.mouse.up(right);
  assert.equal((await step(0)).combat.stamina, 64);
  await step(110);
  for (let i = 0; i < 5; i++) {
    await press('v');
    await step(65);
  }
  const low = (await step(16)).combat;
  assert.ok(low.stamina >= 5 && low.stamina < 12);
  assert.match(await page.getByTestId('melee-hud').innerText(), /仅可精防/);
  await press('v');
  assert.match((await step(16)).combat.meleeWarning, /体力不足/);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open('?kit=melee');
  assert.equal((await step(0)).activePreset, 'melee');
  const battles = [];
  for (let stage = 0; stage < 3; stage++) {
    await click('run-start-combat');
    await ready();
    await lockMouse(page);
    let state = await step(20);
    await page.keyboard.down('w');
    for (let i = 0; i < 80 && state.combat && !state.combat.outcome; i++) {
      const c = state.combat;
      if (c.grabbed) for (let k = 0; k < 5; k++) await press('f');
      if (!c.tactical.moving) await page.keyboard.down('w');
      if (c.knife < 3) await press(c.activeWeaponId === 'hand_axe' ? '2' : '3');
      await fireMouse(page);
      state = await step(450);
    }
    await page.keyboard.up('w');
    assert.equal(state.combat?.outcome, 'victory');
    assert.equal(state.combat.stats.shotsFired, 0);
    battles.push([state.combat.activeWeaponId, state.hp, state.combat.knife]);
    if (stage === 2) break;
    await click('run-to-draft');
    await click('run-draft-skip');
    await click('run-route-0');
  }
  await page.getByTestId('run-ended').waitFor({ timeout: 5000 });
  const end = await step(0);
  assert.equal(end.outcome, 'victory');
  assert.equal(end.stagesCleared, 3);
  assert.deepEqual(errors, []);
  console.log('PASS melee', end.seed, battles);
} finally {
  await browser?.close();
  await server.close();
}
