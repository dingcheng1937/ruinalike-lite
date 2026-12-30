import assert from 'node:assert/strict';
import path from 'node:path';
import { fireMouse, lockMouse, turnMouse } from './corridor-controls.mjs';

export async function checkSectorBarrel(browser, url, runDir) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.setDefaultTimeout(8000);
  const key = k => page.keyboard.press(k);
  const step = ms => page.evaluate(ms => window.advanceTime(ms, 50), ms);
  const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text()).combat);
  const panel = page.getByTestId('barrel-panel');
  const shot = name => page.screenshot({ path: path.join(runDir, 'barrel-' + name + '.png') });
  const hold = async (k, ms) => {
    await page.keyboard.down(k);
    await step(ms);
    await page.keyboard.up(k);
  };
  const press = () => page.mouse.down({ button: 'right' });
  const release = () => page.mouse.up({ button: 'right' });
  const heavy = async (ms = 820) => { await press(); await step(ms); await release(); };
  const enter = async options => {
    await page.goto(url + '?drill=sector04&foe=barrel' + options);
    await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
    await step(0);
    await page.getByTestId('sector-barrel').waitFor();
    await lockMouse(page);
    await key('t');
    await panel.waitFor();
  };
  const reset = async () => { await key('t'); await step(10); };
  const blur = async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    assert.equal((await state()).mouseMode, 'lost');
    await lockMouse(page);
  };
  // Observe real WebAudio buffers in this browser only. Do not substitute an audio engine.
  await page.addInitScript(() => {
    window.knocks = [];
    const play = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer) {
        const x = this.buffer.getChannelData(0);
        window.knocks.push({ duration: this.buffer.duration, audible: x.some(s => Math.abs(s) > .1) });
      }
      return play.apply(this, args);
    };
  });
  const knocks = () => page.evaluate(() => window.knocks);
  // Sample a patch of the glove below the particles, away from the HUD.
  // Compare against the same pose, without depending on a particular skin.
  const wrist = () => page.locator('.fr-fps-canvas').evaluate(canvas => {
    const rgb = canvas.getContext('2d').getImageData(775, 500, 173, 80).data;
    let x = 0, y = 0, pixels = 0;
    for (let i = 0; i < rgb.length; i += 4) {
      if (rgb[i] <= rgb[i + 1] * 1.06 || rgb[i] <= 25) continue;
      pixels++;
      x += i / 4 % 173;
      y += Math.floor(i / 4 / 173);
    }
    return [x / pixels, y / pixels];
  });
  const movement = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  // Check the actual frame. A pose named 'fists' can still use the palm-facing cell.
  const checkGloves = async () => {
    const sides = await page.evaluate(async () => {
      const proto = CanvasRenderingContext2D.prototype;
      const draw = proto.drawImage;
      const gloves = new Set();
      proto.drawImage = function (image, ...args) {
        const painted = image.src?.includes('/tools') && args.length === 8;
        const grip = image.width === 480 && image.height === 1320;
        if (painted || grip) {
          const { a, e } = this.getTransform();
          const back = !painted || (args[0] > image.width / 2 && args[1] > image.height / 2);
          gloves.add(back && (e - this.canvas.width / 2) * a > 0 ? Math.sign(a) : 0);
        }
        return draw.call(this, image, ...args);
      };
      try { await window.advanceTime(1); } finally { proto.drawImage = draw; }
      return [...gloves].sort();
    });
    assert.deepEqual(sides, [-1, 1]);
  };
  try {
    await enter('&hud=split&hands=1');
    await step(10);
    const initial = await state();
    assert.equal(initial.actionModel, 'unified');
    assert.equal(initial.activeWeaponId, 'steel_pipe');
    assert.equal(initial.enemies.length, 0);
    assert.equal(initial.barrelLab.level, 0);
    assert.equal(initial.sfxEnabled, false);
    assert.deepEqual(initial.meleeObstacles, ['box:0']);
    await shot('base');
    // The same input and fixed simulation duration in all eleven presets.
    for (let i = 0; i <= 10; i++) {
      await reset();
      if (i) await key(']');
      await fireMouse(page);
      await step(80);
      assert.equal((await state()).barrelLab.count, 0);
      await step(10);
      const c = await state(), f = c.barrelLab.strike;
      assert.equal(c.barrelLab.level, i);
      assert.equal(f.mask, (1 << i) - 1);
      assert.equal(f.hit.power, 23);
      assert.equal(c.knife, initial.knife - 2);
      assert.equal(f.audio, false);
      assert.equal(f.split, false);
      assert.equal(f.stopMs, i >= 8 ? 44 : 0);
      assert.equal(c.trauma > 0, i >= 9);
      assert.equal(c.fragments.length, 0);
      assert.deepEqual(c.movement.boxes, initial.movement.boxes);
      await step(380);
      assert.equal((await state()).recoveringMelee, true);
      await step(10);
      const after = await state();
      assert.equal(after.meleeReady, true);
      assert.equal(after.barrelLab.count, 1);
      assert.ok(!after.outcome);
    }
    assert.deepEqual(await knocks(), []);
    await key('[');
    await key('[');
    await key('[');
    await reset();
    await press();
    await step(430);
    await key(']');
    await step(410);
    assert.match(await panel.innerText(), /下一击/);
    await release();
    await step(110);
    const moving = await wrist();
    await step(70);
    assert.ok(movement(moving, await wrist()) > 2);
    const seven = (await state()).barrelLab;
    assert.equal(seven.level, 8);
    assert.equal(seven.strike.mask, 127);
    assert.ok(seven.strike.chips && seven.strike.wave && seven.strike.hand > 0);
    assert.equal(seven.strike.stopMs, 0);
    await shot('seven-switch');
    await reset();
    await key('m');
    await heavy();
    await step(110);
    const still = await wrist();
    const first = (await state()).barrelLab.strike;
    assert.equal(first.stopMs, 86);
    assert.ok(first.audio && !first.split);
    await step(70);
    assert.ok(movement(still, await wrist()) < 1);
    const next = (await state()).barrelLab.strike;
    assert.equal(first.hand, 0);
    assert.equal(next.hand, 0);
    assert.ok(next.chips && next.wave && next.age === first.age + 70);
    await shot('eight');
    await step(535);
    assert.equal((await state()).meleeReady, true);

    // Turn off stop only. Camera and fragments still work. Enter does not
    // activate the start button or block mouse controls behind the list.
    await key('End');
    await key('h');
    await key('ArrowUp');
    await key('ArrowUp');
    await key('Enter');
    assert.equal(await panel.getByRole('checkbox').count(), 10);
    assert.match(await panel.innerText(), /自定义/);
    await reset();
    const custom = await state();
    assert.equal(custom.barrelLab.mask, 895);
    assert.ok(custom.barrelLab.open && custom.sfxEnabled);
    assert.equal(custom.barrelLab.count, 0);
    await turnMouse(page, 178, 0);
    await step(10);
    await fireMouse(page);
    await step(110);
    const side = await state();
    assert.ok(Math.abs(side.barrelLab.strike.hit.u) > .67);
    assert.ok(side.trauma > 0 && side.barrelLab.strike.chips);
    assert.equal(side.barrelLab.strike.stopMs, 0);
    await shot('side');
    const audio = await knocks();
    assert.equal(audio.length, 2);
    assert.ok(audio.every(x => x.audible) && audio[0].duration > audio[1].duration);
    await key('h');
    await key('End');
    await reset();
    await hold('s', 540);
    await heavy();
    await step(130);
    const missed = (await state()).barrelLab.strike;
    assert.equal(missed.hit, undefined);
    assert.ok(missed.trail && !missed.chips && !missed.flash && !missed.split && !missed.wave);
    assert.equal(missed.stopMs, 0);
    assert.equal((await knocks()).length, 2);
    await shot('miss');
    await key('m');
    await reset();
    await heavy();
    await step(110);
    const full = (await state()).barrelLab.strike;
    assert.equal(full.hit.power, 69);
    assert.equal(full.stopMs, 112);
    assert.equal(full.split, true);
    await step(140);
    await shot('split');
    await step(400);
    const ready = await state();
    assert.equal(ready.barrelLab.strike.split, false);
    assert.equal(ready.recoveringMelee, true);
    assert.deepEqual(ready.movement.boxes, initial.movement.boxes);
    await fireMouse(page);
    await step(160);
    const chained = await state();
    assert.equal(chained.barrelLab.count, 2);
    assert.equal(chained.barrelLab.strike.hit.power, 23);
    assert.equal(chained.barrelLab.strike.split, false);
    assert.equal((await knocks()).length, 2);

    await reset();
    await hold('a', 690);
    await hold('w', 810);
    await turnMouse(page, 810);
    await step(10);
    await fireMouse(page);
    await step(100);
    const across = await state();
    assert.equal(across.movement.position.yaw, 90);
    assert.ok(across.movement.position.z > across.movement.boxes[0].z);
    assert.equal(across.barrelLab.strike.hit.power, 23);
    await shot('across');

    // Charge, wind-up and deferred click must not leak through a focus change.
    await reset();
    await heavy(120);
    await step(310);
    assert.equal((await state()).barrelLab.count, 0);
    await press();
    await step(500);
    await blur();
    await release();
    await step(400);
    assert.equal((await state()).barrelLab.count, 0);
    await fireMouse(page);
    await step(40);
    await blur();
    await step(600);
    assert.equal((await state()).barrelLab.count, 0);
    await fireMouse(page);
    await step(410);
    await fireMouse(page);
    assert.ok((await state()).buffered);
    await blur();
    await step(600);
    assert.equal((await state()).barrelLab.count, 1);
    assert.ok(!(await state()).buffered);

    for (const hands of ['&hands=1', '']) {
      await enter('&hud=split' + hands);
      await key('v');
      await step(300);
      assert.ok((await state()).fists);
      await checkGloves();
      await shot(hands ? 'fists-painted' : 'fists');
      for (const hand of [1, -1]) {
        await fireMouse(page);
        await step(80);
        assert.equal((await state()).fistHand, hand);
        await checkGloves();
        await step(140);
        await checkGloves();
        await step(200);
      }
      await page.keyboard.down('Space');
      await step(150);
      assert.ok((await state()).tactical.guardHeld);
      await checkGloves();
      await page.keyboard.up('Space');
      assert.equal((await state()).knife, initial.knife);
    }

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 800, height: 450 });
    await enter('');
    await key('End');
    await key('h');
    await step(20);
    await shot('small');
    const bounds = await panel.boundingBox();
    assert.ok(bounds && bounds.y + bounds.height < 450 * .82 && bounds.x + bounds.width < 800 * .38);
    await key('h');
    await heavy();
    await step(130);
    const reduced = await state();
    const r = reduced.barrelLab.strike;
    assert.ok(r.hit && r.split && r.stopMs > 0);
    assert.ok(!r.camera && !r.chips && !r.trail && !r.recoil && !r.audio);
    assert.equal(reduced.trauma, 0);
    await shot('reduced');
    await key('Home');
    await reset();
    assert.equal((await state()).barrelLab.mask, 0);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
