import { CORRIDOR_ROOMS } from '../../../packages/combat-core/corridor-rooms.ts';
import { AttacheCaseBoard } from '../../../packages/shared/case/engine/case-board.ts';
import {
  startArena,makeSeededRng,
  restoreEnemies,
  survivingEnemies,
  type Survivor,
} from '../../../packages/modules/depth-combat/engine/corridor-adapter.ts';
import {
  ENEMY_SPECS,
  type ArenaWaveDef,
} from '../../../packages/modules/depth-combat/engine/fps-arena-engine.ts';
import { createFpsRunCatalog } from '../../../packages/modules/depth-combat/engine/fps-run-catalog.ts';
import { equipKit } from '../../../packages/modules/depth-combat/engine/field-kit.ts';
import type { CorridorBattle } from '../../../packages/modules/corridor-fps/hooks.ts';

export class ControlRoom {
  seed: number;
  catalog = createFpsRunCatalog();
  board = new AttacheCaseBoard(this.catalog);
  lockedIngredients = new Set<string>();
  battle?: CorridorBattle;
  hp = 100;
  knife = 100;
  stageIndex = 0;
  totalStages = 1;
  magazines: Record<string, number> = {};
  remaining?: Survivor[];
  constructor(seed: number) {
    this.seed = seed;
    equipKit(this.board, true);
  }
  get nextWave(): ArenaWaveDef {
    return {
      key: 'control',
      label: '开放房对照',
      desc: '越后线撤退或清场后离开',
      enemies: [{ spec: { ...ENEMY_SPECS.infected }, distance: 8 }],
    };
  }
  start() {
    if (this.battle || this.hp <= 0) return;
    const wave = this.nextWave;
    const arena = startArena({
      wave,
      board: this.board,
      grid: this.catalog,
      room: CORRIDOR_ROOMS.wide_hall,
      seed: this.seed + this.stageIndex,
      hp: this.hp,
      maxHp: 100,
      knife: this.board.placed.some((i) => i.id === 'combat_knife') ? this.knife : 0,
      magazines: this.magazines,
    });
    if (this.remaining) restoreEnemies(arena, this.remaining);
    this.board.history.clear();
    this.battle = { arena, wave, more: false, notices: [wave.label] };
  }
  settle() {
    const arena = this.battle?.arena;
    if (!arena?.outcome) return;
    this.hp = Math.max(0, Math.round(arena.hp));
    if (this.board.placed.some((i) => i.id === 'combat_knife')) this.knife = arena.knife;
    this.magazines = Object.fromEntries(
      Object.entries(arena.ammoPools).map(([id, p]) => [id, p.mag]),
    );
    this.remaining = arena.outcome === 'evacuated' ? survivingEnemies(arena) : undefined;
    this.battle = undefined;
  }
}

