import { chromium } from 'playwright';
import { lockMouse, fireMouse } from '../../../tests/e2e/corridor-controls.mjs';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
const browser = await chromium.launch({ args: ['--disable-webgl'] });
const dir = import.meta.dirname;
const url = 'http://127.0.0.1:5176/?drill=squad&kit=melee&room=wide_hall';
const rows = [],
  errors = [];
try {
  for (const slot of [1, 2, 3, 0]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (slot && m.type() === 'error') errors.push(m.text());
    });
    let blocked = false;
    if (!slot)
      await page.route('**/melee/fingers.webp*', (r) => {
        if (r.request().resourceType() !== 'image') return r.continue();
        blocked = true;
        return r.abort();
      });
    await page.addInitScript(() => {
      const proto = CanvasRenderingContext2D.prototype,
        orig = proto.drawImage;
      window.layers = [];
      proto.drawImage = function (img, ...args) {
        if (img.src?.includes('/melee/'))
          window.layers.push(img.src.split('/').pop().split('.')[0]);
        return orig.call(this, img, ...args);
      };
    });
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
    const step = (ms) =>
      page.evaluate((t) => {
        window.layers = [];
        window.advanceTime(t);
        return {
          layers: window.layers.slice(-3),
          combat: JSON.parse(window.render_game_to_text()).combat,
        };
      }, ms);
    await step(17);
    await lockMouse(page);
    if (slot) await page.keyboard.press(String(slot));
    async function shot(action, ms) {
      const { layers, combat: c } = await step(ms);
      if (slot) assert.deepEqual(layers, ['arm', ['', 'axe', 'pipe', 'knife'][slot], 'fingers']);
      else {
        assert.ok(blocked);
        assert.deepEqual(layers, []);
      }
      if (action === 'guard') assert.equal(c.tactical.guardHeld, true);
      if (action === 'charge') assert.equal(c.meleeCharge.power, 1);
      rows.push({
        slot,
        action,
        layers,
        weapon: c.activeWeaponId,
        charge: c.meleeCharge?.power,
        guard: c.tactical.guardHeld,
        wear: c.knife,
      });
      await page.screenshot({ path: dir + '/' + slot + '-' + action + '.png' });
    }
    await shot('idle', 17);
    if (slot) {
      await page.keyboard.down('Space');
      await shot('guard', 120);
      await page.keyboard.up('Space');
      await step(220);
      await page.mouse.down({ button: 'right' });
      await shot('charge', 850);
      await page.mouse.up({ button: 'right' });
      await shot('heavy', 160);
      await step(1100);
      await fireMouse(page);
      await shot('light', 95);
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  await writeFile(dir + '/poses.json', JSON.stringify(rows, null, 2));
  console.log('OK', rows.length, 'states, fallback included');
} finally {
  await browser.close();
}
