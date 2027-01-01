import assert from 'node:assert/strict';
import path from 'node:path';
import { aimAt, fireMouse, lockMouse, turnMouse } from './corridor-controls.mjs';

const original = '?drill=sector04&foe=anatomy';
const night = original + '&duel3d=ps2';
const profile = 'ruinalike_spectrum_meta_v2';
const save = JSON.stringify({ extractions: 1, supplyPoints: 222 });

// Drive the same S09 encounter through its existing input path, including
// the last chambered round. No damage, target or animation is injected.
export async function checkNightShift(browser, url, dir) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
  const step = (ms, dt = 10) => page.evaluate(([ms, dt]) => window.advanceTime(ms, dt), [ms, dt]);
  const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text()));
  const combat = async () => (await state()).combat;
  const capture = name => page.screenshot({ path: path.join(dir, 'night-' + name + '.png') });
  const key = k => page.keyboard.press(k);
  const hold = async (k, ms) => {
    await page.keyboard.down(k);
    await step(ms, 20);
    await page.keyboard.up(k);
  };
  const ads = () => page.mouse.down({ button: 'right' });
  const lower = () => page.mouse.up({ button: 'right' });
  const fire = async () => {
    await fireMouse(page);
    await step(40);
    await page.keyboard.up('x');
    await lower();
  };
  const release = () => page.evaluate(() => window.__fpsVirtualLock.exit());
  const ready = async () => {
    await page.getByTestId('capture-mouse').waitFor();
    await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
    await step(0);
  };
  const enter = async suffix => {
    await page.goto(url + night + suffix);
    await ready();
    await lockMouse(page);
    await key('t');
  };
  const saved = () => page.evaluate(k => [
    'ruinalike_spectrum_prologue_v1', 'ruinalike_fps_run_record_v1', k,
  ].map(name => localStorage.getItem(name)), profile);
  const aimed = async (number, part) => {
    await page.keyboard.down('x');
    await key(number);
    await step(450);
    const s = await state();
    assert.equal(s.focusTarget?.part, part);
    assert.equal(s.focusTarget.aligned, true);
    assert.equal(s.duelScene.part, part);
    assert.equal(s.duelScene.paired.pose, 'aim');
    return s.combat;
  };
  const opening = async (number, part, hp, mag = 0) => {
    await key('t');
    await ads();
    await step(4050, 50);
    const before = await aimed(number, part);
    assert.equal(before.clock.simTimeMs, 4180);
    assert.ok(before.enemies[0].chargeMs > 0);
    await fire();
    assert.ok((await state()).duelScene.paired.flash > 0);
    await step(220);
    const c = await combat();
    assert.equal(c.enemies[0].recentHitPart, part);
    assert.deepEqual([c.ammo.mag, c.ammo.reserve, c.stats.shotsFired, c.enemies[0].hp], [mag, 6, 1, hp]);
    return c;
  };
  const review = page.getByTestId('night-review');
  // Reproduce the same perfect-timing strategy on all rigs. This reads
  // windows from the debug snapshot and cannot measure human reaction time.
  async function counter(focus, frontOnly = false) {
    let guarded = false, crouched = false, focusing = false;
    for (let i = 0; i < 600; i++) {
      const c = await combat(), e = c.enemies.find(enemy => enemy.uid === 'E1');
      if (c.outcome || !e) break;
      const slow = focus && !!e.chargeMs && !e.attack?.isGrab;
      if (slow !== focusing) {
        if (slow) await page.keyboard.down('x');
        else await page.keyboard.up('x');
        focusing = slow;
      }
      if (c.kickReady) {
        await key('f');
        await step(560, 40);
        continue;
      }
      if (e.parryWindow && !guarded) {
        await hold('Space', 30);
        guarded = true;
        continue;
      }
      if (!e.chargeMs) guarded = false;
      const evade = !!e.attack?.isGrab;
      if (crouched !== evade) {
        if (evade) await page.keyboard.down('e');
        else await page.keyboard.up('e');
        crouched = evade;
      }
      await step(e.chargeMs ? 50 : 200, 50);
    }
    if (crouched) await page.keyboard.up('e');
    if (focusing) await page.keyboard.up('x');
    if (frontOnly) return combat();
    await step(1400, 50);
    const c = await combat();
    assert.equal(c.outcome, 'victory');
    await review.waitFor();
    assert.match(await review.innerText(), /精防/);
    assert.match(await review.innerText(), /追踢命中/);
    return c;
  }
  try {
    await page.goto(url + '?drill=sector04&foe=duel&hud=split&duel3d=p0');
    await ready();
    await page.getByTestId('night-link').click();
    await page.waitForURL(url + night);
    await ready();
    await page.getByRole('heading', { name: '夜班货梯' }).waitFor();
    assert.deepEqual(await saved(), [null, null, null]);
    await capture('entry');
    await page.getByTestId('night-compare').click();
    await page.waitForURL(url + original);
    await ready();
    assert.equal((await state()).duelScene, undefined);
    await page.getByTestId('night-compare').click();
    await page.waitForURL(url + night);
    await ready();
    await lockMouse(page);
    await key('t');
    await step(1760, 50);
    const start = await state();
    assert.equal(start.duelScene.renderer, 'three');
    assert.equal(start.duelScene.covers, 2);
    assert.equal(start.duelScene.paired.pose, 'ready');
    assert.equal(start.duelScene.paired.knife, true);
    assert.deepEqual(await page.evaluate(() => {
      const c = window.__fpsRunDebug().combat;
      return ['head', 'hand', 'body', 'legs'].map(part => {
        const p = c.partPoint('E1', part);
        return c.partAt(p.x, p.y);
      });
    }), ['head', 'hand', 'body', 'legs']);
    await capture('room');
    await step(2690, 50);
    await hold('Space', 30);
    await step(130);
    const parry = await state(), clash = parry.duelScene.exchange.clash;
    assert.ok(clash.parry && clash.gap < .04 && clash.depth > 0);
    assert.deepEqual([parry.combat.hp, parry.combat.knife, parry.combat.stats.parries, parry.combat.kickReady],
      [100, 58, 1, true]);
    await capture('parry');
    await key('t');
    await step(3970, 50);
    await hold('Space', 660);
    const block = await combat();
    assert.deepEqual([block.hp, block.knife, block.stats.parries, block.kickReady], [100, 50, 0, false]);
    await capture('block');
    await key('t');
    await step(4630, 50);
    await hold('Space', 30);
    assert.equal((await combat()).hp, 88);
    await key('t');
    await key('v');
    await step(120);
    const miss = await combat();
    assert.deepEqual([miss.knife, miss.enemies[0].hp], [60, 250]);
    await key('t');
    await hold('w', 760);
    await step(40);
    await key('v');
    await step(70);
    const stab = await state();
    assert.deepEqual([stab.combat.enemies[0].hp, stab.combat.knife], [236, 58]);
    const [x, y] = stab.duelScene.paired.tip;
    assert.ok(Math.hypot(x, y) < .01, 'the knife tip must reach the ray');
    await key('t');
    await hold('a', 800);
    await hold('w', 520);
    await turnMouse(page, -230, 217);
    await step(60);
    await key('v');
    await step(110);
    assert.deepEqual((await combat()).cover, [[0, 60], [1, 100]]);
    await step(530);
    await ads();
    await step(550);
    await fireMouse(page);
    await step(30);
    await lower();
    assert.deepEqual((await combat()).cover, [[0, 36], [1, 100]]);
    assert.equal((await combat()).enemies[0].hp, 250);
    await key('t');
    await step(14600, 50);
    assert.match((await state()).visorHud.prompt, /蹲避/);
    await step(900, 50);
    assert.ok((await combat()).grabbed);
    await page.getByTestId('grab-prompt').waitFor();
    for (let i = 0; i < 7; i++) {
      await key('f');
      await step(75);
    }
    await step(440);
    assert.equal((await combat()).grabbed, false);
    assert.equal((await state()).duelScene.paired.pose, 'ready');
    await opening('1', 'head', 215);
    assert.equal((await opening('2', 'hand', 242)).enemies[0].chargeMs, 0);
    await capture('interrupt');
    await opening('3', 'body', 231);
    assert.equal((await opening('4', 'legs', 237)).kickReady, false);
    await enter('&hints=0');
    assert.equal((await opening('4', 'legs', 237)).kickReady, false);
    assert.equal((await state()).visorHud.prompt, '');
    await capture('standing');
    await step(460);
    assert.equal((await combat()).hp, 88);
    await enter('-read&stance=24');
    assert.equal(new URL(page.url()).searchParams.has('stance'), false);
    const blind = await opening('4', 'legs', 237);
    assert.equal((await state()).visorHud.prompt, '');
    assert.equal((await opening('4', 'legs', 237)).kickReady, blind.kickReady);
    await release();
    const answer = page.getByTestId('read-answer');
    await answer.locator('summary').click();
    assert.equal(await review.count(), 0);
    assert.match(await answer.innerText(), blind.kickReady ? /伤腿斧手/ : /满韧斧手/);
    await page.getByTestId('read-next').click();
    await ready();
    assert.doesNotMatch(await page.locator('.briefing').innerText(), /满韧|伤腿/);
    assert.equal(await page.getByTestId('read').getAttribute('aria-pressed'), 'true');
    await capture('read');
    await page.getByTestId('read').click();
    await page.getByTestId('weak').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('duel3d'), 'ps2');
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [profile, save]);
    for (const variant of ['&motion=low&hints=0', '']) {
      await enter('&stance=24' + variant);
      assert.ok((await opening('4', 'legs', 237)).kickReady);
      if (variant) await capture('kneel');
      assert.equal((await state()).visorHud.prompt, variant ? '' : 'F  追踢');
      await key('f');
      await step(210);
      assert.equal((await combat()).enemies[0].hp, 237);
      await step(10);
      const kick = await state();
      assert.equal(kick.duelScene.paired.pose, 'kick');
      assert.deepEqual([kick.combat.stamina, kick.combat.enemies[0].hp], [76, 181]);
      await step(360);
      await hold('w', 1100);
      await step(20);
      assert.ok((await combat()).enemies[0].proneFinishable);
      await key('f');
      await step(410);
      const finish = await state();
      assert.equal(finish.duelScene.paired.pose, 'finish');
      assert.deepEqual([finish.combat.knife, finish.combat.enemies[0].hp], [42, 105]);
      await step(450);
    }
    await key('q');
    await key('r');
    await step(500, 20);
    assert.equal((await state()).duelScene.paired.pose, 'reload');
    assert.equal((await combat()).hands.right, 'magazine');
    await step(1400, 40);
    assert.equal((await combat()).ammo.mag, 6);
    for (let i = 0; i < 3; i++) {
      await aimAt(page, await page.evaluate(() => window.__fpsRunDebug().combat.partPoint('E1', 'head')));
      await step(40);
      await ads();
      await step(680, 30);
      await aimed('1', 'head');
      await fire();
      await step(100);
    }
    await step(1400, 50);
    await page.getByTestId('anatomy-result').waitFor();
    assert.equal((await combat()).outcome, 'victory');
    const recap = await review.innerText();
    for (const label of ['首枪 · 腿', '追踢命中', '补刀命中', '开始换弹', '换弹完成']) {
      assert.ok(recap.includes(label), recap);
    }
    await capture('review');
    assert.deepEqual(await saved(), [null, null, save]);
    await lockMouse(page);
    await step(50);
    const fresh = await state();
    assert.deepEqual([fresh.combat.hp, fresh.combat.knife, fresh.combat.ammo.mag, fresh.duelScene.paired.flash],
      [100, 60, 1, 0]);
    await release();
    await review.waitFor();
    assert.equal(await review.getByTestId('night-event').count(), 1);
    await page.getByRole('button', { name: '调整配装' }).click();
    await page.getByTestId('rig-disrupt_core').click();
    await page.reload();
    await ready();
    assert.equal(await page.getByTestId('rig-disrupt_core').getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: '返回菜单' }).click();
    await page.getByTestId('spectrum-title').waitFor();
    const params = new URL(page.url()).searchParams;
    for (const k of ['drill', 'foe', 'duel3d', 'stance', 'rig']) assert.equal(params.has(k), false, k);
    // The title migrates this minimal legacy save on first read. Compare
    // subsequent experiments and refreshes to that canonical record.
    const migrated = await saved();
    assert.deepEqual(migrated.slice(0, 2), [null, null]);
    assert.deepEqual(JSON.parse(migrated[2]), {
      unlocked: true, supplyPoints: 222, extractions: 1, deepExtractions: 0,
      maxLockdownUnlocked: 1, bestLockdownCleared: 0, stash: [],
      upgrades: { packTier: 0, safePocketTier: 0, barterTier: 0, bladeTier: 0 },
    });
    for (const rig of ['bare', 'stagger_muzzle', 'disrupt_core']) {
      await enter('&rig=' + rig);
      if (rig === 'disrupt_core') {
        const hand = await opening('2', 'hand', 226, 2);
        assert.equal(hand.stats.interrupts, 1);
        await release();
        assert.match(await review.innerText(), /返弹 \+2/);
        await lockMouse(page);
      } else {
        const knee = await opening('4', 'legs', rig === 'bare' ? 237 : 236);
        assert.equal(knee.enemies[0].stance, rig === 'bare' ? 16 : 2);
        assert.equal(knee.kickReady, false);
      }
      await key('t');
      const result = await counter(true);
      assert.deepEqual([result.hp, result.knife, result.ammo.mag, result.ammo.reserve,
        result.stats.shotsFired, result.stats.parries], [100, 50, 1, 6, 0, 5]);
    }
    await enter('&focus=0');
    const realtime = await counter(false);
    assert.deepEqual([realtime.hp, realtime.knife, realtime.stats.parries], [100, 50, 5]);
    assert.match(await review.innerText(), /全程常速/);
    await capture('counter');
    // Check a different aspect ratio with no focus assist. Each shot
    // must follow actual mouse motion rather than the last focus selection.
    await page.setViewportSize({ width: 1024, height: 768 });
    await enter('&focus=0');
    for (const target of ['hand', 'miss']) {
      await key('t');
      await ads();
      await step(1700, 50);
      if (target === 'hand') {
        for (let i = 0; i < 3; i++) {
          await aimAt(page, await page.evaluate(() => window.__fpsRunDebug().combat.partPoint('E1', 'hand')));
          await step(30);
        }
      } else {
        await turnMouse(page, 440, -46);
        await step(150);
      }
      const before = await state();
      assert.equal(before.duelScene.part, target === 'hand' ? target : undefined);
      assert.equal(before.tacticalFocusActive, false);
      await fireMouse(page);
      await step(50);
      await lower();
      const after = await combat();
      assert.deepEqual([after.stats.shotsFired, after.enemies[0].hp], [1, target === 'hand' ? 242 : 250]);
    }
    // The original two-enemy bookmark always opens S09.
    await page.goto(url + night + '&pressure=1');
    await ready();
    assert.equal((await state()).duelScene, undefined);
    assert.equal((await combat()).enemies.length, 2);
    await page.getByTestId('pressure').click();
    await ready();
    assert.equal(new URL(page.url()).search, original);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByTestId('night-compare').click();
    await ready();
    await page.getByTestId('night-count').click();
    await ready();
    assert.equal(new URL(page.url()).search, night + '-pair');
    await capture('pair-entry');
    await page.getByTestId('night-compare').click();
    await ready();
    assert.equal(new URL(page.url()).search, original + '&pressure=1');
    await page.getByTestId('night-compare').click();
    await ready();
    await page.getByTestId('night-count').click();
    await ready();
    assert.equal(new URL(page.url()).search, night);
    // The second fighter's whole silhouette is obscured by the first.
    await enter('-pair');
    await ads();
    await step(2180, 50);
    const covered = await state();
    assert.deepEqual(covered.duelScene.actors[1].points, {});
    await page.keyboard.down('x');
    await step(460);
    assert.equal((await state()).focusTarget.uid, 'E1');
    await fire();
    const hit = await state();
    assert.deepEqual(hit.combat.enemies.map(e => [e.uid, e.hp]), [['E1', 215], ['E2', 280]]);
    assert.deepEqual(hit.visorHud.opponents.map(e => e.lost), [35, 0]);
    // Leave the thrower alone. A committed finisher can be punished
    // even after the two enemies exchange places in the depth order.
    const contact = async limb => {
      const { paired } = (await state()).duelScene;
      assert.equal(paired.contactUid, 'E1');
      assert.ok(Math.hypot(...paired.contact.slice(0, 2).map((x, i) => x - paired[limb][i])) < .01);
    };
    const expose = async () => {
      await enter('-pair&stance=24');
      assert.equal((await opening('4', 'legs', 237)).kickReady, true);
      await key('f');
      await step(220);
      await contact('toe');
      await step(340);
      await hold('w', 1100);
      await step(1800, 20);
      const exposed = await combat();
      assert.ok(exposed.enemies[0].proneFinishable && exposed.incomingAxes === 1);
      assert.equal(exposed.clock.simTimeMs, 7870);
    };
    await expose();
    await key('f');
    await step(410);
    await contact('tip');
    await capture('pair-finish');
    const swapped = await combat();
    assert.deepEqual(swapped.enemies.map(e => [e.uid, e.hp]), [['E2', 280], ['E1', 105]]);
    assert.equal(swapped.hp, 100);
    await step(340);
    const hurt = await combat();
    assert.deepEqual([hurt.hp, hurt.knife, hurt.incomingAxes], [81, 42, 0]);
    await release();
    assert.match(await review.innerText(), /补刀命中[\s\S]*飞斧命中/);
    await capture('pair-review');
    const dodge = async () => {
      await expose();
      await hold('e', 750);
      const evaded = await combat();
      assert.equal(evaded.clock.simTimeMs, hurt.clock.simTimeMs);
      assert.deepEqual([evaded.hp, evaded.knife, evaded.incomingAxes], [100, 60, 0]);
      const prone = evaded.enemies.find(e => e.uid === 'E1');
      assert.deepEqual([prone.hp, prone.proneFinishable], [181, true]);
    };
    // The opening briefly survives the dodge. Compare the same F input
    // immediately after releasing E and 180 ms later.
    await dodge();
    await key('f');
    await step(750);
    const delayed = await combat();
    assert.deepEqual([delayed.hp, delayed.knife, delayed.enemies.find(e => e.uid === 'E1').hp], [100, 42, 105]);
    await release();
    assert.match(await review.innerText(), /飞斧离手[\s\S]*蹲避[\s\S]*补刀命中/);
    await capture('pair-dodge-finish');
    await dodge();
    await step(180);
    assert.equal((await combat()).enemies.find(e => e.uid === 'E1').proneFinishable, false);
    await key('f');
    await step(750);
    const late = await combat();
    assert.deepEqual([late.hp, late.knife, late.enemies.find(e => e.uid === 'E1').hp], [100, 60, 181]);
    await release();
    assert.match(await review.innerText(), /飞斧离手[\s\S]*蹲避[\s\S]*补刀时机结束/);
    await capture('pair-evade');
    await enter('-pair&focus=0');
    const tunnel = await counter(false, true);
    assert.deepEqual(tunnel.enemies.map(e => [e.uid, e.hp]), [['E2', 280]]);
    assert.deepEqual([tunnel.hp, tunnel.knife, tunnel.stats.parries, tunnel.stats.shotsFired], [43, 50, 5, 0]);
    assert.deepEqual(tunnel.stats.injuries.map(e => e.source), Array(3).fill('E2 飞斧'));
    await release();
    await page.getByRole('button', { name: '返回菜单' }).click();
    await page.getByTestId('spectrum-title').waitFor();
    await page.reload();
    await page.getByTestId('spectrum-title').waitFor();
    for (const k of ['drill', 'foe', 'duel3d', 'pressure', 'focus', 'stance']) {
      assert.equal(new URL(page.url()).searchParams.has(k), false, k);
    }
    assert.deepEqual(await saved(), migrated);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
