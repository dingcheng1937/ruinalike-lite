import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const production = process.argv.includes('--production');
const captureReport = process.argv.includes('--capture-report');
const noWebgl = process.argv.includes('--no-webgl');
const mode = production ? 'production' : 'development';
const artifactShotsDir = process.env.RUINALIKE_SHOTS ?? path.join(root, 'dist', 'shots');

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
    env: { ...process.env, GAME: 'rpd-last-roll' },
  });
}

async function settle(p, ms = 140) {
  await p.waitForTimeout(ms);
}

async function saveShot(p, filename) {
  if (!captureReport) return;
  fs.mkdirSync(artifactShotsDir, { recursive: true });
  await p.screenshot({ path: path.join(artifactShotsDir, filename) });
}

async function readState(p) {
  return p.evaluate(() => window.__ruinalikeLite?.getState?.() ?? null);
}

function getFlag(st, dottedPath) {
  return dottedPath.split('.').reduce((acc, k) => (acc && typeof acc === 'object' ? acc[k] : undefined), st?.flags);
}

async function drainBeatsIfAny(p) {
  for (let i = 0; i < 16; i += 1) {
    const beatBtn = p.getByTestId('narrative-beat-continue');
    if (await beatBtn.isVisible().catch(() => false)) {
      await beatBtn.click();
      await settle(p, 80);
      continue;
    }
    const acqBtn = p.getByTestId('acquire-confirm-btn');
    if (await acqBtn.isVisible().catch(() => false)) {
      await acqBtn.click();
      await settle(p, 80);
      continue;
    }
    break;
  }
}

async function ensureMapView(p) {
  const sceneStage = p.getByTestId('iso-scene-stage');
  if (await sceneStage.isVisible().catch(() => false)) {
    await p.getByTestId('iso-scene-open-map').click();
    await settle(p);
  }
  await p.getByTestId('iso-world-stage').waitFor({ state: 'visible', timeout: 5000 });
}

async function ensureSceneView(p) {
  const sceneStage = p.getByTestId('iso-scene-stage');
  if (await sceneStage.isVisible().catch(() => false)) return;
  const enterBtn = p.getByTestId('map-enter-scene-btn');
  if (await enterBtn.isVisible().catch(() => false)) {
    await enterBtn.click();
    await settle(p);
  }
  await sceneStage.waitFor({ state: 'visible', timeout: 5000 });
}

async function travelTo(p, locId) {
  await drainBeatsIfAny(p);
  await ensureMapView(p);
  const pin = p.getByTestId(`iso-pin-${locId}`);
  await pin.waitFor({ state: 'visible', timeout: 5000 });
  await pin.click();
  await settle(p, 160);
  assert.equal((await readState(p)).currentLocation, locId, `expected location ${locId}`);
}

async function clickHotspot(p, spotId) {
  await drainBeatsIfAny(p);
  await ensureSceneView(p);
  const pin = p.getByTestId(`iso-scene-pin-${spotId}`);
  await pin.waitFor({ state: 'visible', timeout: 5000 });
  await pin.click();
  await settle(p, 160);
  await drainBeatsIfAny(p);
}

async function clickCaseCell(p, gx, gy, cols = 7, rows = 5) {
  const rect = await p.getByTestId('grid-case-canvas').boundingBox();
  assert.ok(rect && rect.width > 100 && rect.height > 100, 'grid-case-canvas boundingBox invalid');
  const pad = 14;
  const cell = 56;
  const logicalW = pad * 2 + cols * cell;
  const logicalH = pad * 2 + rows * cell;
  const px = rect.x + ((pad + (gx + 0.5) * cell) / logicalW) * rect.width;
  const py = rect.y + ((pad + (gy + 0.5) * cell) / logicalH) * rect.height;
  await p.mouse.click(px, py);
  await settle(p, 100);
}

