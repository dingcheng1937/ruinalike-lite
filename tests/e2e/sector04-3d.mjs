import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from 'playwright';
import { checkNightShift } from './sector04-night.mjs';
import { checkNightPair } from './sector04-night-pair.mjs';
import { checkPaper } from './sector04-paper.mjs';
import { aimAt, fireMouse, lockMouse, turnMouse } from './corridor-controls.mjs';

export async function checkDuel3d(noGL, url, runDir) {
  const original = url + '?drill=sector04&foe=duel&hud=split';
  const demo = original + '&duel3d=1';
  const p0 = original + '&duel3d=p0';
  const fallback = await noGL.newPage();
  try {
    for (const version of [demo, p0]) {
      await fallback.goto(version);
      await fallback.getByText('返回原版单挑').click();
      await fallback.getByTestId('capture-mouse').waitFor();
      assert.equal(fallback.url(), original);
    }
    const anatomy = url + '?drill=sector04&foe=anatomy&stance=24';
    await fallback.goto(anatomy + '&duel3d=ps2');
    await fallback.getByText('返回原版枪刀').click();
    await fallback.getByTestId('capture-mouse').waitFor();
    assert.equal(fallback.url(), anatomy);
    await fallback.goto(anatomy + '&duel3d=ps2-pair&rig=disrupt_core');
    await fallback.getByText('返回原版枪刀').click();
    await fallback.getByTestId('capture-mouse').waitFor();
    assert.equal(fallback.url(), anatomy + '&pressure=1&rig=disrupt_core');
    assert.equal(await fallback.getByTestId('pressure').getAttribute('aria-pressed'), 'true');
    await fallback.goto(anatomy + '&duel3d=ps2-paper&mutation=never');
    await fallback.getByText('改用 2D 拾荒者').click();
    await fallback.getByTestId('capture-mouse').waitFor();
    assert.equal(await fallback.getByTestId('mutation-never').getAttribute('aria-pressed'), 'true');
    assert.equal(await fallback.getByTestId('weak').getAttribute('aria-pressed'), 'true');
    await fallback.getByTestId('paper-compare').click();
    await fallback.getByText('返回原版枪刀').click();
    await fallback.getByTestId('capture-mouse').waitFor();
    assert.equal(fallback.url(), anatomy);
  } finally {
    await fallback.close();
  }
  // The same fight must run on the original 2D corridor without WebGL.
  await checkPaper(noGL, url, runDir, true);
  // Use Chromium's full headless mode. The lightweight shell can lack WebGL
  // even with SwiftShader enabled, which would exercise only the fallback twice.
  const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-swiftshader'] });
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
    for (const route of [original, demo, p0]) {
      const spatial = route !== original;
      const prefix = route === p0 ? 'p0-' : '';
      await ready();
      assert.equal(page.url(), route);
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
        assert.equal(!!start.duelScene.exchange, route === p0);
        await shot(prefix + 'room');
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
        if (spatial) await shot(prefix + kind);
      }
      await page.keyboard.down('Space');
      await step(210);
      await page.keyboard.up('Space');
      const after = await state();
      const parry = after.combat;
      if (route === p0) {
        assertClash(after.duelScene.exchange.clash, true, true);
        await shot('p0-heavy-parry');
      }
      assert.equal(parry.stats.parries, 1);
      trace.push([parry.stats.parries, parry.hp, parry.stamina]);
      await key('f');
      await step(180);
      assert.equal((await state()).combat.interaction.kind, 'kick');
      for (const loseLock of [false, true]) {
        await key('t');
        await page.keyboard.down('w');
        await step(380);
        await page.keyboard.up('w');
        await fireMouse(page);
        await step(120);
        await page.keyboard.down('Space');
        await step(20);
        assert.equal((await state()).combat.action.buffered, 'guard');
        if (loseLock) await release();
        await page.keyboard.up('Space');
        if (loseLock) await lockMouse(page);
        await step(510);
        const before = (await state()).combat;
        assert.equal(before.tactical.guardHeld, false);
        await fireMouse(page);
        await step(140);
        const next = (await state()).combat;
        assert.ok(next.action.actionId && next.action.actionId !== before.action.actionId);
        assert.ok(next.stamina < before.stamina);
      }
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
      const blocked = (await state()).combat;
      assert.equal(blocked.duelImpact.kind, 'guard');
      trace.push([blocked.hp, blocked.enemies[0].hp, blocked.stamina, blocked.duelImpact.damage]);
      traces.push(trace);
      if (!spatial) {
        await release();
        await page.getByRole('link', { name: '真 3D 单挑' }).click();
        await page.waitForURL(demo);
      } else if (route === demo) {
        await release();
        await page.getByRole('link', { name: '3D 交锋 P0' }).click();
        await page.waitForURL(p0);
      }
    }
    assert.deepEqual(traces[1], traces[0]);
    assert.deepEqual(traces[2], traces[0]);
    await checkExchange(page, key, step, state, shot);
    await checkWeaponsAndVictory('p0-');
    await release();
    await page.getByRole('link', { name: '上版 3D' }).click();
    await page.waitForURL(demo);
    await ready();
    await lockMouse(page);
    assert.equal((await state()).duelScene.exchange, undefined);
    await checkWeaponsAndVictory('');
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
    const prefs = '&classic=1&seed=17&visor=1';
    await page.goto(p0 + prefs);
    await ready();
    await page.reload();
    await ready();
    assert.ok((await state()).duelScene.exchange);
    await page.getByTestId('duel-p0').click();
    await page.waitForURL(demo + prefs);
    await ready();
    await page.getByTestId('duel-p0').click();
    await page.waitForURL(p0 + prefs);
    await ready();
    await page.getByText('返回菜单').click();
    await page.waitForFunction(() => !location.search.includes('drill='));
    const remaining = new URL(page.url()).searchParams;
    assert.equal(remaining.has('duel3d'), false);
    for (const [key, value] of new URLSearchParams(prefs)) assert.equal(remaining.get(key), value, key);
    await page.goto(p0 + '&impact=0');
    await ready();
    await lockMouse(page);
    await page.keyboard.down('w');
    await step(300);
    await fireMouse(page);
    await step(100);
    await page.keyboard.up('w');
    const plain = await state();
    assert.equal(plain.combat.duelImpact, undefined);
    assert.equal(plain.combat.enemies[0].hp, 232);
    assert.equal(plain.duelScene.exchange.swing.weight, 1, '关闭受击特效时仍有钢管接触');
    await release();
    assert.deepEqual(errors, []);
    await page.close();
    await checkNightShift(browser, url, runDir);
    await checkNightPair(browser, url, runDir);
    await checkPaper(browser, url, runDir);
  } finally {
    await browser.close();
  }

  async function checkWeaponsAndVictory(prefix) {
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
    await shot(prefix + 'strafe');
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
    await shot(prefix + 'crate');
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
    await page.getByTestId('duel-p0').waitFor();
    await shot(prefix + 'victory');
    await lockMouse(page);
    await step(100);
    assert.equal((await state()).combat.enemies[0].hp, 250);
    assert.equal(!!(await state()).duelScene.exchange, !!prefix);
  }
}

