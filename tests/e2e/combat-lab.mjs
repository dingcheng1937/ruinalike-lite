import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import yaml from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const scenesCatalog = yaml.parse(
  fs.readFileSync(path.join(root, 'tools', 'combat-lab', 'scenes.yaml'), 'utf8'),
);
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
  assert.ok(
    hasEvent(state, type, part),
    `missing ${type}${part ? `/${part}` : ''} debug event; ` +
      `enemy=${state.state} depth=${state.depth} player=${state.player} kick=${state.kick} ` +
      `hits=${JSON.stringify(state.debug.hitEvents.slice(-6))}`,
  );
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

async function resetRun(page, mouse, expectedPreset = 'solo') {
  await releaseRight(page, mouse);
  await page.keyboard.press('t');
  await advance(page, 16);
  const state = await snapshot(page, expectedPreset);
  assert.equal(state.status, 'PLAYING');
  assert.equal(state.debug.hitEvents.length, 0);
  return state;
}

async function selectScene(page, mouse, sceneId) {
  await releaseRight(page, mouse);
  await page.selectOption('[data-testid="combat-lab-scene-select"]', sceneId);
  await advance(page, 32);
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

async function aimAt(page, box, mouse, part, expectedPreset = 'solo') {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const state = await snapshot(page, expectedPreset);
    const zone = state.zones.find(([name]) => name === part);
    assert.ok(zone, `missing aim zone ${part}`);
    const dx = zone[1] - 480;
    const dy = zone[2] - 290;
    if (Math.abs(dx) < 1.5 && Math.abs(dy) < 1.5) return state;
    const moveX = dx / 1.47;
    const moveY = dy / 1.47;
    mouse.x += moveX;
    mouse.y += moveY;
    const next = toPage(box, mouse.x, mouse.y);
    await page.mouse.move(next.x, next.y);
  }
  return snapshot(page, expectedPreset);
}

async function focusOnPart(page, box, mouse, part, expectedPreset = 'solo') {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const state = await aimAt(page, box, mouse, part, expectedPreset);
    if (state.debug.spreadPx <= 0.01) return state;
    await advance(page, 100);
  }
  throw new Error(`aim never focused on ${part}`);
}

async function fire(page) {
  await page.mouse.down({ button: 'left' });
  await page.mouse.up({ button: 'left' });
  await advance(page, 220);
}

async function waitForDepth(page, maxDepth, limit = 400, expectedPreset = 'solo') {
  for (let i = 0; i < limit; i += 1) {
    const state = await snapshot(page, expectedPreset);
    if (state.depth !== null && state.depth <= maxDepth) return state;
    await advance(page, 100);
  }
  throw new Error(`enemy never reached depth <= ${maxDepth}`);
}

async function waitForKick(page, limit = 120, expectedPreset = 'solo') {
  for (let i = 0; i < limit; i += 1) {
    const state = await snapshot(page, expectedPreset);
    if (state.kick) return state;
    await advance(page, 50);
  }
  throw new Error('kick candidate never became available');
}

