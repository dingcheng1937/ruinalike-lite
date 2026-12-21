import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const browser = await chromium.launch();
const url = process.env.SPRINT_URL;
mkdirSync('artifacts/check-branch', { recursive: true });
const page = await browser.newPage({ offline: !url, viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('dialog', (d) => d.accept());
page.setDefaultTimeout(5500);
const shot = (name) =>
  page.screenshot({ path: 'artifacts/check-branch/' + name + '.png', fullPage: true });
const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text()));
const step = (ms) => page.evaluate((t) => window.advanceTime(t), ms);
const click = (name) => page.getByRole('button', { name }).first().click();
async function cell(x, y) {
  const box = await page.getByTestId('grid-case-canvas').boundingBox();
  await page.mouse.click(
    box.x + (box.width * (42 + x * 56)) / 420,
    box.y + (box.height * (42 + y * 56)) / 196,
  );
}
try {
  const saveKey = 'ruinalike-lite:rpd_last_roll:saves:v2:slot-1';
  await page.addInitScript((key) => {
    window.manualCombatClock = true;
    localStorage.setItem(key, 'main-save');
  }, saveKey);
  await page.goto(url || pathToFileURL('artifacts/sprint/offline.html').href);
  await page.waitForSelector('.go');
  await click('精准机芯');
  await cell(0, 0);
  await click('护盾机芯');
  await cell(0, 1);
  await shot('built');
  for (let wave = 0; wave < 3; wave++) {
    await page.locator('.go').click();
    await page.waitForSelector('[role=dialog]');
    await page.keyboard.press('Tab');
    await step(500);
    for (let i = 0; i < 35; i++) {
      const f = await state();
      if (f.outcome) break;
      const e = f.foes.filter((x) => x.hp).sort((a, b) => a.distance - b.distance)[0];
      const g = f.guns.find((x) => x.active);
      if (!g || (g.ammo && !f.ammo[g.ammo])) {
        await page.keyboard.press('2');
        await step(600);
        continue;
      }
      if (e.distance > g.range) {
        await step(500);
        continue;
      }
      const part =
        e.distance <= 5 ? 'head' : e.spec.ranged && e.charge && e.hp > 20 ? 'hand' : 'body';
      await page.getByTestId('target-' + e.uid + '-' + part).click({ force: true });
      if (!i && !wave) {
        await page.locator('.core.proc').first().waitFor();
        await shot('ledger');
        await page.keyboard.press('Tab');
        await page.locator('.journal').waitFor();
        assert.match(await page.locator('.journal').innerText(), /精准 1.35/);
        await shot('journal');
        await page.keyboard.press('Tab');
      }
      if ((await state()).outcome) break;
      await step(g.cooldown + 20);
    }
    if (wave === 2) break;
    await page.locator('.choices').waitFor();
    await shot('fork' + wave);
    await click(wave ? '弹药箱' : '机修间');
  }
  await page.getByText('三战通关').waitFor();
  await shot('results');
  assert.deepEqual(errors, []);
  await click('同种子再战');
  await page.locator('.go').waitFor();
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), saveKey), 'main-save');
  await click('换种子');
  await page
    .getByText(/种子 8/)
    .first()
    .waitFor();
  await page.locator('.go').click();
  await page.waitForSelector('[role=dialog]');
  await page.keyboard.press('Tab');
  await step(60000);
  await page.getByText(/战败 · 第 1 战/).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS sprint');
} finally {
  await browser.close();
}
