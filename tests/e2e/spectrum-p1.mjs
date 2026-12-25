// Run with pnpm dev:spectrum on port 5176. Drive the drills only through player inputs.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { fireMouse, lockMouse } from './corridor-controls.mjs';
import { checkCenterAim } from './spectrum-center-aim.mjs';

const out = 'artifacts/p1';
const origin = 'http://127.0.0.1:5176/';
const errors = [];
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ args: ['--disable-webgl'] });

async function newPage(width, height) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return page;
}

async function drill(query) {
  const page = await newPage(1100, 660);
  await page.goto(origin + query);
  await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady, null, { timeout: 15000 });
  const read = (ms = 0) =>
    page.evaluate((t) => {
      if (t) window.advanceTime(t);
      return JSON.parse(window.render_game_to_text());
    }, ms);
  const start = await read(1000 / 60);
  assert.equal(start.seed, 42);
  assert.equal(start.combat.movement.lines.roomId, 'wide_hall');
  await lockMouse(page);
  return { page, read };
}

async function checkGun(drillName) {
  const { page, read } = await drill('?drill=' + drillName + '&room=wide_hall');
  try {
    const keys = page.keyboard;
    await page.mouse.down({ button: 'right' });
    const aim = (await read(700)).combat;
    assert.deepEqual(aim.reticle, { x: 550, y: 330 });
    await fireMouse(page);
    const shot = (await read(80)).combat;
    assert.equal(shot.stats.shotsFired, 1);
    assert.equal(shot.ammo.mag, aim.ammo.mag - 1);
    await keys.press('r');
    const reload = (await read(140)).combat;
    assert.equal(reload.reloading, shot.ammo.reserve > 0);
    await keys.down('Space');
    const guard = (await read(120)).combat;
    assert.ok(guard.tactical.guardHeld && !guard.reloading);
    assert.deepEqual(guard.ammo, shot.ammo);
    await keys.up('Space');
    await page.mouse.up({ button: 'right' });
    if (drillName === 'parts') {
      assert.ok(reload.reloading);
      await keys.press('r');
      const loaded = (await read(1900)).combat;
      assert.equal(loaded.ammo.mag, aim.ammo.mag);
      assert.equal(loaded.ammo.reserve, aim.ammo.reserve - 1);
    } else {
      await keys.down('d');
      await keys.down('Shift');
      const dash = (await read(100)).combat;
      await keys.up('Shift');
      await keys.up('d');
      assert.equal(dash.movement.position.lastDodge, 'KeyD');
      for (const n of [2, 3, 4, 1]) {
        await keys.press(String(n));
        const current = (await read(100)).combat;
        assert.equal(current.activeWeaponId, aim.slots[n - 1]);
        if (n === 1) assert.deepEqual(current.ammo, shot.ammo);
      }
    }
    console.log(drillName, aim.ammo, 'OK');
  } finally {
    await page.close();
  }
}

// A single opening changes. All scripts keep moving forward and use the
// same 450 ms cadence except 'paced', which waits for recovery. Sample every 50 ms.
async function compare(slot, opening) {
  const { page, read } = await drill('?drill=squad&kit=melee&room=wide_hall');
  try {
    await page.keyboard.press(String(slot));
    let c = (await read()).combat;
    const weapon = c.activeWeaponId;
    assert.equal(weapon, ['hand_axe', 'steel_pipe', 'combat_knife'][slot - 1]);
    assert.equal(c.enemies.length, 3);
    const startKnife = c.knife;
    const paced = opening === 'paced';
    let nextLight = opening === 'light' || paced ? 450 : Infinity;
    let guarding = false;
    let firstKill = null;
    let openingHP;
    let low = c.stamina;
    let ms = 0;
    await page.keyboard.down('w');
    if (opening === 'heavy') await page.mouse.down({ button: 'right' });
    if (opening === 'block') {
      await page.keyboard.down('Space');
      guarding = true;
    }
    while (ms < 10000 && c.enemies.length && !c.outcome) {
      if (opening === 'heavy' && ms === 850) {
        assert.equal(c.meleeCharge?.power, 1);
        await page.mouse.up({ button: 'right' });
        nextLight = ms + 700;
      }
      if (opening === 'guard' || opening === 'block') {
        if (!guarding && nextLight === Infinity && c.enemies.some((e) => e.aiState === 'lunge')) {
          await page.keyboard.down('Space');
          guarding = true;
        } else if (guarding && (c.stats.parries || c.stats.blocks || c.stats.damageTaken)) {
          await page.keyboard.up('Space');
          guarding = false;
          nextLight = ms;
        }
      }
      if (c.grabbed) await page.keyboard.press('f');
      else if (ms >= nextLight && (!paced || !c.recoveringMelee)) {
        await page.keyboard.press('v');
        nextLight = paced ? ms : ms + 450;
      }
      c = (await read(50)).combat;
      ms += 50;
      if (ms === 1000) openingHP = c.enemies.map((e) => e.hp);
      if (c.enemies.length < 3) firstKill ??= ms;
      low = Math.min(low, c.stamina);
      if (slot === 1 && opening === 'heavy' && ms === 800)
        await page.screenshot({ path: out + '/charge.png' });
    }
    if (opening === 'guard') assert.ok(c.stats.parries > 0, 'Missed first parry: ' + weapon);
    if (opening === 'block') assert.ok(c.stats.blocks > 0, 'Missed first block: ' + weapon);
    return {
      weapon,
      opening,
      ms,
      firstKill,
      openingHP,
      left: c.enemies.length,
      hp: c.hp,
      wear: startKnife - c.knife,
      minStamina: Math.round(low),
      parries: c.stats.parries,
      blocks: c.stats.blocks,
      remainingHP: c.enemies.reduce((sum, e) => sum + e.hp, 0),
    };
  } finally {
    await page.close();
  }
}

try {
  await checkGun('firearms');
  await checkGun('parts');
  const controls = await newPage(1280, 720);
  await checkCenterAim(controls, origin);
  await controls.close();
  console.log('Center aim OK');
  const rows = [];
  for (const slot of [1, 2, 3]) {
    for (const opening of ['light', 'heavy', 'guard', 'block', 'paced']) {
      const row = await compare(slot, opening);
      rows.push(row);
      console.log(JSON.stringify(row));
    }
  }
  assert.deepEqual(errors, []);
  await writeFile(out + '/openings.json', JSON.stringify(rows, null, 2));
} finally {
  await browser.close();
}
