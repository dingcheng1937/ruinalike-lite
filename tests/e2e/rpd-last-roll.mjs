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

async function getCombatCanvasTarget(p, enemyIdx = 0, preferredPart = 'TORSO') {
  return p.evaluate(
    ({ idx, part }) => {
      const hook = window.__depthCombatActive;
      const canvas = document.querySelector('[data-testid="depth-combat-canvas"]');
      if (!hook || !canvas) return null;
      const engine = hook.getEngine();
      if (!engine) return null;
      const alive = engine.enemies.filter((e) => e.state !== 'DEAD');
      const target = alive[idx] ?? alive[0];
      if (!target) return null;
      const arch = engine.archetypes[target.archetypeId] ?? Object.values(engine.archetypes)[0];
      const {x: ex, y: ey, w, h: eh} = engine.screenRect(target);
      const norm = arch.hitboxes?.[part] ?? arch.hitboxes?.TORSO ?? { x: 0.25, y: 0.2, w: 0.5, h: 0.4 };
      const logicalX = ex + (norm.x + norm.w * 0.5) * w;
      const logicalY = ey + (norm.y + norm.h * 0.5) * eh;
      const rect = canvas.getBoundingClientRect();
      return {
        enemyId: target.id,
        hp: target.hp,
        maxHp: target.maxHp,
        x: rect.left + (logicalX / 960) * rect.width,
        y: rect.top + (logicalY / 580) * rect.height,
        logicalX,
        logicalY,
      };
    },
    { idx: enemyIdx, part: preferredPart },
  );
}

