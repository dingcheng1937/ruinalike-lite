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
  let painted = false;
  const capture = name => page.screenshot({ path: path.join(runDir, (painted ? 'hands-' : 'sector04-') + name + '.png') });
  const step = ms => page.evaluate(ms => window.advanceTime(ms, 50), ms);
  const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text()));
  const combat = async () => (await state()).combat;
  const ready = async () => {
    await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
    await step(0);
    await page.getByTestId('capture-mouse').waitFor();
  };
  const enter = async id => {
    await page.goto(url + '?drill=sector04&foe=' + id + (painted ? '&hands=1' : ''));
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
    await page.getByTestId('demo-launch-sector04-hands').click();
    await ready();
    await page.getByTestId('sector-hunter').click();
    await ready();
    assert.equal((await state()).handPose, 'pipe-carry');
    await page.getByTestId('sector-compare').click();
    await ready();
    assert.equal((await state()).handPose, undefined);
    assert.equal((await combat()).enemies[0].id, 'hunter');
    await page.getByTestId('sector-compare').click();
    await ready();
    assert.equal((await state()).handPose, 'pipe-carry');
    await page.getByText('返回菜单', { exact: true }).click();
    await page.getByTestId('demo-hub').waitFor();
    assert.equal(new URL(page.url()).searchParams.has('hands'), false);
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

    const original = [];
    for (painted of [false, true]) {
      let index = 0;
      const verifyPose = async expected => assert.equal((await state()).handPose, painted ? expected : undefined);
      const checkpoint = async () => {
        const c = await combat();
        const snapshot = {
          simTime: c.clock.simTimeMs, hp: c.hp, stamina: c.stamina, durability: c.durability,
          ammo: c.ammo, flight: c.flightMs, stats: c.stats,
          enemies: c.enemies.map(e => [e.id, e.hp, e.distance, e.chargeMs, e.pose]),
        };
        if (painted) assert.deepEqual(snapshot, original[index++]);
        else original.push(snapshot);
      };

      await enter('infected');
      await step(1500);
      await verifyPose('pipe-carry');
      await capture('low');
      await page.mouse.down({ button: 'right' });
      await step(800);
      await verifyPose('pipe-load');
      await page.mouse.up({ button: 'right' });
      await step(120);
      await verifyPose('pipe-chop');
      await checkpoint();
      await capture('strike');
      await key('t');
      await step(5520);
      await page.keyboard.down('Space');
      await step(230);
      await verifyPose('guard-parry');
      await checkpoint();
      await capture('parry');
      await page.keyboard.up('Space');

      await enter('mixed');
      for (const k of ['Tab', 'x', 'F3', 'F4']) await key(k);
      await step(5230);
      const active = await state();
      assert.equal(active.tacticalFocusActive, false);
      assert.equal(active.combat.clock.simTimeMs, 5230);
      assert.equal(active.combat.timelinePanelOpen, false);
      assert.equal(active.combat.activeWeaponId, 'sls_pistol');
      await verifyPose('pistol-low');
      await capture('ambush');
      await page.mouse.down({ button: 'right' });
      await step(980);
      await checkParts();
      await verifyPose('pistol-sights');
      await shoot('hand', 70);
      await verifyPose('pistol-recoil');
      await page.mouse.up({ button: 'right' });
      assert.equal((await combat()).stats.interrupts, 1);
      assert.equal((await combat()).ammo.mag, 9);
      await checkpoint();
      await key('r');
      await step(860);
      await verifyPose('pistol-reload-swap');
      await page.keyboard.down('Space');
      await step(140);
      await verifyPose('guard');
      assert.equal((await combat()).ammo.mag, 9);
      await page.keyboard.up('Space');
      await key('t');
      await step(200);
      assert.equal((await combat()).ammo.mag, 10);
      await verifyPose('pistol-low');
      await page.evaluate(() => window.__fpsVirtualLock.exit());
      await step(500);
      assert.equal((await combat()).clock.simTimeMs, 200);

      await enter('hunter');
      await step(4590);
      await checkParts();
      await page.keyboard.down('Space');
      await step(180);
      await page.keyboard.up('Space');
      await checkpoint();
      assert.equal((await combat()).stats.parries, 1);
      await key('f');
      await step(950);
      assert.equal((await combat()).enemies[0].proneFinishable, false);
      await page.keyboard.down('w');
      await step(860);
      await page.keyboard.up('w');
      assert.equal((await combat()).enemies[0].proneFinishable, true);
      await key('f');
      await step(180);
      await verifyPose('hidden');
      await step(900);
      const hunter = await state();
      assert.equal(hunter.combat.stats.executions, 2);
      assert.equal(hunter.rpgCallouts[0]?.title, '倒地重创');
      assert.ok(hunter.combat.enemies[0].hp > 0);

      await enter('thrower');
      await step(1220);
      await checkParts();
      await step(1700);
      assert.deepEqual((await combat()).flightMs, [950]);
      await checkpoint();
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
      await checkpoint();
      await lockMouse(page);
      await step(200);
      assert.equal((await combat()).stats.shotsFired, 0);
      if (painted) assert.equal(index, original.length);
    }

    await enter('mixed');
    for (const [button, pose] of [['2','crossbow'], ['3','bow'], ['4','axe'], ['5','knife'], ['6','herb'], ['v','fists']]) {
      await key(button);
      await step(270);
      assert.equal((await state()).handPose, pose);
    }
    await page.mouse.down();
    await step(80);
    await page.mouse.up();
    assert.equal((await state()).handPose, 'punch');
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
