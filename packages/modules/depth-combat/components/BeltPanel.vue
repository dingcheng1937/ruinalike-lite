<script setup lang="ts">
import { ref,shallowRef,onMounted,onUnmounted,markRaw } from 'vue';
import type { DepthEncounterDef, GridCaseCatalog } from '../../../schema/index';
import CaseCanvas from '../../grid-case/components/CaseCanvas.vue';
import { AttacheCaseBoard, type CaseInstance, type SerializedCaseState } from '../../grid-case/engine/case-board';
import TrackField from './TrackField.vue';
import { labels,type Part } from '../engine/track';
import { BeltFight,trialBoard,trialLoad,type Loadout } from '../engine/belt';

const props=defineProps<{enc:DepthEncounterDef; catalog:GridCaseCatalog; initial?:SerializedCaseState; supplied?:boolean; load?:Loadout; debug?:boolean}>();
const emit=defineEmits<{finish:[fight:BeltFight]}>();
const lab=!props.load;
const preset=ref(0);
const rev=ref(0);
const selected=ref('');
const edit=ref(false);
const pick=ref<{mode:'board'|'tray';uid:string;itemId:string;rotation:number}|null>(null);
const hint=ref('');
const hover=ref('');
function hoverWeapon(uid:string) {
  hover.value=fight.value.guns.some(g=>g.uid===uid)?uid:'';
}
function create(board?:AttacheCaseBoard) {
  const grid=board ?? (lab?trialBoard(props.catalog,preset.value):AttacheCaseBoard.deserialize(props.initial,props.catalog));
  return markRaw(new BeltFight(props.enc,grid,props.load??trialLoad(props.catalog,preset.value)));
}
const fight=shallowRef(create());
function reset(index:number,keep=false) {
  preset.value=index;
  fight.value=create(keep?fight.value.board:undefined);
  selected.value='';hover.value='';pick.value=null;hint.value='';
  rev.value++;
}
function changeMode() {
  if(fight.value.started)return;
  edit.value=!edit.value;
  if(!edit.value){pick.value=null;selected.value=''}
}
function pickup(i:CaseInstance,mode:'board'|'tray') {
  if(!edit.value)return;
  pick.value={mode,uid:i.uid,itemId:i.id,rotation:i.rotation};
}
function rotate(){
  if(pick.value)pick.value.rotation=(pick.value.rotation+1)%4;
}
function place(x:number,y:number,toTray=false) {
  const p=pick.value;
  if(!p||!edit.value)return;
  const board=fight.value.board;
  const result=toTray?board.moveToTray(p.uid):p.mode==='board'?board.moveOnBoard(p.uid,x,y,p.rotation):board.placeFromTray(p.uid,x,y,p.rotation);
  hint.value=result.ok?'':result.reason??'无法放置';
  if(result.ok)reset(preset.value,true);
}
function select(uid:string|null) {
  if(edit.value)return;
  const b=fight.value;
  if(uid && b.supplies.some(i=>i.uid===uid) && b.started) b.orderAction(uid);
  selected.value=uid && selected.value!==uid && b.guns.some(g=>g.uid===uid)?uid:'';
  rev.value++;
}
function aim(id:string,part:Part) {
  fight.value.aim(id,part,selected.value);
  selected.value='';rev.value++;
}
function toggle() {
  if(edit.value||(!fight.value.started&&!fight.value.used))return;
  fight.value.toggle();
  last=performance.now();rev.value++;
}
function key(e:KeyboardEvent) {
  if(e.code==='Space'){e.preventDefault();e.stopPropagation();if(!e.repeat)toggle()}
  if(e.code==='Escape'){e.stopPropagation();selected.value='';pick.value=null}
}
function tiles(b:BeltFight) {
  const states=Object.fromEntries(b.guns.map(g=>[g.uid,{active:g.active,fraction:g.progress/g.cooldown,
    text:!g.active?'挂起':g.status==='充能'?Math.floor(g.progress/g.cooldown*100)+'%':g.status,
    warning:g.active&&['缺弹','缺体力'].includes(g.status),flash:b.time-g.fired<160}]));
  for (const item of b.board.placed) {
    if (!b.board.inBelt(item)||states[item.uid]) continue;
    const spent=b.consumed.includes(item.uid);
    const star=b.board.beltLinks().find(l=>l.sourceUid===item.uid && b.guns.some(g=>g.uid===l.targetUid && g.linked));
    const use=b.supplies.some(s=>s.uid===item.uid);
    const flash=!!star && b.guns.some(g=>g.uid===star.targetUid && b.time-g.fired<160);
    states[item.uid]={active:!spent && (!!star||use),fraction:0,warning:false,flash,
      text:spent?'已用':star?'★':use?'可用':'停用'};
  }
  return states;
}
let timer=0,last=0;
function step(ms:number) {
  const b=fight.value;
  if(b.paused||b.outcome)return;
  b.advance(ms);
  rev.value++;
  if(b.outcome&&!lab)emit('finish',b);
}
const host=window as unknown as Record<string,unknown>;
onMounted(()=>{
  window.addEventListener('keydown',key,true);
  last=performance.now();
  timer=window.setInterval(()=>{
    const now=performance.now();
    if(!document.hidden)step(Math.min(250,now-last));
    last=now;
  },25);
  if(props.debug){
    host.advanceTime=step;
    host.render_game_to_text=()=>JSON.stringify({...fight.value,board:undefined,selected:selected.value});
  }
});
onUnmounted(()=>{
  window.removeEventListener('keydown',key,true);
  clearInterval(timer);
  if(host.advanceTime===step){delete host.advanceTime;delete host.render_game_to_text}
});
</script>

