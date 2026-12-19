import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import yaml from 'yaml';
import { DepthCombatCatalogSchema } from '../packages/schema/combat.ts';
import { BeltFight,trialBoard,trialLoad } from '../packages/modules/depth-combat/engine/belt.ts';
import { GridCaseCatalogSchema } from '../packages/schema/grid-case.ts';
import { Track } from '../packages/modules/depth-combat/engine/track.ts';

const read = (name:string) => yaml.parse(fs.readFileSync(new URL('../games/rpd-last-roll/'+name+'.yaml',import.meta.url),'utf8'));
const enc = DepthCombatCatalogSchema.parse(read('combat')).encounters.enc_office_guard;
function fixed() {
  return new Track(enc,['A','B'].map(uid=>({uid,name:uid,active:true,progress:0,damage:20,range:12,cooldown:1500,delay:0,status:'',shots:0})));
}
test('track: no input first axe at 5 s and melee at 5.5 s; pause freezes both',()=>{
  const f = new Track(enc,[]);
  f.toggle();
  f.advance(4999);
  assert.equal(f.hp,100);
  f.toggle();
  f.advance(10000);
  assert.equal(f.time,4990);
  f.toggle();
  f.advance(1);
  assert.equal(f.hp,75);
  f.advance(500);
  assert.equal(f.hp,60);
});
test('track: individual orders survive focus changes until rally or death',()=>{
  const f=fixed();
  f.aim('E3','hand','B');
  f.aim('E2','legs');
  assert.equal(f.guns[1].order?.enemy,'E3');
  f.rally();
  assert.equal(f.guns[1].order,undefined);
  f.aim('E1','body','A');
  f.foes[0].hp=20;
  f.toggle();
  f.advance(1500);
  assert.equal(f.guns[0].order,undefined);
  assert.equal(f.foes[1].hp,50);
});
test('track: time partition leaves command replay unchanged',()=>{
  const run=(step:number)=>{
    const f=fixed();
    f.aim('E1','legs');
    f.aim('E3','hand','B');
    f.toggle();
    for(let i=0;i<6000;i+=step) f.advance(Math.min(step,6000-i));
    return f;
  };
  assert.deepEqual(run(17),run(75));
  assert.equal(run(17).interrupts,1);
});

const catalog=GridCaseCatalogSchema.parse(read('grid-case'));
function trial(index:number){
  return new BeltFight(enc,trialBoard(catalog,index),trialLoad(catalog,index));
}
test('belt: rotated footprint, star eligibility, storage and tray',()=>{
  const b=trialBoard(catalog,1);
  const knife=b.placed.find(i=>i.id==='combat_knife')!;
  const make=()=>new BeltFight(enc,b,trialLoad(catalog,1));
  assert.deepEqual(make().guns.map(g=>[g.cooldown,g.stamina]),[[1200,0],[800,12]]);
  assert.ok(b.moveOnBoard(knife.uid,1,2,1).ok);
  assert.ok(!b.inBelt(b.placed.find(i=>i.uid===knife.uid)!));
  assert.equal(make().guns.length,1);
  assert.ok(b.moveOnBoard(knife.uid,4,1,0).ok);
  assert.equal(make().guns.length,1);
  assert.ok(b.moveOnBoard(knife.uid,3,1,1).ok);
  assert.equal(make().guns[1].stamina,16);
  b.moveToTray(knife.uid);
  assert.equal(make().guns.length,1);
});
test('belt: only one of two pistols can spend the last round',()=>{
  const b=trial(0);
  b.ammo.pistol=1;
  b.toggle();
  b.advance(1500);
  assert.deepEqual(b.guns.map(g=>g.shots),[1,0]);
  assert.equal(b.ammo.pistol,0);
  assert.equal(b.guns[1].status,'缺弹');
});
test('belt: grip cap, frozen charge and swap delay survive repeated pause',()=>{
  const b=trial(2);
  const [long,short]=b.guns;
  b.hold(short.uid);
  assert.equal(short.active,false);
  assert.equal(trial(3).used,3);
  b.toggle();
  b.advance(810);
  b.toggle();
  b.hold(long.uid);
  b.hold(short.uid);
  b.toggle();
  b.advance(100);
  b.toggle();
  b.hold(short.uid);
  b.hold(short.uid);
  b.toggle();
  b.advance(250);
  assert.equal(short.progress,0);
  assert.equal(long.progress,810);
  b.advance(10);
  assert.equal(short.progress,10);
});
