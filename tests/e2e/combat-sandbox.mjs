import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { virtualMouse, fireMouse } from './corridor-controls.mjs';
import { exerciseDrillRestarts, exerciseInputPauses } from './sandbox-controls.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const production = process.argv.includes('--production');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

function startStaticServer(dir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0];
      const rel = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
      const full = path.join(dir, rel);
      if (!full.startsWith(dir) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.statusCode = 404;
        res.end('Not Found');
        return;
      }
      res.setHeader('Content-Type', MIME[path.extname(full)] || 'application/octet-stream');
      fs.createReadStream(full).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ url: `http://127.0.0.1:${addr.port}`, close: () => server.close() });
    });
  });
}

function startDevServer() {
  return new Promise((resolve, reject) => {
    const port = 5198;
    const child = spawn(
      process.execPath,
      [path.join(root, 'node_modules/vite/bin/vite.js'), '--config', 'apps/combat-sandbox/vite.config.ts',
        '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
      { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let out = '';
    const onData = (chunk) => {
      out += chunk.toString();
      if (out.includes(`:${port}`)) {
        resolve({
          url: `http://127.0.0.1:${port}`,
          close: () => child.kill(),
        });
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => reject(new Error(`dev server exited early (${code}): ${out}`)));
  });
}

async function equip(page, weapons, ammo = {}, distance = 1.8, knife = 60) {
  await page.evaluate(() => window.__fpsVirtualLock?.exit());
  if (!(await page.getByTestId('sandbox-drawer').isVisible())) await page.getByTestId('btn-toggle-drawer').click();
  await page.getByTestId('tab-json').click();
  const area = page.locator('.cs-json-area');
  const scenario = JSON.parse(await area.inputValue());
  // Keep a single target alive for the whole loadout without changing retail presets.
  scenario.enemies = [{ specId: 'infected', source: 'classic', distance, hpMult: 10,
    speedMult: distance > 2 ? .1 : 1 }];
  scenario.loadout = {
    weapons: weapons.map(id => ({ id })), knife, attachments: [], ammo, consumables: {},
    fieldEquipment: false, hp: 100, maxHp: 100,
  };
  await area.fill(JSON.stringify(scenario));
  await page.getByRole('button', { name: '应用 JSON' }).click();
  await page.getByTestId('btn-apply-and-fight').click();
  await page.waitForFunction(() => !!window.__fpsVirtualLock.element);
  await page.evaluate(() => window.advanceTime(17));
}

async function exerciseWeapons(page) {
  const state = () => page.evaluate(() => window.__combatSandboxDebug().combat);
  const step = ms => page.evaluate(n => window.advanceTime(n), ms);
  const aim = async () => {
    await page.mouse.down({ button: 'right' });
    await step(550);
    const c = await state();
    assert.ok(c.reticle, c.activeWeaponId + ' cannot aim');
  };
  const lower = () => page.mouse.up({ button: 'right' });
  const choose = async (ids, index) => {
    await page.keyboard.press(String(index + 1));
    const c = await state();
    assert.equal(c.activeWeaponId, ids[index], JSON.stringify({ wanted: ids[index], active: c.activeWeaponId,
      grabbed: c.grabbed, outcome: c.outcome, hp: c.hp }));
  };
  const melee = ['simple_knife', 'hand_axe', 'steel_pipe'];
  await equip(page, melee, {}, 6);
  for (const i of melee.keys()) {
    await choose(melee, i);
    await page.mouse.down({ button: 'right' });
    await step(300);
    assert.ok((await state()).meleeCharge?.ready, melee[i]);
    await lower();
    assert.ok((await state()).recoveringMelee, melee[i]);
    await step(900);
  }
  const guns = ['sls_pistol', 'm870_shotgun', 'vector_smg', 'm24_sniper', 'm14_dmr', 'm79_launcher'];
  await equip(page, guns, { pistol_round: 60, shell_round: 10, heavy_round: 30 }, 10);
  for (const i of guns.keys()) {
    await choose(guns, i);
    await aim();
    const before = await state();
    await fireMouse(page);
    const after = await state();
    assert.equal(after.ammo.mag, before.ammo.mag - 1, guns[i]);
    assert.equal(after.stats.shotsFired, before.stats.shotsFired + 1, guns[i]);
    assert.equal(after.cycleRemaining > 0, [1, 3].includes(i), guns[i]);
    await lower();
    await step(900);
  }
  await equip(page, ['bow', 'crossbow'], { arrow: 3, bolt: 3 }, 8);
  await aim();
  await page.mouse.down();
  await step(350);
  assert.ok((await state()).draw > 0);
  await lower();
  await page.mouse.up();
  assert.equal((await state()).stats.shotsFired, 0);
  await aim();
  await page.mouse.down();
  await step(300);
  await page.mouse.up();
  assert.equal((await state()).stats.shotsFired, 1);
  await lower();
  await page.keyboard.press('2');
  await aim();
  await fireMouse(page);
  await lower();
  assert.equal((await state()).ammo.mag, 0);
  await page.keyboard.press('r');
  await step(300);
  assert.ok((await state()).reloading);
  await page.keyboard.press('Space');
  assert.equal((await state()).reloading, false);
  assert.equal((await state()).ammo.mag, 0);
  await page.keyboard.press('r');
  await step(1900);
  assert.equal((await state()).ammo.mag, 1);

  const energy = ['x09_railgun', 'tesla_projector', 'helios_laser', 'frost_prism'];
  await equip(page, energy, {}, 8);
  for (const i of energy.keys()) {
    await choose(energy, i);
    await aim();
    const before = await state();
    await page.mouse.down();
    await step(350);
    const held = await state();
    if (i < 2) {
      assert.ok(held.railCharge >= .25 && held.heat === 0, energy[i]);
      await page.mouse.up();
      await step(34);
      const fired = await state();
      assert.ok(fired.heat > 0 && fired.railCharge === 0);
      assert.equal(fired.stats.shotsFired, before.stats.shotsFired + 1);
      await page.keyboard.press('r');
    } else {
      assert.ok(held.beamActive, energy[i]);
      assert.ok(i === 2 ? held.heat > 0 : held.mana < before.mana);
      await page.mouse.up();
      await step(34);
      assert.equal((await state()).beamActive, false);
    }
    await lower();
    await step(1200);
  }

  const magic = ['astral_wand', 'fire_tome', 'storm_staff', 'void_lance'];
  await equip(page, magic, {}, 8);
  for (const i of magic.keys()) {
    await choose(magic, i);
    await aim();
    const before = await state();
    await fireMouse(page);
    const after = await state();
    assert.equal(before.mana - after.mana, [14, 20, 22, 30][i], magic[i]);
    if (i < 2) assert.ok(after.projectiles > 0, magic[i]);
    else assert.equal(after.stats.shotsFired, before.stats.shotsFired + 1, magic[i]);
    await lower();
    await step(1100);
  }
}

async function run() {
  const srv = production
    ? await startStaticServer(path.join(root, 'dist'))
    : process.argv.includes('--reuse-dev')
      ? { url: 'http://127.0.0.1:5178', close() {} }
      : await startDevServer();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  try {
    // 1. Direct entry into standalone combat stage (no title screen / extraction clutter)
    await page.goto(srv.url, { waitUntil: 'networkidle' });
    await virtualMouse(page);
    await page.getByTestId('run-combat').waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForFunction(() => window.__combatSandboxDebug?.().assetsReady === true, null, {
      timeout: 10000,
    });

    const initial = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    assert.equal(initial.appMode, 'sandbox');
    assert.equal(initial.scenarioId, 'p2r_opening');
    assert.equal(initial.restrainedTorsoPush, true);
    assert.equal(initial.combat.enemies.length, 2);
    const snapshot = () => page.evaluate(() => window.__combatSandboxDebug());
    const scenarios = await page.getByTestId('scenario-select').locator('option').evaluateAll(
      options => options.map(option => option.value));
    assert.ok(scenarios.length >= 7);
    for (const id of scenarios) {
      await page.getByTestId('scenario-select').selectOption(id);
      const preset = await snapshot();
      assert.equal(preset.scenarioId, id);
      assert.ok(preset.combat.enemies.length > 0);
      assert.deepEqual(preset.unplacedWarnings, []);
    }

    // 2. Open config drawer (F2), switch to firearms preset, add laser_sight mod, verify activeModLinks
    await page.getByTestId('btn-toggle-drawer').click();
    await page.getByTestId('sandbox-drawer').waitFor({ state: 'visible' });
    await page.getByTestId('scenario-select').selectOption('firearms_parts');
    await page.waitForFunction(
      () => window.__combatSandboxDebug?.().scenarioId === 'firearms_parts',
      null,
      { timeout: 5000 },
    );
    const firearmsState = await page.evaluate(() => window.__combatSandboxDebug());
    assert.ok(firearmsState.activeModLinks.length >= 2, 'firearms_parts must activate star mod links');
    assert.equal(firearmsState.combat.hasLaser, true);

    // 3. Apply and fight with virtual mouse lock, ADS + fire, verify ammo drops & telemetry works
    await page.getByTestId('btn-apply-and-fight').click();
    await page.waitForFunction(() => !!window.__fpsVirtualLock?.element, null, {
      polling: 20,
      timeout: 5000,
    });
    await page.evaluate(() => window.advanceTime(200));
    await page.getByTestId('sandbox-telemetry').waitFor({ state: 'visible', timeout: 5000 });

    const beforeFire = await page.evaluate(() => window.__combatSandboxDebug().combat);
    const ammoBefore = beforeFire.ammo.mag;
    await page.mouse.down({ button: 'right' });
    await page.evaluate(() => window.advanceTime(400));
    await fireMouse(page);
    await page.evaluate(() => window.advanceTime(100));
    await page.mouse.up({ button: 'right' });

    const afterFire = await page.evaluate(() => window.__combatSandboxDebug().combat);
    assert.equal(afterFire.stats.shotsFired, 1, 'should fire exactly 1 shot after ADS');
    assert.equal(afterFire.ammo.mag, ammoBefore - 1, 'ammo should decrement by 1');
    await page.keyboard.press('F3');
    assert.equal((await snapshot()).telemetryOpen, false);
    await page.keyboard.press('F3');
    await page.keyboard.press('Tab');
    await page.getByTestId('btn-refill').click();
    assert.equal((await snapshot()).combat.ammo.mag, ammoBefore);
    await page.getByTestId('run-hud-style-comic_ink').click();
    await page.evaluate(() => window.advanceTime(50));
    assert.equal((await snapshot()).postFxActive, true);
    assert.equal((await snapshot()).combat.elapsedMs, afterFire.elapsedMs);
    await page.getByTestId('run-hud-style-realistic').click();
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => !!window.__fpsVirtualLock.element);
    await page.evaluate(() => window.__fpsVirtualLock.exit());
    await page.evaluate(() => window.advanceTime(100));
    assert.equal((await snapshot()).combat.elapsedMs, afterFire.elapsedMs);
    await page.getByTestId('capture-mouse').click({ force: true });
    await page.evaluate(() => window.advanceTime(50));
    assert.ok((await snapshot()).combat.elapsedMs > afterFire.elapsedMs);

    // 4. Same-seed instant restart (F4) restores full ammo & initial enemy state
    await page.keyboard.press('F4');
    await page.evaluate(() => window.advanceTime(100));
    const afterRestart = await page.evaluate(() => window.__combatSandboxDebug().combat);
    assert.equal(afterRestart.stats.shotsFired, 0);
    assert.equal(afterRestart.ammo.mag, ammoBefore);

    // 5. Switch to Melee Yard drill mode and verify 5-station yard works
    await page.evaluate(() => window.__fpsVirtualLock?.exit());
    await page.getByTestId('mode-drill').click();
    for (let i = 0; i < 9; i++) {
      await page.getByTestId('drill-select').selectOption(String(i));
      const drill = await snapshot();
      assert.equal(drill.drillMode, i);
      assert.ok(drill.combat.enemies.length > 0);
    }
    await page.getByTestId('drill-select').selectOption('9');
    await page.waitForFunction(
      () => Boolean(window.__combatSandboxDebug?.().combat?.movement?.yard),
      null,
      { timeout: 5000 },
    );
    const yardState = await page.evaluate(() => window.__combatSandboxDebug());
    assert.equal(yardState.appMode, 'drill');
    assert.equal(yardState.drillMode, 9);
    assert.ok(yardState.combat.movement.yard, 'MeleeYard HUD state should be active');

    // Empty board, real input bindings and the same virtual lock as gun practice.
    await page.goto(srv.url + '/?scenario=unarmed&seed=17', { waitUntil: 'networkidle' });
    await virtualMouse(page);
    await page.waitForFunction(() => window.__combatSandboxDebug?.().assetsReady);
    await page.getByTestId('capture-mouse').click({ force: true });
    await page.waitForFunction(() => !!window.__fpsVirtualLock.element);
    const combat = () => page.evaluate(() => window.__combatSandboxDebug().combat);
    assert.equal((await combat()).activeWeaponId, 'unarmed');
    assert.equal((await combat()).fists, true);
    await fireMouse(page);
    const punch = await combat();
    assert.equal(punch.fistHand, 1);
    assert.ok(punch.stamina < 100 && punch.recoveringMelee);
    await page.evaluate(() => window.advanceTime(560));
    await page.keyboard.press('v');
    assert.equal((await combat()).fistHand, -1);
    await page.keyboard.down('Space');
    assert.ok((await combat()).tactical.guardHeld);
    await page.keyboard.up('Space');
    await page.keyboard.press('F4');
    const reset = await combat();
    assert.equal(reset.knife, 0);
    assert.equal(reset.fistHand, undefined);
    assert.equal(reset.stamina, 100);

    // Use the enemy's actual tell and follow the two distinct F interactions.
    const advanceUntil = async (ready, description) => {
      for (let i = 0; i < 48; i++) {
        await page.evaluate(() => window.advanceTime(100));
        const state = await combat();
        if (ready(state)) return state;
      }
      assert.fail('Unarmed practice never reached ' + description);
    };
    await advanceUntil(c => c.enemies[0]?.chargeMs > 0 && !c.enemies[0].parryWindow, 'the first windup');
    await page.keyboard.down('Space');
    const blocked = await advanceUntil(c => c.stats.blocks === 1, 'an early unarmed block');
    await page.keyboard.up('Space');
    assert.equal(blocked.stats.parries, 0);
    assert.equal(reset.hp - blocked.hp, 6);

    await page.keyboard.press('F4');
    await advanceUntil(c => c.enemies[0]?.parryWindow, 'the first parry window');
    await page.keyboard.down('Space');
    const parried = await advanceUntil(c => c.stats.parries === 1 && c.enemies[0]?.executable, 'a counter kick');
    await page.keyboard.up('Space');
    assert.equal(parried.stats.blocks, 0);
    assert.equal(reset.hp - parried.hp, 2);
    await page.keyboard.press('f');
    assert.equal((await combat()).interaction?.kind, 'kick');
    await advanceUntil(c => !c.interaction, 'the end of the kick');
    await page.keyboard.down('w');
    const prone = await advanceUntil(c => c.enemies[0]?.proneFinishable, 'a prone target');
    await page.keyboard.up('w');
    assert.match(prone.movement.notice, /踩踏/);
    await page.keyboard.press('f');
    await page.evaluate(() => window.advanceTime(200));
    const stomp = await combat();
    assert.equal(stomp.interaction?.kind, 'finish');
    assert.equal(stomp.interaction.finishKind, 'stomp');
    assert.equal(stomp.enemies[0].hp, prone.enemies[0].hp, 'no damage before foot contact');
    const result = await advanceUntil(c => !c.interaction, 'the end of the stomp');
    assert.equal(result.stats.executions, prone.stats.executions + 1);
    assert.equal(result.stats.damageDealt - prone.stats.damageDealt, prone.enemies[0].hp);
    assert.equal(result.enemies.length, 0);
    assert.equal(result.knife, 0);
    await page.keyboard.press('F2');
    assert.ok(await page.getByTestId('sandbox-drawer').isVisible());
    assert.equal(await page.getByTestId('sandbox-report').isVisible(), false);
    await page.keyboard.press('F2');
    assert.ok(await page.getByTestId('sandbox-report').isVisible());
    await page.keyboard.press('F4'); // Dismiss the cleared-room report before changing gear.

    await equip(page, ['combat_knife'], {}, 1.8, 2);
    for (let n = 0; n < 20 && !(await combat()).meleeTargets.length; n++) {
      await page.evaluate(() => window.advanceTime(50));
    }
    assert.ok((await combat()).meleeTargets.length);
    await fireMouse(page);
    const last = await combat();
    assert.equal(last.knife, 0);
    assert.equal(last.swingContact, 'enemy');
    assert.equal(last.fists, false, 'last knife hit must still show the blade');
    await page.evaluate(() => window.advanceTime(450));
    assert.equal((await combat()).fists, true);

    await page.setViewportSize({ width: 960, height: 540 });
    await exerciseWeapons(page);
    await exerciseInputPauses(page, srv.url);
    await exerciseDrillRestarts(page, srv.url);
    assert.deepEqual(errors, [], `Console/page errors detected: ${errors.join('; ')}`);
    console.log('combat-sandbox e2e passed:', {
      production,
      weaponsChecked: 20,
      scenariosChecked: scenarios.length,
      drillsChecked: 10,
      activeModLinks: firearmsState.activeModLinks,
    });
  } finally {
    await browser.close();
    srv.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