async function waitForCombatLock(page, expectedPreset, limit = 60) {
  for (let i = 0; i < limit; i += 1) {
    const state = await snapshot(page, expectedPreset);
    if (state.sceneState === 'COMBAT_LOCK') return state;
    await advance(page, 100);
  }
  throw new Error('encounter never left RAIL_MOVE');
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
  const torsoHit = state.debug.lastHit;
  assert.equal(torsoHit?.collisionSource, 'frame');
  assert.ok(
    torsoHit.u > 0 && torsoHit.u < 1 && torsoHit.v > 0 && torsoHit.v < 1,
    'hit event must carry resolved frame UV coordinates',
  );
  assert.ok(
    torsoHit.x >= torsoHit.range.x - 0.05 &&
      torsoHit.x <= torsoHit.range.x + torsoHit.range.w + 0.05 &&
      torsoHit.y >= torsoHit.range.y - 0.05 &&
      torsoHit.y <= torsoHit.range.y + torsoHit.range.h + 0.05,
    'hit effect point must sit inside the resolved UV part range',
  );
  const torsoOverlay = state.debug.overlay?.enemies.find((entry) => entry.uid === torsoHit.targetUid);
  assert.ok(torsoOverlay?.hasFrame, 'debug overlay must expose the active frame');
  assert.equal(torsoOverlay.transparentCells + torsoOverlay.opaqueCells, 256);
  assert.ok(torsoOverlay.transparentCells > 0 && torsoOverlay.opaqueCells > 0);
  assert.equal(state.debug.overlay.wallCount, 0);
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
    await selectScene(page, mouse, scene.id);
    let state = await snapshot(page, scene.preset);
    assert.equal(state.sceneId, scene.id);
    assert.equal(state.tacticalVariable, scene.variable);
    assert.equal(state.enemies, scene.enemies);
    for (let i = 0; i < iterations; i += 1) {
      await advance(page, 150);
      const before = await snapshot(page, scene.preset);
      assert.ok(before.time > 0.1, `scene ${scene.id} should advance before reset`);
      if (i === 0) await page.click('[data-testid="combat-lab-reset"]');
      else await page.keyboard.press('t');
      await advance(page, 16);
      state = await snapshot(page, scene.preset);
      assert.equal(state.status, 'PLAYING');
      assert.equal(state.sceneId, scene.id);
      assert.equal(state.enemies, scene.enemies);
      assert.ok(state.time < 0.05, `reset should zero time, got ${state.time}`);
      assert.equal(state.debug.hitEvents.length, 0);
    }
    results.push({ scene: scene.id, resets: iterations, enemies: scene.enemies });
  }
  await selectScene(page, mouse, 'solo_baseline');
  await snapshot(page, 'solo');
  return results;
}

function routeSummary(state) {
  return {
    status: state.status,
    sceneState: state.sceneState,
    hp: state.hp,
    knifeDurability: state.knifeDurability,
    ammo: state.ammo,
    shots: state.stats.shotsFired,
    pistolShots: state.stats.pistolShots,
    shotgunShots: state.stats.shotgunShots,
    knifeSpent: state.stats.knifeSpent,
    damageTaken: state.stats.damageTaken,
    evacuated: state.stats.evacuated,
    parries: state.stats.parries,
    staggers: state.stats.staggers,
    meleeExecutions: state.stats.meleeExecutions,
    hitEvents: state.debug.hitEvents.length,
  };
}

async function turnAndEvacuate(page, expectedPreset) {
  await page.keyboard.press('q');
  await advance(page, 400);
  await page.keyboard.down('w');
  let state = await snapshot(page, expectedPreset);
  for (let i = 0; i < 60; i += 1) {
    if (state.status !== 'PLAYING') break;
    await advance(page, 100);
    state = await snapshot(page, expectedPreset);
  }
  await page.keyboard.up('w');
  state = await snapshot(page, expectedPreset);
  assert.equal(state.status, 'EVACUATED');
  assert.equal(state.stats.evacuated, true);
  return state;
}

async function evacuateRoute(page, mouse, scene, events) {
  await selectScene(page, mouse, scene.id);
  await resetRun(page, mouse, scene.presetId);
  await waitForCombatLock(page, scene.presetId);
  const state = await turnAndEvacuate(page, scene.presetId);
  events.push(...state.debug.hitEvents);
  return state;
}

async function coverEvacRoute(page, box, mouse, scene, events) {
  await selectScene(page, mouse, scene.id);
  await resetRun(page, mouse, scene.presetId);
  let state = await waitForCombatLock(page, scene.presetId);
  assert.equal(state.hidden, true, 'cover route should start hidden behind cover');
  await holdRight(page, box, mouse);
  await fire(page);
  await releaseRight(page, mouse);
  await advance(page, 60);
  await page.keyboard.press('r');
  await advance(page, 120);
  state = await snapshot(page, scene.presetId);
  assert.equal(state.player, 'RELOADING');
  assertEvent(state, 'RELOAD');
  await advance(page, 1700);
  events.push(...state.debug.hitEvents);
  return turnAndEvacuate(page, scene.presetId);
}

