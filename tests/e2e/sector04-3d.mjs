import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from 'playwright';
import { aimAt, fireMouse, lockMouse, turnMouse } from './corridor-controls.mjs';

export async function checkDuel3d(noGL, url, runDir) {
  const original = url + '?drill=sector04&foe=duel&hud=split';
  const demo = original + '&duel3d=1';
  const fallback = await noGL.newPage();
  try {
    await fallback.goto(demo);
    await fallback.getByText('返回原版单挑').click();
    await fallback.getByTestId('capture-mouse').waitFor();
    assert.equal(fallback.url(), original);
  } finally {
    await fallback.close();
  }
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text());
  });
  const step = (ms) => page.evaluate((t) => window.advanceTime(t, 50), ms);
  const key = (k) => page.keyboard.press(k);
  const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text()));
  const shot = (name) => page.screenshot({ path: path.join(runDir, 'spatial-' + name + '.png') });
  const ready = async () => {
    await page.getByTestId('capture-mouse').waitFor();
    await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
    await step(0);
  };
  const release = async () => {
    await page.evaluate(() => window.__fpsVirtualLock.exit());
    await page.getByText('鼠标已释放').waitFor();
  };
  try {
    await page.goto(original);
    const traces = [];
    for (const spatial of [false, true]) {
      await ready();
      assert.equal(page.url(), spatial ? demo : original);
      const trace = [];
      await lockMouse(page);
      await step(300);
      const start = await state();
      assert.equal(!!start.duelScene, spatial);
      if (spatial) {
        assert.equal(start.duelScene.renderer, 'three');
        assert.equal(start.duelScene.covers, 2);
        assert.ok(start.duelScene.draws > 0);
        assert.equal(start.duelScene.part, 'body');
        assert.equal(start.visorHud.target.hp, 250);
        await shot('room');
      }
      for (const [dt, kind] of [
        [3790, 'fast'],
        [2480, 'heavy'],
      ]) {
        await step(dt);
        const { combat: c } = await state();
        const e = c.enemies[0];
        assert.ok(e.parryWindow);
        assert.equal(e.attack.windupKind, kind);
        trace.push([c.hp, e.chargeMs, e.distance, e.hp]);
        if (spatial) await shot(kind);
      }
      await page.keyboard.down('Space');
      await step(210);
      await page.keyboard.up('Space');
      const parry = (await state()).combat;
      assert.equal(parry.stats.parries, 1);
      trace.push([parry.stats.parries, parry.hp, parry.stamina]);
      await key('f');
      await step(180);
      assert.equal((await state()).combat.interaction.kind, 'kick');
      await key('t');
      await page.keyboard.down('w');
      await step(300);
      await fireMouse(page);
      await step(480);
      await page.keyboard.up('w');
      const hit = (await state()).combat;
      assert.equal(hit.duelImpact.damage, 18);
      assert.equal(hit.enemies[0].guard, 'block');
      trace.push([hit.hp, hit.enemies[0].hp, hit.stamina, hit.duelImpact.stop]);
      await fireMouse(page);
      await step(140);
      assert.equal((await state()).combat.duelImpact.kind, 'guard');
      traces.push(trace);
      if (!spatial) {
        await release();
        await page.getByRole('link', { name: '真 3D 单挑' }).click();
        await page.waitForURL(demo);
      }
    }
    assert.deepEqual(traces[1], traces[0]);
    for (const [zone, damage] of [
      ['body', 14],
      ['head', 24],
      ['legs', 14],
    ]) {
      await key('t');
      await key('1');
      await page.keyboard.down('w');
      await step(660);
      await page.keyboard.up('w');
      for (let i = 0; i < 2; i++) {
        const point = await page.evaluate((zone) => {
          const c = window.__fpsRunDebug().combat;
          return c.partPoint(c.enemies[0].uid, zone);
        }, zone);
        await aimAt(page, point);
        await step(20);
      }
      assert.equal((await state()).combat.meleePart, zone);
      await fireMouse(page);
      await step(145);
      const strike = (await state()).combat;
      assert.equal(strike.duelImpact?.part, zone);
      assert.equal(strike.enemies[0].hp, 250 - damage);
    }
    await key('t');
    await key('1');
    await step(590);
    await turnMouse(page, 420, 180);
    await step(50);
    const side = await state();
    assert.equal(side.duelScene.part, undefined);
    await fireMouse(page);
    await step(160);
    assert.equal((await state()).combat.enemies[0].hp, 250);
    await key('t');
    await page.keyboard.down('d');
    await step(650);
    await page.keyboard.up('d');
    assert.ok((await state()).duelScene.camera[0] > 1);
    await shot('strafe');
    // Knife picks the visible crate, not the nearby enemy. T restores both.
    await key('t');
    await key('1');
    await page.keyboard.down('d');
    await step(1150);
    await page.keyboard.up('d');
    await page.keyboard.down('w');
    await step(575);
    await page.keyboard.up('w');
    await turnMouse(page, 24, 295);
    await step(60);
    assert.equal((await state()).duelScene.bay, 1);
    await fireMouse(page);
    await step(310);
    const crate = await state();
    assert.deepEqual(crate.combat.cover, [
      [0, 100],
      [1, 60],
    ]);
    assert.equal(crate.combat.enemies[0].hp, 250);
    await shot('crate');
    await key('t');
    await key('3');
    await step(590);
    assert.deepEqual((await state()).combat.cover, [
      [0, 100],
      [1, 100],
    ]);
    await page.mouse.down({ button: 'right' });
    await step(600);
    assert.equal((await state()).duelScene.pose, 'charge');
    await page.mouse.up({ button: 'right' });
    await step(255);
    assert.equal((await state()).duelScene.pose, 'swing');
    await key('t');
    await key('v');
    await step(540);
    assert.equal((await state()).visorHud.gear.current.key, 'V');
    await key('t');
    await page.keyboard.down('w');
    await step(470);
    await page.keyboard.up('w');
    for (let i = 0; i < 10; i++) {
      await page.mouse.down({ button: 'right' });
      await step(730);
      await page.mouse.up({ button: 'right' });
      await step(380);
      const { combat: c } = await state();
      if (c.outcome) break;
      if (c.enemies[0].proneFinishable || c.enemies[0].executable) await key('f');
      await page.keyboard.down('w');
      await step(470);
      await page.keyboard.up('w');
    }
    assert.equal((await state()).combat.outcome, 'victory');
    await step(650);
    await page.getByTestId('sector-result').waitFor();
    await shot('victory');
    await lockMouse(page);
    await step(100);
    assert.equal((await state()).combat.enemies[0].hp, 250);
    await release();
    await page.getByRole('link', { name: '原版单挑' }).click();
    await page.waitForURL(original);
    await ready();
    assert.equal((await state()).duelScene, undefined);
    await page.getByTestId('duel-compare').click();
    await page.waitForURL(demo);
    await ready();
    await page.getByText('返回菜单').click();
    await page.waitForFunction(() => !location.search.includes('drill='));
    assert.ok(!page.url().includes('duel3d'));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
