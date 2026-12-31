import assert from 'node:assert/strict';
import { fireMouse, lockMouse } from './corridor-controls.mjs';

// Start a regular extraction without inheriting a prologue loadout or any meta progress.
// Seed once when creating the context so subsequent reloads exercise the real save.
export function afterPrologueStorage(url) {
  return {
    cookies: [],
    origins: [{
      origin: new URL(url).origin,
      localStorage: [{ name: 'ruinalike_spectrum_prologue_v1', value: 'done' }],
    }],
  };
}

// Keep migration fixtures and the deliberate defeat out of the five-room run's record.
export async function checkMetaProfile(browser, url) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    storageState: afterPrologueStorage(url),
  });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const byId = (id) => page.getByTestId(id);
    const step = (ms) => page.evaluate(t => window.advanceTime(t), ms);
    const debug = () => page.evaluate(() => window.__fpsRunDebug());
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
    assert.equal(await byId('kit-departure').count(), 0);
    await click('run-start-combat');
    await byId('run-combat').waitFor();
    await page.waitForFunction(() => window.__fpsRunDebug().assetsReady);
    const first = await debug();
    const controls = byId('extraction-controls');
    const bowKey = first.combat.slots.indexOf('bow') + 1;
    assert.ok(bowKey > 0);
    assert.match(await controls.innerText(), new RegExp(bowKey + '\\s+简易木弓\\s+按住右键.*按住左键.*松开左键放箭'));
    const instructions = await controls.locator('.shortcut span').allInnerTexts();
    const openingBow = byId('opening-slot-' + bowKey);
    assert.equal(first.combat.activeWeaponId, 'simple_knife');
    await openingBow.click();
    assert.equal(await openingBow.getAttribute('aria-pressed'), 'true');
    const chosen = (await debug()).combat;
    assert.equal(chosen.activeWeaponId, 'bow');
    assert.equal(chosen.stats.shotsFired, 0);
    assert.equal(chosen.ammo.mag + chosen.ammo.reserve, 4);
    assert.equal(chosen.hp, first.combat.hp);
    await lockMouse(page);
    assert.equal(await controls.count(), 0);
    await page.keyboard.press('Tab');
    assert.deepEqual(await controls.locator('.shortcut span').allInnerTexts(), instructions);
    assert.equal(await openingBow.count(), 0);
    assert.equal(await byId('archery-guide').count(), 0);
    await page.locator('.fr-field-help summary').click();
    assert.ok(await page.locator('.fr-field-help').getByText(/移动鼠标转头/).isVisible());
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => !!window.__fpsVirtualLock.element);
    await page.evaluate(() => {
      for (let sec = 0; sec < 60 && !window.__fpsRunDebug().combat?.outcome; sec++) window.advanceTime(1000);
    });
    await byId('run-ended').waitFor({ timeout: 10000 });
    assert.match(await byId('run-ended').innerText(), /首次成功撤离后解锁/);
    assert.equal(await page.locator('.fr-meta-inline').count(), 0);
    const defeated = await debug();
    const hit = defeated.latestReport.report.reactionSide.injuries.at(-1);
    const review = await byId('run-injury-review').innerText();
    assert.ok(review.includes(hit.timeSec + ' 秒') && review.includes('−' + hit.dmg + ' HP'));
    assert.ok(review.includes(hit.note) && review.includes(hit.source.replace(/^E\d+\s+/, '')));
    assert.doesNotMatch(review, /E\d+\s/);
    assert.match(review, /下次试试/);
    assert.equal(await byId('run-restart').innerText(), '同种子重新整备');
    await click('run-restart');
    await byId('run-prep').waitFor();
    assert.equal(await byId('kit-open-stash').count(), 0);
    const retry = await debug();
    assert.equal(retry.seed, first.seed);
    assert.equal(retry.latestReport, null);
    assert.deepEqual(retry.record, defeated.record);
    assert.equal(await byId('run-injury-review').count(), 0);

    // Make the bow the first slot this time. Moving arrows is still a player decision.
    for (const id of ['craft_bow', 'craft_arrow', 'craft_simple_knife']) {
      await click('kit-recipes');
      await click('run-craft-' + id);
    }
    const storedItem = (id) => byId('storage-grid').locator(`[data-item="${id}"]`);
    for (const id of ['bow', 'simple_knife']) await storedItem(id).dblclick();
    assert.ok(await byId('run-start-combat').isEnabled());
    assert.match(await byId('kit-departure').innerText(), /木箭在主背包/);
    await byId('kit-departure').getByRole('button', { name: '定位弹药' }).click();
    assert.equal(await storedItem('arrow').count(), 1);
    await click('run-equip');
    assert.equal(await byId('kit-departure').count(), 0);
    await click('run-start-combat');
    assert.equal((await debug()).combat.slots[0], 'bow');
    assert.match(await controls.innerText(), /1\s+简易木弓/);
    await page.waitForFunction(() => window.__fpsRunDebug().assetsReady);
    await step(0);
    await lockMouse(page);
    const guide = byId('archery-guide');
    await step(40);
    assert.match(await guide.innerText(), /按住右键瞄准/);
    await page.mouse.down({ button: 'right' });
    // Pressing too soon is not a queued arrow. Recover by releasing and pressing again.
    await page.mouse.down();
    await step(550);
    assert.match(await guide.innerText(), /松开左键，再按住拉弓/);
    assert.equal((await debug()).combat.draw, 0);
    await page.mouse.up();
    await step(40);
    assert.equal((await debug()).combat.stats.shotsFired, 0);
    assert.match(await guide.innerText(), /按住左键拉弓/);
    for (let i = 0; i < 4; i++) {
      await page.mouse.down();
      await step(330);
      const progress = Math.floor((await debug()).combat.draw * 100);
      assert.ok(progress > 0 && progress < 100);
      assert.equal(await guide.getByRole('progressbar').getAttribute('aria-valuenow'), String(progress));
      await step(550);
      assert.match(await guide.innerText(), /满弓.*松开放箭/);
      await page.mouse.up();
      await step(500);
      assert.equal(await guide.count(), 0);
    }
    await page.mouse.up({ button: 'right' });
    const empty = (await debug()).combat;
    assert.equal(empty.ammo.mag + empty.ammo.reserve, 0);
    assert.equal(empty.stats.shotsFired, 4);
    await page.keyboard.press('Tab');
    assert.match(await controls.innerText(), /没有可用木箭.*V 切换空手/);
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => !!window.__fpsVirtualLock.element);
    await page.keyboard.press('KeyV');
    await step(40);
    const holstered = (await debug()).combat;
    assert.ok(holstered.fists && holstered.holstered);
    assert.equal(holstered.knifeSlashTimer, 0);
    await fireMouse(page);
    await step(140);
    const melee = (await debug()).combat;
    assert.ok(melee.knifeSlashTimer > 0);
    assert.equal(melee.stats.shotsFired, empty.stats.shotsFired);
    await step(600);
    await page.keyboard.press('KeyV');
    await step(40);
    const restored = (await debug()).combat;
    assert.equal(restored.activeWeaponId, empty.activeWeaponId);
    assert.equal(restored.durability, empty.durability);

    await page.evaluate(() => {
      for (let sec = 0; sec < 60 && !window.__fpsRunDebug().combat?.outcome; sec++) window.advanceTime(1000);
    });
    await byId('run-ended').waitFor({ timeout: 10000 });
    const record = (await debug()).record;
    await click('run-retry-starter');
    await byId('capture-mouse').waitFor();
    const fast = await debug();
    assert.equal(fast.seed, first.seed);
    assert.equal(fast.stageIndex, 0);
    assert.equal(fast.latestReport, null);
    assert.deepEqual(fast.record, record);
    assert.equal(fast.combat.mouseMode, 'idle');
    assert.equal(fast.combat.hp, first.combat.hp);
    assert.deepEqual(fast.combat.slots, first.combat.slots);
    assert.equal(fast.combat.activeWeaponId, first.combat.activeWeaponId);
    assert.equal(fast.combat.knifeSlashTimer, 0);
    await openingBow.click();
    const fresh = (await debug()).combat;
    assert.deepEqual(fresh.ammo, chosen.ammo);
    assert.equal(fresh.durability, chosen.durability);
    assert.equal(fresh.draw, 0);
    assert.equal(fresh.stats.shotsFired, 0);
    await page.keyboard.press('Tab');
    await click('spectrum-pause-exit');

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
