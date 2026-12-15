<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue';
import { useGameStore } from '@core/stores/game';
import {
  useSettingsStore,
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