async function precisionRoute(page, box, mouse, scene, route, events) {
  await selectScene(page, mouse, scene.id);
  await resetRun(page, mouse, scene.presetId);
  if (scene.id === 'mixed_threat') await waitForCombatLock(page, scene.presetId);
  const part = route.tactic === 'precision_kick' ? 'LEGS' : 'HEAD';
  await holdRight(page, box, mouse);
  if (route.tactic === 'precision_kick') {
    await waitForDepth(page, 15, 300, scene.presetId);
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let state = await snapshot(page, scene.presetId);
    if (state.status !== 'PLAYING') break;
    if (state.enemyStates.some((enemy) =>
      enemy.state === 'STAGGER_KNEE' || enemy.state === 'STAGGER_HEAD')) break;
    await focusOnPart(page, box, mouse, part, scene.presetId);
    state = await snapshot(page, scene.presetId);
    if (state.status !== 'PLAYING' || state.player === 'FIRE_RECOVERY') {
      await advance(page, 120);
      continue;
    }
    await fire(page);
  }
  let state = await snapshot(page, scene.presetId);
  assertEvent(state, 'HIT', part);
  assertEvent(state, 'STAGGER');
  const precisionHit = state.debug.lastHit;
  assert.equal(precisionHit?.collisionSource, 'frame');
  assert.ok(
    precisionHit.u > 0 && precisionHit.u < 1 && precisionHit.v > 0 && precisionHit.v < 1,
    'precision hit must report real UV coordinates',
  );
  events.push(...state.debug.hitEvents);
  if (route.result === 'kick') {
    state = await waitForKick(page, 120, scene.presetId);
    await page.keyboard.press('e');
    await advance(page, 900);
    state = await snapshot(page, scene.presetId);
    assertEvent(state, 'MELEE');
    assert.ok(state.stats.meleeExecutions >= 1);
    events.push(...state.debug.hitEvents);
  } else {
    await releaseRight(page, mouse);
  }
  return state;
}

