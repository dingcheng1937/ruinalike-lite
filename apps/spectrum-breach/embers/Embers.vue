<script setup lang="ts">
import { shallowRef, triggerRef } from 'vue';
import SpectrumRunView from '../../../packages/modules/depth-combat/components/fps/SpectrumRunView.vue';
import FieldKit from '../../../packages/modules/depth-combat/components/fps/FieldKit.vue';
import { resolveSpectrumItemArt } from '../../../packages/modules/depth-combat/components/hud/combat-art/spectrum';
import { Expedition } from './expedition';
const run = shallowRef(new Expedition(211));
for (const i of Object.values(run.value.catalog.items))
  i.icon = resolveSpectrumItemArt(i.id, i.name);
function start() {
  run.value.start();
  triggerRef(run);
}
function settle() {
  run.value.settle();
  triggerRef(run);
}
</script>
<template>
  <SpectrumRunView
    v-if="run.battle"
    :battle="run.battle"
    :initial-seed="run.seed"
    standalone
    @settle="settle"
  />
  <FieldKit v-else :run="run" custom :standalone="false" @start="start" />
</template>