async function resolveCombatVictory(p, reentry, attempts = 0) {
  await p.getByTestId('depth-combat-modal').waitFor({ state: 'visible', timeout: 5000 });
  const canvasBox = await p.getByTestId('depth-combat-canvas').boundingBox();
  assert.ok(canvasBox && canvasBox.width > 300 && canvasBox.height > 200, 'combat canvas rendered');

  for (let round = 0; round < 160; round += 1) {
    const status = await p.evaluate(() => window.__depthCombatActive?.getEngine()?.matchStatus ?? 'DONE');
    if (status === 'VICTORY') break;
    assert.notEqual(status, 'DEFEATED', 'unexpected DEFEAT in victory combat flow');

    const didStep = await p.evaluate(() => {
      const hook = window.__depthCombatActive;
      if (!hook) return false;
      const engine = hook.getEngine();
      if (!engine || engine.matchStatus !== 'PLAYING') return false;

      const reactStep = () => {
        if (engine.getMeleeCandidate()) {
          engine.pressMelee();
        }
        const needParry =
          engine.enemies.some((e) => e.state === 'PARRY_WINDOW') ||
          engine.projectiles.some((pr) => pr.alive && pr.depth <= 26);
        if (needParry && engine.player.knifeDurability > 5) {
          engine.pressGuard();
          hook.step(0.05);
          engine.releaseGuard();
          return;
        }
        hook.step(0.05);
      };

      if (engine.player.hp < 70 && engine.medicalItems.length > 0) {
        engine.useMedicalItem(engine.medicalItems[0].id);
      }

      if (engine.getMeleeCandidate()) {
        engine.pressMelee();
        for (let i = 0; i < 16 && engine.player.state === 'MELEE_EXECUTION'; i += 1) hook.step(0.05);
        return true;
      }

      const alive = engine.enemies.filter((e) => e.state !== 'DEAD');
      if (alive.length === 0) return false;
      alive.sort((a, b) => a.depth - b.depth);
      const target = alive[0];

      // Use shotgun against close/brute threats if available with ammo, else pistol
      const preferShotgun = target.depth <= 38;
      const shotgunAmmo =
        (engine.player.weapons.shotgun?.mag ?? 0) + (engine.player.weapons.shotgun?.reserve ?? 0);
      const pistolAmmo =
        (engine.player.weapons.pistol?.mag ?? 0) + (engine.player.weapons.pistol?.reserve ?? 0);
      if (!pistolAmmo && !shotgunAmmo && engine.sceneState === 'COMBAT_LOCK') {
        return 'empty';
      }
      // Conserve shells until the armoured target is close enough to take full damage.
      if (target.archetypeId === 'brute' && target.depth > 35 && shotgunAmmo > 0 &&
          engine.sceneState === 'COMBAT_LOCK' && !engine.latchedEnemyUid) {
        engine.setAimHeld(false);
        for (let i=0; i<16 && target.depth>35; i++) reactStep();
        return true;
      }
      if (preferShotgun && shotgunAmmo > 0 && engine.player.weaponId !== 'shotgun') {
        engine.switchWeapon('shotgun');
      } else if ((!preferShotgun || shotgunAmmo <= 0) && pistolAmmo > 0 && engine.player.weaponId !== 'pistol') {
        engine.switchWeapon('pistol');
      }

      const curWeaponId = engine.player.weaponId;
      const ammoState = engine.player.weapons[curWeaponId];
      if (ammoState && ammoState.mag <= 0) {
        if (ammoState.reserve > 0) {
          engine.pressReload();
          for (let i = 0; i < 45 && engine.player.state === 'RELOADING'; i += 1) reactStep();
          return true;
        }
        const alt = engine.player.availableWeapons.find(
          (w) => (engine.player.weapons[w]?.mag ?? 0) > 0 || (engine.player.weapons[w]?.reserve ?? 0) > 0,
        );
        if (alt) engine.switchWeapon(alt);
      }

      if (engine.sceneState === 'RAIL_MOVE') {
        const railTargets = engine.getActiveRailTargets?.() ?? [];
        if (railTargets.length > 0) {
          engine.setAimHeld(true);
          engine.setMousePos(railTargets[0].screenX, railTargets[0].screenY);
          engine.pressFire();
        }
        for (let i = 0; i < 6 && engine.sceneState === 'RAIL_MOVE'; i += 1) reactStep();
        return true;
      }

      if (engine.latchedEnemyUid) {
        engine.pressGuard();
        reactStep();
        engine.releaseGuard();
        return true;
      }

      const arch = engine.archetypes[target.archetypeId] ?? Object.values(engine.archetypes)[0];
      const anchor = target.anchor ?? arch.defaultAnchor ?? 'FLOOR';
      const partPoint = (ex, ey, w, eh) => {
        if (target.coverHp > 0 && target.inCover) {
          const ch = eh * 0.68;
          return { x: ex + w * 0.5, y: ey + eh - ch * 0.5 };
        }
        const norm = arch.hitboxes?.HEAD ?? arch.hitboxes?.TORSO ?? { x: 0.25, y: 0.2, w: 0.5, h: 0.4 };
        const normY = anchor === 'CEILING' ? 1 - norm.y - norm.h : norm.y;
        return { x: ex + (norm.x + norm.w * 0.5) * w, y: ey + (normY + norm.h * 0.5) * eh };
      };

      engine.setAimHeld(true);
      if (engine.aimView) {
        const aimView = engine.aimView;
        for (let i = 0; i < 12 && aimView.raised < 1 && engine.matchStatus === 'PLAYING'; i += 1) reactStep();
        const track = () => {
          for (let i = 0; i < 12; i += 1) {
            const { x: ex, y: ey, w, h: eh } = engine.screenRect(target);
            const pt = partPoint(ex, ey, w, eh);
            if (Math.abs(pt.x - 480) < 1 && Math.abs(pt.y - 290) < 1) break;
            aimView.turn((pt.x - 480) / 1.47, (pt.y - 290) / 1.47);
          }
        };
        track();
        for (let i = 0; i < 24 && engine.player.focus < 0.96 && engine.matchStatus === 'PLAYING'; i += 1) {
          reactStep();
          track();
        }
        track();
        engine.pressFire();
        for (let i = 0; i < 8 && engine.player.state === 'FIRE_RECOVERY'; i += 1) reactStep();
        return true;
      }

      const { x: ex, y: ey, w, h: eh } = engine.screenRect(target);
      const { x: lx, y: ly } = partPoint(ex, ey, w, eh);
      engine.setMousePos(lx, ly);
      for (let i = 0; i < 14 && engine.player.focus < 0.96; i += 1) reactStep();
      const now = engine.screenRect(target);
      engine.setMousePos(lx + now.x - ex, ly + now.y - ey);
      engine.pressFire();
      for (let i = 0; i < 8 && engine.player.state === 'FIRE_RECOVERY'; i += 1) reactStep();
      return true;
    });
    if (didStep === 'empty') {
      assert.ok(reentry && attempts < 3, 'no ammunition after three resupply trips');
      await p.keyboard.down('KeyW');
      for (let n=0; n<12; n++) {
        const facing = await p.evaluate(() => {
          const e = window.__depthCombatActive.getEngine();
          if (e.matchStatus !== 'PLAYING') return 'DONE';
          return e.player.facing === 'FRONT' && e.player.state !== 'TURNING_180' ? 'TURN' : 'WAIT';
        });
        if (facing === 'DONE') break;
        if (facing === 'TURN') await p.keyboard.press('KeyQ');
        await p.evaluate(() => {
          const hook = window.__depthCombatActive;
          for (let i=0; i<15; i++) hook.step(.05);
        });
      }
      await p.keyboard.up('KeyW');
      const panel = p.getByTestId('depth-combat-result-overlay');
      await panel.waitFor();
      assert.match(await panel.innerText(), /EVACUATED|撤离/);
      await p.getByTestId('depth-combat-confirm-btn').click();
      await p.getByTestId('depth-combat-modal').waitFor({state:'hidden'});
      await drainBeatsIfAny(p);
      const ammo = (await readState(p)).moduleState['depth-combat'].ammo.pistol;
      assert.equal(ammo.mag + ammo.reserve,4);
      console.log('Retreated empty, recovered four rounds:',reentry);
      await clickHotspot(p,reentry);
      return resolveCombatVictory(p, reentry, attempts+1);
    }
    if (!didStep) break;
    await settle(p, 15);
  }

  console.log('combat summary', await p.evaluate(() => {
    const e=window.__depthCombatActive.getEngine();
    return JSON.stringify({state:e.matchStatus, remaining:e.player.weapons, shots:e.stats.shotsFired,
      hit:e.stats.shotsHit, survivors:e.enemies.filter(x=>x.hp>0).map(x=>[x.archetypeId,x.hp,x.state,x.depth])});
  }));
  await p.getByTestId('depth-combat-result-overlay').waitFor({ state: 'visible', timeout: 5000 });
  const text = await p.getByTestId('depth-combat-result-overlay').innerText();
  assert.match(text, /CLEAR|肃清/, `expected victory overlay, got: ${text}`);
}

