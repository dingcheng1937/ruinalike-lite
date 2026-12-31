import assert from 'node:assert/strict';
import { demoEntries, drillEntries } from '../fixtures/spectrum-entries.ts';
import { lockMouse } from './corridor-controls.mjs';

// A save from before the warehouse had an explicit unlock flag. Even reading
// it via the regular migration path would write to the original on disk.
async function checkLegacyDemo(browser, url) {
  const name = 'ruinalike_spectrum_meta_v2';
  const value = JSON.stringify({ extractions: 1, supplyPoints: 222 });
  const page = await browser.newPage({
    storageState: { cookies: [], origins: [{ origin: new URL(url).origin, localStorage: [{ name, value }] }] },
  });
  page.setDefaultTimeout(8000);
  const raw = () => page.evaluate(key => localStorage.getItem(key), name);
  try {
    await page.goto(url + '?demo=pack&scenario=starter&from=demos');
    await page.getByTestId('kit-open-stash').waitFor();
    assert.equal(await raw(), value, 'a direct demo must not migrate the real warehouse');
    await page.getByTestId('demo-back-hub').click();
    await page.getByTestId('demo-hub').waitFor();
    assert.equal(await raw(), value, 'the demo hub must not migrate the real warehouse');
    await page.getByTestId('demo-hub-exit').click();
    await page.getByTestId('spectrum-open-meta').waitFor();
    const migrated = JSON.parse(await raw());
    assert.equal(migrated.unlocked, true);
    assert.equal(migrated.supplyPoints, 222);
    assert.equal(migrated.extractions, 1);
  } finally {
    await page.close();
  }
}

