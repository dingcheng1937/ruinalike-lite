import { lockMouse, turnMouse, aimAt, fireMouse } from './corridor-controls.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { checkCorridorLines } from './spectrum-lines.mjs';
import { checkInk } from './spectrum-ink.mjs';
import { checkCenterAim } from './spectrum-center-aim.mjs';
import { checkCaseDrag } from './spectrum-case.mjs';
import { playIsolatedBranch, playThreeBattles } from './spectrum-victory.mjs';
import { checkSpectrumEntries } from './spectrum-entries.mjs';
import { checkMelee } from './spectrum-melee.mjs';
import { checkMetaProfile } from './spectrum-profile.mjs';
import { checkPrologue } from './spectrum-prologue.mjs';
import { checkSector04 } from './spectrum-sector04.mjs';
import { checkAnatomy } from './sector04-anatomy.mjs';
import { checkSectorHud } from './sector04-hud.mjs';
import { checkSectorDuel } from './sector04-duel.mjs';
import { checkDuel3d } from './sector04-3d.mjs';
import { checkSectorBarrel } from './sector04-barrel.mjs';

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

try {
  fs.mkdirSync(runDir, { recursive: true });
  if (isProduction) {
    const assetDir = path.join(root, 'artifacts', 'spectrum-breach', 'web', 'assets');
    const files = fs.readdirSync(assetDir);
    assert.ok(!files.some(file => /^(?:night-shift|paper-scavenger).*\.(glb|blend)$/i.test(file)),
      'the Blender comparison must stay in development');
    assert.ok(!files.some(file => /^(?:paper-\d+-.*\.webp|poses-.*\.json|zones-.*\.bin)$/i.test(file)),
      'the pre-rendered comparison must stay in development');
    const sources = files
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
    assert.ok(!sources.some(source => /sector04[/\\](?:duel3d|paper2d)[/\\]/.test(source)),
      'the 3D and pre-rendered comparison drills must not enter production');
  }
  const port = await findFreePort();
  const url = `http://127.0.0.1:${port}/`;
  server = startServer(port);
  await waitForServer(url);

  browser = await chromium.launch({
    headless: true,
    args: ['--disable-webgl'],
  });
  const filters = process.argv.filter(arg => arg.endsWith('-only'));
  const [only] = filters;
  assert.ok(filters.length <= 1 && (!only || ['--sector04-only', '--prologue-only', '--preservation-only', '--melee-only', '--duel3d-only'].includes(only)),
    'choose one supported Spectrum test filter');
  assert.ok(!isProduction || only !== '--duel3d-only', 'Three.js duel is a dev-only comparison');
  if (!isProduction && (!only || only === '--duel3d-only' || only === '--sector04-only')) {
    await checkDuel3d(browser, url, runDir);
    console.log('PASS Three.js duel and original');
  }
  if (!only || only === '--preservation-only') {
    await checkSpectrumEntries(browser, url, isProduction);
    await playIsolatedBranch(browser, url, runDir, 'deep');
    console.log(`PASS spectrum entries and deep route (${isProduction ? 'prod' : 'dev'}), artifacts -> ${runDir}`);
  }
  if (!only || only === '--sector04-only') {
    await checkSector04(browser, url, runDir);
    await checkSectorHud(browser, url, runDir);
    await checkSectorDuel(browser, url, runDir);
    await checkSectorBarrel(browser, url, runDir);
    await checkAnatomy(browser, url, runDir);
    console.log(`PASS sector04 (${isProduction ? 'prod' : 'dev'}), artifacts -> ${runDir}`);
  }
  if (!only || only === '--prologue-only') {
    await checkPrologue(browser, url, runDir);
    console.log(`PASS spectrum prologue (${isProduction ? 'prod' : 'dev'}), artifacts -> ${runDir}`);
  }
  if (!only || only === '--melee-only') await checkMelee(browser, url);
  if (!only) await checkRegularRuns(browser, url);
} finally {
  await browser?.close();
  server?.kill('SIGTERM');
}

