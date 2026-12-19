<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import art from '@combat-art';
import { CorridorScene } from '../renderer/corridor-scene';
import { labels, type Track, type Foe, type Part } from '../engine/track';
const props = defineProps<{ fight: Track; selected?: string; revision: number }>();
const emit = defineEmits<{ aim: [id: string, part: Part] }>();
const host = ref<HTMLElement>();
let scene: CorridorScene | undefined;
onMounted(() => {
  try {
    scene = new CorridorScene(host.value!,true);
    scene.renderTrack();
  } catch { scene?.dispose(); scene = undefined; }
});
onUnmounted(() => scene?.dispose());
function assigned(e:Foe) {
  const g=props.fight.guns.find(g=>g.uid===props.selected);
  return g && (g.order??props.fight.focus).enemy===e.uid;
}
function x(e:Foe) {
  return (e.index+.5)*100/props.fight.foes.length;
}
function height(e:Foe) { return 92/(1+Math.max(0,e.distance-1.5)*0.115); }
function state(e:Foe) {
  return e.down ? '跪倒' : e.rest ? '喘息' : e.charge ? (e.spec.ranged?'飞斧':'扑击') : e.slow ? '减速' : '逼近';
}
function lock(e:Foe, part:Part) {
  const fight = props.fight;
  return fight.guns.filter(g=>g.active && (g.order??fight.focus).enemy===e.uid && (g.order??fight.focus).part===part).length;
}
</script>
<template>
  <div class="field" :data-frame="revision">
    <div ref="host" class="hall"></div>
    <div class="actors">
      <div v-for="e in fight.living" :key="e.uid" class="actor" :class="{linked:assigned(e)}"
        :style="{left:x(e)+'%', height:height(e)+'%',bottom:(43-height(e)*.44)+'%',zIndex:Math.max(1,100-Math.round(e.distance*4)),
        backgroundImage:'url('+art.default+')', backgroundPosition:(e.down?75:e.charge||e.spec.ranged?25:0)+'% bottom'}">
        <b :class="{danger:e.charge}">{{ e.uid }} · {{ e.distance.toFixed(1) }}m</b>
        <div class="anchor" v-if="assigned(e)">已指派</div>
      </div>
    </div>
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <line v-for="(e,i) in fight.living" :key="e.uid" :class="{linked:assigned(e)}" :x1="x(e)" :y1="57-height(e)*.1" :x2="(i+.5)*100/fight.living.length" y2="100" />
    </svg>
    <div class="targets">
      <section v-for="e in fight.living" :key="e.uid" :class="{focused:fight.focus.enemy===e.uid}">
        <div class="line"><b>{{ e.uid }} {{ e.spec.name }} · {{ e.hp }} HP · 架势 {{e.stance}}</b>
          <span :class="{danger:e.charge}">{{ state(e) }} {{ ((e.down||e.rest||(e.charge?e.spec.windup-e.charge:0))/1000 || e.distance).toFixed(1) }}{{e.down||e.rest||e.charge?'s':'m'}}</span></div>
        <div class="bars"><i :style="{width:e.hp/e.spec.hp*100+'%'}"></i></div>
        <div class="bars stance"><i :style="{width:e.stance/e.spec.stance*100+'%'}"></i></div>
        <div class="bars attack"><i :style="{width:e.charge/e.spec.windup*100+'%'}"></i></div>
        <div class="parts">
          <template v-for="(name,part) in labels" :key="part">
            <button :title="({head:'五米内高伤害，远距离降低',body:'稳定伤害，近距离霰弹击退',legs:'减速并削减 20 架势',hand:'蓄力时可打断飞斧'})[part]" v-if="part!=='hand'||e.spec.ranged" :data-testid="'target-'+e.uid+'-'+part"
              :class="{on:lock(e,part),focus:fight.focus.enemy===e.uid&&fight.focus.part===part,danger:part==='hand'&&e.charge}"
              @click="emit('aim',e.uid,part)">{{name}}<small v-if="lock(e,part)"> ×{{lock(e,part)}}</small></button>
          </template>
        </div>
      </section>
    </div>
  </div>
</template>
<style scoped>
.field{position:relative;min-height:0;overflow:hidden;background:radial-gradient(ellipse at center,#485459,#101617 60%,#05090b)}
.hall,.actors,svg{position:absolute;inset:0 0 94px;width:100%;height:calc(100% - 94px);pointer-events:none}
.hall{filter:brightness(.49) saturate(.72)}.hall:after{content:"";position:absolute;inset:0;background:radial-gradient(ellipse,#18222333,#05101499)}
.actor{position:absolute;transform:translateX(-50%);aspect-ratio:160/300;background-size:500% 100%;filter:drop-shadow(0 6px 5px #03070899)}
.actor.linked{filter:drop-shadow(0 0 6px #f6c476aa)}
.anchor{position:absolute;bottom:0;left:50%;transform:translateX(-50%);color:#10191e;font-size:12px;background:#f1d092;white-space:nowrap;padding:2px 6px}
line.linked{stroke:#ffd886;stroke-width:.3}
.hall:empty{background:conic-gradient(from 0deg at 50% 48%,#172126 0 66deg,#425257 66deg 114deg,#24333a 114deg 246deg,#425257 246deg 294deg,#172126 294deg)}
.hall:empty:before{content:"";position:absolute;inset:35% 40%;background:#081014;box-shadow:0 0 0 8px #172126,0 0 0 42px #14202077,0 0 0 48px #162324}
.actor b{position:absolute;left:50%;top:0;white-space:nowrap;transform:translateX(-50%);background:#10191de6;padding:3px 7px;border-left:2px solid #cbb88d;color:#fff8de;font:12px monospace}
svg{z-index:105}line{stroke:#eee3ba88;stroke-width:.13;stroke-dasharray:1 1}
.targets{position:absolute;bottom:0;display:flex;gap:6px;width:100%;height:94px;z-index:110}
section{min-width:0;flex:1;padding:6px 10px;background:#101a1ee8;border-top:2px solid #65706a}
.focused{border-color:#efd08c}
.line,.parts{display:flex;align-items:center;justify-content:space-between;gap:3px;font-size:13px}
.bars{background:#303c3d;height:3px;margin:3px 0}.bars i{display:block;height:100%;background:#94d9bf}.stance i{background:#e8c179}.attack i{background:#ff7959}
.parts button{flex:1;font-size:13px;padding:5px 0;cursor:pointer;color:#e5e9e9;background:#1c2b32;border:1px solid #425257}
.parts button:hover,.parts .focus{border-color:#ffce76}.parts .on{background:#345c55;color:#e5fff8}.danger,.parts .danger{color:#ff9779}
@media(max-width:750px){section{padding:5px 2px}.line{font-size:11px;flex-wrap:wrap}.parts button{font-size:11px}.parts small{display:none}.targets{gap:2px}}
</style>
