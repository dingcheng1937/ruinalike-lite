import type { ExplorerModule } from '@core/modules/types';
import { corridorFpsHooks } from './hooks';
import CorridorFpsModal from './CorridorFpsModal.vue';

export default {
  ...corridorFpsHooks,
  label: '走廊战斗',
  description: '在探索中遭遇敌人，保留装备和残敌状态。',
  modalComponent: CorridorFpsModal,
} satisfies ExplorerModule;
