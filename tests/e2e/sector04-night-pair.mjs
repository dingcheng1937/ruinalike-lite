import assert from 'node:assert/strict';
import path from 'node:path';
import { aimAt, fireMouse, lockMouse } from './corridor-controls.mjs';

const route = '?drill=sector04&foe=anatomy&duel3d=ps2-pair';
const enemy = (s, uid) => s.combat.enemies.find(e => e.uid === uid);
const actor = (s, uid) => s.duelScene.actors.find(e => e.uid === uid);

// Only the pointer, keyboard and game clock drive the encounter. Read visible
// model surfaces by uid because the closest living enemy changes during play.
export async function checkNightPair(browser, url, dir) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
  const step = (ms, dt = 50) => page.evaluate(([ms, dt]) => window.advanceTime(ms, dt), [ms, dt]);
  const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text()));
  const key = k => page.keyboard.press(k);
  const capture = name => page.screenshot({ path: path.join(dir, 'night-pair-' + name + '.png') });
  async function enter(suffix = '') {
    await page.goto(url + route + suffix);
    await page.getByTestId('capture-mouse').waitFor();
    await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
    await step(0);
    await lockMouse(page);
    await key('t');
    await step(50);
    const s = await state();
    assert.equal(s.duelScene?.renderer, 'three');
    assert.deepEqual(s.duelScene.actors.map(e => e.uid).sort(), ['E1', 'E2']);
    assert.equal(enemy(s, 'E2').ranged, true);
  }

  async function hitThrowingHand(count) {
    for (let i = 0; i < 2; i++) {
      const point = actor(await state(), 'E2').points.hand;
      assert.ok(point, 'throwing hand must be exposed before aiming');
      await aimAt(page, point);
      await step(20);
    }
    await page.keyboard.down('x');
    await key('2');
    await step(450, 30);
    const { focusTarget: target } = await state();
    assert.deepEqual([target?.uid, target?.part, target?.aligned], ['E2', 'hand', true]);
    await fireMouse(page);
    await step(50);
    await page.keyboard.up('x');
    const s = await state(), e = enemy(s, 'E2');
    assert.equal(enemy(s, 'E1').hp, 250);
    assert.deepEqual([s.combat.stats.shotsFired, s.combat.ammo.mag, s.combat.ammo.reserve],
      [count, 7 - count, 0]);
    assert.deepEqual([e.recentHitPart, e.limbHits.hand, e.ranged], ['hand', count, count === 1]);
  }

  // Exercise both attackers through the engine's own attack windows. Never
  // infer which actor will swing from proximity or from the initial line-up.
  async function counterPair() {
    let guarded = false, crouched = false, convertedAttack = false;
    for (let i = 0; i < 600; i++) {
      const s = await state(), c = s.combat;
      if (c.outcome) break;
      const e = c.enemies.find(foe => foe.chargeMs);
      assert.equal(c.incomingAxes, 0);
      if (!convertedAttack && e?.uid === 'E2' && !e.attack.isGrab) {
        assert.ok(enemy(s, 'E1')?.hp > 0, 'second fighter must attack while the first is still alive');
        assert.match(e.attack.windupKind, /^(fast|heavy)$/);
        assert.equal(e.ranged, false);
        assert.ok(actor(s, 'E2').visible);
        await capture('melee');
        convertedAttack = true;
      }
      if (c.kickReady) {
        await key('f');
        await step(560, 40);
        continue;
      }
      if (e?.parryWindow && !guarded) {
        await page.keyboard.down('Space');
        await step(30);
        await page.keyboard.up('Space');
        guarded = true;
        continue;
      }
      if (!e) guarded = false;
      const evade = !!e?.attack?.isGrab;
      if (crouched !== evade) {
        if (evade) await page.keyboard.down('e');
        else await page.keyboard.up('e');
        crouched = evade;
      }
      await step(e ? 50 : 200);
    }
    if (crouched) await page.keyboard.up('e');
    assert.ok(convertedAttack, 'the disarmed thrower never entered a melee attack');
    await step(1400);
    const { combat: c } = await state();
    assert.equal(c.outcome, 'victory');
    assert.equal(c.enemies.length, 0);
    assert.deepEqual([c.hp, c.knife, c.ammo.mag, c.ammo.reserve, c.stats.shotsFired, c.stats.parries],
      [100, 48, 5, 0, 2, 6]);
    await page.getByTestId('anatomy-result').waitFor();
    const rows = await page.getByTestId('night-event').allTextContents();
    assert.equal(rows.filter(line => line.includes('投掷手转近战')).length, 1);
    assert.ok(rows.some(line => line.includes('精防') && line.includes('投掷手')));
    await capture('cleared');
  }

  try {
    await enter();
    await key('r');
    await step(1650);
    await page.mouse.down({ button: 'right' });
    await step(950);
    await hitThrowingHand(1);
    await step(700);
    await hitThrowingHand(2);
    await step(350);
    await page.keyboard.down('x');
    await key('1');
    await step(220);
    const head = (await state()).focusTarget;
    assert.deepEqual([head?.uid, head?.part], ['E2', 'head']);
    await key('2');
    await step(30);
    const disarmed = await state();
    assert.equal(actor(disarmed, 'E2').points.hand, undefined);
    assert.equal(disarmed.focusTarget, undefined);
    await page.keyboard.up('x');
    await page.mouse.up({ button: 'right' });
    await key('q');
    await counterPair();
    await lockMouse(page);
    await step(50);
    const reset = await state(), e = enemy(reset, 'E2');
    assert.deepEqual([reset.combat.hp, reset.combat.knife, reset.combat.ammo.mag, reset.combat.ammo.reserve,
      reset.combat.stats.shotsFired, e.ranged, e.limbHits.hand], [100, 60, 1, 6, 0, true, 0]);

    // Keep the chambered round for the projectile. The intercept must not
    // damage either fighter or remove any of the six reserve rounds.
    await enter('&rig=disrupt_core');
    await step(5000);
    await page.mouse.down({ button: 'right' });
    for (let i = 0; i < 80 && !(await state()).combat.incomingAxes; i++) await step(100);
    const before = (await state()).combat;
    assert.equal(before.incomingAxes, 1);
    for (let i = 0; i < 2; i++) {
      await aimAt(page, await page.evaluate(() => window.__fpsRunDebug().combat.axePoint()));
      await step(10);
    }
    await capture('axe');
    await fireMouse(page);
    await step(50);
    await page.mouse.up({ button: 'right' });
    const after = (await state()).combat;
    assert.deepEqual([after.incomingAxes, after.stats.axesShotDown, after.stats.shotsFired,
      after.stats.interrupts, after.ammo.mag, after.ammo.reserve], [0, 1, 1, 1, 2, 6]);
    const health = c => Object.fromEntries(c.enemies.map(foe => [foe.uid, foe.hp]));
    assert.deepEqual(health(after), health(before));
    await step(1200);
    // E1's next swing still lands. There must be no delayed axe damage.
    const later = (await state()).combat;
    assert.equal(later.hp, before.hp - 12);
    assert.deepEqual(later.stats.injuries.map(i => i.source), ['E1 持斧者', 'E1 持斧者']);
    await page.evaluate(() => window.__fpsVirtualLock.exit());
    const recap = await page.getByTestId('night-review').innerText();
    assert.match(recap, /击落飞斧/);
    assert.match(recap, /返弹 \+2/);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
