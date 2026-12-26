import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { lockMouse, turnMouse } from './corridor-controls.mjs';

const production = process.argv.includes('--production');
const url = production ? 'http://127.0.0.1:5196/classic-combat.html'
  : process.env.CLASSIC_COMBAT_URL || 'http://127.0.0.1:5194/classic-combat.html';
const browser = await chromium.launch({ headless: true, channel: 'chromium' });
let server;
try {
  if (production) server = await preview({
    root: 'demos', preview: { host: '127.0.0.1', port: 5196, strictPort: true },
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  // Never ask Chromium to grab the desktop cursor, even during the fallback test.
  await page.addInitScript(() => {
    Element.prototype.requestPointerLock = async () => {
      document.dispatchEvent(new Event('pointerlockerror'));
      throw new DOMException('Simulated pointer lock denial', 'NotAllowedError');
    };
  });

  const key = page.keyboard;
  const state = () => page.evaluate(() => window.__classicCombat());
  const waitMode = mode => page.waitForFunction(m =>
    window.__classicFps?.().mode === m && Boolean(window.__classicCombat), mode);
  const waitZone = zone => page.waitForFunction(n => window.__classicFps().zone === n, zone);
  const reset = async () => {
    const weapon = (await state()).weapon;
    await key.press('r');
    await page.waitForFunction(() => {
      const c = window.__classicCombat();
      return !c.attacks && !c.damage && !c.hits && !c.projectiles && !c.outcome && !window.__classicFps().yaw;
    });
    assert.equal((await state()).weapon, weapon, 'reset preserves the selected weapon');
  };
  const equip = async weapon => {
    await key.press(String(weapon));
    await page.waitForFunction(n => {
      const c = window.__classicCombat();
      return c.weapon === n && c.ready;
    }, weapon);
  };
  const singleHit = async weapon => {
    await reset();
    await equip(weapon);
    await page.mouse.click(640, 360);
    if (weapon === 5) {
      await page.waitForFunction(() => {
        const c = window.__classicCombat();
        return c.projectiles > 0 && c.damage === 0;
      });
    }
    await page.waitForFunction(() => window.__classicCombat().damage > 0);
    const c = await state();
    assert.equal(c.attacks, 1, 'one trigger pull, weapon ' + weapon);
    assert.ok(c.hits > 0, 'registered hit, weapon ' + weapon);
  };

  await page.goto(url);
  await waitMode('idle');
  await lockMouse(page);
  await waitMode('locked');
  // Moving off the capture button can generate a real mousemove before reset.
  await page.mouse.move(640, 360);
  await waitZone(1);
  await singleHit(1);
  await reset();
  await equip(1);
  await turnMouse(page, 1500);
  await page.waitForFunction(() => Math.abs(window.__classicFps().yaw) > 179);
  await page.mouse.click(640, 360);
  await page.waitForFunction(() => {
    const c = window.__classicCombat();
    return c.attacks === 1 && c.ready;
  });
  assert.equal((await state()).damage, 0, 'backward swing cannot hit targets in front');

  await reset();
  await equip(2);
  await page.mouse.down();
  await page.waitForFunction(() => {
    const c = window.__classicCombat();
    return c.attacks >= 2 && c.hits >= 2 && c.damage > 0;
  });
  await key.press('Tab');
  await waitMode('paused');
  const paused = await state();
  await page.mouse.up();
  await lockMouse(page);
  await waitMode('locked');
  await key.down('d');
  await page.waitForFunction(() => window.__classicFps().x > .55);
  await key.up('d');
  assert.equal((await state()).attacks, paused.attacks, 'no held saw trigger after resume');
  await key.press('x');
  await waitZone(2);
  await page.mouse.move(640, 360);
  for (const weapon of [3, 4, 5]) await singleHit(weapon);

  await key.press('x');
  await waitZone(3);
  const initial = await state();
  assert.ok(initial.targets.length > 1);
  await page.waitForFunction(hp => window.__classicCombat().hp < hp, initial.hp, { timeout: 20000 });
  for (const reason of ['blur', 'unlock']) {
    if (reason === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    else await page.evaluate(() => window.__fpsVirtualLock.exit());
    await waitMode('paused');
    const frozen = await state();
    await key.press('w');
    assert.deepEqual(await state(), frozen, 'simulation frozen on ' + reason);
    await lockMouse(page);
    await waitMode('locked');
  }
  await reset();
  assert.equal((await state()).hp, initial.hp, 'reset restores health');
  await key.press('z');
  await waitZone(2);

  // The unlocked path keeps left click for combat and uses right drag to turn.
  await page.reload();
  await waitMode('idle');
  await page.getByTestId('capture-mouse').click();
  await waitMode('drag');
  await page.mouse.move(500, 360);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(700, 360, { steps: 4 });
  await page.mouse.up({ button: 'right' });
  await page.waitForFunction(() => window.__classicFps().yaw > 5);
  assert.equal((await state()).attacks, 0, 'right drag does not attack');
  await singleHit(1);
  assert.deepEqual(errors, []);
  console.log('classic-combat e2e passed: 5 weapons, miss, pause, counterattack, reset and drag');
} finally {
  await browser.close();
  await server?.close();
}
