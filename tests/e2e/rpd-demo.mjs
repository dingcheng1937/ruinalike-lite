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
    env: { ...process.env, GAME: 'rpd-demo', TEST_FIXTURE: '1' },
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

async function openMapIfNeeded(p) {
  if ((await inspectDomState(p)).sceneVisible) {
    await p.getByTestId('iso-scene-open-map').click();
    await settle(p);
  }
}

async function clickMapPinExpectScene(p, locId) {
  await openMapIfNeeded(p);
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

  console.log(`[rpd-demo ${mode}] running 7-room RPD opening loop, NED/safe puzzle locks, save & reload`);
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
  assert.equal(st.speakerCardVisible, true);
  assert.match(st.speakerName, /马文/);
  assert.equal(st.discoLogVisible, true);
  assert.equal(st.invStripVisible, true);

  // Hover a pin -> live caption updates; H toggles labels
  await p.getByTestId('iso-scene-pin-rpd_d_spot_laptop').hover();
  assert.match((await inspectDomState(p)).captionText, /前台笔记本电脑/);
  await p.getByTestId('iso-scene-toggle-labels').click();
  assert.equal((await inspectDomState(p)).sceneLabelsShown, true);
  await p.keyboard.press('h');
  assert.equal((await inspectDomState(p)).sceneLabelsShown, false);

  // 2. Laptop reveals the east distress call; Keep Out lever unlocks East Hall
  await clickScenePin(p, 'rpd_d_spot_laptop');
  assert.equal((await readState(p)).flags.event.rpd_d_laptop_seen, true);
  await clickScenePin(p, 'rpd_d_spot_east_lever');
  assert.equal((await readState(p)).flags.unlock.rpd_d_east_shutter, true);
  assert.equal((await inspectDomState(p)).sceneVisible, false);
  await p.getByTestId('iso-pin-rpd_d_east_hall').waitFor({ state: 'visible', timeout: 5000 });

  // 3. East Hall: cabinet / press / restroom aid / watchman door
  await clickMapPinExpectScene(p, 'rpd_d_east_hall');
  st = await inspectDomState(p);
  assert.equal(st.sceneImgLoaded, true);
  assert.match(st.sceneSrc, /scene_east_hall\.jpg$/);
  await clickScenePin(p, 'rpd_d_spot_cabinet');
  await clickScenePin(p, 'rpd_d_spot_press');
  await clickScenePin(p, 'rpd_d_spot_east_aid');
  assert.equal((await readState(p)).flags.event.rpd_d_east_aid, true);
  await clickScenePin(p, 'rpd_d_spot_watchman_door');
  assert.equal((await readState(p)).flags.world.rpd_d_reveal_watchman, true);

  // 4. Watchman's Room: rescue Elliot -> Officer's Notebook
  await clickMapPinExpectScene(p, 'rpd_d_watchman');
  st = await inspectDomState(p);
  assert.equal(st.sceneImgLoaded, true);
  assert.match(st.sceneSrc, /scene_watchman\.jpg$/);
  await clickScenePin(p, 'rpd_d_spot_elliot');
  assert.equal((await readState(p)).flags.event.rpd_d_notebook, true);
  assert.equal((await readState(p)).inventory.re2_officer_notebook, 1);

  // 5. Back to Main Hall: Marvin gives knife, cut west tape
  await clickMapPinExpectScene(p, 'rpd_d_east_hall');
  await clickMapPinExpectScene(p, 'rpd_d_main_hall');
  await clickScenePin(p, 'rpd_d_spot_marvin');
  assert.equal((await readState(p)).flags.event.rpd_d_marvin_knife, true);
  st = await inspectDomState(p);
  assert.equal(st.knifeIconLoaded, true);
  assert.equal(st.itemBannerVisible, true);

  // Regression check: clicking sidebar item without item-combine opens read-only card and Esc closes without locking shortcuts
  await p.getByTestId('ruina-inv-icon-re2_combat_knife').click();
  await p.getByTestId('ruina-inv-inspect-card').waitFor({ state: 'visible', timeout: 3000 });
  await p.keyboard.press('Escape');
  await p.getByTestId('ruina-inv-inspect-card').waitFor({ state: 'hidden', timeout: 3000 });
  await p.keyboard.press('h');
  assert.equal((await inspectDomState(p)).sceneLabelsShown, true);
  await p.keyboard.press('h');
  assert.equal((await inspectDomState(p)).sceneLabelsShown, false);

  await clickScenePin(p, 'rpd_d_spot_west_shutter');
  assert.equal((await readState(p)).flags.unlock.rpd_d_shutter, true);
  assert.equal((await readState(p)).flags.world.rpd_d_reveal_reception, true);
  assert.equal((await inspectDomState(p)).sceneVisible, false);

  // 6. Reception -> 1F map in Operations
  await clickMapPinExpectScene(p, 'rpd_d_reception');
  st = await inspectDomState(p);
  assert.equal(st.sceneImgLoaded, true);
  assert.match(st.sceneSrc, /scene_reception\.jpg$/);
  await clickScenePin(p, 'rpd_d_spot_rec_aid');
  assert.equal((await readState(p)).flags.event.rpd_d_rec_aid, true);
  await clickScenePin(p, 'rpd_d_spot_rec_to_ops');
  await clickMapPinExpectScene(p, 'rpd_d_operations');
  st = await inspectDomState(p);
  assert.equal(st.sceneImgLoaded, true);
  assert.match(st.sceneSrc, /scene_operations\.jpg$/);
  await clickScenePin(p, 'rpd_d_spot_board');
  assert.equal((await readState(p)).flags.event.rpd_d_board_seen, true);
  assert.equal((await readState(p)).inventory.re2_map_1f, 1);
  await clickScenePin(p, 'rpd_d_spot_ops_to_office');

  // 7. West Office: NED lock + 9-15-7 safe
  await clickMapPinExpectScene(p, 'rpd_d_west_office');
  st = await inspectDomState(p);
  assert.equal(st.sceneImgLoaded, true);
  assert.match(st.sceneSrc, /scene_west_office\.jpg$/);
  assert.match(st.discoLogText, /里昂的办公室|台灯/);

  await p.getByTestId('iso-scene-pin-rpd_d_spot_leon_desk').click();
  await p.getByTestId('puzzle-lock-modal').waitFor({ state: 'visible', timeout: 3000 });
  await p.getByTestId('puzzle-code-input').fill('BAD');
  await p.getByTestId('puzzle-submit').click();
  await p.getByTestId('puzzle-error').waitFor({ state: 'visible', timeout: 2000 });
  await p.getByTestId('puzzle-code-input').fill('NED');
  await p.getByTestId('puzzle-submit').click();
  await settle(p);
  assert.equal((await readState(p)).flags.event.rpd_d_desk_open, true);
  assert.equal((await readState(p)).inventory.re2_speed_loader, 1);

  await p.getByTestId('iso-scene-pin-rpd_d_spot_safe').click();
  await p.getByTestId('puzzle-lock-modal').waitFor({ state: 'visible', timeout: 3000 });
  await p.getByTestId('puzzle-safe-0').fill('1');
  await p.getByTestId('puzzle-safe-1').fill('1');
  await p.getByTestId('puzzle-safe-2').fill('1');
  await p.getByTestId('puzzle-submit').click();
  await p.getByTestId('puzzle-error').waitFor({ state: 'visible', timeout: 2000 });
  await p.getByTestId('puzzle-safe-0').fill('9');
  await p.getByTestId('puzzle-safe-1').fill('15');
  await p.getByTestId('puzzle-safe-2').fill('7');
  await p.getByTestId('puzzle-submit').click();
  await settle(p);
  assert.equal((await readState(p)).flags.event.rpd_d_safe_open, true);
  assert.equal((await readState(p)).inventory.re2_hip_pouch, 1);

  await clickScenePin(p, 'rpd_d_spot_office_to_dark');

  // 8. Dark Room: typewriter finishes the chapter
  await clickMapPinExpectScene(p, 'rpd_d_dark_room');
  st = await inspectDomState(p);
  assert.equal(st.sceneImgLoaded, true);
  assert.match(st.sceneSrc, /scene_dark_room\.jpg$/);
  await clickScenePin(p, 'rpd_d_spot_typewriter');
  let state = await readState(p);
  assert.equal(state.flags.event.rpd_d_darkroom_done, true);
  assert.equal(state.quests.rpd_demo_escape.completed, true);

  // 9. Manual save -> fresh browser context -> load save -> state restored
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
  assert.equal(state.currentLocation, 'rpd_d_dark_room');
  assert.equal(state.flags.event.rpd_d_notebook, true);
  assert.equal(state.flags.event.rpd_d_desk_open, true);
  assert.equal(state.flags.event.rpd_d_safe_open, true);
  assert.equal(state.inventory.re2_hip_pouch, 1);

  // 10. Compact 900x600 non-overlapping check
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
  console.log(`PASS rpd-demo (${mode}): 7-room RPD opening, NED/safe puzzle locks, dark-room finale & reload verified`);
} finally {
  for (const b of browsers) await b.close().catch(() => {});
  serverProc.kill();
}
