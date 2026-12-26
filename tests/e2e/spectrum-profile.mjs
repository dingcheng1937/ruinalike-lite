import assert from 'node:assert/strict';
import { lockMouse } from './corridor-controls.mjs';

// Keep migration fixtures and the deliberate defeat out of the five-room run's record.
export async function checkMetaProfile(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const byId = (id) => page.getByTestId(id);
    const click = (id) => byId(id).click({ timeout: 5000 });
    const metaKey = 'ruinalike_spectrum_meta_v2';
    const stored = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), metaKey);
    const loadLegacy = async (profile) => {
      await page.evaluate(([key, value]) => localStorage.setItem(key, JSON.stringify(value)), [metaKey, profile]);
      await page.reload();
      await byId('spectrum-title').waitFor();
    };
    const start = async () => {
      await click('spectrum-start-run');
      await byId('run-prep').waitFor();
    };

    await page.goto(url);
    assert.match(await byId('spectrum-meta-locked').innerText(), /首次成功撤离/);
    assert.equal(await byId('spectrum-open-meta').count(), 0);
    await start();
    const { unlocked, ...legacy } = await page.evaluate(() => window.__fpsRunDebug().meta);
    assert.equal(unlocked, false);
    assert.equal(await byId('kit-open-stash').count(), 0);
    await click('run-quick-starter');
    await click('run-start-combat');
    await byId('run-combat').waitFor();
    await page.waitForFunction(() => window.__fpsRunDebug().assetsReady);
    await lockMouse(page);
    await page.evaluate(() => window.advanceTime(60000));
    await byId('run-ended').waitFor({ timeout: 10000 });
    assert.match(await byId('run-ended').innerText(), /首次成功撤离后解锁/);
    assert.equal(await page.locator('.fr-meta-inline').count(), 0);
    await click('run-restart');
    await byId('run-prep').waitFor();
    assert.equal(await byId('kit-open-stash').count(), 0);
    await click('spectrum-exit-title');

    // A v2 save can be the untouched result of a defeat. A returned item has a new UID.
    await loadLegacy(legacy);
    assert.equal(await byId('spectrum-open-meta').count(), 0);
    assert.equal((await stored()).unlocked, false);
    const spray = legacy.stash.find((entry) => entry.id === 'spray');
    spray.stashUid = 'stash_old_return';
    await loadLegacy(legacy);
    assert.deepEqual(await stored(), { ...legacy, unlocked: true });
    await click('spectrum-open-meta');
    await byId('spectrum-meta-modal').waitFor();
    await page.getByRole('button', { name: '关闭' }).click();

    await click('title-mode-classic');
    await click('title-preset-precision_exec');
    await start();
    await page.locator('[data-item="m870_shotgun"]').click();
    assert.equal(await byId('kit-open-stash').count(), 0);
    assert.equal(await byId('kit-stow-stash').count(), 0);
    await click('spectrum-exit-title');
    await click('title-mode-extraction');
    await start();
    await page.locator('[data-item="green_herb"]').click();
    assert.ok(await byId('kit-stow-stash').isDisabled());
    await click('kit-open-stash');
    await click('stash-take-spray');
    assert.equal(await byId('stash-take-spray').count(), 0);
    assert.equal(await page.evaluate(() => window.__fpsRunDebug().meta.stash.length), legacy.stash.length - 1);
    assert.equal((await stored()).stash.length, legacy.stash.length);
    await page.reload();
    await byId('spectrum-title').waitFor();
    await start();
    await click('kit-open-stash');
    await click('stash-take-spray');
    await page.locator('.panel .close').click();
    const inBag = page.locator('[data-item="spray"]');
    await inBag.click();
    await click('run-equip');
    await byId('grid-case-canvas').locator('[data-item="spray"]').click();
    await click('kit-stow-stash');
    await page.keyboard.press('Control+z');
    assert.equal(await inBag.count(), 0, 'undo must not restore a returned item');
    await page.reload();
    await byId('spectrum-title').waitFor();
    const returned = await stored();
    assert.equal(returned.extractions, 0);
    assert.equal(returned.supplyPoints, legacy.supplyPoints);
    assert.equal(returned.stash.length, legacy.stash.length);
    assert.equal(returned.stash.find((item) => item.id === spray.id).value, spray.value);
    await click('spectrum-open-meta');
    await click('title-sell-spray');
    await page.reload();
    await byId('spectrum-title').waitFor();
    const sold = await stored();
    assert.equal(sold.supplyPoints, legacy.supplyPoints + spray.value);
    assert.equal(sold.stash.length, legacy.stash.length - 1);
    assert.equal(sold.unlocked, true);
    await start();
    await click('kit-open-stash');
    await click('stash-take-cryo_catalyst');
    await page.locator('.panel .close').click();
    await click('spectrum-exit-title');
    assert.deepEqual(await stored(), sold);
    await start();
    await click('kit-open-stash');
    await click('stash-take-cryo_catalyst');
    await page.locator('.panel .close').click();
    await click('run-quick-starter');
    await click('run-start-combat');
    await byId('run-combat').waitFor();
    assert.equal((await stored()).stash.length, 0);
    await page.reload();
    assert.equal((await stored()).stash.length, 0);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
