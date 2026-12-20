// Black-box release playthrough: only visible controls, mouse, keyboard and canvas pixels.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const [url, route = 'direct', width = '1280'] = process.argv.slice(2);
const dir = process.env.RUINALIKE_SHOTS ?? 'dist/shots';
fs.mkdirSync(dir, {recursive:true});
const browser = await chromium.launch();
const p = await browser.newPage({viewport: { width: +width, height: +width === 900 ? 600 : +width*9/16 }, reducedMotion: 'reduce'});
p.setDefaultTimeout(4500);
const errors = [];
p.on('pageerror', e => errors.push(e.message));
p.on('console', m => {if (m.type() === 'error') errors.push(m.text())});
p.on('response', r => {if (r.status() >= 400) errors.push(r.url())});
const id = name => p.getByTestId(name);
const click = name => id(name).click();
const key = name => p.keyboard.press(name);
const wait = ms => p.waitForTimeout(ms);
const shot = name => p.screenshot({path: dir+'/'+route+'-'+name+'.png'});
async function settle() {
  await wait(160);
  for (let i=0; i<10; i++) {
    const button = p.locator('[data-testid=acquire-confirm-btn]:visible, [data-testid=narrative-beat-continue]:visible').first();
    if (!await button.isVisible()) break;
    await button.click();
    await wait(100);
  }
}
async function exitSpot(name) {
  if (!await id('iso-scene-stage').isVisible()) await click('map-enter-scene-btn');
  await click('iso-scene-pin-lr_exit_' + name);
  await settle();
}
async function travel(room, viaExit) {
  console.log('travel', room);
  if (viaExit) {
    await exitSpot(viaExit);
  } else if (await id('iso-scene-stage').isVisible()) {
    await click('iso-scene-open-map');
  }
  await id('iso-scene-stage').waitFor({state:'hidden'});
  if (room === 'reception') {
    assert.equal(await p.locator('.iso-pin').count(), 2);
    await id('cinematic-title-card').waitFor({state:'hidden'});
    await shot('fog');
    const reception = id('iso-pin-reception');
    const before = await reception.boundingBox();
    await p.mouse.move(65,100);
    await p.mouse.down();
    await p.mouse.move(105,105);
    await p.mouse.up();
    await wait(90);
    assert.ok((await reception.boundingBox()).x > before.x + 30);
  }
  await click('iso-pin-'+room);
  await settle();
}
async function spot(name) {
  if (!await id('iso-scene-stage').isVisible()) await click('map-enter-scene-btn');
  await click('iso-scene-pin-lr_spot_'+name);
  await settle();
}

const canvas = id('depth-combat-canvas');
const confirm = id('depth-combat-confirm-btn');
// Locate health bars on screen. Their dark tracks stay visible as enemies take damage.
async function target() {
  return canvas.evaluate(el => {
    const {data} = el.getContext('2d').getImageData(0,0,960,580);
    const hits = [];
    for (let y=84;y<475;y+=2) {
      let start = 0, gap = false;
      for (let x=175;x<800;x++) {
        const i=(y*960+x)*4;
        const r=data[i],g=data[i+1],b=data[i+2];
        if ((r===34 && g===197 && b===94) || (r===239 && g===68 && b===68) || (start && Math.abs(r-30)<=3 && Math.abs(g-41)<=3 && Math.abs(b-59)<=4)) {
          if (!start) start=x;
          gap = false;
        } else if (start && !gap) {
          gap = true;
        } else {
          if (start && x-start>=58 && x-start<110) hits.push({x:(x+start)/2,y,w:x-start});
          start=0;
        }
      }
    }
    const bar = hits.find(a => a.x>662) ?? hits[0];
    if (!bar) return null;
    const mid = Math.abs(bar.x-480)<35;
    const far = bar.x>662;
    const top = bar.y+(mid || far ? 34 : 16);
    const height = mid ? Math.max(180,bar.w*2.46) : Math.max(132,bar.w*2.72);
    return [bar.x, top+height*(top>290 ? .05 : .13)];
  });
}
async function fire() {
  const aim = await target();
  if (!aim) return;
  const box = await canvas.boundingBox();
  const [x,y]=aim;
  await p.mouse.click(box.x+x*box.width/960,box.y+y*box.height/580);
}
async function fight(stage) {
  await canvas.waitFor();
  await wait(420);
  await shot(stage);
  await p.mouse.down({button:'right'});
  for (let i=0;i<40 && !await confirm.isVisible();i++) {
    if (i===0 || i===10 || i===22) {
      await key('r');
      await wait(1640);
    }
    if (i===12 && stage==='store') await key('2');
    if (i===15 && stage==='store') await key('1');
    await wait(600);
    if (await confirm.isVisible()) break;
    await fire();
    await wait(265);
    await key('e');
    if (i%5===4) await key('h');
  }
  await p.mouse.up({button:'right'});
  await confirm.waitFor();
  const result = await id('depth-combat-result-overlay').innerText();
  console.log(stage,result);
  assert.match(result,/肃清|胜利/);
  await confirm.click();
  await settle();
}

