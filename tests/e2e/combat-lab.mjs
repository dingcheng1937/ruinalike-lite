import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const captureReport = process.argv.includes('--capture-report');
const iterations = Number(process.env.COMBAT_LAB_ITERATIONS ?? 10);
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
  return spawn(process.execPath, [
    viteBin,
    '--config',
    path.join(root, 'tools', 'combat-lab', 'vite.config.ts'),
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '--strictPort',
  ], { cwd: root, stdio: 'pipe' });
}

async function snapshot(page, expectedPreset = 'solo') {
  const state = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
  assert.equal(state.schemaVersion, 1, 'combat lab debug snapshot must be schema v1');
  assert.equal(state.presetId, expectedPreset);
  assert.equal(state.seed, `combat-lab:${expectedPreset}`);
  return state;
}

async function advance(page, ms) {
  await page.evaluate((value) => window.advanceTime(value), ms);
}

function hasEvent(state, type, part) {
  return state.debug.hitEvents.some((event) => event.type === type && (!part || event.part === part));
}

function assertEvent(state, type, part) {
  assert.ok(hasEvent(state, type, part), `missing ${type}${part ? `/${part}` : ''} debug event`);
}

function toPage(box, x, y) {
  return { x: box.x + (x / 960) * box.width, y: box.y + (y / 580) * box.height };
}

async function releaseRight(page, mouse) {
  if (mouse.rightDown) {
    await page.mouse.up({ button: 'right' });
    mouse.rightDown = false;
  }
}

async function resetRun(page, mouse) {
  await releaseRight(page, mouse);
  await page.keyboard.press('t');
  await advance(page, 16);
  const state = await snapshot(page);
  assert.equal(state.status, 'PLAYING');
  assert.equal(state.debug.hitEvents.length, 0);
  return state;
}

async function holdRight(page, box, mouse) {
  const at = toPage(box, 480, 290);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down({ button: 'right' });
  mouse.rightDown = true;
  mouse.x = 480;
  mouse.y = 290;
  await advance(page, 320);
}

async function aimAt(page, box, mouse, part) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const state = await snapshot(page);
    const zone = state.zones.find(([name]) => name === part);
    assert.ok(zone, `missing aim zone ${part}`);
    const dx = zone[1] - 480;
    const dy = zone[2] - 290;
    if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return state;
    const moveX = dx / 1.47;
    const moveY = dy / 1.47;
    mouse.x += moveX;
    mouse.y += moveY;
    const next = toPage(box, mouse.x, mouse.y);
    await page.mouse.move(next.x, next.y);
  }
  return snapshot(page);
}

async function fire(page) {
  await page.mouse.down({ button: 'left' });
  await page.mouse.up({ button: 'left' });
  await advance(page, 220);
}

async function waitForDepth(page, maxDepth, limit = 400) {
  for (let i = 0; i < limit; i += 1) {
    const state = await snapshot(page);
    if (state.depth !== null && state.depth <= maxDepth) return state;
    await advance(page, 100);
  }
  throw new Error(`enemy never reached depth <= ${maxDepth}`);
}

async function waitForKick(page, limit = 120) {
  for (let i = 0; i < limit; i += 1) {
    const state = await snapshot(page);
    if (state.kick) return state;
    await advance(page, 50);
  }
  throw new Error('kick candidate never became available');
}

async function waitForParry(page, limit = 300) {
  for (let i = 0; i < limit; i += 1) {
    const state = await snapshot(page);
    if (state.state === 'PARRY_WINDOW') return state;
    await advance(page, 100);
  }
  throw new Error('parry window never opened');
}

async function saveShot(page, filename) {
  if (!captureReport) return;
  fs.mkdirSync(runDir, { recursive: true });
  await page.screenshot({ path: path.join(runDir, filename) });
}

async function fireReloadKneelKick(page, box, mouse, index, events) {
  await resetRun(page, mouse);
  await holdRight(page, box, mouse);
  await aimAt(page, box, mouse, 'TORSO');
  await fire(page);
  let state = await snapshot(page);
  assertEvent(state, 'SHOT');
  assertEvent(state, 'HIT', 'TORSO');
  events.push(...state.debug.hitEvents);

  await page.keyboard.press('r');
  await advance(page, 120);
  state = await snapshot(page);
  assert.equal(state.player, 'RELOADING');
  assertEvent(state, 'RELOAD');
  await advance(page, 1500);

  await waitForDepth(page, 15);
  await aimAt(page, box, mouse, 'LEGS');
  await fire(page);
  state = await snapshot(page);
  assertEvent(state, 'HIT', 'LEGS');
  assertEvent(state, 'STAGGER');
  events.push(...state.debug.hitEvents);

  state = await waitForKick(page);
  await page.keyboard.press('e');
  await advance(page, 900);
  state = await snapshot(page);
  assertEvent(state, 'MELEE');
  assert.ok(state.stats.meleeExecutions >= 1);
  events.push(...state.debug.hitEvents);
  if (index === 0) await saveShot(page, 'route-fire-kick.png');
  return { outcome: state.status, stats: state.stats, hitEvents: state.debug.hitEvents.length };
}

