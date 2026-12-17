import type { ExplorerModule } from '@core/modules/types';
import CaseHudSlot from './components/CaseHudSlot.vue';
import GridCaseModal from './components/GridCaseModal.vue';
import { GRID_CASE_MODULE_ID, gridCaseHooks } from './hooks';

const gridCaseModule: ExplorerModule = {
  ...gridCaseHooks,
  label: '战术网格手提箱模块',
  description: '提供 RE4 网格占位、旋转整理、邻接配件改装与事务合成弹窗（快捷键 B）',
  modalComponent: GridCaseModal,
  sidebarSlotComponent: CaseHudSlot,
  shortcuts: [
    {
      key: 'b',
      description: '打开战术手提箱',
      handler: (ctx) => {
        if (ctx.isModalOpen()) return;
        void ctx.openModuleInteraction(GRID_CASE_MODULE_ID, { mode: 'manage' });
      },
    },
  ],
};

export default gridCaseModule;
