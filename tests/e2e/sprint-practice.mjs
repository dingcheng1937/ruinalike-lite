import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const browser = await chromium.launch();
const context = await browser.newContext({ offline: true, viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
page.setDefaultTimeout(8500);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('request', (r) => {
  if (/^https?:/.test(r.url())) errors.push(r.url());
});
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
const id = (x) => page.getByTestId(x);
const click = (x) => id(x).click();
const key = (x) => page.keyboard.press(x);
const button = (name) => page.getByRole('button', { name }).first().click();
const shot = (name) => page.screenshot({ path: 'artifacts/sprint/' + name + '.png' });
const text = () => page.locator('body').innerText();
const wait = (t) => page.getByText(t).first().waitFor();
const pause = async () => {
  await key('Space');
  await wait('战术暂停');
};
async function start(shield = false) {
  await page.goto(pathToFileURL('artifacts/sprint/practice.html').href);
  await wait('进入混合战');
  if (shield) {
    await button(shield === 'loader' ? '合成装弹器' : '合成护盾');
    const b = await id('grid-case-canvas').boundingBox();
    await page.mouse.click(b.x + b.width / 10, b.y + (b.height * 42) / 196);
    await wait(shield === 'loader' ? /★ 1.2s/ : /出战.*护盾 1/);
  }
  await button('进入混合战');
  await id('track-toggle').waitFor();
  assert.doesNotMatch(await text(), /退回外廊/);
}
try {
  // Moving focus out of an iframe causes real blur even when headless tabs emulate focus.
  const host = await context.newPage();
  await host.goto(pathToFileURL('artifacts/sprint/offline.html').href);
  await host.setContent('<button>外部</button><iframe width="1280" height="720"></iframe>');
  const frame = host.frames()[1];
  await frame.goto(pathToFileURL('artifacts/sprint/offline.html').href);
  await frame.getByTestId('track-toggle').click();
  await frame.getByText(/交战中/).waitFor();
  await host.getByRole('button', { name: '外部' }).click();
  await frame.getByText(/战术暂停/).waitFor();
  const snapshot = await frame.locator('body').innerText();
  await host.waitForTimeout(600);
  assert.equal(await frame.locator('body').innerText(), snapshot);
  console.log('PASS focus loss');
  await host.close();
  await start();
  await click('weapon-1');
  await wait(/下一发.*霰弹枪/);
  await key('1');
  await wait(/下一发.*手枪/);
  await click('enemy-E2');
  await click('target-E2-legs');
  await click('enemy-E1');
  await wait(/独立 E2腿/);
  await click('target-E1-head');
  await wait(/独立 E2腿/);
  await button('全员集火');
  await wait(/下一发.*E1头/);
  await key('3');
  await key('Escape');
  await key('2');
  await page.getByRole('dialog').waitFor();
  await key('Space');
  await key('1');
  await key('Escape');
  await wait(/2 \/ 2 控制点/);
  await key('2');
  await button('替换全部');
  await wait(/下一发.*霰弹枪/);
  await click('enemy-E2');
  await click('target-E2-legs');
  await wait(/下一发.*超距/);
  await shot('range');
  await click('speed-2');
  await key('Space');
  await wait(/下一发.*缺弹/);
  await pause();
  await shot('empty');
  console.log('PASS observe, focus, swap chooser, range and empty');
  await start('loader');
  await click('speed-0.25');
  await page.keyboard.down('Space');
  await page.keyboard.down('Space');
  await page.keyboard.up('Space');
  await page.locator('.single:enabled').waitFor();
  await pause();
  await key('q');
  await wait('取消单发');
  const frozen = await text();
  await page.waitForTimeout(450);
  assert.equal(await text(), frozen);
  await button('战斗记录');
  await key('Space');
  await key('Escape');
  await wait('战术暂停');
  await key('Space');
  await wait(/蓄力取消/);
  await pause();
  await wait(/下一发.*E1躯干/);
  await shot('return');
  console.log('PASS Q, repeat, pause, log and return');
  await start(true);
  await click('speed-0.5');
  await key('Space');
  await wait(/来不及/);
  await pause();
  await shot('late');
  await key('Space');
  await wait(/护盾挡下/);
  await pause();
  await shot('block');
  await wait(/盾 0/);
  console.log('PASS too late and shield');
  await start();
  await click('target-E1-legs');
  await key('Space');
  await wait(/跪倒/);
  await pause();
  await shot('kneel');
  await key('f');
  await wait(/待执行/);
  await key('Space');
  await wait(/踢击 →/);
  await pause();
  await shot('kick');
  console.log('PASS knee kick');
  for (let attempt = 0; attempt < 5; attempt++) {
    await start();
    await click('target-E1-legs');
    await click('speed-0.25');
    await key('Space');
    await page.waitForFunction(
      () =>
        document.querySelector('.result')?.textContent.includes('手枪') &&
        document.querySelector('.weapon span')?.textContent.trim() === '1.15s',
      null,
      { polling: 5, timeout: 9500 },
    );
    await key('3');
    await page.locator('.result').filter({ hasText: '短刀 →' }).waitFor();
    await pause();
    await shot('pair');
    const tiles = await page
      .locator('.pop,.finisher')
      .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().toJSON()));
    for (const [i, a] of tiles.entries())
      for (const b of tiles.slice(i + 1))
        assert.ok(a.right <= b.left || a.left >= b.right || a.top >= b.bottom || a.bottom <= b.top);
    await button('战斗记录');
    await shot('pair-log');
    const log = await page.locator('.history').innerText();
    console.log(log);
    await key('Escape');
    if (log.includes('3.00 #3短刀') && log.includes('3.00 #1手枪')) break;
    assert.ok(attempt < 4);
  }
  await key('Space');
  await page.bringToFront();
  await page.setViewportSize({ width: 1920, height: 1080 });
  await start('loader');
  await click('enemy-E2');
  await key('1');
  await click('speed-0.25');
  await key('Space');
  await page.locator('.single:enabled').waitFor();
  await pause();
  await shot('wide');
  await click('interrupt-0');
  await key('Space');
  await wait(/蓄力取消/);
  await pause();
  await shot('wide-return');
  await click('speed-2');
  await key('Space');
  await page.locator('article').first().waitFor({ timeout: 18000 });
  await shot('practice-end');
  assert.deepEqual(errors, []);
  console.log('PASS offline practice');
} catch (e) {
  await shot('problem');
  console.log(await text(), errors);
  throw e;
} finally {
  await browser.close();
}
