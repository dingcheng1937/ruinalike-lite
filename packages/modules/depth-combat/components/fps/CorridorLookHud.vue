<script setup lang="ts">
import { computed } from 'vue';
import { corridorTurn, rotateDirection } from '../../../../combat-core/corridor-movement';
import type { useRelativeMouse } from './use-relative-mouse';

const props = defineProps<{
  mode: ReturnType<typeof useRelativeMouse>['mode']['value'];
  yaw: number;
  training?: boolean;
  yard?: boolean;
  customSight?: boolean;
}>();
defineEmits<{ capture: [] }>();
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
  <div v-if="mode !== 'locked' && mode !== 'drag'" class="fr-mouse-gate" @mousedown.stop>
    <div>
      <slot v-if="$slots.briefing && mode !== 'lost'" name="briefing" />
      <template v-else>
      <strong>{{ mode === 'lost' ? '鼠标已释放 · 已暂停' : yard ? '近战演武场' : '中央瞄准' }}</strong>
      <p v-if="yard">WASD 移动，左键轻击，按住右键蓄力后松开重击。<br>数字键换武器，Z / X 切换练习区。</p>
      <p v-else>
        移动鼠标转头，<template v-if="!training && !$slots.controls">右键举枪或近战蓄力，</template>超过 45° 时 WASD
        随视角转向。
      </p>
      </template>
      <slot name="controls" />
      <button
        type="button"
        class="fr-primary-btn"
        data-testid="capture-mouse"
        :disabled="mode === 'requesting'"
        @click="$emit('capture')"
      >
        {{
          mode === 'requesting' ? '正在进入…' : mode === 'lost' ? '点击继续'
            : yard ? '进入演武场' : training ? '开始训练' : '进入战斗'
        }}
      </button>
      <small>进入后尝试锁定鼠标　·　Esc 释放　·　Tab 暂停　·　Q 回正</small>
    </div>
  </div>
  <i v-else-if="!training && !customSight" class="fr-center-dot" aria-hidden="true" />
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
    <span v-if="mode === 'drag'" class="drag-hint" role="status">
      {{ training ? '按住右键或中键拖动转头' : '右键瞄准或蓄力 · 中键拖动转头' }}
    </span>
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
  max-height: 96%;
  box-sizing: border-box;
  overflow: auto;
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
.drag-hint {
  padding: 4px 9px;
  margin-top: 4px;
  background: #061318df;
  border-radius: 4px;
  white-space: nowrap;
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
