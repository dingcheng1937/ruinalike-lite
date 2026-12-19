import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import yaml from 'yaml';
import { DepthCombatCatalogSchema } from '../packages/schema/combat.ts';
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