function assertClash(clash, parry, heavy) {
  assert.ok(clash, '斧刃到达钢管');
  assert.equal(clash.parry, parry);
  assert.equal(clash.heavy, heavy);
  assert.ok(clash.depth > 0.3, '接触时斧刃留在镜头前方');
  assert.ok(clash.gap < 0.005, '斧刃到钢管表面小于 5 毫米');
  assert.ok(clash.x > 0.2 && clash.x < 0.8 && clash.y > 0.15 && clash.y < 0.75, '接触点留在画面内');
}

function assertPipe(frame, kind, damage) {
  const { swing } = frame.duelScene.exchange;
  assert.equal(frame.combat.duelImpact.kind, kind);
  assert.equal(frame.combat.duelImpact.damage, damage);
  assert.equal(swing.blocked, kind === 'guard');
  assert.equal(swing.weight, 1);
  const error = Math.hypot(1280 * (swing.impact.x - swing.collar.x), 720 * (swing.impact.y - swing.collar.y));
  assert.ok(error < 2, '钢管与实际受击反馈对齐');
}

async function checkExchange(page, key, step, state, shot) {
  for (const [delay, parry, turn] of [[4090, true, 0], [3560, false, 0], [4250, true, -120], [4090, true, 120]]) {
    await key('t');
    await step(delay);
    if (turn) await turnMouse(page, turn);
    await page.keyboard.down('Space');
    if (turn > 0) {
      await step(30);
      await page.keyboard.up('Space');
      await step(4290 - delay - 30);
    } else {
      await step(4290 - delay);
      await page.keyboard.up('Space');
    }
    const first = await state();
    assertClash(first.duelScene.exchange.clash, parry, false);
    assert.equal(first.combat.stats[parry ? 'parries' : 'blocks'], 1);
    assert.equal(first.combat.hp, 100);
    if (parry && !turn) await shot('p0-fast-parry');
    await step(40);
    assertClash((await state()).duelScene.exchange.clash, parry, false);
    await step(60);
    assert.ok((await state()).duelScene.exchange.clash.gap > 0.06, '斧刃受阻后弹离');
  }
  // Even an in-window press cannot catch a swing that falls short.
  await key('t');
  await step(4090);
  await page.keyboard.down('s');
  await page.keyboard.down('Space');
  await step(200);
  const retreat = await state();
  assert.equal(retreat.combat.enemies[0].whiffOpen, true);
  assert.equal(retreat.combat.hp, 100);
  assert.equal(retreat.combat.stats.parries, 0);
  assert.equal(retreat.duelScene.exchange.clash, undefined);
  await page.keyboard.up('s');
  await page.keyboard.up('Space');
  await key('t');
  await fireMouse(page);
  await step(110);
  const miss = await state();
  assert.equal(miss.combat.enemies[0].hp, 250);
  assert.equal(miss.combat.swingContact, 'miss');
  assert.deepEqual(miss.duelScene.exchange, {});
  for (const turn of [0, -55, 55]) {
    await key('t');
    await page.keyboard.down('w');
    await step(300);
    await fireMouse(page);
    await step(90);
    assertPipe(await state(), 'hit', 18);
    await step(390);
    await page.keyboard.up('w');
    if (turn) await turnMouse(page, turn);
    await fireMouse(page);
    await step(90);
    const block = await state();
    assertPipe(block, 'guard', 0);
    assert.equal(block.combat.enemies[0].hp, 232);
    if (!turn) await shot('p0-block');
    await step(40);
    assertPipe(await state(), 'guard', 0);
    await step(80);
    assert.ok((await state()).duelScene.exchange.swing.weight < 0.3);
  }
  await key('t');
  await page.keyboard.down('w');
  await step(470);
  await page.keyboard.up('w');
  await fireMouse(page);
  await step(470);
  await page.mouse.down({ button: 'right' });
  await step(620);
  await page.mouse.up({ button: 'right' });
  await step(110);
  assertPipe(await state(), 'break', 50);
  await shot('p0-break');
  await key('t');
  await step(90);
  const fresh = await state();
  assert.equal(fresh.combat.enemies[0].hp, 250);
  assert.deepEqual(fresh.duelScene.exchange, {});
}
