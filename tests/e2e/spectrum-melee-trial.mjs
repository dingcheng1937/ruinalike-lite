import assert from 'node:assert/strict';
import { aimAt, fireMouse, lockMouse, turnMouse } from './corridor-controls.mjs';

// Only advance the shared arena clock and send player inputs. In particular,
// never spawn an enemy at the sight, write stamina or bypass a weapon switch.
export async function exerciseMeleeTrial(page, { open, ready, step }) {
  const previousSize = page.viewportSize();
  const right = { button: 'right' };
  const press = key => page.keyboard.press(key);
  const frame = async (ms = 16) => (await step(ms)).combat;
  const fresh = async query => {
    if (query) {
      await open('?' + query);
      await ready();
      await frame();
      await lockMouse(page);
    } else await press('t');
    const c = await frame();
    assert.equal(c.meleeTrial, true);
    return c;
  };
  const walk = async (key, ms) => {
    await page.keyboard.down(key);
    const c = await frame(ms);
    await page.keyboard.up(key);
    return c;
  };
  const focus = async (uid, part, times = 3) => {
    let result;
    for (let i = 0; i < times; i++) {
      const point = await page.evaluate(([id, name]) => window.__fpsRunDebug().combat.partPoint(id, name), [uid, part]);
      assert.ok(point);
      await aimAt(page, point);
      result = await frame();
    }
    return result;
  };
  const fire = async () => {
    await fireMouse(page);
    return frame();
  };

  await page.setViewportSize({ width: 960, height: 540 });
  let c = await fresh('drill=duel');
  assert.deepEqual(c.slots, ['simple_knife', 'steel_pipe', 'hand_axe', 'sls_pistol', 'crossbow', 'bow']);
  assert.deepEqual(c.meleeTargets, []);
  assert.equal(c.knife, 36);
  assert.match(await page.getByTestId('trial-belt').innerText(), /匕首/);
  c = await fire();
  assert.equal(c.swingContact, 'miss');
  assert.equal(c.trauma, 0);
  assert.deepEqual(c.wounds, []);
  assert.equal(c.knife, 36);

  for (const [part, heavy, reduced] of [['head', false, false], ['body', false, true], ['legs', true, false]]) {
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    await fresh();
    if (heavy) await page.mouse.down(right);
    const foe = (await walk('w', 950)).enemies[0];
    c = await focus(foe.uid, part);
    assert.equal(c.meleePart, part);
    assert.deepEqual(c.meleeTargets, [foe.uid]);
    if (heavy) await page.mouse.up(right);
    else await fireMouse(page);
    c = await frame();
    assert.equal(c.enemies[0].recentHitPart, part);
    assert.deepEqual(c.wounds, [foe.uid]);
    assert.equal(c.knife, heavy ? 32 : 34);
    assert.equal(c.enemies[0].hp, heavy ? 70 : 106);
    assert.equal(c.meleeStopMs > 0, !reduced);
    assert.equal(c.trauma > 0, !reduced);
    assert.equal((await frame(300)).wounds.length, 0);
  }

  await fresh();
  await walk('w', 945);
  await walk('a', 1150);
  await turnMouse(page, 0, 180);
  c = await frame();
  assert.deepEqual(c.meleeObstacles, ['box:0']);
  assert.deepEqual(c.meleeTargets, []);
  c = await fire();
  assert.equal(c.swingContact, 'solid');
  assert.deepEqual(c.fragments, ['wood']);
  assert.deepEqual(c.wounds, []);
  assert.equal(c.enemies[0].hp, 120);
  await fresh();
  await walk('a', 1980);
  await turnMouse(page, -750);
  assert.deepEqual((await frame()).meleeObstacles, ['left']);
  c = await fire();
  assert.deepEqual(c.fragments, ['wall']);
  assert.deepEqual(c.wounds, []);

  // V cancels a charge and toggles the same slot. Neither direction swings.
  await fresh();
  await page.mouse.down(right);
  assert.ok((await frame(240)).meleeCharge);
  await press('v');
  await page.mouse.up(right);
  c = await frame();
  assert.ok(c.holstered && c.fists && !c.meleeCharge && !c.fistHand);
  await press('v');
  c = await frame();
  assert.ok(!c.holstered && !c.fists && !c.meleeCharge && !c.knifeSlashTimer);
  assert.equal(c.activeWeaponId, 'simple_knife');
  assert.equal(c.stamina, 100);
  assert.equal(c.knife, 36);
  await press('v');
  assert.equal((await fire()).fistHand, 1);
  await press('1');
  c = await fire();
  assert.ok(c.recoveringMelee && !c.holstered);
  assert.equal(c.activeWeaponId, 'simple_knife');
  assert.equal(Math.floor(c.stamina), 88);

  await fresh();
  await press('4');
  await page.mouse.down(right);
  await frame(500);
  c = await fire();
  await page.mouse.up(right);
  const ammo = c.ammo;
  assert.equal(ammo.mag, 9);
  await press('r');
  assert.ok((await frame(130)).reloading);
  await press('v');
  c = await frame();
  assert.ok(!c.reloading && c.holstered && c.fireCooldown > 0);
  await press('4');
  assert.deepEqual((await frame()).ammo, ammo);
  await press('6');
  await page.mouse.down(right);
  await frame(490);
  await page.mouse.down();
  const drawing = await frame(180);
  assert.ok(drawing.draw > 0);
  await press('v');
  await page.mouse.up();
  await page.mouse.up(right);
  await press('6');
  c = await frame();
  assert.equal(c.draw, 0);
  assert.equal(c.stats.shotsFired, 1);
  assert.deepEqual(c.ammo, drawing.ammo);
  assert.equal(c.durability, drawing.durability);

  // Spend the axe's stamina away from the opponent, keep guard available,
  // then wait for a full return to the ready grip.
  await fresh();
  await press('3');
  await turnMouse(page, 650, -130);
  for (let i = 0; i < 2; i++) {
    await page.mouse.down(right);
    assert.ok((await frame(1100)).meleeCharge?.ready);
    await page.mouse.up(right);
    await frame();
  }
  c = await frame(1070);
  assert.ok(c.exhausted && c.gripFatigue === 1);
  const tired = await fire();
  assert.equal(tired.knife, c.knife);
  assert.equal(tired.knifeSlashTimer, 0);
  assert.match(tired.meleeWarning, /体力不足/);
  await page.keyboard.down('Space');
  assert.equal((await frame()).tactical.guardHeld, true);
  await page.keyboard.up('Space');
  // A parry on this frame also spends five points. Observe the threshold
  // first, then give the 220 ms wrist lift time to finish.
  for (let i = 0; i < 20 && c.exhausted; i++) c = await frame(100);
  assert.ok(!c.exhausted && c.stamina >= 24);
  assert.equal((await frame(250)).gripFatigue, 0);

  // Same start and same target. The left flank offers a shot, the right
  // flank intersects a real crate. Neither weapon bypasses solid cover.
  for (const [side, slot, part] of [['a', '4', 'head'], ['a', '5', 'hand'], ['d', '5', 'hand']]) {
    await fresh(slot === '4' ? 'drill=combo' : undefined);
    c = await walk('w', 940);
    const front = c.enemies[0];
    const rear = c.enemies.find(e => e.ranged);
    await focus(front.uid, 'body', 2);
    c = await fire();
    assert.deepEqual(c.wounds, [front.uid]);
    await page.keyboard.down(side);
    await frame(230);
    await press(slot);
    await page.mouse.down(right);
    await frame(370);
    await page.keyboard.up(side);
    c = await focus(rear.uid, part);
    assert.ok(c.reticle && Math.abs(c.movement.position.x) > 1.2);
    c = await fire();
    await page.mouse.up(right);
    const target = c.enemies.find(e => e.uid === rear.uid);
    assert.equal(c.stats.shotsFired, 1);
    assert.equal(target.hp < rear.hp, side === 'a');
    assert.equal(target.recentHitPart, side === 'a' ? part : undefined);
    assert.equal(c.enemies.find(e => e.uid === front.uid).hp, 106);
  }

  // The longer parry + kick opportunity allows a complete bow draw.
  await fresh();
  c = await walk('w', 940);
  const lead = c.enemies[0];
  const thrower = c.enemies.find(e => e.ranged);
  await frame(lead.attack.windupMs - lead.chargeMs - 150);
  await press('Space');
  c = await frame(190);
  assert.equal(c.stats.parries, 1);
  await press('f');
  await frame(650);
  await page.keyboard.down('a');
  await frame(200);
  await press('6');
  await page.mouse.down(right);
  await frame(720);
  await page.keyboard.up('a');
  await page.mouse.down();
  await frame(820);
  c = await focus(thrower.uid, 'hand');
  assert.equal(c.draw, 1);
  assert.ok(c.enemies.find(e => e.uid === lead.uid).proneMs > 0);
  await page.mouse.up();
  await page.mouse.up(right);
  c = await frame();
  assert.equal(c.stats.shotsFired, 1);
  assert.equal(c.enemies.find(e => e.uid === thrower.uid).recentHitPart, 'hand');

  // A separate room lets us reach a hand mask on foot with both lanes clear.
  for (const inFlight of [false, true]) {
    await fresh(inFlight ? undefined : 'drill=combo&room=sealed_room');
    await press('3');
    await page.keyboard.down('w');
    for (const ms of [1350, 1090]) {
      await page.mouse.down(right);
      await frame(ms);
      await page.mouse.up(right);
      c = await frame();
    }
    assert.equal(c.wounds.length, 2);
    assert.ok(c.enemies.length === 1 && c.enemies[0].ranged);
    await frame(220);
    await press('1');
    c = await frame(1370);
    await page.keyboard.up('w');
    const enemy = c.enemies[0];
    if (inFlight) c = await frame(enemy.attack.windupMs - enemy.chargeMs + 18);
    const part = inFlight ? 'body' : 'hand';
    c = await focus(enemy.uid, part, inFlight ? 2 : 4);
    assert.equal(c.meleePart, part);
    assert.equal(c.incomingAxes, Number(inFlight));
    c = await fire();
    assert.equal(c.enemies[0].recentHitPart, part);
    assert.equal(c.enemies[0].chargeMs, 0);
    assert.equal(c.incomingAxes, Number(inFlight), 'a released axe continues independently of its thrower');
  }

  // The last stab is still defense-locked. Holstering must not skip that
  // window, and a rejected input must not be queued for after the lock.
  assert.ok(c.defenseLocked);
  await press('v');
  for (let i = 0; i < 25 && c.defenseLocked; i++) c = await frame(20);
  assert.ok(!c.defenseLocked && !c.holstered);
  await press('v');
  assert.ok((await frame()).holstered);
  await press('Tab');
  await page.setViewportSize({ width: 860, height: 480 });
  const panel = page.locator('.fr-trial-pause');
  assert.ok(await panel.evaluate(el => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth),
    'short screens must fit the weapon slots and resume button without scrolling');
  assert.match(await panel.innerText(), /V 切换空手/);
  assert.equal(await panel.locator('details[open]').count(), 0);
  assert.equal(await page.locator('.fr-belt .is-active').count(), 0);
  assert.equal(await page.locator('.fr-belt .fr-slot img').count(), 6);
  assert.match(await page.locator('.fr-belt .fr-slot').first().innerText(), /耐 34/);
  await page.getByTestId('drill-1').click();
  await frame();
  await lockMouse(page);
  await press('v');
  c = await frame();
  assert.ok(!c.meleeTrial && !c.holstered && c.knifeSlashTimer > 0);
  assert.equal(c.activeWeaponId, 'sls_pistol');

  // The crowd uses the extraction controls. V keeps the pistol loaded, while
  // selecting the actual knife and attacking opens a lane to the ranged enemy.
  await open('?drill=crowd');
  await ready();
  await frame();
  const briefing = await page.getByTestId('trial-briefing').innerText();
  assert.match(briefing, /切刀.*刺中前排/);
  assert.match(briefing, /V 切换空手与持械/);
  await lockMouse(page);
  c = await frame();
  assert.equal(c.enemies.length, 4);
  assert.deepEqual(c.slots, ['simple_knife', 'sls_pistol', 'crossbow', 'bow', 'heal']);
  await press('2');
  c = await walk('w', 1150);
  assert.equal(c.activeWeaponId, 'sls_pistol');
  assert.equal(c.ammo.mag + c.ammo.reserve, 4);
  const crowdFront = c.enemies[0];
  const crowdRear = c.enemies.find(e => e.ranged);
  const loaded = c.ammo;
  await press('v');
  c = await frame();
  assert.ok(c.holstered && c.fists && !c.knifeSlashTimer);
  assert.equal(c.knife, 36);
  await press('v');
  c = await frame();
  assert.equal(c.holstered, false);
  assert.equal(c.activeWeaponId, 'sls_pistol');
  assert.deepEqual(c.ammo, loaded);
  await press('1');
  await focus(crowdFront.uid, 'body', 2);
  c = await fire();
  assert.ok(c.knifeSlashTimer > 0);
  assert.deepEqual(c.wounds, [crowdFront.uid]);
  assert.equal(c.knife, 34);
  await page.keyboard.down('a');
  await frame(230);
  await press('2');
  await page.mouse.down(right);
  await frame(390);
  await page.keyboard.up('a');
  c = await focus(crowdRear.uid, 'head', 3);
  c = await fire();
  await page.mouse.up(right);
  assert.equal(c.stats.shotsFired, 1);
  assert.ok(c.enemies.find(e => e.uid === crowdRear.uid).hp < crowdRear.hp);

  await page.setViewportSize(previousSize);
  console.log('PASS melee trial: parts / solid cover / fists / fatigue / shooting lanes / kick + bow / crowd V');
}
