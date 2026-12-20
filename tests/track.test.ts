import {AttacheCaseBoard} from '../packages/shared/case/engine/case-board.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import yaml from 'yaml';
import { DepthCombatCatalogSchema } from '../packages/schema/combat.ts';
import { BeltFight,trialBoard,trialLoad } from '../packages/modules/depth-combat/engine/belt.ts';
import { GridCaseCatalogSchema } from '../packages/schema/grid-case.ts';
import { settleTrack } from '../packages/modules/depth-combat/engine/track-result.ts';
import { Track } from '../packages/modules/depth-combat/engine/track.ts';

const read = (name:string) => yaml.parse(fs.readFileSync(new URL('../games/rpd-last-roll/'+name+'.yaml',import.meta.url),'utf8'));
const enc = DepthCombatCatalogSchema.parse(read('combat')).encounters.enc_office_guard;
// Keep legacy Track/BeltFight fixtures independent of campaign health tuning.
enc.track!.enemies.infected.hp=60;
enc.track!.enemies.thrower.hp=75;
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
// Keep the original three-weapon fixture for placement and stack tests.
catalog.initialLoadout.placed=catalog.initialLoadout.placed.filter(i=>catalog.items[i.id].grip)
catalog.initialLoadout.tray=[];
function trial(index:number){
  const b=new BeltFight(enc,trialBoard(catalog,index),trialLoad(catalog,index));
  b.equipDefault();
  return b;
}
test('belt: rotated footprint, full pack star eligibility and tray',()=>{
  const b=trialBoard(catalog,1);
  const knife=b.placed.find(i=>i.id==='combat_knife')!;
  const make=()=>new BeltFight(enc,b,trialLoad(catalog,1));
  assert.deepEqual(make().guns.map(g=>[g.cooldown,g.stamina]),[[1200,0],[800,12]]);
  assert.ok(b.moveOnBoard(knife.uid,1,2,1).ok);
  assert.ok(b.inBelt(b.placed.find(i=>i.uid===knife.uid)!));
  assert.equal(make().guns.length,2);
  assert.ok(b.moveOnBoard(knife.uid,4,1,0).ok);
  assert.equal(make().guns.length,2);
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
  b.aim("E1","body");
  b.toggle();
  b.advance(100);
  b.toggle();
  b.hold(short.uid);
  b.hold(short.uid);
  b.aim("E1","body");
  b.toggle();
  b.advance(350);
  assert.equal(short.progress,0);
  assert.equal(long.progress,810);
  b.advance(10);
  assert.equal(short.progress,10);
});

test('melee waits at full cooldown for stamina, then spends only on impact',()=>{
  const b=trial(1);
  b.foes[0].distance=2;
  b.stamina=0;
  b.toggle();
  b.advance(990);
  const blade=b.guns[1];
  assert.deepEqual([blade.progress,blade.status,blade.shots,b.knife],[800,'缺体力',0,100]);
  b.advance(10);
  assert.deepEqual([blade.shots,b.knife,b.energyWait,b.stamina],[1,99,200,0]);
});

test('paused kick is reversible, checks reach and preserves remaining knockdown',()=>{
  const b=trial(1);
  const target=b.foes[0];
  b.toggle();
  b.toggle();
  b.orderAction('kick');
  b.orderAction('kick');
  assert.equal(b.pending,undefined);
  b.orderAction('kick');
  b.advance(5000);
  assert.equal(b.stamina,100);
  b.toggle();
  b.advance(10);
  assert.equal(b.kicks,0);
  target.distance=2;
  target.down=1500;
  b.orderAction('kick');
  b.advance(10);
  assert.deepEqual([b.kicks,target.down,target.distance,target.hp,b.stamina],[1,1490,5,25,65]);
  b.orderAction('kick');
  b.advance(10);
  assert.equal(b.kicks,1);
});

test('drink changes regen once, empty belt slot cannot be reused',()=>{
  const b=trial(1);
  b.stamina=10;
  const drink=b.supplies.find(i=>i.id==='training_drink')!;
  b.toggle();
  assert.equal(b.regen,12);
  b.orderAction(drink.uid);
  b.advance(10);
  assert.equal(b.regen,8);
  assert.equal(b.stamina,45.12);
  b.orderAction(drink.uid);
  b.advance(10);
  assert.deepEqual(b.consumed,[drink.uid]);
});

