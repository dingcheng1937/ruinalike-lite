import { lockMouse, aimAt } from './corridor-controls.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const url = process.argv[2] || 'http://127.0.0.1:5176/embers.html';
const browser = await chromium.launch();
const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
p.setDefaultTimeout(7000);
p.on('pageerror', (e) => {
  errors.push(e.message);
  console.error(e.message);
});
p.on('dialog', (d) => d.accept());
await mkdir('artifacts/embers', { recursive: true });
const shot = (name) => p.screenshot({ path: 'artifacts/embers/' + name + '.png' });
const btn = (id) => p.getByTestId(id).click();
const step = (ms) =>
  p.evaluate((t) => {
    window.advanceTime(t);
    return JSON.parse(window.render_game_to_text()).combat;
  }, ms);
const state = () => p.evaluate(() => JSON.parse(window.render_game_to_text()));
const equip = (id) =>
  p
    .locator('.store [data-item="' + id + '"]')
    .first()
    .dblclick();
async function craft(id) {
  await btn('kit-recipes');
  await btn('run-craft-' + id);
}
async function fight() {
  await btn('run-start-combat');
  await p.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
  await lockMouse(p);
  return step(40);
}
async function fire(c) {
  const target = c.enemies.find((e) => !e.ranged) ?? c.enemies[0];
  const aim = async () => {
    const pt = await p.evaluate((uid) => {
      const a = window.__fpsRunDebug().combat;
      return a.partPoint(uid, 'head') ?? a.partPoint(uid, 'body');
    }, target.uid);
    if (pt) await aimAt(p, pt);
  };
  await aim();
  await step(120);
  await aim();
  await step(35);
  await p.mouse.down();
  const held = await step(c.activeWeaponId === 'bow' ? 880 : 60);
  if (c.activeWeaponId === 'bow' && !c.stats.shotsFired) {
    assert.equal(held.draw, 1);
    await shot('bow');
  }
  if (c.activeWeaponId === 'bow') {
    await aim();
    await step(40);
    await aim();
  }
  await p.mouse.up();
  return step(540);
}
try {
  const legacy = [];
  p.on('request', (req) => {
    if (/\/embers\/(run\.ts|fight\.js|paint\.js|Survival\.vue)/.test(req.url()))
      legacy.push(req.url());
  });
  await p.goto(url);
  await p.waitForSelector('[data-testid=empty-start]');
  await shot('title');
  await btn('empty-start');
  await craft('combat_knife');
  await craft('bow');
  await craft('arrow');
  await equip('bow');
  await equip('arrow');
  await equip('combat_knife');
  await shot('opening');
  let c = await fight();
  assert.equal(c.activeWeaponId, 'bow');
  await p.mouse.down({ button: 'right' });
  c = await step(700);
  await p.mouse.down();
  await step(420);
  await p.mouse.up({ button: 'right' });
  await p.mouse.up();
  c = await step(200);
  assert.equal(c.stats.shotsFired, 0);
  await p.mouse.down({ button: 'right' });
  c = await step(650);
  c = await fire(c);
  assert.equal(c.stats.shotsFired, 1);
  assert.equal(c.durability, 3);
  console.log(
    '首箭',
    c.stats.shotsHit,
    c.enemies.map((e) => e.hp),
  );
  await p.mouse.up({ button: 'right' });
  async function exit() {
    assert.equal(c.enemies.length, 0);
    await p.keyboard.press('q');
    await p.keyboard.down('s');
    for (let t = 0; t < 15 && !c.outcome; t++) c = await step(1000);
    await p.keyboard.up('s');
    assert.equal(c.outcome, 'victory');
  }
  await exit();
  await p.waitForSelector('[data-testid=run-prep]');
  assert.equal((await state()).stage, 1);
  await p.reload();
  await p.getByText('继续整备').click();
  assert.equal((await state()).stage, 1);
  for (let k = 1; k <= 4; k++) {
    if (k >= 2) {
      if (k === 3) {
        await p.click('[data-pick=repair]');
      } else {
        await p.click('[data-pick=parts]');
        await craft('pistol_round');
      }
      if (k === 2) {
        for (const id of ['bow', 'arrow', 'combat_knife']) {
          const button = p.locator('.gear [data-item="' + id + '"]');
          if (await button.count()) {
            await button.first().click();
            await btn('run-stow');
          }
        }
        await equip('sls_pistol');
        await equip('pistol_round');
        await equip('combat_knife');
        await p.locator('.gear [data-item=sls_pistol]').click();
        await p.getByText('快拔机构', { exact: false }).first().click();
        await p.selectOption('.ember-controls select', 'laser');
        await equip('laser');
        await shot('sidearm');
      } else if (k === 4) {
        const ammo = p.locator('.gear [data-item=pistol_round]');
        if (await ammo.count()) {
          await ammo.first().click();
          await btn('run-stow');
        }
        await equip('pistol_round');
      }
    }
    if (k >= 2) {
      const med = p.locator('.store [data-item=green_herb]');
      if ((await state()).hp < 78 && (await med.count())) {
        await med.first().click();
        await p
          .getByRole('button', { name: /^治疗 \+/ })
          .first()
          .click();
      }
      const blade = p.locator('.gear [data-item=combat_knife]');
      if (await blade.count()) {
        await blade.click();
        const repair = p.getByText('用铁片修理');
        if (await repair.isEnabled()) await repair.click();
      }
    }
    if (k === 4) {
      for (const item of ['combat_knife', 'laser']) {
        const gear = p.locator('.gear [data-item=' + item + ']');
        if (await gear.count()) {
          await gear.first().click();
          await btn('run-stow');
        }
      }
      await craft('arrow');
      await equip('bow');
      await equip('arrow');
      await p.locator('.gear [data-item=bow]').click();
      await p.getByText('用绳子修理').click();
    }
    console.log(
      '进场',
      k,
      (await state()).stock.placed.map((i) => [i.id, i.count, i.durability]),
    );
    c = await fight();
    if (k >= 2 && c.activeWeaponId !== 'sls_pistol') {
      await p.keyboard.press('2');
      c = await step(400);
    }
    if (k >= 2 && c.ammo && !c.ammo.mag) {
      await p.keyboard.press('r');
      c = await step(1900);
    }
    await p.mouse.down({ button: 'right' });
    c = await step(650);
    for (let n = 0; n < 12 && c.enemies.length; n++) {
      if (!c.ammo.mag && k === 4 && c.activeWeaponId === 'sls_pistol') {
        await p.keyboard.press('2');
        c = await step(680);
      }
      if (!c.ammo?.mag || c.durability === 0 || c.enemies.every((e) => e.ranged)) break;

      c = await fire(c);
      console.log(
        '射击',
        n,
        c.hp,
        c.stats.shotsHit,
        c.enemies.map((e) => e.hp),
      );
    }
    await p.mouse.up({ button: 'right' });
    if (c.enemies.length) {
      // These loadouts carry the knife in the second weapon slot until the last room.
      if (c.knife) {
        await p.keyboard.press('2');
        c = await step(20);
        assert.equal(c.activeWeaponId, 'combat_knife');
      }
      await p.keyboard.press('q');
      await p.keyboard.down('w');
      for (let n = 0; n < 140 && c.enemies.length && !c.outcome; n++) {
        if (c.grabbed) for (let j = 0; j < 10; j++) await p.keyboard.press('f');
        const dx = c.enemies[0].lanePosition - c.tactical.position;
        const dir = dx < 0 ? 'a' : 'd';
        if (Math.abs(dx) > 0.65) await p.keyboard.down(dir);
        if (c.enemies[0].distance < 2.75) {
          if (c.knife && c.stamina >= 22) {
            await p.mouse.down({ button: 'right' });
            await step(250);
            await p.mouse.up({ button: 'right' });
          } else await p.keyboard.press('v');
          await p.keyboard.press('f');
        }
        c = await step(315);
        await p.keyboard.up(dir);
      }
      await p.keyboard.up('w');
    }
    console.log(
      '离开',
      c.hp,
      c.enemies.map((e) => e.hp),
    );
    await exit();
    await p.waitForSelector(k === 4 ? '.result-line' : '[data-testid=run-prep]');
  }
  assert.equal((await state()).phase, '撤离成功');
  await shot('won');
  assert.deepEqual(errors, []);
  assert.equal(await p.evaluate(() => localStorage.getItem('embers.field.v1')), null);
  await p.getByText('同种子重试').click();
  assert.equal((await state()).stage, 0);
  await p.getByText('返回标题').click();
  await btn('build-crossbow');
  await p.locator('.gear [data-item=bolt]').click();
  await btn('run-stow');
  await craft('bolt');
  await equip('bolt');
  await p.locator('.gear [data-item=crossbow]').click();
  await p.getByText('预装短弩矢').click();
  await shot('crossbow-kit');
  c = await fight();
  assert.equal(c.activeWeaponId, 'crossbow');
  assert.equal(c.ammo.mag, 1);
  await p.mouse.down({ button: 'right' });
  c = await step(680);
  await shot('crossbow');
  c = await fire(c);
  assert.equal(c.ammo.mag, 0);
  assert.equal(c.durability, 3);
  await p.mouse.up({ button: 'right' });
  assert.deepEqual(errors, []);
  assert.equal(c.ammo.reserve, 3);
  await p.keyboard.press('r');
  c = await step(820);
  assert.ok(c.reloading);
  await p.keyboard.press('2');
  c = await step(80);
  assert.ok(!c.reloading);
  await p.keyboard.press('1');
  c = await step(80);
  assert.equal(c.ammo.mag, 0);
  await p.keyboard.press('r');
  c = await step(790);
  assert.equal(c.ammo.mag, 1);
  assert.equal(c.ammo.reserve, 2);
  await p.keyboard.press('q');
  await p.keyboard.down('s');
  // A grab pauses the retreat clock even beyond the rear line. Escape it
  // with real inputs and leave the surviving enemy for the reload check.
  for (let i = 0; i < 12 && !c.outcome; i++) {
    c = await step(1000);
    if (!c.grabbed) continue;
    assert.equal(c.movement.lines.retreatPaused, true);
    for (let tap = 0; tap < 10 && c.grabbed; tap++) {
      await p.keyboard.press('f');
      c = await step(45);
    }
  }
  await p.keyboard.up('s');
  assert.equal(c.outcome, 'evacuated');
  assert.ok(c.remainingEnemies.length > 0);
  await p.waitForSelector('[data-testid=run-prep]');
  const snapshot = await state();
  assert.equal(snapshot.stage, 2);
  await p.reload();
  await p.getByText('继续整备').click();
  assert.deepEqual((await state()).stock, snapshot.stock);
  const rematch = await fight();
  assert.equal(rematch.ammo.mag, 1);
  assert.equal(rematch.ammo.reserve, 2);
  assert.equal(rematch.durability, 3);
  assert.deepEqual(
    rematch.enemies.map((e) => [e.uid, e.hp]),
    c.remainingEnemies.map((e) => [e.uid, e.hp]),
  );
  for (let n = 0; n < 20 && !rematch.outcome; n++) {
    const combat = await step(2300);
    if (combat.outcome) break;
  }
  await p.waitForSelector('.result-line');
  assert.equal((await state()).phase, '阵亡');
  assert.equal(await p.evaluate(() => localStorage.getItem('embers.field.v1')), null);
  assert.deepEqual(errors, []);
  assert.deepEqual(legacy, []);
  console.log('PASS 余烬五段通关、预装、上弦中断、撤退读档与阵亡');
} finally {
  await shot('latest');
  await browser.close();
}