async function sceneRoutesChecks(page, box, mouse, events) {
  const records = [];
  for (const scene of scenesCatalog.scenes) {
    for (const route of scene.routes) {
      let state;
      if (route.tactic === 'fire_kick') {
        await selectScene(page, mouse, scene.id);
        await fireReloadKneelKick(page, box, mouse, 0, events);
        state = await snapshot(page, scene.presetId);
      } else if (route.tactic === 'parry_kick') {
        await selectScene(page, mouse, scene.id);
        await parryAndKick(page, box, mouse, 0, events);
        state = await snapshot(page, scene.presetId);
      } else if (route.tactic === 'precision_kick' || route.tactic === 'precision_stagger') {
        state = await precisionRoute(page, box, mouse, scene, route, events);
      } else if (route.tactic === 'cover_evac') {
        state = await coverEvacRoute(page, box, mouse, scene, events);
      } else if (route.tactic === 'evacuate') {
        state = await evacuateRoute(page, mouse, scene, events);
      } else {
        throw new Error(`unknown scene route tactic: ${route.tactic}`);
      }
      if (route.result === 'kick') {
        assert.ok(state.stats.meleeExecutions >= 1, `${scene.id}/${route.id} must execute melee`);
      } else if (route.result === 'stagger') {
        assert.ok(state.stats.staggers >= 1, `${scene.id}/${route.id} must stagger`);
      } else {
        assert.equal(state.status, 'EVACUATED', `${scene.id}/${route.id} must evacuate`);
        assert.equal(state.stats.evacuated, true);
      }
      records.push({
        scene: scene.id,
        route: route.id,
        tactic: route.tactic,
        expected: route.result,
        ...routeSummary(state),
      });
    }
  }
  await selectScene(page, mouse, 'solo_baseline');
  await snapshot(page, 'solo');
  return records;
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
  await page.goto(url+'?duel', {waitUntil:'networkidle'});
  await page.getByRole('button', { name: '开始交战' }).click();
  await page.evaluate(() => window.advanceTime(1700));
  const duel = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
  assert.equal(duel.shots, 1);
  assert.equal(duel.ammo, 4);
  await page.goto(url+'hud-sandbox',{waitUntil:'networkidle'})
  await page.getByTestId('hud-E3-hand').click({timeout:3000})
  assert.match(await page.locator('output').innerText(),/E3.*hand/)
  await page.setViewportSize({width:900,height:720})
  const scene=page.getByLabel('场景')
  await scene.selectOption({label:'满背包'})
  assert.equal(await page.getByTestId('hud-cell').count(),35)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await scene.selectOption({label:'空弹撤离'})
  for (const width of [900,1280]) {
    await page.setViewportSize({width,height:width===900?720:800})
    const targets=page.locator('.hud-targets button')
    assert.equal(await targets.count(),15)
    assert.ok(await targets.evaluateAll(buttons=>buttons.every(button=>{
      const box=button.getBoundingClientRect()
      return document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)===button
    })))
  }
  await scene.selectOption({label:'未知精英'})
  assert.equal(await page.getByTestId('hud-E2-weak').count(),0)
  await page.setViewportSize({width:1280,height:800})
  await page.goto(url+'hud-sandbox?live=mixed',{waitUntil:'networkidle'})
  assert.equal(await page.getByTestId('hud-enemy').count(),3)
  await page.goto(url+'hud-sandbox?live',{waitUntil:'networkidle'})
  await page.getByTestId('hud-E1-legs').click({timeout:3000})
  await page.evaluate(()=>window.advanceTime(450))
  const hud=await page.evaluate(()=>JSON.parse(window.render_game_to_text()))
  assert.equal(hud.guns[0].shots,1)
  assert.ok(hud.strikes.some(s=>s.enemy==='E1'&&s.part==='legs'))
  // Drive combat time explicitly so GPU frame latency cannot consume the draw window.
  await page.addInitScript(() => {
    if (!location.search.includes('track')) return
    window.manualCombatClock = true
  })
  await page.goto(url+'?track', {waitUntil:'networkidle'});
  const state=()=>page.evaluate(()=>JSON.parse(window.render_game_to_text()));
  // Body targets move continuously, so click at their current screen position.
  const click=id=>page.getByTestId(id).click({force:true});
  const advance=ms=>page.evaluate(t=>window.advanceTime(t),ms)
  assert.ok((await state()).guns.every(g=>!g.auto))
  await page.keyboard.press('2')
  assert.equal((await state()).ammo.shotgun,5)
  await click('target-E1-legs')
  assert.equal((await state()).preselected.part,'legs')
  await advance(400)
  assert.equal((await state()).guns[1].shots,1)
  assert.equal((await state()).ammo.shotgun,4)
  assert.match(await page.locator('.hud-weapon-ammo').innerText(),/04/)
  await advance(2500)
  assert.equal((await state()).guns[1].shots,1)
  assert.match(await page.getByTestId('hud-weapon').getAttribute('class'),/is-ready/)
  await page.getByText('普通战',{exact:true}).last().click()
  await page.keyboard.press('r')
  await click('target-E1-legs')
  await advance(500)
  assert.ok((await state()).guns.every(g=>!g.auto))
  for(let i=0;i<10 && !(await state()).foes[0].down;i++){
    await advance(1600)
    await click('target-E1-legs')
  }
  assert.ok((await state()).foes[0].down)
  await page.keyboard.press('f')
  assert.equal((await state()).stats.executions,1)
  const killed=Date.now()
  await page.getByText('威胁已清除',{exact:true}).waitFor({timeout:6000})
  await page.getByText('未知精英',{exact:true}).last().waitFor()
  assert.ok(Date.now()-killed>=2000)
  await page.getByText('未知精英',{exact:true}).last().click()
  await page.keyboard.press('r')
  await click('target-E1-shell')
  assert.equal(await page.getByTestId('target-E1-head').count(),0)
  await page.keyboard.press('Tab')
  const frozen=await state()
  await advance(5000)
  assert.equal((await state()).time,frozen.time)
  await page.getByText('解锁情报',{exact:true}).click()
  await page.getByTestId('spare-blade').first().click()
  await page.locator('.hud-blade-action').click()
  assert.notEqual((await state()).blade,frozen.blade)
  await page.keyboard.press('Tab')
  await page.keyboard.press('Space')
  assert.equal((await state()).guardUntil<=frozen.time,true)
  assert.equal((await state()).guns[0].order,undefined)
  await advance(1550)
  await click('target-E1-weak')
  await advance(3000)
  assert.ok((await state()).strikes.some(s=>s.feedback==='爆'))
  await page.getByText('多怪撤退',{exact:true}).last().click()
  await page.keyboard.press('r')
  await click('hud-E1-head')
  await advance(450)
  assert.equal((await state()).guns[0].shots,1)
  const dual=await state()
  const secondGun=dual.guns.filter(g=>g.ammo==='pistol')[1]
  await page.keyboard.press(String(dual.slots.indexOf(secondGun.uid)+1))
  await page.keyboard.press('r')
  await click('target-E2-legs')
  await advance(2000)
  const fired=await state()
  assert.deepEqual(fired.guns.filter(g=>g.active).map(g=>g.uid),[secondGun.uid])
  assert.ok(fired.guns.every(g=>!g.auto&&!g.order))
  assert.equal(fired.guns.find(g=>g.uid===secondGun.uid).shots,1)
  await page.keyboard.down('s')
  await advance(700)
  assert.ok((await state()).fleeing)
  assert.equal((await state()).pursuit.length,0)
  assert.ok(await page.locator('.hud-chase-tell').count())
  assert.ok(await page.locator('.hud-exit-overlay').isVisible())
  await page.keyboard.up('s')
  assert.equal((await state()).fleeing,0)
  assert.ok((await state()).backing>0)
  assert.match(await page.locator('.cooling').first().innerText(),/警戒消退/)
  assert.equal(await page.locator('.hud-chase-tell').count(),0)
  await page.keyboard.down('s')
  await advance(1100)
  await page.keyboard.up('s')
  assert.match(await page.locator('.cooling').first().innerText(),/狂暴恢复中/)
  assert.equal((await state()).fleeing,0)
  assert.equal(await page.locator('.hud-exit-overlay').count(),(await state()).retreat>0?1:0)
  await page.keyboard.press('Space')
  assert.ok((await state()).nextGuard>0)
  await page.keyboard.press('Tab')
  await page.getByText('耗尽防御刀').click()
  assert.equal((await state()).knife,0)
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
  results.sceneRoutes = await sceneRoutesChecks(page, box, mouse, collectedEvents);
  results.scenes = await sceneResetChecks(page, mouse);
  await focusAndRestart(page, box, mouse);
  results.errors = errors;
  results.serverLog = serverLog.trim();
  assert.deepEqual(errors, [], `browser errors: ${errors.join('; ')}`);

  fs.writeFileSync(path.join(runDir, 'summary.json'), `${JSON.stringify(results, null, 2)}\n`);
  fs.writeFileSync(path.join(runDir, 'events.json'), `${JSON.stringify(collectedEvents, null, 2)}\n`);
  console.log(`PASS combat-lab: ${iterations}/10 fire routes, ${iterations}/10 parry routes, ${results.sceneRoutes.length} scene routes, ${results.scenes.length} scenes reset ${iterations}x, artifacts -> ${runDir}`);
} finally {
  await browser?.close();
  if (server && !server.killed) server.kill('SIGTERM');
}
