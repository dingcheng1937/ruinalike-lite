<script setup lang="ts">
import HudSandbox from './HudSandbox.vue';
const locationLive = location.search.includes('live');
const preset = new URLSearchParams(location.search).get('live');
const locationPreset = preset === 'mixed' ? 3 : preset === 'elite' ? 2 : 1;
const sandbox = location.pathname === '/hud-sandbox';
import yaml from 'yaml';
import data from '../../games/rpd-last-roll/combat.yaml?raw';
import grid from '../../games/rpd-last-roll/grid-case.yaml?raw';
import { DepthCombatCatalogSchema } from '../../packages/schema/combat';
import { GridCaseCatalogSchema } from '../../packages/schema/grid-case';
import BeltPanel from '../../packages/modules/depth-combat/components/BeltPanel.vue';
const enc = DepthCombatCatalogSchema.parse(yaml.parse(data)).encounters.enc_office_guard;
const catalog = GridCaseCatalogSchema.parse(yaml.parse(grid));
// The sandbox reads balance data only. Use local glyphs instead of game assets.
for (const item of Object.values(catalog.items)) item.icon = undefined;
</script>
<template>
  <HudSandbox v-if="sandbox && !locationLive" /><BeltPanel
    v-else
    :enc="enc"
    :catalog="catalog"
    :lab-preset="locationPreset"
    debug
  >
    <template v-if="sandbox" #hud="{ state, send }"
      ><HudSandbox :live="state" @intent="send"
    /></template>
  </BeltPanel>
</template>
