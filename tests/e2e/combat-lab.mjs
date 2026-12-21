import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const artifactRoot = process.env.RUINALIKE_SHOTS ?? path.join(root, 'artifacts', 'combat-lab');
const runDir = path.join(artifactRoot, runId);

async function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
  });
}

async function waitForServer(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* waiting for vite */
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Timed out waiting for server at ${url}`);
}

function startViteServer(port) {
  const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  return spawn(
    process.execPath,
    [
      viteBin,
      '--config',
      path.join(root, 'tools', 'combat-lab', 'vite.config.ts'),
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort',
    ],
    { cwd: root, stdio: 'pipe' },
  );
}

let server;
let browser;
const errors = [];

try {
  fs.mkdirSync(runDir, { recursive: true });
  const port = await findFreePort();
  const url = `http://127.0.0.1:${port}/`;
  server = startViteServer(port);
  let serverLog = '';
  server.stderr.on('data', (chunk) => {
    serverLog += String(chunk);
  });
  await waitForServer(url);

  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });

  // 1. HUD sandbox static states & responsive target clickability
  await page.goto(url + 'hud-sandbox', { waitUntil: 'networkidle' });
  await page.getByTestId('hud-E3-hand').click({ timeout: 3000 });
  assert.match(await page.locator('output').innerText(), /E3.*hand/);
  await page.setViewportSize({ width: 900, height: 720 });
  const scene = page.getByLabel('场景');
  await scene.selectOption({ label: '满背包' });
  assert.equal(await page.getByTestId('hud-cell').count(), 35);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await scene.selectOption({ label: '空弹撤离' });
  for (const width of [900, 1280]) {
    await page.setViewportSize({ width, height: width === 900 ? 720 : 800 });
    const targets = page.locator('.hud-targets button');
    assert.equal(await targets.count(), 15);
    assert.ok(
      await targets.evaluateAll((buttons) =>
        buttons.every((button) => {
          const box = button.getBoundingClientRect();
          return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === button;
        }),
      ),
    );
  }
  await scene.selectOption({ label: '未知精英' });
  assert.equal(await page.getByTestId('hud-E2-weak').count(), 0);

  // 2. HUD sandbox live modes
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url + 'hud-sandbox?live=mixed', { waitUntil: 'networkidle' });
  assert.equal(await page.getByTestId('hud-enemy').count(), 3);
  await page.goto(url + 'hud-sandbox?live', { waitUntil: 'networkidle' });
  await page.getByTestId('hud-E1-legs').click({ timeout: 3000 });
  await page.evaluate(() => window.advanceTime(450));
  const hud = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
  assert.equal(hud.guns[0].shots, 1);
  assert.ok(hud.strikes.some((s) => s.enemy === 'E1' && s.part === 'legs'));

  // 3. Full semi-realtime track combat training ground
  await page.addInitScript(() => {
    if (!location.search.includes('track')) return;
    window.manualCombatClock = true;
  });
  await page.goto(url + '?track', { waitUntil: 'networkidle' });
  const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text()));
  // Body targets move continuously, so click at their current screen position.
  const click = (id) => page.getByTestId(id).click({ force: true });
  const advance = (ms) => page.evaluate((t) => window.advanceTime(t), ms);

  assert.ok((await state()).guns.every((g) => !g.auto));
  await page.keyboard.press('2');
  assert.equal((await state()).ammo.shotgun, 5);
  await click('target-E1-legs');
  assert.equal((await state()).preselected.part, 'legs');
  await advance(400);
  assert.equal((await state()).guns[1].shots, 1);
  assert.equal((await state()).ammo.shotgun, 4);
  assert.match(await page.locator('.hud-weapon-ammo').innerText(), /04/);
  await advance(2500);
  assert.equal((await state()).guns[1].shots, 1);
  assert.match(await page.getByTestId('hud-weapon').getAttribute('class'), /is-ready/);

  await page.getByText('普通战', { exact: true }).last().click();
  await page.keyboard.press('r');
  await click('target-E1-legs');
  await advance(500);
  assert.ok((await state()).guns.every((g) => !g.auto));
  for (let i = 0; i < 10 && !(await state()).foes[0].down; i++) {
    await advance(1600);
    await click('target-E1-legs');
  }
  assert.ok((await state()).foes[0].down);
  await page.keyboard.press('f');
  assert.equal((await state()).stats.executions, 1);
  const killed = Date.now();
  await page.getByText('威胁已清除', { exact: true }).waitFor({ timeout: 6000 });
  await page.getByText('未知精英', { exact: true }).last().waitFor();
  assert.ok(Date.now() - killed >= 2000);

  await page.getByText('未知精英', { exact: true }).last().click();
  await page.keyboard.press('r');
  await click('target-E1-shell');
  assert.equal(await page.getByTestId('target-E1-head').count(), 0);
  await page.keyboard.press('Tab');
  const frozen = await state();
  await advance(5000);
  assert.equal((await state()).time, frozen.time);
  await page.getByText('解锁情报', { exact: true }).click();
  await page.getByTestId('spare-blade').first().click();
  await page.locator('.hud-blade-action').click();
  assert.notEqual((await state()).blade, frozen.blade);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  assert.equal((await state()).guardUntil <= frozen.time, true);
  assert.equal((await state()).guns[0].order, undefined);
  await advance(1550);
  await click('target-E1-weak');
  await advance(3000);
  assert.ok((await state()).strikes.some((s) => s.feedback === '爆'));

  await page.getByText('多怪撤退', { exact: true }).last().click();
  await page.keyboard.press('r');
  await click('hud-E1-head');
  await advance(450);
  assert.equal((await state()).guns[0].shots, 1);
  const dual = await state();
  const secondGun = dual.guns.filter((g) => g.ammo === 'pistol')[1];
  await page.keyboard.press(String(dual.slots.indexOf(secondGun.uid) + 1));
  await page.keyboard.press('r');
  await click('target-E2-legs');
  await advance(2000);
  const fired = await state();
  assert.deepEqual(
    fired.guns.filter((g) => g.active).map((g) => g.uid),
    [secondGun.uid],
  );
  assert.ok(fired.guns.every((g) => !g.auto && !g.order));
  assert.equal(fired.guns.find((g) => g.uid === secondGun.uid).shots, 1);

  await page.keyboard.down('s');
  await advance(700);
  assert.ok((await state()).fleeing);
  assert.equal((await state()).pursuit.length, 0);
  assert.ok(await page.locator('.hud-chase-tell').count());
  assert.ok(await page.locator('.hud-exit-overlay').isVisible());
  await page.keyboard.up('s');
  assert.equal((await state()).fleeing, 0);
  assert.ok((await state()).backing > 0);
  assert.match(await page.locator('.cooling').first().innerText(), /警戒消退/);
  assert.equal(await page.locator('.hud-chase-tell').count(), 0);
  await page.keyboard.down('s');
  await advance(1100);
  await page.keyboard.up('s');
  assert.match(await page.locator('.cooling').first().innerText(), /狂暴恢复中/);
  assert.equal((await state()).fleeing, 0);
  assert.equal(await page.locator('.hud-exit-overlay').count(), (await state()).retreat > 0 ? 1 : 0);
  await page.keyboard.press('Space');
  assert.ok((await state()).nextGuard > 0);
  await page.keyboard.press('Tab');
  await page.getByText('耗尽防御刀').click();
  assert.equal((await state()).knife, 0);

  assert.deepEqual(errors, [], `browser errors: ${errors.join('; ')}`);

  const summary = {
    runId,
    routes: ['hud-sandbox', 'hud-sandbox?live=mixed', 'hud-sandbox?live', '?track'],
    errors,
    serverLog: serverLog.trim(),
  };
  fs.writeFileSync(path.join(runDir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(`PASS combat-lab: hud-sandbox + live + track verified, artifacts -> ${runDir}`);
} finally {
  await browser?.close();
  if (server && !server.killed) server.kill('SIGTERM');
}