import {Workshop,type Content} from './workshop.ts';
import {checkKitLayout,moveKit,tradeKit} from '../../../packages/modules/depth-combat/engine/field-kit.ts';
export type Settings={drop:'random'|'fixed'|'empty';elite:'random'|'brute'|'regenerator'|'shield_guard';fast:boolean;alternative:boolean};
export const defaults:Settings={drop:'random',elite:'random',fast:false,alternative:false};
type RecordLine={label:string;result:string;hp:number;damage:number;shots:number;kills:number;interrupts:number;loadout:string;cause:string;aid:string;drop:string;choice:string;first:string};
export const saveKey='embers.field.v1';
export class Expedition extends Workshop{
 seed:number;
 settings:Settings;
 battle?:CorridorBattle;
 remaining?:Survivor[];
 log:RecordLine[]=[];
 totalStages=5;
 constructor(content:Content,seed:number,settings:Settings=defaults){
  super(content);this.seed=seed;this.settings={...settings};
 }
 get suppliesReady(){return this.stageIndex>=2&&!this.needsSupply&&!this.battle&&!this.result}
 modify(uid:string,id:string){
  const i=this.all.find(i=>i.uid===uid),m=this.content.modifications[id];
  if(!this.suppliesReady||this.state.modified||!m||i?.id!==m[0]||i.durability===0||this.lockedIngredients.has(uid))return '需先修复并解锁武器，每局限一次';
  this.board.history.push(this.board.snapshotLayout());const before=this.max(i);
  i.upgrade=id;if(i.durability!==undefined)i.durability+=this.max(i)-before;
  this.state.modified=true;return '';
 }
 accessory(id:string){
  const old=this.all.find(i=>this.content.accessories[i.id]);
  if(!this.suppliesReady||!this.content.accessories[id]||this.state.swapped||old?.id===id||(old&&this.stageIndex===2))return '本波不能再换配件';
  const err=tradeKit(this.board,this.lockedIngredients,old?[old.uid]:[],{zone:'store',page:0,id,count:1});
  if(!err){this.state.accessory=id;this.state.swapped=true}
  return err;
 }
 // Check whole recipes. A bundle can make ordinary bolts without spending the
 // scrap needed to repair the weapon. Pending items are included only once.
 get aidOptions(){
  if(!this.suppliesReady||this.state.aid||this.state.blockedAid)return [];
  const has=(id:string)=>this.count(id)+(this.state.pending[id]??0)>0;
  const options:string[]=[];
  if(this.hp>0&&this.hp<45&&!has('green_herb')&&!has('mixed_herb'))options.push('heal');
  const usable=(id:string)=>this.all.some(i=>i.id===id&&(i.durability||has(this.content.tools[id][1])||(this.settings.alternative&&this.stageIndex===4&&i.upgrade&&!this.state.alternate&&(has('scrap')||has('string')))))||this.content.recipes[id].slice(1).every(k=>has(String(k)));
  if(!has('parts')&&!has('pistol_round')&&!usable('combat_knife')&&
    !(usable('bow')&&(has('arrow')||has('sticks')))&&
    !(usable('crossbow')&&(has('piercer')||has('bolt')||has('sticks'))))options.push('ammo');
  return options;
 }
 rescue(id:string){
  if(!this.aidOptions.includes(id))return '不符合救急条件';
  if(id==='heal'){this.board.history.push(this.board.snapshotLayout());this.hp=45}
  else {const err=tradeKit(this.board,this.lockedIngredients,[],{id:'pistol_round',count:2,page:0,zone:'store'});if(err)return err}
  this.state.aid=id==='heal'?'急救至 45':'救急 2 发';return '';
 }
 supplyHint(id:string){
  const count=(key:string)=>this.count(key);
  const shots=(key:string,ammo:string,extra:number)=>{
   const cap=this.all.filter(i=>i.id===key).reduce((s,i)=>s+(i.durability??0),0);
   return Math.min(extra,Math.max(0,cap-count(ammo)));
  };
  if(id==='green_herb')return '有 '+count(id)+' · 溢出 '+Math.max(0,this.hp-65);
  if(id==='repair')return '铁 '+count('scrap')+' / 绳 '+count('string');
  if(id==='parts')return '有 '+count('pistol_round')+' 发，制后 +3';
  return '有 '+count(id)+' · 弓 +'+shots('bow','arrow',4)+' / 弩 +'+Math.max(0,shots('crossbow','bolt',3)-count('piercer'));
 }
 get attacks(){
   return this.gear.filter(i=>this.catalog.items[i.id].type==='weapon').map(i=>{
     const ammo=i.id==='bow'?'arrow':i.id==='crossbow'?i.chamber??'bolt':'pistol_round';
     const n=Math.min(i.durability??Infinity,i.id==='combat_knife'?Infinity:this.count(ammo,this.gear));
     return this.name(i.id)+' · '+(i.durability===0?'已坏，需修理':!n?(this.count(ammo)?'请装备'+this.name(ammo):'缺'+this.name(ammo)):n+' 次')+(i.durability===1?'（即将损坏）':i.durability===2?'（低耐久）':'');
   }).join('　')||'徒手 · 双击装备武器和弹药';
 }
 get result(){return this.hp<=0?'阵亡':this.stageIndex>=5?'撤离成功':''}
 get nextWave():ArenaWaveDef{
  const k=this.stageIndex;
  const [label,,...ids]=this.content.waves[k];
  if(k===3&&this.settings.fast)ids[2]='latcher';
  if(k===4)ids[2]=this.settings.elite==='random'?(['brute','regenerator','shield_guard'] as const)[Math.floor(makeSeededRng(this.seed+741)()*3)]:this.settings.elite;
  return {key:'embers'+k,label,desc:'越后线累计 5 秒可撤退。清场后越过任一端线停留 3 秒。',enemies:ids.map((id,j)=>{
   const base=ENEMY_SPECS[id];
   return {distance:6.5+j*1.35,spec:{...base,hidden:false,maxHp:Math.round(base.maxHp*this.content.hpScale[k]),speed:k?base.speed:0.48,limbBreakHits:2}};
  })};
 }
 get needsSupply(){return !this.result && this.stageIndex>=2&&!this.state.picked}
 offer(){
  const i=this.stageIndex-2;
  if(i<0||i>2||this.state.drop)return;
  const id=this.settings.drop==='empty'?'empty':this.settings.drop==='fixed'?this.content.fixed[i]:this.content.drops[Math.floor(makeSeededRng(this.seed+9137*(i+1))()*10)];
  this.state.drop=id;
  if(id!=='empty')this.grant({[id]:id==='pistol_round'?2:1});
  this.board.history.clear();
 }
 pick(id:string){
  const supplies=this.content.supply[id];
  if(!this.needsSupply||!supplies)return;
  this.state.picked=id;this.grant(supplies);
  this.board.history.clear();
 }
 preload(uid:string,ammo:string){
  const i=this.gear.find(i=>i.uid===uid);
  if(!i||i.id!=='crossbow'||!i.durability||!['bolt','piercer',''].includes(ammo))return '请先装备可用弩';
  if(ammo&&this.count(ammo,this.gear)<=this.gear.filter(j=>j!==i&&j.chamber===ammo&&j.loaded).length)return '装备区缺少'+this.name(ammo);
  this.board.history.push(this.board.snapshotLayout());i.chamber=ammo||undefined;i.loaded=ammo?1:0;return '';
 }
 reconcile(){
  const used:Record<string,number>={};
  for(const i of this.all){
   if(i.id!=='sls_pistol'&&i.id!=='crossbow')continue;
   const ammo=i.id==='sls_pistol'?'pistol_round':i.chamber??'bolt';
   if(!this.gear.includes(i)){if(i.loaded!==undefined)i.loaded=0;continue}
   const available=this.count(ammo,this.gear)-(used[ammo]??0);
   if(available||i.loaded!==undefined)i.loaded=Math.min(available,i.loaded??(i.id==='sls_pistol'?10:0));
   used[ammo]=(used[ammo]??0)+(i.loaded??0);
  }
 }
 start(){
  if(this.battle||this.result||this.needsSupply)return;
  this.reconcile();
  const wave=this.nextWave;
  const arena=startArena({wave,grid:this.catalog,board:this.board,room:CORRIDOR_ROOMS[this.content.waves[this.stageIndex][1]],seed:this.seed+this.stageIndex,hp:this.hp,maxHp:100,knife:this.knife,
  magazines:Object.fromEntries(this.gear.filter(i=>i.loaded!==undefined).map(i=>[i.id,i.loaded!])),fieldEquipment:true});
  arena.firstGuardSpent=this.state.firstGuard;arena.firstAimSpent=this.state.firstAim;
  if(this.remaining)restoreEnemies(arena,this.remaining);
  this.board.history.clear();
  this.battle={arena,wave,more:false,notices:[wave.label,'清场越线 3 秒离开 · 后撤 5 秒整备']};
 }
 settle(){
  const a=this.battle?.arena;
  if(!a?.outcome)return;
  const stats=a.stats;
  this.state.firstGuard=a.firstGuardSpent;this.state.firstAim=a.firstAimSpent;
  this.hp=Math.max(0,Math.round(a.hp));
  const knife=a.blade;
  if(knife)knife.durability=a.knife;
  for(const i of this.gear){const pool=a.ammoPools[i.uid]??a.ammoPools[i.id];if(pool&&i.id!=='bow')i.loaded=pool.mag}
  const result=!this.hp?'defeated':a.outcome;
  this.log.push({label:this.nextWave.label,result,hp:this.hp,damage:stats.damageTaken,shots:stats.shotsFired,kills:(this.remaining??a.enemies).length-a.livingEnemies.length,interrupts:stats.interrupts,
  loadout:this.gear.map(i=>(i.upgrade?this.content.modifications[i.upgrade][1]:this.name(i.id))+(i.durability??i.count??'')).join(' '),cause:this.hp?'':stats.injuries.at(-1)?.source??'重伤',aid:this.state.aid,choice:this.state.picked,drop:this.state.drop,first:a.firstAction||'无'});
  this.battle=undefined;
  this.remaining=result==='evacuated'?survivingEnemies(a):undefined;
  if(result==='defeated')this.hp=0;
  if(result!=='victory')return;
  this.stageIndex++;
  if(this.result)return;
  Object.assign(this.state,{drop:'',picked:'',swapped:false,firstAim:false,firstGuard:false,blockedAid:false});
  this.unlock();this.grant(this.content.grants[this.stageIndex]??{});this.offer();this.board.history.clear();
 }
 checkpoint(){
  this.reconcile();
  return JSON.stringify({seed:this.seed,settings:this.settings,k:this.stageIndex,layout:this.board.snapshotLayout(),counter:this.board.uidCounter,locks:[...this.lockedIngredients],remaining:this.remaining,log:this.log});
 }
 static resume(c:Content,raw:string){
  const s=JSON.parse(raw);
  const r=new Expedition(c,s.seed,s.settings);
  if(!Number.isInteger(s.k)||s.k<0||s.k>4||!(s.layout.prep.hp>0)||checkKitLayout(r.board,s.layout))throw Error('存档无效');
  r.stageIndex=s.k;r.unlock();r.board.restoreLayout(s.layout);r.board.prep=s.layout.prep;r.board.uidCounter=s.counter;
  r.lockedIngredients=new Set(s.locks);r.remaining=s.remaining;r.log=s.log;r.reconcile();return r;
 }
}

