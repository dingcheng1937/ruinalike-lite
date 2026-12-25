import assert from 'node:assert/strict';
import { lockMouse, turnMouse } from './corridor-controls.mjs';

async function enter(page, url, height) {
  await page.goto(url + '?drill=ink&res=' + height);
  await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady, null, { timeout: 10000 });
  assert.deepEqual(await page.evaluate(() => window.__fpsRunDebug().resolution), [height * 16 / 9, height]);
  await lockMouse(page);
}

export async function checkInk(page, url) {
  await enter(page, url, 360);
  const step = ms => page.evaluate(dt => {
    window.advanceTime(dt);
    return window.__fpsRunDebug();
  }, ms);
  const first = await step(20);
  assert.equal(first.activePreset, 'melee');
  assert.equal(first.combat.enemies.length, 3);
  await page.keyboard.down('w');
  await page.mouse.down({ button: 'right' });
  await step(440);
  await page.keyboard.press('g');
  const mid = await step(300);
  assert.deepEqual(mid.resolution, [480, 270]);
  await page.keyboard.press('g');
  const low = await step(420);
  assert.deepEqual(low.resolution, [320, 180]);
  assert.ok(low.combat.meleeCharge.ready && low.combat.meleeCharge.progress > mid.combat.meleeCharge.progress);
  assert.ok(low.combat.movement.position.z > mid.combat.movement.position.z);
  await page.keyboard.up('w');
  await page.mouse.up({ button: 'right' });
  assert.ok((await step(210)).combat.stats.damageDealt > 0);
  await page.keyboard.press('t');
  await page.keyboard.down('Space');
  const reset = await step(50);
  assert.equal(reset.combat.stats.damageDealt, 0);
  assert.equal(reset.combat.movement.position.z, 0);
  assert.equal(reset.combat.tactical.guardHeld, true);
  await page.keyboard.up('Space');
  await page.keyboard.press('Tab');
  assert.equal((await step(30)).combat.mouseMode, 'idle');
  await page.keyboard.press('Tab');
  assert.equal((await step(30)).combat.mouseMode, 'locked');
  assert.equal((await step(25000)).combat.outcome, 'defeated');
  await lockMouse(page);
  assert.equal((await step(30)).combat.hp, first.combat.hp);
  await page.keyboard.press('Tab');
  await page.getByRole('button', { name: '退出', exact: true }).click();
  await page.getByTestId('spectrum-title').waitFor();
  assert.ok(!new URL(page.url()).searchParams.has('drill'));
}

// Optional live benchmark. Use a real RAF clock, never advanceTime or a paused test clock.
export async function measureInk(page, url, height) {
  await enter(page, url, height);
  await page.waitForTimeout(450);
  await page.keyboard.press('t');
  await page.evaluate(() => {
    window.inkFrames = [];
    requestAnimationFrame(function sample(t) {
      window.inkFrames.push(t);
      if (t - window.inkFrames[0] < 3000) requestAnimationFrame(sample);
    });
  });
  await page.keyboard.down('w');
  await page.mouse.down({ button: 'right' });
  await page.waitForTimeout(1120);
  await page.mouse.up({ button: 'right' });
  await page.keyboard.up('w');
  await page.keyboard.down('a');
  await turnMouse(page, 45);
  await page.waitForTimeout(540);
  await page.keyboard.up('a');
  await page.keyboard.down('d');
  await turnMouse(page, -45);
  await page.waitForTimeout(580);
  await page.keyboard.up('d');
  await page.keyboard.down('Space');
  await page.waitForFunction(() => window.inkFrames.at(-1) - window.inkFrames[0] >= 3000);
  await page.keyboard.up('Space');
  return page.evaluate(() => {
    const times = window.inkFrames;
    const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
    const percentile = p => +gaps[Math.ceil(gaps.length * p) - 1].toFixed(1);
    const state = window.__fpsRunDebug();
    return {
      resolution: state.resolution, damage: state.combat.stats.damageDealt,
      fps: +(gaps.length * 1000 / (times.at(-1) - times[0])).toFixed(1),
      p50: percentile(.5), p95: percentile(.95), over35: gaps.filter(dt => dt > 35).length,
      frames: gaps.length,
    };
  });
}
