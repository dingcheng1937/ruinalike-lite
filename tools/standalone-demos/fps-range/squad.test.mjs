import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch()
try {
 const p=await browser.newPage({viewport:{width:1120,height:760}})
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 await p.clock.install()
 await p.goto(new URL('./squad.html',import.meta.url).href)
 await p.clock.pauseAt(new Date(Date.now()+1000))
 const step=ms=>p.evaluate(ms=>{advanceTime(ms);return JSON.parse(render_game_to_text())},ms)
 const select=async name=>{
   await p.getByRole('button',{name,exact:true}).click({force:true})
   return step(0)
 }
 for(const name of ['左贴边','右贴边','重叠','轮换']){
   let s=await select(name)
   if(name.includes('贴边'))assert.equal(s.squad[0].state,'回场')
   if(name==='重叠')assert.ok(s.squad.some(f=>f.state==='避让'))
   s=await step(32000)
   console.log(name,s.turn,s.phase)
   assert.ok(s.turn>=6,JSON.stringify(s.squad))
   assert.ok(s.history.every(row=>row[2]>=.4))
   assert.equal(s.damage,s.turn+Number(s.phase==='recover'))
   assert.equal(new Set(s.history.map(row=>row[1])).size,5)
 }
 await select('投斧')
 let s=await step(1980)
 assert.ok(s.flight,JSON.stringify(s))
 const to=s.flight.to
 // Force a lost line of sight after release to verify that the projectile survives.
 await p.evaluate(()=>{active.a=-2;active.z=2})
 await p.keyboard.down('d')
 await p.keyboard.press('Space')
 s=await step(230)
 assert.equal(s.flight.to,to);assert.equal(s.frame.f.inView,false)
 await p.keyboard.up('d')
 assert.equal((await step(600)).result,'移出攻击区')
 await select('轮换')
 s=await step(1150)
 assert.equal(s.phase,'warn')
 await p.evaluate(()=>{active.a=-2;active.z=2})
 s=await step(100)
 assert.equal(s.phase,'recover')
 assert.equal(s.damage,0)
 assert.equal(s.result,'视线受阻 · 收招')
 await select('轮换')
 for(let i=0;i<25;i++){
   const k=i%2?'a':'d'
   await p.keyboard.down(k)
   if(i%3===0)await p.keyboard.down('Shift')
   s=await step(940)
   await p.keyboard.up('Shift');await p.keyboard.up(k)
   assert.ok(s.squad.filter(f=>f.state==='起手').length<=1)
   if(s.phase==='warn')assert.ok(s.frame.f.visible)
 }
 assert.ok(s.turn>=4,JSON.stringify(s))
 assert.deepEqual(errors,[])
 console.log('PASS 三敌轮换、恢复可见、投斧落点与持续移动')
} finally {await browser.close()}
