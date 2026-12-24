import { lockMouse, aimAt } from './corridor-controls.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';

// Only read projected targets and clock state. All actions use game controls.
export async function playThreeBattles(page, runDir) {
  const debug = () => page.evaluate(() => window.__fpsRunDebug());
  const click = id => page.getByTestId(id).click();
  const step = ms => page.evaluate(ms => window.advanceTime(ms), ms);
  const shot = async name => {
    if (name.startsWith('draft') || name.startsWith('route')) {
      const images = page.locator('.fr-draft-art, .fr-route-img');
      assert.equal(await images.count(), name.startsWith('draft') ? 3 : 2);
      await images.evaluateAll(nodes => Promise.all(nodes.map(image => image.decode())));
    }
    await page.screenshot({path: path.join(runDir, name + '.png')});
  };
  await click('title-preset-scifi_breaker');
  await click('spectrum-start-run');
  const initial = await debug();
  for (let stage = 0; stage < 3; stage++) {
    await click('run-start-combat');
    await page.waitForFunction(() => window.__fpsRunDebug().assetsReady);
    await lockMouse(page);
    const state = await debug();
    assert.equal(state.stageIndex, stage);
    assert.equal(state.combat.room, ['loading', 'corridor', 'junction'][stage]);
    const slot = state.combat.slots.indexOf('helios_laser') + 1;
    assert.ok(slot > 0);
    await page.keyboard.press('Digit' + slot);
    await page.mouse.down({button:'right'});
    await step(500);
    if (stage === 2) await shot('final-battle');
    await page.keyboard.down('Shift');
    await page.mouse.down();
    for (let i = 0; i < 120; i++) {
      const aim = await page.evaluate(() => {
        const c = window.__fpsRunDebug().combat;
        if (!c || c.outcome) return null;
        for (const enemy of c.enemies.sort((a,b) => a.distance - b.distance)) {
          for (const part of ['head','body','legs']) {
            const p = c.partPoint(enemy.uid, part);
            if (p && p.x > 0 && p.y > 0 && p.x < innerWidth && p.y < innerHeight && c.partAt(p.x,p.y)) return p;
          }
        }
        return {};
      });
      if (!aim) break;
      if (aim.x) await aimAt(page, aim);
      await step(100);
    }
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await page.mouse.up({button:'right'});
    const after = await debug();
    if (after.combat && after.combat.outcome !== 'victory') {
      await shot('failed-assault');
      assert.fail(JSON.stringify({
        stage, hp: after.hp, weapon: after.combat.activeWeaponId, stats: after.combat.stats,
        enemies: after.combat.enemies.map(e => [e.hp, e.distance]),
      }));
    }
    if (stage === 2) break;
    await click('run-to-draft');
    await shot('draft-' + stage);
    await click(stage ? 'run-draft-skip' : 'run-draft-0');
    const route = await debug();
    assert.equal(route.routes.length, 2);
    await shot('route-' + stage);
    await click('run-route-0');
    if (stage === 0) {
      assert.ok(route.latestReport.draftTitle);
      const item = route.tray.at(-1).id;
      await page.locator('[data-zone="store"] [data-item="' + item + '"]').first().dblclick();
      const equipped = await debug();
      assert.ok(!equipped.tray.some(t => t.id === item));
      assert.ok(equipped.links > initial.links, 'auto-placement must find an active star');
      await shot('second-prep');
    }
  }
  await page.getByTestId('run-ended').waitFor();
  await shot('victory');
  const won = await debug();
  assert.equal(won.outcome, 'victory');
  assert.equal(won.stagesCleared, 3);
  assert.ok(won.latestReport.report.reactionSide.shotsHit > 0, 'beam hits count in the report');
  assert.equal(won.record.wins, initial.record.wins + 1);
  assert.equal(won.record.runs, initial.record.runs + 1);
  await click('run-random-restart');
  const fresh = await debug();
  assert.notEqual(fresh.seed, won.seed);
  assert.equal(fresh.hp, 100);
  assert.equal(fresh.knife, 60);
  assert.equal(fresh.stagesCleared, 0);
  assert.equal(fresh.latestReport, null);
  await page.reload({waitUntil:'networkidle'});
  await click('spectrum-start-run');
  assert.deepEqual((await debug()).record, won.record);
  await click('spectrum-exit-title');
  return won.record;
}
