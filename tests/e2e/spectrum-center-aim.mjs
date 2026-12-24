import assert from 'node:assert/strict';

export async function checkCenterAim(page, url) {
  const base = url + '?drill=parts&room=wide_hall&camera=90&wasd=turn';
  const step = (ms) => page.evaluate((dt) => {
    window.advanceTime(dt);
    return window.__fpsRunDebug().combat;
  }, ms);
  const waitMode = (mode) => page.waitForFunction(
    (m) => window.__fpsRunDebug?.().combat?.mouseMode === m, mode, {timeout: 5000},
  );
  const move = async (movementX) => {
    await page.evaluate((dx) => {
      document.pointerLockElement.dispatchEvent(new MouseEvent('mousemove', {movementX: dx}));
    }, movementX);
    return step(34);
  };

  await page.goto(base + '&aim=center');
  await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
  const before = await step(50);
  assert.equal(before.mouseMode, 'idle');
  assert.equal((await step(500)).enemies[0].distance, before.enemies[0].distance);
  const capture = page.getByTestId('capture-mouse');
  const stage = page.getByTestId('run-combat');
  await stage.evaluate((el) => {
    el.requestPointerLock = () => Promise.reject(new Error('Pointer lock denied'));
  });
  await capture.click();
  await waitMode('failed');
  assert.equal(await page.getByRole('textbox', {name: '试玩链接'}).inputValue(), page.url());
  assert.equal(await page.getByText('窗口内试玩').count(), 0);
  assert.equal((await step(500)).enemies[0].distance, before.enemies[0].distance);
  await stage.evaluate((el) => { delete el.requestPointerLock; });
  await capture.click();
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
  await page.waitForFunction(() => !document.pointerLockElement);
  await page.keyboard.press('Tab');
  await waitMode('locked');
  assert.equal((await step(50)).movement.position.yaw, 90);
  await page.keyboard.down('w');
  await page.evaluate(() => document.exitPointerLock());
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
  await page.waitForFunction(() => !document.pointerLockElement);

  await page.goto(base.replace('drill=parts', 'drill=firearms') + '&aim=center');
  await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
  const fresh = await step(50);
  await capture.click();
  await waitMode('locked');
  await page.mouse.move(-100, height / 2);
  const swept = await step(34);
  assert.ok(swept.movement.position.yaw < -45);
  assert.equal(swept.mouseMode, 'locked');
  const defeated = await step(25000);
  assert.equal(defeated.outcome, 'defeated');
  assert.equal(defeated.mouseMode, 'locked');
  await page.waitForFunction(() => window.__fpsRunDebug().combat?.outcome === null, null, {timeout: 5000});
  const retry = await step(50);
  assert.equal(retry.hp, fresh.hp);
  assert.equal(retry.mouseMode, 'locked');
  assert.ok(await stage.evaluate((el) => el === document.pointerLockElement));

  await page.goto(base);
  await waitMode('absolute');
  await page.mouse.move(width * .7, height / 2);
  const original = await step(50);
  assert.ok(original.movement.position.yaw > 15);
  await page.mouse.down({button: 'right'});
  assert.ok((await step(350)).reticle.x > width * .6);
  await page.mouse.up({button: 'right'});
}
