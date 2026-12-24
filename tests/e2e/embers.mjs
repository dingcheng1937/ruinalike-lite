import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const url = process.argv[2] || 'http://127.0.0.1:5199/embers.html';
const browser = await chromium.launch();
const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
p.setDefaultTimeout(3500);
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
const shot = async (name) => p.screenshot({ path: 'artifacts/embers/' + name + '.jpg' });
const state = () => p.evaluate(() => JSON.parse(window.render_game_to_text()));
const click = async (name) => p.getByRole('button', { name, exact: true }).first().click();
const fight = async () => {
  await p.click('#fight');
  await p.waitForSelector('canvas');
};
async function advance(actions) {
  return p.evaluate((actions) => {
    const read = () => JSON.parse(window.render_game_to_text());
    const game = document.querySelector('canvas');
    function mouse(type, button, enemyIndex) {
      const screen = read().arena.enemies[enemyIndex]?.screen;
      game.dispatchEvent(
        new MouseEvent(type, {
          button,
          bubbles: true,
          clientX: screen?.x ?? 640,
          clientY: screen ? screen.y + screen.h * 0.51 : 350,
        }),
      );
    }
    for (const a of actions) {
      if (typeof a === 'number') window.advanceTime(a);
      else if (a === 'aim') mouse('mousedown', 2);
      else if (a === 'lower') mouse('mouseup', 2);
      else if (a[0] === '+' || a[0] === '-')
        window.dispatchEvent(
          new KeyboardEvent(a[0] === '+' ? 'keydown' : 'keyup', { code: a.slice(1) }),
        );
      else if (a === 'shoot') {
        const enemies = read().arena.enemies;
        const idx = enemies
          .map((e, i) => [e, i])
          .filter(([e]) => e.hp)
          .sort(([a], [b]) => a.z - b.z)[0]?.[1];
        mouse('mousedown', 0, idx);
        mouse('mouseup', 0, idx);
      } else if (Array.isArray(a)) {
        mouse('mousedown', 0, a[0]);
        window.advanceTime(a[1]);
        mouse('mouseup', 0, a[0]);
      }
    }
    return read();
  }, actions);
}
try {
  await mkdir('artifacts/embers', { recursive: true });
  await p.goto(url);
  await p.locator('input').fill('211');
  await p.click('#begin');
  for (const id of ['knife', 'bow', 'arrow']) await p.click('#make-' + id);
  await click('配装 · 弓');
  await shot('first');
  await fight();
  await advance([1400, 'aim', 240, [0, 850], 250, [0, 850], 350, 3200]);
  assert.equal((await state()).run.step, 1);
  for (const id of ['cross', 'bolt', 'med']) await p.click('#make-' + id);
  await click('预装弩矢');
  await click('配装 · 弩');
  await fight();
  let st = await advance([
    1400,
    'aim',
    260,
    [1, 20],
    150,
    '+KeyR',
    '-KeyR',
    2120,
    [0, 20],
    230,
    '+KeyV',
    '-KeyV',
    350,
  ]);
  if (st.arena?.enemies.some((e) => e.hp))
    st = await advance(['+KeyW', 500, '-KeyW', '+KeyV', '-KeyV', 400]);
  st = await advance([3300]);
  assert.equal(st.run.step, 2, JSON.stringify(st));
  let beforeFinal;
  for (let wave = 2; wave <= 4; wave++) {
    await p.locator('.supply button').first().click();
    await p.click('#make-ammo');
    await p.locator('button').filter({ hasText: '装填手枪' }).click();
    if (wave === 2) {
      await click('改装');
      await p.locator('.recipe').filter({ hasText: '快拔机构' }).click();
      await click('配件');
      await p.locator('.recipe').filter({ hasText: '激光瞄具' }).click();
    }
    await click('配装 · 枪');
    if (wave === 4) beforeFinal = (await state()).run;
    await fight();
    await advance([1400, 'aim', 220]);
    if (wave === 2) await shot('armed');
    const volley = Array.from({ length: [4, 6, 6][wave - 2] }, () => ['shoot', 350]).flat();
    st = await advance(volley);
    if (wave === 4) st = await advance(['+KeyR', '-KeyR', 1850, 'shoot', 360, 'shoot', 350]);
    st = await advance([3400]);
    console.log('wave', wave, st.page, st.run.step, st.run.kills, st.run.hp);
    assert.equal(st.run.step, Math.min(4, wave + 1), JSON.stringify(st));
  }
  assert.equal(st.page, 'win', JSON.stringify(st));
  await shot('win');
  await click('返回主页');
  // Replay the same supplies against both alternative bosses, isolating their defenses.
  for (const variant of ['盾卫', '再生']) {
    await p.evaluate((run) => localStorage.setItem('survival-demo-v3', JSON.stringify(run)), {
      ...beforeFinal,
      variant,
    });
    await p.reload();
    await click('继续整备');
    await fight();
    const boss = (await advance([1400, 'aim', 240, [1, 10], 600])).arena.enemies[1];
    if (variant === '盾卫') assert.equal(boss.shield, 98);
    else assert.equal(boss.hp, 59);
    await p.keyboard.press('Escape');
    await click('返回主页 · 读档回到战前');
  }
  for (const id of ['knife', 'bow', 'cross', 'gun']) {
    await p.click('#build-' + id);
    assert.equal((await state()).run.main, id);
    await fight();
    await advance([1500, '+Escape', '-Escape']);
    assert.ok((await state()).paused);
    await click('继续行动');
    if (id === 'gun') {
      st = await advance([
        'aim',
        220,
        [0, 10],
        130,
        'lower',
        '+KeyS',
        '+KeyE',
        6300,
        '-KeyS',
        '-KeyE',
      ]);
      assert.equal(st.run.retreats, 1, JSON.stringify(st));
      assert.equal(st.run.saved[0].hp, 20);
      await p.reload();
      await click('继续整备');
      await fight();
      assert.equal((await state()).arena.enemies[0].hp, 20);
    }
    await advance([60000]);
    assert.equal((await state()).page, 'dead');
    await click('返回主页');
  }
  assert.deepEqual(errors, []);
  console.log(
    'PASS · crafting, 5 encounters, victory, 4 quick starts, pause, retreat, reload, death',
  );
} catch (err) {
  console.error(errors);
  await shot('failure');
  throw err;
} finally {
  await browser.close();
}
