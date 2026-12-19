import type { DepthEncounterDef, DepthWeaponId } from '../../../schema/combat.ts';
import type { GridCaseCatalog } from '../../../schema/grid-case.ts';
import { AttacheCaseBoard } from '../../grid-case/engine/case-board.ts';
import type { PersistedEnemySnapshot } from './combat-types.ts';
import { Track, type Grip } from './track.ts';

export interface Loadout {
  hp:number;
  maxHp:number;
  ammo:Record<DepthWeaponId,number>;
  knife:number;
  bonus:number;
  saved?:PersistedEnemySnapshot[] | null;
}
export interface BeltWeapon extends Grip {
  cost:number;
  stamina:number;
  ammo?:DepthWeaponId;
  push?:number;
  linked:boolean;
  fired:number;
}
export function trialBoard(catalog:GridCaseCatalog,index:number) {
  const trial = catalog.trials![index];
  return new AttacheCaseBoard({...catalog,initialLoadout:trial.layout});
}
export function trialLoad(catalog:GridCaseCatalog,index:number):Loadout {
  return {hp:100,maxHp:100,ammo:{pistol:12,shotgun:5},knife:100,bonus:catalog.trials![index].bonus};
}
export function weapons(board:AttacheCaseBoard):BeltWeapon[] {
  const links = board.beltLinks();
  const belt = board.placed.filter(i=>board.inBelt(i)).sort((a,b)=>a.y-b.y || a.x-b.x);
  return belt.flatMap(i=>{
    const def = board.getDef(i)!;
    if (!def.grip) return [];
    const gun:BeltWeapon = {...def.grip,uid:i.uid,name:def.grip.label,ammo:def.weaponId,
      active:false,linked:false,shots:0,delay:0,status:'待命',progress:0,fired:-1000};
    for (const l of links.filter(link=>link.targetUid===i.uid)) {
      const source = belt.find(s=>s.uid===l.sourceUid);
      const effect = source && board.getDef(source)?.beltEffect;
      if (!effect) continue;
      if (effect.cooldown) gun.cooldown=Math.min(gun.cooldown,effect.cooldown);
      if (effect.stamina) gun.stamina=Math.min(gun.stamina,effect.stamina);
      gun.linked = true;
    }
    return [gun];
  });
}

export class BeltFight extends Track {
  declare guns:BeltWeapon[];
  cap:number;
  ammo:Loadout['ammo'];
  knife:number;
  board:AttacheCaseBoard;
  private held = new Set<string>();
  constructor(enc:DepthEncounterDef,board:AttacheCaseBoard,load:Loadout) {
    super(enc,weapons(board),load.saved);
    this.board=board;
    this.hp=load.hp;
    this.maxHp=load.maxHp;
    this.cap=this.rules.control+load.bonus;
    this.ammo={...load.ammo};
    this.knife=load.knife;
    for (const g of this.guns) {
      if (g.cost+this.used<=this.cap && (g.ammo?this.ammo[g.ammo]:this.knife)>0) g.active=true;
    }
  }
  get used() { return this.guns.reduce((n,g)=>n+(g.active?g.cost:0),0); }
  hold(uid:string) {
    const g=this.guns.find(g=>g.uid===uid);
    if (!g || this.outcome || this.fleeing) return;
    if (!g.active) {
      if (!g.ammo && !this.knife) return this.log('刀具已损坏');
      if (this.used+g.cost>this.cap) return this.log('还缺 '+(this.used+g.cost-this.cap)+' 点控制力');
      if (this.started && !this.paused) g.delay=350;
    }
    g.active=!g.active;
    this.log(g.name+(g.active?' 已握持':' 已挂起'));
  }
  override toggle() {
    if (!this.paused) this.held = new Set(this.guns.filter(g=>g.active).map(g=>g.uid));
    else if (this.started) {
      for (const g of this.guns) if (g.active && !this.held.has(g.uid)) g.delay=350;
    }
    super.toggle();
  }
  override prepareShot(g:BeltWeapon) {
    if (g.ammo) {
      if (!this.ammo[g.ammo]) {g.status='缺弹';return false;}
      this.ammo[g.ammo]--;
    } else {
      if (!this.knife) { g.active=false; return false; }
      if (!--this.knife) g.active=false;
    }
    g.fired=this.time;
    return true;
  }
}
