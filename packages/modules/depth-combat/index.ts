import type { ExplorerModule } from '@core/modules/types';
import CombatSettings from './components/CombatSettings.vue';
import CombatHudSlot from './components/CombatHudSlot.vue';
import DepthCombatModal from './components/DepthCombatModal.vue';
import { depthCombatHooks } from './hooks';

const depthCombatModule: ExplorerModule = {
  ...depthCombatHooks,
  label: 'RE4 风格 2D 纵深动作战斗模块',
  description:
    '提供纵深透视走廊战斗、举枪缩圈、部位韧性破招、冲刺体术、精防弹反与转身拉距撤离（纯视觉演出）',
  modalComponent: DepthCombatModal,
  settingsComponent: CombatSettings,
  sidebarSlotComponent: CombatHudSlot,
};

export default depthCombatModule;
