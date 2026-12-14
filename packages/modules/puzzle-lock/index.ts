import type { ExplorerModule } from '@core/modules/types';
import { puzzleLockHooks } from './hooks';
import PuzzleLockModal from './PuzzleLockModal.vue';

const puzzleLockModule: ExplorerModule = {
  ...puzzleLockHooks,
  label: '机械密码锁 / 符号转盘模块',
  description: '提供 symbols / code / safe 三种交互式机械机关锁弹窗与 # puzzle Ink 标签解析',
  modalComponent: PuzzleLockModal,
};

export default puzzleLockModule;
