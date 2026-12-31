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
  const enter = async (query, foe = 'duel') => {
    await page.goto(url + '?drill=sector04&foe=' + foe + query);
    await ready();
    await lockMouse(page);
  };
  const trackPart = async part => {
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
  const aimKnife = async (part, start) => {
    await key('t');
    await key('1');
    await step(start);
    return trackPart(part);
  };
  const pressForward = async (knife = false) => {
    await key('t');
    if (knife) await key('1');
    await page.keyboard.down('w');
    await step(knife ? 610 : 300);
    await fireMouse(page);
    await step(knife ? 340 : 480);
    await page.keyboard.up('w');
    return state();
  };
  try {
    await page.goto(url + '?drill=sector04&foe=infected&hud=split');
    await ready();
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
    const punch = (await state()).combat;
    assert.equal(punch.stats.interrupts, 1);
    assert.equal(punch.duelImpact.tool, 'fist');
    assert.equal(punch.duelImpact.damage, 250 - punch.enemies[0].hp);
    assert.ok(!punch.duelImpact.spray && !punch.duelImpact.trail);
    // The projected hand can still be hit early in the stride. A deliberate
    // turn away before contact must miss, even after a valid initial preview.
    const before = await aimKnife('hand', 4090);
    assert.equal(before.combat.enemies[0].aiState, 'lunge');
    assert.match(before.visorHud.target.contact, /打断/);
    await shot('hand');
    await fireMouse(page);
    await step(100);
    const knife = await state();
    assert.match(knife.visorHud.result.label, /打断/);
    assert.equal(knife.combat.duelImpact.part, 'hand');
    assert.equal(knife.combat.duelImpact.stop, 38);
    assert.ok(knife.combat.duelImpact.spray);
    await step(570);
    assert.equal((await state()).combat.duelImpact, undefined);
    assert.equal((await state()).combat.hp, 100);
    assert.equal((await state()).combat.stats.interrupts, 1);
    await aimKnife('hand', 4090);
    await fireMouse(page);
    await turnMouse(page, -480);
    await step(250);
    const missed = (await state()).combat;
    assert.equal(missed.duelImpact, undefined);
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

    // The same pipe opener now invites a guard. Consecutive attacks meet
    // armor and the enemy's advancing hands, never a free F prompt.
    const blue = await pressForward();
    assert.equal(blue.combat.duelImpact.damage, 18);
    assert.equal(blue.combat.sfxEnabled, false);
    assert.equal(blue.combat.enemies[0].guard, 'block');
    assert.equal(blue.visorHud.sight.defense, 'block');
    assert.match(blue.visorHud.action.label, /蓄力破防/);
    await shot('guard');
    await fireMouse(page);
    await step(140);
    const blocked = await state();
    assert.equal(blocked.visorHud.result.label, '被格挡');
    assert.equal(blocked.combat.enemies[0].hp, blue.combat.enemies[0].hp);
    assert.deepEqual(blocked.combat.wounds, []);
    const guard = blocked.combat.duelImpact;
    assert.equal(guard.kind, 'guard');
    assert.ok(guard.sparks && !guard.spray && !guard.flash && !guard.number && !guard.damage);
    await shot('impact-block');
    await step(330);
    await fireMouse(page);
    await step(150);
    const rush = await state();
    assert.ok(rush.combat.enemies[0].attack.retaliation && rush.combat.enemies[0].attack.isGrab);
    assert.match(rush.visorHud.action.label, /冲抓.*蹲避/);
    assert.match(rush.visorHud.result.label, /硬扛/);
    assert.equal(rush.combat.duelImpact.kind, 'braced');
    assert.equal(rush.combat.duelImpact.damage, 8);
    await shot('rush');
    await step(400);
    assert.equal((await state()).combat.enemies[0].aiState, 'grabbing');
    await pressForward();
    await fireMouse(page);
    await step(260);
    await key('e');
    await step(700);
    const duck = (await state()).combat;
    assert.ok(duck.enemies[0].grabMissMs > 0 && !duck.enemies[0].executable);
    assert.equal(duck.stats.crouchEvades, 1);

    // A real hit on the exposed leg must clear guard without triggering a grab.
    await pressForward(true);
    const low = await trackPart('legs');
    assert.equal(low.visorHud.sight.defense, 'low');
    await fireMouse(page);
    await step(140);
    const leg = await state();
    assert.match(leg.visorHud.result.label, /绕防刺腿/);
    assert.ok(!leg.combat.enemies[0].guard && !leg.combat.enemies[0].attack);
    assert.equal(leg.combat.stats.legHits, 1);
    assert.equal(leg.combat.duelImpact.part, 'legs');
    assert.ok(!leg.combat.duelImpact.sparks && leg.combat.duelImpact.spray);

    await pressForward();
    await key('m');
    assert.ok((await state()).combat.sfxEnabled);
    await page.mouse.down({ button: 'right' });
    await step(810);
    await page.mouse.up({ button: 'right' });
    await step(100);
    assert.equal((await state()).combat.duelImpact, undefined);
    await step(40);
    const fracture = (await state()).combat.duelImpact;
    assert.equal(fracture.kind, 'break');
    assert.equal(fracture.damage, 55);
    assert.ok(fracture.sparks && fracture.spray && fracture.number && fracture.stopMs > 0);
    await shot('impact-break');
    await key('m');
    await key('t');
    assert.equal((await state()).combat.duelImpact, undefined);
    assert.equal((await state()).combat.sfxEnabled, false);

    await enter('&hud=split', 'veteran');
    const gold = await pressForward();
    assert.equal(gold.combat.duelImpact, undefined);
    assert.equal(gold.combat.enemies[0].guard, 'parry');
    assert.notEqual(gold.combat.enemies[0].pose, blue.combat.enemies[0].pose);
    assert.match(gold.visorHud.action.label, /敌方精防/);
    await shot('veteran');
    await fireMouse(page);
    await step(510);
    const cut = await state();
    assert.equal(cut.visorHud.result.label, '被精防');
    assert.ok(cut.combat.enemies[0].parryWindow);
    assert.match(cut.visorHud.action.label, /反劈.*精防/);
    await hold('Space', 360);
    const parried = (await state()).combat;
    assert.ok(parried.enemies[0].executable && parried.hp === 100);
    assert.equal(parried.stats.parries, 1);
    await pressForward();
    await step(300);
    assert.equal((await state()).combat.enemies[0].guard, 'block');
    await page.mouse.down({ button: 'right' });
    await step(560);
    assert.match((await state()).visorHud.action.label, /松开右键破防/);
    await page.mouse.up({ button: 'right' });
    await step(330);
    const broken = await state();
    assert.match(broken.visorHud.result.label, /破防失衡/);
    assert.ok(broken.combat.enemies[0].downMs > 0);

    // Bait a whiff. A follow-up F requires the subsequent stance break and an approach.
    const traces = [];
    for (const query of ['&hud=split&impact=0', '&hud=split', '', '&hud=split&hands=1', '&hud=split&hands=1&impact=0']) {
      await enter(query);
      assert.equal((await state()).handPose, query.includes('hands=1') ? 'pipe-carry' : undefined);
      const baseline = query.includes('impact=0');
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
        if (!baseline) await shot(query.includes('hands') ? 'hands-opening' : 'opening');
      }
      await page.mouse.up({ button: 'right' });
      await step(150);
      const hit = await state();
      assert.equal(hit.combat.enemies[0].hp, 115);
      assert.equal(hit.combat.stats.counterHits, 1);
      assert.equal(hit.combat.knife, 54);
      assert.equal(hit.combat.enemies[0].whiffOpen, false);
      if (baseline) assert.equal(hit.combat.duelImpact, undefined);
      else {
        const blow = hit.combat.duelImpact;
        assert.equal(blow.kind, 'counter');
        assert.equal(blow.damage, 135);
        assert.equal(blow.stop, 120);
        assert.ok(blow.hand === 0 && blow.wave && blow.trail);
        if (query) await shot(query.includes('hands') ? 'hands-counter' : 'impact-counter');
      }
      if (query) assert.match(hit.visorHud.result.label, /斧刃反击/);
      traces.push([hit.combat.stats, hit.combat.enemies, hit.combat.action, hit.combat.stamina,
        hit.combat.knife, hit.combat.clock.simTimeMs]);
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
      await step(160);
      if (!baseline) {
        const lethal = (await state()).combat.duelImpact;
        assert.equal(lethal.kind, 'finish');
        assert.equal(lethal.damage, 1);
      }
      await step(1180);
      await page.getByTestId('sector-result').waitFor();
      const { combat } = await state();
      assert.equal(combat.outcome, 'victory');
      assert.equal(combat.hp, 100);
      assert.equal(combat.stats.executions, 2);
      assert.equal(combat.duelImpact, undefined);
      traces.at(-1).push(combat.stats, combat.stamina, combat.knife, combat.clock.simTimeMs);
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
