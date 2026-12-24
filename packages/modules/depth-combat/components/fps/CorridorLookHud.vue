<script setup lang="ts">
import { computed } from 'vue';
import { corridorTurn, rotateDirection } from '../../../../combat-core/corridor-movement';
import type { useRelativeMouse } from './use-relative-mouse';

const props = defineProps<{
  mode: ReturnType<typeof useRelativeMouse>['mode']['value'];
  yaw: number;
  training?: boolean;
}>();
defineEmits<{ capture: [] }>();
const trialUrl = location.href;
const corridorKeys = computed(() => {
  const toKeys = -corridorTurn(props.yaw);
  return (
    rotateDirection('KeyW', toKeys).slice(3) +
    ' 推进 · ' +
    rotateDirection('KeyS', toKeys).slice(3) +
    ' 后退'
  );
});
</script>

<template>
  <div v-if="mode !== 'locked'" class="fr-mouse-gate" @mousedown.stop>
    <div>
      <strong>{{ mode === 'lost' ? '鼠标已释放 · 已暂停' : '中央瞄准' }}</strong>
      <template v-if="mode === 'failed'">
        <p role="alert">未能锁定鼠标，已暂停。请重试，或复制下方链接到 Edge 或 Chrome 打开。</p>
        <input
          aria-label="试玩链接"
          readonly
          :value="trialUrl"
          @click="($event.target as HTMLInputElement).select()"
        />
      </template>
      <p v-else>
        移动鼠标转头，<template v-if="!training">按住右键精瞄，</template>超过 45° 时 WASD
        随视角转向。
      </p>
      <button
        type="button"
        class="fr-primary-btn"
        data-testid="capture-mouse"
        :disabled="mode === 'requesting'"
        @click="$emit('capture')"
      >
        {{
          mode === 'requesting'
            ? '正在锁定鼠标…'
            : mode === 'failed'
              ? '重试锁定'
              : mode === 'lost'
                ? '重新锁定并继续'
                : training
                  ? '点击锁定鼠标并开始训练'
                  : '点击锁定鼠标并进入战斗'
        }}
      </button>
      <small>Q 回正　·　Tab 暂停　·　Esc 释放鼠标</small>
    </div>
  </div>
  <i v-else-if="!training" class="fr-center-dot" aria-hidden="true" />
  <div class="fr-forward" data-testid="corridor-forward" :aria-label="'走廊方向，' + corridorKeys">
    <svg viewBox="-24 -24 48 48" aria-hidden="true">
      <circle r="22" fill="#051316dd" stroke="#97e5da77" />
      <path d="M0 -22v4 M-22 0h4 M22 0h-4 M0 22v-4" stroke="#a9d7d4" stroke-width="1.5" />
      <g :transform="'rotate(' + -yaw + ')'">
        <path d="M0 -16 10 9 0 5 -10 9Z" fill="#6fffe0" />
        <path d="M0 -16 0 5 -10 9Z" fill="#e0fff6" />
      </g>
    </svg>
    <span>{{ corridorKeys }}</span>
  </div>
</template>

<style scoped>
.fr-primary-btn {
  margin-top: auto;
  background: linear-gradient(135deg, #d97706, #b45309);
  border: 1px solid #fbbf24;
  color: #fff;
  font-weight: 700;
  font-size: 13px;
  border-radius: 7px;
  padding: 9px 14px;
  cursor: pointer;
}
.fr-center-dot {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: white;
  box-shadow:
    0 0 0 1px #000a,
    0 0 5px #000;
  pointer-events: none;
}
.fr-mouse-gate {
  position: absolute;
  inset: 0;
  z-index: 21;
  display: grid;
  place-items: center;
  cursor: default;
  background: #020b1166;
  text-align: center;
  color: #eaf7f7;
}
.fr-mouse-gate > div {
  padding: 24px clamp(16px, 4vw, 44px);
  background: #061318ef;
  border: 1px solid #84d7cc69;
  border-top: 2px solid #6fffe0;
}
.fr-mouse-gate strong {
  font-size: 20px;
  letter-spacing: 0.12em;
}
.fr-mouse-gate p {
  margin: 10px 0 18px;
  font-size: 14px;
}
.fr-mouse-gate input {
  display: block;
  box-sizing: border-box;
  width: 100%;
  margin-bottom: 16px;
  padding: 8px;
  background: #040e14;
  color: #b2cdcf;
  border: 1px solid #84d7cc69;
  user-select: text;
}
.fr-mouse-gate small {
  display: block;
  margin-top: 16px;
  color: #b2cdcf;
}
.fr-mouse-gate button {
  margin: auto;
}
.fr-forward {
  position: absolute;
  top: 6%;
  left: 50%;
  transform: translateX(-50%);
  z-index: 2;
  display: grid;
  justify-items: center;
  gap: 2px;
  pointer-events: none;
  color: #ccfff4;
  font:
    600 12px/1.4 system-ui,
    sans-serif;
  letter-spacing: 0.06em;
  text-shadow:
    0 1px 3px #000,
    0 0 5px #000;
}
.fr-forward svg {
  width: clamp(38px, 6vh, 56px);
}
</style>
