import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: {width: 1120,height:760} });
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  await page.clock.install();
  await page.goto(new URL('./duel.html',import.meta.url).href);
  await page.clock.pauseAt(new Date(Date.now()+1000));
  const advance = ms=>page.evaluate(t=>{advanceTime(t);return JSON.parse(render_game_to_text())},ms);
  const choose = async (name,ms=1420)=>{
    await page.getByRole('button',{name,exact:true}).click({force:true});
    return advance(ms);
  };
  const down=k=>page.keyboard.down(k), up=k=>page.keyboard.up(k);
  const dash=async k=>{await down(k);await page.keyboard.press('Space');await up(k)};
  const result=async (ms,str)=>assert.equal((await advance(ms)).result,str);
  assert.equal((await choose('直刺')).phase,'warn');
  await down('a');await advance(300);await up('a');
  await result(800,'移出攻击区');
  await choose('宽劈');await dash('d');
  assert.equal((await advance(250)).x,.85);
  await result(1000,'移出攻击区');
  await choose('高扫');await page.keyboard.press('e');
  await result(1350,'蹲伏避开高扫');
  await choose('低扫');await page.keyboard.press('e');
  await result(1300,'受击 · 蹲伏挡不住低扫');
  await choose('低扫');await down('Space');await down('a');
  assert.equal((await advance(90)).dash,0);await up('a');
  await result(1200,'格挡成功');await up('Space');
  await choose('直刺',2350);await down('Space');
  await result(140,'精准弹反');await up('Space');
  for(const key of ['a','d']){
    await choose('宽劈',0);await down(key);
    assert.equal(Math.abs((await advance(1450)).x),1.2);
    await page.keyboard.press('Space');await up(key);
    await result(1250,'受击 · 身体仍在攻击区');
  }
  await choose('轮换',0);await down('Shift');await down('d');
  const slow=await advance(300);assert.equal(slow.focus,1);assert.ok(slow.x<.3);
  await page.keyboard.press('Space');assert.equal((await advance(100)).focus,0);
  assert.equal((await advance(350)).spread,6);
  await up('d');assert.equal((await advance(10)).spread,2);await up('Shift');
  await page.keyboard.press('r');await advance(2100);
  const r=await page.locator('canvas').boundingBox();
  await page.mouse.move(r.x+r.width/2,r.y+r.height*.48);
  await page.mouse.down({button:'right'});await advance(220);
  await page.mouse.click(r.x+r.width/2,r.y+r.height*.48);
  assert.equal((await advance(10)).hits,1);
  await page.mouse.up({button:'right'});
  await page.keyboard.press('Enter');const paused=await advance(5000);
  assert.equal(paused.running,false);assert.equal(paused.phase,'warn');
  await page.keyboard.press('Enter');assert.equal((await advance(1600)).move,'宽劈');
  assert.deepEqual(errors,[]);
  console.log('PASS 单敌攻防、连续位移、瞄准射击、暂停和轮换');
} finally {await browser.close()}