test('a melee blade cannot spend the same stamina as a kick',()=>{
  const b=trial(1);
  b.stamina=35;
  b.foes[0].distance=b.foes[1].distance=1.5;
  b.aim('E2','head',b.guns[1].uid);
  b.guns[1].progress=800;
  b.toggle();
  b.orderAction('kick');
  b.advance(10);
  assert.equal(b.guns[1].status,'缺体力');
  assert.equal(b.knife,100);
  assert.equal(b.kicks,1);
});

test('settlement removes only the consumed instance and keeps stored duplicates',()=>{
  const b=trial(1);
  const spare=b.board.addItemToTray('green_herb')[0];
  const herb=b.supplies.find(i=>i.id==='green_herb')!;
  b.hp=50;
  b.toggle();
  b.orderAction(herb.uid);
  b.withdraw();
  b.advance(3000);
  const r=settleTrack(b,{
    encounter:enc,encounterId:enc.id,playerHp:50,maxHp:100,knifeDurability:100,
    availableWeapons:['pistol'],medicalItems:[],enemiesSnapshot:null,
    ammo:{pistol:{mag:5,reserve:7},shotgun:{mag:3,reserve:2}},
  });
  assert.deepEqual(r.inventoryDelta,{green_herb:-1});
  assert.equal(r.nextHp,80);
  assert.ok(!r.layout.placed.some(i=>i.uid===herb.uid));
  assert.ok(r.layout.tray.some(i=>i.uid===spare.uid));
  assert.equal(r.remainingEnemies.length,3);
});

test('enemy damage precedes queued healing and automatic fire at equal time',()=>{
  const b=trial(1);
  b.hp=15;
  b.foes[0].distance=1.5;
  b.foes[0].charge=990;
  b.guns[0].progress=b.guns[0].cooldown;
  b.toggle();
  b.orderAction(b.supplies.find(i=>i.id==='green_herb')!.uid);
  b.advance(10);
  assert.equal(b.outcome,'defeated');
  assert.equal(b.consumed.length,0);
  assert.equal(b.ammo.pistol,12);
});

test('knowledge gates orders, shares only across one species and clears stale information',()=>{
  const f=trial(0);
  f.resetKnowledge(true);
  const [a,b,c]=f.foes;
  f.aim(a.uid,'legs');
  assert.equal(f.focus.part,'body');
  f.learn(a,'gait');
  f.aim(b.uid,'legs');
  assert.equal(f.focus.part,'legs');
  f.aim(c.uid,'legs');
  assert.equal(f.focus.enemy,b.uid);
  f.aim(a.uid,'legs',f.guns[0].uid);
  f.toggle();f.advance(1500);
  f.resetKnowledge(true);
  assert.equal(f.time,1500);
  assert.equal(f.focus.part,'body');
  assert.equal(f.guns[0].order,undefined);
  assert.equal(f.strikes.length,0);
  assert.equal(f.history.length,0);
});

test('simultaneous hits record actual losses and a distinct same-tick retarget',()=>{
  const f=trial(0);
  f.foes[0].hp=45;
  f.toggle();f.advance(3000);
  assert.deepEqual(f.strikes.map(s=>[s.seq,s.enemy,s.hp,s.time]),[
    [4,'E2',20,3000],[3,'E1',5,3000],[2,'E1',20,1500],[1,'E1',20,1500]]);
  assert.ok(f.strikes[1].effects.includes('击杀'));
  assert.notEqual(f.strikes[0].weapon,f.strikes[1].weapon);
  f.toggle();f.advance(5000);
  assert.equal(f.strikes.length,4);
});

test('invalid replacement preserves paused order and execution rechecks range',()=>{
  const f=trial(0);
  f.foes[0].distance=2;
  f.toggle();f.toggle();f.orderAction('kick');
  f.orderAction(f.supplies[0].uid);
  assert.equal(f.pending?.id,'kick');
  f.foes[0].distance=4;
  f.toggle();f.advance(10);
  assert.equal(f.kicks,0);
});