<template>
  <div class="command" data-testid="track" :data-frame="rev" @keydown.stop>
    <div class="deck">
      <header>
        <b>{{lab?'战术实验室':enc.name}}</b>
        <span v-if="supplied&&!fight.started">首次回收 · 手枪弹 +2　刀具修复 +25（上限 100）</span>
        <nav v-if="lab"><button v-for="(t,i) in catalog.trials" :key="i" :class="{gold:preset===i}" @click="reset(i)">{{t.label}}</button></nav>
        <span>{{(fight.time/1000).toFixed(1)}} s　{{!fight.started?'整备中':fight.paused?'战术暂停':'交战中'}}</span>
        <button v-if="lab" @click="reset(preset)">重试</button>
      </header>
      <TrackField :fight="fight" :revision="rev" :selected="hover||selected" @aim="aim"/>
      <div class="console">
        <div class="case">
          <CaseCanvas :board="fight.board" :revision="rev" :selected-uid="selected" :picking="pick" belt
            :combat="edit?undefined:tiles(fight)" @hover-item="hoverWeapon($event?.uid??'')" @select-item="select" @pick-board-item="pickup($event,'board')"
            @place-at="place" @cancel-pick="pick=null" @rotate-request="rotate"/>
        </div>
        <div class="orders">
          <div class="row"><b>快捷腰带　{{fight.used}} / {{fight.cap}} 控制点</b>
            <button v-if="!fight.started" @click="changeMode">{{edit?'完成整理':'整理背包'}}</button>
            <button v-if="!edit" @click="fight.rally();selected='';rev++">全员集火</button>
          </div>
          <template v-if="edit">
            <p>金框内才可用。点击物品再点空格放置，右键旋转。</p>
            <button :disabled="!pick" @click="rotate">旋转</button>
            <button :disabled="pick?.mode!=='board'" @click="place(0,0,true)">移入托盘</button>
            <button @click="pick=null">取消</button>
            <p>托盘 · {{hint||'跨区物品停用'}}</p>
            <button v-for="i in fight.board.tray" :key="i.uid" :class="{gold:pick?.uid===i.uid}" @click="pickup(i,'tray')">{{fight.board.getDef(i)?.name}}</button>
          </template>
          <template v-else>
            <div v-for="(g,i) in fight.guns" :key="g.uid" class="row weapon" @mouseenter="hoverWeapon(g.uid)" @mouseleave="hoverWeapon('')">
              <button :data-testid="'gun-'+i" :class="{gold:selected===g.uid}" @click="select(g.uid)">{{g.linked?'★ ':''}}{{g.name}} {{i+1}} · {{g.cost}}点</button>
              <span :title="g.name+' · '+g.damage+' 伤害 · '+g.range+'m · '+g.cooldown/1000+'s'">{{g.order?'独立':'集火'}} {{(g.order??fight.focus).enemy}} · {{labels[(g.order??fight.focus).part]}}
                <small>{{g.active?g.status:'挂起'}} {{((g.cooldown-g.progress)/1000).toFixed(1)}}s · {{g.stamina?g.stamina+'体':g.range+'m'}}</small></span>
              <button :class="{active:g.active}" :disabled="!!fight.fleeing" @click="fight.hold(g.uid);rev++">{{g.active?'挂起':'握持'}}</button>
              <i :style="{width:g.progress/g.cooldown*100+'%'}"></i>
            </div>
            <p>{{selected?'点选目标部位独立指派 · Esc 取消':fight.used?'点选部位集火，先选武器可独立指派':'请握持腰带内武器，或整理背包'}}</p>
            <small v-if="fight.pending">待执行 · {{fight.pending.id==='kick'?'踢击 '+fight.pending.target:fight.board.getDef(fight.board.placed.find(i=>i.uid===fight.pending?.id)!)?.name}}　<button @click="fight.pending=undefined;rev++">取消</button></small>
            <small>{{fight.history[0]??'金框为腰带 · 下方储物区战中停用'}}</small>
          </template>
        </div>
        <div class="stats">
          <div class="row"><b>生命 {{fight.hp}} / {{fight.maxHp}}</b><span>体力 {{Math.floor(fight.stamina)}} / {{fight.rules.stamina}}　+{{fight.regen}}/s</span></div>
          <progress :value="fight.hp" :max="fight.maxHp"></progress>
          <progress class="energy" :value="fight.stamina" :max="fight.rules.stamina"></progress>
          <p>手枪 {{fight.ammo.pistol}}　霰弹 {{fight.ammo.shotgun}}　刀 {{fight.knife}}</p>
          <button class="primary" :disabled="edit||(!fight.used&&!fight.started)" data-testid="track-toggle" @click="toggle">{{!fight.started?'开始交战':fight.paused?'继续':'暂停'}}　空格</button>
          <div class="row">
            <button data-testid="kick" :disabled="!fight.started" @click="fight.orderAction('kick');rev++">{{fight.kickWait?'踢击 '+(fight.kickWait/1000).toFixed(1)+'s':'踢击 −'+fight.rules.kick.cost}}</button>
            <button :disabled="edit" @click="fight.withdraw();if(!fight.started)fight.toggle();rev++">{{fight.fleeing?'撤离 '+(fight.fleeing/1000).toFixed(1)+'s':'撤离 · 3s'}}</button>
          </div>
          <div class="row">
            <button v-for="i in fight.supplies" :key="i.uid" :disabled="!fight.started" :title="fight.board.getDef(i)?.description"
              @click="fight.orderAction(i.uid);rev++">{{fight.board.getDef(i)?.name}}</button>
          </div>
          <small>踢击集火目标 · 2m 内可用 · 跪倒伤害 35</small>
        </div>
      </div>
      <div v-if="fight.outcome && lab" class="end"><div>
        <h2>{{ {victory:'外廊肃清',defeated:'重伤倒地',evacuated:'撤离成功'}[fight.outcome] }}</h2>
        <p>{{(fight.time/1000).toFixed(2)}} 秒　受伤 {{fight.damageTaken}}　打断 {{fight.interrupts}} 次</p>
        <p>消耗手枪弹 {{trialLoad(catalog,preset).ammo.pistol-fight.ammo.pistol}}　霰弹 {{trialLoad(catalog,preset).ammo.shotgun-fight.ammo.shotgun}}　踢击 {{fight.kicks}}　缺体等待 {{(fight.energyWait/1000).toFixed(2)}}s</p>
        <div class="history"><p v-for="(line,i) in fight.history" :key="i">{{line}}</p></div>
        <button v-if="lab" class="primary" @click="reset(preset)">重新整备</button>
      </div></div>
    </div>
  </div>
