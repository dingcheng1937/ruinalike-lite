import type { ExplorerModule } from '@core/modules/types';
import { statusResourceHooks } from './hooks';
import StatusHudSlot from './StatusHudSlot.vue';

const statusResourceModule: ExplorerModule = {
  ...statusResourceHooks,
  label: '轻量生存状态与资源耐久模块',
  description: '提供 FINE / CAUTION / DANGER 心率条与小刀耐久计数（get_hp / damage_hp / heal_hp）',
  sidebarSlotComponent: StatusHudSlot,
};

export default statusResourceModule;