async function checkRegularRuns(browser, url) {
  const errors = [];
  await checkMetaProfile(browser, url);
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
  assert.equal(await page.getByTestId('spectrum-start-drill').count(), 1, 'title must expose the corridor drills');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: path.join(runDir, 'title-720.png') });

  const advanced = page.getByTestId('title-advanced');
  assert.ok(await page.getByTestId('spectrum-start-run').isVisible());
  assert.ok(await page.getByTestId('spectrum-open-demos').isHidden());
  await advanced.locator('summary').click();
  assert.ok(await page.getByTestId('spectrum-start-drill').isVisible());
  assert.ok(await page.getByTestId('spectrum-open-demos').isVisible());
  await advanced.getByRole('button', { name: '#42', exact: true }).click();
  await advanced.getByRole('button', { name: '#17', exact: true }).click();
  await page.getByTestId('title-style-comic_ink').click();
  assert.match(await page.getByTestId('spectrum-style-badge').innerText(), /美漫描边/);
  await page.getByTestId('title-style-realistic').click();
  await advanced.locator('summary').click();
  assert.ok(await page.getByTestId('spectrum-start-drill').isHidden());

  // 2. Display & keymap settings modal
  await page.getByTestId('spectrum-open-settings').click();
  await page.getByTestId('spectrum-settings-modal').waitFor({ state: 'visible', timeout: 3000 });
  await page.getByTestId('settings-style-comic_ink').click();
  await page.reload();
  assert.match(await page.getByTestId('spectrum-style-badge').innerText(), /美漫描边/);
  await page.getByTestId('spectrum-open-settings').click();
  await page.getByTestId('settings-style-realistic').click();
  await page.getByRole('button', { name: '关闭' }).click();

  // 3. Pick classic preset & enter 7x4 prep phase
  await page.getByTestId('title-mode-classic').click();
  await page.getByTestId('title-preset-precision_exec').click();
  await page.getByTestId('spectrum-start-run').click();
  await page.getByTestId('run-prep').waitFor({ state: 'visible', timeout: 5000 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: path.join(runDir, 'prep.png') });

  await checkCaseDrag(page);
  // 4. Enter decluttered RE4R-style 2D 720p corridor
  await page.getByTestId('run-start-combat').click();
  await page.getByTestId('run-combat').waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady === true, { timeout: 5000 });
  await lockMouse(page);
  await page.waitForTimeout(240);
  const st0 = await page.evaluate(() => window.__fpsRunDebug());
  assert.equal(st0.renderStyle, 'realistic');
  assert.equal(st0.industrial, true);
  assert.deepEqual(st0.resolution, [1280, 720]);
  assert.equal(st0.combat?.view, 'first_person');
  assert.equal(st0.combat.extractionHud, undefined, 'classic must retain wrist instruments');
  assert.equal(st0.combat.extractionImpacts, undefined);
  assert.equal(st0.combat.room, 'loading');
  assert.equal(st0.combat?.tactical?.position, 0);
  await page.screenshot({ path: path.join(runDir, 'combat-720.png') });

  // Right-click raise & focus aim
  await page.mouse.down({ button: 'right' });
  await page.waitForFunction(() => window.__fpsRunDebug?.().combat?.adsProgress > 0.9);
  await page.screenshot({ path: path.join(runDir, 'combat-ads.png') });

  // Holding D while pressing Space must guard/parry (RE4R single-button defense)
  await page.keyboard.down('KeyD');
  await page.keyboard.down('Space');
  await page.waitForFunction(() => window.__fpsRunDebug?.().combat?.tactical?.guardHeld === true);
  await page.keyboard.up('Space');
  await page.keyboard.up('KeyD');

  // A formal run has the same four-way dodge and cover as the practice corridor.
  assert.equal(st0.combat.drill, false);
  assert.equal(st0.combat.struggleGoal, 100);
  assert.ok(st0.combat.cover.length > 0);
  await page.keyboard.press('Shift+KeyS');
  await page.waitForFunction(() => window.__fpsRunDebug().combat.movement.position.z < -0.8);
  await page.keyboard.press('Tab');
  assert.match(await page.getByTestId('run-combat').innerText(), /停手后进度会回落/);
  const pausedZ = await page.evaluate(() => window.__fpsRunDebug().combat.movement.position.z);
  // Both styles draw the same paused scene. Switching back must restore the baked surfaces.
  for (const preset of ['comic_ink', 'realistic']) {
    await page.getByTestId('run-hud-style-' + preset).click();
    await page.waitForFunction((style) => {
      const view = window.__fpsRunDebug();
      return view.renderStyle === style && view.assetsReady && view.industrial === (style === 'realistic');
    }, preset);
  }
  await page.waitForTimeout(120);
  assert.equal(await page.evaluate(() => window.__fpsRunDebug().combat.movement.position.z), pausedZ);
  await page.keyboard.press('Tab');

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
    await aimAt(page, barrel);
    await page.waitForTimeout(160);
    await fireMouse(page);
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
      await aimAt(page, pt);
      await page.waitForTimeout(110);
      await fireMouse(page);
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

  // Carry the actual case into the next fight. A fresh fight must not inherit a held trigger.
  await page.getByTestId('run-to-draft').click();
  await page.getByTestId('run-draft-skip').click();
  await page.getByTestId('run-route-0').click();
  await page.getByTestId('run-start-combat').click();
  await page.getByTestId('run-combat').waitFor();
  const nextFight = await page.evaluate(() => window.__fpsRunDebug());
  assert.equal(nextFight.stageIndex, 1);
  assert.equal(nextFight.combat.room, 'corridor');
  assert.equal(nextFight.combat.stats.shotsFired, 0);
  assert.equal(nextFight.combat.reticle, null);
  assert.equal(nextFight.combat.firearm.fatigue, 0);
  await page.keyboard.press('Tab');
  await page.getByTestId('spectrum-pause-exit').click();

  // 6. Return to title cleanly & defeat/restart loop
  await page.getByTestId('spectrum-title').waitFor({ state: 'visible', timeout: 5000 });
  await page.getByTestId('spectrum-start-run').click();
  await page.getByTestId('run-start-combat').click();
  await page.getByTestId('run-combat').waitFor({ state: 'visible', timeout: 5000 });
  await lockMouse(page);
  await page.evaluate(() => window.advanceTime(45000));
  await page.getByTestId('run-ended').waitFor({ state: 'visible', timeout: 15000 });
  const defeat = await page.evaluate(() => window.__fpsRunDebug());
  assert.equal(defeat.outcome, 'defeated');
  assert.equal(defeat.hp, 0);
  assert.deepEqual(defeat.record, { runs: 1, wins: 0, bestGrade: 'C' });
  assert.equal(await page.getByTestId('run-injury-review').count(), 0);
  assert.equal(await page.getByTestId('run-restart').innerText(), '同种子换流派重开');
  await page.getByTestId('run-restart').click();
  const retry = await page.evaluate(() => window.__fpsRunDebug());
  assert.equal(retry.seed, defeat.seed);
  assert.equal(retry.hp, 100);
  assert.deepEqual(retry.record, defeat.record);
  await page.getByTestId('run-prep').waitFor({ state: 'visible', timeout: 5000 });
  await page.getByTestId('spectrum-exit-title').click();
  await page.getByTestId('spectrum-title').waitFor({ state: 'visible', timeout: 5000 });
  await page.setViewportSize({ width: 900, height: 720 });
  await page.waitForTimeout(100);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await page.setViewportSize({ width: 1280, height: 800 });
  // Playing classic first does not consume a new player's extraction tutorial.
  await page.getByTestId('title-mode-extraction').click();
  assert.match(await page.getByTestId('title-survival-overview').innerText(), /首次行动.*基础教学/);
  // Simulate a legacy save recorded before tutorial markers existed.
  await page.evaluate(() => localStorage.removeItem('ruinalike_spectrum_prologue_v1'));
  await page.reload();
  await page.getByTestId('title-mode-extraction').click();
  await page.getByTestId('title-replay-prologue').waitFor({ state: 'visible' });
  const finalRecord = await playThreeBattles(page, runDir);
  await page.setViewportSize({ width: 900, height: 720 });

  // The sci-fi preset has separate charge/release and continuous beam paths (classic mode).
  await page.getByTestId('title-mode-classic').click();
  await page.getByTestId('title-preset-scifi_breaker').click();
  await page.getByTestId('spectrum-start-run').click();
  await page.getByTestId('run-start-combat').click();
  await page.getByTestId('run-combat').waitFor();
  const readCombat = () => page.evaluate(() => window.__fpsRunDebug().combat);
  const stepCombat = (ms) => page.evaluate(t => window.advanceTime(t), ms);
  await lockMouse(page);
  await turnMouse(page, -250, -80);
  assert.equal((await readCombat()).activeWeaponId, 'x09_railgun');
  await page.mouse.down({ button: 'right' });
  await stepCombat(600);
  assert.equal((await readCombat()).railCharge, 0);
  await page.mouse.down();
  await stepCombat(350);
  assert.ok((await readCombat()).railCharge > 0.25);
  await page.mouse.up({ button: 'right' });
  await page.mouse.up();
  await stepCombat(350);
  assert.equal((await readCombat()).stats.shotsFired, 0);
  await page.mouse.down({ button: 'right' });
  await stepCombat(600);
  await page.mouse.down();
  await stepCombat(350);
  await page.mouse.up();
  await stepCombat(30);
  assert.equal((await readCombat()).stats.shotsFired, 1);
  assert.ok((await readCombat()).heat > 0);
  await page.mouse.down();
  await stepCombat(100);
  assert.equal((await readCombat()).railCharge, 0, 'cannot restart a charge during cooldown');
  await page.mouse.up();
  await page.keyboard.press('Digit2');
  assert.equal((await readCombat()).reticle, null);
  await stepCombat(500);
  assert.equal((await readCombat()).activeWeaponId, 'helios_laser');
  await page.keyboard.down('Shift');
  await page.mouse.down();
  await stepCombat(100);
  assert.equal((await readCombat()).beamActive, true);
  await page.keyboard.up('Shift');
  await page.mouse.up({ button: 'right' });
  await stepCombat(100);
  assert.equal((await readCombat()).beamActive, false);
  await page.mouse.down({ button: 'right' });
  await stepCombat(450);
  assert.equal((await readCombat()).beamActive, false);
  await page.mouse.up();
  await page.mouse.up({ button: 'right' });

  // The elemental preset uses the same combat view and resource clock.
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.getByTestId('title-mode-classic').click();
  await page.getByTestId('title-preset-elemental_combo').click();
  await page.getByTestId('spectrum-start-run').click();
  await page.getByTestId('run-start-combat').click();
  await page.getByTestId('run-combat').waitFor();
  await stepCombat(16);
  await lockMouse(page);
  assert.equal((await readCombat()).activeWeaponId, 'frost_prism');
  await page.mouse.down({ button: 'right' });
  await stepCombat(650);
  await page.mouse.down();
  await stepCombat(350);
  const ice = await readCombat();
  assert.ok(ice.beamActive && ice.mana < 97);
  await page.screenshot({ path: path.join(runDir, 'frost-beam.png') });
  await page.mouse.up();
  await stepCombat(400);
  const restored = await readCombat();
  assert.ok(!restored.beamActive && restored.mana > ice.mana);
  await page.keyboard.down('Shift');
  await fireMouse(page);
  const lance = await readCombat();
  assert.equal(restored.mana - lance.mana, 12, 'the preset coil reduces the 16 mana lance by 22%');
  assert.ok(lance.fireCooldown > 0 && lance.projectiles > 0);
  await fireMouse(page);
  assert.equal((await readCombat()).mana, lance.mana, 'no second cast during cooldown');
  await page.keyboard.up('Shift');
  await page.mouse.up({ button: 'right' });
  await page.keyboard.press('Digit2');
  await page.mouse.down({ button: 'right' });
  await stepCombat(900);
  assert.equal((await readCombat()).activeWeaponId, 'fire_tome');
  await page.keyboard.down('Shift');
  await page.mouse.down();
  await stepCombat(400);
  const casting = await readCombat();
  await page.mouse.up();
  // Read on the release frame. A partial second frame already regenerates mana.
  await stepCombat(1000 / 60);
  const meteor = await readCombat();
  assert.equal(casting.mana - meteor.mana, 28);
  assert.ok(meteor.fireCooldown > 0 && meteor.projectiles > 0);
  await page.keyboard.up('Shift');
  await page.mouse.up({ button: 'right' });

  // 7. Run the nine corridor drills with a deterministic clock.
  await page.setViewportSize({ width: 1280, height: 720 });
  // Room URLs each load their own render loop. Let them initialize before freezing the drill clock.
  await checkInk(page, url);
  await checkCenterAim(page, url);
  await checkCorridorLines(page, url, runDir);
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
    await page.keyboard.press('Tab');
    await page.getByTestId('drill-' + i).click({ force: true });
    await lockMouse(page);
    const start = await advance(0);
    assert.equal(start.drill, true);
    assert.equal(start.room, 'corridor');
    assert.equal(start.movement.position.z, 0);
    assert.equal(start.movement.position.x, 0);
    assert.equal(start.movement.position.cooldown, 0);
    assert.equal(start.movement.enemies.length, start.enemies.length);
    assert.deepEqual(start.slots, i === 7 || i === 8
      ? ['sls_pistol', 'vector_smg', 'm870_shotgun', 'm24_sniper', 'combat_knife']
      : ['sls_pistol', 'combat_knife']);
    assert.equal(start.enemies.length, i === 8 ? 2 : i === 4 || i === 7 ? 3 : 1);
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

  // Same world, keyboard and HUD as the movement drill. Target markers must be live.
  await drill(0);
  await turnMouse(page, 320, 60);
  const looking = await advance(50);
  assert.ok(looking.movement.position.yaw > 15);
  assert.equal(await page.locator('.radar .enemy').count(), 1);
  await turnMouse(page, -320, -60);
  await page.keyboard.down('w');
  const forward = await advance(200);
  assert.ok(Math.abs(forward.movement.position.z - .45) < 1e-6);
  assert.ok(Math.abs(forward.enemies[0].distance + .45 - looking.enemies[0].distance) < 1e-6);
  await page.keyboard.down('a');
  const turn = await advance(200);
  assert.equal(turn.movement.position.z, forward.movement.position.z);
  assert.ok(Math.abs(turn.tactical.position + .45) < 1e-6);
  await page.keyboard.up('w');
  await page.keyboard.up('a');
  await page.keyboard.down('s');
  await page.keyboard.down('Shift');
  const dodge = await advance(80);
  assert.equal(dodge.movement.position.dodge, 'KeyS');
  assert.equal(dodge.backstepCooldown, 0);
  await page.screenshot({path:path.join(runDir, 'drill-dodge.png')});
  await page.keyboard.up('Shift');
  await page.keyboard.up('s');
  const back = await advance(200);
  assert.ok(Math.abs(back.movement.position.z + .6) < 1e-6);
  await page.keyboard.down('w');
  await page.keyboard.press('Tab');
  assert.equal((await advance(500)).movement.position.z, back.movement.position.z);
  await page.keyboard.press('Tab');
  assert.equal((await advance(200)).movement.position.z, back.movement.position.z);
  await page.keyboard.up('w');

  // The same projected crate faces mask the lower body for rendering and shooting.
  await drill(0);
  await page.keyboard.down('a');
  await advance(920);
  await page.keyboard.up('a');
  await page.mouse.down({button:'right'});
  await advance(320);
  const cover = await page.evaluate(() => {
    const c = window.__fpsRunDebug().combat;
    return ['head', 'legs'].map(part => {
      const pt = c.partPoint(c.enemies[0].uid, part);
      return c.partAt(pt.x, pt.y);
    });
  });
  assert.deepEqual(cover, ['head', null]);
  await page.screenshot({path:path.join(runDir, 'drill-cover.png')});
  await page.mouse.up({button:'right'});

  await drill(3);
  await page.keyboard.down('a');
  await advance(600);
  await page.keyboard.up('a');
  await page.keyboard.down('w');
  const slide = await advance(1100);
  assert.equal(slide.movement.position.sliding, 'KeyD');
  assert.ok(slide.movement.position.x > -1.35);
  await page.keyboard.up('w');
  await page.screenshot({path:path.join(runDir, 'drill-slide.png')});

  // A raised shot and two knife strokes damage the same cover and clear its marker.
  await drill(3);
  await page.keyboard.down('a');
  await advance(720);
  await page.keyboard.up('a');
  await page.keyboard.press('e');
  await page.keyboard.down('w');
  const tucked = await advance(1070);
  await page.keyboard.up('w');
  assert.match(tucked.movement.notice,/蹲藏/);
  assert.equal(tucked.movement.position.sliding,null);
  await page.screenshot({path:path.join(runDir,'shelter.png')});
  await page.mouse.down({button:'right'});
  const peeking = await advance(300);
  assert.match(peeking.movement.notice,/探身/);
  assert.ok(peeking.tactical.crouchProgress < tucked.tactical.crouchProgress);
  await page.screenshot({path:path.join(runDir,'peek.png')});
  await turnMouse(page, 0, 350);
  await advance(180);
  await fireMouse(page);
  const damaged = await advance(40);
  assert.ok(damaged.cover.find(([bay])=>bay===0)[1] < 100);
  await turnMouse(page, 0, -350);
  await page.mouse.up({button:'right'});
  assert.match((await advance(290)).movement.notice,/蹲藏/);
  await page.keyboard.press('v');
  await advance(360);
  await page.keyboard.press('v');
  const broken = await advance(140);
  assert.ok(!broken.movement.boxes.some(b=>b.bay===0));
  assert.equal(broken.movement.notice,'');
  assert.equal(broken.tactical.crouching,true);
  await page.screenshot({path:path.join(runDir,'broken.png')});

  // Never latch an early trigger, even when held across the raise threshold.
  await drill(6);
  const initial = await advance(0);
  assert.equal(initial.reticle, null);
  assert.equal(await page.getByTestId('part-drill').count(), 0);
  await page.mouse.down();
  await advance(100);
  await page.mouse.down({ button: 'right' });
  await page.mouse.up();
  await fireMouse(page);
  assert.equal((await advance(50)).reticle, null);
  const raised = await advance(300);
  assert.deepEqual(raised.ammo, initial.ammo);
  assert.ok(initial.firearm.pose.y - raised.firearm.pose.y < 90);
  assert.equal(raised.stats.shotsFired, 0);
  assert.ok(raised.reticle);
  const steady = await advance(600);
  assert.deepEqual(steady.reticle, raised.reticle);
  assert.deepEqual(steady.reticle, {x: 640, y: 360});
  // Verify both horizontal arms around the open center using actual canvas pixels.
  const hasArms = () => page.evaluate(() => {
    const { reticle } = window.__fpsRunDebug().combat;
    const cv = document.querySelector('.fr-fps-canvas');
    const sx = cv.width / cv.clientWidth, sy = cv.height / cv.clientHeight;
    const white = (x,y) => cv.getContext('2d').getImageData(Math.floor(x*sx), Math.floor(y*sy), 1, 1)
      .data.slice(0,3).every(v => v > 180);
    return [-1,1].every(sign => Array.from({length:28},(_,i)=>i+7)
      .some(dx=>[-0.5,0,0.5].some(dy=>white(reticle.x+sign*dx,reticle.y+dy))));
  });
  assert.ok(await hasArms());
  await page.mouse.down();
  const shot = await advance(0);
  assert.deepEqual(shot.lastShot, steady.reticle);
  assert.equal(shot.ammo.mag, initial.ammo.mag - 1);
  assert.ok((await advance(50)).camera.camY < steady.camera.camY);
  await page.mouse.up({ button: 'right' });
  await advance(300);
  await page.mouse.up();
  await fireMouse(page);
  const lowered = await advance(20);
  assert.equal(lowered.reticle, null);
  assert.deepEqual(lowered.ammo, shot.ammo);
  await page.mouse.down({ button: 'right' });
  await advance(400);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await fireMouse(page);
  assert.deepEqual((await advance(250)).ammo, shot.ammo);
  await page.mouse.up({ button: 'right' });

  // A stationary pointer must stay on the same ray through the whole zoom, even across the corridor.
  for (const side of [-1, 1]) {
    await drill(6);
    const key = side < 0 ? 'a' : 'd';
    await page.keyboard.down(key);
    await advance(1000);
    await page.keyboard.up(key);
    await turnMouse(page, -side * 180, 40);
    const free = await advance(50);
    assert.ok(side * free.movement.position.x > 2);
    assert.ok(side * free.movement.position.yaw < -5);
    assert.equal(free.movement.front, free.enemies[0].uid);
    for (const pressed of [true, false, true, false]) {
      if (pressed) await page.mouse.down({ button:'right' });
      else await page.mouse.up({ button:'right' });
      for (const ms of [70, 430]) {
        const state = await advance(ms);
        const { zoom } = state.camera;
        assert.equal(state.movement.position.yaw, free.movement.position.yaw);
        assert.equal(state.movement.position.pitch, free.movement.position.pitch);
        if (state.reticle) assert.deepEqual(state.reticle, {x: 640, y: 360});
        if (pressed && ms === 430) assert.ok(zoom > 1 && zoom <= 1.16);
      }
      if (pressed) await page.screenshot({path:path.join(runDir, 'wall-aim-' + side + '.png')});
    }
  }

  // Panning only changes the view. Walking displaces the gun and the player.
  await drill(6);
  await page.mouse.down({button:'right'});
  await advance(300);
  await turnMouse(page, 360, 280);
  const panned = await advance(550);
  assert.equal(panned.tactical.position, 0);
  assert.ok(panned.movement.position.yaw > 20);
  assert.ok(panned.movement.position.pitch < -20);
  await turnMouse(page, -360, -280);
  await page.keyboard.down('d');
  const strafeMs = 540;
  const moving = await advance(strafeMs);
  await page.keyboard.up('d');
  assert.ok(Math.abs(moving.tactical.position - 2.25 * strafeMs / 1000) < 1e-5);
  assert.ok(moving.firearm.pose.angle < 0);
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.press('r');
  const loading = await advance(140);
  assert.ok(loading.reloading);
  await page.keyboard.down('Space');
  const guarding = await advance(120);
  assert.equal(guarding.reloading, false);
  assert.deepEqual(guarding.ammo, loading.ammo);
  assert.equal(guarding.reticle,null);
  await page.keyboard.up('Space');
  await page.mouse.up({button:'right'});

  // Placeholder SFX starts muted and toggles cleanly
  await drill(1);
  await page.keyboard.press('Tab');
  assert.equal((await advance(0)).sfxEnabled, false);
  await page.getByTestId('run-sfx-toggle').click({ force: true });
  assert.equal((await advance(0)).sfxEnabled, true);
  await page.getByTestId('run-sfx-toggle').click({ force: true });

  await page.keyboard.press('Tab');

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
  const yellow = await advance(Math.max(0, windupMs - pReady.enemies[0].chargeMs - 220));
  assert.ok(yellow.enemies[0].parryWindow, 'the tactical window already opens before 185 ms');
  await advance(80);
  await page.screenshot({ path: path.join(runDir, 'near.png') });
  await page.keyboard.press('Space');
  const pAfter = await advance(200);
  assert.equal(pAfter.impact?.kind, 'parry');
  assert.equal(pAfter.knife, pStart - 2, 'parry costs 2 durability');
  assert.equal(pAfter.enemies[0].executable, true, 'parry opens free kick');
  await page.screenshot({ path: path.join(runDir, 'parry.png') });

  // Free kick -> prone ground struggle (pose=4)
  await page.keyboard.press('KeyF');
  const lift = await advance(120);
  assert.equal(lift.interaction?.kind,'kick');
  assert.equal(lift.enemies[0].proneMs,0,'no knockback before contact');
  assert.equal(lift.enemies[0].hp, pAfter.enemies[0].hp);
  await page.keyboard.press('KeyF');
  const afterKick = await advance(130);
  await page.screenshot({path:path.join(runDir,'kick-contact.png')});
  assert.equal(afterKick.knife, pStart - 2, 'kick is free');
  assert.ok(afterKick.enemies[0].hp < lift.enemies[0].hp, 'kick hits only on contact');
  assert.ok(afterKick.enemies[0].proneMs > 0, 'kick sends enemy prone');
  await advance(350);
  await page.screenshot({ path: path.join(runDir, 'prone.png') });

  // Prone knife-stab finisher (-18 knife)
  await page.keyboard.press('KeyF');
  assert.equal((await advance(100)).interaction,null,'cannot stab from the kick position');
  await page.keyboard.down('w');
  const close = await advance(900);
  await page.keyboard.up('w');
  assert.ok(close.enemies[0].proneFinishable);
  await page.keyboard.press('KeyF');
  const wind = await advance(350);
  assert.equal(wind.interaction?.kind,'finish');
  assert.equal(wind.interaction.finishKind, 'knife');
  assert.equal(wind.knife,pStart-2);
  const afterFinish = await advance(115);
  await page.screenshot({path:path.join(runDir,'finish.png')});
  assert.equal(afterFinish.knife, pStart - 20, 'prone finisher costs 18 durability');

  await drill(2);
  const grabWindup = await waitWindupStart();
  assert.ok(grabWindup.movement.grabWarning);
  await page.keyboard.press('e');
  const duckedGrab = await advance(grabWindup.enemies[0].attack.windupMs + 50);
  assert.equal(duckedGrab.grabbed, false);
  assert.equal(duckedGrab.stats.crouchEvades, 1);

  // Neither guard nor knife can skip the QTE. Failure keeps draining through death.
  await drill(2);
  const gStart = (await advance(0)).knife;
  const gReady = await waitWindupStart();
  const gWind = gReady.enemies[0].attack?.windupMs ?? 680;
  assert.equal(await page.getByTestId('grab-warning').count(), 1);
  await advance(gWind - gReady.enemies[0].chargeMs - 150);
  await page.keyboard.down('Space');
  await page.screenshot({path:path.join(runDir, 'grab-warning.png')});
  const grabContact = await advance(190);
  await page.keyboard.up('Space');
  assert.equal(grabContact.stats.parries, 0);
  assert.equal(grabContact.knife, gStart);
  assert.equal(await page.getByTestId('grab-warning').count(), 0);
  assert.equal(grabContact.interaction?.kind, 'grab');
  assert.equal(await page.getByTestId('grab-prompt').count(), 0);
  const gAfter = await advance(300);
  assert.equal(gAfter.grabbed, true, 'grab must latch onto player');
  assert.ok(gAfter.enemies[0].bounds.height > grabContact.enemies[0].bounds.height * 1.45,
    'pull the attacker into the lens before struggle starts');
  await page.screenshot({ path: path.join(runDir, 'grabbed.png') });
  await page.keyboard.press('Space');
  await page.keyboard.press('KeyV');
  const stuck = await advance(1500);
  assert.equal(stuck.grabbed, true);
  assert.equal(stuck.struggle, 0);
  assert.equal(stuck.knife, gStart);
  assert.equal(stuck.hp, gAfter.hp - 12);
  const dead = await advance(11000);
  assert.equal(dead.hp, 0);
  assert.equal(dead.outcome, 'defeated');
  assert.equal(dead.grabbed, false);
  assert.equal(dead.interaction, null);

  await drill(2);
  const grapple = (await waitWindupStart()).enemies[0];
  const held = await advance(grapple.attack.windupMs - grapple.chargeMs + 340);
  assert.equal(held.grabbed, true);
  assert.equal(held.struggleGoal, st0.combat.struggleGoal);
  await page.keyboard.down('f');
  await page.keyboard.down('f');
  await page.keyboard.up('f');
  const attempt = await advance(100);
  assert.equal(attempt.struggle, 1, 'auto-repeat must not count as another press');
  await page.keyboard.press('Tab');
  await page.keyboard.press('f');
  const frozen = await advance(1600);
  assert.equal(frozen.hp, attempt.hp);
  assert.equal(frozen.struggle, 1);
  assert.equal(frozen.struggleProgress, attempt.struggleProgress);
  await page.keyboard.press('Tab');
  await page.keyboard.press('f');
  const slow = await advance(1000);
  assert.equal(slow.struggleProgress, 0);
  assert.equal(slow.hp, held.hp - 8);
  const bar = page.getByTestId('grab-prompt').getByRole('progressbar');
  await page.keyboard.press('f');
  for (let i = 1; i < 4; i++) {
    await advance(200);
    await page.keyboard.press('f');
  }
  assert.ok(Math.abs(Number(await bar.getAttribute('aria-valuenow')) - 50) <= 1);
  await page.screenshot({path:path.join(runDir, 'grab-half.png')});
  let last;
  for (let i = 4; i < 9; i++) {
    last = await advance(200);
    assert.equal(last.grabbed, true);
    await page.keyboard.press('f');
  }
  const escaped = await advance(60);
  assert.equal(escaped.grabbed, false);
  assert.equal(escaped.hp, last.hp);
  assert.equal(await bar.getAttribute('aria-valuenow'), '100');
  assert.equal((await advance(300)).hp, last.hp);
  assert.equal(await bar.count(), 0);
  assert.equal(escaped.knife, held.knife);
  assert.equal(escaped.enemies[0].hp, held.enemies[0].hp);
  assert.ok(escaped.enemies[0].distance > held.enemies[0].distance);

  // Empty magazine and exactly one parry. The depleted blade must still work.
  await drill(5);
  const lastGuard = await waitWindupStart();
  assert.equal(lastGuard.knife, 2);
  assert.equal(lastGuard.activeWeaponId, 'combat_knife');
  const lead = lastGuard.enemies[0];
  await advance(lead.attack.windupMs - lead.chargeMs - 120);
  await page.keyboard.press('Space');
  const spent = await advance(210);
  assert.equal(spent.stats.parries, 1);
  assert.equal(spent.knife, 0);
  assert.equal(spent.fists, true);
  assert.match(await page.locator('.fr-bottom').innerText(), /徒手防御会扣血/);
  await page.keyboard.down('Space');
  assert.ok((await advance(20)).tactical.guardHeld);
  await page.screenshot({path:path.join(runDir, 'fist-guard.png')});
  await page.keyboard.up('Space');
  await page.keyboard.press('KeyV');
  const weakHit = await advance(40);
  assert.equal(weakHit.swingContact, 'enemy');
  assert.equal(weakHit.fistHand, 1);
  assert.equal(weakHit.enemies[0].hp, spent.enemies[0].hp - 5);
  await page.keyboard.press('KeyV');
  assert.equal((await advance(40)).enemies[0].hp, weakHit.enemies[0].hp);
  await page.keyboard.press('Tab');
  await advance(750);
  await page.keyboard.press('Tab');
  await page.keyboard.press('KeyV');
  assert.equal((await advance(30)).enemies[0].hp, weakHit.enemies[0].hp);
  await advance(450);
  await fireMouse(page);
  const weakAgain = await advance(40);
  assert.equal(weakAgain.fistHand, -weakHit.fistHand, 'a rejected attack does not alternate hands');
  assert.equal(weakAgain.enemies[0].hp, weakHit.enemies[0].hp - 5);
  assert.equal(weakAgain.knife, 0);
  await page.screenshot({ path: path.join(runDir, 'last-guard.png') });

  // Break the blade on a parry. The kick is still free and the second F uses a foot.
  await drill(5);
  const lastStrike = (await waitWindupStart()).enemies[0];
  await advance(lastStrike.attack.windupMs - lastStrike.chargeMs - 120);
  await page.keyboard.press('Space');
  assert.equal((await advance(210)).knife, 0);
  await page.keyboard.press('KeyF');
  assert.equal((await advance(120)).interaction?.kind, 'kick');
  await advance(480);
  await page.keyboard.down('w');
  const stompTarget = await advance(900);
  await page.keyboard.up('w');
  assert.ok(stompTarget.enemies[0].proneFinishable);
  await page.keyboard.press('KeyF');
  assert.equal((await advance(350)).interaction?.finishKind, 'stomp');
  const stomp = await advance(115);
  assert.equal(stomp.stats.executions, stompTarget.stats.executions + 1);
  assert.equal(stomp.knife, 0);
  await page.screenshot({ path: path.join(runDir, 'stomp.png') });

  // Aim with the fixed central reticle, through the same mask used for damage.
  await drill(1);
  await page.mouse.down({ button: 'right' });
  const incoming = await waitWindupStart();
  const trackPart = async (ms, part) => {
    const track = async () => {
      const pt = await page.evaluate(part => {
        const c = window.__fpsRunDebug().combat;
        return c.partPoint(c.enemies[0].uid, part);
      }, part);
      await aimAt(page, pt);
    };
    const readPart = () => page.evaluate(() => {
      const c = window.__fpsRunDebug().combat;
      const rect = document.querySelector('.fr-fps-canvas').getBoundingClientRect();
      return c.partAt(c.reticle.x + rect.left, c.reticle.y + rect.top);
    });
    await track();
    let state = await advance(ms);
    let targeted = await readPart();
    // Relative mouse deltas are consumed on a frame. Reacquire a moving limb
    // after a large pitch change instead of testing the old ray at advance(0).
    for (let frame = 0; frame < 4 && targeted !== part; frame++) {
      await track();
      state = await advance(1000 / 60);
      targeted = await readPart();
    }
    assert.equal(targeted, part);
    assert.equal(state.tactical.position, 0);
    return state;
  };
  const chest = await trackPart(40, 'body');
  assert.equal(chest.enemies[0].distance, incoming.enemies[0].distance);
  await page.screenshot({ path: path.join(runDir, 'contact-chest.png') });
  const high = await trackPart(180, 'head');
  assert.deepEqual(high.reticle, chest.reticle);
  assert.ok(high.movement.position.pitch > chest.movement.position.pitch);
  await page.screenshot({ path: path.join(runDir, 'contact-head.png') });
  const low = await trackPart(220, 'legs');
  assert.ok(low.movement.position.pitch < chest.movement.position.pitch);
  assert.equal(low.firearm.pose.x, low.reticle.x);
  assert.ok(low.firearm.pose.y > low.reticle.y);
  await page.screenshot({ path: path.join(runDir, 'contact-legs.png') });
  await page.mouse.up({ button: 'right' });

  // Read both contact types and the thrower's cover from the live masks.
  await drill(1);
  const slash = (await waitWindupStart()).enemies[0];
  const struck = await advance(slash.attack.windupMs - slash.chargeMs + 65);
  assert.equal(struck.impact?.source, 'slash');
  assert.equal(struck.impact?.kind, 'hurt');
  assert.equal(struck.hp, 88);
  assert.ok(struck.enemies[0].distance < 1.12);
  await page.screenshot({path:path.join(runDir,'slash-hit.png')});
  await drill(3);
  const thrown = (await waitWindupStart()).enemies[0];
  const axeHit = await advance(thrown.attack.windupMs - thrown.chargeMs + 1000);
  assert.equal(axeHit.impact?.source,'axe');
  assert.equal(axeHit.impact?.kind,'hurt');
  assert.equal(axeHit.hp, 81);
  await page.screenshot({path:path.join(runDir,'axe-hit.png')});
  const headUnderReticle = () => page.evaluate(() => {
    const c=window.__fpsRunDebug().combat;
    const p=c.partPoint(c.enemies[0].uid,'head');
    return c.partAt(p.x,p.y);
  });
  await advance(2550);
  assert.equal(await headUnderReticle(),null);
  await advance(1100);
  assert.equal(await headUnderReticle(),'head');
  await page.screenshot({path:path.join(runDir,'thrower-peek.png')});

  // Back away while the thrower returns to cover. Probe the floor below the hidden feet.
  await drill(3);
  const backThrow = (await waitWindupStart()).enemies[0];
  await advance(backThrow.attack.windupMs - backThrow.chargeMs + 1150);
  await page.keyboard.down('s');
  await advance(1900);
  await page.keyboard.up('s');
  const hidden = (await advance(500)).enemies[0];
  assert.ok(hidden.distance > 7.5 && hidden.duck === 1 && hidden.coverBay === 0);
  const leaks = await page.evaluate(() => {
    const c = window.__fpsRunDebug().combat;
    const { x, y, height, width } = c.enemies[0].bounds;
    for (let i = -width / 2; i <= width / 2; i += 3) {
      for (let j = 0; j < height * .55; j += 3) {
        if (c.partAt(x + i, y + j)) return true;
      }
    }
    return false;
  });
  assert.equal(leaks, false, 'no hidden body parts can be hit below the crate');
  await page.screenshot({path:path.join(runDir, 'thrower-hidden-far.png')});
  const peek = (await advance(1100)).enemies[0];
  assert.equal(peek.duck, 0);
  assert.ok(Math.abs(peek.bounds.y - hidden.bounds.y) < 1, 'the foot stays planted when peeking');
  assert.equal(await headUnderReticle(), 'head');

  // A4: use the live sprite mask and normal input, including the recovery between shots.
  await drill(6);
  await page.mouse.down({ button: 'right' });
  const ready = await advance(1700);
  assert.equal(ready.enemies[0].attack?.windupKind, 'axe');
  assert.ok(ready.focusProgress >= 0.85);
  let stanceAtTrigger;
  const shootPart = async (part, recoverMs = 700, trackAfterPan = false) => {
    const point = await page.evaluate((part) => {
      const c = window.__fpsRunDebug().combat;
      const p = c.partPoint(c.enemies[0].uid, part);
      return p && c.partAt(p.x, p.y) === part ? p : null;
    }, part);
    assert.ok(point, 'missing visible mask for ' + part);
    // Let a large flick settle before the focused shot, then verify the live reticle.
    const before = await trackPart(part === 'legs' || trackAfterPan ? 220 : 1000 / 60, part);
    if (part === 'legs') {
      assert.ok(before.focusProgress >= 0.85);
      // Stance recovers during the 220 ms spent tracking the leg after disarming.
      stanceAtTrigger = before.enemies[0].stance;
    }
    assert.ok(await hasArms());
    await page.mouse.down();
    await page.mouse.up();
    assert.deepEqual(await page.evaluate(() => window.__fpsRunDebug().combat.lastShot), before.reticle);
    return advance(recoverMs);
  };
  const hitHand = await shootPart('hand', 45);
  assert.equal(hitHand.enemies[0].attack, undefined);
  assert.equal(hitHand.marker, 'hit');
  await page.screenshot({ path: path.join(runDir, 'interrupt.png') });
  const interrupted = await advance(655);
  assert.equal(interrupted.stats.interrupts, 1);
  assert.equal(interrupted.enemies[0].ranged, true);
  const disarmed = await shootPart('hand');
  assert.equal(disarmed.enemies[0].ranged, false);
  const firstLeg = await shootPart('legs', 0);
  assert.ok(stanceAtTrigger - firstLeg.enemies[0].stance >= 28 - 1e-6,
    'focused leg damage uses focus before recoil');
  await advance(700);
  const injured = await shootPart('legs');
  assert.deepEqual(injured.enemies[0].limbHits, { hand: 2, legs: 2 });
  await page.mouse.up({ button: 'right' });
  await page.screenshot({ path: path.join(runDir, 'parts.png') });
  await drill(6);
  await page.mouse.down({ button: 'right' });
  await advance(1000);
  let direct;
  for (let i = 0; i < 8; i++) direct = await shootPart('body', i === 7 ? 100 : 700);
  assert.equal(direct.falling, 1);
  assert.equal(direct.enemies.length, 0);
  await advance(220);
  await page.screenshot({ path: path.join(runDir, 'fallen.png') });
  assert.equal((await advance(380)).falling, 0);
  await page.mouse.up({ button: 'right' });
  assert.equal(direct.outcome, 'victory');
  assert.match(await page.getByTestId('part-drill').innerText(), /本轮 击杀 · 8 发/);
  await page.getByTestId('parts-retry').click({ force: true });
  assert.deepEqual((await advance(0)).enemies[0].limbHits, { hand: 0, legs: 0 });
  assert.equal(await page.getByTestId('part-drill').count(), 0);

  await drill(8);
  const hall = await advance(0);
  assert.equal(hall.room, 'corridor');
  assert.deepEqual(hall.enemies.map(e => e.distance), [8,10]);
  await page.mouse.down({ button: 'right' });
  await advance(850);
  await turnMouse(page, 0, -300);
  await advance(33);
  await fireMouse(page);
  const miss = await advance(40);
  assert.equal(miss.marker, null);
  assert.equal(miss.shells, 1);
  assert.ok(miss.particles > 0);
  await advance(720);
  const hitBody = await shootPart('body', 50, true);
  assert.equal(hitBody.marker, 'hit');
  assert.equal(hitBody.shells, 2);
  assert.ok(hitBody.particles > 0);
  assert.ok(hitBody.enemies[0].hp < 120);
  await page.screenshot({ path: path.join(runDir, 'loading-hit.png') });
  await page.mouse.up({ button: 'right' });

  await drill(7);
  assert.equal((await advance(0)).room, 'corridor');
  await page.screenshot({ path: path.join(runDir, 'drill-firearms.png') });
  for (const [i, model] of ['g19','vector','m870','m24'].entries()) {
    await page.keyboard.press(String(i+1));
    await page.mouse.down({button:'right'});
    const raisedGun = await advance(460);
    assert.equal(raisedGun.firearm.model,model);
    assert.ok(raisedGun.reticle);
    assert.equal(raisedGun.ammo.magMax,[10,33,6,5][i]);
    if(i===3) assert.ok(raisedGun.camera.zoom > 2);
    if(i===2) await page.screenshot({path:path.join(runDir,'firearms.png')});
    await page.mouse.down();
    await page.mouse.up();
    const fired = await advance(0);
    assert.equal(fired.ammo.mag,raisedGun.ammo.mag-1);
    assert.equal(fired.shells, raisedGun.shells + 1);
    assert.ok(fired.particles > 0);
    assert.deepEqual(fired.lastShot,raisedGun.reticle);
    await page.mouse.up({button:'right'});
    await advance(900);
  }

  // Three-enemy crowd check
  await drill(4);
  const crowd = await waitWindupStart();
  const first = crowd.enemies[0];
  await advance(first.attack.windupMs - first.chargeMs - 140);
  await page.keyboard.press('Space');
  const stagger = await advance(240);
  assert.equal(stagger.enemies[0].executable, true);
  assert.ok(stagger.enemies.every(e => !e.ranged && e.distance < 3 && !e.proneMs));
  await page.screenshot({ path: path.join(runDir, 'squad.png') });
  await page.keyboard.press('f');
  const swept = await advance(570);
  assert.equal(swept.knife, stagger.knife);
  {
    // Living enemies sort by depth. The untouched rear neighbor now comes first.
    const afterKickById = new Map(swept.enemies.map(e => [e.uid, e]));
    assert.equal(swept.movement.front, swept.enemies[0].uid);
    assert.notEqual(swept.movement.front, first.uid);
    assert.ok(afterKickById.get(first.uid).proneMs > 0);
    const neighbors = stagger.enemies.filter(e => e.uid !== first.uid);
    const near = neighbors.find(e => Math.hypot(e.distance, e.lanePosition) <= 2);
    const rear = neighbors.find(e => Math.hypot(e.distance, e.lanePosition) > 2);
    assert.ok(near && rear, 'fixture must straddle the two metre sweep');
    const hit = afterKickById.get(near.uid), safe = afterKickById.get(rear.uid);
    assert.ok(hit.stunMs > 0 && hit.distance > near.distance + 1 && hit.hp < near.hp);
    assert.equal(safe.hp, rear.hp);
    assert.equal(safe.stunMs, 0);
    assert.ok(safe.distance <= rear.distance + .01);
  }
  await page.screenshot({ path: path.join(runDir, 'squad-kick.png') });
  await page.keyboard.press('Tab');
  await page.getByRole('button', { name: '退出', exact: true }).click({ force: true });
  await page.getByTestId('spectrum-title').waitFor();

  // Keep the combat controls separate from the four-axis walking drill.
  await page.goto(url + '?drill=movement&seed=52', { waitUntil: 'networkidle' });
  const movement = (ms = 0) => page.evaluate(t => {
    window.advanceTime(t);
    return JSON.parse(window.render_game_to_text());
  }, ms);
  await lockMouse(page);
  const spawn = await movement();
  assert.equal(spawn.mode, 'movement');
  assert.equal(await page.getByTestId('run-combat').count(), 0);
  const radar = page.getByRole('img', { name: /走廊小地图/ });
  await radar.waitFor();
  const markers = () => radar.locator('.enemy circle:first-child').evaluateAll(nodes =>
    nodes.map(n => ['cx','cy'].map(key => Number(n.getAttribute(key)))));
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} differs from ${b}`);
  assert.deepEqual(await markers(), spawn.enemies.map(e => [e.x, -e.z]));
  assert.ok(spawn.enemies.some(e => e.z < 0) && spawn.enemies.some(e => e.z > 0));
  assert.equal(await radar.locator('.crate').count(), 3);
  await page.screenshot({ path: path.join(runDir, 'movement.png') });
  await turnMouse(page, 230, 170);
  const observed = await movement();
  assert.ok(observed.yaw > 0 && observed.pitch < -7);
  assert.deepEqual(await markers(), spawn.enemies.map(e => [e.x, -e.z]));

  // Hit the crate 0.3 m into a dodge. The pulse survives the collision.
  const firstBox = spawn.boxes[1];
  const face = firstBox.z - firstBox.half - 0.22;
  const corner = firstBox.x + firstBox.half + 0.22;
  await page.keyboard.down('KeyW');
  await movement((face - 0.3) / 2.25 * 1000);
  await page.keyboard.down('Shift');
  const contact = await movement(100);
  assert.equal(contact.dodge, null);
  assert.equal(contact.effect, 'KeyW');
  assert.equal(contact.sliding, 'KeyD');
  near(contact.z, face);
  near(contact.x, (0.1 - 0.3 / 5.25) * 1.125);
  await page.screenshot({ path: path.join(runDir, 'movement-contact.png') });
  await page.keyboard.up('Shift');
  await page.keyboard.down('Shift');
  const sliding = await movement(200);
  near(sliding.x, contact.x + 0.225);
  assert.equal(sliding.effect, null);
  assert.equal(await page.locator('.speed').count(), 0);
  await page.keyboard.up('Shift');
  await page.keyboard.up('KeyW');
  const paused = await movement(300);
  near(paused.x, sliding.x);
  assert.equal(paused.sliding, null);
  await page.keyboard.down('KeyW');
  const passed = await movement(1300);
  near(passed.x, corner);
  assert.ok(passed.z > 6 && !passed.sliding);
  await page.keyboard.up('KeyW');
  await turnMouse(page, -370, -130);
  await movement();
  await page.screenshot({ path: path.join(runDir, 'movement-passed.png') });
  await page.keyboard.down('KeyS');
  const returned = await movement((passed.z - face) / 2.25 * 1000);
  assert.deepEqual(returned.boxes, spawn.boxes);
  assert.deepEqual(returned.enemies.find(e => e.bay === 0), spawn.enemies.find(e => e.bay === 0));
  near(returned.z, face);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  near((await movement(500)).z, returned.z);
  await page.keyboard.up('KeyS');

  await lockMouse(page);
  await page.keyboard.press('q');
  await page.keyboard.down('KeyD');
  await page.keyboard.down('Shift');
  const dash = await movement(80);
  assert.equal(dash.dodge, 'KeyD');
  assert.equal(dash.effect, 'KeyD');
  await page.screenshot({ path: path.join(runDir, 'movement-dash.png') });
  const side = await movement(120);
  near(side.x, corner + 1.05);
  near(side.z, face);
  const afterHold = await movement(420);
  near(afterHold.x, 2.3 - 0.22);
  assert.ok(afterHold.blocked && afterHold.dodge === null && afterHold.cooldown === 0);
  await page.keyboard.up('Shift');
  await page.keyboard.up('KeyD');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await page.getByTestId('spectrum-title').waitFor();
  assert.equal(await page.evaluate(() => typeof window.advanceTime), 'undefined');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('ruinalike_fps_run_record_v1'))), finalRecord);
  assert.equal(errors.length, 0, `Unexpected runtime errors:\n${errors.join('\n')}`);
  console.log(
    `PASS spectrum-breach (${isProduction ? 'prod' : 'dev'}): RE4R loop verified, artifacts -> ${runDir}`,
  );
}