</template>
<style scoped>
.command{position:fixed;inset:0;z-index:10010;overflow:auto;background:#060b0d;color:#e6eee9;font:14px/1.45 system-ui,sans-serif;color-scheme:dark}
.command *{box-sizing:border-box}
.deck{position:relative;width:min(100%,1390px);height:100%;min-height:600px;margin:auto;display:grid;grid-template-rows:52px minmax(250px,1fr) clamp(282px,39vh,345px);background:#0d1518}
header,.row,nav{display:flex;align-items:center;justify-content:space-between;gap:6px}
header{background:#111c20;padding:0 2%;border-bottom:1px solid #526066;letter-spacing:1px}
b{color:#efd299}
button{background:#18272c;border:1px solid #3b5057;border-radius:4px;color:#dce9e8;padding:7px 11px;font:inherit;cursor:pointer}
button:hover:not(:disabled),button.gold{border-color:#e2ba73;color:#ffe0a3;background:#393224}
button:disabled{opacity:.48;cursor:default}
.active{color:#92d3bc}
.console{display:grid;grid-template-columns:33% 39% 28%;padding:10px;min-height:0;border-top:1px solid #415159}
.console>div{min-height:0;overflow:auto;padding:6px 16px;border-right:1px solid #26363c}
.console .case{display:flex;align-items:center;justify-content:center;padding:0}
.case :deep(canvas){width:100%!important;height:100%!important;object-fit:fill;max-width:calc(39vh * 1.36);max-height:calc(32vw * .74)}
.weapon{position:relative;padding:9px 0;border-bottom:2px solid #344349}
.weapon i{position:absolute;left:0;bottom:-2px;height:2px;background:#80dbc2}
small{display:block;color:#a3bbbf;font-size:12px}
.stats button{width:100%;margin:3px 0}
.primary{background:#edcf94;color:#181f21;font-weight:700}
.history{max-height:35vh;overflow:auto;font:13px monospace;color:#bed0cd;margin-bottom:14px}
progress.energy{accent-color:#eac077}
progress{display:block;accent-color:#8edebf;width:100%;height:10px}
p{margin:8px 0}
.end{position:absolute;inset:0;background:#060c0fd9;z-index:200;display:grid;place-items:center}
.end>div{background:#152226;border:1px solid #5a7476;padding:30px;min-width:330px}
@media(max-width:1050px){.row{flex-wrap:wrap}.orders>.row:first-child{gap:2px}.weapon{padding:5px 0}.stats p{margin:4px 0}}
@media(max-width:920px){.command{font-size:12px}.console>div{padding:5px}button{padding:6px}header{letter-spacing:0}}
@media(max-width:680px){.deck{height:auto;grid-template-rows:auto 350px auto}.console{grid-template-columns:1fr}.console .case{height:240px}.case :deep(canvas){max-width:325px;max-height:240px}header,nav{flex-wrap:wrap;padding:4px}}
</style>
