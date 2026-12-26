import { exerciseYard } from './spectrum-yard.mjs';
import { lockMouse, turnMouse, aimAt, fireMouse } from './corridor-controls.mjs';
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

  // The Windows headless shell may fail to create a WebGL context for the post-fx checks.
  browser = await chromium.launch(process.platform === 'win32' ? { channel: 'chromium' } : {});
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

  await page.goto(url + 'fps-run', { waitUntil: 'networkidle' });
  await page.locator('a[href="/melee-range"]').click();
  await exerciseYard(page, name=>page.screenshot({path:path.join(runDir,'yard-'+name+'.png')}));

  // Focused V2 gun range. Use the drawn viewport, with no test-only aim assist.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url + 'gun-range', { waitUntil: 'networkidle' });
  await page.getByTestId('gun-range').waitFor();
  const gunStep = (ms = 0) => page.evaluate(ms => {
    window.advanceTime(ms);
    return JSON.parse(window.render_game_to_text());
  }, ms);
  const lane = await page.locator('canvas').boundingBox();
  const rightButton = { button: 'right' };
  await gunStep();
  await page.mouse.move(lane.width / 2, lane.y + lane.height / 2);
  await page.mouse.click(lane.width / 2, lane.y + lane.height / 2);
  assert.equal((await gunStep()).stats.fired, 0);
  await page.mouse.down(rightButton);
  await gunStep(480);
  await page.mouse.move(lane.width / 2, lane.y + lane.height / 2 + 86);
  const aimed = await gunStep(1050);
  assert.ok(aimed.ready && aimed.camera.camY > 360);
  const plate = aimed.targets.find(t => t.id === 'popper2');
  assert.ok(Math.hypot(aimed.sight.x - plate.x, aimed.sight.y - plate.y) < 18);
  await page.mouse.down();
  const struck = await gunStep(25);
  assert.deepEqual(struck.last.center, aimed.sight);
  assert.equal(struck.last.hits[0]?.id, 'popper2');
  assert.equal(struck.stats.hits, 1);
  assert.equal(struck.mag, 14);
  await page.screenshot({ path: path.join(runDir, 'gun-range-hit.png') });
  await page.mouse.up();
  await page.mouse.up(rightButton);
  await page.keyboard.press('r');
  assert.equal((await gunStep(100)).reloading, true);
  const reloaded = await gunStep(1200);
  assert.equal(reloaded.mag, 15);
  assert.equal(reloaded.reserve, 44);
  await page.keyboard.press('x');
  await page.keyboard.press('v');
  await page.keyboard.press('m');
  await page.keyboard.press('2');
  await page.mouse.down(rightButton);
  const fixed = await gunStep(500);
  assert.ok(!fixed.follow && !fixed.feedback && !fixed.moving);
  assert.equal(fixed.camera.camY, 360);
  await page.keyboard.down('d');
  const rightEdge = await gunStep(1060);
  await page.keyboard.up('d');
  await page.keyboard.down('a');
  const leftEdge = await gunStep(2110);
  await page.keyboard.up('a');
  assert.equal(rightEdge.position, 1);
  assert.equal(leftEdge.position, -1);
  assert.ok(leftEdge.gunPose.angle > 0 && rightEdge.gunPose.angle < 0);
  assert.ok(Math.abs(leftEdge.sight.x - rightEdge.sight.x) < 90);
  assert.ok((await gunStep(1500)).fatigue < 0.7);
  assert.equal((await gunStep(12000)).fatigue, 1);
  await page.mouse.up(rightButton);
  assert.equal((await gunStep(2000)).fatigue, 0);
  await page.keyboard.press('t');
  await page.mouse.up(rightButton);
  await page.mouse.down(rightButton);
  await gunStep(500);
  await page.mouse.down();
  assert.equal((await gunStep(1000)).mag, 14);
  await page.mouse.up(rightButton);
  assert.equal((await gunStep(400)).mag, 14);
  await page.mouse.up();
  await page.keyboard.press('3');
  await page.mouse.down(rightButton);
  await gunStep(500);
  await page.mouse.down();
  assert.equal((await gunStep()).last.points.length, 8);
  await page.mouse.up();
  await page.mouse.up(rightButton);
  await page.keyboard.press('4');
  await page.mouse.down(rightButton);
  await page.keyboard.down('Shift');
  const scope = await gunStep(850);
  assert.ok(scope.breath && scope.camera.zoom > 2.6);
  await page.keyboard.up('Shift');
  await page.mouse.up(rightButton);
  await page.keyboard.press('t');
  assert.equal((await gunStep()).stats.fired, 0);

  // 4. Full-spectrum 12-weapon shooting range (/range) with unified realistic art assets
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url + 'range', { waitUntil: 'networkidle' });
  await page.getByTestId('range-lab').waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForFunction(() => window.__rangeLabState?.().assetsReady === true, { timeout: 5000 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByTestId('range-tab-1').click();
  assert.equal((await page.evaluate(() => window.__rangeLabState())).tab, 1);
  await page.getByTestId('range-tab-2').click();
  assert.equal((await page.evaluate(() => window.__rangeLabState())).tab, 2);
  await page.screenshot({ path: path.join(runDir, 'range-magic.png') });
  await page.getByTestId('range-tab-0').click();
  await page.getByTestId('range-preset-arcade').click();
  assert.equal((await page.evaluate(() => window.__rangeLabState())).preset, 'arcade');
  await page.getByTestId('range-preset-tactical').click();
  await page.mouse.down({ button: 'right' });
  await page.waitForTimeout(260);
  const paperPt = await page.evaluate(() => window.__rangeLabState().targetScreen('paper10'));
  assert.ok(paperPt, 'paper10 target screen point exists');
  await page.mouse.move(paperPt.x, paperPt.y);
  await page.waitForTimeout(100);
  const ammoBeforeRange = (await page.evaluate(() => window.__rangeLabState())).ammo;
  await page.mouse.click(paperPt.x, paperPt.y);
  await page.waitForTimeout(90);
  await page.screenshot({ path: path.join(runDir, 'range-modern.png') });
  await page.mouse.up({ button: 'right' });
  const afterRangeShot = await page.evaluate(() => window.__rangeLabState());
  assert.equal(afterRangeShot.ammo, ammoBeforeRange - 1);
  await page.keyboard.press('KeyR');
  assert.equal((await page.evaluate(() => window.__rangeLabState())).reloading, true);
  await page.keyboard.press('Space');
  assert.equal((await page.evaluate(() => window.__rangeLabState())).slowMo, true);
  await page.keyboard.press('Space');

  // 5. RE4R Real-Time 2D FPS Arena (/re4-arena) unified single-Canvas world + pixel collider + post-fx styles
  await page.goto(url + 're4-arena', { waitUntil: 'networkidle' });
  await page.getByTestId('re4-arena').waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForFunction(() => window.__re4ArenaDebug?.().assetsReady === true, { timeout: 5000 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.waitForTimeout(200);
  const arenaDefaultStyle = await page.evaluate(() => window.__re4ArenaDebug());
  assert.equal(arenaDefaultStyle.renderStyle, 'ps1_retro', 'default style must be ps1_retro');
  assert.equal(arenaDefaultStyle.ps1Tier, '360p', 'default PS1 tier must be 360p (640x360)');
  assert.equal(arenaDefaultStyle.postFxActive, true, 'post-fx shader must be active in default mode');
  await page.screenshot({ path: path.join(runDir, 're4-arena-ps1.png') });
  await page.screenshot({ path: path.join(runDir, 're4-arena-live.png') });

  // Switch PS1 tier to 270p, then comic_ink, then realistic, then back to default ps1_retro 360p
  await page.getByTestId('arena-ps1-270p').click();
  assert.equal((await page.evaluate(() => window.__re4ArenaDebug())).ps1Tier, '270p');
  await page.getByTestId('arena-style-comic_ink').click();
  await page.waitForTimeout(180);
  const arenaComic = await page.evaluate(() => window.__re4ArenaDebug());
  assert.equal(arenaComic.renderStyle, 'comic_ink');
  assert.equal(arenaComic.postFxActive, true);
  await page.screenshot({ path: path.join(runDir, 're4-arena-comic.png') });

  await page.getByTestId('arena-style-realistic').click();
  await page.waitForTimeout(180);
  const arenaReal = await page.evaluate(() => window.__re4ArenaDebug());
  assert.equal(arenaReal.renderStyle, 'realistic');
  assert.equal(arenaReal.postFxActive, false);
  await page.screenshot({ path: path.join(runDir, 're4-arena-realistic.png') });

  await page.getByTestId('arena-style-ps1_retro').click();
  await page.getByTestId('arena-ps1-360p').click();
  await page.getByText('重置当前波次').click();
  await page.waitForTimeout(180);

  // Verify true miss on transparent corridor wall consumes ammo without dealing damage
  const arenaStart = await page.evaluate(() => window.__re4ArenaDebug());
  const e1HpStart = arenaStart.enemies[0].hp;
  const arenaMagStart = arenaStart.ammo.mag;
  await page.mouse.move(80, 120);
  await page.mouse.click(80, 120);
  await page.waitForTimeout(100);
  const arenaAfterMiss = await page.evaluate(() => window.__re4ArenaDebug());
  assert.equal(arenaAfterMiss.ammo.mag, arenaMagStart - 1, 'true miss must consume magazine round');
  assert.ok(arenaAfterMiss.stats.misses >= 1, 'true miss must increment misses counter');
  assert.equal(arenaAfterMiss.enemies[0].hp, e1HpStart, 'true miss must not damage enemy');

  // Aim real mouse at E1 opaque body pixel with ADS raise and fire
  let arenaAfterHit = null;
  await page.mouse.down({ button: 'right' });
  for (let attempt = 0; attempt < 4; attempt++) {
    await page.waitForTimeout(380);
    const enemyPt = await page.evaluate(() => window.__re4ArenaDebug().partPoint('E1', 'body'));
    assert.ok(enemyPt, 'E1 body pixel point exists');
    await page.mouse.move(enemyPt.x, enemyPt.y);
    await page.waitForTimeout(120);
    await page.mouse.click(enemyPt.x, enemyPt.y);
    await page.waitForTimeout(70);
    arenaAfterHit = await page.evaluate(() => window.__re4ArenaDebug());
    if (arenaAfterHit.stats.shotsHit >= 1) break;
  }
  await page.screenshot({ path: path.join(runDir, 're4-arena-combat.png') });
  await page.mouse.up({ button: 'right' });
  assert.ok(arenaAfterHit && arenaAfterHit.stats.shotsHit >= 1, 'aimed ADS shot must hit opaque enemy pixel');
  assert.ok(
    arenaAfterHit.enemies.some((e) => e.decals >= 1),
    'hit enemy must store body-anchored decal',
  );

  // Open & close RE4R Attache Case modal
  await page.getByTestId('arena-case-btn').click();
  await page.getByRole('dialog', { name: 'RE4R 手提箱整备' }).waitFor({ state: 'visible', timeout: 5000 });
  await page.screenshot({ path: path.join(runDir, 're4-arena-case.png') });
  await page.getByTestId('arena-case-close').click();
  await page.getByRole('dialog', { name: 'RE4R 手提箱整备' }).waitFor({ state: 'hidden', timeout: 5000 });

  // Test experimental v2 pack inside 3D corridor
  await page.getByTestId('arena-pack-v2_experimental').click();
  assert.equal((await page.evaluate(() => window.__re4ArenaDebug())).weaponPack, 'v2_experimental');
  await page.screenshot({ path: path.join(runDir, 're4-arena-v2pack.png') });

  // Responsive check at 900x720
  await page.setViewportSize({ width: 900, height: 720 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  // 6. Spectrum Tactical 2D FPS Roguelite Run (/fps-run): prep -> craft -> combat -> report -> route -> stage 2
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url + 'fps-run', { waitUntil: 'networkidle' });
  await page.getByTestId('run-prep').waitFor({ state: 'visible', timeout: 5000 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await page.evaluate(() => window.__fpsRunDebug().mode), 'extraction');
  assert.ok(await page.getByTestId('run-quick-starter').isVisible());
  assert.equal(await page.getByTestId('run-preset-precision_exec').count(), 0);

  // Blueprints, the laser preset and the Stage 1 barrel belong to the classic run.
  await page.goto(url + 'fps-run?classic', { waitUntil: 'networkidle' });
  await page.getByTestId('run-prep').waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await page.evaluate(() => window.__fpsRunDebug().mode), 'classic');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByTestId('run-preset-precision_exec').click();
  await page.getByTestId('kit-recipes').click();
  await page.getByTestId('run-craft-craft_shield').click();
  await page.getByTestId('run-equip').click();
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(runDir, 'fps-run-prep.png') });

  // Enter Stage 1 real-time 2D FPS combat
  await page.getByTestId('run-start-combat').click();
  await page.getByTestId('run-combat').waitFor({ state: 'visible', timeout: 5000 });
  await lockMouse(page);
  await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady === true, { timeout: 5000 });
  await page.waitForTimeout(220);
  const runStyleCheck = await page.evaluate(() => window.__fpsRunDebug());
  assert.equal(runStyleCheck.renderStyle, 'realistic');
  assert.deepEqual(runStyleCheck.resolution, [1280,720]);
  await page.screenshot({ path: path.join(runDir, 'fps-run-720.png') });

  await page.keyboard.press('Tab');
  await page.getByTestId('run-hud-style-comic_ink').click();
  await page.keyboard.press('Tab');
  await page.waitForTimeout(180);
  assert.equal((await page.evaluate(() => window.__fpsRunDebug())).renderStyle, 'comic_ink');
  await page.screenshot({ path: path.join(runDir, 'fps-run-comic.png') });
  await page.keyboard.press('Tab');
  await page.getByTestId('run-hud-style-realistic').click();
  await page.keyboard.press('Tab');
  await page.waitForTimeout(120);

  // Verify true miss on empty corridor wall
  await page.mouse.down({ button: 'right' });
  await page.waitForFunction(() => window.__fpsRunDebug().combat.reticle !== null);
  await turnMouse(page, -280, -180);
  await page.waitForTimeout(80);
  await fireMouse(page);
  await page.waitForTimeout(90);
  const runAfterMiss = await page.evaluate(() => window.__fpsRunDebug());
  assert.ok(runAfterMiss.combat && runAfterMiss.combat.stats.misses >= 1, 'fps-run true miss recorded');
  assert.equal(runAfterMiss.combat.hasLaser, true, 'precision_exec preset should have laser sight active');

  // Stay raised for a headshot with the laser attachment.
  await page.waitForTimeout(220);
  for (let i = 0; i < 6; i++) {
    const cur = await page.evaluate(() => window.__fpsRunDebug());
    if (cur.combat && cur.combat.stats.modTriggers >= 1) break;
    const target = cur.combat?.enemies?.[0];
    if (!target) break;
    const pt = await page.evaluate((uid) => window.__fpsRunDebug().combat?.partPoint(uid, 'head') ?? null, target.uid);
    if (!pt) break;
    await aimAt(page, pt);
    await page.waitForTimeout(90);
    const refined = await page.evaluate((uid) => window.__fpsRunDebug().combat?.partPoint(uid, 'head') ?? null, target.uid);
    if (refined) {
      await aimAt(page, refined);
      await page.waitForTimeout(45);
    }
    await fireMouse(page);
    await page.waitForTimeout(95);
    if (cur.combat?.ammo?.mag === 0) {
      await page.keyboard.press('KeyR');
      await page.waitForTimeout(1250);
    }
  }

  // Shoot the corridor explosive barrel prop while still ADS to trigger burn AOE
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = await page.evaluate(() => window.__fpsRunDebug());
    if (cur.combat && cur.combat.stats.propsTriggered >= 1) break;
    const barrel = cur.combat?.props?.find((p) => p.kind === 'barrel');
    if (!barrel) break;
    await aimAt(page, barrel);
    await page.waitForTimeout(120);
    await fireMouse(page);
    await page.waitForTimeout(110);
  }
  await page.screenshot({ path: path.join(runDir, 'fps-run-combat.png') });
  const runAfterBarrel = await page.evaluate(() => window.__fpsRunDebug());
  assert.ok(
    runAfterBarrel.combat && runAfterBarrel.combat.stats.propsTriggered >= 1,
    'shooting explosive barrel must trigger prop explosion',
  );

  // Finish remaining Stage 1 enemies into dual-dimension report
  let capturedCombatShot = true;
  for (let i = 0; i < 42; i++) {
    const st = await page.evaluate(() => window.__fpsRunDebug());
    if (st.phase === 'report' || st.combat?.outcome === 'victory') break;
    const target = st.combat?.enemies?.[0];
    if (!target) break;
    const pt = await page.evaluate((uid) => window.__fpsRunDebug().combat.partPoint(uid, 'head'), target.uid);
    if (pt) {
      await aimAt(page, pt);
      await page.waitForTimeout(90);
      await fireMouse(page);
      await page.waitForTimeout(95);
      if (st.combat?.ammo?.mag === 0) {
        await page.keyboard.press('KeyR');
        await page.waitForTimeout(1250);
      }
    }
  }
  await page.mouse.up({ button: 'right' });
  if (!capturedCombatShot) {
    await page.screenshot({ path: path.join(runDir, 'fps-run-combat.png') });
  }
  await page.waitForFunction(() => window.__fpsRunDebug?.().phase === 'report', { timeout: 6000 });
  const reportState = await page.evaluate(() => window.__fpsRunDebug());
  assert.ok(
    reportState.latestReport?.report?.buildSide?.modTriggers >= 1,
    'stage 1 report must credit active star attachment triggers',
  );
  assert.ok(
    (reportState.latestReport?.report?.tacticalNotes?.length ?? 0) >= 1,
    'stage 1 report must include factual tacticalNotes',
  );
  await page.screenshot({ path: path.join(runDir, 'fps-run-report.png') });

  // Advance to 3-choice blueprint draft, pick one, then route selection with 16:9 corridor header
  await page.getByTestId('run-to-draft').click();
  await page.getByTestId('run-draft').waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForFunction(
    () => [...document.querySelectorAll('[data-testid="run-draft"] img')].every((img) => img.complete && img.naturalWidth > 0),
    { timeout: 5000 },
  );
  await page.screenshot({ path: path.join(runDir, 'fps-run-draft.png') });
  await page.getByTestId('run-draft-0').click();
  await page.getByTestId('run-route').waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForFunction(
    () => [...document.querySelectorAll('[data-testid="run-route"] img')].every((img) => img.complete && img.naturalWidth > 0),
    { timeout: 5000 },
  );
  await page.screenshot({ path: path.join(runDir, 'fps-run-route.png') });
  await page.getByTestId('run-route-0').click();
  await page.getByTestId('run-prep').waitFor({ state: 'visible', timeout: 5000 });
  const stage2State = await page.evaluate(() => window.__fpsRunDebug());
  assert.equal(stage2State.stageIndex, 1, 'should advance to stage 2 prep');
  assert.equal(await page.getByTestId('run-preset-scifi_breaker').count(), 0, 'preset switcher must hide in stage 2');

  await page.setViewportSize({ width: 900, height: 720 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  assert.deepEqual(errors, [], `browser errors: ${errors.join('; ')}`);

  const summary = {
    runId,
    routes: ['hud-sandbox', 'hud-sandbox?live=mixed', 'hud-sandbox?live', '?track', 'melee-range', 'gun-range', 'range', 're4-arena', 'fps-run', 'fps-run?classic'],
    errors,
    serverLog: serverLog.trim(),
  };
  fs.writeFileSync(path.join(runDir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(`PASS combat-lab: hud-sandbox + live + track + melee-range + gun-range + range + re4-arena + fps-run verified, artifacts -> ${runDir}`);
} finally {
  await browser?.close();
  if (server && !server.killed) server.kill('SIGTERM');
}
