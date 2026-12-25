<script setup lang="ts">
import yaml from 'yaml';
import data from '../../games/rpd-last-roll/combat.yaml?raw';
import grid from '../../games/rpd-last-roll/grid-case.yaml?raw';
import { DepthCombatCatalogSchema } from '../../packages/schema/combat';
import { GridCaseCatalogSchema } from '../../packages/schema/grid-case';
import BeltPanel from '../../packages/modules/depth-combat/components/BeltPanel.vue';
import { resolveItemArt } from '../../packages/modules/depth-combat/components/hud/combat-art/items';
import HudSandbox from './HudSandbox.vue';
import GunRange from './GunRange.vue';
import RangeLab from './RangeLab.vue';
import Re4Arena from './Re4Arena.vue';
import SpectrumRunView from '../../packages/modules/depth-combat/components/fps/SpectrumRunView.vue';
import FpsRunLab from './FpsRunLab.vue';

const pathname = location.pathname;
const isYard = pathname === '/melee-range';
const isRun = pathname === '/fps-run';
const isArena = pathname === '/re4-arena';
const isRange = pathname === '/range';
const isSandbox = pathname === '/hud-sandbox';
const locationLive = location.search.includes('live');
const preset = new URLSearchParams(location.search).get('live');
const locationPreset = preset === 'mixed' ? 3 : preset === 'elite' ? 2 : 1;

const enc = DepthCombatCatalogSchema.parse(yaml.parse(data)).encounters.enc_office_guard;
const catalog = GridCaseCatalogSchema.parse(yaml.parse(grid));
// Keep the legacy BeltPanel sandbox isolated with local glyphs.
for (const item of Object.values(catalog.items)) item.icon = undefined;

// RE4R 2D FPS Arena binds bundled photorealistic item art directly into the catalog.
// Strip caliber suffix "(9mm)" so handguns never collide with 9mm ammo box art.
const arenaCatalog = GridCaseCatalogSchema.parse(yaml.parse(grid));
for (const item of Object.values(arenaCatalog.items)) {
  item.icon = resolveItemArt(item.name.replace(/\(9mm\)/gi, ''));
}
</script>

<template>
  <GunRange v-if="pathname === '/gun-range'" />
  <div v-else-if="isYard || isRun || isArena || isRange" class="lab-frame">
    <nav class="lab-nav">
      <strong class="lab-brand">COMBAT LAB <span>/ 2D FPS</span></strong>
      <div class="lab-links">
        <a href="/fps-run" :class="{ 'is-current': isRun }">全谱系肉鸽短局</a>
        <a href="/re4-arena" :class="{ 'is-current': isArena }">RE4R 2D FPS 演练</a>
        <a href="/gun-range">枪械靶场</a>
        <a href="/melee-range" :class="{ 'is-current': isYard }">近战演武场</a>
        <a href="/range" :class="{ 'is-current': isRange }">全谱系 12 武器靶场</a>
        <a href="/hud-sandbox?live">旧版实战</a>
        <a href="/hud-sandbox">HUD 沙盒</a>
      </div>
    </nav>
    <div class="lab-body">
      <SpectrumRunView v-if="isYard" :standalone="false" drill />
      <FpsRunLab v-else-if="isRun" />
      <Re4Arena v-else-if="isArena" :catalog="arenaCatalog" />
      <RangeLab v-else />
    </div>
  </div>
  <HudSandbox v-else-if="isSandbox && !locationLive" />
  <BeltPanel v-else :enc="enc" :catalog="catalog" :lab-preset="locationPreset" debug>
    <template v-if="isSandbox" #hud="{ state, send }">
      <HudSandbox :live="state" @intent="send" />
    </template>
  </BeltPanel>
</template>

<style scoped>
.lab-frame {
  display: grid;
  grid-template-rows: 34px minmax(0, 1fr);
  width: 100%;
  height: 100vh;
  overflow: hidden;
  background: #05070b;
}
.lab-nav {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 0 14px;
  background: #090b0f;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  font-size: 11.5px;
}
.lab-brand {
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 11px;
  letter-spacing: 0.14em;
  color: #f3f4f6;
  white-space: nowrap;
}
.lab-brand span {
  color: #fbbf24;
  font-weight: 500;
}
.lab-links {
  display: flex;
  gap: 12px;
  flex-wrap: nowrap;
  overflow-x: auto;
}
.lab-links a {
  color: #9ca3af;
  text-decoration: none;
  white-space: nowrap;
  padding: 4px 0;
  border-bottom: 2px solid transparent;
}
.lab-links a:hover {
  color: #f3f4f6;
}
.lab-links a.is-current {
  color: #fcd34d;
  border-bottom-color: #f59e0b;
  font-weight: 600;
}
.lab-body {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
</style>
