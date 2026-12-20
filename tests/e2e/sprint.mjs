import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ offline: true, viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('request', (r) => {
  if (/^https?:/.test(r.url())) errors.push(r.url());
});
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.setDefaultTimeout(18000);
const button = (name) => page.getByRole('button', { name }).first().click();
const test = (id) => page.getByTestId(id);
const key = (k) => page.keyboard.press(k);
const shot = (name) =>
  page.screenshot({ path: 'artifacts/sprint/' + name + '.png', fullPage: true });
const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text()));
const check = async (selector, pattern) => {
  const text = (await page.locator(selector).innerText()).replace(/\s+/g, ' ');
  console.log(text);
  assert.match(text, pattern);
};
async function cell(x, y) {
  const rect = await test('grid-case-canvas').boundingBox();
  await page.mouse.click(
    rect.x + ((42 + 56 * x) * rect.width) / 420,
    rect.y + ((42 + 56 * y) * rect.height) / 196,
  );
}
async function play() {
  await test('speed-2').click();
  await key('Space');
}
const loot = () => page.locator('.choices').waitFor();
try {
  await page.addInitScript(() => {
    localStorage.setItem('ruinalike-lite:rpd_last_roll:saves:v2:slot-1', 'main-save');
  });
  await page.goto(pathToFileURL('artifacts/sprint/offline.html').href);
  await test('track-toggle').waitFor();
  await shot('first');
  const initial = await state();
  await cell(3, 0);
  assert.equal((await state()).guns[1].active, true);
  await key('1');
  assert.equal((await state()).guns[0].active, true);
  await key('3');
  await key('2');
  assert.deepEqual(
    (await state()).guns.map((g) => g.active),
    [true, false, true],
  );
  await check('[role=dialog]', /替换全部/);
  await key('Escape');
  await button('同种重开');
  await key('Space');
  await page.waitForTimeout(500);
  await key('Space');
  const before = await state();
  assert.ok(before.guns[0].progress > 0);
  await cell(3, 0);
  await key('1');
  const after = await state();
  assert.equal(after.guns[0].progress, before.guns[0].progress);
  assert.deepEqual(after.ammo, before.ammo);
  await test('speed-0.5').click();
  await key('Space');
  await page.waitForFunction(() => JSON.parse(window.render_game_to_text()).guns[0].shots === 1);
  await key('Space');
  assert.equal((await state()).ammo.pistol, 15);
  page.on('dialog', (dialog) => dialog.accept());
  await button('同种重开');
  await play();
  await loot();
  await check('.status', /生命 70 手枪弹 10/);
  await button(/机芯 ×/);
  await button('合成护盾');
  await cell(1, 0);
  await check('.hint', /未消耗/);
  await button('取消');
  await check('.status', /机芯 1/);
  await button('合成护盾');
  await cell(0, 0);
  await check('.status', /护盾 1 机芯 0/);
  await button('用药');
  await shot('prep');
  await button('进入第 2 战');
  await play();
  await loot();
  await check('.status', /生命 75 手枪弹 6 .*草药 0 护盾 0/);
  await button(/手枪弹 ×/);
  await button('进入第 3 战');
  assert.equal((await state()).ammo.pistol, 12);
  await test('speed-0.5').click();
  await key('Space');
  await page.getByText(/来不及/).first().waitFor();
  await key('Space');
  await shot('after');
  await play();
  await page.locator('article').first().waitFor();
  await check('section', /三战通关.*生命 10 手枪弹 5 .*用药 1 挡击 1/);
  await shot('victory');
  await button('同种子再战');
  assert.deepEqual((await state()).foes, initial.foes);
  await play();
  await loot();
  await button(/机芯 ×/);
  await button('合成装弹器');
  await cell(0, 0);
  await check('.layout', /★ 1.2s/);
  await cell(0, 0);
  await button('移入托盘');
  await check('.layout', /手枪 1.5s/);
  await button('快速装弹器');
  await cell(0, 0);
  await button('进入第 2 战');
  assert.equal((await state()).guns[0].cooldown, 1200);
  await test('speed-0.25').click();
  await key('Space');
  await page.locator('.single:enabled').waitFor();
  await test('interrupt-0').click();
  await shot('interrupt');
  await test('speed-2').click();
  await page.waitForFunction(() => JSON.parse(window.render_game_to_text()).interrupts === 1);
  assert.equal((await state()).guns[0].intercept, undefined);
  await loot();
  await button(/手枪弹 ×/);
  await button('进入第 3 战');
  await key('1');
  await button('挂起');
  await play();
  await page.locator('article').first().waitFor();
  await check('section', /战败.*第 3 战.*合成 快速装弹器.*致命/);
  await shot('defeat');
  await button('同种重开');
  assert.deepEqual((await state()).ammo, initial.ammo);
  await button('换种子');
  assert.notDeepEqual((await state()).foes, initial.foes);
  assert.deepEqual(await page.evaluate(() => ({ ...localStorage })), {
    'ruinalike-lite:rpd_last_roll:saves:v2:slot-1': 'main-save',
  });
  assert.deepEqual(errors, []);
  console.log('PASS offline sprint');
} catch (e) {
  await shot('failure');
  console.error(errors, await page.locator('body').innerText());
  throw e;
} finally {
  await browser.close();
}