async function parryAndKick(page, box, mouse, index, events) {
  await resetRun(page, mouse);
  await waitForParry(page);
  await page.keyboard.press('f');
  await advance(page, 80);
  let state = await snapshot(page);
  assertEvent(state, 'PARRY');
  assert.ok(state.stats.parries >= 1);
  events.push(...state.debug.hitEvents);

  state = await waitForKick(page);
  await page.keyboard.press('e');
  await advance(page, 900);
  state = await snapshot(page);
  assertEvent(state, 'MELEE');
  assert.ok(state.stats.meleeExecutions >= 1);
  events.push(...state.debug.hitEvents);
  if (index === 0) await saveShot(page, 'route-parry-kick.png');
  return { outcome: state.status, stats: state.stats, hitEvents: state.debug.hitEvents.length };
}

async function sceneResetChecks(page, mouse) {
  const scenes = [
    { id: 'solo_baseline', preset: 'solo', enemies: 1, variable: 'none' },
    { id: 'dual_infected', preset: 'dual_infected', enemies: 2, variable: 'none' },
    { id: 'mixed_threat', preset: 'infected_thrower', enemies: 2, variable: 'rail' },
  ];
  const results = [];
  for (const scene of scenes) {
    await releaseRight(page, mouse);
    await page.selectOption('[data-testid="combat-lab-scene-select"]', scene.id);
    await advance(page, 32);
    let state = await snapshot(page, scene.preset);
    assert.equal(state.sceneId, scene.id);
    assert.equal(state.tacticalVariable, scene.variable);
    assert.equal(state.enemies, scene.enemies);
    for (let i = 0; i < iterations; i += 1) {
      await page.keyboard.press('t');
      await advance(page, 16);
      state = await snapshot(page, scene.preset);
      assert.equal(state.status, 'PLAYING');
      assert.equal(state.enemies, scene.enemies);
      assert.equal(state.debug.hitEvents.length, 0);
    }
    results.push({ scene: scene.id, resets: iterations, enemies: scene.enemies });
  }
  await page.selectOption('[data-testid="combat-lab-scene-select"]', 'solo_baseline');
  await advance(page, 32);
  await snapshot(page, 'solo');
  return results;
}

async function focusAndRestart(page, box, mouse) {
  await holdRight(page, box, mouse);
  let state = await snapshot(page);
  assert.equal(state.debug.aimHeld, true);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  state = await snapshot(page);
  assert.equal(state.debug.aimHeld, false);
  mouse.rightDown = false;

  state = await resetRun(page, mouse);
  assert.ok(state.time < 0.05, `restart should reset time, got ${state.time}`);
  assert.equal(state.stats.shotsFired, 0);
  assert.equal(state.debug.hitEvents.length, 0);
}

let server;
let browser;
const errors = [];
const collectedEvents = [];
const results = { runId, iterations, routes: {} };

try {
  fs.mkdirSync(runDir, { recursive: true });
  const port = await findFreePort();
  const url = `http://127.0.0.1:${port}/`;
  server = startViteServer(port);
  let serverLog = '';
  server.stderr.on('data', (chunk) => { serverLog += String(chunk); });
  await waitForServer(url);

  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="combat-lab-canvas"]');
  await snapshot(page);

  const box = await page.locator('[data-testid="combat-lab-canvas"]').boundingBox();
  assert.ok(box, 'combat lab canvas must be visible');
  const mouse = { x: 480, y: 290, rightDown: false };

  results.routes.fire = [];
  for (let i = 0; i < iterations; i += 1) {
    results.routes.fire.push(await fireReloadKneelKick(page, box, mouse, i, collectedEvents));
  }
  results.routes.parry = [];
  for (let i = 0; i < iterations; i += 1) {
    results.routes.parry.push(await parryAndKick(page, box, mouse, i, collectedEvents));
  }
  results.scenes = await sceneResetChecks(page, mouse);
  await focusAndRestart(page, box, mouse);
  results.errors = errors;
  results.serverLog = serverLog.trim();
  assert.deepEqual(errors, [], `browser errors: ${errors.join('; ')}`);

  fs.writeFileSync(path.join(runDir, 'summary.json'), `${JSON.stringify(results, null, 2)}\n`);
  fs.writeFileSync(path.join(runDir, 'events.json'), `${JSON.stringify(collectedEvents, null, 2)}\n`);
  console.log(`PASS combat-lab: ${iterations}/10 fire routes, ${iterations}/10 parry routes, artifacts -> ${runDir}`);
} finally {
  await browser?.close();
  if (server && !server.killed) server.kill('SIGTERM');
}
