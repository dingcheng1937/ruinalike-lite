import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const isProduction = process.argv.includes('--production');
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const artifactRoot = process.env.RUINALIKE_SHOTS ?? path.join(root, 'artifacts', 'spectrum-breach', 'e2e');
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

function startServer(port) {
  const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  const args = isProduction
    ? [
        viteBin,
        'preview',
        '--config',
        path.join(root, 'apps', 'spectrum-breach', 'vite.config.ts'),
        '--host',
        '127.0.0.1',
        '--port',
        String(port),
        '--strictPort',
      ]
    : [
        viteBin,
        '--config',
        path.join(root, 'apps', 'spectrum-breach', 'vite.config.ts'),
        '--host',
        '127.0.0.1',
        '--port',
        String(port),
        '--strictPort',
      ];
  return spawn(process.execPath, args, { cwd: root, stdio: 'pipe' });
}

let server;
let browser;
const errors = [];

try {
  fs.mkdirSync(runDir, { recursive: true });
  if (isProduction) {
    const assetDir = path.join(root, 'artifacts', 'spectrum-breach', 'web', 'assets');
    const sources = fs
      .readdirSync(assetDir)
      .filter((file) => file.endsWith('.js.map'))
      .flatMap((file) => JSON.parse(fs.readFileSync(path.join(assetDir, file), 'utf8')).sources);
    assert.ok(
      sources.some((source) => source.includes('combat-view/tactical-corridor')),
      'the production graph must contain the 2D corridor',
    );
    assert.ok(
      sources.every((source) => !/(?:^|[/\\])three(?:[@/\\]|$)|corridor3d\.ts$/.test(source)),
      'the Spectrum production graph must exclude the legacy 3D renderer',
    );
  }
  const port = await findFreePort();
  const url = `http://127.0.0.1:${port}/`;
  server = startServer(port);
  await waitForServer(url);

  browser = await chromium.launch({
    headless: true,
    args: ['--disable-webgl'],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

  // 1. Standalone title screen (720p default, zero lab nav)
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.getByTestId('spectrum-title').waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await page.locator('.lab-nav').count(), 0, 'standalone app must not render lab nav');
  assert.equal(await page.getByTestId('spectrum-start-drill').count(), 1, 'title must expose pistol+knife drill entry');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: path.join(runDir, 'title-720.png') });

  // 2. Display & keymap settings modal
  await page.getByTestId('spectrum-open-settings').click();
  await page.getByTestId('spectrum-settings-modal').waitFor({ state: 'visible', timeout: 3000 });
  await page.getByTestId('settings-style-comic_ink').click();
  await page.getByTestId('settings-style-realistic').click();
  await page.getByRole('button', { name: '关闭' }).click();

  // 3. Pick preset & enter 7x4 prep phase
  await page.getByTestId('title-preset-precision_exec').click();
  await page.getByTestId('spectrum-start-run').click();
  await page.getByTestId('run-prep').waitFor({ state: 'visible', timeout: 5000 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: path.join(runDir, 'prep.png') });

  // 4. Enter decluttered RE4R-style 2D 720p corridor
  await page.getByTestId('run-start-combat').click();
  await page.getByTestId('run-combat').waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady === true, { timeout: 5000 });
  await page.waitForTimeout(240);
  const st0 = await page.evaluate(() => window.__fpsRunDebug());
  assert.equal(st0.renderStyle, 'realistic');
  assert.deepEqual(st0.resolution, [1280, 720]);
  assert.equal(st0.combat?.view, 'first_person');
  assert.equal(st0.combat?.tactical?.position, 0);
  await page.screenshot({ path: path.join(runDir, 'combat-720.png') });

  // Right-click raise & focus aim
  await page.mouse.move(640, 360);
  await page.mouse.down({ button: 'right' });
  await page.waitForFunction(() => window.__fpsRunDebug?.().combat?.adsProgress > 0.9);
  await page.screenshot({ path: path.join(runDir, 'combat-ads.png') });

  // Holding D while pressing Space must guard/parry (RE4R single-button defense)
  await page.keyboard.down('KeyD');
  await page.keyboard.down('Space');
  await page.waitForFunction(() => window.__fpsRunDebug?.().combat?.tactical?.guardHeld === true);
  await page.keyboard.up('Space');
  await page.keyboard.up('KeyD');

  // Backstep (S) increases enemy depth and starts cooldown
  const distBeforeBack = (await page.evaluate(() => window.__fpsRunDebug())).combat.enemies[0].distance;
  await page.keyboard.press('KeyS');
  await page.waitForFunction(() => window.__fpsRunDebug?.().combat?.backstepCooldown > 0.5);
  const distAfterBack = (await page.evaluate(() => window.__fpsRunDebug())).combat.enemies[0].distance;
  assert.ok(distAfterBack > distBeforeBack, 'backstep must increase depth');

  // Crouch (E) works cleanly while staying first-person
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__fpsRunDebug?.().combat?.tactical?.crouchProgress >= 0.95);
  await page.mouse.up({ button: 'right' });
  await page.screenshot({ path: path.join(runDir, 'combat-crouch.png') });
  await page.keyboard.press('KeyE');

  // Quick-knife (V) triggers slash animation without switching slots
  await page.keyboard.press('KeyV');
  await page.waitForFunction(() => window.__fpsRunDebug?.().combat?.knifeSlashTimer > 0);

  // 5. Shoot explosive barrel (aimed ADS) & kill Stage 1 enemies into report
  await page.mouse.down({ button: 'right' });
  await page.waitForFunction(() => window.__fpsRunDebug?.().combat?.adsProgress > 0.85);
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = await page.evaluate(() => window.__fpsRunDebug());
    if (cur.combat && cur.combat.stats.propsTriggered >= 1) break;
    const barrel = cur.combat?.props?.find((p) => p.kind === 'barrel');
    assert.ok(barrel, 'stage 1 must include an explosive barrel prop');
    await page.mouse.move(barrel.x, barrel.y);
    await page.waitForTimeout(160);
    await page.mouse.click(barrel.x, barrel.y);
    await page.waitForTimeout(120);
  }
  const afterBarrel = await page.evaluate(() => window.__fpsRunDebug());
  assert.ok(afterBarrel.combat && afterBarrel.combat.stats.propsTriggered >= 1, 'barrel must explode');

  for (let i = 0; i < 48; i++) {
    const st = await page.evaluate(() => window.__fpsRunDebug());
    if (st.phase === 'report' || st.combat?.outcome === 'victory') break;
    const target = st.combat?.enemies?.[0];
    if (!target) break;
    const pt = await page.evaluate((uid) => window.__fpsRunDebug().combat.partPoint(uid, 'head'), target.uid);
    if (pt) {
      await page.mouse.move(pt.x, pt.y);
      await page.waitForTimeout(110);
      await page.mouse.click(pt.x, pt.y);
      await page.waitForTimeout(115);
      if (st.combat?.ammo?.mag === 0) {
        await page.keyboard.press('KeyR');
        await page.waitForTimeout(1250);
      }
    }
  }
  await page.mouse.up({ button: 'right' });
  await page.getByTestId('run-report').waitFor({ state: 'visible', timeout: 8000 });
  await page.screenshot({ path: path.join(runDir, 'report.png') });

  // 6. Return to title cleanly & defeat/restart loop
  await page.getByTestId('spectrum-exit-title').click();
  await page.getByTestId('spectrum-title').waitFor({ state: 'visible', timeout: 5000 });
  await page.getByTestId('spectrum-start-run').click();
  await page.getByTestId('run-start-combat').click();
  await page.getByTestId('run-combat').waitFor({ state: 'visible', timeout: 5000 });
  await page.getByTestId('run-ended').waitFor({ state: 'visible', timeout: 45000 });
  const defeat = await page.evaluate(() => window.__fpsRunDebug());
  assert.equal(defeat.outcome, 'defeated');
  assert.equal(defeat.hp, 0);
  await page.getByTestId('run-restart').click();
  await page.getByTestId('run-prep').waitFor({ state: 'visible', timeout: 5000 });
  await page.getByTestId('spectrum-exit-title').click();
  await page.getByTestId('spectrum-title').waitFor({ state: 'visible', timeout: 5000 });
  await page.setViewportSize({ width: 900, height: 720 });
  await page.waitForTimeout(100);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  // 7. RE4R 1v1 pistol + knife drill verification with deterministic clock
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.clock.install();
  await page.goto(url + '?drill', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  const advance = (ms) =>
    page.evaluate((t) => {
      window.advanceTime(t);
      return window.__fpsRunDebug().combat;
    }, ms);
  const drill = async (i) => {
    await page.getByTestId('drill-' + i).click({ force: true });
    await page.mouse.move(640, 360);
    const start = await advance(0);
    assert.equal(start.drill, true);
    assert.deepEqual(start.slots, ['sls_pistol', 'combat_knife']);
    assert.equal(start.enemies.length, i === 4 ? 3 : 1);
  };
  const waitWindupStart = async (maxMs = 4500) => {
    let waited = 0;
    while (waited < maxMs) {
      const st = await advance(40);
      waited += 40;
      if (st.enemies[0]?.chargeMs > 0) return st;
    }
    throw new Error(`Enemy did not enter windup within ${maxMs}ms`);
  };

  // Placeholder SFX starts muted and toggles cleanly
  await drill(1);
  assert.equal((await advance(0)).sfxEnabled, false);
  await page.getByTestId('run-sfx-toggle').click({ force: true });
  assert.equal((await advance(0)).sfxEnabled, true);
  await page.getByTestId('run-sfx-toggle').click({ force: true });

  // Fast slash: passive guard (-10 knife, 0 HP damage, gloved knife visual)
  await drill(1);
  const bkStart = (await advance(0)).knife;
  const bkReady = await waitWindupStart();
  const bkWind = bkReady.enemies[0].attack?.windupMs ?? 560;
  assert.ok(bkWind - bkReady.enemies[0].chargeMs > 260, 'guard test must start before parry window');
  await page.keyboard.down('Space');
  await advance(120);
  await page.screenshot({ path: path.join(runDir, 'guard_knife.png') });
  const bkAfter = await advance(bkWind + 120);
  assert.equal(bkAfter.hp, 100, 'RE4R guard blocks HP loss');
  assert.equal(bkAfter.knife, bkStart - 10, 'RE4R guard spends 10 knife durability');
  await page.keyboard.up('Space');

  // Perfect parry (-2 knife) -> free kick -> prone (pose 4) -> knife-stab finisher (-18 knife)
  await drill(1);
  const pStart = (await advance(0)).knife;
  const pReady = await waitWindupStart();
  const windupMs = pReady.enemies[0].attack?.windupMs ?? 560;
  await advance(Math.max(0, windupMs - pReady.enemies[0].chargeMs - 140));
  await page.screenshot({ path: path.join(runDir, 'near.png') });
  await page.keyboard.press('Space');
  const pAfter = await advance(200);
  assert.equal(pAfter.impact?.kind, 'parry');
  assert.equal(pAfter.knife, pStart - 2, 'parry costs 2 durability');
  assert.equal(pAfter.enemies[0].executable, true, 'parry opens free kick');
  await page.screenshot({ path: path.join(runDir, 'parry.png') });

  // Free kick -> prone ground struggle (pose=4)
  await page.keyboard.press('KeyF');
  const afterKick = await advance(120);
  assert.equal(afterKick.knife, pStart - 2, 'kick is free');
  assert.ok(afterKick.enemies[0].proneMs > 0, 'kick sends enemy prone');
  await page.screenshot({ path: path.join(runDir, 'prone.png') });

  // Prone knife-stab finisher (-18 knife)
  await advance(260);
  await page.keyboard.press('KeyF');
  const afterFinish = await advance(100);
  assert.equal(afterFinish.knife, pStart - 20, 'prone finisher costs 18 durability');

  // Grab -> knife escape (-20 knife)
  await drill(2);
  const gStart = (await advance(0)).knife;
  const gReady = await waitWindupStart();
  const gWind = gReady.enemies[0].attack?.windupMs ?? 680;
  const gAfter = await advance(gWind - gReady.enemies[0].chargeMs + 100);
  assert.equal(gAfter.grabbed, true, 'grab must latch onto player');
  await page.screenshot({ path: path.join(runDir, 'grabbed.png') });
  await page.keyboard.press('Space');
  const gEsc = await advance(80);
  assert.equal(gEsc.grabbed, false);
  assert.equal(gEsc.knife, gStart - 20, 'grab escape costs 20 durability');

  // Three-enemy crowd check
  await drill(4);
  await advance(1700);
  await page.screenshot({ path: path.join(runDir, 'squad.png') });
  await page.getByRole('button', { name: '退出', exact: true }).click({ force: true });
  await page.getByTestId('spectrum-title').waitFor();
  assert.equal(errors.length, 0, `Unexpected runtime errors:\n${errors.join('\n')}`);
  console.log(
    `PASS spectrum-breach (${isProduction ? 'prod' : 'dev'}): RE4R loop verified, artifacts -> ${runDir}`,
  );
} finally {
  await browser?.close();
  server?.kill('SIGTERM');
}
