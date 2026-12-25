import assert from 'node:assert/strict';
import { fireMouse, lockMouse, turnMouse } from './corridor-controls.mjs';

// The caller opens either the lab route or the standalone drill.
export async function exerciseYard(page, capture = async () => {}) {
  const read = (ms = 0) =>
    page.evaluate((t) => {
      if (t) window.advanceTime(t);
      return window.__fpsRunDebug().combat;
    }, ms);
  const key = async (k) => {
    await page.keyboard.press(k);
    return read(17);
  };
  await page.getByTestId('yard').waitFor({ timeout: 5000 });
  await page.waitForFunction(() => window.__fpsRunDebug().assetsReady);
  await read(16);
  await lockMouse(page);
  const initial = await key('3');
  assert.equal(initial.movement.yard.index, 0);
  assert.equal(initial.meleePercent, 100);
  assert.deepEqual(initial.meleeTargets, []);
  await capture('distance');
  await page.keyboard.down('w');
  const near = await read(850);
  await page.keyboard.up('w');
  assert.equal(near.meleeTargets.length, 1);
  await fireMouse(page);
  const stab = await read();
  assert.equal(stab.meleePercent, 98);
  assert.equal(stab.stamina, 86);
  const reset = await key('r');
  assert.equal(reset.meleePercent, 98);
  assert.ok(reset.stamina < 87);
  assert.equal(reset.movement.yard.last, undefined);
  assert.equal(reset.movement.position.z, 0);
  assert.equal((await key('t')).meleePercent, 100);
  assert.equal((await read()).stamina, 100);
  await key('x');
  assert.equal((await key('2')).meleeTargets.length, 2);
  assert.equal((await key('1')).meleeTargets.length, 3);
  await capture('sweep');
  await fireMouse(page);
  assert.equal((await read()).meleePercent, 95);
  assert.equal((await read()).movement.yard.last.hits.length, 3);
  const power = await key('x');
  assert.equal(power.movement.yard.index, 2);
  assert.equal(power.meleeTargets.length, 0);
  assert.equal(power.meleeObstacles.length, 1);
  await fireMouse(page);
  const air = await read(200);
  assert.ok(air.movement.yard.barrels[0].lift > 0);
  await capture('flight');
  const landed = await read(600);
  assert.equal(landed.movement.yard.barrels[0].lift, 0);
  assert.ok(landed.movement.yard.barrels[0].z > 4);
  await key('x');
  const cover = await key('t');
  assert.equal(cover.meleeTargets.length, 2);
  assert.equal(cover.meleeObstacles.length, 1);
  await capture('cover');
  await fireMouse(page);
  const broken = await read(80);
  assert.equal(broken.movement.yard.last.contacts[0].damage, 35);
  assert.deepEqual(
    broken.enemies
      .filter((e) => e.hp < 120)
      .map((e) => e.uid)
      .sort(),
    cover.meleeTargets.sort(),
  );
  assert.equal(broken.meleeTargets.length, 3);
  await capture('broken');
  assert.equal((await key('r')).meleeTargets.length, 2);
  assert.equal((await key('x')).movement.yard.index, 4);
  await capture('mixed');
  await key('x');
  await page.keyboard.down('d');
  await read(1800);
  await page.keyboard.up('d');
  await turnMouse(page, 2000);
  const wall = await read(50);
  assert.ok(wall.meleeObstacles.includes('right'));
  assert.equal(wall.meleeTargets.length, 0);
  await fireMouse(page);
  assert.equal((await read()).knife, wall.knife);
  assert.equal((await read()).movement.yard.last.contacts[0].name, '触墙');
  assert.equal((await key('z')).movement.yard.index, 4);
}
