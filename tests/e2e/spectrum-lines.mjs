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
    const c = await step(50);
    assert.equal(c.movement.lines.roomId, room);
    return c;
  };
  async function clear(room, front) {
    let c = await visit(room, 'melee');
    await page.mouse.move(640, 360);
    await page.mouse.down({ button: 'right' });
    c = await step(650);
    for (let i = 0; i < 9 && c.enemies.length; i++) {
      const pt = await page.evaluate(() => {
        const c = window.__fpsRunDebug().combat;
        return c.partPoint(c.enemies[0].uid, 'head');
      });
      if (pt) {
        await page.mouse.move(pt.x, pt.y);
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
    await snap(front ? 'front-exit' : 'rear-exit');
    c = await step(2180);
    assert.equal(c.outcome, 'victory');
    assert.equal(await page.locator('.exit-result strong').textContent(), '已通过房间');
  }
  await clear('sealed_room', false);
  await clear('narrow_corridor', true);
  for (const room of ['narrow_corridor', 'wide_hall', 'junction', 'sealed_room']) {
    const sealed = room === 'sealed_room';
    let c = await visit(room);
    await snap(room);
    await down('s');
    c = await step(580);
    assert.ok(c.movement.lines.alertMs > 0 && !c.movement.lines.pursuing);
    if (room === 'junction') await snap('alert');
    c = await step(2300);
    if (sealed) {
      assert.ok(c.movement.position.blocked && c.movement.lines.sealed);
      assert.equal(c.movement.lines.retreatMs, 0);
      await up('s');
      continue;
    }
    assert.ok(c.movement.lines.pursuing && c.movement.lines.side === 'rear');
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
      await snap('decay');
      await down('s');
    }
    c = await step(6350);
    await up('s');
    assert.equal(c.outcome, 'evacuated');
    assert.equal(c.remainingEnemies.length, 3);
    assert.ok(c.hp < 100, 'continuous retreat must still be threatened by pursuit');
    if (room === 'wide_hall') await snap('evacuated');
    await page.locator('.exit-result button').click({ timeout: 2000 });
    assert.equal((await step(20)).outcome, null);
  }
}