async function playEncounter(p, enemy, withdraw = false) {
  await p.getByTestId('track').waitFor({timeout:5000});
  const state = () => p.evaluate(() => JSON.parse(window.render_game_to_text()));
  const advance = ms => p.evaluate(n => window.advanceTime(n), ms);
  const start = await state();
  assert.equal(start.guns[0].active, true);
  assert.equal(start.guns[0].shots, 0);
  if (!withdraw) await p.keyboard.press('3');
  await p.getByTestId('enemy-' + enemy).click();
  await p.keyboard.press('Escape');
  await p.getByTestId('target-' + enemy + '-body').click();
  if (withdraw) {
    await advance(1510);
    await p.getByText('退回外廊 · 3s',{exact:true}).click();
  }
  if (enemy === 'E3') {
    const elapsed = (await state()).time;
    await advance(Math.max(0, 4100 - elapsed));
    await p.getByTestId('target-E3-hand').click();
    await advance(850);
    assert.equal((await state()).interrupts, 1);
    await p.getByTestId('target-E3-body').click();
  }
  if (start.foes.length === 2) {
    await saveShot(p, 'store-guard.png');
    await advance(4300);
    await p.getByTestId('enemy-E2').click();
    await p.getByTestId('target-E2-head').click();
  }
  await advance(30000);
  await p.getByTestId('track-report').waitFor({timeout:5000});
  assert.match(await p.getByTestId('track-report').innerText(), withdraw ? /脱离战斗/ : /威胁已清除/);
  await saveShot(p,'battle-' + start.foes.length + '-' + enemy + '.png');
  await p.getByTestId('track-close').click();
  await drainBeatsIfAny(p);
}

