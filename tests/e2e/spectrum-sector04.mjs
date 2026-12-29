import assert from 'node:assert/strict';
import path from 'node:path';
import { aimAt, lockMouse } from './corridor-controls.mjs';

// Only manipulate the clock and send player inputs. No combat state is patched.
export async function checkSector04(browser, url, runDir) {
  const page = await browser.newPage({ viewport: { width: 1024, height: 576 } });
  const errors = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  const key = k => page.keyboard.press(k);
  const capture = name => page.screenshot({ path: path.join(runDir, 'sector04-' + name + '.png') });
  const step = ms => page.evaluate(ms => window.advanceTime(ms, 50), ms);
  const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text()));
  const combat = async () => (await state()).combat;
  const ready = async () => {
    await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
    await step(0);
    await page.getByTestId('capture-mouse').waitFor();
  };
  const enter = async id => {
    await page.goto(url + '?drill=sector04&foe=' + id);
    await ready();
    await lockMouse(page);
  };
  const checkParts = async () => {
    const parts = ['head', 'hand', 'body', 'legs'];
    const found = await page.evaluate(parts => {
      const c = window.__fpsRunDebug().combat;
      return parts.map(p => {
        const pt = c.partPoint(c.enemies[0].uid, p);
        return c.partAt(pt.x, pt.y);
      });
    }, parts);
    assert.deepEqual(found, parts);
  };
  const shoot = async (part, delay) => {
    for (let i = 0; i < 2; i++) {
      const pt = await page.evaluate(part => {
        const c = window.__fpsRunDebug().combat;
        return c.partPoint(c.enemies[0].uid, part);
      }, part);
      await aimAt(page, pt);
      await step(20);
    }
    await page.mouse.down();
    await step(40);
    await page.mouse.up();
    await step(delay);
  };

  try {
    // An embedded browser can refuse pointer lock. The fallback also needs a way back out.
    await page.goto(url + '?demos=1');
    await page.getByTestId('demo-launch-sector04').click();
    await ready();
    await capture('briefing');
    assert.equal((await combat()).enemies.length, 3);
    await page.getByTestId('sector-infected').click();
    await ready();
    await page.getByTestId('capture-mouse').click();
    await step(120);
    assert.equal((await combat()).mouseMode, 'drag');
    await key('Escape');
    await step(200);
    assert.equal((await combat()).mouseMode, 'lost');
    await page.getByText('放弃本局', { exact: false }).click();
    await step(0);
    assert.equal((await combat()).mouseMode, 'idle');
    await page.getByText('返回菜单', { exact: true }).click();
    await page.getByTestId('demo-hub').waitFor();
    assert.equal(new URL(page.url()).searchParams.has('foe'), false);
    // A first-time player can return from the demo and start the original drill
    // without launching the prologue over the already running encounter.
    await page.getByTestId('demo-launch-action-mixed').click();
    await ready();
    assert.equal((await combat()).enemies.length, 3);
    assert.equal((await combat()).realtime, undefined);
    await lockMouse(page);
    await key('F4');
    await key('x');
    await step(100);
    assert.equal((await state()).tacticalFocusActive, true);
    assert.equal((await combat()).clock.simTimeMs, 30);
    await key('Tab');
    await page.getByRole('button', { name: /返回 DEMO 检视台/ }).click();
    await page.getByTestId('demo-hub-exit').click();
    assert.match(await page.getByTestId('title-survival-overview').innerText(), /首次行动.*基础教学/);
    await page.getByTestId('spectrum-start-run').click();
    await ready();
    assert.equal((await combat()).activeWeaponId, 'unarmed');
    assert.equal((await combat()).enemies.length, 1);

    await enter('mixed');
    for (const k of ['Tab', 'x', 'F3', 'F4']) await key(k);
    await step(5230);
    const active = await state();
    assert.equal(active.tacticalFocusActive, false);
    assert.equal(active.combat.clock.simTimeMs, 5230);
    assert.equal(active.combat.timelinePanelOpen, false);
    assert.equal(active.combat.activeWeaponId, 'sls_pistol');
    await capture('ambush');
    await page.mouse.down({ button: 'right' });
    await step(980);
    await checkParts();
    await shoot('hand', 70);
    await page.mouse.up({ button: 'right' });
    assert.equal((await combat()).stats.interrupts, 1);
    assert.equal((await combat()).ammo.mag, 9);
    await key('t');
    await step(200);
    assert.equal((await combat()).ammo.mag, 10);
    await page.evaluate(() => window.__fpsVirtualLock.exit());
    await step(500);
    assert.equal((await combat()).clock.simTimeMs, 200);

    await enter('hunter');
    await step(4590);
    await checkParts();
    await page.keyboard.down('Space');
    await step(180);
    await page.keyboard.up('Space');
    assert.equal((await combat()).stats.parries, 1);
    await key('f');
    await step(950);
    assert.equal((await combat()).enemies[0].proneFinishable, false);
    await page.keyboard.down('w');
    await step(860);
    await page.keyboard.up('w');
    assert.equal((await combat()).enemies[0].proneFinishable, true);
    await key('f');
    await step(1080);
    const hunter = await state();
    assert.equal(hunter.combat.stats.executions, 2);
    assert.equal(hunter.rpgCallouts[0]?.title, '倒地重创');
    assert.ok(hunter.combat.enemies[0].hp > 0);

    await enter('thrower');
    await step(1220);
    await checkParts();
    await step(1700);
    assert.deepEqual((await combat()).flightMs, [950]);
    await capture('flight');
    await key('e');
    await step(750);
    assert.equal((await combat()).stats.crouchEvades, 1);
    assert.equal((await combat()).hp, 100);
    await key('t');
    await page.mouse.down({ button: 'right' });
    await step(560);
    for (let i = 0; i < 14 && !(await combat()).outcome; i++) {
      if ((await combat()).ammo.mag === 0) {
        await key('r');
        await step(1900);
      }
      await shoot('head', 360);
    }
    await page.mouse.up({ button: 'right' });
    await page.getByTestId('sector-result').waitFor();
    assert.equal((await combat()).outcome, 'victory');
    await lockMouse(page);
    await step(200);
    assert.equal((await combat()).stats.shotsFired, 0);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
