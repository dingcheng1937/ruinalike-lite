import assert from 'node:assert/strict';
import path from 'node:path';
import { paperRoom } from '../../apps/spectrum-breach/sector04/duel3d/night/scavenger.ts';
import { aimAt, fireMouse, lockMouse, turnMouse } from './corridor-controls.mjs';

const anatomy = '?drill=sector04&foe=anatomy';
const saveKey = 'ruinalike_spectrum_meta_v2';

// Isolated pointer lock and normal inputs only. All changes of form must be
// caused by actual pellets/strikes, never by editing HP or advancing clips.
export async function checkPaper(browser, url, dir, flat = false) {
  const route = anatomy + (flat ? '' : '&duel3d=ps2');
  const paper = anatomy + (flat ? '&sprite=paper' : '&duel3d=ps2-paper');
  const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [], assetRequests = [];
  const sheets = [], meshes = [];
  p.on('request', req => {
    const path = new URL(req.url()).pathname;
    if (path.includes('paper-scavenger.glb')) assetRequests.push(path);
    if (path.includes('/paper2d/atlas/')) sheets.push(path);
    if (/\.glb$|\/three[._/]|GLTFLoader/.test(path)) meshes.push(path);
  });
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', e => { if (e.type() === 'error') errors.push(e.text()); });
  const step = (ms, dt = 50) => p.evaluate(([n, interval]) => window.advanceTime(n, interval), [ms, dt]);
  const read = () => p.evaluate(() => JSON.parse(window.render_game_to_text()));
  const capture = name => p.screenshot({ path: path.join(dir, (flat ? 'sprite-' : 'paper-') + name + '.png') });
  const key = k => p.keyboard.press(k);
  const down = k => p.keyboard.down(k);
  const up = k => p.keyboard.up(k);
  const ads = () => p.mouse.down({ button: 'right' });
  const ready = async () => {
    await p.getByTestId('capture-mouse').waitFor();
    await p.waitForFunction(() => window.__fpsRunDebug?.().assetsReady);
    await step(0);
  };
  const enter = async () => {
    await ready();
    await lockMouse(p);
    await key('t');
    await step(200);
  };
  const fire = async () => {
    await fireMouse(p);
    await step(40, 10);
    await up('x');
    await p.mouse.up({ button: 'right' });
  };
  const acquire = async (number = '1') => {
    await down('x');
    await key(number);
    await step(500, 20);
    const s = await read();
    assert.equal(s.focusTarget?.aligned, true, JSON.stringify(s.focusTarget));
    return s;
  };
  const mark = async (left = false) => {
    await ads();
    await step(680);
    if (left) {
      const eye = (await read()).duelScene.exchange.eyes.find(pt => pt.side === 'left');
      await aimAt(p, { x: eye.x * 1280, y: eye.y * 720 });
      await step(60, 20);
    }
    const side = left ? 'left' : 'right';
    const s = await acquire();
    assert.equal(s.focusTarget.eye, side);
    assert.equal(s.duelScene.part, 'head');
    await fire();
    await step(200);
    const hit = await read(), ex = hit.duelScene.exchange;
    assert.equal(ex.eye, side);
    assert.equal(ex.torn, false);
    assert.ok(ex.eyes.every(f => f.white === false && f.torn === (f.side === side)));
    assert.deepEqual([hit.combat.stats.shotsFired, hit.combat.ammo.mag, hit.combat.enemies[0].hp], [1, 0, 965]);
  };
  const rounds = async manual => {
    if (!manual) {
      await step(300);
      await key('r');
      await step(1800);
    }
    for (let round = 1; round <= 3; round++) {
      for (let n = 0; n < 4 && !(await read()).combat.kickReady; n++) {
        if (manual) await manual('legs');
        else {
          await ads();
          await step(550);
          await acquire('4');
          await fire();
          await step(300);
        }
        await down('w');
        await step(340);
        await up('w');
      }
      assert.ok((await read()).combat.kickReady);
      await key('f');
      await step(600);
      await down('w');
      await step(1100);
      await up('w');
      await step(20);
      const prone = (await read()).combat.enemies[0];
      assert.ok(prone?.proneFinishable, JSON.stringify(prone));
      await key('f');
      await step(900);
      const { combat: c, duelScene } = await read();
      assert.ok(-duelScene.position[2] < paperRoom.forwardWall - 1, '补刀后敌人仍在货梯门前');
      assert.equal(c.stats.executions, round * 2);
      assert.equal(c.knife, 60 - 18 * round);
      assert.equal(c.enemies[0].hp, round === 3 ? 1 : prone.hp - 304);
    }
  };
  const finish = async () => {
    await rounds();
    await ads();
    await step(600);
    const s = await acquire();
    assert.equal(s.focusTarget.part, 'head');
    await fire();
    await step(1020);
    const fall = await read();
    assert.equal(fall.duelScene.exchange.phase, 'fallen');
    assert.equal(fall.duelScene.exchange.clip, 11);
    assert.equal(fall.combat.enemies.length, 0);
    assert.ok(!fall.combat.outcome);
  };
  const throughSweep = async () => {
    await finish();
    await step(1040);
    const crack = await read();
    assert.equal(crack.duelScene.exchange.phase, 'split');
    assert.equal(crack.duelScene.exchange.clip, 12);
    assert.ok(!crack.combat.outcome);
    await capture('split');
    await step(840);
    const rise = await read();
    assert.equal(rise.duelScene.exchange.clip, 13);
    assert.deepEqual([rise.combat.enemies[0].hp, rise.combat.ammo.mag, rise.combat.knife], [104, 3, 6]);
    const hole = rise.duelScene.exchange.void;
    assert.equal(await p.evaluate(pt => window.__fpsRunDebug().combat.partAt(pt.x * 1280, pt.y * 720), hole), null);
    let s = rise;
    for (let i = 0; !s.combat.enemies[0]?.chargeMs && i < 32; i++) {
      await step(100);
      s = await read();
    }
    assert.equal(s.combat.enemies[0].attack?.height, 'low');
    await step(480 - s.combat.enemies[0].chargeMs, 20);
    const plant = await read();
    assert.equal(plant.duelScene.exchange.clip, 13);
    assert.equal(plant.combat.enemies[0].parryWindow, false);
    await step(130, 10);
    const sweep = await read();
    assert.equal(sweep.combat.enemies[0].parryWindow, true);
    assert.equal(sweep.duelScene.exchange.clip, 14);
    assert.ok(sweep.duelScene.exchange.hand.y < plant.duelScene.exchange.hand.y);
    const edge = sweep.duelScene.exchange.edge;
    assert.ok(edge.y > 0 && edge.y < 1 && edge.x > 0 && edge.x < 1);
    assert.equal(sweep.combat.hp, 100);
    assert.ok(-sweep.duelScene.position[2] < paperRoom.forwardWall - 1);
    await capture('sweep');
  };
  const saves = () => p.evaluate(k => [k, 'ruinalike_fps_run_record_v1', 'ruinalike_spectrum_prologue_v1']
    .map(key => localStorage.getItem(key)), saveKey);
  try {
    await p.goto(url + route);
    await ready();
    assert.equal(assetRequests.length, 0, '原版不请求拾荒者 GLB');
    await p.evaluate(k => localStorage.setItem(k, JSON.stringify({ extractions: 2, supplyPoints: 178 })), saveKey);
    const before = await saves();
    assert.equal(sheets.length, 0);
    await p.getByTestId(flat ? 'paper-compare' : 'night-actor').click();
    await p.waitForURL(url + paper);
    await ready();
    await p.getByRole('heading', { name: '纸人忌点睛' }).waitFor();
    await capture('entry');
    if (flat) {
      assert.ok(sheets.some(u => u.endsWith('.webp')));
      assert.ok(sheets.some(u => u.endsWith('zones.bin')));
      assert.equal((await read()).duelScene.renderer, 'canvas2d');
    } else {
      assert.ok(assetRequests.length);
      assert.equal((await read()).duelScene.renderer, 'three');
    }
    await enter();
    await mark();
    await capture('ink');
    await throughSweep();
    await down('Space');
    await step(40, 10);
    await up('Space');
    await step(170, 10);
    const parry = await read();
    assert.deepEqual([parry.combat.stats.parries, parry.combat.hp, parry.combat.knife, parry.combat.kickReady],
      [1, 100, 4, true]);
    if (flat) assert.match(parry.handPose, /parry/);
    else {
      assert.ok(parry.duelScene.exchange.clash?.parry);
      assert.ok(parry.duelScene.exchange.clash.gap < .04);
    }
    await capture('parry');
    await step(400);
    await key('f');
    await step(850);
    assert.equal((await read()).combat.stats.executions, 7);
    for (let n = 0; n < 4 && (await read()).combat.enemies.length; n++) {
      await ads();
      await step(570);
      await acquire();
      await fire();
      await step(410);
    }
    await step(1300);
    const cleared = await read();
    assert.equal(cleared.combat.outcome, 'victory');
    assert.equal(cleared.combat.hp, 100);
    assert.match(await p.getByTestId('paper-result').innerText(), /右眼点睛.*已异变/);
    const log = await p.getByTestId('night-review').innerText();
    assert.match(log, /右眼点睛[\s\S]*脱手滑坐[\s\S]*纸头爆开[\s\S]*异变起身[\s\S]*精防[\s\S]*贴地横扫[\s\S]*击败异变体/);
    await capture('cleared');
    await p.getByRole('button', { name: '调整配装' }).click();
    await enter();
    await mark(true);
    await throughSweep();
    await step(320, 10);
    const hurt = await read();
    assert.deepEqual([hurt.combat.hp, hurt.combat.stats.damageTaken, hurt.combat.knife], [80, 20, 6]);
    await key('t');
    await step(100);
    const fresh = await read();
    assert.deepEqual([fresh.combat.hp, fresh.combat.ammo.mag, fresh.combat.ammo.reserve, fresh.combat.knife,
      fresh.combat.enemies[0].hp, fresh.duelScene.exchange.eye, fresh.duelScene.exchange.phase],
    [100, 1, 39, 60, 1000, undefined, 'standing']);
    assert.ok(fresh.duelScene.exchange.eyes.every(pt => pt.white && !pt.torn));
    // A real forehead shot tears the chin but cannot ink either eye.
    // Mark with the lethal round, then retry before the split finishes.
    await step(100);
    await ads();
    await step(700);
    const [r, l] = (await read()).duelScene.exchange.eyes;
    await aimAt(p, { x: 640 * (r.x + l.x), y: 360 * (r.y + l.y) - 13 });
    await step(40);
    assert.equal((await read()).duelScene.part, 'head');
    await fire();
    await step(180);
    const wound = (await read()).duelScene.exchange;
    assert.ok(wound.torn && !wound.eye && wound.eyes.every(pt => pt.white && !pt.torn));
    await rounds();
    await ads();
    await step(540);
    const last = await acquire();
    await capture('last-eye');
    assert.ok(last.focusTarget.eye);
    await fire();
    await step(1800);
    const split = (await read()).duelScene.exchange;
    assert.deepEqual([split.torn, split.eye, split.phase], [true, last.focusTarget.eye, 'split']);
    await key('t');
    await step(4200);
    const chop = (await read()).combat.enemies[0];
    assert.ok(chop.chargeMs > 0 && chop.hp === 1000);
    await down('Space');
    await step(chop.attack.windupMs - chop.chargeMs + 10, 10);
    const block = await read(), clash = block.duelScene.exchange.clash;
    assert.equal(block.duelScene.exchange.phase, 'standing');
    assert.deepEqual([block.combat.hp, block.combat.knife], [100, 50]);
    if (flat) assert.match(block.handPose, /guard/);
    else {
      assert.equal(clash?.parry, false);
      assert.ok(clash.depth > 0 && clash.gap < .04 && clash.x > 0 && clash.x < 1 && clash.y > 0 && clash.y < 1);
    }
    await up('Space');
    await capture('chop');
    await p.evaluate(() => window.__fpsVirtualLock.exit());
    await p.getByRole('button', { name: '调整配装' }).click();
    await p.getByTestId('mutation-never').click();
    await p.waitForURL(url + paper + '&mutation=never');
    await p.reload();
    await ready();
    assert.equal(await p.getByTestId('mutation-never').getAttribute('aria-pressed'), 'true');
    await enter();
    await mark();
    await finish();
    await step(630);
    assert.equal((await read()).combat.outcome, 'victory');
    assert.match(await p.getByTestId('paper-result').innerText(), /右眼点睛.*未异变/);
    await p.getByRole('button', { name: '调整配装' }).click();
    await p.getByTestId(flat ? 'night-compare' : 'night-actor').click();
    await p.waitForURL(url + route);
    await enter();
    const control = await read();
    assert.equal(control.combat.enemies[0].hp, 250);
    assert.equal(control.combat.ammo.reserve, 6);
    if (flat) assert.equal(control.duelScene, undefined);
    else assert.equal(control.duelScene.exchange.phase, undefined);
    const settings = '&mutation=chance&stance=24&focus=0&rig=disrupt_core&motion=low&hints=0';
    await p.goto(url + paper + settings);
    await ready();
    const other = new URL(await p.getByTestId('paper-compare').getAttribute('href'));
    const expected = new URL(url + anatomy + (flat ? '&duel3d=ps2-paper' : '&sprite=paper') + settings);
    assert.deepEqual(Object.fromEntries(other.searchParams), Object.fromEntries(expected.searchParams));
    assert.deepEqual(await saves(), before, '试验、重开、刷新均不得改写原存档');
    await p.getByRole('button', { name: '返回菜单' }).click();
    await p.waitForURL(url);
    await p.getByTestId('spectrum-title').waitFor();
    // As in S10 the title upgrades an old partial profile on its first read.
    const migrated = await saves();
    assert.deepEqual(migrated.slice(1), [null, null]);
    assert.deepEqual(JSON.parse(migrated[0]), {
      unlocked: true, supplyPoints: 178, extractions: 2, deepExtractions: 0,
      maxLockdownUnlocked: 1, bestLockdownCleared: 0, stash: [],
      upgrades: { packTier: 0, safePocketTier: 0, barterTier: 0, bladeTier: 0 },
    });
    // No focus key or time dilation. Track a moving eye on a smaller page,
    // then back out of the first swing and crouch into the second.
    await p.setViewportSize({ width: 960, height: 540 });
    await p.goto(url + paper + '&focus=0&motion=low');
    await enter();
    const manual = async part => {
      // Keep 550 ms between steps. Bring the pistol up 80 ms later for knees.
      // Otherwise the smaller 2D mouse correction can cross the steady-aim
      // threshold (.85) and roll the focused version of the fifth shot.
      if (part === 'legs') await step(80);
      await ads();
      await step(part === 'legs' ? 470 : 550);
      for (let n = 0; n < 3; n++) {
        const left = (await read()).duelScene.exchange.eyes.find(pt => pt.side === 'left');
        await aimAt(p, part === 'eye' ? { x: left.x * 960, y: left.y * 540 }
          : await p.evaluate(() => window.__fpsRunDebug().combat.partPoint('E1', 'legs')));
        await step(20, 10);
      }
      const s = await read();
      assert.equal(s.focusTarget?.aligned, undefined);
      if (part === 'legs') assert.ok(s.combat.focusProgress < .85);
      assert.equal(s.duelScene.part, part === 'legs' ? 'legs' : 'head');
      if (part === 'eye') {
        assert.equal(s.duelScene.eye, 'left');
        await capture('manual');
      }
      await fire();
      await step(300);
    };
    await key('r');
    await step(1800);
    await rounds(manual);
    const manualRun = (await read()).combat;
    assert.deepEqual([manualRun.ammo.mag, manualRun.stats.shotsFired, manualRun.stats.legHits, manualRun.hp],
      [1, 9, 9, 88]);
    await manual('eye');
    assert.equal((await read()).duelScene.exchange.eye, 'left');
    await step(2900);
    for (const action of ['s', 'e']) {
      let s = await read();
      for (let n = 0; !s.combat.enemies[0]?.chargeMs && n < 40; n++) {
        await step(100);
        s = await read();
      }
      const enemy = s.combat.enemies[0];
      assert.equal(enemy.attack?.height, 'low');
      await down(action);
      await step(enemy.attack.windupMs + 40 - enemy.chargeMs, 10);
      await up(action);
      const { combat } = await read();
      assert.deepEqual([combat.hp, combat.knife], [action === 's' ? 88 : 68, 6]);
    }
    await p.setViewportSize({ width: 1280, height: 720 });
    // The close-up standing chop can put both knees below the initial
    // sights. Keep S09's weapon-hand interrupts and leg openings usable.
    for (const [suffix, number, part, hp, mag, kick] of [
      ['&stance=24&hints=0&motion=low', '4', 'legs', 987, 0, true],
      ['&rig=stagger_muzzle', '4', 'legs', 986, 0, false],
      ['&rig=disrupt_core', '2', 'hand', 976, 2, false],
    ]) {
      await p.goto(url + paper + suffix);
      await enter();
      await ads();
      await step(3850);
      const target = await acquire(number);
      assert.ok(target.combat.enemies[0].chargeMs > 0);
      assert.equal(target.duelScene.part, part);
      await fire();
      await step(210);
      const hit = await read(), foe = hit.combat.enemies[0];
      assert.deepEqual([foe.recentHitPart, foe.hp, hit.combat.ammo.mag, hit.combat.kickReady],
        [part, hp, mag, kick], suffix);
      assert.ok(!hit.duelScene.exchange.eye && !hit.duelScene.exchange.torn);
      if (kick) assert.equal(hit.visorHud.prompt, '');
    }
    await p.goto(url + paper);
    await enter();
    // Exercise S09's knife reach and actual crate polygons through both adapters.
    await key('t');
    await key('v');
    await step(120, 10);
    const miss = (await read()).combat;
    assert.deepEqual([miss.knife, miss.enemies[0].hp], [60, 1000]);
    await key('t');
    await down('w');
    await step(760);
    await up('w');
    for (let i = 0; i < 2; i++) {
      await aimAt(p, await p.evaluate(() => window.__fpsRunDebug().combat.partPoint('E1', 'body')));
      await step(20, 10);
    }
    await key('v');
    await step(70, 10);
    const stab = await read();
    assert.deepEqual([stab.combat.knife, stab.combat.enemies[0].hp], [58, 986]);
    if (flat) assert.match(stab.handPose, /enemy/);
    await capture('stab');
    await key('t');
    await down('a');
    await step(800);
    await up('a');
    await down('w');
    await step(520);
    await up('w');
    await turnMouse(p, -230, 217);
    await step(60);
    await key('v');
    await step(110);
    assert.deepEqual((await read()).combat.cover, [[0, 60], [1, 100]]);
    await step(530);
    await ads();
    await step(550);
    await fire();
    const covered = (await read()).combat;
    assert.deepEqual(covered.cover, [[0, 36], [1, 100]]);
    assert.equal(covered.enemies[0].hp, 1000);
    await key('t');
    await step(200);
    await mark();
    await p.evaluate(() => window.__fpsVirtualLock.exit());
    await p.getByRole('button', { name: '返回菜单' }).click();
    await p.waitForURL(url);
    await p.reload();
    assert.deepEqual(await saves(), migrated);
    assert.deepEqual(flat ? meshes : sheets, []);
    assert.deepEqual(errors, []);
  } catch (err) {
    await capture('failure');
    const s = await read().catch(() => null);
    console.log(flat ? 'S14' : 'S13', s?.focusTarget, s?.handPose, s?.duelScene?.exchange, s?.combat?.enemies?.[0]?.hp, s?.combat?.stats?.shotsFired, errors);
    throw err;
  } finally { await p.close(); }
}
