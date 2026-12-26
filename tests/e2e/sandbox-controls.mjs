import assert from 'node:assert/strict';
import { fireMouse, lockMouse, virtualMouse } from './corridor-controls.mjs';

async function enter(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await virtualMouse(page);
  await page.waitForFunction(() => window.__combatSandboxDebug?.().assetsReady);
  await page.evaluate(() => window.advanceTime(17));
  await lockMouse(page);
}

export async function exerciseInputPauses(page, baseUrl) {
  const key = page.keyboard;
  const combat = () => page.evaluate(() => window.__combatSandboxDebug().combat);
  const step = ms => page.evaluate(n => window.advanceTime(n), ms);
  const drawer = page.getByTestId('sandbox-drawer');
  const right = { button: 'right' };
  const assertFrozen = async before => {
    await step(100);
    const after = await combat();
    assert.equal(after.elapsedMs, before.elapsedMs);
    assert.deepEqual(after.enemies.map(e => e.distance), before.enemies.map(e => e.distance));
    assert.equal(after.movement.position.z, before.movement.position.z);
    assert.equal(await page.evaluate(() => window.__fpsVirtualLock.element), null);
  };
  const applyPreset = async id => {
    await page.getByTestId('scenario-select').selectOption(id);
    await assertFrozen(await combat());
    await page.getByTestId('btn-apply-and-fight').click();
    await page.waitForFunction(() => !!window.__fpsVirtualLock.element);
    assert.equal(await drawer.isVisible(), false);
  };

  await enter(page, baseUrl + '/?scenario=unarmed&seed=17');
  for (const action of ['F2', 'Tab', 'blur']) {
    await key.down('w');
    await key.down('Space');
    await step(83);
    const held = await combat();
    assert.ok(held.tactical.moving && held.tactical.guardHeld, action);
    if (action === 'blur') await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    else await key.press(action);
    await key.up('w');
    await key.up('Space');
    await assertFrozen(held);
    if (action === 'F2') {
      assert.ok(await drawer.isVisible());
      await key.press('F2');
      await assertFrozen(held);
    }
    if (action === 'Tab') await key.press('Tab');
    else await lockMouse(page);
    await step(100);
    const resumed = await combat();
    assert.ok(resumed.elapsedMs > held.elapsedMs, action);
    assert.equal(resumed.movement.position.z, held.movement.position.z, action + ' retained W');
    assert.ok(!resumed.tactical.moving && !resumed.tactical.guardHeld, action);
  }

  for (const viaButton of [true, false]) {
    await key.press('Tab');
    const paused = await combat();
    if (viaButton) await page.getByRole('button', { name: /打开参数配置抽屉/ }).click();
    else await key.press('F2');
    assert.ok(await drawer.isVisible());
    await assertFrozen(paused);
    assert.equal(await page.getByTestId('capture-mouse').isVisible(), false);
    await key.press('Tab');
    await key.press('Tab');
    await assertFrozen(paused);
    if (viaButton) {
      await page.getByRole('button', { name: /收起 \(F2\)/ }).click();
      await assertFrozen(paused);
      await lockMouse(page);
    }
  }

  await applyPreset('p1_melee_squad');
  await page.mouse.down(right);
  await step(300);
  const charged = await combat();
  assert.ok(charged.meleeCharge?.ready);
  await key.press('F2');
  await page.mouse.up(right);
  await key.press('F2');
  await lockMouse(page);
  await step(100);
  const idle = await combat();
  assert.ok(!idle.meleeCharge && !idle.recoveringMelee);
  assert.equal(idle.stamina, charged.stamina);
  assert.equal(idle.knife, charged.knife);

  await key.press('F2');
  await applyPreset('firearms_parts');
  await key.press('2');
  assert.equal((await combat()).activeWeaponId, 'vector_smg');
  await page.mouse.down(right);
  await step(450);
  await page.mouse.down();
  await step(150);
  const firing = await combat();
  assert.ok(firing.adsProgress > 0 && firing.stats.shotsFired > 1);
  await key.press('F2');
  await page.mouse.up();
  await page.mouse.up(right);
  await assertFrozen(firing);
  await key.press('F2');
  await lockMouse(page);
  await step(450);
  const stopped = await combat();
  assert.equal(stopped.adsProgress, 0);
  assert.equal(stopped.stats.shotsFired, firing.stats.shotsFired);
  assert.equal(stopped.ammo.mag, firing.ammo.mag);

  await enter(page, baseUrl + '/?drill=1v1&seed=17');
  const drill = await combat();
  await key.press('F2');
  await step(100);
  assert.equal(await page.evaluate(() => window.__combatSandboxDebug().drawerOpen), false);
  assert.equal((await combat()).mouseMode, 'locked');
  assert.ok((await combat()).elapsedMs > drill.elapsedMs);
}

function openingState({ seed, drillMode, combat }) {
  return {
    seed, drillMode, elapsedMs: combat.elapsedMs, weapon: combat.activeWeaponId, ammo: combat.ammo,
    shots: combat.stats.shotsFired,
    enemies: combat.enemies.map(({ uid, specId, distance, hp, lanePosition, aiState }) =>
      ({ uid, specId, distance, hp, lanePosition, aiState })),
  };
}

export async function exerciseDrillRestarts(page, baseUrl) {
  const snapshot = () => page.evaluate(() => JSON.parse(window.render_game_to_text()));
  const step = ms => page.evaluate(n => window.advanceTime(n), ms);
  for (const [query, seed, preset, presetSeed] of [
    ['?drill=1v1', 42, 'elemental_scifi', 9],
    ['?drill=1v1&seed=73', 73, 'unarmed', 17],
  ]) {
    await enter(page, baseUrl + '/' + query);
    const initial = openingState(await snapshot());
    assert.equal(initial.seed, seed, query);
    assert.equal(initial.drillMode, 0);
    assert.equal(initial.elapsedMs, 0);
    await page.mouse.down({ button: 'right' });
    await step(450);
    await fireMouse(page);
    await page.mouse.up({ button: 'right' });
    await page.keyboard.press('Space');
    await step(100);
    const played = await snapshot();
    assert.equal(played.combat.ammo.mag, initial.ammo.mag - 1);
    assert.ok(played.telemetry.recentEvents.length > 0);
    await page.keyboard.press('F4');
    const restart = await snapshot();
    assert.deepEqual(openingState(restart), initial);
    assert.equal(restart.telemetry, null);
    await step(100);
    assert.deepEqual((await snapshot()).telemetry.recentEvents, []);

    await page.evaluate(() => window.__fpsVirtualLock.exit());
    await page.getByTestId('mode-sandbox').click();
    await page.getByTestId('scenario-select').selectOption(preset);
    assert.equal((await snapshot()).seed, presetSeed);
    await page.getByTestId('mode-drill').click();
    assert.deepEqual(openingState(await snapshot()), initial, 'the last preset must not seed the drill');
  }
}
