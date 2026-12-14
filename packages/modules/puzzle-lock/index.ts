import type { ExplorerModule } from '@core/modules/types';
import PuzzleLockModal from './PuzzleLockModal.vue';

const puzzleLockModule: ExplorerModule = {
  id: 'puzzle-lock',
  label: '机械密码锁 / 符号转盘模块',
  modalComponent: PuzzleLockModal,
};

export default puzzleLockModule;