export const builds={
 knife:['反击刀','tactical','guard','repair'],
 bow:['快拉弓','draw','rest','sticks'],
 crossbow:['快装弩','crank','ratchet','sticks'],
 pistol:['快拔手枪','quick','laser','parts']
} as const;
export type Build=keyof typeof builds;
// The reference inventory is only for side-by-side starts, never for progression.
export function benchmark(c:Content,seed:number,settings:Settings,build:Build){
 const r=new Expedition(c,seed,settings);
 const check=(err:string)=>{if(err)throw Error(err)};
 for(const id of ['combat_knife','bow','arrow'])check(r.make(id));
 r.stageIndex=1;r.unlock();r.grant(c.grants[1]);
 for(const id of ['crossbow','bolt'])check(r.make(id));
 const red=r.all.find(i=>i.id==='red_herb')!,green=r.all.find(i=>i.id==='green_herb')!;
 check(moveKit(r.board,red.uid,'store',6,3,0));check(moveKit(r.board,green.uid,'store',5,3,0));
 check(r.make('mixed_herb'));
 r.stageIndex=2;r.unlock();r.grant(c.grants[2]);r.hp=80;
 for(const i of r.all){
  if(i.durability)i.durability-=i.id==='combat_knife'?1:2;
  if(i.id==='arrow'||i.id==='bolt')i.count!-=2;
 }
 r.offer();
 const [,mod,part,supply]=builds[build];
 r.pick(supply);
 const weapon=c.modifications[mod][0],uid=r.all.find(i=>i.id===weapon)!.uid;
 check(r.modify(uid,mod));check(r.accessory(part));
 const put=(id:string,x:number,y:number,rot=0)=>check(moveKit(r.board,r.board.tray.find(i=>i.id===id)!.uid,'gear',x,y,rot));
 if(build==='bow'){
  put('bow',0,0);put('combat_knife',3,0);put(part,0,1,3);put('arrow',1,1);put('mixed_herb',2,1);
 }else if(build==='crossbow'){
  put('crossbow',0,0);put(part,3,0,2);put('bolt',4,0);put('combat_knife',3,1);check(r.preload(uid,'bolt'));
 }else{
  if(build==='knife'){put('combat_knife',0,0);put('sls_pistol',3,0)}
  else{put('sls_pistol',3,0);put('combat_knife',0,0)}
  put(part,2,0,build==='knife'?2:0);put('mixed_herb',0,1);put('pistol_round',1,1);
 }
 if(!r.board.beltLinks().some(l=>l.targetUid===uid))throw Error('星标未连接');
 r.reconcile();r.board.history.clear();return r;
}