try {
  await p.goto(url);
  await id('btn-start-game').waitFor();
  assert.ok(await p.evaluate(()=> !window.__ruinalikeLite && !window.__depthCombatActive && !window.render_game_to_text));
  await click('btn-start-game');
  await settle();
  await id('cinematic-title-card').waitFor({state:'hidden'});
  await shot('exit');
  await travel('reception', 'hall_west');
  await id('iso-scene-pin-lr_spot_rec_spray').waitFor();
  if (route!=='loss' && route!=='empty') await spot('rec_spray');
  await travel('south', 'rec_south');
  await travel('ops', 'south_ops');
  await spot('ops_window');
  await travel('entry');
  await canvas.waitFor();
  if (route==='evac') {
    await key('q');
    await p.keyboard.down('w');
    await confirm.waitFor({timeout:9000});
    await p.keyboard.up('w');
    await shot('retreat');
    assert.match(await id('depth-combat-result-overlay').innerText(),/撤离/);
    await confirm.click();
    await settle();
    assert.equal(await canvas.isVisible(),false);
    const stage = await id('iso-scene-stage').isVisible();
    const mapBtn = await id('map-enter-scene-btn').isVisible();
    assert.ok(stage || mapBtn, 'exploration must resume after evac confirm');
    await shot('after-evac');
  } else if (route==='empty') {
    const box = await canvas.boundingBox();
    const waste = async (count,interval) => {
      for (let i=0;i<count;i++) {
        await p.mouse.click(box.x+18,box.y+16);
        await wait(interval);
      }
    };
    await waste(8,310);
    await key('r');
    await wait(1700);
    await waste(6,310);
    await key('2');
    // Allow for a throw interrupting a shot while dumping the last shells.
    await waste(5,950);
    await key('q');
    await p.keyboard.down('w');
    await confirm.waitFor({timeout:8000});
    await p.keyboard.up('w');
    await shot('empty');
    await confirm.click();
    await settle();
    await shot('reserve');
    assert.match(await id('depth-combat-hud-slot').innerText(),/9mm\s*4.*霰弹\s*0/);
  } else if (route==='loss') {
    await confirm.waitFor({timeout:65000});
    await confirm.click();
    await id('run-ending').waitFor();
    await shot('defeat');
    await click('ending-load');
    await click('load-slot-auto');
    await settle();
    await travel('entry');
    await confirm.waitFor({timeout:65000});
    await confirm.click();
    await click('ending-restart');
    await id('iso-scene-pin-lr_spot_hall_desk').waitFor();
  } else {
    if (route==='bypass') {
      await wait(12400);
      await fire();
      await wait(530);
      await key('q');
      await p.keyboard.down('w');
      await confirm.waitFor({timeout:8000});
      await p.keyboard.up('w');
      await shot('retreat');
      assert.match(await id('depth-combat-result-overlay').innerText(),/撤离/);
      await confirm.click();
      await settle();
      await key('b');
      await id('grid-case-tray-first_aid_spray').getByText('服用').click();
      await key('Escape');
      await spot('entry_guard');
    }
    await fight('entry');
    const walked = ['entry'];
    const nextWingRoom = async () => {
      if (!await id('iso-scene-stage').isVisible()) await click('map-enter-scene-btn');
      const candidates = {
        entry: {service_corridor:'exit_entry_service',supply_cache:'exit_entry_supply_cache',switchroom:'exit_entry_switchroom'},
        service_corridor: {supply_cache:'exit_service_cache',switchroom:'maze_service_corridor_switchroom',gate:'exit_service_gate'},
        switchroom: {service_corridor:'maze_switchroom_service_corridor',supply_cache:'maze_switchroom_supply_cache',gate:'exit_switchroom_gate'},
        supply_cache: {service_corridor:'exit_cache_service',switchroom:'maze_supply_cache_switchroom',gate:'exit_cache_gate'},
      };
      for (const [room,exit] of Object.entries(candidates[walked.at(-1)])) {
        const pin = 'iso-scene-pin-lr_'+exit;
        if (walked.includes(room) || !await id(pin).isVisible()) continue;
        await click(pin);
        await settle();
        await travel(room);
        walked.push(room);
        return;
      }
      throw new Error('No exit from '+walked.join('/'));
    };
    if (route==='direct') {
      while (!walked.includes('supply_cache')) await nextWingRoom();
      await spot('cache_box');
      await key('t');
      await shot('supplies');
      await key('x');
      await key('x');
      await key('b');
      await id('grid-case-tray-laser_sight').locator('button').first().click();
      for (let n=0;n<3;n++) await key('r');
      const box=await id('grid-case-canvas').boundingBox();
      const point=(x,y)=>[box.x+(42+x*56)*box.width/420,box.y+(42+y*56)*box.height/308];
      await p.mouse.click(...point(0,2));
      await click('grid-case-craft-craft_mixed_herb');
      await p.mouse.click(...point(1,3));
      await p.mouse.move(...point(1,3));
      await p.mouse.down();
      await p.mouse.move(...point(1,4),{steps:6});
      await p.mouse.up();
      await wait(80);
      await shot('case');
      assert.match(await p.locator('.grid-case-mods').innerText(),/0.70/);
      await key('Escape');
    } else await travel('short_glass', 'entry_glass');
    if (route==='direct') {
      while (!walked.includes('gate')) await nextWingRoom();
    } else {
      await travel('gate', 'glass_gate');
    }
    await spot('gate_office_combat');
    await key('Space');
    await click('speed-1');
    await key('1');
    await key('3');
    await click('enemy-E1');
    await key('Escape');
    await click('target-E1-body');
    const selectPistol=async()=>{
      const rect=await id('grid-case-canvas').boundingBox();
      await p.mouse.click(rect.x+42*rect.width/420,rect.y+42*rect.height/308);
    };
    await selectPistol();
    await click('enemy-E3');
    await click('target-E3-body');
    await click('enemy-E1');
    await click('target-E1-head');
    await click('track-toggle');
    await wait(3200);
    await key('Space');
    await selectPistol();
    await click('enemy-E3');
    await click('target-E3-hand');
    await shot('office');
    await key('Space');
    await wait(1700);
    await key('Space');
    await selectPistol();
    await click('enemy-E3');
    await click('target-E3-body');
    await click('enemy-E2');
    await click('target-E2-head');
    await key('Space');
    await id('track-close').waitFor({timeout:12000});
    assert.match(await id('track-report').innerText(),/办公室通路已打开/);
    await click('track-close');
    await settle();
    await travel('office');
    await spot('office_record');
    await click('iso-scene-open-map');
    assert.equal(await id('iso-road-r_office_hall_spade').count(), 0);
    await spot('office_spade');
    await click('iso-scene-open-map');
    await id('iso-road-r_office_hall_spade').waitFor();
    assert.equal(await id('iso-road-r_gate_store').count(), 0);
    if(route!=='quick') {
      await travel('gate');
      await key('m');
      await wait(250);
      await shot('map');
      for (let i=0;i<6;i++) await p.getByRole('button',{name:'-',exact:true}).click();
      await wait(180);
      await shot('compact');
      assert.equal(await p.locator('.iso-map-world').getAttribute('data-zoom-tier'),'compact');
      const collisions = await p.evaluate(() => {
        const rects = selector => [...document.querySelectorAll(selector)].map(el=>el.getBoundingClientRect()).filter(r=>r.width);
        const occupied = rects('.iso-pin');
        return rects('.iso-lock-badge,.iso-hazard-badge').filter(b=>{
          const overlap = occupied.some(a=> Math.min(a.right,b.right)>Math.max(a.left,b.left)+1 &&
            Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+1);
          occupied.push(b);
          return overlap;
        }).length;
      });
      assert.equal(collisions,0);
      await p.getByRole('button',{name:'居中', exact:true}).click();
      if(route==='direct') {
        await spot('gate_store_combat');
        await fight('store');
      } else await travel('maint_duct', 'gate_maint');
      await travel('store', route==='direct' ? undefined : 'maint_store');
      await click('iso-scene-open-map');
      assert.equal(await id('iso-road-r_gate_store').count(), route==='direct' ? 1 : 0);
      await shot('opened');
      await spot('store_106');
      await travel('dark', 'store_dark');
      await spot('dark_sink');
    }
    await travel('hall');
    await click('btn-open-save');
    await click('save-slot-slot-1');
    await click('save-modal-close');
    await click('btn-open-load-hud');
    await click('load-slot-slot-1');
    await settle();
    await spot('hall_desk');
    await click('narrative-choice-0');
    await id('run-ending').waitFor();
    assert.match(await id('run-ending').innerText(),route==='quick'?/安全撤离/:/完美撤离/);
    await shot('ending');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS',route,width);
} catch (e) {
  await shot('error');
  console.error(errors);
  throw e;
} finally {
  await browser.close();
}
