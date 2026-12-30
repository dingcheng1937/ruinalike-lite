import assert from 'node:assert/strict';
import path from 'node:path';
import { aimAt, fireMouse, lockMouse, turnMouse } from './corridor-controls.mjs';

// Exercise the actual room, loadout and input callbacks. No state injection.
export async function checkSectorDuel(browser, url, runDir) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
  const step = ms => page.evaluate(ms => window.advanceTime(ms, 50), ms);
  const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text()));
  const key = k => page.keyboard.press(k);
  const hold = async (k, ms) => {
    await page.keyboard.down(k);
    await step(ms);
    await page.keyboard.up(k);
  };
  const shot = name => page.screenshot({ path: path.join(runDir, 'duel-' + name + '.png') });
  const ready = async () => {
    await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
    await step(0);
    await page.getByTestId('capture-mouse').waitFor();
  };
  const enter = async query => {
    await page.goto(url + '?drill=sector04&foe=duel' + query);
    await ready();
    await lockMouse(page);
  };
  const aimKnife = async (part, start) => {
    await key('t');
    await key('1');
    await step(start);
    for (let i = 0; i < 2; i++) {
      const point = await page.evaluate(p => {
        const c = window.__fpsRunDebug().combat;
        return c.partPoint(c.enemies[0].uid, p);
      }, part);
      await aimAt(page, point);
      await step(20);
    }
    const before = await state();
    assert.equal(before.combat.meleePart, part);
    return before;
  };
  try {
    await page.goto(url + '?drill=sector04&foe=infected&hud=split');
    await ready();
    const painted = Boolean(await page.getByTestId('sector-compare').count());
    assert.ok(!(await state()).combat.duel);
    await page.getByTestId('sector-duel').click();
    await ready();
    assert.equal(new URL(page.url()).searchParams.get('foe'), 'duel');
    assert.ok((await state()).combat.duel);
    await shot('brief');
    await lockMouse(page);

    // Compare two visible tells and their distinct contact beats.
    await step(4090);
    const fast = (await state()).combat.enemies[0];
    assert.ok(fast.parryWindow && fast.attack.windupKind === 'fast');
    await shot('fast');
    await step(2480);
    const heavy = (await state()).combat.enemies[0];
    assert.ok(heavy.parryWindow && heavy.attack.windupKind === 'heavy');
    assert.notEqual(fast.pose, heavy.pose);
    assert.equal((await state()).combat.hp, 88);
    await shot('heavy');
    await hold('Space', 210);
    assert.equal((await state()).visorHud.action.label, '反踢');
    assert.equal((await state()).combat.stats.parries, 1);
    await key('t');
    await key('v');
    await hold('w', 960);
    assert.equal((await state()).visorHud.gear.current.key, 'V');
    await fireMouse(page);
    await step(80);
    assert.equal((await state()).combat.stats.interrupts, 1);
    // The projected hand can still be hit early in the stride. A deliberate
    // turn away before contact must miss, even after a valid initial preview.
    const before = await aimKnife('hand', 4090);
    assert.equal(before.combat.enemies[0].aiState, 'lunge');
    assert.match(before.visorHud.target.contact, /打断/);
    await shot('hand');
    await fireMouse(page);
    await step(100);
    assert.match((await state()).visorHud.result.label, /打断/);
    await step(570);
    assert.equal((await state()).combat.hp, 100);
    assert.equal((await state()).combat.stats.interrupts, 1);
    await aimKnife('hand', 4090);
    await fireMouse(page);
    await turnMouse(page, -480);
    await step(250);
    const missed = (await state()).combat;
    assert.equal(missed.enemies[0].hp, 250);
    assert.equal(missed.stats.interrupts, 0);
    assert.equal(missed.hp, 88);
    for (const [part, dmg, hp] of [['head', 24, 88], ['body', 14, 88], ['legs', 14, 100]]) {
      await aimKnife(part, 3820);
      await fireMouse(page);
      await step(690);
      const c = (await state()).combat;
      assert.equal(c.enemies[0].hp, 250 - dmg);
      assert.equal(c.hp, hp);
      assert.equal(!!c.enemies[0].whiffOpen, part === 'legs');
      assert.equal(c.stats.interrupts, 0);
    }

    // Bait a whiff. A follow-up F requires the subsequent stance break and an approach.
    const traces = [];
    for (const query of ['&hud=split', '', ...(painted ? ['&hud=split&hands=1'] : [])]) {
      await enter(query);
      await key('3');
      await step(4030);
      await page.mouse.down({ button: 'right' });
      await hold('s', 260);
      await step(270);
      const open = await state();
      assert.ok(open.combat.enemies[0].whiffOpen);
      assert.equal(open.combat.enemies[0].executable, false);
      if (query) {
        assert.equal(open.visorHud.sight.zone, 'edge');
        assert.ok(open.visorHud.sight.counter);
        assert.match(open.visorHud.action.label, /反击/);
        await shot(query.includes('hands') ? 'hands-opening' : 'opening');
      }
      await page.mouse.up({ button: 'right' });
      await step(150);
      const hit = await state();
      assert.equal(hit.combat.enemies[0].hp, 115);
      assert.equal(hit.combat.stats.counterHits, 1);
      assert.equal(hit.combat.knife, 54);
      assert.equal(hit.combat.enemies[0].whiffOpen, false);
      if (query) assert.match(hit.visorHud.result.label, /斧刃反击/);
      await step(130);
      await hold('w', 580);
      await step(20);
      assert.ok((await state()).combat.enemies[0].executable);
      await key('f');
      await step(950);
      assert.ok((await state()).combat.enemies[0].proneMs);
      await hold('w', 1080);
      await step(40);
      assert.ok((await state()).combat.enemies[0].proneFinishable);
      await key('f');
      await step(1150);
      assert.equal((await state()).combat.enemies[0].hp, 1);
      await hold('w', 450);
      await fireMouse(page);
      await step(1340);
      await page.getByTestId('sector-result').waitFor();
      const { combat } = await state();
      assert.equal(combat.outcome, 'victory');
      assert.equal(combat.hp, 100);
      assert.equal(combat.stats.executions, 2);
      traces.push([combat.stats, combat.stamina, combat.knife, combat.clock.simTimeMs]);
      assert.deepEqual(traces.at(-1), traces[0]);
      await lockMouse(page);
      await step(100);
      const next = (await state()).combat;
      assert.equal(next.stats.counterHits, 0);
      assert.equal(next.activeWeaponId, 'steel_pipe');
      assert.equal(next.enemies[0].hp, 250);
    }
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