test('single intercept trades one bullet for the first axe and automatically rejoins',()=>{
  const b=trial(0);
  const e=b.foes[2],g=b.guns[1];
  b.toggle();b.advance(3500);b.toggle();
  assert.equal(b.eta(g),1000);
  assert.equal(e.spec.windup-e.charge,1500);
  b.intercept(e,g);
  assert.equal(b.current(g).part,'hand');
  b.toggle();b.advance(1000);
  assert.equal(b.interrupts,1);
  assert.equal(b.current(g),b.focus);
  b.advance(6000);
  assert.deepEqual([b.outcome,b.time,b.hp,b.ammo.pistol],['victory',9000,100,1]);
});
test('same-tick axe wins and hidden hands cannot be queued',()=>{
  const b=trial(0),e=b.foes[2],g=b.guns[0];
  b.toggle();b.advance(3500);
  g.progress=0;
  assert.equal(b.blockReason(g,e),'敌先结算');
  b.intercept(e,g);
  assert.equal(g.intercept,undefined);
  g.progress=1000;
  b.resetKnowledge(true);
  b.intercept(e,g);
  assert.equal(g.intercept,undefined);
  b.resetKnowledge(false);
  b.intercept(e,g);
  b.intercept(e,b.guns[1]);
  assert.equal(g.intercept,undefined);
  b.withdraw();
  assert.equal(b.guns[1].intercept,undefined);
});

test('weapons wait for both activation and explicit target',()=>{
  const b=new BeltFight(enc,trialBoard(catalog,0),trialLoad(catalog,0));
  b.toggle();
  b.advance(500);
  assert.equal(b.used,0);
  assert.equal(b.foes[0].distance,5.5);
  b.hold(b.guns[0].uid);
  b.advance(1600);
  assert.equal(b.guns[0].progress,0);
  assert.equal(b.ammo.pistol,12);
  b.aim('E2','body');
  b.advance(1500);
  assert.equal(b.foes[1].hp,40);
  assert.equal(b.foes[0].hp,60);
  assert.equal(b.ammo.pistol,11);
});

test('F kicks the selected staggered enemy independently of gun focus',()=>{
  const b=trial(0);
  b.foes[1].down=1600;
  b.toggle();
  b.orderAction('kick','E2');
  b.advance(10);
  assert.equal(b.foes[1].hp,25);
  assert.equal(b.focus.enemy,'E1');
  assert.equal(b.stamina,65);
  assert.equal(b.ammo.pistol,12);
});

test('campaign readies just one usable weapon and waits for an explicit target', () => {
  const b = new BeltFight(enc, trialBoard(catalog, 0), trialLoad(catalog, 0));
  b.readyWeapon();
  b.readyWeapon();
  b.toggle();
  b.advance(2000);
  assert.equal(b.used, 1);
  assert.equal(b.ammo.pistol, 12);
  b.aim('E1', 'body');
  b.advance(1500);
  assert.equal(b.ammo.pistol, 11);
  assert.equal(b.foes[0].hp, 40);
});
test('switch: only replace selected, preserve charge, never fire on input',()=>{
 const b=trial(2);
 const [long,short]=b.guns;
 b.toggle(); b.advance(810);
 assert.ok(b.switchTo(short.uid,long.uid));
 assert.equal(short.waiting,false);
 assert.equal(long.progress,810);
 assert.ok(b.switchTo(long.uid,short.uid));
 const ammo=b.ammo.shotgun;
 b.advance(b.eta(long)-10);
 assert.equal(b.ammo.shotgun,ammo);
 b.advance(10);
 assert.equal(b.ammo.shotgun,ammo-1);
 assert.equal(long.shots,1);
 assert.ok(b.switchTo(long.uid));
 assert.equal(long.progress,0);
 const two=trial(0);
 two.guns.push({...long,uid:'heavy',active:false});
 const before=structuredClone(two.guns);
 assert.equal(two.switchTo('heavy',two.guns[0].uid),false);
 assert.deepEqual(two.guns,before);
 assert.match(two.history[0],/仍缺 1/);
});


