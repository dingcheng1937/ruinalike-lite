import assert from 'node:assert/strict';
import path from 'node:path';
import { aimAt, fireMouse, lockMouse, turnMouse } from './corridor-controls.mjs';

const route = '?drill=sector04&foe=anatomy';
const profile = 'ruinalike_spectrum_meta_v2';
const save = JSON.stringify({ extractions: 1, supplyPoints: 222 });

// The scene, its pointer controls and the normal clock are the only inputs.
// The debug API supplies observations and projected positions, never hit results to inject.
export async function checkAnatomy(browser, url, runDir) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
  const capture = name => page.screenshot({ path: path.join(runDir, 'anatomy-' + name + '.png') });
  const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text()));
  const combat = async () => (await state()).combat;
  const step = (ms, dt = 20) => page.evaluate(([ms, dt]) => window.advanceTime(ms, dt), [ms, dt]);
  const ready = async () => {
    await page.getByTestId('capture-mouse').waitFor();
    await page.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
    await step(0);
  };
  const key = k => page.keyboard.press(k), down = k => page.keyboard.down(k), up = k => page.keyboard.up(k);
  const hold = async (k, ms) => { await down(k); await step(ms); await up(k); };
  const ads = () => page.mouse.down({ button: 'right' });
  const lower = () => page.mouse.up({ button: 'right' });
  const release = () => page.evaluate(() => window.__fpsVirtualLock.exit());
  const enter = async (variants = '') => {
    await page.goto(url + route + variants);
    await ready();
    await lockMouse(page);
    await key('t');
  };
  const sample = (part, id = 'E1') => page.evaluate(([part, id]) => {
    const c = window.__fpsRunDebug().combat;
    const p = c.partPoint(id, part);
    return { ...p, hit: c.partAt(p.x, p.y) };
  }, [part, id]);
  const saved = () => page.evaluate(() => [
    'ruinalike_spectrum_prologue_v1', 'ruinalike_fps_run_record_v1', 'ruinalike_spectrum_meta_v2',
  ].map(k => localStorage.getItem(k)));
  const shot = async (keyNumber, part) => {
    await key('t');
    await ads();
    await step(4050, 50);
    await down('x');
    await key(keyNumber);
    await step(450);
    const s = await state();
    assert.equal(s.focusTarget?.part, part);
    assert.ok(s.focusTarget.aligned);
    assert.equal(s.combat.clock.simTimeMs, 4180);
    assert.equal(s.combat.ammo.mag, 1);
    assert.ok(s.combat.enemies[0].chargeMs > 0);
    const head = await sample('head');
    if (part === 'legs') {
      assert.ok(head.y > 0 && (await sample('hand')).y > 0, 'keep the attack visible over the knee');
      await capture('aim-knee');
    }
    await fireMouse(page);
    await step(40);
    await up('x');
    await lower();
    await step(190);
    const c = await combat();
    assert.equal(c.enemies[0].recentHitPart, part);
    assert.deepEqual([c.ammo.mag, c.ammo.reserve, c.stats.shotsFired], [0, 6, 1]);
    return { c, head };
  };

  try {
    await page.goto(url + '?drill=sector04');
    await ready();
    await page.getByTestId('anatomy-link').click();
    await ready();
    assert.equal(new URL(page.url()).search, route);
    assert.deepEqual(await saved(), [null, null, null]);
    await capture('entry');
    await lockMouse(page);
    assert.deepEqual((await combat()).hands, { left: 'pistol', right: 'knife', occupied: 2, capacity: 2 });
    await key('t');
    await step(320);
    assert.match((await state()).handPose, /pistol-low\/ready/);
    await capture('opening');
    await key('r');
    await step(500);
    assert.equal((await combat()).hands.right, 'magazine');
    await down('Space');
    await step(40);
    assert.equal((await combat()).hands.right, 'knife');
    assert.equal((await combat()).action.phase, 'guard');
    await fireMouse(page);
    await up('Space');
    await step(140);
    assert.deepEqual([(await combat()).ammo.mag, (await combat()).ammo.reserve], [1, 6]);

    for (const [number, part, hp] of [['1', 'head', 215], ['2', 'hand', 242], ['3', 'body', 231], ['4', 'legs', 237]]) {
      const { c } = await shot(number, part);
      assert.equal(c.enemies[0].hp, hp);
      assert.equal(c.enemies[0].chargeMs > 0, part !== 'hand');
      assert.equal(c.kickReady, false);
      await step(650);
      assert.equal((await combat()).hp, part === 'hand' ? 100 : 88);
    }
    await key('t');
    await step(4450, 50);
    await hold('Space', 30);
    assert.ok((await combat()).parryCommitted);
    await key('r');
    await step(130);
    const parry = await combat();
    assert.deepEqual([parry.hp, parry.knife, parry.stats.parries, parry.kickReady], [100, 58, 1, true]);
    assert.match((await state()).handPose, /parry/);
    await capture('parry');
    await key('t');
    await step(3970, 50);
    await hold('Space', 660);
    const block = await combat();
    assert.deepEqual([block.hp, block.knife, block.stats.parries, block.kickReady], [100, 50, 0, false]);

    await key('t');
    await step(4070, 50);
    await turnMouse(page, 0, -850);
    await step(60);
    await key('v');
    await step(110);
    assert.match((await state()).handPose, /miss/);
    assert.equal((await combat()).enemies[0].hp, 250);
    assert.equal((await combat()).meleeWarning, '');
    await step(470);
    assert.equal((await combat()).action.phase, 'idle');

    // Put the same visible body under the sight twice. Only moving into
    // actual reach can bring the knife to the pixel and spend durability.
    await key('t');
    await step(1200, 40);
    const aimChest = async () => {
      for (let i = 0; i < 2; i++) {
        await aimAt(page, await sample('body'));
        await step(20);
      }
      await step(80);
      assert.equal(await page.evaluate(() => window.__fpsRunDebug().combat.partAt(innerWidth / 2, innerHeight / 2)), 'body');
    };
    await aimChest();
    assert.equal((await state()).visorHud.stabReady, false);
    await key('v');
    await step(70, 10);
    const short = await state();
    assert.match(short.handPose, /miss/);
    assert.match(short.visorHud.prompt, /够不到/);
    assert.deepEqual([short.combat.enemies[0].hp, short.combat.knife], [250, 60]);
    await capture('stab-short');
    await step(440);
    await key('t');
    await hold('w', 760);
    await aimChest();
    assert.equal((await state()).visorHud.stabReady, true);
    await key('v');
    await step(70, 10);
    const reached = await state();
    assert.match(reached.handPose, /enemy/);
    assert.deepEqual([reached.combat.enemies[0].hp, reached.combat.knife], [236, 58]);
    await capture('stab-hit');
    await key('t');
    await hold('a', 800);
    await hold('w', 520);
    await turnMouse(page, -230, 217);
    await step(60);
    await key('v');
    await step(110);
    assert.match((await state()).handPose, /solid/);
    assert.deepEqual((await combat()).cover, [[0, 60], [1, 100]]);
    await capture('crate');
    await step(530);
    await ads();
    await step(550);
    await fireMouse(page);
    await step(30);
    await lower();
    assert.deepEqual((await combat()).cover, [[0, 36], [1, 100]]);
    assert.equal((await combat()).enemies[0].hp, 250);
    await key('t');
    await step(4010, 50);
    await key('v');
    await step(110);
    assert.match((await state()).handPose, /enemy/);
    assert.ok((await combat()).enemies[0].hp < 250);

    for (const motion of ['', '&motion=low&hints=0']) {
      await enter('&stance=24' + motion);
      const { c, head } = await shot('4', 'legs');
      const lowered = await sample('head');
      assert.ok(c.kickReady && c.enemies[0].downMs > 0);
      assert.equal((await state()).visorHud.prompt, motion ? '' : 'F  追踢');
      assert.ok(lowered.y > head.y + 65 && lowered.hit === 'head', 'the head and its mask must descend together');
      await key('f');
      await step(210);
      assert.equal((await combat()).enemies[0].hp, 237);
      await step(10, 10);
      const boot = await combat();
      assert.equal(boot.interaction?.ms, 220);
      assert.equal(boot.stamina, 76);
      assert.equal(boot.enemies[0].hp, 181);
      assert.equal((await state()).handPose, 'kick');
      await capture(motion ? 'boot-low' : 'boot');
      await step(330);
      assert.equal((await combat()).interaction, null);
      assert.equal((await combat()).enemies[0].hp, 181);
      if (!motion) {
        assert.equal((await combat()).enemies[0].proneFinishable, false);
        await hold('w', 1100);
        assert.ok((await combat()).enemies[0].proneFinishable);
        await key('f');
        await step(410);
        const knife = await combat();
        assert.equal(knife.interaction?.kind, 'finish');
        assert.deepEqual([knife.knife, knife.enemies[0].hp], [42, 105]);
        await capture('finish');
        await step(470);
      }
    }
    await key('t');
    await step(350, 50);
    await ads();
    await step(900, 50);
    await down('x');
    await key('4');
    await step(400);
    await fireMouse(page);
    await step(60);
    await up('x');
    await lower();
    await key('f');
    await step(120);
    const far = await combat();
    assert.ok(far.enemies[0].downMs && !far.kickReady);
    assert.equal(far.interaction, null);
    assert.equal(far.stamina, 100);
    assert.match(far.meleeWarning, /距离/);

    // Spend the only round, kick, close the distance and commit to a finisher
    // with the second enemy's axe already airborne. The rear lane stays live.
    await enter('&pressure=1&stance=24');
    await shot('4', 'legs');
    await step(30);
    await key('f');
    await step(560);
    await hold('w', 1100);
    await step(1800);
    const exposed = await combat();
    assert.ok(exposed.enemies.find(e => e.uid === 'E1').proneFinishable && exposed.incomingAxes === 1);
    await key('f');
    await step(600);
    const punish = await combat();
    assert.equal(punish.interaction?.kind, 'finish');
    // The knife drives E1 behind E2. Screen order changes during this strike.
    assert.deepEqual([punish.hp, punish.knife, punish.incomingAxes], [81, 42, 0]);
    assert.deepEqual(Object.fromEntries(punish.enemies.map(e => [e.uid, e.hp])), { E1: 105, E2: 280 });
    await capture('exposed');

    await enter('&pressure=1&rig=disrupt_core');
    // The thrower's torso is behind the axe fighter's head. An ordinary
    // mouse pass must not acquire the concealed target or shoot through it.
    await ads();
    await step(2120, 40);
    for (let i = 0; i < 2; i++) {
      await aimAt(page, await sample('body', 'E2'));
      await step(20);
    }
    await down('x');
    await step(460);
    assert.equal((await state()).focusTarget?.uid, 'E1');
    await fireMouse(page);
    await step(60);
    await up('x');
    await lower();
    const front = await combat();
    assert.equal(front.enemies.find(e => e.uid === 'E1').recentHitPart, 'head');
    const hidden = front.enemies.find(e => e.uid === 'E2');
    assert.deepEqual([hidden.hp, hidden.recentHitPart], [280, undefined]);

    await key('t');
    await step(4000, 50);
    await down('x');
    await key('4');
    await step(500);
    assert.ok((await state()).focusTarget?.aligned);
    await turnMouse(page, 620, -460);
    await step(160);
    assert.equal((await state()).focusTarget, undefined);
    await up('x');
    await key('t');
    await step(4020, 50);
    await down('x');
    await key('2');
    await step(850);
    await fireMouse(page);
    await step(50);
    await up('x');
    assert.equal((await combat()).ammo.mag, 2);
    await step(2100, 50);
    await ads();
    for (let i = 0; i < 2; i++) {
      await aimAt(page, await sample('hand', 'E2'));
      await step(20);
    }
    await step(260);
    await down('x');
    await key('2');
    await step(480);
    assert.equal((await state()).focusTarget?.uid, 'E2');
    await fireMouse(page);
    await step(80);
    await up('x');
    await lower();
    const pair = await combat();
    assert.deepEqual(pair.enemies.map(e => e.recentHitPart), ['hand', 'hand']);
    assert.deepEqual([pair.stats.interrupts, pair.ammo.mag, pair.ammo.reserve, pair.knife], [2, 3, 6, 60]);

    await key('t');
    await down('x');
    await step(1000);
    assert.equal((await combat()).clock.simTimeMs, 300);
    await release();
    await up('x');
    await step(240);
    assert.equal((await state()).tacticalFocusActive, false);
    assert.equal((await combat()).clock.simTimeMs, 300);
    await lockMouse(page);
    await step(100);
    assert.equal((await combat()).clock.simTimeMs, 400);
    await release();
    await page.getByRole('button', { name: '调整配装' }).click();
    for (const id of ['weak', 'pressure', 'rig-stagger_muzzle', 'motion', 'focus', 'hints']) {
      await page.getByTestId(id).click();
      await ready();
    }
    const config = new URL(page.url()).searchParams;
    assert.equal(config.get('hints'), '0');
    assert.deepEqual(['stance','pressure','rig','motion','focus'].map(k => config.get(k)),
      ['24', null, 'stagger_muzzle', 'low', '0']);
    await page.reload();
    await ready();
    await lockMouse(page);
    await key('t');
    await hold('x', 1000);
    assert.equal((await combat()).clock.simTimeMs, 1000);
    assert.equal((await combat()).enemies[0].stance, 24);
    assert.deepEqual(await saved(), [null, null, null]);
    await release();
    await page.getByRole('button', { name: '调整配装' }).click();
    await page.getByTestId('anatomy-return').click();
    await ready();
    assert.equal(new URL(page.url()).search, '?drill=sector04');
    await lockMouse(page);
    await hold('x', 400);
    assert.equal((await state()).tacticalFocusActive, false);
    assert.equal((await combat()).hands, undefined);

    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [profile, save]);
    await enter('&classic=1&seed=17&rig=stagger_muzzle&motion=low&focus=0&hints=0&stance=24&pressure=1');
    await step(32500, 50);
    await page.getByTestId('anatomy-result').waitFor();
    assert.equal((await combat()).outcome, 'defeated');
    assert.deepEqual(await saved(), [null, null, save]);
    await lockMouse(page);
    await step(50);
    assert.deepEqual([(await combat()).hp, (await combat()).knife, (await combat()).ammo.mag], [100, 60, 1]);
    await release();
    await page.getByRole('button', { name: '返回菜单' }).click();
    await page.getByTestId('spectrum-title').waitFor();
    const query = new URL(page.url()).searchParams;
    for (const k of ['drill','foe','rig','pressure','stance','focus','motion','hints']) assert.equal(query.has(k), false, k);
    assert.equal(query.get('seed'), '17');
    await page.reload();
    assert.match(await page.getByTestId('title-mode-classic').getAttribute('class'), /\bis-active\b/);
    const meta = JSON.parse((await saved())[2]);
    assert.deepEqual([meta.supplyPoints, meta.extractions], [222, 1]);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
