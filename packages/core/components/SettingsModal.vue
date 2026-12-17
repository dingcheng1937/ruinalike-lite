<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue';
import { useGameStore } from '@core/stores/game';
import {
  useSettingsStore,
  type CombatInputScheme,
  type FontScale,
  type ToastDurationMs,
  type TypewriterSpeed,
} from '@core/stores/settings';

const store = useGameStore();
const settings = useSettingsStore();

const open = computed(() => store.settingsOpen);

const speedOptions: Array<{ value: TypewriterSpeed; label: string }> = [
  { value: 'slow', label: '慢速' },
  { value: 'normal', label: '标准' },
  { value: 'fast', label: '快速' },
  { value: 'instant', label: '瞬间显示' },
];

const toastOptions: Array<{ value: ToastDurationMs; label: string }> = [
  { value: 3000, label: '短（3 秒）' },
  { value: 4500, label: '标准（4.5 秒）' },
  { value: 7000, label: '长（7 秒）' },
];

const fontOptions: Array<{ value: FontScale; label: string }> = [
  { value: 'compact', label: '紧凑' },
  { value: 'normal', label: '标准' },
  { value: 'large', label: '大号' },
  { value: 'xlarge', label: '特大' },
];

const inputSchemeOptions: Array<{ value: CombatInputScheme; label: string }> = [
  { value: 'mouse', label: '键鼠标准' },
  { value: 'trackpad', label: '触控板常驻举枪' },
];

function close() {
  store.settingsOpen = false;
}

function onKeyDown(e: KeyboardEvent) {
  if (!open.value) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    close();
  }
}

onMounted(() => window.addEventListener('keydown', onKeyDown));
onUnmounted(() => window.removeEventListener('keydown', onKeyDown));
</script>

<template>
  <div v-if="open" class="modal-backdrop" data-testid="settings-backdrop" @click.self="close">
    <section
      class="settings-modal"
      data-testid="settings-modal"
      role="dialog"
      aria-modal="true"
      aria-label="游戏偏好设置"
    >
      <header class="modal-head">
        <div>
          <span class="modal-eyebrow">PREFERENCES</span>
          <h3 class="modal-title">游戏偏好设置</h3>
        </div>
        <button type="button" class="btn-mini" data-testid="settings-close-btn" @click="close">
          关闭 (Esc)
        </button>
      </header>

      <div class="settings-list">
        <div class="settings-row">
          <div class="settings-label">
            <strong>对话打字机语速</strong>
            <small>控制右侧叙事文本的逐字显现速度</small>
          </div>
          <div class="settings-segmented" role="group" aria-label="对话打字机语速">
            <button
              v-for="opt in speedOptions"
              :key="opt.value"
              type="button"
              class="btn-mini"
              :class="{ active: settings.typewriterSpeed === opt.value }"
              :data-testid="`settings-speed-${opt.value}`"
              @click="settings.typewriterSpeed = opt.value"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>

        <div class="settings-row">
          <div class="settings-label">
            <strong>减弱动效与闪屏</strong>
            <small>关闭镜头推拉微动、闪烁微光、警戒全屏闪光与弹窗震动</small>
          </div>
          <button
            type="button"
            class="btn-mini settings-toggle"
            :class="{ active: settings.reduceEffects }"
            :aria-pressed="settings.reduceEffects"
            data-testid="settings-reduce-effects-btn"
            @click="settings.reduceEffects = !settings.reduceEffects"
          >
            {{ settings.reduceEffects ? '已开启（温和显示）' : '已关闭（完整演出）' }}
          </button>
        </div>

        <div class="settings-row">
          <div class="settings-label">
            <strong>补给提示停留时长</strong>
            <small>右下角普通物资与耐久提示卡片的自动收起时间（悬停可暂停）</small>
          </div>
          <div class="settings-segmented" role="group" aria-label="补给提示停留时长">
            <button
              v-for="opt in toastOptions"
              :key="opt.value"
              type="button"
              class="btn-mini"
              :class="{ active: settings.toastDurationMs === opt.value }"
              :data-testid="`settings-toast-${opt.value}`"
              @click="settings.toastDurationMs = opt.value"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>

        <div class="settings-row">
          <div class="settings-label">
            <strong>界面字号</strong>
            <small>放大右侧叙事、证物栏、战斗与弹窗的关键文字</small>
          </div>
          <div class="settings-segmented" role="group" aria-label="界面字号">
            <button
              v-for="opt in fontOptions"
              :key="opt.value"
              type="button"
              class="btn-mini"
              :class="{ active: settings.fontScale === opt.value }"
              :data-testid="`settings-font-${opt.value}`"
              @click="settings.fontScale = opt.value"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>

        <div class="settings-row">
          <div class="settings-label">
            <strong>高对比模式</strong>
            <small>增强面板描边、文字与纵深战斗画面的明暗对比</small>
          </div>
          <button
            type="button"
            class="btn-mini settings-toggle"
            :class="{ active: settings.highContrast }"
            :aria-pressed="settings.highContrast"
            data-testid="settings-high-contrast-btn"
            @click="settings.highContrast = !settings.highContrast"
          >
            {{ settings.highContrast ? '已开启（高对比）' : '已关闭（标准对比）' }}
          </button>
        </div>

        <div class="settings-row">
          <div class="settings-label">
            <strong>色弱友好配色</strong>
            <small>危险与生命值改用蓝/橙区分，并保留图标与文字提示</small>
          </div>
          <button
            type="button"
            class="btn-mini settings-toggle"
            :class="{ active: settings.colorBlindSafe }"
            :aria-pressed="settings.colorBlindSafe"
            data-testid="settings-colorblind-btn"
            @click="settings.colorBlindSafe = !settings.colorBlindSafe"
          >
            {{ settings.colorBlindSafe ? '已开启（蓝橙配色）' : '已关闭（标准配色）' }}
          </button>
        </div>

        <div class="settings-row">
          <div class="settings-label">
            <strong>战斗输入方案</strong>
            <small>触控板方案会在战斗中常驻举枪缩圈，按当前设备选择即可</small>
          </div>
          <div class="settings-segmented" role="group" aria-label="战斗输入方案">
            <button
              v-for="opt in inputSchemeOptions"
              :key="opt.value"
              type="button"
              class="btn-mini"
              :class="{ active: settings.combatInputScheme === opt.value }"
              :data-testid="`settings-combat-input-${opt.value}`"
              @click="settings.combatInputScheme = opt.value"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>
      </div>

      <footer class="modal-actions">
        <button
          type="button"
          class="btn-secondary"
          data-testid="settings-reset-btn"
          @click="settings.resetDefaults()"
        >
          恢复默认
        </button>
        <button type="button" class="btn-primary" data-testid="settings-done-btn" @click="close">
          完成
        </button>
      </footer>
    </section>
  </div>
</template>