async function waitForCombatEngine(p) {
  for (let i = 0; i < 80; i += 1) {
    if (await p.evaluate(() => Boolean(window.__depthCombatActive?.getEngine()))) return;
    await settle(p, 50);
  }
  throw new Error('combat engine never became available');
}

async function evacuateCurrentCombat(p) {
  const result = await p.evaluate(() => {
    const hook = window.__depthCombatActive;
    const engine = hook.getEngine();
    const snapshot = {
      hp: engine.player.hp,
      knife: engine.player.knifeDurability,
      ammo: {
        pistol: { ...engine.player.weapons.pistol },
        shotgun: { ...engine.player.weapons.shotgun },
      },
    };
    engine.pressTurn180();
    engine.setRetreatHeld(true);
    for (let i = 0; i < 260 && engine.matchStatus === 'PLAYING'; i += 1) hook.step(0.05);
    engine.setRetreatHeld(false);
    return { ...snapshot, status: engine.matchStatus };
  });
  assert.equal(result.status, 'EVACUATED', 'cover route must evacuate');
  const overlay = p.getByTestId('depth-combat-result-overlay');
  await overlay.waitFor({ state: 'visible', timeout: 5000 });
  assert.match(await overlay.innerText(), /EVACUATED|撤离/);
  await p.getByTestId('depth-combat-confirm-btn').click();
  await p.getByTestId('depth-combat-modal').waitFor({ state: 'hidden', timeout: 5000 });
  await drainBeatsIfAny(p);
  return result;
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
  await p.getByTestId('depth-combat-modal').waitFor({ state: 'visible', timeout: 5000 });
  await waitForCombatEngine(p);

  const v2 = await p.evaluate(() => {
    const engine = window.__depthCombatActive?.getEngine();
    if (!engine) return null;
    return {
      aimView: Boolean(engine.aimView),
      collisionFrames: engine.collisionCatalog?.frames?.length ?? 0,
      covers: engine.covers.length,
      sceneState: engine.sceneState,
      hidden: engine.hidden,
      hp: engine.player.hp,
      knife: engine.player.knifeDurability,
      magSize: engine.getActiveWeaponSpec().magSize,
    };
  });
  assert.ok(v2, 'enc_power modal must expose an engine');
  assert.equal(v2.aimView, true, 'v2 encounter must enable over-shoulder aim');
  assert.ok(v2.collisionFrames >= 5, `v2 encounter must load frame collision data, got ${v2.collisionFrames}`);
  assert.ok(v2.covers >= 1, 'enc_power must start with cover');
  assert.equal(v2.sceneState, 'COMBAT_LOCK');
  assert.equal(v2.hidden, true, 'player must hide behind cover before aiming');
  await saveShot(p, 'lr_power_cover.png');

  await p.keyboard.press('KeyR');
  const reload = await p.evaluate(() => {
    const hook = window.__depthCombatActive;
    const engine = hook.getEngine();
    const before = { mag: engine.player.weapons.pistol.mag, reserve: engine.player.weapons.pistol.reserve };
    const wasReloading = engine.player.state === 'RELOADING';
    const hiddenDuringReload = engine.hidden;
    for (let i = 0; i < 60 && engine.player.state === 'RELOADING'; i += 1) hook.step(0.05);
    return {
      wasReloading,
      hiddenDuringReload,
      hiddenAfter: engine.hidden,
      state: engine.player.state,
      before,
      after: { mag: engine.player.weapons.pistol.mag, reserve: engine.player.weapons.pistol.reserve },
      magSize: engine.getActiveWeaponSpec().magSize,
    };
  });
  assert.equal(reload.wasReloading, true, 'R must start a reload behind cover');
  assert.equal(reload.hiddenDuringReload, true, 'player must stay hidden while reloading in cover');
  assert.equal(reload.hiddenAfter, true, 'player must stay hidden after reload completes');
  const loaded = Math.min(reload.magSize - reload.before.mag, reload.before.reserve);
  assert.ok(loaded > 0, 'expected spare ammo before reload');
  assert.equal(reload.after.mag, reload.before.mag + loaded);
  assert.equal(reload.after.reserve, reload.before.reserve - loaded);
  await saveShot(p, 'lr_power_reload.png');

  const evac = await evacuateCurrentCombat(p);
  const afterEvac = await readState(p);
  const evacCombat = afterEvac.moduleState?.['depth-combat'];
  const evacSnap = evacCombat?.encounters?.enc_power;
  assert.notEqual(getFlag(afterEvac, 'maze.secured'), true, 'evacuation must not mark the power room secured');
  assert.ok(evacSnap && Array.isArray(evacSnap.remainingEnemies) && evacSnap.remainingEnemies.length === 1);
  assert.equal(evacSnap.cleared, false);
  assert.equal(getFlag(afterEvac, 'status.hp'), Math.max(0, Math.round(evac.hp)));
  assert.equal(evacCombat.knifeDurability, Math.max(0, Math.round(evac.knife)));
  assert.deepEqual(evacCombat.ammo, evac.ammo);
  await saveShot(p, 'lr_power_evac.png');

  await clickHotspot(p, 'lr_lockbox');
  await p.getByTestId('narrative-choice-0').waitFor({ state: 'visible', timeout: 5000 });
  await p.getByTestId('narrative-choice-0').click();
  await p.getByTestId('depth-combat-modal').waitFor({ state: 'visible', timeout: 5000 });
  await waitForCombatEngine(p);
  const resumed = await p.evaluate(() => {
    const engine = window.__depthCombatActive.getEngine();
    return {
      aimView: Boolean(engine.aimView),
      enemyHp: engine.enemies[0]?.hp ?? null,
      remaining: engine.enemies.length,
    };
  });
  assert.equal(resumed.aimView, true);
  assert.equal(resumed.remaining, 1);
  assert.equal(resumed.enemyHp, evacSnap.remainingEnemies[0].hp, 're-entry must restore persisted enemy hp');

  await resolveCombatVictory(p, 'lr_lockbox');
  await saveShot(p, 'lr_power_win.png');
  await p.getByTestId('depth-combat-confirm-btn').click();
  await p.getByTestId('depth-combat-modal').waitFor({ state: 'hidden', timeout: 5000 });
  await drainBeatsIfAny(p);
  const afterWin = await readState(p);
  assert.equal(getFlag(afterWin, 'maze.secured'), true, 'victory must mark the power room secured');
  assert.equal(afterWin.moduleState?.['depth-combat']?.encounters?.enc_power?.cleared, true);
  return {
    hpBefore: v2.hp,
    hpAfterEvac: evac.hp,
    hpAfterWin: getFlag(afterWin, 'status.hp'),
    reload: { before: reload.before, after: reload.after },
  };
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
  await saveShot(p, 'lr_01_grid_case.png');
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
  await p.getByTestId('depth-combat-modal').waitFor({ state: 'visible', timeout: 5000 });
  const classicEntry = await p.evaluate(() => {
    const engine = window.__depthCombatActive?.getEngine();
    return engine ? { aimView: Boolean(engine.aimView), catalog: Boolean(engine.collisionCatalog) } : null;
  });
  assert.deepEqual(classicEntry, { aimView: false, catalog: false }, 'classic encounters must stay off the v2 path');
  if (noWebgl) {
    assert.equal(await p.getByTestId('depth-combat-3d').count(), 0, 'WebGL fallback must stay in 2D mode');
  }

  // 2b. Verify RAIL_MOVE intro phase and advance to COMBAT_LOCK
  const railPhaseSeen = await p.evaluate(() => {
    const hook = window.__depthCombatActive;
    const eng = hook.getEngine();
    const wasRail = eng.sceneState === 'RAIL_MOVE';
    for (let i = 0; i < 80 && eng.sceneState === 'RAIL_MOVE'; i += 1) {
      hook.step(0.05);
    }
    return { wasRail, nowState: eng.sceneState };
  });
  assert.equal(railPhaseSeen.wasRail, true, 'expected enc_entry_guard to start in RAIL_MOVE');
  assert.equal(railPhaseSeen.nowState, 'COMBAT_LOCK', 'expected transition to COMBAT_LOCK');

  const coverResult = await p.evaluate(() => {
    const hook = window.__depthCombatActive;
    const eng = hook.getEngine();
    const hp = eng.player.hp;
    for (let i=0; i<65 && eng.coverAt(0)?.hp === 90; i++) hook.step(.05);
    return { before:hp, after:eng.player.hp, cover:eng.coverAt(0)?.hp, hidden:eng.hidden };
  });
  assert.equal(coverResult.before, coverResult.after);
  assert.ok(coverResult.hidden && coverResult.cover === 72, JSON.stringify(coverResult));
  await saveShot(p, 'lr_block.png');
  // 3. Fire real DOM pointer aim+shot at enemy, then evacuate via Q+W (persisting partial HP)
  const tgt = await getCombatCanvasTarget(p, 0, 'TORSO');
  assert.ok(tgt, 'expected target in enc_entry_guard');
  await p.mouse.move(tgt.x, tgt.y);
  await p.mouse.down({ button: 'right' });
  assert.ok(await p.evaluate(() => window.__depthCombatActive.getEngine().input.aimHeld));
  await saveShot(p, 'lr_shoulder.png');
  await p.evaluate(() => {
    const hook = window.__depthCombatActive;
    for (let i = 0; i < 14; i += 1) hook.step(0.05);
  });
  // The enemy advances during the focus hold and screenshot. Track its current torso.
  const tracked = await getCombatCanvasTarget(p, 0, 'TORSO');
  assert.ok(tracked);
  await p.mouse.click(tracked.x, tracked.y, { button: 'left' });
  await p.mouse.move(1, 1);
  await p.mouse.up({ button: 'right' });
  assert.equal(await p.evaluate(() => window.__depthCombatActive.getEngine().input.aimHeld), false);
  await p.keyboard.down('KeyD');
  await p.keyboard.press('Space');
  await p.keyboard.up('KeyD');
  await p.evaluate(() => {
    const hook = window.__depthCombatActive;
    for (let i = 0; i < 11; i++) hook.step(.05);
  });
  const side = await p.evaluate(() => {
    const e = window.__depthCombatActive.getEngine();
    return [e.x, e.player.facing];
  });
  assert.ok(side[0] > 1.7 && side[1] === 'FRONT');
  await saveShot(p, 'lr_side.png');

  const afterHitHp = await p.evaluate(() => window.__depthCombatActive.getEngine().enemies[0].hp);
  assert.ok(afterHitHp < tgt.maxHp, `expected enemy 0 HP < ${tgt.maxHp}, got ${afterHitHp}`);

  await p.evaluate(() => {
    const hook = window.__depthCombatActive;
    for (let i = 0; i < 10; i += 1) hook.step(0.05);
  });
  // Return to the central barrier before the first axe reaches it.
  await p.keyboard.down('KeyA');
  await p.evaluate(() => {
    const hook = window.__depthCombatActive;
    for (let i=0; i<18 && hook.getEngine().x > .06; i++) hook.step(.05);
  });
  await p.keyboard.up('KeyA');
  await p.keyboard.press('KeyQ');
  await p.keyboard.down('KeyW');
  await p.evaluate(() => {
    const hook = window.__depthCombatActive;
    for (let i = 0; i < 190 && hook.getEngine().matchStatus === "PLAYING"; i += 1) hook.step(0.05);
  });
  await p.keyboard.up('KeyW');

  await p.getByTestId('depth-combat-result-overlay').waitFor({ state: 'visible', timeout: 5000 });
  const evacOverlay = await p.getByTestId('depth-combat-result-overlay').innerText();
  assert.match(evacOverlay, /EVACUATED|撤离/, `expected evacuated overlay, got ${evacOverlay}`);
  await saveShot(p, 'lr_02_combat_evac.png');
  await p.getByTestId('depth-combat-confirm-btn').click();
  await p.getByTestId('depth-combat-modal').waitFor({ state: 'hidden', timeout: 5000 });
  await drainBeatsIfAny(p);

  const evacState = await readState(p);
  const persistedSnap = evacState.moduleState?.['depth-combat']?.encounters?.enc_entry_guard?.remainingEnemies;
  assert.ok(Array.isArray(persistedSnap) && persistedSnap[0].hp === afterHitHp, 'evacuate snapshot HP persisted');

  // 4. Re-engage entry guard, verify persisted partial HP carried over, win & check hazard badges
  await clickHotspot(p, 'lr_spot_entry_guard');
  await p.getByTestId('depth-combat-modal').waitFor({ state: 'visible', timeout: 5000 });
  const resumedHp = await p.evaluate(() => window.__depthCombatActive.getEngine().enemies[0].hp);
  assert.equal(resumedHp, afterHitHp, 'resumed combat must load persisted partial HP');

  await resolveCombatVictory(p,'lr_spot_entry_guard');
  await saveShot(p, 'lr_03_combat_win.png');
  await p.getByTestId('depth-combat-confirm-btn').click();
  await p.getByTestId('depth-combat-modal').waitFor({ state: 'hidden', timeout: 5000 });
  await drainBeatsIfAny(p);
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

  // Pick laser_sight, rotate 270 deg (KeyR x3) so ☆ points UP into sls_pistol at (0,1), then place at (0, 2)
  await p.getByTestId('grid-case-tray-laser_sight').locator('button').first().click();
  await p.keyboard.press('KeyR');
  await p.keyboard.press('KeyR');
  await p.keyboard.press('KeyR');
  await clickCaseCell(p, 0, 2);

  // Craft mixed_herb and place at (1, 3) in the first expansion strip
  await p.getByTestId('grid-case-craft-craft_mixed_herb').click();
  await clickCaseCell(p, 1, 3);

  const modsText = await p.locator('.grid-case-mods').innerText();
  assert.match(modsText, /缩圈 ×0\.70/, `expected laser_sight adjacency bonus, got: ${modsText}`);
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
  await saveShot(p, 'lr_04_case_mods.png');
  await p.getByTestId('grid-case-close').click();
  await p.getByTestId('grid-case-modal').waitFor({ state: 'hidden', timeout: 5000 });

  while (!route.includes('gate')) await nextRoom();
  assert.equal(route.length, 5);
  console.log('West wing:',route.join(' -> '));
  await clickHotspot(p, 'lr_spot_gate_office_combat');
  await resolveCombatVictory(p,'lr_spot_gate_office_combat');
  await p.getByTestId('depth-combat-confirm-btn').click();
  await p.getByTestId('depth-combat-modal').waitFor({ state: 'hidden', timeout: 5000 });
  await drainBeatsIfAny(p);

  await travelTo(p, 'office');
  await clickHotspot(p, 'lr_spot_office_record');
  await clickHotspot(p, 'lr_spot_office_spade');

  await clickHotspot(p, 'lr_exit_office_gate');
  await travelTo(p, 'gate');
  await clickHotspot(p, 'lr_exit_gate_maint');
  await p.getByTestId('iso-hazard-badge-r_gate_maint').waitFor({ state: 'visible', timeout: 5000 });
  await saveShot(p, 'lr_05_map_fork.png');

  // 7. Defeat store brute -> Store (106 locker) -> Darkroom (develop film) -> Hall -> Save/Reload -> Extract
  await clickHotspot(p, 'lr_spot_gate_store_combat');
  await resolveCombatVictory(p,'lr_spot_gate_store_combat');
  await p.getByTestId('depth-combat-confirm-btn').click();
  await p.getByTestId('depth-combat-modal').waitFor({ state: 'hidden', timeout: 5000 });
  await drainBeatsIfAny(p);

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

  // 8. Pilot v2 encounter: enc_power in an isolated fresh session (victory + cover reload/evac routes)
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
  console.log(`[rpd-last-roll ${mode}] PASS: full loop, evacuate snapshot, grid-case mods & craft, save/load, photo extract, and enc_power v2 routes verified (0 errors)`);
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
