<script setup lang="ts">
import { onMounted,onUnmounted,markRaw,ref } from 'vue';
import yaml from 'yaml';
import data from '../../games/rpd-last-roll/combat.yaml?raw';
import { DepthCombatCatalogSchema } from '../../packages/schema/combat';
import { Track,type Part } from '../../packages/modules/depth-combat/engine/track';
import TrackField from '../../packages/modules/depth-combat/components/TrackField.vue';
const enc = DepthCombatCatalogSchema.parse(yaml.parse(data)).encounters.enc_office_guard;
const fight = markRaw(new Track(enc,['A','B'].map(uid=>({uid,name:'手枪 '+uid,active:true,progress:0,damage:20,range:12,cooldown:1500,delay:0,status:'',shots:0}))));
const rev=ref(0);
const selected=ref('');
function aim(id:string,part:Part){fight.aim(id,part,selected.value);selected.value='';rev.value++}
let timer=0;
onMounted(()=>{timer=window.setInterval(()=>{fight.advance(20);rev.value++},20)});
onUnmounted(()=>clearInterval(timer));
</script>
<template><div style="height:75vh;display:grid"><TrackField :fight="fight" :revision="rev" @aim="aim"/></div>
<button v-for="g in fight.guns" :key="g.uid" @click="selected=g.uid">{{g.name}} {{g.order??fight.focus}}</button>
<button @click="fight.toggle()">{{fight.paused?'开始':'暂停'}}</button>
<button @click="fight.rally()">全员集火</button> HP {{fight.hp}} {{fight.outcome}}</template>
