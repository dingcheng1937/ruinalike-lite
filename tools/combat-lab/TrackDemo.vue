<script setup lang="ts">
import yaml from 'yaml';
import data from '../../games/rpd-last-roll/combat.yaml?raw';
import grid from '../../games/rpd-last-roll/grid-case.yaml?raw';
import { DepthCombatCatalogSchema } from '../../packages/schema/combat';
import { GridCaseCatalogSchema } from '../../packages/schema/grid-case';
import BeltPanel from '../../packages/modules/depth-combat/components/BeltPanel.vue';
const enc=DepthCombatCatalogSchema.parse(yaml.parse(data)).encounters.enc_office_guard;
const catalog=GridCaseCatalogSchema.parse(yaml.parse(grid));
// The sandbox reads balance data only. Use local glyphs instead of game assets.
for (const item of Object.values(catalog.items)) item.icon=undefined;
</script>
<template><BeltPanel :enc="enc" :catalog="catalog" debug/></template>