test('pack: carry contents, block spanning weapons and undo whole moves',()=>{
  const b=new AttacheCaseBoard(catalog);
  b.syncFromExploreInventory({hip_pouch:1,red_herb:1});
  const bag=b.bags[1];
  assert.equal(b.getUnlockedCount(),22);
  const herb=b.tray[0];
  assert.ok(b.drop(herb.uid,0,3,0).ok);
  assert.ok(b.drop(bag.uid,2,3,0).ok);
  assert.deepEqual([herb.x,herb.y],[2,3]);
  assert.equal(b.moveToTray(bag.uid).ok,false);
  assert.ok(b.undo());
  assert.ok(b.redo());
  const knife=b.placed.find(i=>i.id==='combat_knife')!;
  assert.ok(b.drop(knife.uid,3,2,0).ok);
  const snap=b.snapshotLayout();
  assert.deepEqual(b.drop(bag.uid,0,3,0).blocked,[knife.uid]);
  assert.deepEqual(b.snapshotLayout(),snap);
  assert.ok(b.shiftAll(1,0));
  assert.equal(b.shiftAll(1,0),false);
  assert.ok(b.undo());
  assert.deepEqual(b.snapshotLayout(),snap);
  const saved=AttacheCaseBoard.deserialize(b.serialize(),catalog);
  assert.deepEqual(saved.snapshotLayout(),snap);
});

test('pack: partial stack merge, split, crafting rollback and inventory sync conserve units',()=>{
  const b=new AttacheCaseBoard(catalog);
  b.syncFromExploreInventory({red_herb:5,green_herb:1});
  const reds=()=>[...b.tray,...b.placed].filter(i=>i.id==='red_herb');
  const count=()=>reds().reduce((n,i)=>n+(i.count??1),0);
  assert.deepEqual(reds().map(i=>i.count),[3,2]);
  const [a,c]=reds();
  assert.ok(b.drop(c.uid,2,2,0).ok);
  assert.ok(b.drop(a.uid,2,2,0).ok);
  assert.deepEqual([a.count,c.count],[2,3]);
  assert.ok(b.split(c.uid));
  assert.equal(count(),5);
  assert.ok(b.undo());
  const before=b.snapshotLayout();
  assert.ok(b.beginCraft('craft_mixed_herb').ok);
  assert.equal(count(),4);
  assert.ok(b.rollbackCraft());
  assert.deepEqual(b.snapshotLayout(),before);
  assert.ok(b.stowTray());
  assert.equal(b.tray.length,0);
  assert.equal(count(),5);
  b.syncFromExploreInventory({red_herb:2});
  assert.equal(count(),2);
});

test('pack: preview and combat agree, swaps are atomic, full tray stays intact',()=>{
  const b=new AttacheCaseBoard(catalog);
  b.syncFromExploreInventory({laser_sight:1,speed_loader:1,green_herb:1});
  const pistol=b.placed[0];
  const laser=b.tray.find(i=>i.id==='laser_sight')!;
  const ghost=b.preview(laser.uid,0,2,3);
  assert.equal(ghost.board.resolveGrip(pistol)?.cooldown,1300);
  assert.equal(b.resolveGrip(pistol)?.cooldown,1500);
  assert.ok(b.drop(laser.uid,0,2,3).ok);
  assert.ok(b.drop(b.tray.find(i=>i.id==='speed_loader')!.uid,1,2,3).ok);
  assert.equal(b.resolveGrip(pistol)?.cooldown,1200);
  assert.equal(new BeltFight(enc,b,trialLoad(catalog,0)).guns[0].cooldown,1200);
  assert.ok(b.drop(b.tray[0].uid,2,2,0).ok);
  assert.ok(b.drop(laser.uid,2,2,3).ok);
  assert.equal(b.occupancy.ownerOf(2,2),laser.uid);
  assert.ok(b.undo());
  assert.equal(b.occupancy.ownerOf(0,2),laser.uid);
  b.addItemToTray('green_herb',5);
  const before=b.snapshotLayout();
  assert.equal(b.stowTray(),false);
  assert.deepEqual(b.snapshotLayout(),before);
});

test('pack: v1 unlocked strip migrates once and remains movable',()=>{
  const b=new AttacheCaseBoard(catalog);
  const raw=b.serialize();
  delete raw.bags;
  delete raw.basePattern;
  raw.version=1;
  raw.unlockedCells.push('0,3','0,4','1,3','1,4');
  raw.tray.push({uid:'old',id:'hip_pouch',rotation:0,x:0,y:0});
  raw.syncedExploreCounts.hip_pouch=1;
  const saved=AttacheCaseBoard.deserialize(raw,catalog);
  saved.syncFromExploreInventory({hip_pouch:1});
  assert.equal(saved.bags.length,2);
  assert.ok(saved.drop('old',3,3,0).ok);
  assert.equal(saved.getUnlockedCount(),22);
  assert.equal(saved.unlockedCells.has('0,3'),false);
});
