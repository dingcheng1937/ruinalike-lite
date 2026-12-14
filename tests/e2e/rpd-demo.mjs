import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const production = process.argv.includes('--production');
const mode = production ? 'production' : 'development';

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
      /* waiting */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for server at ${url}`);
}

function startViteServer(port) {
  const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  const args = production
    ? [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort']
    : [viteBin, '--host', '127.0.0.1', '--port', String(port), '--strictPort'];
  return spawn(process.execPath, args, {
    cwd: root,
    stdio: 'pipe',
    env: { ...process.env, GAME: 'rpd-demo' },
  });
}

async function settle(p) {
  await p.waitForTimeout(120);
}

async function readState(p) {
  return p.evaluate(() => window.__ruinalikeLite?.getState?.() ?? null);
}

async function inspectDomState(p) {
  return p.evaluate(() => {
    const stage = document.querySelector('[data-testid="iso-world-stage"]');
    const sceneStage = document.querySelector('[data-testid="iso-scene-stage"]');
    const sceneImg = document.querySelector('[data-testid="iso-scene-bg-img"]');
    const frame = document.querySelector('[data-testid="iso-scene-canvas-frame"]');
    const frameRect = frame?.getBoundingClientRect();
    const logSlot = document.querySelector('[data-testid="ruina-disco-log-slot"]');
    const logRect = logSlot?.getBoundingClientRect();
    const speakerName = document.querySelector('[data-testid="ruina-speaker-name"]')?.textContent?.trim() ?? '';
    const knifeIcon = document.querySelector('[data-testid="ruina-inv-icon-re2_combat_knife"] img');
    return {
      loc: window.__ruinalikeLite?.getState()?.currentLocation ?? '',
      sceneVisible: Boolean(sceneStage && sceneStage.offsetParent !== null),
      sceneLabelsShown: Boolean(sceneStage?.classList.contains('visual-labels-shown')),
      sceneSrc: sceneStage?.getAttribute('data-scene-src') ?? '',
      sceneImgLoaded: Boolean(sceneImg && sceneImg.complete && sceneImg.naturalWidth > 0),
      canvasAspect: frameRect && frameRect.height > 0 ? frameRect.width / frameRect.height : 0,
      sidebarActionCount: document.querySelectorAll('.ruina-sidebar-action-btn').length,
      speakerCardVisible: Boolean(document.querySelector('[data-testid="ruina-speaker-card"]')),
      speakerName,
      discoLogVisible: Boolean(logSlot && logRect && logRect.height > 120 && window.getComputedStyle(logSlot).overflowY === 'auto'),
      discoLogText: logSlot?.textContent ?? '',
      invStripVisible: Boolean(document.querySelector('[data-testid="ruina-inv-strip"]')),
      knifeIconLoaded: Boolean(knifeIcon && knifeIcon.complete && knifeIcon.naturalWidth > 0),
      itemBannerVisible: Boolean(document.querySelector('[data-testid="ruina-item-banner"]')),
      captionText: document.querySelector('[data-testid="iso-scene-caption"]')?.textContent?.trim() ?? '',
      frontierCount: stage ? stage.querySelectorAll('[data-testid="iso-route-frontier"]').length : 0,
    };
  });
}

async function clickScenePin(p, spotId) {
  const pin = p.getByTestId(`iso-scene-pin-${spotId}`);
  await pin.waitFor({ state: 'visible', timeout: 5000 });
  await pin.click();
  await settle(p);
}

async function clickMapPinExpectScene(p, locId) {
  const pin = p.getByTestId(`iso-pin-${locId}`);
  await pin.waitFor({ state: 'visible', timeout: 5000 });
  await pin.click({ force: true });
  await settle(p);
  assert.equal((await readState(p)).currentLocation, locId, `expected location ${locId}`);
  await p.getByTestId('iso-scene-stage').waitFor({ state: 'visible', timeout: 5000 });
}

const port = await findFreePort();
const baseUrl = `http://127.0.0.1:${port}`;
const serverProc = startViteServer(port);
const serverErrors = [];
serverProc.stderr.on('data', (chunk) => serverErrors.push(chunk.toString()));

