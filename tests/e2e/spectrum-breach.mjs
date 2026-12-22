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
  const port = await findFreePort();
  const url = `http://127.0.0.1:${port}/`;
  server = startServer(port);
  await waitForServer(url);

  browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

  // 1. Standalone title screen (PS1 retro 360p default, zero lab nav)
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.getByTestId('spectrum-title').waitFor({ state: 'visible', timeout: 5000 });
  assert.equal(await page.locator('.lab-nav').count(), 0, 'standalone app must not render lab nav');
  const badgeText = await page.getByTestId('spectrum-style-badge').textContent();
  assert.ok(badgeText?.includes('PS1 复古') && badgeText?.includes('360p'), `unexpected default style badge: ${badgeText}`);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: path.join(runDir, 'title-ps1.png') });

  // 2. Display & keymap settings modal (switch 270p -> 360p, persisted)
  await page.getByTestId('spectrum-open-settings').click();
  await page.getByTestId('spectrum-settings-modal').waitFor({ state: 'visible', timeout: 3000 });
  await page.getByTestId('settings-tier-270p').click();
  await page.waitForTimeout(80);
  assert.ok((await page.getByTestId('spectrum-style-badge').textContent())?.includes('270p'));
  await page.getByTestId('settings-tier-360p').click();
  await page.waitForTimeout(80);
  assert.ok((await page.getByTestId('spectrum-style-badge').textContent())?.includes('360p'));
  await page.getByRole('button', { name: '关闭' }).click();

  // 3. Pick preset & enter 7x4 prep phase
  await page.getByTestId('title-preset-precision_exec').click();
  await page.getByTestId('spectrum-start-run').click();
  await page.getByTestId('run-prep').waitFor({ state: 'visible', timeout: 5000 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: path.join(runDir, 'prep.png') });

  // 4. Enter Stage 1 real-time PS1 retro 2.5D combat
  await page.getByTestId('run-start-combat').click();
  await page.getByTestId('run-combat').waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady === true, { timeout: 5000 });
  await page.waitForTimeout(240);
  const st0 = await page.evaluate(() => window.__fpsRunDebug());
  assert.equal(st0.renderStyle, 'ps1_retro', 'default style must be ps1_retro');
  assert.equal(st0.ps1Tier, '360p', 'default PS1 tier must be 360p');
  assert.equal(st0.postFxActive, true, 'PS1 post-fx must be active');
  await page.screenshot({ path: path.join(runDir, 'combat-ps1.png') });

  // 5. Shoot explosive barrel & kill Stage 1 enemies into report
  const barrel = st0.combat?.props?.find((p) => p.kind === 'barrel');
  assert.ok(barrel, 'stage 1 must include an explosive barrel prop');
  await page.mouse.move(barrel.x, barrel.y);
  await page.waitForTimeout(80);
  await page.mouse.click(barrel.x, barrel.y);
  await page.waitForTimeout(100);
  const afterBarrel = await page.evaluate(() => window.__fpsRunDebug());
  assert.ok(afterBarrel.combat && afterBarrel.combat.stats.propsTriggered >= 1, 'barrel must explode');

  await page.mouse.down({ button: 'right' });
  for (let i = 0; i < 45; i++) {
    const st = await page.evaluate(() => window.__fpsRunDebug());
    if (st.phase === 'report' || st.combat?.outcome === 'victory') break;
    const target = st.combat?.enemies?.[0];
    if (!target) break;
    const pt = await page.evaluate((uid) => window.__fpsRunDebug().combat.partPoint(uid, 'head'), target.uid);
    if (pt) {
      await page.mouse.move(pt.x, pt.y);
      await page.waitForTimeout(90);
      await page.mouse.click(pt.x, pt.y);
      await page.waitForTimeout(95);
      if (st.combat?.ammo?.mag === 0) {
        await page.keyboard.press('KeyR');
        await page.waitForTimeout(1250);
      }
    }
  }
  await page.mouse.up({ button: 'right' });
  await page.getByTestId('run-report').waitFor({ state: 'visible', timeout: 8000 });
  await page.screenshot({ path: path.join(runDir, 'report.png') });

  // 6. Return to title cleanly & verify 900x720 responsive layout
  await page.getByTestId('spectrum-exit-title').click();
  await page.getByTestId('spectrum-title').waitFor({ state: 'visible', timeout: 5000 });
  await page.setViewportSize({ width: 900, height: 720 });
  await page.waitForTimeout(100);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  assert.equal(errors.length, 0, `Unexpected runtime errors:\n${errors.join('\n')}`);
  console.log(`PASS spectrum-breach (${isProduction ? 'prod' : 'dev'}): title + settings + prep + PS1 combat + report + exit verified, artifacts -> ${runDir}`);
} finally {
  await browser?.close();
  server?.kill('SIGTERM');
}
