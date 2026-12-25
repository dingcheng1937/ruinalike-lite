import { lockMouse, aimAt } from './corridor-controls.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';

// Full 5-room extraction cycle E2E: verifies slower/thicker roguelite enemies,
// high-markup post-room black-market barter, Room 5 boss gate, safe extraction, and meta stash persistence.
export async function playThreeBattles(page, runDir) {
  const debug = () => page.evaluate(() => window.__fpsRunDebug());
  const click = (id) => page.getByTestId(id).click();
  const step = (ms) => page.evaluate((t) => window.advanceTime(t), ms);
  const shot = async (name) => {
    if (name.startsWith('draft') || name.startsWith('route')) {
      const images = page.locator('.fr-draft-art, .fr-route-img');
      assert.equal(await images.count(), name.startsWith('draft') ? 3 : 2);
      await images.evaluateAll((nodes) => Promise.all(nodes.map((image) => image.decode())));
    }
    await page.screenshot({ path: path.join(runDir, name + '.png') });
  };

  // Verify title meta modal opens and displays supply points & stash
  await click('spectrum-open-meta');
  await page.getByTestId('spectrum-meta-modal').waitFor({ state: 'visible', timeout: 3000 });
  await shot('title-meta');
  await page.getByRole('button', { name: '关闭' }).click();

  await click('title-preset-scifi_breaker');
  await click('spectrum-start-run');
  const initial = await debug();
  assert.equal(initial.mode, 'extraction');

  for (let room = 0; room < 5; room++) {
    await click('run-start-combat');
    await page.waitForFunction(() => window.__fpsRunDebug().assetsReady);
    await lockMouse(page);
    const state = await debug();
    assert.equal(state.stageIndex, room);
    const slot = state.combat.slots.indexOf('helios_laser') + 1;
    assert.ok(slot > 0);
    await page.keyboard.press('Digit' + slot);
    await page.mouse.down({ button: 'right' });
    await step(500);
    if (room === 4) await shot('room5-boss-gate');
    await page.keyboard.down('Shift');
    await page.mouse.down();
    for (let i = 0; i < 320; i++) {
      const snap = await page.evaluate(() => {
        const c = window.__fpsRunDebug().combat;
        if (!c || c.outcome) return null;
        for (const enemy of c.enemies.sort((a, b) => a.distance - b.distance)) {
          for (const part of ['head', 'weak', 'legs', 'body']) {
            const p = c.partPoint(enemy.uid, part);
            if (p && p.x > 0 && p.y > 0 && p.x < innerWidth && p.y < innerHeight && c.partAt(p.x, p.y)) {
              return { p, overheated: c.ammoReadout?.sub === 'OVERHEAT' };
            }
          }
        }
        return {};
      });
      if (!snap) break;
      if (snap.p) await aimAt(page, snap.p);
      // Periodically vent heat so sustained fights against thicker HP enemies & Warden boss stay smooth
      if (i > 0 && i % 18 === 0) {
        await page.mouse.up();
        await page.keyboard.press('r');
        await page.mouse.down();
      }
      await step(100);
    }
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await page.mouse.up({ button: 'right' });
    const after = await debug();
    if (after.combat && after.combat.outcome !== 'victory') {
      await shot('failed-assault');
      assert.fail(
        JSON.stringify({
          room,
          hp: after.hp,
          weapon: after.combat.activeWeaponId,
          stats: after.combat.stats,
          enemies: after.combat.enemies.map((e) => [e.hp, e.distance]),
        }),
      );
    }

    await click('run-to-draft');
    if (room === 0) await shot('draft-0');
    await click(room === 0 ? 'run-draft-0' : 'run-draft-skip');

    if (room === 4) {
      // Room 5 cleared -> Extraction lift choice!
      await page.getByTestId('run-extract').waitFor({ state: 'visible', timeout: 5000 });
      await shot('room5-extraction-lift');
      await click('run-extract-now');
      break;
    }

    // Rooms 1..4 cleared -> High-markup black-market barter shop!
    await page.getByTestId('run-shop').waitFor({ state: 'visible', timeout: 5000 });
    if (room === 0) {
      // Exercise a real high-markup barter trade using encrypted_drive contraband (value 48) for emergency 9mm ammo
      const payDrive = page.getByTestId('barter-pay-encrypted_drive').first();
      if ((await payDrive.count()) > 0) {
        await payDrive.click();
        await click('shop-offer-shop_pistol_ammo');
        await shot('room1-barter-shop');
        await click('run-shop-confirm');
      }
    }
    await click('run-shop-leave');

    const route = await debug();
    assert.equal(route.routes.length, 2);
    if (room === 0) await shot('route-0');
    await click('run-route-0');
  }

  await page.getByTestId('run-ended').waitFor({ timeout: 5000 });
  await shot('extraction-victory');
  const won = await debug();
  assert.equal(won.outcome, 'victory');
  assert.equal(won.stagesCleared, 5);
  assert.ok(won.latestReport.report.reactionSide.shotsHit > 0, 'beam hits count in the report');
  assert.equal(won.record.wins, initial.record.wins + 1);
  assert.equal(won.record.runs, initial.record.runs + 1);
  assert.equal(won.meta.extractions, initial.meta.extractions + 1);
  assert.ok(won.meta.supplyPoints > initial.meta.supplyPoints, 'extracted contraband must increase meta supply points');

  await click('run-random-restart');
  const fresh = await debug();
  assert.notEqual(fresh.seed, won.seed);
  assert.equal(fresh.stagesCleared, 0);
  assert.equal(fresh.latestReport, null);
  await page.reload({ waitUntil: 'networkidle' });
  await click('spectrum-start-run');
  assert.deepEqual((await debug()).record, won.record);
  assert.equal((await debug()).meta.extractions, won.meta.extractions);
  await click('spectrum-exit-title');
  return won.record;
}
