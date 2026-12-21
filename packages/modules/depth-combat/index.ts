import type { ExplorerModule } from '@core/modules/types';
import CombatHudSlot from './components/CombatHudSlot.vue';
import DepthCombatModal from './components/DepthCombatModal.vue';
import { depthCombatHooks } from './hooks';

const depthCombatModule: ExplorerModule = {
  ...depthCombatHooks,
  label: '半即时走廊腰带战斗模块',
  description:
    '提供 3D 走廊半即时腰带战斗、部位瞄准与打断、格挡/精防弹反、近身处决、手提箱联动与撤离保留（纯视觉演出）',
  modalComponent: DepthCombatModal,
  sidebarSlotComponent: CombatHudSlot,
};

export default depthCombatModule;
