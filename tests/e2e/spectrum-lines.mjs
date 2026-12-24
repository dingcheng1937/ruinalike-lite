import { lockMouse, aimAt } from './corridor-controls.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';

export async function checkCorridorLines(page, url, runDir) {
  const snap = (name) => page.screenshot({ path: path.join(runDir, 'line-' + name + '.png') });
  const step = async (ms) =>
    page.evaluate((dt) => {
      window.advanceTime(dt);
      return JSON.parse(window.render_game_to_text()).combat;
    }, ms);
  const down = (k) => page.keyboard.down(k),
    up = (k) => page.keyboard.up(k);
  const visit = async (room, drill = 'firearms') => {
    await page.goto(url + '?drill=' + drill + '&room=' + room);
    await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady, undefined, {
      timeout: 8000,
    });
    await lockMouse(page);
    const c = await step(50);
    assert.equal(c.movement.lines.roomId, room);
    return c;
  };
  const retreatFx = page.getByTestId('retreat-fx');
  const stagger = page.getByTestId('guard-stagger');
  async function checkDefense() {
    await visit('narrow_corridor', 'melee');
    await down('Space');
    let c = await step(3470);
    assert.equal(c.stats.blocks, 1);
    assert.ok(!c.tactical.guardHeld && c.movement.lines.guardBrokenMs > 0);
    assert.match(await stagger.innerText(), /踉跄/);
    await snap('stagger');
    const hp = c.hp;
    c = await step(3100);
    assert.ok(c.hp < hp && !c.tactical.guardHeld && !c.movement.lines.guardBrokenMs);
    assert.match(await stagger.innerText(), /松开空格/);
    await up('Space');
    await down('Space');
    assert.ok((await step(30)).tactical.guardHeld);
    assert.equal(await stagger.count(), 0);
    await up('Space');

    await visit('narrow_corridor', 'grab');
    c = await step(2950);
    assert.ok(c.enemies[0].attack?.isGrab);
    await page.keyboard.press('e');
    c = await step(700);
    const foe = c.enemies[0];
    assert.ok(foe.grabMissMs > 0 && !foe.downMs && !foe.executable && !c.grabbed);
    await page.keyboard.press('f');
    c = await step(200);
    assert.equal(c.enemies[0].distance, foe.distance);
    assert.equal(c.stats.executions, 0);
    await snap('miss');
  }
  async function clear(room, front) {
    let c = await visit(room, 'melee');
    await page.mouse.down({ button: 'right' });
    c = await step(650);
    for (let i = 0; i < 9 && c.enemies.length; i++) {
      const pt = await page.evaluate(() => {
        const c = window.__fpsRunDebug().combat;
        return c.partPoint(c.enemies[0].uid, 'head');
      });
      if (pt) {
        await aimAt(page, pt);
        await step(160);
        await page.mouse.down();
        await step(48);
        await page.mouse.up();
      }
      c = await step(320);
    }
    await page.mouse.up({ button: 'right' });
    assert.equal(c.movement.lines.cleared, true);
    assert.equal(c.movement.lines.sealed, false);
    assert.equal(c.outcome, null);
    const key = front ? 'w' : 's';
    await down(key);
    c = await step((c.movement.lines[front ? 'front' : 'rear'] / 2.25 + 1) * 1000);
    await up(key);
    assert.equal(c.movement.lines.side, front ? 'front' : 'rear');
    assert.equal(await retreatFx.count(), 0);
    await snap(front ? 'front-exit' : 'rear-exit');
    c = await step(2180);
    assert.equal(c.outcome, 'victory');
    assert.equal(await page.locator('.exit-result strong').textContent(), '已通过房间');
  }
  await checkDefense();
  await clear('sealed_room', false);
  await clear('narrow_corridor', true);
  for (const room of ['narrow_corridor', 'wide_hall', 'junction', 'sealed_room']) {
    const sealed = room === 'sealed_room';
    let c = await visit(room);
    await snap(room);
    await down('s');
    c = await step(580);
    assert.ok(c.movement.lines.alertMs > 0 && !c.movement.lines.pursuing);
    if (room === 'junction') {
      await snap('alert');
      await up('s');
      const alert = c.movement.lines.alertMs;
      c = await step(400);
      assert.ok(c.movement.lines.alertMs > 0 && c.movement.lines.alertMs < alert);
      await down('s');
    }
    c = await step(2300);
    if (sealed) {
      assert.ok(c.movement.position.blocked && c.movement.lines.sealed);
      assert.equal(c.movement.lines.retreatMs, 0);
      assert.equal(await retreatFx.count(), 0);
      await up('s');
      continue;
    }
    assert.ok(c.movement.lines.pursuing && c.movement.lines.side === 'rear');
    assert.match(await retreatFx.innerText(), /撤退/);
    if (room === 'narrow_corridor') await snap('holding');
    if (room === 'wide_hall') {
      await up('s');
      c = await step(320);
      const before = c.movement.lines.retreatMs;
      await down('w');
      c = await step(850);
      await up('w');
      assert.equal(c.movement.lines.side, null);
      assert.ok(c.movement.lines.retreatMs > 0 && c.movement.lines.retreatMs < before);
      assert.equal(await retreatFx.count(), 0);
      await snap('decay');
      await down('s');
    }
    let grabs = 0;
    for (let i = 0; i < 22 && !c.outcome; i++) {
      c = await step(400);
      if (!c.grabbed) continue;
      const retained = c.movement.lines.retreatMs;
      grabs++;
      c = await step(room === 'narrow_corridor' && grabs === 1 ? 3000 : 820);
      assert.equal(c.movement.lines.retreatMs, retained);
      assert.equal(c.outcome, null);
      assert.match(await retreatFx.innerText(), /撤退暂停/);
      if (room === 'narrow_corridor') await snap('paused');
      for (let press = 0; press < 5; press++) await page.keyboard.press('f');
      c = await step(400);
      assert.ok(!c.grabbed && c.movement.lines.retreatMs > retained);
      await up('s');
      if (!c.outcome) await down('s');
    }
    if (room === 'narrow_corridor') assert.ok(grabs > 0);
    assert.equal(await retreatFx.count(), 0);
    await up('s');
    assert.equal(c.outcome, 'evacuated');
    assert.equal(c.remainingEnemies.length, 3);
    assert.ok(c.hp < 100, 'continuous retreat must still be threatened by pursuit');
    if (room === 'wide_hall') await snap('evacuated');
    await page.locator('.exit-result button').click({ timeout: 2000 });
    assert.equal((await step(20)).outcome, null);
  }
}
