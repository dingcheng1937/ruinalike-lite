import type { ExplorerModule } from '@core/modules/types';
import InventoryModal from './InventoryModal.vue';

const itemCombineModule: ExplorerModule = {
  id: 'item-combine',
  label: '随身证物箱与物品组合模块',
  modalComponent: InventoryModal,
};

export default itemCombineModule;
