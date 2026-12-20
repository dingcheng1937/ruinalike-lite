import { createApp } from 'vue';
import Sprint from './Sprint.vue';
import type { GridCaseCatalog, DepthEncounterDef } from '../../../packages/schema/index.ts';
declare const __SPRINT__: { catalog: GridCaseCatalog; waves: DepthEncounterDef[] };
createApp(Sprint, __SPRINT__).mount('#app');
