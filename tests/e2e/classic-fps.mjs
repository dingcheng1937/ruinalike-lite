import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { lockMouse, turnMouse } from './corridor-controls.mjs';

const production = process.argv.includes('--production');
const url = production ? 'http://127.0.0.1:5195/classic-fps.html'
  : process.env.CLASSIC_FPS_URL || 'http://127.0.0.1:5194/classic-fps.html';
// Use full headless Chromium. The smaller Windows headless shell can disable WebGL.
const browser = await chromium.launch({ headless: true, channel: 'chromium' });
let server;
try {
  if (production) server = await preview({
    root: 'demos', preview: { host: '127.0.0.1', port: 5195, strictPort: true },
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  // Even the fallback check must never request native pointer lock.
  await page.addInitScript(() => {
    Element.prototype.requestPointerLock = async () => {
      document.dispatchEvent(new Event('pointerlockerror'));
      throw new DOMException('Simulated pointer lock denial', 'NotAllowedError');
    };
  });

  const key = page.keyboard;
  const snapshot = () => page.evaluate(() => window.__classicFps());
  const waitMode = mode => page.waitForFunction(m => window.__classicFps?.().mode === m, mode);
  const reset = async () => {
    await key.press('r');
    await page.waitForFunction(() => {
      const p = window.__classicFps();
      return p.x === 0 && p.yaw === 0 && p.speed === 0;
    });
  };
  const nextFrames = () => page.evaluate(async () => {
    for (let i = 0; i < 3; i++) await new Promise(resolve => requestAnimationFrame(resolve));
  });

  await page.goto(url);
  await waitMode('idle');
  await lockMouse(page);
  await waitMode('locked');
  for (const zone of [2, 3, 4, 5, 1]) {
    await key.press(String(zone));
    await page.waitForFunction(n => window.__classicFps().zone === n, zone);
    const start = await snapshot();
    assert.equal(start.mode, 'locked');
    assert.equal(start.speed, 0);
    if (zone === 4) assert.equal(start.distance, 2);
    await turnMouse(page, 1000);
    await page.waitForFunction(() => Math.abs(window.__classicFps().yaw - 120) < 0.01);
    await reset();
    assert.equal((await snapshot()).z, start.z);
  }

  // Compare two samples at steady speed so the key-down order and frame rate do not matter.
  await key.down('w');
  await key.down('d');
  await page.waitForFunction(() => window.__classicFps().x > 0.25);
  const a = await snapshot();
  await page.waitForFunction(x => window.__classicFps().x > x + 0.25, a.x);
  const b = await snapshot();
  assert.ok(Math.abs(b.speed - 2.25) < 0.01, 'diagonal speed');
  assert.ok(Math.abs((b.x - a.x) - (b.z - a.z)) < 0.02, 'diagonal direction');
  await key.up('w');
  await key.up('d');
  await reset();

  await turnMouse(page, 1000);
  await page.waitForFunction(() => window.__classicFps().yaw > 90);
  const turn = await snapshot();
  await key.down('w');
  await page.waitForFunction(z => {
    const p = window.__classicFps();
    return p.x > 0.1 && p.z < z - 0.05;
  }, turn.z);
  await key.up('w');
  await turnMouse(page, 2000);
  await page.waitForFunction(() => {
    const yaw = window.__classicFps().yaw;
    return Math.abs(yaw - 360 * Math.round(yaw / 360)) < 0.01;
  });

  for (const action of ['unlock', 'blur', 'Tab']) {
    await reset();
    await key.down('w');
    await page.waitForFunction(() => window.__classicFps().speed > 1);
    if (action === 'unlock') await page.evaluate(() => window.__fpsVirtualLock.exit());
    else if (action === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    else await key.press('Tab');
    await waitMode('paused');
    assert.equal(await page.evaluate(() => window.__fpsVirtualLock.element), null);
    const paused = await snapshot();
    await key.up('w');
    await lockMouse(page);
    await waitMode('locked');
    await nextFrames();
    const resumed = await snapshot();
    assert.equal(resumed.speed, 0, action);
    assert.equal(resumed.z, paused.z, action);
  }

  // Reload to drop the virtual lock and exercise the unlocked drag path.
  await page.reload();
  await waitMode('idle');
  await page.getByTestId('capture-mouse').click();
  await waitMode('drag');
  await page.mouse.move(500, 360);
  await page.mouse.down();
  await page.mouse.move(700, 360, { steps: 4 });
  await page.mouse.up();
  await page.waitForFunction(() => window.__classicFps().yaw > 5);
  const drag = await snapshot();
  await page.mouse.move(400, 360);
  await nextFrames();
  assert.equal((await snapshot()).yaw, drag.yaw, 'moving the released mouse must not turn the camera');
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(name, ...rest) {
      return name.startsWith('webgl') ? null : original.call(this, name, ...rest);
    };
  });
  await page.reload();
  await page.locator('#graphics').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#graphics input').inputValue(), url);
  assert.deepEqual(errors, []);
  console.log('classic-fps e2e passed: 5 zones, reset, diagonal, 360° turn, pause, blur, unlock, drag and WebGL fallback');
} finally {
  await browser.close();
  await server?.close();
}