async function runPowerEncounterRoutes(p) {
  await drainBeatsIfAny(p);
  await p.evaluate(() => window.__ruinalikeLite?.setFlag?.('maze.guarded', true));
  const before = await readState(p);
  assert.equal(getFlag(before, 'maze.guarded'), true, 'switchroom needs the guarded maze flag for enc_power');
  assert.notEqual(getFlag(before, 'maze.secured'), true, 'enc_power must not be secured yet');

  await clickHotspot(p, 'lr_lockbox');
  await p.getByTestId('narrative-choice-0').waitFor({ state: 'visible', timeout: 5000 });
  await p.getByTestId('narrative-choice-0').click();
  await playEncounter(p, 'E1', true);
  const snap = (await readState(p)).moduleState['depth-combat'].encounters.enc_power;
  assert.equal(snap.cleared, false);
  assert.equal(snap.remainingEnemies[0].hp, 55);
  await clickHotspot(p, 'lr_lockbox');
  await p.getByTestId('narrative-choice-0').click();
  await playEncounter(p, 'E1');
  const afterWin = await readState(p);
  assert.equal(getFlag(afterWin, 'maze.secured'),true);
  assert.equal(afterWin.moduleState['depth-combat'].encounters.enc_power.cleared,true);
  return { hpAfterWin: getFlag(afterWin,'status.hp') };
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
  const browser = await chromium.launch({
    headless: true,
    args: noWebgl ? ['--disable-webgl', '--disable-gpu'] : [],
  });
  browsers.push(browser);
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
  const p = await context.newPage();
  attachListeners(p);

  console.log(`[rpd-last-roll ${mode}] running full RE4 grid-case + depth-combat + RPD extraction E2E`);
  await p.goto(baseUrl);
  await p.getByTestId('btn-open-settings-title').click();
  for (const scale of ['compact','large','xlarge','normal']) {
    await p.getByTestId('settings-font-'+scale).click();
    assert.equal(await p.locator('html').getAttribute('data-font-scale'),scale);
  }
  await p.getByTestId('settings-combat-input-trackpad').click();
  await p.reload();
  await p.getByTestId('btn-open-settings-title').click();
  assert.match(await p.getByTestId('settings-combat-input-trackpad').getAttribute('class'),/active/);
  await p.getByTestId('settings-combat-input-mouse').click();
  await p.getByTestId('settings-done-btn').click();
  await p.getByTestId('btn-start-game').click();
  await p.getByTestId('iso-world-stage').waitFor({ state: 'visible' });
  await drainBeatsIfAny(p);
  await ensureSceneView(p);

  // 1. Verify initial scene & GridCase modal (KeyB + button)
  const initialDom = await p.evaluate(() => {
    const img = document.querySelector('[data-testid="iso-scene-bg-img"]');
    const frame = document.querySelector('[data-testid="iso-scene-canvas-frame"]');
    const rect = frame?.getBoundingClientRect();
    return {
      loc: window.__ruinalikeLite?.getState()?.currentLocation ?? '',
      imgLoaded: Boolean(img && img.complete && img.naturalWidth > 0),
      aspect: rect && rect.height > 0 ? rect.width / rect.height : 0,
    };
  });
  assert.equal(initialDom.loc, 'hall');
  assert.equal(initialDom.imgLoaded, true);
  assert.ok(Math.abs(initialDom.aspect - 16 / 9) < 0.08, `16:9 expected, got ${initialDom.aspect}`);

  await p.keyboard.press('KeyB');
  await p.getByTestId('grid-case-modal').waitFor({ state: 'visible', timeout: 5000 });
  const caseCanvasBox = await p.getByTestId('grid-case-canvas').boundingBox();
  assert.ok(caseCanvasBox && caseCanvasBox.width > 200 && caseCanvasBox.height > 150, 'grid-case-canvas visible');
  await settle(p,250);
  await saveShot(p, 'lr_01_grid_case.png');
  const pack = async()=> (await readState(p)).moduleState['grid-case'];
  const dragCell = async(x,y,x2,y2)=>{
    const box=await p.getByTestId('grid-case-canvas').boundingBox();
    const point=(i,j)=>[box.x+(42+i*56)*box.width/420,box.y+(42+j*56)*box.height/308];
    await p.mouse.move(...point(x,y));
    await p.mouse.down();
    await p.mouse.move(...point(x2,y2),{steps:8});
    await p.mouse.up();
    await settle(p,100);
  };
  const original=(await pack()).placed;
  await dragCell(0,0,6,4);
  assert.deepEqual((await pack()).placed,original);
  await p.getByTestId('case-bags').click();
  await dragCell(0,0,1,1);
  assert.equal((await pack()).placed[0].x,1);
  await p.keyboard.press('ArrowDown');
  assert.equal((await pack()).placed[0].y,2);
  await p.getByTestId('grid-case-undo').click();
  await p.getByTestId('grid-case-undo').click();
  assert.deepEqual((await pack()).placed,original);
  await p.getByRole('button',{name:'物品层'}).click();
  await p.getByTestId('grid-case-close').click();
  await p.getByTestId('grid-case-modal').waitFor({ state: 'hidden', timeout: 5000 });

  // 2. Hall -> scene exit -> Reception (pick spray) -> scene exit -> South -> scene exit -> Ops (open window) -> Entry (auto combat enc_entry_guard)
  await clickHotspot(p, 'lr_exit_hall_west');
  await travelTo(p, 'reception');
  await clickHotspot(p, 'lr_spot_rec_spray');
  assert.equal((await readState(p)).inventory.first_aid_spray, 1);

  await clickHotspot(p, 'lr_exit_rec_south');
  await travelTo(p, 'south');
  await clickHotspot(p, 'lr_exit_south_ops');
  await travelTo(p, 'ops');
  await clickHotspot(p, 'lr_spot_ops_window');
  assert.equal(getFlag(await readState(p), 'unlock.window_open'), true);

  await travelTo(p, 'entry');
  await playEncounter(p, 'E3');
  assert.equal(getFlag(await readState(p), 'event.entry_cleared'), true);

  // Follow visible exits, recording the actual route rather than assuming a fixed seed.
  const paths = {
    entry: {service_corridor:'lr_exit_entry_service', supply_cache:'lr_exit_entry_supply_cache', switchroom:'lr_exit_entry_switchroom'},
    supply_cache: {switchroom:'lr_maze_supply_cache_switchroom', service_corridor:'lr_exit_cache_service', gate:'lr_exit_cache_gate'},
    service_corridor: {switchroom:'lr_maze_service_corridor_switchroom', supply_cache:'lr_exit_service_cache', gate:'lr_exit_service_gate'},
    switchroom: {service_corridor:'lr_maze_switchroom_service_corridor', supply_cache:'lr_maze_switchroom_supply_cache', gate:'lr_exit_switchroom_gate'},
  };
  const route = ['entry'];
  async function nextRoom() {
    await ensureSceneView(p);
    for (const [room, pin] of Object.entries(paths[route.at(-1)])) {
      if (route.includes(room) || !await p.getByTestId('iso-scene-pin-'+pin).isVisible()) continue;
      await clickHotspot(p, pin);
      await saveShot(p, 'route-'+route.length+'.png');
      await travelTo(p, room);
      route.push(room);
      return;
    }
    throw new Error('No forward exit from '+route.join('/'));
  }
  while (!route.includes('supply_cache')) await nextRoom();
  await clickHotspot(p, 'lr_spot_cache_box');
  assert.equal(getFlag(await readState(p), 'event.cache_looted'), true);
  await p.keyboard.press('t');
  assert.equal(await p.getByTestId('ruina-toast-summary').getAttribute('data-expanded'),'true');
  await p.keyboard.press('x');
  assert.equal(await p.getByTestId('ruina-toast-summary').getAttribute('data-expanded'),'false');
  await p.keyboard.press('x');
  assert.ok(await p.getByTestId('toast-stack').isHidden());

  await p.keyboard.press('KeyB');
  await p.getByTestId('grid-case-modal').waitFor({ state: 'visible', timeout: 5000 });

  // Drag from the tray by the image, then restore the original pickup state.
  const trayIcon=p.getByTestId('grid-case-tray-red_herb').locator('img');
  await trayIcon.hover();
  await p.mouse.down();
  const trayBox=await p.getByTestId('grid-case-canvas').boundingBox();
  await p.mouse.move(trayBox.x+154*trayBox.width/420,trayBox.y+154*trayBox.height/308,{steps:8});
  await p.mouse.up();
  assert.ok((await pack()).placed.some(i=>i.id==='red_herb' && i.x===2 && i.y===2));
  await p.getByTestId('grid-case-undo').click();
  assert.ok((await pack()).tray.some(i=>i.id==='red_herb'));

  // Pick laser_sight, rotate 270 deg (KeyR x3) so ☆ points UP into sls_pistol at (0,1), then place at (0, 2)
  await p.getByTestId('grid-case-tray-laser_sight').locator('button').first().click();
  await p.keyboard.press('KeyR');
  await p.keyboard.press('KeyR');
  await p.keyboard.press('KeyR');
  const previewBox=await p.getByTestId('grid-case-canvas').boundingBox();
  await p.mouse.move(previewBox.x+42*previewBox.width/420,previewBox.y+154*previewBox.height/308);
  await settle(p,180);
  assert.match(await p.locator('.grid-case-mods').innerText(),/1\.5 → 1\.3/);
  assert.ok((await pack()).tray.some(i=>i.id==='laser_sight'));
  await saveShot(p,'lr_preview.png');
  await clickCaseCell(p, 0, 2);

  // Craft mixed_herb and place at (1, 3) in the first expansion strip
  await p.getByTestId('grid-case-craft-craft_mixed_herb').click();
  await clickCaseCell(p, 1, 3);

  const modsText = await p.locator('.grid-case-mods').innerText();
  assert.match(modsText, /1\.3 秒/, 'sight in the third row improves the pistol');
  const afterCraftState = await readState(p);
  assert.equal(afterCraftState.inventory.mixed_herb, 1);
  assert.equal(afterCraftState.inventory.green_herb ?? 0, 0);
  assert.equal(afterCraftState.moduleState['grid-case'].placed.filter(x => x.id === 'mixed_herb').length, 1);
  await p.keyboard.press('b');
  await p.getByTestId('grid-case-modal').waitFor({state:'hidden'});
  await p.keyboard.press('b');
  await p.getByTestId('grid-case-modal').waitFor();
  assert.equal(await p.getByTestId('grid-case-tray-mixed_herb').count(), 0);
  assert.ok(await p.getByTestId('grid-case-craft-craft_mixed_herb').isDisabled());
  await settle(p,300);
  await saveShot(p, 'lr_04_case_mods.png');
  await p.getByTestId('case-bags').click();
  await dragCell(1,3,3,3);
  assert.equal((await pack()).placed.find(i=>i.id==='mixed_herb').x,3);
  await saveShot(p,'lr_bags.png');
  await p.getByTestId('grid-case-undo').click();
  await p.getByTestId('grid-case-close').click();
  await p.getByTestId('grid-case-modal').waitFor({ state: 'hidden', timeout: 5000 });

  while (!route.includes('gate')) await nextRoom();
  assert.equal(route.length, 5);
  console.log('West wing:',route.join(' -> '));
  if(process.env.RUINALIKE_GATE_SAVE){
    await p.getByTestId('btn-open-save').click();
    await p.getByTestId('save-slot-slot-1').click();
    await p.getByTestId('save-modal-close').click();
    const checkpoint=await p.evaluate(()=>localStorage.getItem('ruinalike-lite:rpd_last_roll:saves:v2:slot-1'));
    assert.ok(checkpoint);
    fs.writeFileSync(process.env.RUINALIKE_GATE_SAVE,checkpoint);
  }
  await clickHotspot(p, 'lr_spot_gate_office_combat');
  const trackState = () => p.evaluate(() => JSON.parse(window.render_game_to_text()));
  const runUntil = ms => p.evaluate(t => {
    window.advanceTime(t - JSON.parse(window.render_game_to_text()).time);
  }, ms);
  const pauseTrack = () => p.getByTestId('track-toggle').click();
  const closeBill = async () => {
    await p.getByTestId('track-close').click({timeout:5000});
    await drainBeatsIfAny(p);
  };
  await p.getByTestId('track').waitFor({timeout:5000});
  await pauseTrack();
  await p.getByTestId('enemy-E1').click();
  assert.equal((await trackState()).focus.enemy,'');
  await p.getByTestId('target-E1-body').click();
  const first = await trackState();
  await pauseTrack();
  await runUntil(first.time+1550);
  await p.getByText('退回外廊 · 3s',{exact:true}).click();
  await runUntil(4800);
  await closeBill();
  const withdrawn = (await readState(p)).moduleState['depth-combat'].encounters.enc_office_guard;
  assert.equal(withdrawn.remainingEnemies.find(e=>e.uid==='E1').hp,40);
  await clickHotspot(p, 'lr_spot_gate_office_combat');
  await pauseTrack();
  await p.keyboard.press('3');
  await p.getByTestId('enemy-E1').click();
  await p.keyboard.press('Escape');
  await p.getByTestId('target-E1-body').click();
  const second = await trackState();
  assert.equal(second.ammo.pistol,first.ammo.pistol-1);
  assert.equal(second.foes[0].hp,40);
  await clickCaseCell(p,0,0);
  await p.getByTestId('enemy-E3').click();
  await p.getByTestId('target-E3-body').click();
  await p.getByTestId('enemy-E1').click();
  await p.getByTestId('target-E1-head').click();
  await pauseTrack();
  await runUntil(3200);
  await p.keyboard.press('Space');
  const frozen = await trackState();
  await runUntil(4900);
  assert.equal((await trackState()).time,frozen.time);
  await saveShot(p,'track_orders.png');
  await clickCaseCell(p,0,0);
  await p.getByTestId('enemy-E3').click();
  await p.getByTestId('target-E3-hand').click();
  await pauseTrack();
  await runUntil(4900);
  await pauseTrack();
  assert.equal((await trackState()).interrupts,1);
  await clickCaseCell(p,0,0);
  await p.getByTestId('enemy-E3').click();
  await p.getByTestId('target-E3-body').click();
  await p.getByTestId('enemy-E2').click();
  await p.getByTestId('target-E2-head').click();
  await pauseTrack();
  await runUntil(11000);
  await p.getByTestId('track-report').waitFor({timeout:5000});
  await saveShot(p,'track_report.png');
  await closeBill();
  assert.equal(getFlag(await readState(p),'event.office_cleared'),true);

  await travelTo(p, 'office');
  await clickHotspot(p, 'lr_spot_office_record');
  await clickHotspot(p, 'lr_spot_office_spade');

  await clickHotspot(p, 'lr_exit_office_gate');
  await travelTo(p, 'gate');
  console.log('Fork HP', getFlag(await readState(p),'status.hp'));
  await clickHotspot(p, 'lr_exit_gate_maint');
  await p.getByTestId('iso-hazard-badge-r_gate_maint').waitFor({ state: 'visible', timeout: 5000 });
  await saveShot(p, 'lr_05_map_fork.png');

  // 7. Defeat store brute -> Store (106 locker) -> Darkroom (develop film) -> Hall -> Save/Reload -> Extract
  await clickHotspot(p, 'lr_spot_gate_store_combat');
  await playEncounter(p, 'E1');

  await travelTo(p, 'store');
  await clickHotspot(p, 'lr_spot_store_106');
  await clickHotspot(p, 'lr_exit_store_dark');
  await travelTo(p, 'dark');
  await clickHotspot(p, 'lr_spot_dark_sink');
  assert.equal(getFlag(await readState(p), 'event.photo_developed'), true);

  await travelTo(p, 'hall');

  // Save & Load roundtrip preserving moduleState & flags
  await p.getByTestId('btn-open-save').click();
  await p.getByTestId('save-slot-slot-1').click();
  await p.getByTestId('save-modal-close').click();
  await p.getByTestId('btn-open-load-hud').click();
  await p.getByTestId('load-slot-slot-1').click();
  await p.getByTestId('save-load-modal').waitFor({ state: 'hidden', timeout: 5000 });
  await drainBeatsIfAny(p);

  const reloadedState = await readState(p);
  assert.equal(getFlag(reloadedState, 'event.photo_developed'), true);
  assert.equal(reloadedState.inventory.mixed_herb, 1);
  assert.ok(reloadedState.moduleState?.['grid-case'], 'grid-case moduleState persisted across reload');
  assert.ok(reloadedState.moduleState?.['depth-combat'], 'depth-combat moduleState persisted across reload');

  // Final extraction at Hall front desk
  await clickHotspot(p, 'lr_spot_hall_desk');
  await p.getByTestId('narrative-choice-0').waitFor({ state: 'visible', timeout: 5000 });
  await p.getByTestId('narrative-choice-0').click();
  await settle(p, 200);
  await drainBeatsIfAny(p);

  await p.getByTestId('run-ending').waitFor();
  const finalState = await readState(p);
  assert.equal(getFlag(finalState, 'event.run_completed'), true);
  assert.equal(getFlag(finalState, 'event.extract_tier'), 'photo');
  assert.equal(finalState.quests?.lr_mission?.completed, true);
  await saveShot(p, 'lr_06_extract.png');

  // 8. Power room withdrawal and re-entry
  const powerContext = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
  const powerPage = await powerContext.newPage();
  attachListeners(powerPage);
  await powerPage.goto(baseUrl);
  await powerPage.getByTestId('btn-start-game').click();
  await powerPage.getByTestId('iso-world-stage').waitFor({ state: 'visible' });
  await drainBeatsIfAny(powerPage);
  await powerPage.evaluate(() => {
    const hook = window.__ruinalikeLite;
    hook.setFlag('event.entry_cleared', true);
    hook.setFlag('maze.guarded', true);
    hook.setFlag('maze.secured', false);
    hook.setFlag('reveal.switchroom', true);
    hook.teleport('switchroom');
  });
  await settle(powerPage, 200);
  await drainBeatsIfAny(powerPage);
  const powerResult = await runPowerEncounterRoutes(powerPage);
  await powerContext.close();
  console.log('Power encounter routes:', JSON.stringify(powerResult));

  assert.deepEqual(pageErrors, [], `browser errors observed: ${pageErrors.join('\n')}`);
  console.log(`[rpd-last-roll ${mode}] PASS: full loop, evacuate snapshot, grid-case mods & craft, save/load, photo extract, and enc_power RPG routes verified (0 errors)`);
} finally {
  for (const b of browsers) {
    await b.close().catch(() => {});
  }
  if (!serverProc.killed) {
    serverProc.kill();
  }
  if (serverErrors.length > 0 && pageErrors.length > 0) {
    console.error(serverErrors.join(''));
  }
}
