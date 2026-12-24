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
import {checkKitLayout} from '../../../packages/modules/depth-combat/engine/field-kit.ts';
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
  if(this.remaining)restoreEnemies(arena,this.remaining);
  this.board.history.clear();
  this.battle={arena,wave,more:false,notices:[wave.label,'清场越线 3 秒离开 · 后撤 5 秒整备']};
 }
 settle(){
  const a=this.battle?.arena;
  if(!a?.outcome)return;
  const stats=a.stats;
  this.hp=Math.max(0,Math.round(a.hp));
  const knife=a.blade;
  if(knife)knife.durability=a.knife;
  for(const i of this.gear){const pool=a.ammoPools[i.uid]??a.ammoPools[i.id];if(pool&&i.id!=='bow')i.loaded=pool.mag}
  const result=!this.hp?'defeated':a.outcome;
  this.log.push({label:this.nextWave.label,result,hp:this.hp,damage:stats.damageTaken,shots:stats.shotsFired,kills:(this.remaining??a.enemies).length-a.livingEnemies.length,interrupts:stats.interrupts,
  loadout:this.gear.map(i=>this.name(i.id)+(i.upgrade??'')+(i.durability??i.count??'')).join(' '),cause:this.hp?'':stats.injuries.at(-1)?.source??'重伤',aid:this.state.aid,choice:this.state.picked,drop:this.state.drop,first:a.slots[0].label});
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
