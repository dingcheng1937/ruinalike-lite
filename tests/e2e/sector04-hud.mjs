import assert from 'node:assert/strict';
import path from 'node:path';
import { aimAt, lockMouse } from './corridor-controls.mjs';

// Play the same deterministic input against both HUDs. Never inject combat state.
export async function checkSectorHud(browser, url, runDir) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
  const key = name => page.keyboard.press(name);
  const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text()));
  const hud = async () => (await state()).visorHud;
  const step = ms => page.evaluate(ms => window.advanceTime(ms, 50), ms);
  const capture = name => page.screenshot({ path: path.join(runDir, 'hud-' + name + '.png') });
  const ready = async () => {
    await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
    await step(0);
    await page.getByTestId('capture-mouse').waitFor();
  };
  const enter = async (id, split, hands) => {
    await page.goto(url + '?drill=sector04&foe=' + id + (split ? '&hud=split' : '') + (hands ? '&hands=1' : ''));
    await ready();
    await lockMouse(page);
  };
  const checkpoint = async () => {
    const { combat: c } = await state();
    return {
      time: c.clock.simTimeMs, hp: c.hp, stamina: c.stamina, ammo: c.ammo, weapon: c.activeWeaponId,
      durability: c.durability, knife: c.knife, guard: c.tactical.guardHeld, flight: c.flightMs, stats: c.stats,
      enemies: c.enemies.map(e => [e.id, e.hp, e.distance, e.chargeMs, e.pose]),
    };
  };

  try {
    await page.goto(url + '?drill=sector04');
    await ready();
    const painted = Boolean(await page.getByTestId('sector-compare').count());
    await page.getByTestId('sector-infected').click();
    await ready();
    await page.getByTestId('sector-hud').click();
    await ready();
    assert.equal(new URL(page.url()).searchParams.get('foe'), 'infected');
    assert.equal(new URL(page.url()).searchParams.get('hud'), 'split');
    if (painted) {
      await page.getByTestId('sector-compare').click();
      await ready();
      assert.equal(new URL(page.url()).searchParams.get('hud'), 'split');
      assert.equal((await state()).handPose, 'pipe-carry');
    }
    await capture('brief');
    await page.getByTestId('sector-hud').click();
    await ready();
    assert.equal(new URL(page.url()).searchParams.get('hud'), null);
    assert.equal(await hud(), undefined);

    const baseline = [];
    for (const [split, hands] of [[false, false], [true, false], ...(painted ? [[true, true]] : [])]) {
      let index = 0;
      const compare = async () => {
        const current = await checkpoint();
        if (split) assert.deepEqual(current, baseline[index++]);
        else baseline.push(current);
      };
      const shot = async name => { if (split) await capture((hands ? 'hands-' : '') + name); };

      await enter('infected', split, hands);
      await step(150);
      if (split) assert.equal((await hud()).sight.state, 'outside');
      await step(1600);
      if (split) {
        const s = await hud();
        assert.equal(s.sight.state, 'inside');
        assert.equal(s.gear.current.key, '2');
        assert.equal(s.gear.current.name, '钢管');
      }
      await shot('reach');
      await page.mouse.down({ button: 'right' });
      await step(130);
      if (split) assert.equal((await hud()).sight.ready, false);
      await step(670);
      if (split) assert.equal((await hud()).sight.ready, true);
      await shot('charge');
      await page.mouse.up({ button: 'right' });
      await step(120);
      await compare();
      if (split) {
        assert.match((await hud()).result.label, /命中/);
        assert.equal(await page.locator('canvas').evaluateAll(nodes => nodes.some(n => !!n.style.transform)), false);
      }
      await shot('hit');

      await key('t');
      await step(5590);
      await page.keyboard.down('s');
      await step(100);
      await page.keyboard.up('s');
      await compare();
      if (split) {
        const s = await hud();
        assert.equal(s.result.label, '敌人扑空');
        assert.notEqual(s.action?.key, 'F');
      }
      await shot('whiff');

      await enter('mixed', split, hands);
      await step(240);
      if (split) assert.deepEqual((await hud()).gear.spare.map(i => i.key), ['2', '3', '4', '5', '6', 'V']);
      await shot('ambush');
      await key('2');
      await step(10);
      if (split) assert.equal((await hud()).gear.current.id, 'sls_pistol');
      await step(230);
      if (split) {
        const s = await hud();
        assert.ok(s.expanded);
        assert.equal(s.gear.current.id, 'crossbow');
      }
      await shot('switch');
      await step(620);
      if (split) assert.equal((await hud()).expanded, false);
      await key('v');
      await step(120);
      if (split) assert.equal((await hud()).gear.current.key, 'V');
      await key('v');
      await step(100);
      if (split) assert.equal((await hud()).gear.current.key, '2');
      await compare();
      await key('t');
      await step(5230);
      await page.mouse.down({ button: 'right' });
      await step(980);
      for (let i = 0; i < 2; i++) {
        const pt = await page.evaluate(() => {
          const c = window.__fpsRunDebug().combat;
          return c.partPoint(c.enemies[0].uid, 'hand');
        });
        await aimAt(page, pt);
        await step(20);
      }
      if (split) assert.equal((await hud()).target?.interrupt, true);
      await shot('interrupt');
      await page.mouse.down();
      await step(40);
      await page.mouse.up();
      await step(70);
      await page.mouse.up({ button: 'right' });
      assert.equal((await state()).combat.stats.interrupts, 1);
      if (split) assert.ok(!(await hud()).target?.interrupt);
      await compare();

      await enter('hunter', split, hands);
      await step(4590);
      await page.keyboard.down('Space');
      await step(180);
      await page.keyboard.up('Space');
      if (split) {
        const s = await hud();
        assert.equal(s.result.label, '精防');
        assert.equal(s.action.label, '反踢');
      }
      await shot('parry');
      await key('f');
      await step(950);
      if (split) assert.notEqual((await hud()).action?.key, 'F');
      await page.keyboard.down('w');
      await step(860);
      await page.keyboard.up('w');
      if (split) assert.equal((await hud()).action.label, '重创');
      await compare();
      await key('f');
      await step(1080);
      assert.equal((await state()).combat.stats.executions, 2);
      await compare();

      await enter('thrower', split, hands);
      await step(2920);
      if (split) {
        assert.equal((await hud()).action.key, 'E');
        assert.ok(!(await hud()).target?.interrupt);
      }
      await shot('flight');
      await key('e');
      await step(750);
      assert.equal((await state()).combat.stats.crouchEvades, 1);
      if (split) assert.equal((await hud()).result.label, '蹲避成功');
      await compare();
      if (split) assert.equal(index, baseline.length);
    }

    await enter('thrower', true, painted);
    await step(2810);
    await page.mouse.down({ button: 'right' });
    const trackAxe = async () => {
      for (let i = 0; i < 2; i++) {
        await aimAt(page, await page.evaluate(() => window.__fpsRunDebug().combat.axePoint()));
        await step(10);
      }
    };
    await step(90);
    await trackAxe();
    const early = await state();
    assert.ok(early.combat.adsProgress > .5 && early.combat.adsProgress < .85);
    assert.equal(early.visorHud.action.key, 'E');
    await page.mouse.click(640, 360);
    await step(220);
    assert.equal((await state()).combat.ammo.mag, 10);
    await trackAxe();
    assert.match((await hud()).action.label, /截击/);
    await capture('intercept');
    await page.mouse.click(640, 360);
    await step(50);
    await page.mouse.up({ button: 'right' });
    assert.equal((await state()).combat.incomingAxes, 0);
    assert.equal((await hud()).result.label, '击落飞斧');
    await key('r');
    await step(120);
    assert.equal((await hud()).action.label, '装填中');
    await page.keyboard.down('Space');
    await step(120);
    assert.equal((await hud()).guard.label, '格挡中');
    assert.equal((await state()).combat.ammo.mag, 9);
    await page.keyboard.up('Space');
    await key('2');
    await step(10);
    await page.keyboard.down('Space');
    await step(180);
    assert.equal((await hud()).gear.current.key, '1');
    await page.keyboard.up('Space');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const [width, height] of [[800, 450], [2560, 1080]]) {
      await page.setViewportSize({ width, height });
      await enter('mixed', true, painted);
      await step(260);
      await capture('layout-' + width);
      await key('5');
      await step(240);
      const s = await hud();
      assert.equal(s.gear.current.name, '战术刀');
      assert.equal(s.gear.spare.length, 6);
      assert.ok(s.expanded);
      await capture('expanded-' + width);
    }
    await enter('infected', true, painted);
    await step(5750);
    const hurt = await state();
    assert.equal(hurt.combat.hp, 88);
    assert.equal(hurt.combat.trauma, 0);
    assert.match(hurt.visorHud.result.label, /受伤.*12/);
    await capture('reduced-hurt');
    await key('t');
    await step(100);
    assert.equal((await hud()).result, undefined);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
