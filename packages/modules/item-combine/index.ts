import type { ExplorerModule } from '@core/modules/types';
import { itemCombineHooks } from './hooks';
import InventoryModal from './InventoryModal.vue';

const itemCombineModule: ExplorerModule = {
  ...itemCombineHooks,
  label: '随身证物箱与物品组合模块',
  description: '提供证物栏详情抽屉、双物品组合配方弹窗与快捷键 I 唤起',
  modalComponent: InventoryModal,
  shortcuts: [
    {
      key: 'i',
      description: '打开随身证物箱',
      handler: (ctx) => {
        ctx.openInventoryModal();
      },
    },
  ],
};

export default itemCombineModule;
