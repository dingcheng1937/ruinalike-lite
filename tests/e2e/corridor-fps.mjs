import { lockMouse, fireMouse, aimAt } from './corridor-controls.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { build, preview } from 'vite';
import yaml from 'js-yaml';
import { corridorFixture } from '../corridor-fixture.ts';
import { validateSingleGame } from '../../tools/validator/core.ts';

const root = path.resolve('tests/fixtures');
const id = 'fps-check-' + process.pid;
const dir = corridorFixture(root, id);
const output = path.resolve('artifacts/fps-browser');
let browser, server;
try {
  // Keep one enemy and one round per gun to isolate ammo, wounds and the new evidence.
  const file = path.join(dir, 'corridor-fps.yaml');
  const fps = yaml.load(fs.readFileSync(file, 'utf8'));
  const enc = fps.encounters.mixed;
  enc.waves[0].enemies.length = 1;
  enc.clueRules = [
    {
      when: { requireFile: 'report' },
      enemy: 'infected',
      effect: { kind: 'damage_mult', mult: 4 },
    },
  ];
  fs.writeFileSync(file, yaml.dump(fps));
  const validation = validateSingleGame(root, path.resolve('packages/modules'), id);
  assert.deepEqual([...validation.errors, ...validation.warnings], []);
  process.env.GAME = id;
  process.env.TEST_FIXTURE = '1';
  process.env.OUT_DIR = path.join(output, 'fixture-web');
  await build({ logLevel: 'error' });
  server = await preview({ logLevel: 'error', preview: { host: '127.0.0.1', port: 5198 } });
  browser = await chromium.launch({ args: ['--disable-webgl'] });
  const p = await browser.newPage({ viewport: { width: 1152, height: 720 } });
  const errors = [];
  p.on('pageerror', (err) => errors.push(err.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  p.setDefaultTimeout(7000);
  const click = (id) => p.getByTestId(id).click();
  const snap = (id) => p.screenshot({ path: path.join(output, id + '.png') });
  const enter = async () => {
    await click('iso-scene-pin-fight');
    await p.getByTestId('run-combat').waitFor();
    await p.waitForTimeout(350);
    await lockMouse(p);
  };
  const leave = async (ms) => {
    await p.keyboard.down('s');
    for (let i = 0; i < 40 && (await state()).movement.lines.side !== 'rear'; i++)
      await advance(100);
    assert.equal((await state()).movement.lines.side, 'rear');
    await advance(200);
    await snap(ms === 5000 ? 'retreat' : 'departure');
    for (let t = 0; t < ms; t += 100) {
      const c = await state();
      if (c.outcome) break;
      if (c.enemies.some(e => e.attack?.isGrab) && !c.tactical.crouching) await p.keyboard.press('e');
      await advance(100);
    }
    await p.keyboard.up('s');
    await p.getByTestId('run-combat').waitFor({ state: 'hidden' });
    return p.evaluate(() => window.__ruinalikeLite.getState());
  };
  const advance = (ms) => p.evaluate((ms) => window.advanceTime(ms), ms);
  const state = () => p.evaluate(() => window.__fpsRunDebug().combat);
  const fire = async () => {
    await p.mouse.down({ button: 'right' });
    await advance(500);
    for (let i = 0; i < 2; i++) {
      const target = await p.evaluate(() => {
        const c = window.__fpsRunDebug().combat;
        return c.partPoint(c.enemies[0].uid, c.firearm.model === 'm870' ? 'body' : 'head');
      });
      await aimAt(p, target);
      await advance(50);
    }
    await fireMouse(p);
    await p.mouse.up({ button: 'right' });
    await advance(120);
  };
  await p.goto(server.resolvedUrls.local[0]);
  await click('btn-start-game');
  await enter();
  await fire();
  const hurt = await state();
  assert.ok(hurt.enemies[0].hp > 0 && hurt.enemies[0].hp < 120);
  assert.equal(hurt.ammo.mag, 0);
  const ret = await leave(5000);
  assert.equal(ret.flags.result, 2);
  assert.equal(
    ret.moduleState['corridor-fps'].encounters.mixed.remaining[0].hp,
    hurt.enemies[0].hp,
  );
  await click('btn-open-save');
  await click('save-slot-slot-1');
  await click('save-modal-close');
  await p.reload();
  await click('btn-open-load');
  await click('load-slot-slot-1');
  await click('iso-scene-pin-read');
  await p.waitForFunction(() => window.__ruinalikeLite.getState().unlockedFiles.includes('report'));
  await snap('report');
  await enter();
  await p.getByTestId('fps-intel').waitFor();
  const resumed = await state();
  assert.equal(resumed.hp, ret.flags.status.hp);
  assert.equal(resumed.ammo.mag, 0);
  assert.equal(resumed.enemies[0].hp, hurt.enemies[0].hp);
  await p.keyboard.press('2');
  // Close to buckshot range before aiming so the spread fits the torso.
  await p.keyboard.down('w');
  for (let i = 0; i < 24 && (await state()).enemies[0].distance > 2.6; i++) await advance(50);
  await p.keyboard.up('w');
  await advance(150);
  await snap('rematch');
  await fire();
  const hit = await state();
  assert.equal(
    hit.enemies.length,
    0,
    JSON.stringify({ enemies: hit.enemies, ammo: hit.ammo, shot: hit.lastShot }),
  );
  const final = await leave(3000);
  assert.equal(final.flags.result, 1);
  assert.ok(final.moduleState['corridor-fps'].encounters.mixed.cleared);
  assert.equal(JSON.parse(await p.evaluate(() => window.render_game_to_text())).screen, 'playing');
  await snap('victory');
  assert.deepEqual(errors, []);
  console.log(
    'PASS production FPS',
    JSON.stringify({
      hp: resumed.hp,
      enemy: resumed.enemies[0].hp,
      ammo: resumed.ammo.mag,
      result: final.flags.result,
    }),
  );
} finally {
  await browser?.close();
  await server?.close();
  if (path.resolve(dir) === path.join(root, id) && fs.realpathSync(dir) === path.join(root, id))
    fs.rmSync(dir, { recursive: true, force: true });
}
