import assert from 'node:assert/strict';
import path from 'node:path';
import { aimAt, fireMouse, lockMouse } from './corridor-controls.mjs';

// Observe the shared run debug snapshot, but drive the whole chapter through player input.
export async function checkPrologue(browser, url, runDir) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    const byId = (id) => page.getByTestId(id);
    const click = (id) => byId(id).click({ timeout: 6000 });
    const shot = (name) => page.screenshot({ path: path.join(runDir, 'prologue-' + name + '.png') });
    const debug = () => page.evaluate(() => window.__fpsRunDebug());
    const step = (ms) => page.evaluate((t) => window.advanceTime(t), ms);
    const receipt = () => page.evaluate(() => localStorage.getItem('ruinalike_spectrum_prologue_v1'));
    const pauseExit = async () => {
      await page.keyboard.press('Tab');
      await click('spectrum-pause-exit');
      await byId('spectrum-title').waitFor();
    };
    const ready = async (weapon) => {
      await byId('run-combat').waitFor({ timeout: 6000 });
      await page.waitForFunction(() => window.__fpsRunDebug().assetsReady);
      const state = await debug();
      assert.equal(state.combat.activeWeaponId, weapon);
      assert.equal(state.combat.extractionHud, undefined);
      assert.equal(state.combat.extractionImpacts, undefined);
      assert.equal(state.handPose, undefined);
      assert.equal(state.rpgCombatMode, false);
      assert.equal(state.combat.enemies.length, 1);
      assert.equal(state.record.runs, 0);
      assert.equal(state.meta.unlocked, false);
      return state.combat;
    };
    const target = () => page.evaluate(() => {
      const combat = window.__fpsRunDebug().combat;
      const foe = combat?.enemies[0];
      if (!foe || combat.outcome) return null;
      return {
        point: combat.partPoint(foe.uid, 'body'),
        finish: foe.proneFinishable || foe.executable,
        grabbed: combat.grabbed,
        fists: combat.fists,
        recovering: combat.recoveringMelee || !!combat.interaction,
        distance: foe.distance,
      };
    });
    // V now puts the weapon away. Use the regular left strike to conserve ammunition.
    const finishFight = async (weapon = 'unarmed') => {
      await page.keyboard.down('KeyW');
      for (let i = 0; i < 100; i++) {
        const foe = await target();
        if (!foe) break;
        if (foe.grabbed || foe.finish) {
          await page.keyboard.press('KeyF');
        } else if (!foe.recovering) {
          if (foe.point) await aimAt(page, foe.point);
          if (foe.distance < 1.65) {
            if (!foe.fists) await page.keyboard.press('KeyV');
            await fireMouse(page);
          }
        }
        await step(120);
      }
      await page.keyboard.up('KeyW');
      // advanceTime stops requestAnimationFrame. The final kick or stomp may
      // already have dealt lethal damage but still be playing its recovery.
      if ((await debug()).combat?.interaction) await step(1100);
      try {
        await click('prologue-next');
      } catch (error) {
        const { phase, combat: c, latestReport } = await debug();
        await shot('stalled-' + weapon);
        console.error(weapon, phase, c && {
          hp: c.hp, ammo: c.ammo, foe: c.enemies[0], position: c.movement?.position,
        }, latestReport?.stageLabel);
        throw error;
      }
    };

    await page.goto(url + '?seed=42', { waitUntil: 'networkidle' });
    assert.match(await byId('title-survival-overview').innerText(), /序章/);
    assert.equal(await byId('title-replay-prologue').count(), 0);
    await click('spectrum-start-run');
    const initial = await ready('unarmed');
    assert.ok(initial.fists);
    assert.match(await byId('prologue-briefing').innerText(), /左键出拳/);
    await shot('unarmed');
    await lockMouse(page);
    await fireMouse(page);
    await step(90);
    assert.ok((await debug()).combat.stamina < initial.stamina);
    await page.keyboard.press('Tab');
    await click('prologue-retry');
    const retried = await ready('unarmed');
    assert.equal(retried.stamina, initial.stamina);
    assert.equal(retried.hp, initial.hp);
    assert.equal((await debug()).placedWeapons, 0);
    await lockMouse(page);
    await finishFight();

    const expectedAmmo = new Map();
    for (const weapon of ['bow', 'crossbow', 'sls_pistol']) {
      await byId('run-prep').waitFor({ timeout: 6000 });
      if (weapon === 'bow') await shot('workbench');
      const depart = byId('run-start-combat');
      for (let i = 0; i < 10 && await depart.isDisabled(); i++) {
        await click('prologue-action');
      }
      assert.ok(await depart.isEnabled(), 'complete guided preparation for ' + weapon);
      await click('run-start-combat');
      const armed = await ready(weapon);
      if (weapon === 'crossbow') assert.match(await byId('prologue-briefing').innerText(), /自动上弦/);
      const total = armed.ammo.mag + armed.ammo.reserve;
      assert.ok(total > 0, weapon + ' must have usable ammunition');
      expectedAmmo.set(armed.ammoId, total - 1);
      await lockMouse(page);
      if (armed.ammo.mag === 0) {
        await page.keyboard.press('KeyR');
        await step(2100);
      }
      await page.mouse.down({ button: 'right' });
      await step(520);
      if (weapon === 'bow') {
        await page.mouse.down();
        await step(840);
      }
      const foe = await target();
      assert.ok(foe?.point, 'target in view for ' + weapon);
      await aimAt(page, foe.point);
      await step(60);
      if (weapon === 'bow') await page.mouse.up();
      else await fireMouse(page);
      await page.mouse.up({ button: 'right' });
      await step(150);
      await finishFight(weapon);
    }

    await click('run-draft-skip');
    await click('run-shop-leave');
    await byId('run-prep').waitFor();
    const packed = await debug();
    await click('run-start-combat');
    await byId('prologue-finish').waitFor();
    await shot('lift');
    await click('prologue-finish');
    await byId('run-prep').waitFor();
    const first = await debug();
    const layout = ({ layout, bags, storage, tray, ammoInCase }) => ({ layout, bags, storage, tray, ammoInCase });
    assert.deepEqual(layout(first), layout(packed));
    assert.equal(first.seed, 42);
    assert.equal(first.stageIndex, 0);
    assert.equal(first.stagesCleared, 0);
    assert.equal(first.hp, 100);
    assert.equal(first.record.runs, 0);
    assert.equal(first.meta.unlocked, false);
    const pending = JSON.parse(await receipt());
    const inventory = [...pending.placed, ...pending.tray];
    const count = (id) => inventory.reduce((n, item) => n + (item.id === id ? item.count ?? 1 : 0), 0);
    for (const id of ['simple_knife', 'bow', 'crossbow', 'sls_pistol']) {
      assert.equal(count(id), 1, 'carry one ' + id);
    }
    for (const [id, remaining] of expectedAmmo) assert.equal(count(id), remaining, id);
    assert.equal(count('arrow'), 3);

    await page.reload();
    // Neither a full demo bag nor leaving an optional practice run may consume
    // the real one-time handoff. Reload to verify the persisted receipt as well.
    await byId('title-advanced').locator('summary').click();
    await click('spectrum-open-demos');
    await click('demo-launch-pack-overflow');
    await byId('demo-pack-sandbox').waitFor();
    await click('demo-pack-starter');
    await click('demo-back-hub');
    await click('demo-launch-sector04-hands');
    await byId('capture-mouse').waitFor();
    await page.getByText('返回菜单', { exact: true }).click();
    await click('demo-hub-exit');
    assert.deepEqual(JSON.parse(await receipt()), pending);
    assert.match(await byId('spectrum-start-run').innerText(), /继续整备/);
    await page.reload();
    await click('spectrum-start-run');
    await byId('run-prep').waitFor();
    assert.deepEqual(layout(await debug()), layout(first));
    await click('run-start-combat');
    await byId('run-combat').waitFor();
    assert.equal(await receipt(), 'done');
    await lockMouse(page);
    await pauseExit();
    await click('title-replay-prologue');
    await ready('unarmed');
    await lockMouse(page);
    await pauseExit();
    assert.equal(await receipt(), 'done');
    await click('spectrum-start-run');
    await byId('run-prep').waitFor();
    const next = await debug();
    assert.equal(next.placedWeapons, 0);
    assert.equal(next.tray.length, 6);
    assert.deepEqual(next.record, first.record);
    assert.deepEqual(next.meta, first.meta);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