const browsers = [];
const pageErrors = [];

const attachListeners = (page) => {
  page.on('pageerror', (err) => pageErrors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') pageErrors.push(`console.error: ${msg.text()}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) pageErrors.push(`http ${res.status()}: ${res.url()}`);
  });
};

try {
  await waitForServer(baseUrl);
  const browser = await chromium.launch({ headless: true });
  browsers.push(browser);
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
  let p = await context.newPage();
  attachListeners(p);

  console.log(`[rpd-demo ${mode}] running 5-room visual-overlay loop, puzzle locks, C4 combine & reload`);
  await p.goto(baseUrl);
  await p.getByTestId('btn-start-game').click();
  await p.getByTestId('iso-world-stage').waitFor({ state: 'visible' });
  await p.getByTestId('iso-scene-stage').waitFor({ state: 'visible' });
  await settle(p);

  // 1. Main Hall initial checks
  let st = await inspectDomState(p);
  assert.equal(st.loc, 'rpd_d_main_hall');
  assert.equal(st.sceneVisible, true);
  assert.equal(st.sceneImgLoaded, true);
  assert.ok(Math.abs(st.canvasAspect - 16 / 9) < 0.08, `16:9 canvas expected, got ${st.canvasAspect}`);
  assert.match(st.sceneSrc, /scene_main_hall\.jpg$/);
  assert.equal(st.sidebarActionCount, 0);
  assert.equal(st.speakerCardVisible, true);
  assert.match(st.speakerName, /马文/);
  assert.equal(st.discoLogVisible, true);
  assert.equal(st.invStripVisible, true);

  // Hover Marvin pin -> live caption updates; H toggles labels
  await p.getByTestId('iso-scene-pin-rpd_d_spot_marvin').hover();
  assert.match((await inspectDomState(p)).captionText, /服务台旁的马文/);
  await p.getByTestId('iso-scene-toggle-labels').click();
  assert.equal((await inspectDomState(p)).sceneLabelsShown, true);
  await p.keyboard.press('h');
  assert.equal((await inspectDomState(p)).sceneLabelsShown, false);

  // 2. Marvin -> Combat Knife -> West Shutter returns to map revealing Reception
  await clickScenePin(p, 'rpd_d_spot_marvin');
  assert.equal((await readState(p)).flags.event.rpd_d_marvin_knife, true);
  st = await inspectDomState(p);
  assert.equal(st.knifeIconLoaded, true);
  assert.equal(st.itemBannerVisible, true);

  await clickScenePin(p, 'rpd_d_spot_west_shutter');
  assert.equal((await readState(p)).flags.unlock.rpd_d_shutter, true);
  assert.equal((await readState(p)).flags.world.rpd_d_reveal_reception, true);
  st = await inspectDomState(p);
  assert.equal(st.sceneVisible, false);
  assert.ok(st.frontierCount >= 1);
  await p.getByTestId('iso-pin-rpd_d_reception').waitFor({ state: 'visible', timeout: 5000 });

  // 3. Reception -> First Aid / NED clue -> locked Ops stays in room -> Office door reveals West Office
  await clickMapPinExpectScene(p, 'rpd_d_reception');
  st = await inspectDomState(p);
  assert.equal(st.sceneImgLoaded, true);
  assert.match(st.sceneSrc, /scene_reception\.svg$/);
  await clickScenePin(p, 'rpd_d_spot_rec_aid');
  assert.equal((await readState(p)).flags.event.rpd_d_rec_aid, true);

  await clickScenePin(p, 'rpd_d_spot_rec_to_ops');
  assert.equal((await inspectDomState(p)).sceneVisible, true);

  await clickScenePin(p, 'rpd_d_spot_rec_to_office');
  assert.equal((await readState(p)).flags.world.rpd_d_reveal_west_office, true);
  assert.equal((await inspectDomState(p)).sceneVisible, false);

  // 4. West Office -> cross-room log check -> NED lock -> Bolt Cutters -> Spade Shortcut #1
  await clickMapPinExpectScene(p, 'rpd_d_west_office');
  st = await inspectDomState(p);
  assert.equal(st.sceneImgLoaded, true);
  assert.match(st.sceneSrc, /scene_west_office\.jpg$/);
  assert.match(st.discoLogText, /NED/);
  assert.match(st.discoLogText, /战斗小刀/);

  await p.getByTestId('iso-scene-pin-rpd_d_spot_leon_desk').click();
  await p.getByTestId('puzzle-lock-modal').waitFor({ state: 'visible', timeout: 3000 });
  await p.getByTestId('puzzle-code-input').fill('BAD');
  await p.getByTestId('puzzle-submit').click();
  await p.getByTestId('puzzle-error').waitFor({ state: 'visible', timeout: 2000 });
  await p.getByTestId('puzzle-code-input').fill('NED');
  await p.getByTestId('puzzle-submit').click();
  await settle(p);
  assert.equal((await readState(p)).flags.event.rpd_d_desk_open, true);

  await clickScenePin(p, 'rpd_d_spot_bolt_cutters');
  assert.equal((await readState(p)).flags.event.rpd_d_cutters_taken, true);

  await clickScenePin(p, 'rpd_d_spot_spade_office');
  assert.equal((await readState(p)).flags.unlock.rpd_d_spade, true);
  assert.equal((await readState(p)).flags.phase.rpd_d_shortcuts, 1);
  assert.equal((await inspectDomState(p)).sceneVisible, false);

  // 5. Return to Reception -> cut chain -> Operations -> Board + Gadget -> Combine -> C4 blast
  await clickMapPinExpectScene(p, 'rpd_d_reception');
  await clickScenePin(p, 'rpd_d_spot_rec_to_ops');
  assert.equal((await readState(p)).flags.unlock.rpd_d_ops_chain, true);
  assert.equal((await readState(p)).flags.world.rpd_d_reveal_operations, true);
  assert.equal((await inspectDomState(p)).sceneVisible, false);

  await clickMapPinExpectScene(p, 'rpd_d_operations');
  st = await inspectDomState(p);
  assert.equal(st.sceneImgLoaded, true);
  assert.match(st.sceneSrc, /scene_operations\.svg$/);
  await clickScenePin(p, 'rpd_d_spot_ops_board');
  assert.equal((await readState(p)).flags.event.rpd_d_board_seen, true);
  await clickScenePin(p, 'rpd_d_spot_ops_gadget');
  assert.equal((await readState(p)).flags.event.rpd_d_gadget_taken, true);

  await p.getByTestId('ruina-inv-combine-ready').waitFor({ state: 'visible', timeout: 3000 });
  await p.getByTestId('ruina-inv-icon-re2_battery').click();
  await p.getByTestId('field-inventory-drawer').waitFor({ state: 'visible' });
  await p.getByTestId('inv-combine-btn').click();
  await p.getByTestId('inv-item-re2_electronic_gadget').click();
  await settle(p);
  assert.equal((await readState(p)).flags.event.rpd_d_detonator_crafted, true);

  await clickScenePin(p, 'rpd_d_spot_ops_c4');
  let state = await readState(p);
  assert.equal(state.flags.world.rpd_d_c4_blasted, true);
  assert.equal(state.flags.world.rpd_d_reveal_vault, true);
  assert.equal((await inspectDomState(p)).sceneVisible, false);

  // 6. Vault -> Lion symbol lock -> Emergency Side Door Shortcut #2
  await clickMapPinExpectScene(p, 'rpd_d_vault');
  st = await inspectDomState(p);
  assert.equal(st.sceneImgLoaded, true);
  assert.match(st.sceneSrc, /scene_vault\.jpg$/);

  await p.getByTestId('iso-scene-pin-rpd_d_spot_lion_statue').click();
  await p.getByTestId('puzzle-lock-modal').waitFor({ state: 'visible', timeout: 3000 });
  await p.getByTestId('puzzle-select-0').selectOption('飞鸟');
  await p.getByTestId('puzzle-submit').click();
  await p.getByTestId('puzzle-error').waitFor({ state: 'visible', timeout: 2000 });
  await p.getByTestId('puzzle-select-0').selectOption('狮子');
  await p.getByTestId('puzzle-select-1').selectOption('枝叶');
  await p.getByTestId('puzzle-select-2').selectOption('飞鸟');
  await p.getByTestId('puzzle-submit').click();
  await settle(p);
  assert.equal((await readState(p)).flags.event.rpd_d_lion_taken, true);

  await clickScenePin(p, 'rpd_d_spot_vault_shortcut');
  state = await readState(p);
  assert.equal(state.flags.unlock.rpd_d_vault_latch, true);
  assert.equal(state.flags.phase.rpd_d_shortcuts, 2);
  assert.equal((await inspectDomState(p)).sceneVisible, false);

  // 7. Manual Save -> Fresh Browser Context -> Load Save -> Multi-hop autoWalk via Dual Shortcut -> Finale!
  await p.getByTestId('btn-open-save').click();
  await p.getByTestId('save-load-modal').waitFor({ state: 'visible' });
  await p.getByTestId('save-slot-slot-1').click();
  await p.getByTestId('save-modal-close').click();

  const storageState = await context.storageState();
  await context.close();

  const browser2 = await chromium.launch({ headless: true });
  browsers.push(browser2);
  const ctx2 = await browser2.newContext({ storageState, viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
  p = await ctx2.newPage();
  attachListeners(p);

  await p.goto(baseUrl);
  await p.getByTestId('btn-open-load').click();
  await p.getByTestId('load-slot-slot-1').click();
  await p.getByTestId('iso-world-stage').waitFor({ state: 'visible' });
  await p.getByTestId('iso-scene-stage').waitFor({ state: 'visible' });

  state = await readState(p);
  assert.equal(state.currentLocation, 'rpd_d_vault');
  assert.equal(state.flags.phase.rpd_d_shortcuts, 2);
  assert.equal(state.flags.event.rpd_d_lion_taken, true);

  // Return to map and multi-hop back to Main Hall
  await p.getByTestId('iso-scene-open-map').click();
  assert.equal((await inspectDomState(p)).sceneVisible, false);
  await p.getByTestId('iso-pin-rpd_d_main_hall').click({ force: true });
  await p.waitForFunction(
    () => window.__ruinalikeLite?.getState()?.currentLocation === 'rpd_d_main_hall',
    null,
    { timeout: 6000 },
  );
  await p.getByTestId('iso-scene-stage').waitFor({ state: 'visible', timeout: 5000 });

  await clickScenePin(p, 'rpd_d_spot_goddess');
  state = await readState(p);
  assert.equal(state.flags.event.rpd_d_secret_opened, true);
  st = await inspectDomState(p);
  assert.match(st.sceneSrc, /scene_main_hall_open\.svg$/);
  assert.equal(st.sceneImgLoaded, true);

  // 8. Compact 900x600 non-overlapping check
  await p.setViewportSize({ width: 900, height: 600 });
  await p.waitForTimeout(160);
  const compactOk = await p.evaluate(() => {
    const stage = document.querySelector('[data-testid="iso-world-stage"]')?.getBoundingClientRect();
    const scene = document.querySelector('[data-testid="iso-scene-stage"]')?.getBoundingClientRect();
    const hud = document.querySelector('[data-testid="ruina-hud"]')?.getBoundingClientRect();
    return Boolean(
      stage &&
        scene &&
        hud &&
        hud.x >= stage.x + stage.width - 2 &&
        scene.width > 400 &&
        scene.height > 400,
    );
  });
  assert.equal(compactOk, true, 'compact 900x600 layout must keep stage and right HUD non-overlapping');

  assert.deepEqual(pageErrors, [], `unexpected browser errors: ${pageErrors.join('; ')}`);
  console.log(`PASS rpd-demo (${mode}): 5-room visual-overlay loop, puzzle locks, C4 combine, dual shortcuts & reload verified`);
} finally {
  for (const b of browsers) await b.close().catch(() => {});
  serverProc.kill();
}