// Keep one fresh save throughout the trip. All changes come from the actual menu,
// comparison links and keyboard. A drill must never replace the next formal run.
export async function checkSpectrumEntries(browser, url, isProduction = false) {
  await checkLegacyDemo(browser, url);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  const byId = id => page.getByTestId(id);
  const click = id => byId(id).click();
  const checkControls = async classic => {
    await click('spectrum-open-settings');
    const modal = byId('spectrum-settings-modal');
    const text = await modal.innerText();
    if (classic) assert.match(text, /快速轻击，持枪时也可使用/);
    else {
      assert.match(text, /切换空手与持械.*左键出拳/);
      assert.match(text, /弩左键发射.*自动上弦/);
    }
    await modal.getByRole('button', { name: '关闭' }).click();
  };
  const query = () => new URL(page.url()).searchParams;
  const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text()));
  const ready = async () => {
    await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
    await byId('capture-mouse').waitFor();
    await page.evaluate(() => window.advanceTime(0));
    return state();
  };
  const checkDrill = async (name, focus = false) => {
    const s = await ready();
    assert.ok(s.combat.drill, name);
    assert.equal(s.combat.realtime, undefined, name);
    assert.equal(s.combat.extractionHud, undefined, name);
    assert.equal(s.combat.extractionImpacts, undefined, name);
    assert.equal(s.handPose, undefined, name);
    if (name === 'crowd') {
      assert.equal(s.combat.enemies.length, Number(query().get('enemies') ?? 4));
      assert.equal(s.combat.slots.length, query().get('loadout') === 'full' ? 6 : 5);
    }
    if (name.startsWith('action-')) {
      assert.equal(s.combat.actionModel, query().get('model') === 'legacy' ? 'legacy' : 'unified');
    }
    await lockMouse(page);
    if (focus) {
      const before = s.visorMode;
      await page.keyboard.press('F4');
      assert.equal((await state()).rpgCombatMode, !before);
    }
    await page.keyboard.press('Tab');
    const chip = byId('drill-' + drillEntries[name]);
    await chip.waitFor();
    assert.equal(await page.getByTestId(/^drill-\d+$/).count(), Object.keys(drillEntries).length,
      'register every pause menu practice, including new ones');
    assert.match(await chip.getAttribute('class'), /\bis-active\b/, 'wrong practice for ' + name);
  };
  const saved = () => page.evaluate(() => [
    'ruinalike_spectrum_prologue_v1', 'ruinalike_fps_run_record_v1', 'ruinalike_spectrum_meta_v2',
  ].map(key => localStorage.getItem(key)));
  try {
    // The original 7x4 kits are quick entries into classic prep, not the 4x4
    // extraction starter. Also protect the old melee modifier on practice URLs.
    for (const route of ['?kit', '?kit=melee', '?kit=melee&classic=1']) {
      await page.goto(url + route);
      await byId('run-prep').waitFor();
      const kit = await state();
      assert.equal(kit.mode, 'classic', route);
      assert.equal(kit.carryMax, 28, route);
      assert.equal(kit.activePreset, route === '?kit' ? null : 'melee');
      assert.ok(kit.layout.some(item => item.id === (route === '?kit' ? 'sls_pistol' : 'steel_pipe')));
      assert.equal(await byId('run-quick-starter').count(), 0);
      await click('spectrum-exit-title');
      await byId('spectrum-title').waitFor();
      assert.equal(query().has('kit'), false);
    }
    await page.goto(url + '?classic=1&seed=17');
    await byId('title-advanced').locator('summary').click();
    await click('spectrum-open-demos');
    await click('demo-launch-pack-starter');
    assert.equal(query().has('classic'), false);
    await click('demo-back-hub');
    await click('demo-hub-exit');
    await byId('spectrum-title').waitFor();
    await page.reload();
    assert.match(await byId('title-mode-classic').getAttribute('class'), /\bis-active\b/);
    assert.equal(query().get('seed'), '17');
    await checkControls(true);
    await click('spectrum-start-run');
    await byId('run-prep').waitFor();
    assert.equal((await state()).mode, 'classic');
    await page.goto(url + '?drill=squad&kit=melee&room=wide_hall');
    const squad = await ready();
    assert.ok(squad.combat.slots.includes('steel_pipe'));
    await checkDrill('squad', true);

    await page.goto(url + '?drill=crowd&enemies=6&loadout=full&room=wide_hall&from=demos');
    await checkDrill('crowd');
    assert.equal((await state()).combat.movement.lines.roomId, 'wide_hall');
    await click('spectrum-pause-exit');
    await byId('demo-hub').waitFor();
    assert.deepEqual(Object.fromEntries(query()), { demos: '1' }, 'previous practice must not override another preset');
    await click('demo-launch-crowd4');
    await checkDrill('crowd');
    await page.goto(url + '?drill=action-mixed&model=legacy');
    await checkDrill('action-mixed');

    await page.goto(url + '?seed=42');
    const initial = await saved();
    await checkControls(false);
    await byId('title-advanced').locator('summary').click();
    await click('spectrum-open-demos');
    await byId('demo-hub').waitFor();
    const buttons = await page.locator('[data-testid^="demo-launch-"]').evaluateAll(
      nodes => nodes.map(node => node.dataset.testid.slice('demo-launch-'.length)),
    );
    assert.deepEqual(buttons.sort(), Object.keys(demoEntries).sort(), 'register every Demo Hub action');
    for (const [id, route] of Object.entries(demoEntries)) {
      await click('demo-launch-' + id);
      const expected = new URLSearchParams(route);
      const drill = expected.get('drill');
      if (drill === 'sector04') {
        const s = await ready();
        assert.equal(s.combat.realtime, true);
        assert.equal(s.handPose, expected.has('hands') ? 'pistol-low' : undefined);
        assert.equal(s.combat.enemies.length, 3);
      } else if (drill === 'movement') {
        await byId('movement-drill').waitFor();
        // This screen mounts before its textures decode. Its snapshot and the
        // Escape listener are installed together only when the scene is ready.
        await page.waitForFunction(() => window.render_game_to_text &&
          JSON.parse(window.render_game_to_text()).mode === 'movement');
      } else if (drill) {
        await checkDrill(drill, drill === 'action-mixed');
      } else if (expected.has('scenario')) {
        await byId('demo-pack-sandbox').waitFor();
        assert.match(await byId('demo-pack-' + expected.get('scenario')).getAttribute('class'), /\bis-active\b/);
      } else {
        const stage = expected.get('stage');
        await byId('run-' + stage).waitFor();
        assert.equal((await state()).phase, stage);
        if (stage === 'extract') {
          await click('run-extract-now');
          await byId('run-ended').waitFor();
          const result = await state();
          assert.equal(result.record.runs, 1);
          assert.equal(result.meta.extractions, 1);
          assert.ok(result.extractionSettlement.stashedCount > 0);
          await click('end-upgrade-bladeTier');
          assert.equal((await state()).meta.upgrades.bladeTier, 1);
          assert.deepEqual(await saved(), initial, 'demo extraction or upgrade wrote to a real save');
          await click('demo-eco-extract');
          await byId('run-extract').waitFor();
          assert.equal((await state()).record.runs, 0);
          assert.equal((await state()).meta.unlocked, false);
          await click('run-extract-now');
          assert.equal((await state()).meta.extractions, 1);
        }
      }
      for (const [key, value] of expected) assert.equal(query().get(key), value, id + ' ' + key);
      assert.equal(query().get('from'), 'demos');
      if (drill === 'sector04') await page.getByText('返回菜单', { exact: true }).click();
      else if (drill === 'movement') await page.keyboard.press('Escape');
      else if (drill) await page.getByRole('button', { name: /返回 DEMO 检视台/ }).click();
      else await click('demo-back-hub');
      await byId('demo-hub').waitFor().catch(cause => {
        throw new Error('Failed to return from ' + id + ' at ' + page.url(), { cause });
      });
      assert.deepEqual(Object.fromEntries(query()), { seed: '42', demos: '1' }, 'leaked options from ' + id);
      assert.deepEqual(await saved(), initial, 'save changed in ' + id);
    }
    await click('demo-hub-exit');
    await click('spectrum-start-run');
    const first = await ready();
    assert.equal(first.combat.activeWeaponId, 'unarmed');
    assert.equal(first.combat.enemies.length, 1);
    assert.equal(first.combat.enemies[0].hp, 40, 'the first enemy must not inherit RPG health');
    assert.equal(first.carryMax, 16);
    assert.equal(first.visorMode, false);
    assert.equal(first.rpgCombatMode, false);
    assert.equal(first.combat.extractionHud, undefined);
    assert.equal(first.handPose, undefined);

    // Compare two optional views, then leave the lab. Keep a deliberate visor
    // preference, but the old hit feedback switch belongs to this encounter only.
    await page.goto(url + '?drill=sector04&foe=duel&hud=split&hands=1&impact=0&visor=1&from=demos');
    await ready();
    await click('sector-compare');
    await ready();
    assert.equal(query().get('impact'), '0');
    await page.getByText('返回菜单', { exact: true }).click();
    await byId('demo-hub').waitFor();
    assert.deepEqual(Object.fromEntries(query()), { demos: '1', visor: '1' });
    await click('demo-launch-action-mixed');
    await checkDrill('action-mixed', true);
    await click('spectrum-pause-exit');
    await byId('demo-hub').waitFor();
    assert.equal(query().get('visor'), '1');

    // Old direct links must also work without visiting the menu.
    for (const name of Object.keys(drillEntries)) {
      await page.goto(url + (name ? '?drill=' + name : '?drill'));
      await checkDrill(name);
    }
    // The two other pages in the same build share FieldKit or SpectrumRunView.
    await page.goto(url + 'embers.html?seed=211');
    await click('empty-start');
    await byId('run-prep').waitFor();
    assert.equal((await state()).phase, 'prep');
    const currentEmbers = () => page.evaluate(() => localStorage.getItem('embers.field.v1'));
    const stock = await currentEmbers();
    assert.ok(stock, 'empty start creates a real expedition checkpoint');
    await page.goto(url + 'embers.html?legacy');
    if (isProduction) {
      await byId('empty-start').waitFor();
      assert.equal(await page.locator('#begin').count(), 0, 'the historical JS demo is development-only');
    } else {
      await page.locator('#begin').click();
      await page.locator('#make-knife').waitFor();
      await page.locator('#fight').waitFor();
      assert.equal(await byId('run-prep').count(), 0);
    }
    assert.equal(await currentEmbers(), stock, 'the old bookmark must preserve the shared expedition save');
    await page.goto(url + 'survival.html?seed=42');
    await page.locator('#start-btn').click();
    const defense = await ready();
    assert.equal(defense.combat.extractionHud, undefined);
    assert.equal(defense.handPose, undefined);
    assert.ok(defense.combat.enemies.length);
    await lockMouse(page);
    await page.keyboard.press('Tab');
    await click('spectrum-pause-exit');
    await page.locator('#start-btn').waitFor();
    assert.deepEqual(await saved(), initial);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
