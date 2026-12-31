import { exerciseYard } from './spectrum-yard.mjs';
import { exerciseMeleeTrial } from './spectrum-melee-trial.mjs';
import { lockMouse, fireMouse, turnMouse } from './corridor-controls.mjs';
// Run after pnpm build:spectrum. Exercise public controls only, in a fresh context.
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';

export async function checkMelee(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 660 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const open = (query) => page.goto(url + query, { waitUntil: 'networkidle' });
  const ready = () => page.waitForFunction(() => window.__fpsRunDebug().assetsReady);
  const click = (id) => page.getByTestId(id).click({ timeout: 5000 });
  const step = (ms) =>
    page.evaluate((t) => {
      if (t) window.advanceTime(t);
      return window.__fpsRunDebug();
    }, ms);
  const press = (key) => page.keyboard.press(key);
  // A shot's mechanical cooldown must not swallow a subsequent knife click.
  await open('?drill=firearms');
  await ready();
  await step(16);
  await lockMouse(page);
  await press('4');
  await page.mouse.down({ button: 'right' });
  const rifle = (await step(890)).combat;
  assert.equal(rifle.activeWeaponId, 'm24_sniper');
  await fireMouse(page);
  await page.mouse.up({ button: 'right' });
  const cycled = (await step(0)).combat;
  assert.equal(cycled.ammo.mag, rifle.ammo.mag - 1);
  assert.ok(cycled.cycleRemaining > 0);
  await press('5');
  const knife = (await step(140)).combat;
  assert.equal(knife.activeWeaponId, 'combat_knife');
  await fireMouse(page);
  const slash = (await step(0)).combat;
  assert.equal(slash.stamina, knife.stamina - 14);
  assert.ok(slash.recoveringMelee && slash.knifeSlashTimer > 0);
  await fireMouse(page);
  assert.equal((await step(0)).combat.stamina, slash.stamina);

  await open('?drill=yard');
  await exerciseYard(page);
  // Compare the identities shown by the sight with the actual damage recipients.
  for (const [slot, count] of [['1', 3], ['2', 2], ['3', 1]]) {
    await open('?drill=squad&kit=melee&room=wide_hall');
    await ready();
    await step(16);
    await lockMouse(page);
    await press(slot);
    assert.deepEqual((await step(17)).combat.meleeTargets, []);
    await page.keyboard.down('w');
    let before = (await step(790)).combat;
    for (let i=0;slot==='3' && i<14 && !before.meleeTargets.length;i++) before=(await step(50)).combat;
    await page.keyboard.up('w');
    assert.equal(before.meleeTargets.length, count);
    await fireMouse(page);
    const after = (await step(0)).combat;
    const hit = after.enemies.filter(e => e.hp < before.enemies.find(b => b.uid === e.uid).hp);
    assert.deepEqual(hit.map(e => e.uid).sort(), before.meleeTargets.sort());
  }
  // Follow a parry and kick with the selected tool, even if another key is pressed mid-swing.
  for (const [slot, kind, cost] of [['1', 'axe', 6], ['2', 'pipe', 4]]) {
    await open('?drill=melee&kit=melee&room=wide_hall');
    await ready();
    await step(16);
    await lockMouse(page);
    await press(slot);
    let enemy;
    for (let i = 0; i < 60 && !enemy?.attack; i++) enemy = (await step(70)).combat.enemies[0];
    assert.ok(enemy.attack, kind);
    await step(enemy.attack.windupMs - enemy.chargeMs - 120);
    await press('Space');
    const parried = (await step(210)).combat;
    assert.equal(parried.stats.parries, 1);
    await press('f');
    await step(600);
    await page.keyboard.down('w');
    const close = (await step(900)).combat;
    await page.keyboard.up('w');
    assert.ok(close.enemies[0].proneFinishable);
    await press('f');
    await step(100);
    await press('3');
    const wind = (await step(250)).combat;
    assert.equal(wind.interaction?.finishKind, kind);
    assert.equal(wind.knife, parried.knife);
    const hit = (await step(115)).combat;
    assert.equal(hit.knife, parried.knife - cost);
    assert.equal(hit.stats.executions, close.stats.executions + 1);
  }
  // Release a heavy swing off-axis with 400 ms left on an incoming fast cut.
  // A crate may absorb the swing and freeze the arm, but must not delay defense.
  await open('?drill=melee&kit=melee&room=wide_hall');
  await ready();
  await step(16);
  await lockMouse(page);
  await press('1');
  await page.keyboard.down('w');
  await page.mouse.down({ button: 'right' });
  let approach = (await step(800)).combat;
  for (let i = 0; i < 24 && !approach.enemies[0].attack; i++)
    approach = (await step(35)).combat;
  await page.keyboard.up('w');
  const incoming = approach.enemies[0];
  assert.equal(incoming.attack?.windupKind, 'fast');
  await step(incoming.attack.windupMs - incoming.chargeMs - 417);
  await turnMouse(page, 72 / approach.lookSensitivity);
  assert.deepEqual((await step(17)).combat.meleeTargets, []);
  await page.mouse.up({ button: 'right' });
  await press('q');
  const overlap = (await step(200)).combat;
  assert.ok(overlap.defenseLocked && overlap.enemies[0].parryWindow);
  await press('Space');
  assert.equal((await step(0)).combat.tactical.guardHeld, false);
  const returning = (await step(136)).combat;
  assert.ok(returning.recoveringMelee && !returning.defenseLocked && returning.enemies[0].parryWindow);
  await page.keyboard.down('Space');
  const counter = (await step(130)).combat;
  await page.keyboard.up('Space');
  assert.equal(counter.stats.parries, 1);
  assert.equal(counter.hp, 100);
  await step(280);
  await press('f');
  assert.equal((await step(130)).combat.interaction?.kind, 'kick');

  for (const reduced of [false, true]) {
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await open('?drill=melee&kit=melee&room=wide_hall');
    await ready();
    await step(16);
    await lockMouse(page);
    await press('3');
    await page.keyboard.down('w');
    for (let i = 0; i < 16; i++) {
      if ((await step(60)).combat.enemies[0].distance <= 1.63) break;
    }
    // At knife reach the enemy has begun its tell. Interrupt, then follow the knockback.
    await press('v');
    const hit = (await step(0)).combat;
    assert.equal(hit.knife, 58);
    assert.equal(hit.meleeStopMs, reduced ? 0 : 100);
    assert.equal(hit.reacting.length, reduced ? 0 : 1);
    if (!reduced) await press('v');
    const feedback = (await step(16)).combat;
    assert.equal(feedback.buffered, reduced ? undefined : 'light');
    assert.equal(feedback.trauma > 0, !reduced);
    assert.equal(feedback.camera.shakeX, 0);
    assert.equal(feedback.camera.shakeY, 0);
    await press('Space');
    const locked = (await step(55)).combat;
    assert.equal(locked.tactical.guardHeld, false);
    assert.equal(locked.knife, 58);
    const follow = (await step(260)).combat;
    await page.keyboard.up('w');
    assert.equal(follow.knife, reduced ? 58 : 56);
    assert.equal(follow.buffered, undefined);
    await step(115);
    await page.keyboard.down('Space');
    const guard = (await step(16)).combat;
    assert.equal(guard.knifeSlashTimer, 0);
    assert.ok(guard.tactical.guardHeld);
    await page.keyboard.up('Space');
    await press('2');
    await page.mouse.down({ button: 'right' });
    await page.keyboard.down('w');
    await step(360);
    await page.keyboard.up('w');
    const charging = (await step(0)).combat;
    assert.ok(charging.meleeCharge.ready);
    await page.mouse.up({ button: 'right' });
    const smash = (await step(0)).combat;
    assert.equal(smash.knife, 56);
    assert.equal(smash.stamina, charging.stamina - charging.meleeCharge.cost);
    assert.equal(smash.meleeCharge, undefined);
    assert.equal(smash.meleeStopMs, reduced ? 0 : 100);
  }
  await open('?drill=squad&kit=melee&room=wide_hall');
  await ready();
  await step(16);
  await lockMouse(page);
  const right = { button: 'right' };
  await page.mouse.down(right);
  await step(150);
  await page.mouse.up(right);
  assert.equal((await step(0)).combat.stamina, 100);
  await page.mouse.down(right);
  await step(850);
  assert.equal((await step(0)).combat.meleeCharge.cost, 54);
  assert.ok(await page.getByTestId('melee-charge').isVisible());
  await page.keyboard.down('Space');
  await page.mouse.up(right);
  await page.keyboard.up('Space');
  assert.equal((await step(16)).combat.stamina, 100);
  assert.ok(!(await page.getByTestId('melee-charge').isVisible()));
  await page.mouse.down(right);
  await step(300);
  await press('3');
  await page.mouse.up(right);
  assert.equal((await step(0)).combat.stamina, 100);
  await page.keyboard.down('v');
  assert.equal((await step(0)).combat.stamina, 86);
  await step(400);
  await page.keyboard.up('v');
  assert.ok((await step(0)).combat.stamina >= 85);
  await page.mouse.down(right);
  await step(400);
  await press('Tab');
  await page.mouse.up(right);
  assert.equal((await step(0)).combat.meleeCharge, undefined);
  await open('?drill=melee&kit=melee&room=wide_hall');
  await ready();
  await step(16);
  await lockMouse(page);
  await page.mouse.down(right);
  await step(850);
  await page.evaluate(() => window.__fpsVirtualLock.exit());
  await page.mouse.up(right);
  const lost = (await step(16)).combat;
  assert.equal(lost.stamina, 100);
  assert.equal(lost.meleeCharge, undefined);
  await lockMouse(page);
  await press('3');
  await page.mouse.down(right);
  await step(850);
  await page.mouse.up(right);
  assert.equal((await step(0)).combat.stamina, 64);
  await step(450);
  await page.mouse.down(right);
  await step(830);
  await page.mouse.up(right);
  await step(450);
  for (let i = 0; i < 3; i++) {
    await press('v');
    await step(320);
  }
  const low = (await step(16)).combat;
  assert.ok(low.stamina >= 5 && low.stamina < 14);
  assert.match(await page.getByTestId('melee-hud').innerText(), /仅可精防/);
  await press('v');
  assert.match((await step(16)).combat.meleeWarning, /体力不足/);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open('?kit=melee');
  assert.equal((await step(0)).activePreset, 'melee');
  const battles = [];
  for (let stage = 0; stage < 3; stage++) {
    await click('run-start-combat');
    await ready();
    await page.evaluate(() => window.advanceTime(0));
    await lockMouse(page);
    let state = await step(20);
    await page.keyboard.down('w');
    let guard = 0;
    for (let i = 0; i < 600 && state.combat && !state.combat.outcome; i++) {
      const c = state.combat;
      if (c.grabbed) await press('f');
      else if (!c.interaction) {
        if (!c.tactical.moving) {
          await page.keyboard.up('w');
          await page.keyboard.down('w');
        }
        if (c.knife < 3) await press(c.activeWeaponId === 'hand_axe' ? '2' : '3');
        if (guard) {
          if (!--guard) await page.keyboard.up('Space');
        } else if (!c.defenseLocked && !c.guardRecoveryMs && c.enemies.some(e => e.parryWindow)) {
          await page.keyboard.down('Space');
          await page.mouse.up(right);
          guard = 6;
        } else if (c.enemies.some(e => e.executable)) {
          await page.mouse.up(right);
          await press('f');
        } else if (!c.recoveringMelee) {
          if (c.meleeCharge) {
            if (c.meleeCharge.power === 1 && c.meleeTargets.length) await page.mouse.up(right);
          } else if (c.activeWeaponId === 'hand_axe' && c.knife >= 6 && c.stamina >= 54) {
            await page.mouse.down(right);
          } else if (c.meleeTargets.length) await fireMouse(page);
        }
      }
      state = await step(50);
    }
    await page.keyboard.up('Space');
    await page.mouse.up(right);
    await page.keyboard.up('w');
    assert.equal(state.combat?.outcome, 'victory');
    assert.equal(state.combat.stats.shotsFired, 0);
    battles.push([state.combat.activeWeaponId, state.hp, state.combat.knife]);
    if (stage === 2) break;
    await click('run-to-draft');
    await click('run-draft-skip');
    await click('run-route-0');
  }
  await page.getByTestId('run-ended').waitFor({ timeout: 5000 });
  const end = await step(0);
  assert.equal(end.outcome, 'victory');
  assert.equal(end.stagesCleared, 3);
  assert.equal(end.seed, 17);
  assert.equal(battles.at(-1)[1], 81, 'P1 seed 17 classic melee baseline');
  await exerciseMeleeTrial(page, { open, ready, step });
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS melee', end.seed, battles);
}

// Keep the historical command working as well as the shared Spectrum runner.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await preview({
    configFile: 'apps/spectrum-breach/vite.config.ts',
    preview: { host: '127.0.0.1', port: 0, open: false },
  });
  let browser;
  try {
    browser = await chromium.launch({ args: ['--disable-webgl'] });
    await checkMelee(browser, server.resolvedUrls.local[0]);
  } finally {
    await browser?.close();
    await server.close();
  }
}
