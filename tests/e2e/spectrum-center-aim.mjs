import assert from 'node:assert/strict';
import { lockMouse, turnMouse, virtualMouse } from './corridor-controls.mjs';

export async function checkCenterAim(page, url) {
  const base = url + '?drill=parts&room=wide_hall';
  const step = (ms) => page.evaluate((dt) => {
    window.advanceTime(dt);
    return window.__fpsRunDebug().combat;
  }, ms);
  const waitMode = (mode) => page.waitForFunction(
    (m) => window.__fpsRunDebug?.().combat?.mouseMode === m, mode, {timeout: 5000},
  );
  const move = async (movementX) => {
    await turnMouse(page, movementX);
    return step(34);
  };

  await page.goto(base);
  await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
  const before = await step(50);
  assert.equal(before.mouseMode, 'idle');
  assert.equal((await step(500)).enemies[0].distance, before.enemies[0].distance);
  const capture = page.getByTestId('capture-mouse');
  const stage = page.getByTestId('run-combat');
  // An automated page without a fixture must not reach the platform API either.
  await page.evaluate(() => {
    window.nativeRequests = 0;
    Element.prototype.requestPointerLock = () => {
      window.nativeRequests++;
      throw new Error('Unexpected native lock attempt');
    };
  });
  await capture.click();
  await waitMode('drag');
  assert.equal(await page.evaluate(() => window.nativeRequests), 0);
  await page.goto(base);
  await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
  await step(50);
  await virtualMouse(page);
  await page.evaluate(() => {
    window.__fpsVirtualLock.request = () => Promise.reject(new Error('Pointer lock denied'));
  });
  await capture.click();
  await waitMode('drag');
  assert.equal(await page.getByRole('textbox').count(), 0);
  assert.equal(await page.evaluate(() => document.pointerLockElement), null);
  assert.equal(await stage.evaluate(el => getComputedStyle(el).cursor), 'default');
  await page.mouse.move(310, 320);
  assert.equal((await step(34)).movement.position.yaw, 0);
  await page.mouse.down({button: 'middle'});
  await page.mouse.move(810, 320);
  await page.mouse.up({button: 'middle'});
  const dragged = await step(34);
  assert.equal(dragged.movement.position.controlTurn, 1);
  await page.mouse.move(310, 320);
  assert.equal((await step(34)).movement.position.yaw, dragged.movement.position.yaw);
  await page.keyboard.press('q');
  await page.mouse.down({button: 'right'});
  await step(800);
  await page.mouse.move(330, 320);
  const dragAim = await step(34);
  assert.ok(dragAim.movement.position.yaw > 0);
  await page.mouse.down();
  await page.mouse.up();
  assert.deepEqual((await step(34)).lastShot, dragAim.reticle);
  await page.mouse.up({button: 'right'});
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await waitMode('lost');
  await capture.click();
  await waitMode('drag');
  await page.goto(base);
  await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
  await step(50);
  await lockMouse(page);
  await waitMode('locked');
  const initial = await step(50);
  assert.deepEqual(initial.ammo, before.ammo);
  await page.mouse.down({button: 'right'});
  const aimed = await step(1330);
  const {width, height} = page.viewportSize();
  assert.deepEqual(aimed.reticle, {x: width / 2, y: height / 2});
  await page.mouse.down();
  await page.mouse.up();
  const shot = await step(50);
  assert.deepEqual(shot.lastShot, aimed.reticle);
  assert.ok(shot.enemies[0].hp < aimed.enemies[0].hp);
  await step(200);
  const turn = await move(100);
  assert.ok(Math.abs(turn.movement.position.yaw - 7.8) < .01);
  await page.mouse.up({button: 'right'});
  assert.equal((await step(400)).movement.position.yaw, turn.movement.position.yaw);
  assert.equal((await move(900)).movement.position.yaw, 90);
  await page.keyboard.down('w');
  const side = await step(100);
  await page.keyboard.up('w');
  assert.ok(side.movement.position.x > 0 && side.movement.position.z === 0);
  await page.keyboard.press('Tab');
  await page.waitForFunction(() => !window.__fpsVirtualLock.element);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.__fpsVirtualLock.element), null);
  await page.keyboard.press('Tab');
  await waitMode('locked');
  assert.equal((await step(50)).movement.position.yaw, 90);
  await page.keyboard.down('w');
  await page.evaluate(() => window.__fpsVirtualLock.exit());
  await waitMode('lost');
  const paused = await step(50);
  await page.mouse.move(20, 20);
  await page.mouse.click(20, 20);
  assert.deepEqual((await step(500)).movement.position, paused.movement.position);
  await capture.click();
  await waitMode('locked');
  const resumed = await step(100);
  assert.deepEqual(resumed.ammo, paused.ammo);
  assert.equal(resumed.movement.position.x, paused.movement.position.x);
  await page.keyboard.up('w');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await waitMode('lost');
  await page.waitForFunction(() => !window.__fpsVirtualLock.element);

  await page.goto(base.replace('drill=parts', 'drill=firearms'));
  await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
  const fresh = await step(50);
  assert.equal(await page.evaluate(() => window.__fpsRunDebug().seed), 42);
  await lockMouse(page);
  await waitMode('locked');
  await turnMouse(page, -width);
  const swept = await step(34);
  assert.ok(swept.movement.position.yaw < -45);
  assert.equal(swept.mouseMode, 'locked');
  const defeated = await step(25000);
  assert.equal(defeated.outcome, 'defeated');
  assert.equal(defeated.mouseMode, 'locked');
  await page.waitForFunction(() => window.__fpsRunDebug().combat?.outcome === null, null, {timeout: 5000});
  const retry = await step(50);
  assert.equal(retry.hp, fresh.hp);
  assert.equal(await page.evaluate(() => window.__fpsRunDebug().seed), 42);
  assert.equal(retry.activeWeaponId, fresh.activeWeaponId);
  assert.deepEqual(retry.ammo, fresh.ammo);
  assert.equal(retry.stats.shotsFired, 0);
  assert.equal(retry.mouseMode, 'locked');
  assert.ok(await stage.evaluate((el) => el === window.__fpsVirtualLock.element));
  assert.equal(await page.evaluate(() => document.pointerLockElement), null);

  // Releasing both buttons in the pause menu must end a burst without firing again.
  const right = { button: 'right' };
  await page.keyboard.press('2');
  await page.mouse.down(right);
  await step(450);
  await page.mouse.down();
  const burst = await step(150);
  assert.equal(burst.activeWeaponId, 'vector_smg');
  assert.ok(burst.adsProgress > 0 && burst.stats.shotsFired > 1);
  await page.keyboard.press('Tab');
  await page.mouse.up();
  await page.mouse.up(right);
  assert.deepEqual((await step(300)).ammo, burst.ammo);
  await page.keyboard.press('Tab');
  await waitMode('locked');
  const stopped = await step(450);
  assert.equal(stopped.adsProgress, 0);
  assert.equal(stopped.stats.shotsFired, burst.stats.shotsFired);
  assert.deepEqual(stopped.ammo, burst.ammo);

  await page.goto(base.replace('drill=parts', 'drill=squad&kit=melee'));
  await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
  await step(16);
  await lockMouse(page);
  await page.mouse.down(right);
  const charged = await step(300);
  assert.ok(charged.meleeCharge?.ready);
  await page.keyboard.press('Tab');
  await page.mouse.up(right);
  await page.keyboard.press('Tab');
  await waitMode('locked');
  const idle = await step(100);
  assert.ok(!idle.meleeCharge && !idle.recoveringMelee);
  assert.equal(idle.stamina, charged.stamina);
  assert.equal(idle.knife, charged.knife);

  // Key-up events can arrive while the view no longer owns the mouse.
  await page.keyboard.down('w');
  await page.keyboard.down('Space');
  const held = await step(83);
  assert.ok(held.tactical.moving && held.tactical.guardHeld);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await waitMode('lost');
  await page.keyboard.up('w');
  await page.keyboard.up('Space');
  assert.deepEqual((await step(300)).enemies.map(e => e.distance), held.enemies.map(e => e.distance));
  await lockMouse(page);
  const released = await step(100);
  assert.equal(released.movement.position.z, held.movement.position.z);
  assert.ok(!released.tactical.moving && !released.tactical.guardHeld);

  // Old comparison URLs cannot switch the controls back.
  await page.goto(base + '&camera=42&wasd=fixed&aim=free');
  await waitMode('idle');
  await lockMouse(page);
  await waitMode('locked');
  assert.equal((await move(-900)).movement.position.controlTurn, -1);
  await page.keyboard.press('q');
  assert.equal((await step(34)).movement.position.yaw, 0);
}
